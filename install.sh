#!/bin/sh
# 一模路通 OneModelRouter 一行安装脚本（macOS / Linux）
#   curl -fsSL https://one-model-router.traesite.cn/install.sh | sh
#   网络不好时备用（githubusercontent）：
#   curl -fsSL https://raw.githubusercontent.com/bothua111/OneModelRouter/gh-pages/install.sh | sh
#
# 行为：
#   - 探测系统/架构 → 取 feed（TRAE 站点优先 → GitHub raw 备用 → Gitee raw → GitHub Release → 镜像）；
#   - 每个下载按 latest.json 的 sha256 校验，不符即拒装；
#   - macOS：.dmg 挂载后复制 .app 到 /Applications（不可写则 ~/Applications）；
#   - Linux：AppImage 装到 ~/.local/bin；--deb/--rpm 走系统包管理器；
#   - 原生包下载/安装失败，或本平台无产物时，自动回退 npm 安装网页版（omr）；
#   - 安装/升级完成后检查本机 Bun（OpenCode 免费车道依赖），缺失则自动补装。
#
# 选项（sh -s -- ...）：
#   --mirror <prefix>  GitHub 下载镜像前缀，如 https://gh-proxy.com/
#   --proxy  <url>     下载用代理 http:// / socks5://
#   --appimage         Linux 强制装 AppImage（默认）
#   --deb | --rpm      Linux 改装对应包管理器包
#   --npm              跳过原生安装，直接用 npm 安装网页版
set -eu

SITE="https://one-model-router.traesite.cn"
GITHUB_RAW="https://raw.githubusercontent.com/bothua111/OneModelRouter/gh-pages"
site_feeds="$SITE/latest.json
$GITHUB_RAW/latest.json
https://gitee.com/laojiaogroup/OneModelRouter/raw/master/update/latest.json
https://github.com/bothua111/OneModelRouter/releases/latest/download/latest.json
https://gh-proxy.com/https://github.com/bothua111/OneModelRouter/releases/latest/download/latest.json"
proxy="${OMR_PROXY:-}"
mirror="${OMR_MIRROR:-}"
force=""

say(){ printf '  %s\n' "$*"; }
die(){ printf 'onemodelrouter: %s\n' "$*" >&2; exit 1; }
get(){ if [ -n "$proxy" ]; then curl -fsSL --proxy "$proxy" "$@"; else curl -fsSL "$@"; fi; }

# OpenCode 免费车道推理依赖本机 Bun（见 src/providers/opencode/bun-fetch.js）。
# 检测口径与 findBunExecutable 对齐：环境变量指定路径 → ~/.bun/bin → BUN_INSTALL → PATH；
# 官方脚本（https://bun.sh/install）优先，npm 兜底；失败只提示手动方法，不影响本体安装结果。
ensure_bun(){
  if command -v bun >/dev/null 2>&1 || [ -x "${OMR_OPENCODE_BUN:-/nonexistent}" ] \
     || [ -x "${OUR_FREE_MODEL_BUN:-/nonexistent}" ] || [ -x "$HOME/.bun/bin/bun" ] \
     || { [ -n "${BUN_INSTALL:-}" ] && [ -x "$BUN_INSTALL/bin/bun" ]; }; then
    say "Bun 已安装（OpenCode 免费车道可用）"
    return 0
  fi
  say "未检测到 Bun（OpenCode 免费车道依赖），开始安装…"
  ok=""
  if command -v bash >/dev/null 2>&1 && get https://bun.sh/install 2>/dev/null | bash >/dev/null 2>&1; then ok=1; fi
  if [ -z "$ok" ] && command -v npm >/dev/null 2>&1 && npm i -g bun >/dev/null 2>&1; then ok=1; fi
  if [ -n "$ok" ]; then
    say "Bun 安装完成（本服务会自动识别 ~/.bun/bin，无需重启）"
  else
    say "Bun 自动安装失败（不影响本体使用）；如需 OpenCode 免费车道请手动安装：curl -fsSL https://bun.sh/install | bash 或 npm i -g bun"
  fi
}

# npm 兜底：无桌面环境 / 原生包不可用时，安装网页版（纯 Node，浏览器管理）
npm_fallback(){
  reason="$1"
  say "原生安装未完成（$reason），改用 npm 兜底安装网页版…"
  if ! command -v npm >/dev/null 2>&1; then
    die "未找到 npm，且原生安装未完成：$reason。请先安装 Node.js(>=18)，再执行：npm i -g one-model-router && omr start --detach"
  fi
  if ! npm i -g one-model-router; then
    die "npm 安装失败，请检查网络后重试：npm i -g one-model-router"
  fi
  say "已安装网页版（npm），安装结束会自动启动服务"
  say "登录地址：http://127.0.0.1:18681/admin"
  ensure_bun
  exit 0
}

while [ $# -gt 0 ]; do
  case "$1" in
    --mirror) [ $# -ge 2 ] || die "--mirror needs a value"; mirror=$2; shift 2 ;;
    --mirror=*) mirror=${1#--mirror=}; shift ;;
    --proxy) [ $# -ge 2 ] || die "--proxy needs a value"; proxy=$2; shift 2 ;;
    --proxy=*) proxy=${1#--proxy=}; shift ;;
    --appimage|--deb|--rpm) force=${1#--}; shift ;;
    --npm) force="npm"; shift ;;
    *) die "unknown option $1" ;;
  esac
done
case "$mirror" in ''|http*://*) ;; *) die "--mirror must be an http(s) prefix" ;; esac
if [ "$force" = "npm" ]; then npm_fallback "手动选择 --npm"; fi

