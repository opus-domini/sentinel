package api

import (
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

func TestArchitectureAPIRoutesAndErrorDiscipline(t *testing.T) {
	t.Parallel()

	allowedPublicRoutes := map[string]bool{
		"GET /livez":             true,
		"GET /readyz":            true,
		"PUT /api/auth/token":    true,
		"DELETE /api/auth/token": true,
	}

	entries, err := filepath.Glob("*.go")
	if err != nil {
		t.Fatalf("glob api files: %v", err)
	}

	fset := token.NewFileSet()
	for _, filename := range entries {
		if strings.HasSuffix(filename, "_test.go") {
			continue
		}
		file, err := parser.ParseFile(fset, filename, nil, 0)
		if err != nil {
			t.Fatalf("parse %s: %v", filename, err)
		}

		ast.Inspect(file, func(n ast.Node) bool {
			call, ok := n.(*ast.CallExpr)
			if !ok {
				return true
			}
			checkAPICallExpr(t, fset, filename, call, allowedPublicRoutes)
			return true
		})
	}
}

func checkAPICallExpr(
	t *testing.T,
	fset *token.FileSet,
	filename string,
	call *ast.CallExpr,
	allowedPublicRoutes map[string]bool,
) {
	t.Helper()

	sel, ok := call.Fun.(*ast.SelectorExpr)
	if !ok {
		return
	}
	pos := fset.Position(call.Pos())
	ident, hasIdent := sel.X.(*ast.Ident)

	// 1. All route registration must flow through routes.go helpers.
	if filename != "routes.go" && hasIdent && ident.Name == "mux" && (sel.Sel.Name == "Handle" || sel.Sel.Name == "HandleFunc") {
		t.Errorf("%s:%d: direct mux.%s bypasses auth/origin middleware; use registerRoutes", pos.Filename, pos.Line, sel.Sel.Name)
	}

	// 2. Public routes must remain explicitly allowlisted.
	if sel.Sel.Name == "registerPublicRoutes" && len(call.Args) >= 2 {
		checkPublicRouteBindings(t, fset, call.Args[1], allowedPublicRoutes)
	}

	// 3. API handlers must use writeError instead of http.Error.
	if hasIdent && ident.Name == "http" && sel.Sel.Name == "Error" {
		t.Errorf("%s:%d: use writeError instead of http.Error in internal/api", pos.Filename, pos.Line)
	}

	// 4. JSON decoding in internal/api must flow through decodeJSON / decodeOptionalJSON in api.go.
	if filename != "api.go" && hasIdent && ident.Name == "json" && sel.Sel.Name == "NewDecoder" {
		t.Errorf("%s:%d: use decodeJSON/decodeOptionalJSON instead of json.NewDecoder", pos.Filename, pos.Line)
	}

	// 5. Error classification must use typed sentinels (errors.Is / errors.As), never strings.Contains(err.Error(), ...).
	if hasIdent && ident.Name == "strings" && sel.Sel.Name == "Contains" && len(call.Args) >= 1 && containsErrorCall(call.Args[0]) {
		t.Errorf("%s:%d: avoid strings.Contains(err.Error(), ...); use typed error sentinels with errors.Is/errors.As", pos.Filename, pos.Line)
	}
}

func checkPublicRouteBindings(
	t *testing.T,
	fset *token.FileSet,
	arg ast.Expr,
	allowed map[string]bool,
) {
	t.Helper()

	comp, ok := arg.(*ast.CompositeLit)
	if !ok {
		return
	}
	pos := fset.Position(arg.Pos())
	for _, elt := range comp.Elts {
		binding, ok := elt.(*ast.CompositeLit)
		if !ok {
			continue
		}
		if pattern, ok := extractPatternLiteral(binding); ok && !allowed[pattern] {
			t.Errorf("%s:%d: route %q registered via registerPublicRoutes is not in the explicit public allowlist", pos.Filename, pos.Line, pattern)
		}
	}
}

func extractPatternLiteral(binding *ast.CompositeLit) (string, bool) {
	for _, field := range binding.Elts {
		kv, ok := field.(*ast.KeyValueExpr)
		if !ok {
			continue
		}
		key, ok := kv.Key.(*ast.Ident)
		if !ok || key.Name != "pattern" {
			continue
		}
		lit, ok := kv.Value.(*ast.BasicLit)
		if !ok || lit.Kind != token.STRING {
			continue
		}
		pattern, err := strconv.Unquote(lit.Value)
		if err != nil {
			return "", false
		}
		return pattern, true
	}
	return "", false
}

func containsErrorCall(expr ast.Expr) bool {
	found := false
	ast.Inspect(expr, func(n ast.Node) bool {
		call, ok := n.(*ast.CallExpr)
		if !ok {
			return true
		}
		if sel, ok := call.Fun.(*ast.SelectorExpr); ok && sel.Sel.Name == "Error" && len(call.Args) == 0 {
			found = true
			return false
		}
		return true
	})
	return found
}

func TestArchitectureSlogUsesErrKey(t *testing.T) {
	t.Parallel()

	roots := []string{
		filepath.Join("..", "..", "internal"),
		filepath.Join("..", "..", "cmd"),
	}

	slogArgStart := map[string]int{
		"Debug":        1,
		"Info":         1,
		"Warn":         1,
		"Error":        1,
		"DebugContext": 2,
		"InfoContext":  2,
		"WarnContext":  2,
		"ErrorContext": 2,
	}

	fset := token.NewFileSet()
	for _, root := range roots {
		err := filepath.WalkDir(root, func(path string, d fs.DirEntry, walkErr error) error {
			if walkErr != nil {
				return walkErr
			}
			if d.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
				return nil
			}
			file, parseErr := parser.ParseFile(fset, path, nil, 0)
			if parseErr != nil {
				return parseErr
			}
			checkSlogCallsInFile(t, fset, file, slogArgStart)
			return nil
		})
		if err != nil {
			t.Fatalf("walk %s: %v", root, err)
		}
	}
}

func checkSlogCallsInFile(t *testing.T, fset *token.FileSet, file *ast.File, slogArgStart map[string]int) {
	t.Helper()

	ast.Inspect(file, func(n ast.Node) bool {
		call, ok := n.(*ast.CallExpr)
		if !ok {
			return true
		}
		sel, ok := call.Fun.(*ast.SelectorExpr)
		if !ok {
			return true
		}
		ident, ok := sel.X.(*ast.Ident)
		if !ok || ident.Name != "slog" {
			return true
		}
		startIdx, tracked := slogArgStart[sel.Sel.Name]
		if !tracked {
			return true
		}
		for i := startIdx; i < len(call.Args); i += 2 {
			lit, ok := call.Args[i].(*ast.BasicLit)
			if !ok || lit.Kind != token.STRING {
				continue
			}
			if key, err := strconv.Unquote(lit.Value); err == nil && key == "error" {
				pos := fset.Position(lit.Pos())
				t.Errorf("%s:%d: use canonical slog attribute key \"err\" instead of \"error\"", pos.Filename, pos.Line)
			}
		}
		return true
	})
}
