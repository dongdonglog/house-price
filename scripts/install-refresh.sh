#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
test -x ./gdhouse
node_path=$(node -p 'process.execPath')
units="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
mkdir -p "$units"
cat > "$units/gd-house-refresh.service" <<UNIT
[Unit]
Description=Refresh Guangdong housing price and rent snapshots
[Service]
Type=oneshot
WorkingDirectory=$PWD
ExecStart=/usr/bin/flock -n .refresh.lock "$node_path" scripts/refresh.js
TimeoutStartSec=2h
SuccessExitStatus=2
UMask=0077
UNIT
cat > "$units/gd-house-refresh.timer" <<'UNIT'
[Unit]
Description=Monthly Guangdong price and rent refresh
[Timer]
OnCalendar=*-*-12 09:15:00 Asia/Shanghai
Persistent=true
[Install]
WantedBy=timers.target
UNIT
systemctl --user daemon-reload
systemctl --user enable --now gd-house-refresh.timer
systemctl --user list-timers gd-house-refresh.timer --no-pager
