#!/usr/bin/env bash
# filename: pi/install.sh
#
# Set up TrackFlow on a Raspberry Pi so it races over the Pi's own Bluetooth.
#
#   ./pi/install.sh              # service only: http://<pi>:8093 on your network
#   ./pi/install.sh --kiosk      # also open TrackFlow full screen when the desktop starts
#   ./pi/install.sh --port 8080  # another port
#   ./pi/install.sh --uninstall  # remove the service, the kiosk launcher and runpi
#
# Run it from the cloned repo as your normal user (not root); it uses sudo for
# apt and systemd. Safe to run again after a `git pull` to pick up changes.
#
# What it does:
#   1. apt: python3-venv, bluez (+ chromium with --kiosk)
#   2. a Python venv in pi/.venv with bleak (BlueZ) and aiohttp
#   3. unblocks Bluetooth and adds you to the bluetooth group
#   4. a systemd service, trackflow-pi, that serves the app and holds the
#      AppConnect link, started at boot and restarted if it stops
#   5. `runpi` on your PATH: opens TrackFlow full screen whenever you want
#   6. with --kiosk: also runs runpi automatically at desktop login

set -euo pipefail

PORT=8093
KIOSK=0
UNINSTALL=0
while [ $# -gt 0 ]; do
  case "$1" in
    --kiosk) KIOSK=1 ;;
    --port) PORT="${2:?--port needs a number}"; shift ;;
    --uninstall) UNINSTALL=1 ;;
    -h|--help) sed -n '3,22p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option: $1 (try --help)" >&2; exit 2 ;;
  esac
  shift
done

if [ "$(id -u)" -eq 0 ]; then
  echo "Run this as your normal user, not with sudo — it asks for sudo when it needs it." >&2
  exit 1
fi

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/.." && pwd)"
USER_NAME="$(id -un)"
UNIT=/etc/systemd/system/trackflow-pi.service
DESKTOP="$HOME/.config/autostart/trackflow-kiosk.desktop"

say() { printf '\n\033[1;33m==>\033[0m %s\n' "$*"; }

if [ "$UNINSTALL" -eq 1 ]; then
  say "Removing the trackflow-pi service and kiosk launcher"
  sudo systemctl disable --now trackflow-pi 2>/dev/null || true
  sudo rm -f "$UNIT"
  sudo systemctl daemon-reload
  rm -f "$DESKTOP" "$HOME/.local/bin/runpi"
  echo "Done. The repo and pi/.venv are left in place; delete them by hand if you like."
  exit 0
fi

[ -f "$REPO/index.html" ] || { echo "Can't find index.html next to pi/ — run this from the TrackFlow repo." >&2; exit 1; }

say "Installing system packages"
PKGS="python3-venv python3-pip bluez"
if [ "$KIOSK" -eq 1 ]; then
  # Raspberry Pi OS Bookworm calls it chromium-browser; newer releases call it chromium.
  if apt-cache show chromium-browser >/dev/null 2>&1; then CHROME_PKG=chromium-browser; else CHROME_PKG=chromium; fi
  PKGS="$PKGS $CHROME_PKG"
fi
sudo apt-get update -qq
# shellcheck disable=SC2086
sudo apt-get install -y -qq $PKGS

say "Bluetooth: unblocking the radio and adding $USER_NAME to the bluetooth group"
sudo rfkill unblock bluetooth || true
sudo systemctl enable --now bluetooth
sudo usermod -aG bluetooth "$USER_NAME"

say "Python venv in pi/.venv (bleak + aiohttp)"
python3 -m venv "$HERE/.venv"
"$HERE/.venv/bin/pip" install -q --upgrade pip
"$HERE/.venv/bin/pip" install -q -r "$HERE/requirements.txt"

say "systemd service: trackflow-pi on port $PORT"
sudo tee "$UNIT" >/dev/null <<EOF
[Unit]
Description=TrackFlow + Pi Bluetooth link to the Carrera AppConnect
After=bluetooth.target network-online.target
Wants=bluetooth.target network-online.target

[Service]
User=$USER_NAME
WorkingDirectory=$REPO
ExecStart=$HERE/.venv/bin/python $HERE/trackflow_pi.py --port $PORT
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable trackflow-pi
sudo systemctl restart trackflow-pi

say "runpi: on your PATH as ~/.local/bin/runpi"
mkdir -p "$HOME/.local/bin"
ln -sf "$HERE/runpi.sh" "$HOME/.local/bin/runpi"
command -v curl >/dev/null || sudo apt-get install -y -qq curl

if [ "$KIOSK" -eq 1 ]; then
  say "Kiosk: runpi opens TrackFlow full screen at desktop login"
  mkdir -p "$(dirname "$DESKTOP")"
  cat > "$DESKTOP" <<EOF
[Desktop Entry]
Type=Application
Name=TrackFlow kiosk
Comment=TrackFlow full screen, racing over the Pi's Bluetooth
Exec=$HERE/runpi.sh --port $PORT
X-GNOME-Autostart-enabled=true
EOF
fi

IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
say "TrackFlow is running"
echo "  On the Pi:          http://localhost:$PORT/"
[ -n "$IP" ] && echo "  On your network:    http://$IP:$PORT/   (phones can watch the timing board)"
echo "  Kiosk any time:     runpi        (runpi --stop closes it; Alt+F4 also leaves)"
echo "  Logs:               journalctl -u trackflow-pi -f"
echo "  After a git pull:   sudo systemctl restart trackflow-pi"
[ "$KIOSK" -eq 1 ] && echo "  Kiosk starts at the next desktop login (or reboot)."
echo
echo "Switch the Control Unit on with the AppConnect plugged in and close the Carrera app;"
echo "the Pi finds the dongle and connects by itself. Open the Race tab to see it."
echo "(You were just added to the bluetooth group — a reboot makes that stick everywhere.)"
