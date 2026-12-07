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
	sidebarPath := filepath.Join(docsRoot, "_sidebar.md")
	sidebar, err := os.ReadFile(sidebarPath)
	if err != nil {
		t.Fatalf("missing sidebar file %s: %v", sidebarPath, err)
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
		target := filepath.Join(docsRoot, filepath.FromSlash(rel))
		checked++
		if info, statErr := os.Stat(target); statErr != nil || info.IsDir() {
			t.Errorf("sidebar link %s points to missing file %s", match[1], target)
			continue
		}
		referenced[filepath.ToSlash(filepath.Clean(rel))] = true
	}
	if checked == 0 {
		t.Fatal("sidebar has no resolvable links")
	}

	err = filepath.WalkDir(docsRoot, func(path string, d fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		rel, relErr := filepath.Rel(docsRoot, path)
		if relErr != nil {
			return relErr
		}
		relSlash := filepath.ToSlash(rel)
		if d.IsDir() {
			if relSlash == "assets" {
				return filepath.SkipDir
			}
			return nil
		}
		if !strings.HasSuffix(d.Name(), ".md") {
			return nil
		}
		if !referenced[relSlash] {
			t.Errorf("docs page %s is orphaned (not linked in docs/_sidebar.md)", relSlash)
		}
		return nil
	})
	if err != nil {
		t.Fatalf("walk docs directory: %v", err)
	}
}
