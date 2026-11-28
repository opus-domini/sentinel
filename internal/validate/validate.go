// Package validate validates Sentinel API input.
package validate

import (
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/robfig/cron/v3"
)

const (
	// SessionNameFormat describes the allowed tmux session name pattern for error messages.
	SessionNameFormat = "^[A-Za-z0-9._][A-Za-z0-9._-]{0,63}$"
	// WindowNameFormat describes the allowed tmux window name pattern for error messages.
	WindowNameFormat = `^[A-Za-z0-9._][A-Za-z0-9._\- ]{0,63}$`
	// IconKeyFormat describes the allowed icon key pattern for error messages.
	IconKeyFormat = "^[a-z0-9-]{1,32}$"
)

// sessionNameRE requires an alphanumeric/dot/underscore first character so a
// name can never start with '-'. Otherwise tmux parses it as an option flag
// (e.g. rename-session passes the name as a bare positional), letting a crafted
// name like "-d" inject flags into the command.
var sessionNameRE = regexp.MustCompile(SessionNameFormat)

// SessionName reports whether name is a valid tmux session name.
func SessionName(name string) bool {
	return sessionNameRE.MatchString(name)
}

// windowNameRE allows letters, digits, dots, hyphens, underscores, and spaces,
// but (like sessionNameRE) forbids a leading '-' or ' ' so the name cannot be
// parsed as a tmux option flag.
var windowNameRE = regexp.MustCompile(WindowNameFormat)

// WindowName reports whether name is a valid tmux window name.
func WindowName(name string) bool {
	return windowNameRE.MatchString(name)
}

// paneTitleRE allows printable ASCII and common Unicode up to 128 chars.
var paneTitleRE = regexp.MustCompile(`^.{1,128}$`)

// PaneTitle reports whether title is a valid tmux pane title.
func PaneTitle(title string) bool {
	return paneTitleRE.MatchString(title) && !hasControlOrANSI(title)
}

func hasControlOrANSI(s string) bool {
	for _, r := range s {
		if r == 0x1b || r < 0x20 || r == 0x7f {
			return true
		}
	}
	return false
}

var iconKeyRE = regexp.MustCompile(IconKeyFormat)

// IconKey reports whether key is a valid session icon key.
func IconKey(key string) bool {
	return iconKeyRE.MatchString(key)
}

// WebhookURL validates an optional HTTP/HTTPS webhook destination URL.
// Empty values are accepted (webhook disabled). Userinfo and URL fragments are
// rejected to avoid leaking credentials or non-transmitted fragments.
func WebhookURL(raw string) error {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil
	}
	parsed, err := url.Parse(raw)
	if err != nil {
		return errors.New("must be an absolute HTTP or HTTPS URL")
	}
	if parsed.Scheme != "" && parsed.Scheme != "http" && parsed.Scheme != "https" {
		return errors.New("must use the http or https scheme")
	}
	if parsed.Host == "" || parsed.Scheme == "" {
		return errors.New("must be an absolute HTTP or HTTPS URL")
	}
	if parsed.User != nil {
		return errors.New("must not contain userinfo")
	}
	if parsed.Fragment != "" {
		return errors.New("must not contain a fragment")
	}
	return nil
}

var cronParser = cron.NewParser(cron.Minute | cron.Hour | cron.Dom | cron.Month | cron.Dow | cron.Descriptor)

// CronExpression validates a 5-field cron expression (or @descriptor).
// Returns nil when the expression is valid.
func CronExpression(expr string) error {
	_, err := ParseCron(expr)
	return err
}

// ParseCron validates and parses a 5-field cron expression (or @descriptor).
// Unsupported schedule prefixes (@every, TZ=, CRON_TZ=) are rejected so every
// caller enforces the same policy as CronExpression.
func ParseCron(expr string) (cron.Schedule, error) {
	trimmed := strings.TrimSpace(expr)
	upper := strings.ToUpper(trimmed)
	if strings.HasPrefix(trimmed, "@every") || strings.HasPrefix(upper, "TZ=") || strings.HasPrefix(upper, "CRON_TZ=") {
		return nil, fmt.Errorf("invalid cron expression: unsupported schedule prefix")
	}
	sched, err := cronParser.Parse(expr)
	if err != nil {
		return nil, fmt.Errorf("invalid cron expression: %w", err)
	}
	return sched, nil
}

// Timezone validates an IANA timezone string.
func Timezone(tz string) error {
	_, err := time.LoadLocation(tz)
	if err != nil {
		return fmt.Errorf("invalid timezone: %w", err)
	}
	return nil
}
