#!/usr/bin/env bash
# Builds and deploys one site to cPanel through the cPanel API, in one command.
#
#   bash deploy/deploy.sh demo
#   bash deploy/deploy.sh live
#   bash deploy/deploy.sh live --frontend-only   (POS screens only)
#   bash deploy/deploy.sh demo --rollback        (puts the previous deploy back)
#
# Needs deploy/deploy.env (copy deploy.env.example) with a cPanel API token
# (cPanel → Security → Manage API Tokens). No SSH needed.
#
# What it does:
#   1. checks the token and that the site's folders are the right ones
#   2. builds the site's zips with build.sh, into deploy/out-auto-<site>/
#   3. keeps the last deployed zips on the server as *.prev.zip (for --rollback)
#   4. uploads the new zips to ~/deploy-incoming and extracts them over the
#      API and POS folders
#   5. checks both addresses answer and the POS serves the new build
#
# The zips hold no .env, so the server keeps its database settings and
# secrets (nobody is signed out), and uploaded logos and photos stay.
# Database changes aren't run: do those by hand (SQL in phpMyAdmin).
set -euo pipefail

SITE="${1:-}"
shift || true
FRONTEND_ONLY=0
ROLLBACK=0
ASSUME_YES=0
for arg in "$@"; do
  case "$arg" in
    --frontend-only) FRONTEND_ONLY=1 ;;
    --rollback) ROLLBACK=1 ;;
    --yes) ASSUME_YES=1 ;;
    *) echo "Unknown option: $arg" >&2; exit 1 ;;
  esac
done
if [[ "$SITE" != "demo" && "$SITE" != "live" ]]; then
  echo "Usage: bash deploy/deploy.sh demo|live [--frontend-only] [--rollback] [--yes]" >&2
  exit 1
fi

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CONFIG="$ROOT/deploy/deploy.env"
[[ -f "$CONFIG" ]] || { echo "Missing deploy/deploy.env — copy deploy/deploy.env.example and fill it in." >&2; exit 1; }
# tr: the file may have been saved with Windows line endings.
# shellcheck source=/dev/null
source <(tr -d '\r' < "$CONFIG")

PREFIX="$(echo "$SITE" | tr '[:lower:]' '[:upper:]')"
var() { local name="${PREFIX}_$1"; echo "${!name:-}"; }
POS_URL="$(var POS_URL)"
API_URL="$(var API_URL)"
FRONTEND_DIR="$(var FRONTEND_DIR)"
API_DIR="$(var API_DIR)"
for v in CPANEL_HOST CPANEL_USER CPANEL_TOKEN POS_URL API_URL FRONTEND_DIR API_DIR; do
  [[ -n "${!v:-}" && "${!v}" != PASTE_* ]] || { echo "Set $v (or ${PREFIX}_$v) in deploy/deploy.env" >&2; exit 1; }
done
BASE="https://$CPANEL_HOST:${CPANEL_PORT:-2083}"
AUTH="Authorization: cpanel $CPANEL_USER:$CPANEL_TOKEN"
IN="deploy-incoming"   # on the server, in the home folder

