#!/usr/bin/env sh
# Guardrail verifying that an HTML preview lives under .work/tmp/previews/,
# carries the non-authoritative banner marker, names its source record, and works
# 100% offline over file://.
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

# Fold attribute line breaks. This is a static check, not an HTML runtime.
flat=$(tr '\r\n' '  ' < "$abs")
contains() {
  printf '%s\n' "$flat" | grep -Eiq "$1"
}
if ! contains 'data-faber-preview="non-authoritative"'; then
  echo "FAIL: missing required banner marker data-faber-preview=\"non-authoritative\": $abs" >&2
  exit 1
fi
if contains 'specs/[{]YYYY-MM[}]/[{]DD[}]-[{]slug[}]'; then
  echo "FAIL: the banner still shows the placeholder source. Name the record this preview comes from: $abs" >&2
  exit 1
fi
remote="[[:space:]]*=[[:space:]]*[\"']?[[:space:]]*(https?:)?//"
if contains "<script[^>]+src$remote"; then
  echo "FAIL: external <script src=...> is forbidden in offline previews: $abs" >&2
  exit 1
fi
if contains "<link[^>]+href$remote"; then
  echo "FAIL: external <link href=...> (CDN/fonts) is forbidden in offline previews: $abs" >&2
  exit 1
fi
if contains "<(img|video|audio|iframe|source|embed|object|image)[^>]+(src|href|data|poster|srcset)$remote"; then
  echo "FAIL: external media is forbidden in offline previews: $abs" >&2
  exit 1
fi
if contains "(@import[[:space:]]+(url\()?|url\()[[:space:]]*[\"']?[[:space:]]*(https?:)?//"; then
  echo "FAIL: external CSS @import or url is forbidden in offline previews: $abs" >&2
  exit 1
fi
if contains "type[[:space:]]*=[[:space:]]*['\"]?module(['\"[:space:]>]|$)"; then
  echo "FAIL: type=\"module\" scripts fail over file:// due to CORS; use classic inline <script>: $abs" >&2
  exit 1
fi
if contains '(^|[^[:alnum:]_])(fetch[[:space:]]*\(|XMLHttpRequest)'; then
  echo "FAIL: network fetch/XMLHttpRequest is forbidden in offline previews: $abs" >&2
  exit 1
fi

printf 'OK: file://%s\n' "$abs"
