#!/usr/bin/env bash
# Pull new code and restart: bash deploy/server/update.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
npm run db:backup
git pull --ff-only
npm ci
npm run db:migrate
npm run build
sudo systemctl restart skchicken
echo "Updated. Logs: journalctl -u skchicken -f"