# 读 feed：依次尝试各源（要求返回内容里含 "version"）
feed=""
for u in $site_feeds; do
  if feed=$(get "$u" 2>/dev/null) && printf '%s' "$feed" | grep -q '"version"'; then break; fi
  feed=""
done
[ -n "$feed" ] || npm_fallback "所有 feed 源均不可达（可加 --proxy/--mirror 或 --npm）"

# 平台与产物 id
os=$(uname -s)
case "$(uname -m)" in arm64|aarch64) arch=arm64 ;; x86_64|amd64) arch=x64 ;; *) arch=x64 ;; esac
case "$os" in
  Darwin) pid="macos-$( [ "$arch" = arm64 ] && echo arm64 || echo x64 )"
          [ "$pid" ] || pid="macos-arm64" ;;
  Linux)  case "$force" in
            deb) pid="linux-deb-$arch" ;;
            rpm) pid="linux-rpm-$arch" ;;
            *) pid="linux-appimage-$arch" ;;
          esac ;;
  *) die "unsupported system: $os（Windows 请用 install.ps1）" ;;
esac

# 从 feed 的 platforms.<pid> 取 file/url/giteeUrl/sha256
# 注意：latest.json 是缩进 JSON（写成 "key": { 与 "file": "..."），模式里必须容忍冒号后的空格
pick(){ printf '%s' "$1" | tr -d '\n' | sed -n "s/.*\"$2\": *{[^}]*\"$3\": *\"\([^\"]*\)\".*/\1/p" | head -n 1; }
file=$(pick "$feed" "$pid" file)
gurl=$(pick "$feed" "$pid" url)
geurl=$(pick "$feed" "$pid" giteeUrl)
sha=$(pick "$feed" "$pid" sha256)
[ -n "$file" ] && [ -n "$gurl" ] || npm_fallback "feed 里没有 $pid 的产物"

# 下载候选：TRAE 站点直链 → Gitee 直链 → GitHub 直链 → 镜像
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
try_fetch(){ # $1=url
  [ -n "$1" ] || return 1
  say "下载 $1"
  get -o "$tmp/$file" "$1"
}
fetched=""
for u in "$SITE/$file" "$geurl" "$gurl" "${mirror:+$mirror}$gurl"; do
  if try_fetch "$u"; then fetched=1; break; fi
done
[ -n "$fetched" ] || npm_fallback "下载失败：$file"

# 校验 sha256
if [ -n "$sha" ]; then
  if command -v sha256sum >/dev/null; then got=$(sha256sum "$tmp/$file" | cut -d' ' -f1)
  else got=$(shasum -a 256 "$tmp/$file" | cut -d' ' -f1); fi
  [ "$got" = "$sha" ] || die "$file 校验不匹配（期望 $sha，得到 $got），已拒绝安装"
  say "sha256 校验通过"
fi

case "$os" in
  Darwin)
    apps=/Applications; [ -w "$apps" ] || { apps="$HOME/Applications"; mkdir -p "$apps"; }
    mount=$(mktemp -d)
    if ! hdiutil attach -quiet -nobrowse -mountpoint "$mount" "$tmp/$file"; then
      npm_fallback "dmg 挂载失败"
    fi
    if [ -d "$mount/OneModelRouter.app" ]; then
      rm -rf "$apps/OneModelRouter.app"
      if cp -R "$mount/OneModelRouter.app" "$apps/OneModelRouter.app"; then
        say "已安装 $apps/OneModelRouter.app"
      else
        hdiutil detach -quiet "$mount" || true
        npm_fallback "复制 .app 到 $apps 失败（权限不足）"
      fi
    else
      hdiutil detach -quiet "$mount" || true
      npm_fallback "dmg 内未找到 OneModelRouter.app"
    fi
    hdiutil detach -quiet "$mount" || true
    say "open -a OneModelRouter 启动"
    ;;
  Linux)
    case "$pid" in
      linux-appimage-*)
        bin="${OMR_BIN_DIR:-$HOME/.local/bin}"; mkdir -p "$bin"
        if install -m 755 "$tmp/$file" "$bin/OneModelRouter"; then
          say "已安装 $bin/OneModelRouter（AppImage）"
          case ":$PATH:" in *":$bin:"*) ;; *) say "把 $bin 加入 PATH 后可直接运行 OneModelRouter" ;; esac
          say "运行：$bin/OneModelRouter --appimage-extract-and-run  或桌面双击"
        else
          npm_fallback "AppImage 安装到 $bin 失败"
        fi
        ;;
      linux-deb-*)
        if command -v sudo >/dev/null 2>&1 && sudo -n true 2>/dev/null; then
          if sudo -n dpkg -i "$tmp/$file" && sudo -n apt-get -f install -y; then
            say "已安装 deb 包"
          else
            npm_fallback "deb 安装失败"
          fi
        else
          say "无免密 sudo，无法自动安装 deb（如需 deb 请手动：sudo dpkg -i \"$tmp/$file\" && sudo apt -f install）"
          npm_fallback "无法自动安装 deb（无免密 sudo）"
        fi
        ;;
      linux-rpm-*)
        if command -v sudo >/dev/null 2>&1 && sudo -n true 2>/dev/null; then
          if sudo -n rpm -ivh --replacepkgs "$tmp/$file"; then
            say "已安装 rpm 包"
          else
            npm_fallback "rpm 安装失败"
          fi
        else
          say "无免密 sudo，无法自动安装 rpm（如需 rpm 请手动：sudo rpm -ivh \"$tmp/$file\"）"
          npm_fallback "无法自动安装 rpm（无免密 sudo）"
        fi
        ;;
    esac
    ;;
esac
ensure_bun
say "登录地址：http://127.0.0.1:18681/admin"
