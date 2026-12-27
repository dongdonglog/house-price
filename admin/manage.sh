#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
base="${XDG_STATE_HOME:-$HOME/.local/state}/house-price-admin"
mkdir -p "$base"/{bin,db}
chmod 700 "$base"
pb="$base/bin/pocketbase"
version=0.40.6
install_pb() {
  local arch os sum filename
  arch=$(uname -m)
  os=$(uname -s)
  case "$os-$arch" in
    Linux-x86_64) arch=linux_amd64; sum=0e1f609158ed945f809f8a02ae012aa0427129c66ebb63c1aee76f2c0309373f ;;
    Linux-aarch64|Linux-arm64) arch=linux_arm64; sum=d22c66ceb67ca92b7d767f36d826e848a276bcfa3c197ead20bf87c42208984f ;;
    Darwin-x86_64) arch=darwin_amd64; sum=970464cfdb8faf0ad57e0b6b806fd85e81f99cb78000a1c9f78cdcb1b36d4b7a ;;
    Darwin-arm64) arch=darwin_arm64; sum=7f2f7544e9ee5994ab69f84b22a4ab9a3bcfed58c1dad7206d05ebeb753f968b ;;
    *) echo '支持 Linux 和 macOS 的 x64 / ARM64 机器' >&2; exit 1 ;;
  esac
  filename=pocketbase_${version}_${arch}.zip
  curl --fail --silent --show-error --location --proto '=https' --max-time 120 \
    "https://github.com/pocketbase/pocketbase/releases/download/v$version/$filename" -o "$base/$filename"
  node -e 'if(require("node:crypto").createHash("sha256").update(require("node:fs").readFileSync(process.argv[1])).digest("hex")!==process.argv[2]) throw Error("下载校验失败")' "$base/$filename" "$sum"
  unzip -qo "$base/$filename" pocketbase LICENSE.md -d "$base/bin"
  chmod 700 "$pb"
}
if [[ ! -x $pb ]]; then install_pb; fi
[[ "$("$pb" --version)" == *"version $version" ]] || { echo 'PocketBase 版本不符，先备份再检查升级。' >&2; exit 1; }
flags=(--dir "$base/db" --hooksDir "$PWD/pb_hooks" --migrationsDir "$PWD/pb_migrations" --automigrate=false --hooksWatch=false --dev=false)
run_pb() { "$pb" "${flags[@]}" "$@"; }
sync_prices() {
  node io.cjs sync "$base"
  run_pb sync-markets
}
case "${1:-start}" in
  start)
    # A password is generated only for a fresh installation, outside the worktree.
    if [[ ! -f "$base/db/data.db" ]]; then node io.cjs setup "$base"; fi
    run_pb migrate up
    run_pb init-admin
    sync_prices
    echo "管理入口 http://127.0.0.1:18793/_/"
    if [[ -f "$base/first-login.txt" ]]; then echo "首次凭据请在本机打开 $base/first-login.txt"; fi
    exec "$pb" "${flags[@]}" serve --http=127.0.0.1:18793 --origins=http://127.0.0.1:18793
    ;;
  sync) sync_prices ;;
  export) sync_prices; run_pb export-markets; node io.cjs export "$base" ;;
  test) node test.cjs "$pb" ;;
  test-site) node test.cjs "$pb" site ;;
  *) echo 'admin/manage.sh [start|sync|export|test|test-site]' >&2; exit 1 ;;
esac
