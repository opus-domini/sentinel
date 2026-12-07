#!/usr/bin/env sh
# Guardrail verifying that an HTML preview lives under .work/tmp/previews/,
# carries the non-authoritative banner marker, and works 100% offline over file://.
set -eu

if [ "$#" -ne 1 ]; then
  echo "Usage: $0 <path-to-preview.html>" >&2
  exit 64
fi

target="$1"

if [ -L "$target" ]; then
  echo "FAIL: symlink previews are not allowed: $target" >&2
  exit 1
fi
if [ ! -f "$target" ] || [ ! -s "$target" ]; then
  echo "FAIL: preview file missing or empty: $target" >&2
  exit 1
fi

dir=$(CDPATH='' cd -- "$(dirname -- "$target")" && pwd -P)
base=$(basename -- "$target")
abs="${dir}/${base}"

case "$abs" in
  */.work/tmp/previews/*.html|*/.work/tmp/previews/*.htm) ;;
  *)
    echo "FAIL: preview must live inside .work/tmp/previews/ and end in .html or .htm: $abs" >&2
    exit 1
    ;;
esac

if ! grep -qF 'data-faber-preview="non-authoritative"' "$abs"; then
  echo "FAIL: missing required banner marker data-faber-preview=\"non-authoritative\": $abs" >&2
  exit 1
fi
if grep -Eiq '<script[^>]+src=["'\'']?(https?:)?//' "$abs"; then
  echo "FAIL: external <script src=...> is forbidden in offline previews: $abs" >&2
  exit 1
fi
if grep -Eiq '<link[^>]+href=["'\'']?(https?:)?//' "$abs"; then
  echo "FAIL: external <link href=...> (CDN/fonts) is forbidden in offline previews: $abs" >&2
  exit 1
fi
if grep -Eiq '@import[[:space:]]+(url\()?["'\'']?(https?:)?//' "$abs"; then
  echo "FAIL: external CSS @import is forbidden in offline previews: $abs" >&2
  exit 1
fi
if grep -Eiq 'type=["'\'']module["'\'']' "$abs"; then
  echo "FAIL: type=\"module\" scripts fail over file:// due to CORS; use classic inline <script>: $abs" >&2
  exit 1
fi
if grep -Eiq '(^|[^[:alnum:]_])(fetch[[:space:]]*\(|XMLHttpRequest)' "$abs"; then
  echo "FAIL: network fetch/XMLHttpRequest is forbidden in offline previews: $abs" >&2
  exit 1
fi

printf 'OK: file://%s\n' "$abs"
