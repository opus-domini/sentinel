#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -lt 2 ] || [ -z "$1" ]; then
	printf 'usage: %s <TestPrefix> <go test args...>\n' "$0" >&2
	exit 2
fi

test_prefix="$1"
shift

# Preserve the Go exit status and the complete JSON stream. A package pass
# has no Test field. A skipped test starts but never reports a test pass.
tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT
"${GOCMD:-go}" test -json "$@" | tee "$tmp"

count="$(awk -v prefix="$test_prefix" '
	/"Action":"pass"/ && /"Test":"/ {
		split($0, fields, /"Test":"/)
		split(fields[2], name, /"/)
		if (index(name[1], prefix) == 1 && !index(name[1], "/")) passed++
	}
	END { print passed+0 }
' "$tmp")"
if [ "$count" -eq 0 ]; then
	printf 'go test nonempty check failed: no %s* tests passed\n' "$test_prefix" >&2
	exit 1
fi

printf 'go test nonempty check passed: %s %s* test(s) passed\n' "$count" "$test_prefix"
