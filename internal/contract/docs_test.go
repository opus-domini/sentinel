// Package contract holds repository-wide invariant tests such as Docsify sidebar integrity.
package contract_test

import (
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

var sidebarLinkRe = regexp.MustCompile(`\[[^\]]+\]\(([^)]+)\)`)

func TestDocsSidebar(t *testing.T) {
	const docsRoot = "../../docs"
	docsFS, err := os.OpenRoot(docsRoot)
	if err != nil {
		t.Fatalf("open docs root %s: %v", docsRoot, err)
	}
	defer func() { _ = docsFS.Close() }()

	sidebar, err := docsFS.ReadFile("_sidebar.md")
	if err != nil {
		t.Fatalf("missing sidebar file %s: %v", filepath.Join(docsRoot, "_sidebar.md"), err)
	}

	referenced := map[string]bool{
		"README.md":   true,
		"_sidebar.md": true,
		"_404.md":     true,
	}

	checked := 0
	for _, match := range sidebarLinkRe.FindAllStringSubmatch(string(sidebar), -1) {
		link := match[1]
		if link == "" || link == "/" || strings.HasPrefix(link, "#") ||
			strings.Contains(link, "://") || strings.HasPrefix(link, "mailto:") {
			continue
		}
		link, _, _ = strings.Cut(link, "#")
		link, _, _ = strings.Cut(link, "?")
		link = strings.TrimPrefix(link, "/")
		if link == "" {
			continue
		}
		rel := link
		if strings.HasSuffix(rel, "/") {
			rel += "README.md"
		}
		target := filepath.FromSlash(rel)
		checked++
		if info, statErr := docsFS.Stat(target); statErr != nil || info.IsDir() {
			t.Errorf("sidebar link %s points to missing file %s", match[1], filepath.Join(docsRoot, target))
			continue
		}
		referenced[filepath.ToSlash(filepath.Clean(rel))] = true
	}
	if checked == 0 {
		t.Fatal("sidebar has no resolvable links")
	}

	err = fs.WalkDir(docsFS.FS(), ".", func(relPath string, d fs.DirEntry, walkErr error) error {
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
			t.Errorf("docs page %s is orphaned (not linked in docs/_sidebar.md)", relPath)
		}
		return nil
	})
	if err != nil {
		t.Fatalf("walk docs directory: %v", err)
	}
}
