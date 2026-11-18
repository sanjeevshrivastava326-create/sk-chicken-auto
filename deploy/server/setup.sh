#!/usr/bin/env bash
# One-time setup of SK Chicken on a fresh Ubuntu 24.04 server (Oracle Cloud
# Always Free, or any VPS). Run from the cloned repository as a sudo user:
#   bash deploy/server/setup.sh <domain>
# <domain> is the address staff will open, e.g. 140-238-1-2.sslip.io (free,
# no signup: your server's public IP with dashes) or your own domain.
# Safe to run again: it skips what is already done and never overwrites secrets.
set -euo pipefail
DOMAIN="${1:?usage: bash deploy/server/setup.sh <domain>}"
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$REPO"
say() { printf '\n==> %s\n' "$*"; }

say "System packages"
sudo apt-get update -y
sudo apt-get install -y ca-certificates curl git gnupg debian-keyring debian-archive-keyring apt-transport-https

if ! command -v docker >/dev/null; then
  say "Docker"
  curl -fsSL https://get.docker.com | sudo sh
  sudo usermod -aG docker "$USER"
fi

if ! node -v 2>/dev/null | grep -q '^v24'; then
  say "Node.js 24"
  curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi

if ! command -v caddy >/dev/null; then
  say "Caddy (automatic HTTPS)"
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | sudo gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt | sudo tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  sudo apt-get update -y
  sudo apt-get install -y caddy
fi

# Oracle's Ubuntu images block web ports in iptables; open 80 and 443.
if sudo iptables -L INPUT -n 2>/dev/null | grep -q REJECT; then
  say "Opening ports 80 and 443"
  for p in 80 443; do
    sudo iptables -C INPUT -p tcp --dport "$p" -m state --state NEW -j ACCEPT 2>/dev/null ||
      sudo iptables -I INPUT 5 -p tcp --dport "$p" -m state --state NEW -j ACCEPT
  done
  sudo apt-get install -y iptables-persistent >/dev/null 2>&1 || true
  sudo netfilter-persistent save || true
fi

say "App dependencies and PDF browser"
npm ci
sudo npx playwright install-deps chromium
npx playwright install chromium

say "Environment files"
[ -f .env ] || npm run setup:env
set_env() { # set_env KEY VALUE: replace the line or append it
  if grep -q "^$1=" .env; then sed -i "s#^$1=.*#$1=$2#" .env; else echo "$1=$2" >>.env; fi
}
get_env() { grep "^$1=" .env | cut -d= -f2- || true; }
set_env BETTER_AUTH_URL "https://$DOMAIN"
set_env PUBLIC_APP_URL "https://$DOMAIN"
set_env ALLOW_DEMO_SEED false
set_env SEED_PASSWORD ""
set_env PDF_BROWSER_CHANNEL chromium
[ -n "$(get_env INTEGRATION_WORKER_TOKEN)" ] || set_env INTEGRATION_WORKER_TOKEN "$(openssl rand -hex 32)"
[ -n "$(get_env DOCUMENT_LINK_SECRET)" ] || set_env DOCUMENT_LINK_SECRET "$(openssl rand -hex 32)"
[ -n "$(get_env WHATSAPP_VERIFY_TOKEN)" ] || set_env WHATSAPP_VERIFY_TOKEN "$(openssl rand -hex 24)"
chmod 600 .env .env.admin

say "Database"
sudo docker compose --env-file .env.admin up -d db
until sudo docker compose --env-file .env.admin exec -T db pg_isready -q; do sleep 2; done
npm run db:bootstrap

say "Build"
npm run build

say "HTTPS for $DOMAIN"
printf '%s {\n\treverse_proxy 127.0.0.1:3000\n\tencode gzip\n}\n' "$DOMAIN" | sudo tee /etc/caddy/Caddyfile >/dev/null
sudo systemctl reload caddy || sudo systemctl restart caddy

say "Service (starts on boot, restarts on crash)"
sudo tee /etc/systemd/system/skchicken.service >/dev/null <<UNIT
[Unit]
Description=SK Chicken business desk
After=network-online.target docker.service
Wants=network-online.target

[Service]
User=$USER
WorkingDirectory=$REPO
Environment=PATH=$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin
ExecStart=$(command -v node) scripts/production.mjs
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload
sudo systemctl enable --now skchicken
sudo systemctl restart skchicken

say "Done"
echo "Open https://$DOMAIN (HTTPS can take a minute the first time)."
echo "Create the owner login next (see docs/DEPLOY-CLOUD-FREE.md step 5)."
echo "Logs: journalctl -u skchicken -f"