# --- cPanel API helpers ------------------------------------------------------
# Git Bash rewrites arguments that look like /home/... into Windows paths;
# the server paths in these calls must reach cPanel as they are.
curl() { MSYS_NO_PATHCONV=1 command curl "$@"; }
# Runs JS against the JSON on stdin as `r` (stdin: an extract's reply lists
# every file, too long for a command-line argument).
json_check() { node -e "let s='';process.stdin.on('data',c=>s+=c).on('end',()=>{const r=JSON.parse(s);$1})"; }
# UAPI: /execute/Module/function. Prints the JSON; fails on status 0.
uapi() {
  local fn="$1"; shift
  local args=() res
  for kv in "$@"; do args+=(--data-urlencode "$kv"); done
  res="$(curl -sS -G -H "$AUTH" "$BASE/execute/$fn" "${args[@]}")" || return 1
  json_check 'if(!r.status){console.error((r.errors||[]).join("; ")||"cPanel API call failed"); process.exit(1)}' <<<"$res" || return 1
  printf '%s' "$res"
}
# API 2 Fileman (mkdir, fileop): the only API that extracts, renames and deletes.
api2() {
  local fn="$1"; shift
  local args=(-d cpanel_jsonapi_apiversion=2 -d cpanel_jsonapi_module=Fileman -d "cpanel_jsonapi_func=$fn") res
  for kv in "$@"; do args+=(--data-urlencode "$kv"); done
  res="$(curl -sS -G -H "$AUTH" "$BASE/json-api/cpanel" "${args[@]}")" || return 1
  json_check '
    const c=r.cpanelresult||{}, d=(c.data||[])[0]||{};
    if(c.error||(c.event&&!c.event.result)||d.result===0){console.error(c.error||d.reason||"cPanel API call failed"); process.exit(1)}' <<<"$res"
}
# Names in a folder on the server, one per line (hidden ones included).
list_names() {
  local json
  json="$(uapi Fileman/list_files "dir=$1" show_hidden=1 include_mime=0)" || return 1
  json_check 'for(const f of r.data||[])console.log(f.file)' <<<"$json"
}
has() { grep -qx "$2" <<<"$1"; }
# fileop takes full paths: a relative destination is read from the
# source's folder, not the home folder. $RHOME is set once the token works.
fileop() { local op="$1" src="$2" dest="${3:-}"; api2 fileop "op=$op" "sourcefiles=$RHOME/$src" ${dest:+"destfiles=$RHOME/$dest"} doubledecode=0; }
extract() { fileop extract "$1" "$2"; }
# -----------------------------------------------------------------------------

if [[ "$SITE" == "live" && "$ASSUME_YES" != 1 ]]; then
  what="Deploy to"; [[ "$ROLLBACK" == 1 ]] && what="Roll back"
  read -r -p "$what LIVE ($POS_URL)? Type 'live' to continue: " answer
  [[ "$answer" == "live" ]] || { echo "Cancelled."; exit 1; }
fi

echo "== Checking the cPanel token and the server folders"
# Fails here, before the build, on a wrong token or folder.
api_names="$(list_names "$API_DIR")" || { echo "Can't read ~/$API_DIR — check CPANEL_* and ${PREFIX}_API_DIR" >&2; exit 1; }
RHOME="$(uapi Fileman/list_files "dir=$API_DIR" | json_check 'console.log((r.data||[])[0].path)')"
RHOME="${RHOME%/"$API_DIR"}"   # e.g. /home3/executep
{ has "$api_names" spark && has "$api_names" .env; } || { echo "~/$API_DIR isn't the API folder (no spark or .env there)" >&2; exit 1; }
front_names="$(list_names "$FRONTEND_DIR")" || { echo "Can't read ~/$FRONTEND_DIR" >&2; exit 1; }
has "$front_names" index.html || { echo "~/$FRONTEND_DIR isn't the POS folder (no index.html there)" >&2; exit 1; }
api2 mkdir path=. "name=$IN" >/dev/null 2>&1 || true   # fails harmlessly when it already exists
incoming="$(list_names "$IN")"

check_sites() {
  echo "== Checking the sites"
  local fail=0 code
  code="$(curl -s -o /dev/null -w '%{http_code}' "$API_URL/api/v1/auth/me" || true)"
  # Signed out, a working API answers 401; 500 or 404 means something broke.
  if [[ "$code" == 401 ]]; then echo "API  OK ($code)"; else echo "API  PROBLEM: $API_URL answered $code (expected 401)"; fail=1; fi
  code="$(curl -s -o /dev/null -w '%{http_code}' "$POS_URL/" || true)"
  if [[ "$code" == 200 ]]; then echo "POS  OK ($code)"; else echo "POS  PROBLEM: $POS_URL answered $code (expected 200)"; fail=1; fi
  if [[ -n "${1:-}" ]]; then
    # The served index.html names the new build's bundle when the extract really replaced it.
    local bundle; bundle="$(grep -o 'assets/index-[^"]*\.js' "$1" | head -1)"
    if curl -s "$POS_URL/?nocache=$RANDOM" | grep -q "$bundle"; then echo "POS  serving the new build ($bundle)"; else echo "POS  PROBLEM: still serving an older build"; fail=1; fi
  fi
  return $fail
}

