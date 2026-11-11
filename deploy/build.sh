#!/usr/bin/env bash
# Builds the two upload packages for cPanel.
#
#   bash deploy/build.sh https://pos.yourdomain.com https://api.yourdomain.com
#   bash deploy/build.sh https://pos.yourdomain.com https://api.yourdomain.com --frontend-only
#        (an update to the POS screens only: rebuilds pos-frontend.zip, keeps api.env)
#
# Produces, in deploy/out/:
#   pos-frontend.zip  -> extract into the POS subdomain's folder
#   pos-api.zip       -> extract into a folder OUTSIDE public_html (e.g. ~/pos-api)
#   api.env           -> the backend .env, with NEW secrets generated for
#                        production; fill in the 3 database lines, then
#                        upload it as ~/pos-api/.env
#
# Needs: Node/npm, PHP + Composer on PATH, and Windows 10+ (its built-in tar makes the zips).
# Read deploy/CPANEL.md for the cPanel side.
set -euo pipefail

POS_URL="${1:-}"
API_URL="${2:-}"
if [[ -z "$POS_URL" || -z "$API_URL" ]]; then
  echo "Usage: bash deploy/build.sh https://pos.yourdomain.com https://api.yourdomain.com" >&2
  exit 1
fi
POS_URL="${POS_URL%/}"
API_URL="${API_URL%/}"
for u in "$POS_URL" "$API_URL"; do
  [[ "$u" == https://* ]] || { echo "Use https:// addresses (Bluetooth printing and secure sign-in need it): $u" >&2; exit 1; }
done

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# OUT_DIR: deploy.sh builds each site into its own folder so it never
# touches deploy/out (the live site's hand-upload package).
OUT="${OUT_DIR:-$ROOT/deploy/out}"
STAGE="$OUT/stage"

echo "== 1/3 Frontend: building for $API_URL/api/v1"
(
  cd "$ROOT/frontend"
  # Vite bakes the API address into the build.
  VITE_API_URL="$API_URL/api/v1" npm run build
)
[[ -f "$ROOT/frontend/dist/.htaccess" ]] || { echo "dist/.htaccess missing (frontend/public/.htaccess)" >&2; exit 1; }

# --frontend-only: an update to the POS screens alone. Rebuilds just
# pos-frontend.zip and leaves api.env (your filled-in production settings)
# and pos-api.zip exactly as they are.
if [[ "${3:-}" == "--frontend-only" ]]; then
  mkdir -p "$OUT"
  rm -f "$OUT/pos-frontend.zip"
  (cd "$ROOT/frontend/dist" && shopt -s dotglob nullglob && /c/Windows/System32/tar.exe -a -c -f "$(cygpath -w "$OUT/pos-frontend.zip")" *)
  echo
  echo "Done — deploy/out/pos-frontend.zip rebuilt (api.env and pos-api.zip untouched)."
  echo "Upload it to the POS subdomain's folder and extract over the old files."
  exit 0
fi

rm -rf "$OUT"
mkdir -p "$STAGE"

echo "== 2/3 Backend: staging without dev tools, tests or local data"
API_STAGE="$STAGE/pos-api"
mkdir -p "$API_STAGE"
cp -r "$ROOT/backend/app" "$ROOT/backend/public" "$ROOT/backend/spark" "$ROOT/backend/composer.json" "$ROOT/backend/composer.lock" "$API_STAGE/"
[[ -f "$ROOT/backend/preload.php" ]] && cp "$ROOT/backend/preload.php" "$API_STAGE/"
cp -r "$ROOT/backend/vendor" "$API_STAGE/"
# writable/: the folder layout only, none of this PC's caches, logs or debug files.
for d in cache logs session uploads debugbar; do
  mkdir -p "$API_STAGE/writable/$d"
  [[ -f "$ROOT/backend/writable/$d/index.html" ]] && cp "$ROOT/backend/writable/$d/index.html" "$API_STAGE/writable/$d/"
done
[[ -f "$ROOT/backend/writable/.htaccess" ]] && cp "$ROOT/backend/writable/.htaccess" "$API_STAGE/writable/"
[[ -f "$ROOT/backend/writable/index.html" ]] && cp "$ROOT/backend/writable/index.html" "$API_STAGE/writable/"
# Lets the API work with its document root on the folder itself (cPanel's
# default for a new subdomain) as well as on public/: passes every request
# into public/ so .env, app/ and writable/ are never served.
cp "$ROOT/deploy/api-root.htaccess" "$API_STAGE/.htaccess"
# This PC's uploaded logos and product photos don't belong on a clean install.
rm -rf "$API_STAGE/public/uploads"
mkdir -p "$API_STAGE/public/uploads/companies" "$API_STAGE/public/uploads/products"
# The development-only command that wipes transactions.
rm -f "$API_STAGE/app/Commands/ResetTransactions.php"
(
  cd "$API_STAGE"
  composer install --no-dev --optimize-autoloader --no-interaction --quiet
)

echo "== 3/3 Production settings (api.env) with fresh secrets"
secret() { node -e "console.log(require('crypto').randomBytes($1).toString('hex'))"; }
cat > "$OUT/api.env" <<EOF
#--------------------------------------------------------------------
# PRODUCTION — upload as .env in the backend folder (e.g. ~/pos-api/.env)
# Generated $(date '+%Y-%m-%d %H:%M'). Keep it private; never commit it.
#--------------------------------------------------------------------
CI_ENVIRONMENT = production

app.baseURL = '$API_URL/'
app.forceGlobalSecureRequests = true

# Fill these in from cPanel → MySQL Databases (cPanel adds a prefix,
# e.g. cpuser_pos and cpuser_posuser).
database.default.hostname = localhost
database.default.database = CPANEL_DB_NAME
database.default.username = CPANEL_DB_USER
database.default.password = CPANEL_DB_PASSWORD
database.default.DBDriver = MySQLi
database.default.DBPrefix =
database.default.port = 3306

encryption.key = hex2bin:$(secret 32)

JWT_SECRET = $(secret 48)
SESSION_SECRET = $(secret 48)

# The POS address — the only site allowed to call this API.
CORS_ALLOWED_ORIGIN = $POS_URL
EOF

echo "== Zipping"
zip_dir() { # $1 = folder whose CONTENTS go in the zip, $2 = zip path
  # Windows' own bsdtar writes a standard zip with forward-slash paths —
  # PowerShell's Compress-Archive writes backslashes, which Linux hosts
  # (cPanel) can unpack as literal "app\Config\App.php" file names.
  # dotglob: hidden files (.htaccess) go in too.
  (cd "$1" && shopt -s dotglob nullglob && /c/Windows/System32/tar.exe -a -c -f "$(cygpath -w "$2")" *)
}
zip_dir "$ROOT/frontend/dist" "$OUT/pos-frontend.zip"
zip_dir "$API_STAGE" "$OUT/pos-api.zip"
rm -rf "$STAGE"

echo
echo "Done — deploy/out/:"
ls -la "$OUT"
echo
echo "Next: fill in the database lines in deploy/out/api.env, then follow deploy/CPANEL.md."
