package tmux

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"regexp"
	"strings"
)

// Runtime identifies a tmux server incarnation and one session within it.
// Only its account-scoped digest crosses the HTTP boundary.
var runtimePattern = regexp.MustCompile(`^[0-9]+/[0-9]+/\$[0-9]+$`)
var paneIDPattern = regexp.MustCompile(`^%(0|[1-9][0-9]{0,9})$`)

// ValidPaneID checks a tmux runtime pane identifier.
func ValidPaneID(id string) bool { return paneIDPattern.MatchString(id) }

var windowIDPattern = regexp.MustCompile(`^@(0|[1-9][0-9]{0,9})$`)

// ErrWindowTargetStale signals a recycled or missing target.
var ErrWindowTargetStale = errors.New("window target no longer belongs to this session")

// ValidWindowID reports whether id is a canonical tmux window identifier.
func ValidWindowID(id string) bool { return windowIDPattern.MatchString(id) }

// SessionIdentity returns the account-bound digest of a live session.
func SessionIdentity(user, runtime string) string {
	if !runtimePattern.MatchString(runtime) {
		return ""
	}
	return fmt.Sprintf("%x", sha256.Sum256([]byte(user+"\x00"+runtime)))
}

// Check again inside the tmux command queue. A server restart can recycle
// both the session and the window number after HTTP validation.
func windowCommandVia(ctx context.Context, runFn runnerFunc, window Window, action, name string) error {
	suffix := ""
	if name != "" {
		suffix = " -- " + quoteTargetArgument(name)
	}
	_, err := targetCommandVia(ctx, runFn, window.Runtime, window.ID, "", action, suffix)
	return err
}

func quoteTargetArgument(value string) string {
	return "'" + strings.ReplaceAll(value, "'", "'\\''") + "'"
}

func targetCommandVia(ctx context.Context, runFn runnerFunc, runtimeID, windowID, paneID, action, suffix string) (string, error) {
	if !ValidWindowID(windowID) || !runtimePattern.MatchString(runtimeID) || (paneID != "" && !ValidPaneID(paneID)) {
		return "", ErrWindowTargetStale
	}
	target := runtimeID[strings.LastIndexByte(runtimeID, '/')+1:] + ":" + windowID
	format := runtimeFormat + "/#{window_id}"
	expected := runtimeID + "/" + windowID
	if paneID != "" {
		target += "." + paneID
		format += "/#{pane_id}"
		expected += "/" + paneID
	}
	command := action + " -t " + quoteTargetArgument(target) + suffix
	if action == "select-pane" && suffix == "" {
		command = "select-window -t " + quoteTargetArgument(strings.SplitN(target, ".", 2)[0]) + " ; " + command
	}
	return runGuarded(ctx, runFn, target, format, expected, command)
}

func sessionCommandVia(ctx context.Context, runFn runnerFunc, session Session, command string) (string, error) {
	if !validSessionID(session.ID) || !runtimePattern.MatchString(session.Runtime) || !strings.HasSuffix(session.Runtime, "/"+session.ID) {
		return "", ErrWindowTargetStale
	}
	return runGuarded(ctx, runFn, session.ID, runtimeFormat, session.Runtime, command)
}

func runGuarded(ctx context.Context, runFn runnerFunc, target, format, expected, command string) (string, error) {
	guard := "#{==:" + format + "," + expected + "}"
	out, err := runFn(ctx, "if-shell", "-F", "-t", target, guard, command, "display-message -p stale")
	var failure *Error
	if (err == nil && strings.TrimSpace(out) == "stale") ||
		(errors.As(err, &failure) && (strings.Contains(failure.Msg, "can't find window") || strings.Contains(failure.Msg, "can't find pane"))) {
		return "", ErrWindowTargetStale
	}
	return out, err
}

func paneCommandVia(ctx context.Context, runFn runnerFunc, pane Pane, action, suffix string) (string, error) {
	if !ValidPaneID(pane.PaneID) {
		return "", ErrWindowTargetStale
	}
	return targetCommandVia(ctx, runFn, pane.Runtime, pane.WindowID, pane.PaneID, action, suffix)
}

// Pane returns the exact initial pane of the newly created window.
func (w NewWindowResult) Pane() Pane {
	return Pane{WindowID: w.ID, Runtime: w.Runtime, WindowIndex: w.Index, PaneID: w.PaneID}
}
