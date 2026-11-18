# Free production setup (office Mac + Tailscale Funnel)

> For a cloud server that does not depend on anyone's laptop, use [DEPLOY-CLOUD-FREE.md](DEPLOY-CLOUD-FREE.md) (Oracle Cloud Always Free). This page is the alternative for an always-on office Mac.

This runs SK Chicken for real staff at zero cost:

- **Server:** the office Mac (any always-on Mac, 8 GB RAM or more).
- **Database:** PostgreSQL in Docker on the same Mac.
- **Public address:** Tailscale Funnel. It gives a permanent `https://<name>.<tailnet>.ts.net` address, so WhatsApp and Razorpay webhooks keep working after restarts.
- **Background jobs:** `npm run production` restarts the app if it crashes, runs the WhatsApp/payment worker every 3 minutes and backs up the database daily.

Upgrade path later (paid): move the same code to a VPS or cloud VM and use a managed PostgreSQL. Nothing in the app needs to change.

## 1. One-time Mac preparation

1. Keep the Mac awake: System Settings → Energy → turn on "Prevent automatic sleeping when the display is off". Also turn on "Start up automatically after a power failure".
2. Install Docker Desktop (https://www.docker.com/products/docker-desktop/). In its Settings, turn on "Start Docker Desktop when you sign in".
3. Install Node 24 with nvm (https://github.com/nvm-sh/nvm), then run `nvm install 24`.
4. Install Tailscale (https://tailscale.com/download/mac) and sign in with a free account.

## 2. Get the code

```sh
git clone https://github.com/sanjeevshrivastava326-create/sk-chicken-auto.git
cd sk-chicken-auto
npm ci
npm run setup:env          # creates .env and .env.admin with random login/database secrets
docker compose --env-file .env.admin up -d db
```

## 3. Fresh production database (no demo data)

```sh
npm run db:bootstrap       # migrations + least-privilege runtime role
```

Do **not** run `db:seed` or `db:seed:trading` in production.

## 4. Public HTTPS address

```sh
/Applications/Tailscale.app/Contents/MacOS/Tailscale funnel --bg 3000
```

The command prints the address, for example `https://sk-office.tail1234.ts.net`. Funnel stays on after a reboot.

## 5. Production settings in `.env`

Edit `.env` and set these (replace the address with yours):

```
BETTER_AUTH_URL=https://sk-office.tail1234.ts.net
PUBLIC_APP_URL=https://sk-office.tail1234.ts.net
ALLOW_DEMO_SEED=false
SEED_PASSWORD=
INTEGRATION_WORKER_TOKEN=<output of: openssl rand -hex 32>
DOCUMENT_LINK_SECRET=<output of another: openssl rand -hex 32>
```

Then create the owner and staff logins (12+ character passwords), once per person:

```sh
NEW_USER_NAME="Owner name" NEW_USER_EMAIL=owner@example.com NEW_USER_ROLE=OWNER NEW_USER_PASSWORD='choose-a-long-password' npm run user:create
```

Roles: OWNER, SALES, DRIVER, ACCOUNTANT.

## 6. Build and start automatically

```sh
npm run build
sh deploy/mac/install.sh   # starts now and at every login
```

- Logs: `.local/production.log`
- Stop: `launchctl bootout gui/$(id -u)/com.skchicken.app`
- After pulling new code: `git pull && npm ci && npm run db:migrate && npm run build`, then run `sh deploy/mac/install.sh` again.

## 7. Phones

Open the address in Chrome (Android) or Safari (iPhone), then tap "Add to Home screen" (Chrome menu ⋮, or the Safari Share button). The app opens full screen like a normal app. Without internet it shows an offline page; business data is never cached on the phone.

## 8. Integrations

| What                      | Settings in `.env`                                                 | Guide                                                                                                          |
| ------------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| WhatsApp (Meta Cloud API) | `WHATSAPP_PROVIDER=meta` and the 4 Meta values                     | [PHASE-4-EXTERNAL-CHECKLIST.md](PHASE-4-EXTERNAL-CHECKLIST.md). Webhook URL: `<address>/api/webhooks/whatsapp` |
| Razorpay payment links    | `PAYMENT_PROVIDER=razorpay` with `rzp_test_` keys, later live keys | [PHASE-4-EXTERNAL-CHECKLIST.md](PHASE-4-EXTERNAL-CHECKLIST.md)                                                 |
| Ask AI                    | `GEMINI_API_KEY` from https://aistudio.google.com/apikey           | [PHASE-5-IMPLEMENTATION.md](PHASE-5-IMPLEMENTATION.md)                                                         |

Restart after changing `.env` by running `sh deploy/mac/install.sh` again. Live WhatsApp and live payments still need `WHATSAPP_LIVE_APPROVED=true` or `PAYMENT_LIVE_APPROVED=true`, set only with the Owner's written approval.

## 9. Backups

- `npm run production` writes a backup every day after 01:00 IST to `.local/backups/` and keeps 14 of them. Run one manually with `npm run db:backup`.
- **Copy backups off the Mac** at least weekly (a USB drive, or a synced Google Drive or iCloud folder). Set `BACKUP_DIR` to a synced folder to automate this.
- Restore test (do this once a month, into a scratch database):

```sh
docker compose --env-file .env.admin exec -T db createdb -U skchicken restore_check
docker compose --env-file .env.admin exec -T db pg_restore --no-owner -U skchicken -d restore_check < .local/backups/<file>.dump
```

## Limits of the free setup

- If the Mac is off, asleep or offline, nobody can use the app and webhooks are retried later by Meta and Razorpay.
- One machine means no high availability. Keep off-machine backups.
- The Tailscale Funnel bandwidth is suitable for a small business, not for heavy public traffic.
- Physical pilot checks (cash, stock, printers, real phones) and the accountant's sign-off on GST and profit are still required before relying on reports.
