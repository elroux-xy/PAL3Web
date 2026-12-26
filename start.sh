#!/usr/bin/env bash
set -euo pipefail
umask 077
cd -- "$(dirname -- "$0")"
usage() { echo '用法 ./start.sh [start|configure|stop|restart|status|logs|build|update]'; }
fail() { echo "$*" >&2; exit 1; }
action=${1:-start}
case "$action" in
  start|configure|stop|restart|status|logs|build|update) ;;
  *) usage; exit 2 ;;
esac
[[ $(uname -m) == x86_64 ]] || fail '当前镜像仅支持 Linux x86-64。'
command -v docker >/dev/null && docker compose version >/dev/null || fail '请先安装 Docker 和 Compose。'
# The unpacked directory may be inside someone else's checkout. Keep the build
# attestation, but never infer its source or revision from a parent repository.
export BUILDX_GIT_INFO=false BUILDX_GIT_LABELS=false
export WEB_UID=$(id -u) WEB_GID=$(id -g)
[[ $WEB_UID != 0 ]] || fail '请使用有 Docker 权限的普通用户启动。'
state=$(realpath -m -- "${PAL3WEB_HOME:-${XDG_DATA_HOME:-$HOME/.local/share}/pal3web}")
id=$(printf '%s' "$state" | sha256sum)
project="pal3web-${id:0:12}"
config="$state/settings"
export WEB_STORAGE="$state/data" WEB_GAME=/game WEB_PORT=8313 WEB_LAN=
compose() {
  docker compose --env-file /dev/null --project-name "$project" -f compose.yaml "$@"
}
if [[ -f "$config" ]]; then
  mapfile -t cfg < "$config"
  [[ ${#cfg[@]} == 3 ]] || fail '配置损坏，请检查 settings。'
  WEB_GAME=${cfg[0]}
  WEB_PORT=${cfg[1]}
  WEB_LAN=${cfg[2]}
fi
case "$action" in
  status) compose ps; exit ;;
  logs) compose logs --tail 120 web; exit ;;
  stop) compose down; exit ;;
  build) compose build web; exit ;;
esac
# The optional model directory stays outside the image and game data.
[[ ! -L resourcepacks ]] || fail '请将 resourcepacks 放在程序目录中，不能使用符号链接。'
mkdir -p -- resourcepacks
live=$(compose ps --status running -q web)
if [[ -n "$live" ]]; then
  case "$action" in
    start) compose ps; echo "已有实例，请访问 http://127.0.0.1:$WEB_PORT/"; exit ;;
    configure) fail '请先执行 ./start.sh stop，避免变更正在使用的配置。' ;;
    restart) compose restart web; compose up -d --no-build --wait --wait-timeout 100; exit ;;
    update) compose build web; compose up -d --no-build --wait --wait-timeout 100; exit ;;
  esac
fi
new=0
if [[ ! -f "$config" || $action == configure ]]; then
  new=1
  game=${PAL3_DIR:-}
  if [[ -z "$game" ]]; then
    read -r -p '请输入仙剑三本传目录（可含空格） ' game || fail '请通过 PAL3_DIR 提供本传目录。'
  fi
  WEB_GAME=$(realpath -e -- "$game") || fail '游戏目录不存在。'
  WEB_PORT=${PAL3_PORT:-$WEB_PORT}
  WEB_LAN=${PAL3_LAN_HOSTS:-}
fi
[[ -d "$WEB_GAME" && "$WEB_GAME" == /* && "$WEB_GAME" != / && "$WEB_GAME" != *$'\n'* ]] || fail '请检查游戏目录。'
[[ "$WEB_PORT" =~ ^[1-9][0-9]{3,4}$ ]] && (( WEB_PORT >= 1024 && WEB_PORT <= 65535 )) || fail '请指定 1024 至 65535 的端口。'
[[ "$WEB_LAN" != *$'\n'* ]] || fail '请检查局域网主机列表。'
[[ "$state/" != "$WEB_GAME/"* && "$WEB_GAME/" != "$state/"* && ! -L "$WEB_STORAGE" ]] || fail '数据目录与原版必须分开。'
mkdir -p -- "$WEB_STORAGE"
if [[ -n "$WEB_LAN" ]]; then
  echo '已显式开启局域网监听。服务无登录保护，仅限可信网络。'
fi
if [[ "$action" == update ]] || ! docker image inspect "$project-web" >/dev/null 2>&1; then
  compose build web
fi
while :; do
  if suggestion=$(compose run --no-deps --rm -T web python deployment.py </dev/null); then break; else status=$?; fi
  [[ $status == 98 && "$suggestion" =~ ^[0-9]+$ ]] || fail '启动检查失败，未保存本次修改。'
  echo "端口 $WEB_PORT 不可用。换端口后原浏览器存档需先导出再导入。" >&2
  (( new )) || fail '原配置已保留。请释放端口或执行 ./start.sh configure。'
  printf "改用 %s 并保存设置？[y/N] " "$suggestion" >&2
  read -r reply || fail '请显式指定可用的 PAL3_PORT。'
  [[ $reply == [Yy] ]] || exit 1
  WEB_PORT=$suggestion
done
if (( new )); then
  temp=$(mktemp "$state/settings.XXXXXXXX")
  printf '%s\n' "$WEB_GAME" "$WEB_PORT" "$WEB_LAN" > "$temp"
  mv -f -- "$temp" "$config"
fi
if [[ $action == configure ]]; then echo '已保存，请执行 ./start.sh 启动。'; exit; fi
compose up --no-build -d --wait --wait-timeout 100
echo "PAL3Web 已就绪 http://127.0.0.1:$WEB_PORT/"
