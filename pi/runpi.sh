#!/usr/bin/env bash
# filename: pi/runpi.sh
#
# runpi — open TrackFlow full screen (kiosk) on this Pi or Linux laptop.
#
#   runpi              # start the service if needed, then open the kiosk
#   runpi --windowed   # same, in a normal app window instead of full screen
#   runpi --stop       # close the kiosk and stop the service
#   runpi --port 8080  # if you installed on another port (normally found for you)
#
# Leave the kiosk with Alt+F4. Run pi/install.sh once first; it also puts
# `runpi` on your PATH (~/.local/bin/runpi).

set -euo pipefail

HERE="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)"
UNIT=/etc/systemd/system/trackflow-pi.service
PROFILE="$HOME/.config/trackflow-kiosk"   # its own browser profile, so kiosk works even with the browser already open
LOG="$HOME/.cache/trackflow-pi.log"

# port: --port, else whatever the installed service uses, else 8093
PORT=""
MODE=kiosk
while [ $# -gt 0 ]; do
  case "$1" in
    --windowed) MODE=window ;;
    --stop) MODE=stop ;;
    --port) PORT="${2:?--port needs a number}"; shift ;;
    -h|--help) sed -n '3,13p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option: $1 (try --help)" >&2; exit 2 ;;
  esac
  shift
done
if [ -z "$PORT" ] && [ -f "$UNIT" ]; then PORT="$(grep -oP '(?<=--port )\d+' "$UNIT" | head -1 || true)"; fi
PORT="${PORT:-8093}"
URL="http://localhost:$PORT/"

has_service() { [ -f "$UNIT" ]; }
up() {
  if command -v curl >/dev/null; then curl -sf "${URL}pi/status" >/dev/null
  else python3 -c "import urllib.request,sys; urllib.request.urlopen('${URL}pi/status', timeout=2)" 2>/dev/null; fi
}

if [ "$MODE" = stop ]; then
  pkill -f -- "--user-data-dir=$PROFILE" 2>/dev/null && echo "Kiosk closed." || echo "No kiosk open."
  if has_service; then sudo systemctl stop trackflow-pi && echo "Service stopped."
  else pkill -f "$HERE/trackflow_pi.py" 2>/dev/null && echo "Service stopped." || true; fi
  exit 0
fi

# 1. the service
if ! up; then
  if has_service; then
    echo "Starting the trackflow-pi service…"
    sudo systemctl start trackflow-pi
  elif [ -x "$HERE/.venv/bin/python" ]; then
    echo "Starting TrackFlow (log: $LOG)…"
    mkdir -p "$(dirname "$LOG")"
    nohup "$HERE/.venv/bin/python" "$HERE/trackflow_pi.py" --port "$PORT" >"$LOG" 2>&1 &
  else
    echo "TrackFlow isn't installed on this machine yet. Run: $HERE/install.sh" >&2
    exit 1
  fi
  for _ in $(seq 1 30); do up && break; sleep 1; done
  up || { echo "The service didn't come up on port $PORT. Check: journalctl -u trackflow-pi -n 50  (or $LOG)" >&2; exit 1; }
fi

# 2. the browser
BROWSER=""
for b in chromium-browser chromium google-chrome google-chrome-stable microsoft-edge brave-browser; do
  if command -v "$b" >/dev/null; then BROWSER="$b"; break; fi
done
if [ -z "$BROWSER" ]; then
  echo "TrackFlow is running at $URL — no Chromium/Chrome found for kiosk mode." >&2
  echo "Install one (sudo apt install chromium-browser, or chromium) or open the address in any browser." >&2
  exit 1
fi

if pgrep -f -- "--user-data-dir=$PROFILE" >/dev/null; then
  echo "The kiosk is already open. (runpi --stop closes it.)"
  exit 0
fi

FLAGS=(--user-data-dir="$PROFILE" --no-first-run --noerrdialogs --disable-infobars --password-store=basic --disable-session-crashed-bubble --app="$URL")
[ "$MODE" = kiosk ] && FLAGS=(--kiosk "${FLAGS[@]}")
echo "Opening TrackFlow ($MODE) in $BROWSER — Alt+F4 to leave."
nohup "$BROWSER" "${FLAGS[@]}" >/dev/null 2>&1 &
disown
