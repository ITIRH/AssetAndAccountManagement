#!/usr/bin/env bash
set -euo pipefail

DATA_DIR="${APAMA_DATA_DIR:-/app/data}"
mkdir -p "${DATA_DIR}" "${DATA_DIR}/apama-history-archive" "${DATA_DIR}/.browser-profile"

# Clean stale Chromium lock files if container restarted unexpectedly
rm -f "${DATA_DIR}/.browser-profile/SingletonLock" \
      "${DATA_DIR}/.browser-profile/SingletonSocket" \
      "${DATA_DIR}/.browser-profile/SingletonCookie" \
      /tmp/.X99-lock /tmp/.X11-unix/X99

export DISPLAY="${DISPLAY:-:99}"
VNC_PORT="${VNC_PORT:-5900}"
NOVNC_PORT="${NOVNC_PORT:-6080}"

echo "[Entrypoint] Starting virtual display Xvfb on ${DISPLAY} (1280x800x24)..."
Xvfb "${DISPLAY}" -screen 0 1280x800x24 -ac +extension GLX +render -noreset >/tmp/xvfb.log 2>&1 &

# Wait briefly for Xvfb socket
for _ in $(seq 1 20); do
  if [ -S "/tmp/.X11-unix/X${DISPLAY#:}" ]; then
    break
  fi
  sleep 0.2
done

echo "[Entrypoint] Starting Fluxbox window manager..."
fluxbox >/tmp/fluxbox.log 2>&1 &

echo "[Entrypoint] Starting x11vnc on port ${VNC_PORT}..."
if [ -n "${VNC_PASSWORD:-}" ]; then
  x11vnc -storepasswd "${VNC_PASSWORD}" /tmp/.vncpass >/dev/null 2>&1
  chmod 600 /tmp/.vncpass
  x11vnc -display "${DISPLAY}" -rfbport "${VNC_PORT}" -rfbauth /tmp/.vncpass \
    -forever -shared -noxdamage -quiet >/tmp/x11vnc.log 2>&1 &
else
  x11vnc -display "${DISPLAY}" -rfbport "${VNC_PORT}" -nopw \
    -forever -shared -noxdamage -quiet >/tmp/x11vnc.log 2>&1 &
fi

echo "[Entrypoint] Starting noVNC web gateway on port ${NOVNC_PORT}..."
websockify --web=/usr/share/novnc/ "${NOVNC_PORT}" "127.0.0.1:${VNC_PORT}" >/tmp/novnc.log 2>&1 &

echo "[Entrypoint] Starting Next.js portal on ${HOSTNAME:-0.0.0.0}:${PORT:-3000}..."
exec npx next start -H "${HOSTNAME:-0.0.0.0}" -p "${PORT:-3000}"
