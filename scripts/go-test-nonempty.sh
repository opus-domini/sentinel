#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -lt 2 ]; then
	printf 'usage: %s <TestPrefix> <go test args...>\n' "$0" >&2
	exit 2
fi

test_prefix="$1"
shift

go_cmd="${GOCMD:-go}"
tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT

set +e
"$go_cmd" test -json "$@" | tee "$tmp"
status="${PIPESTATUS[0]}"
set -e
if [ "$status" -ne 0 ]; then
	exit "$status"
fi

count="$(grep '"Action":"run"' "$tmp" | grep -c '"Test":"'"$test_prefix" || true)"
if [ "$count" -eq 0 ]; then
	printf 'go test nonempty check failed: no %s* tests ran\n' "$test_prefix" >&2
	exit 1
fi

printf 'go test nonempty check passed: %s %s* test(s) ran\n' "$count" "$test_prefix"
