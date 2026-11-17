#!/bin/zsh
# Full fresh recording: reset demo DB + history, start demo app, record every scene.
set -e
cd ~/sk-chicken-auto
ENVFILE=${1:?demo env file}
pkill -f "next start" || true; pkill -f next-server || true; sleep 1
demo-video/reset-demo.sh $ENVFILE | tail -1
rm -f demo-video/out/state.json
(set -a; . $ENVFILE; set +a; export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh" >/dev/null; nvm use 24 >/dev/null
 nohup npx next start --hostname 127.0.0.1 -p 3100 > demo-video/out/server.log 2>&1 &)
for i in $(seq 1 40); do curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:3100/login | grep -q 200 && break; sleep 1; done
export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh" >/dev/null; nvm use 24 >/dev/null
(set -a; . $ENVFILE; set +a; node demo-video/record.mjs "${@:2}")
