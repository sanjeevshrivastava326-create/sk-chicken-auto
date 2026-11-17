#!/bin/zsh
# Recreates skchicken_demo from the clean main database and seeds demo history.
# The demo app on port 3100 must be stopped first (template copy needs no connections).
set -e
cd ~/sk-chicken-auto
ENVFILE=${1:?demo env file}
export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh" >/dev/null; nvm use 24 >/dev/null
docker compose --env-file .env.admin exec -T db psql -U skchicken -d postgres -q \
  -c 'DROP DATABASE IF EXISTS skchicken_demo WITH (FORCE)' \
  -c 'CREATE DATABASE skchicken_demo TEMPLATE skchicken'
(set -a; . $ENVFILE; set +a; unset WHATSAPP_PROVIDER; node demo-video/run.mjs demo-video/seed.ts)
