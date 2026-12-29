#!/bin/sh
# Only install the seven-region preview. Never replace the Guangdong updater.
set -eu
umask 077
cd "$(dirname "$0")/.."
root=$(pwd -P)
node_path=$(node -p 'process.execPath')
node -e 'if (+process.versions.node.split(".")[0] < 22) process.exit(1)'
case "$root$node_path" in
  *[%\"\\\$]* ) echo "不支持此安装路径" >&2; exit 1 ;;
esac
units="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
name=house-market-preview
mkdir -p "$units"
for ext in service timer; do
  if [ -e "$units/$name.$ext" ] || [ -L "$units/$name.$ext" ]; then
    echo "$units/$name.$ext 已存在，未覆盖" >&2
    exit 1
  fi
done
set -C
cat > "$units/$name.service" <<UNIT
[Unit]
Description=Preview seven regional housing data snapshots
[Service]
Type=oneshot
WorkingDirectory=$root
ExecStart="$node_path" scripts/preview-refresh.js --markets
StateDirectory=house-price/previews
StateDirectoryMode=0700
Environment=PREVIEW_ROOT=%S/house-price/previews
NoNewPrivileges=true
UMask=0077
TimeoutStartSec=6h
UNIT
cat > "$units/$name.timer" <<'UNIT'
[Unit]
Description=Monthly housing preview, no publication
[Timer]
OnCalendar=*-*-13 09:15:00 Asia/Shanghai
Persistent=true
[Install]
WantedBy=timers.target
UNIT
systemd-analyze --user verify "$units/$name.service" "$units/$name.timer"
systemctl --user daemon-reload
systemctl --user enable --now "$name.timer"
systemctl --user list-timers "$name.timer" --no-pager
