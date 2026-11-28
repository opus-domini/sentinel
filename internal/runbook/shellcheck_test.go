package runbook

import (
	"testing"

	"github.com/opus-domini/sentinel/internal/store"
)

func TestValidateShellValid(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name    string
		command string
	}{
		{"simple echo", "echo hello"},
		{"pipe", "echo hello | grep hello"},
		{"variable", "FOO=bar; echo $FOO"},
		{"if statement", "if true; then echo ok; fi"},
		{"for loop", "for i in 1 2 3; do echo $i; done"},
		{"command substitution", "echo $(date)"},
		{"redirect", "echo hello > /dev/null"},
		{"empty", ""},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			warnings := validateShell(0, tc.command)
			if len(warnings) > 0 {
				t.Errorf("expected no warnings for %q, got: %v", tc.command, warnings)
			}
		})
	}
}

func TestValidateShellInvalid(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name    string
		command string
	}{
		{"unclosed quote", "echo 'hello"},
		{"unclosed parenthesis", "echo $(date"},
		{"unclosed brace", "echo ${FOO"},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			warnings := validateShell(0, tc.command)
			if len(warnings) == 0 {
				t.Errorf("expected warnings for %q, got none", tc.command)
			}
		})
	}
}

func TestValidateShellScript(t *testing.T) {
	t.Parallel()

	validScript := `#!/bin/sh
set -e
echo "Starting deploy"
if [ -f /tmp/lock ]; then
    echo "locked"
    exit 1
fi
echo "Done"
`
	if warnings := validateShell(0, validScript); len(warnings) > 0 {
		t.Errorf("expected no warnings for valid script, got: %v", warnings)
	}

	invalidScript := `#!/bin/sh
echo "Starting
if [ -f /tmp/lock ]; then
    echo "locked"
fi
`
	if warnings := validateShell(0, invalidScript); len(warnings) == 0 {
		t.Error("expected warnings for script with unclosed quote")
	}
}

func TestShellWarnings(t *testing.T) {
	t.Parallel()

	steps := []store.OpsRunbookStep{
		{Type: "run", Title: "Valid", Command: "echo ok"},
		{Type: "script", Title: "Invalid script", Script: "echo 'unclosed"},
		{Type: "approval", Title: "Approve", Description: "review"},
		{Type: "run", Title: "Another valid", Command: "ls -la"},
	}

	warnings := ShellWarnings(steps)
	if len(warnings) != 1 {
		t.Fatalf("expected 1 warning, got %d: %v", len(warnings), warnings)
	}
	w := warnings[0]
	if w.Step != 1 {
		t.Errorf("warning step = %d, want 1", w.Step)
	}
	if w.Message == "" {
		t.Error("Message should not be empty")
	}
	if w.Line < 1 {
		t.Errorf("Line = %d, want >= 1", w.Line)
	}
	if w.Column < 1 {
		t.Errorf("Column = %d, want >= 1", w.Column)
	}
}