if [[ "$ROLLBACK" == 1 ]]; then
  has "$incoming" "$SITE-pos-frontend.prev.zip" || { echo "No previous deploy kept on the server to roll back to." >&2; exit 1; }
  echo "== Rolling back $SITE to the previous deploy"
  if has "$incoming" "$SITE-pos-api.prev.zip"; then
    extract "$IN/$SITE-pos-api.prev.zip" "$API_DIR"; echo "API restored"
  fi
  extract "$IN/$SITE-pos-frontend.prev.zip" "$FRONTEND_DIR"; echo "POS restored"
  check_sites
  exit $?
fi

OUT="$ROOT/deploy/out-auto-$SITE"
echo "== Building $SITE"
if [[ "$FRONTEND_ONLY" == 1 ]]; then
  OUT_DIR="$OUT" bash "$ROOT/deploy/build.sh" "$POS_URL" "$API_URL" --frontend-only
  KINDS=(frontend)
else
  OUT_DIR="$OUT" bash "$ROOT/deploy/build.sh" "$POS_URL" "$API_URL"
  # build.sh writes fresh secrets for a new install; the server keeps its own .env.
  rm -f "$OUT/api.env"
  KINDS=(api frontend)
fi

echo "== Uploading"
for kind in "${KINDS[@]}"; do
  name="$SITE-pos-$kind.zip"
  prev="$SITE-pos-$kind.prev.zip"
  if [[ "$kind" == api ]]; then site_dir="$API_DIR"; site_names="$api_names"; else site_dir="$FRONTEND_DIR"; site_names="$front_names"; fi
  # The zip deployed last time becomes the rollback copy.
  if has "$incoming" "$name"; then
    has "$incoming" "$prev" && fileop unlink "$IN/$prev"
    fileop rename "$IN/$name" "$IN/$prev"
  elif ! has "$incoming" "$prev" && has "$site_names" "pos-$kind.zip"; then
    # First automated deploy: the zip uploaded by hand into the site folder is what's running now.
    fileop copy "$site_dir/pos-$kind.zip" "$IN"
    fileop rename "$IN/pos-$kind.zip" "$IN/$prev"
  fi
  mv "$OUT/pos-$kind.zip" "$OUT/$name"
  res="$(curl -sS -H "$AUTH" "$BASE/execute/Fileman/upload_files" -F "dir=$IN" -F overwrite=1 -F "file-1=@$(cygpath -w "$OUT/$name")")"
  json_check 'if(!r.status||!r.data||r.data.succeeded<1){console.error((r.errors||[]).join("; ")||JSON.stringify(r.data)); process.exit(1)}' <<<"$res" \
    || { echo "Upload of $name failed" >&2; exit 1; }
  echo "Uploaded $name"
done

echo "== Installing"
for kind in "${KINDS[@]}"; do
  if [[ "$kind" == api ]]; then dest="$API_DIR"; else dest="$FRONTEND_DIR"; fi
  extract "$IN/$SITE-pos-$kind.zip" "$dest"
  echo "Extracted into ~/$dest"
done

cp "$ROOT/frontend/dist/index.html" "$OUT/index.html"
if check_sites "$OUT/index.html"; then
  rm -rf "$OUT"
  echo
  echo "Done — $SITE deployed. Refresh the POS (or reopen the installed app) to load it."
else
  rm -rf "$OUT"
  echo
  echo "Something's wrong. To put the previous deploy back:  bash deploy/deploy.sh $SITE --rollback"
  exit 1
fi
