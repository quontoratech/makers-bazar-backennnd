#!/usr/bin/env bash
set -euo pipefail

APP_ROOT="${HOME}/apps/makers-bazar/backend"
NODE_BIN_DIR="${CPANEL_NODE_BIN:-/opt/alt/alt-nodejs22/root/usr/bin}"

cd "${APP_ROOT}"
git pull --ff-only origin main

if [[ -x "${NODE_BIN_DIR}/node" && -x "${NODE_BIN_DIR}/npm" ]]; then
  # Bypass CloudLinux's interactive wrapper while retaining the Node.js 22 selected in cPanel.
  export PATH="${NODE_BIN_DIR}:${PATH}"
fi

npm install
npm run build
mkdir -p tmp
touch tmp/restart.txt

# Passenger starts the new process lazily, so a restart can briefly return 5xx.
HEALTH_URL="https://api.themakersbazar.com/health"
printf 'Backend restart requested; waiting for the application to respond.\n'
for attempt in {1..24}; do
  status="$(curl --silent --output /dev/null --write-out '%{http_code}' --connect-timeout 5 --max-time 10 "${HEALTH_URL}" || true)"
  if [[ "${status}" == "200" ]]; then
    printf 'Backend deployment completed.\n'
    exit 0
  fi
  printf 'Backend health check %s/24 returned HTTP %s; waiting for startup.\n' "${attempt}" "${status:-000}"
  if [[ "${attempt}" -lt 24 ]]; then sleep 5; fi
done
printf 'Backend did not become ready. Check the cPanel application log before continuing.\n' >&2
exit 1
