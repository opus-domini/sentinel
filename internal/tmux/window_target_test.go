package tmux

import (
	"context"
	"errors"
	"strconv"
	"testing"
)

func FuzzWindowIdentity(f *testing.F) {
	f.Add("@9", "42/12/$8")
	f.Add("@01", "invalid")
	f.Fuzz(func(t *testing.T, id, runtime string) {
		if ValidWindowID(id) {
			n, err := strconv.ParseUint(id[1:], 10, 64)
			if err != nil || "@"+strconv.FormatUint(n, 10) != id {
				t.Fatal("accepted non-canonical ID")
			}
		}
		if v := SessionIdentity("alice", runtime); v != "" && (len(v) != 64 || v == SessionIdentity("bob", runtime)) {
			t.Fatal("invalid identity scope")
		}
	})
}

func TestWindowCommandRejectsRecycledID(t *testing.T) {
	t.Parallel()
	err := windowCommandVia(context.Background(), func(context.Context, ...string) (string, error) { return "stale\n", nil }, Window{ID: "@2", Runtime: "1/1/$2"}, "kill-window", "")
	if !errors.Is(err, ErrWindowTargetStale) {
		t.Fatalf("expected conflict, got %v", err)
	}
}

func TestGuardedTmuxCommandsRejectRecycledTargets(t *testing.T) {
	t.Parallel()
	for _, msg := range []string{"can't find window: @8", "can't find pane: %0", "stale"} {
		runner := func(context.Context, ...string) (string, error) {
			if msg == "stale" {
				return "stale", nil
			}
			return "", &Error{Kind: ErrKindCommandFailed, Msg: msg}
		}
		pane := Pane{WindowID: "@8", Runtime: "1/1/$0", PaneID: "%0"}
		if _, err := paneCommandVia(context.Background(), runner, pane, "kill-pane", ""); !errors.Is(err, ErrWindowTargetStale) {
			t.Fatalf("pane %s, got %v", msg, err)
		}
		if err := sendKeysVia(context.Background(), runner, pane, "ls", true); !errors.Is(err, ErrWindowTargetStale) {
			t.Fatalf("send %s, got %v", msg, err)
		}
		if _, err := sessionCommandVia(context.Background(), runner, Session{ID: "$0", Runtime: "1/1/$0"}, "kill-session"); !errors.Is(err, ErrWindowTargetStale) {
			t.Fatalf("session %s, got %v", msg, err)
		}
	}
}
