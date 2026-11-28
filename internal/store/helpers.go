package store

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
	"time"
)

// ErrAlreadyExists reports a unique-constraint conflict on insert or update.
var ErrAlreadyExists = errors.New("record already exists")

// ErrInvalidInput reports a domain validation failure on a store write request.
var ErrInvalidInput = errors.New("invalid input")

// InputError wraps a user-facing validation message with the ErrInvalidInput
// sentinel so callers can classify it with errors.Is without parsing strings.
type InputError struct {
	Msg string
}

func (e *InputError) Error() string { return e.Msg }

func (e *InputError) Unwrap() error { return ErrInvalidInput }

func isSQLiteUniqueErr(err error) bool {
	if err == nil {
		return false
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "unique constraint") || strings.Contains(msg, "constraint failed")
}

func wrapUniqueErr(err error) error {
	if isSQLiteUniqueErr(err) {
		return fmt.Errorf("%w: %w", ErrAlreadyExists, err)
	}
	return err
}

func randomID() string {
	var raw [16]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return fmt.Sprintf("id-%d", time.Now().UnixNano())
	}
	return hex.EncodeToString(raw[:])
}

func formatStoreValueTime(ts time.Time) string {
	if ts.IsZero() {
		return ""
	}
	return ts.UTC().Format(time.RFC3339)
}

func boolToInt(v bool) int {
	if v {
		return 1
	}
	return 0
}

func sqlPlaceholders(count int) string {
	if count <= 0 {
		return ""
	}
	parts := make([]string, count)
	for i := range parts {
		parts[i] = "?"
	}
	return strings.Join(parts, ", ")
}

func stringsToAny(values []string) []any {
	out := make([]any, 0, len(values))
	for _, item := range values {
		out = append(out, item)
	}
	return out
}
