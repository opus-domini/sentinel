package runbook

import (
	"errors"
	"strings"

	"mvdan.cc/sh/v3/syntax"

	"github.com/opus-domini/sentinel/internal/store"
)

// ShellWarning describes a syntax issue found in a shell command or script.
type ShellWarning struct {
	Step    int    `json:"step"`
	Line    int    `json:"line"`
	Column  int    `json:"column"`
	Message string `json:"message"`
}

// ShellWarnings returns non-blocking shell syntax warnings for persisted
// runbook steps.
func ShellWarnings(steps []store.OpsRunbookStep) []ShellWarning {
	var warnings []ShellWarning
	for index, step := range steps {
		var src string
		switch step.Type {
		case stepTypeRun:
			src = step.Command
		case stepTypeScript:
			src = step.Script
		default:
			continue
		}
		if w := validateShell(index, src); len(w) > 0 {
			warnings = append(warnings, w...)
		}
	}
	return warnings
}

func validateShell(step int, src string) []ShellWarning {
	src = strings.TrimSpace(src)
	if src == "" {
		return nil
	}

	parser := syntax.NewParser(syntax.KeepComments(true))
	_, err := parser.Parse(strings.NewReader(src), "")
	if err == nil {
		return nil
	}

	w := ShellWarning{
		Step:    step,
		Line:    1,
		Column:  1,
		Message: err.Error(),
	}

	var pe syntax.ParseError
	if errors.As(err, &pe) {
		w.Line = int(pe.Pos.Line())
		w.Column = int(pe.Pos.Col())
		w.Message = pe.Text
	}

	return []ShellWarning{w}
}
