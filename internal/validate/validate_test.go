package validate

import (
	"strings"
	"testing"
)

func TestSessionName(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name  string
		input string
		want  bool
	}{
		{"alphanumeric", "myapp", true},
		{"single_char", "a", true},
		{"max_length_64", strings.Repeat("x", 64), true},
		{"all_numeric", "12345", true},
		{"with_dots", "my.app", true},
		{"with_underscores", "my_app", true},
		{"with_hyphens", "my-app", true},
		{"mixed_valid", "My.App_v2-test", true},
		{"uppercase", "ALLCAPS", true},

		{"empty", "", false},
		{"too_long_65", strings.Repeat("x", 65), false},
		{"with_space", "has space", false},
		{"with_slash", "has/slash", false},
		{"with_semicolon", "has;semicolon", false},
		{"with_unicode", "café", false},
		{"with_tab", "tab\there", false},
		{"with_colon", "has:colon", false},
		{"with_newline", "has\nnewline", false},
		{"with_at", "has@sign", false},
		{"leading_hyphen_flag_injection", "-d", false},
		{"leading_hyphen_word", "-session", false},
		{"double_dash", "--", false},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			got := SessionName(tt.input)
			if got != tt.want {
				t.Errorf("SessionName(%q) = %v, want %v", tt.input, got, tt.want)
			}
		})
	}
}

func TestIconKey(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name  string
		input string
		want  bool
	}{
		{"lowercase", "terminal", true},
		{"with hyphens", "arrow-left", true},
		{"with numbers", "h2", true},
		{"all numbers", "123", true},
		{"single char", "a", true},
		{"max length 32", strings.Repeat("a", 32), true},
		{"mixed hyphens numbers", "icon-v2-alt", true},

		{"empty", "", false},
		{"too long 33", strings.Repeat("a", 33), false},
		{"uppercase", "Terminal", false},
		{"all caps", "ICON", false},
		{"with spaces", "arrow left", false},
		{"with underscore", "arrow_left", false},
		{"with dot", "icon.name", false},
		{"with at sign", "icon@name", false},
		{"with slash", "icon/name", false},
		{"with unicode", "café", false},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			got := IconKey(tt.input)
			if got != tt.want {
				t.Errorf("IconKey(%q) = %v, want %v", tt.input, got, tt.want)
			}
		})
	}
}

func TestWindowName(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name  string
		input string
		want  bool
	}{
		{"alphanumeric", "mywindow", true},
		{"with_space", "my window", true},
		{"with_dots", "my.window", true},
		{"with_hyphens", "my-window", true},
		{"with_underscores", "my_window", true},
		{"max_length_64", strings.Repeat("w", 64), true},
		{"single_char", "a", true},
		{"mixed", "Window 2.0-beta_rc", true},

		{"empty", "", false},
		{"too_long_65", strings.Repeat("w", 65), false},
		{"with_slash", "win/dow", false},
		{"with_semicolon", "win;dow", false},
		{"with_colon", "win:dow", false},
		{"with_at", "win@dow", false},
		{"leading_hyphen_flag_injection", "-d", false},
		{"leading_space", " window", false},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			got := WindowName(tt.input)
			if got != tt.want {
				t.Errorf("WindowName(%q) = %v, want %v", tt.input, got, tt.want)
			}
		})
	}
}

func TestPaneTitle(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name  string
		input string
		want  bool
	}{
		{"simple", "mytitle", true},
		{"with_spaces", "my pane title", true},
		{"with_special_chars", "pane: main (ssh)", true},
		{"with_unicode", "café-terminal", true},
		{"max_length_128", strings.Repeat("t", 128), true},
		{"single_char", "x", true},

		{"empty", "", false},
		{"too_long_129", strings.Repeat("t", 129), false},
		{"control_newline", "bad\n", false},
		{"ansi_escape", "\x1b[31mbad", false},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			got := PaneTitle(tt.input)
			if got != tt.want {
				t.Errorf("PaneTitle(%q) = %v, want %v", tt.input, got, tt.want)
			}
		})
	}
}

func TestWebhookURL(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name    string
		raw     string
		wantErr string
	}{
		{"empty_allowed", "", ""},
		{"whitespace_allowed", "   ", ""},
		{"valid_http", "http://127.0.0.1:8080/hook", ""},
		{"valid_https", "https://hooks.example.test/services/abc", ""},
		{"missing_host", "https:///hook", "absolute HTTP or HTTPS URL"},
		{"unsupported_scheme", "file:///tmp/hook", "http or https"},
		{"userinfo_rejected", "https://user:pass@example.test/hook", "userinfo"},
		{"fragment_rejected", "https://example.test/hook#frag", "fragment"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			err := WebhookURL(tc.raw)
			if tc.wantErr == "" && err != nil {
				t.Fatalf("WebhookURL(%q) unexpected error: %v", tc.raw, err)
			}
			if tc.wantErr != "" {
				if err == nil {
					t.Fatalf("WebhookURL(%q) = nil, want error containing %q", tc.raw, tc.wantErr)
				}
				if !strings.Contains(err.Error(), tc.wantErr) {
					t.Fatalf("WebhookURL(%q) error = %q, want substring %q", tc.raw, err.Error(), tc.wantErr)
				}
			}
		})
	}
}
