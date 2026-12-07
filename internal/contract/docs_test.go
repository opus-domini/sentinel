// Package contract holds repository-wide invariant tests such as Docsify sidebar integrity.
package contract_test

import (
	"fmt"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

var docLinkRe = regexp.MustCompile(`\[[^\]]+\]\(([^)]+)\)`)

func TestDocsSidebar(t *testing.T) {
	docsRoot := filepath.Join("..", "..", "docs")
	errs, err := validateDocsSidebar(docsRoot)
	if err != nil {
		t.Fatal(err)
	}
	for _, msg := range errs {
		t.Error(msg)
	}
}

func validateDocsSidebar(docsRoot string) ([]string, error) {
	docsFS, err := os.OpenRoot(docsRoot)
	if err != nil {
		return nil, fmt.Errorf("open docs root %s: %w", docsRoot, err)
	}
	defer func() { _ = docsFS.Close() }()

	sidebar, err := docsFS.ReadFile("_sidebar.md")
	if err != nil {
		return nil, fmt.Errorf("missing sidebar file %s: %w", filepath.Join(docsRoot, "_sidebar.md"), err)
	}

	referenced := map[string]bool{
		"README.md":   true,
		"_sidebar.md": true,
		"_404.md":     true,
	}

	var errs []string
	var subIndexes []string
	seenIndexes := map[string]bool{}

	// Phase A: verify every link in docs/_sidebar.md and collect linked subdirectory indexes.
	checked := 0
	for _, rawLink := range extractMarkdownLinks(string(sidebar)) {
		clean, skip, resolveErr := resolveDocLink(".", rawLink)
		if skip {
			continue
		}
		checked++
		if resolveErr != nil {
			errs = append(errs, fmt.Sprintf("sidebar link %s is invalid: %v", rawLink, resolveErr))
			continue
		}
		target := filepath.FromSlash(clean)
		if info, statErr := docsFS.Stat(target); statErr != nil || info.IsDir() {
			errs = append(errs, fmt.Sprintf("sidebar link %s points to missing file %s", rawLink, filepath.Join(docsRoot, target)))
			continue
		}
		referenced[clean] = true
		if path.Base(clean) == "README.md" && path.Dir(clean) != "." && !seenIndexes[clean] {
			seenIndexes[clean] = true
			subIndexes = append(subIndexes, clean)
		}
	}
	if checked == 0 {
		return nil, fmt.Errorf("sidebar has no resolvable links")
	}

	// Phase B: verify links inside each linked subdirectory index (<dir>/README.md)
	// and mark targets within <dir>/ as referenced.
	for _, indexPath := range subIndexes {
		content, readErr := docsFS.ReadFile(filepath.FromSlash(indexPath))
		if readErr != nil {
			errs = append(errs, fmt.Sprintf("read directory index %s: %v", indexPath, readErr))
			continue
		}
		dir := path.Dir(indexPath)
		prefix := dir + "/"
		for _, rawLink := range extractMarkdownLinks(string(content)) {
			clean, skip, resolveErr := resolveDocLink(dir, rawLink)
			if skip {
				continue
			}
			if resolveErr != nil {
				errs = append(errs, fmt.Sprintf("index %s link %s is invalid: %v", indexPath, rawLink, resolveErr))
				continue
			}
			target := filepath.FromSlash(clean)
			if info, statErr := docsFS.Stat(target); statErr != nil || info.IsDir() {
				errs = append(errs, fmt.Sprintf("index %s link %s points to missing file %s", indexPath, rawLink, filepath.Join(docsRoot, target)))
				continue
			}
			if strings.HasPrefix(clean, prefix) {
				referenced[clean] = true
			}
		}
	}

	// Phase C: walk docs/ (skipping assets/) and fail any unreferenced Markdown page.
	walkErr := fs.WalkDir(docsFS.FS(), ".", func(relPath string, d fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if d.IsDir() {
			if relPath == "assets" {
				return fs.SkipDir
			}
			return nil
		}
		if !strings.HasSuffix(d.Name(), ".md") {
			return nil
		}
		if !referenced[relPath] {
			errs = append(errs, fmt.Sprintf("docs page %s is orphaned (not linked in docs/_sidebar.md or its directory index)", relPath))
		}
		return nil
	})
	if walkErr != nil {
		return nil, fmt.Errorf("walk docs directory: %w", walkErr)
	}

	return errs, nil
}

func extractMarkdownLinks(content string) []string {
	stripped := stripMarkdownCode(content)
	matches := docLinkRe.FindAllStringSubmatchIndex(stripped, -1)
	links := make([]string, 0, len(matches))
	for _, m := range matches {
		if m[0] > 0 && stripped[m[0]-1] == '!' {
			continue
		}
		links = append(links, stripped[m[2]:m[3]])
	}
	return links
}

func stripMarkdownCode(src string) string {
	normalized := strings.ReplaceAll(src, "\r\n", "\n")
	lines := strings.Split(normalized, "\n")
	kept := make([]string, 0, len(lines))
	var fenceChar byte
	var fenceLen int
	for _, line := range lines {
		trimmed := strings.TrimLeft(line, " ")
		indent := len(line) - len(trimmed)
		if fenceLen == 0 {
			if indent <= 3 && len(trimmed) >= 3 && (trimmed[0] == '`' || trimmed[0] == '~') {
				ch := trimmed[0]
				n := countLeadingByte(trimmed, ch)
				if n >= 3 && (ch == '~' || !strings.ContainsRune(trimmed[n:], '`')) {
					fenceChar = ch
					fenceLen = n
					continue
				}
			}
			kept = append(kept, line)
			continue
		}
		if indent <= 3 && len(trimmed) >= fenceLen && trimmed[0] == fenceChar {
			n := countLeadingByte(trimmed, fenceChar)
			if n >= fenceLen && strings.TrimSpace(trimmed[n:]) == "" {
				fenceChar = 0
				fenceLen = 0
			}
		}
	}
	return stripInlineCode(strings.Join(kept, "\n"))
}

func stripInlineCode(src string) string {
	var b strings.Builder
	b.Grow(len(src))
	for i := 0; i < len(src); {
		if src[i] != '`' {
			b.WriteByte(src[i])
			i++
			continue
		}
		n := countLeadingByte(src[i:], '`')
		closeIdx := findClosingBackticks(src, i+n, n)
		if closeIdx < 0 {
			b.WriteString(src[i : i+n])
			i += n
			continue
		}
		b.WriteByte(' ')
		i = closeIdx + n
	}
	return b.String()
}

func findClosingBackticks(s string, start, width int) int {
	for i := start; i < len(s); {
		if s[i] == '\n' && i+1 < len(s) && s[i+1] == '\n' {
			return -1
		}
		if s[i] != '`' {
			i++
			continue
		}
		run := countLeadingByte(s[i:], '`')
		if run == width {
			return i
		}
		i += run
	}
	return -1
}

func countLeadingByte(s string, target byte) int {
	n := 0
	for n < len(s) && s[n] == target {
		n++
	}
	return n
}

func resolveDocLink(baseDir, raw string) (string, bool, error) {
	link := strings.TrimSpace(raw)
	if fields := strings.Fields(link); len(fields) > 0 {
		link = fields[0]
	}
	link = strings.TrimPrefix(link, "<")
	link = strings.TrimSuffix(link, ">")
	lower := strings.ToLower(link)
	if link == "" || link == "/" || strings.HasPrefix(link, "#") ||
		strings.Contains(link, "://") || strings.HasPrefix(lower, "mailto:") ||
		strings.HasPrefix(lower, "tel:") {
		return "", true, nil
	}
	link, _, _ = strings.Cut(link, "#")
	link, _, _ = strings.Cut(link, "?")
	if link == "" || link == "/" {
		return "", true, nil
	}
	if strings.Contains(link, "\\") {
		return "", false, fmt.Errorf("backslash not allowed in %q", raw)
	}

	rootRelative := strings.HasPrefix(link, "/")
	if rootRelative {
		link = strings.TrimPrefix(link, "/")
	}
	if strings.HasSuffix(link, "/") {
		link += "README.md"
	}

	var joined string
	if rootRelative || baseDir == "" || baseDir == "." {
		joined = link
	} else {
		joined = baseDir + "/" + link
	}

	clean := path.Clean(joined)
	if clean == "." || !fs.ValidPath(clean) {
		return "", false, fmt.Errorf("path %q escapes docs root", raw)
	}
	return clean, false, nil
}
