# Deploying to cPanel

For a VPS with Nginx instead, see `DEPLOYMENT.md`.

The POS runs as two subdomains:

```
https://pos.yourdomain.com   →  the POS screens   (static files, from pos-frontend.zip)
https://api.yourdomain.com   →  the API           (CodeIgniter, from pos-api.zip)
```

What you need from this repo:

| File | What it is |
|---|---|
| `deploy/build.sh` | Builds the two upload zips for your real addresses |
| `deploy/database/pos_clean_install.sql` | A clean database: tables, roles, permissions, units, tax rates, payment methods and one admin account |

---

## 1. Hosting checks (cPanel)

- **Select PHP Version** (or MultiPHP Manager) for the account: **PHP 8.2 or newer**, with these extensions ticked:
  `intl`, `mbstring`, `mysqli` (or `nd_mysqli`), `curl`, `json`, **`gd`** (logo on Bluetooth receipts), **`opcache`** (roughly halves every API call).
- **Domains → Create a new domain**: `pos.yourdomain.com` and `api.yourdomain.com`. Untick "share document root".
- **SSL/TLS Status → Run AutoSSL** so both have **https://**. Bluetooth printing and sign-in need it.

## 2. Build the upload files (on this PC)

```bash
bash deploy/build.sh https://pos.yourdomain.com https://api.yourdomain.com
```

It creates `deploy/out/` (ignored by git — it holds production secrets):

- `pos-frontend.zip` — the POS screens, with the API address built in
- `pos-api.zip` — the API, without dev tools, tests, this PC's logs or uploads
- `api.env` — the API's settings, with **new** random secrets

Open `api.env` and fill in the three database lines after step 3.

> The API address is built into the frontend. If it ever changes, run the build again and re-upload `pos-frontend.zip`.

## 3. Database

1. **MySQL Databases**: create a database (e.g. `pos`) and a user, then **Add User To Database** with **ALL PRIVILEGES**. cPanel adds your account prefix: `cpuser_pos`, `cpuser_posuser`.
2. **phpMyAdmin** → select the new database → **Import** → choose `deploy/database/pos_clean_install.sql` → **Go**.
3. Put the database name, user and password into `deploy/out/api.env`.

## 4. API (backend)

1. **File Manager** → in your home folder (NOT inside `public_html`) create `pos-api`, upload `pos-api.zip` there and **Extract**.
2. Upload `deploy/out/api.env` into `pos-api/` and **rename it to `.env`**. (File Manager → Settings → tick "Show Hidden Files" to see it.)
3. **Domains** → `api.yourdomain.com` → set its document root to **`pos-api/public`**.
4. Permissions: `pos-api/writable` and `pos-api/public/uploads` (and the folders inside them) must be writable by PHP — **755** on most hosts (775 if uploads fail).
5. If your plan has **Terminal** (or SSH), run once:

   ```bash
   cd ~/pos-api
   php spark migrate      # nothing to do on a fresh import; applies future updates
   php spark optimize     # caches the configuration for speed
   ```

6. Check: open `https://api.yourdomain.com/api/v1/payment-methods` in a browser. You should see a short JSON message ("Missing bearer token") — not an error page.

## 5. POS screens (frontend)

1. **File Manager** → the document root of `pos.yourdomain.com` (e.g. `pos.yourdomain.com/`) → upload `pos-frontend.zip` → **Extract** there, so `index.html` and `.htaccess` sit directly in that folder.
2. Open `https://pos.yourdomain.com`.

## 6. First sign-in

The clean database comes with one account:

| Username | Password | Role |
|---|---|---|
| `admin` | *(given to you separately — not stored in this repo)* | Dev Admin (every permission) |

1. Sign in, then **change the password** right away (account menu → Change password).
2. **Settings → Setup Guide**: business details, branches, POS terminals, invoice series, products and prices, users.
3. **Settings → Terminal Setup** on each till: the POS shortcut (silent printing), printer and "Which till is this?".

To make another admin account from Terminal instead:

```bash
php spark pos:create-admin --username yourname --name "Your Name" --password "a-long-password"
```

## Updating later

1. **Back up first**: phpMyAdmin → Export.
2. Run `bash deploy/build.sh …` again with the same addresses.
3. **API**: upload `pos-api.zip` into `pos-api/` and extract over the old files. **Keep your `.env`** — don't replace it with the new `api.env` (that one has new secrets, which would sign everyone out). Then in Terminal: `php spark migrate` and `php spark optimize`.
4. **POS screens**: extract `pos-frontend.zip` over the old files.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| POS loads but sign-in says "Failed to fetch" / network error | `CORS_ALLOWED_ORIGIN` in `.env` isn't exactly `https://pos.yourdomain.com`, or the API isn't on https |
| API address shows a 500 error page | `.env` database lines wrong, or `writable/` not writable |
| Reloading a POS page gives "404 Not Found" | `.htaccess` missing from the POS folder (hidden file — check "Show Hidden Files") |
| Logo missing on Bluetooth receipts | PHP extension `gd` not ticked |
| Everything works but feels slow | `opcache` not ticked |

---

## Updating with one command

After the first install, `deploy/deploy.sh` builds, uploads and extracts for you through the cPanel API (no SSH needed):

```bash
bash deploy/deploy.sh demo                  # test on the demo first
bash deploy/deploy.sh live                  # asks you to type "live"
bash deploy/deploy.sh live --frontend-only  # POS screens only
bash deploy/deploy.sh demo --rollback       # put the previous deploy back
```

One-time setup:

1. **cPanel → Security → Manage API Tokens → Create**: name it `pos-deploy`, and leave it with no expiry (or choose one and make a new token when it expires).
2. Copy `deploy/deploy.env.example` to `deploy/deploy.env` and paste the token in. `deploy.env` is ignored by git. Keep it private, because the token can do anything in the cPanel account.

The zips contain no `.env`, so the server keeps its database settings and secrets and nobody is signed out. Uploaded logos and photos stay. The last deployed zips are kept on the server in `~/deploy-incoming` for `--rollback`. Database changes aren't applied: run their SQL by hand first.
