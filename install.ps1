#requires -Version 5.1
<#
  一模路通 OneModelRouter Windows 一行安装：
    powershell -NoProfile -ExecutionPolicy Bypass -File install.ps1
    powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://one-model-router.traesite.cn/install.ps1 | iex"
    网络不好时备用（githubusercontent）：
    powershell -NoProfile -Command "irm https://raw.githubusercontent.com/bothua111/OneModelRouter/gh-pages/install.ps1 | iex"

  行为：取 feed（TRAE 站点优先 → GitHub raw 备用 → Gitee raw → GitHub Release → 镜像）→
        下载 Setup .exe → 按 sha256 校验 → 运行安装器（默认显示界面；-Silent 传 /S）。
        原生包下载/安装失败时，自动回退 npm 安装网页版（omr）。
        安装/升级完成后检查本机 Bun（OpenCode 免费车道依赖），缺失则自动补装。
  参数：
    -Silent       静默安装
    -Mirror <url> GitHub 下载镜像前缀
    -Proxy  <url> 下载代理
    -Npm          跳过原生安装，直接用 npm 安装网页版
#>
[CmdletBinding()]
param(
  [switch]$Silent,
  [string]$Mirror = '',
  [string]$Proxy  = '',
  [switch]$Npm
)
$ErrorActionPreference = 'Stop'

$site = 'https://one-model-router.traesite.cn'
$githubRaw = 'https://raw.githubusercontent.com/bothua111/OneModelRouter/gh-pages'
$feeds = @(
  "$site/latest.json",
  "$githubRaw/latest.json",
  'https://gitee.com/laojiaogroup/OneModelRouter/raw/master/update/latest.json',
  'https://github.com/bothua111/OneModelRouter/releases/latest/download/latest.json',
  'https://gh-proxy.com/https://github.com/bothua111/OneModelRouter/releases/latest/download/latest.json'
)
if ($Proxy) { $global:env:HTTPS_PROXY = $Proxy; $global:env:HTTP_PROXY = $Proxy }

function Invoke-Iwr([string]$Uri, [string]$OutFile) {
  $p = @{ Uri = $Uri; UseBasicParsing = $true }
  if ($Proxy) { $p['Proxy'] = $Proxy }
  if ($OutFile) { $p['OutFile'] = $OutFile }
  Invoke-WebRequest @p
}

# npm 兜底：原生安装包不可用时，安装网页版（纯 Node，浏览器管理）
function Install-ViaNpm {
  param([string]$Reason)
  Write-Host "[omr] 原生安装未完成（$Reason），改用 npm 兜底安装网页版…"
  $npm = Get-Command npm -ErrorAction SilentlyContinue
  if (-not $npm) {
    Write-Error "未找到 npm，且原生安装未完成：$Reason。请先安装 Node.js(>=18)，再执行：npm i -g one-model-router && omr start --detach"
    exit 1
  }
  & npm i -g one-model-router
  if ($LASTEXITCODE -ne 0) { Write-Error 'npm 安装失败，请检查网络后重试：npm i -g one-model-router'; exit 1 }
  Write-Host '[omr] 已安装网页版（npm），安装结束会自动启动服务'
  Write-Host '[omr] 登录地址：http://127.0.0.1:18681/admin'
  Ensure-Bun
  exit 0
}

# OpenCode 免费车道推理依赖本机 Bun（见 src/providers/opencode/bun-fetch.js）。
# 检测口径与 findBunExecutable 对齐：环境变量指定路径 → BUN_INSTALL → ~/.bun/bin → npm 全局目录 → PATH。
function Test-BunInstalled {
  $candidates = @(
    $env:OMR_OPENCODE_BUN,
    $env:OUR_FREE_MODEL_BUN,
    $(if ($env:BUN_INSTALL) { Join-Path $env:BUN_INSTALL 'bin\bun.exe' }),
    $(if ($env:USERPROFILE) { Join-Path $env:USERPROFILE '.bun\bin\bun.exe' }),
    $(if ($env:APPDATA) { Join-Path $env:APPDATA 'npm\node_modules\bun\bin\bun.exe' })
  )
  foreach ($c in $candidates) { if ($c -and (Test-Path -LiteralPath $c -PathType Leaf)) { return $true } }
  $cmd = Get-Command bun.exe -ErrorAction SilentlyContinue
  return [bool]($cmd -and $cmd.Source -and (Test-Path -LiteralPath $cmd.Source -PathType Leaf))
}

# 安装/升级完成后确保 Bun 可用：官方脚本（https://bun.sh/install.ps1，装到 %USERPROFILE%\.bun）优先，
# npm 兜底；失败只提示手动方法，不影响本体安装结果。
function Ensure-Bun {
  if (Test-BunInstalled) { Write-Host '[omr] Bun 已安装（OpenCode 免费车道可用）'; return }
  Write-Host '[omr] 未检测到 Bun（OpenCode 免费车道依赖），开始安装…'
  $script = Join-Path $env:TEMP ('omr-bun-' + [guid]::NewGuid().ToString('N') + '.ps1')
  try {
    Invoke-Iwr 'https://bun.sh/install.ps1' -OutFile $script | Out-Null
    & powershell -NoProfile -ExecutionPolicy Bypass -File $script
  } catch {} finally {
    Remove-Item -LiteralPath $script -Force -ErrorAction SilentlyContinue
  }
  if (-not (Test-BunInstalled)) {
    $npm = Get-Command npm -ErrorAction SilentlyContinue
    if ($npm) {
      Write-Host '[omr] 官方脚本未装好，改用 npm 安装 Bun…'
      & npm i -g bun 2>&1 | Out-Null
    }
  }
  if (Test-BunInstalled) {
    Write-Host '[omr] Bun 安装完成（本服务会自动识别，无需重启）'
  } else {
    Write-Host '[omr] Bun 自动安装失败（不影响本体使用）；如需 OpenCode 免费车道请手动安装：powershell -c "irm https://bun.sh/install.ps1 | iex" 或 npm i -g bun'
  }
}

if ($Npm) { Install-ViaNpm -Reason '手动选择 -Npm' }

# 取 feed
$feed = $null
foreach ($u in $feeds) {
  try { $r = Invoke-Iwr $u; $feed = ($r.Content | ConvertFrom-Json); if ($feed -and $feed.version) { break } } catch {}
}
if (-not $feed) { Install-ViaNpm -Reason '所有 feed 源均不可达（可加 -Proxy/-Mirror 或 -Npm）' }

$win = $feed.platforms.windows
if (-not $win) { Install-ViaNpm -Reason 'feed 里没有 Windows 产物' }
$ver = $feed.version
Write-Host "[omr] 最新版本 v$ver，产物 $($win.file)"

$tmp = Join-Path $env:TEMP ("omr-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
$dest = Join-Path $tmp $win.file

# 下载候选：TRAE 站点直链 → Gitee 直链 → GitHub → 镜像
$cands = @()
$cands += ($site.TrimEnd('/') + '/' + $win.file)
if ($win.giteeUrl) { $cands += $win.giteeUrl }
$cands += $win.url
if ($Mirror) { $cands += ($Mirror.TrimEnd('/') + '/' + $win.url) }
$ok = $false
foreach ($u in $cands) {
  try { Write-Host "[omr] 下载 $u"; Invoke-Iwr $u -OutFile $dest; if (Test-Path $dest) { $ok = $true; break } } catch {}
}
if (-not $ok) { Install-ViaNpm -Reason '下载失败' }

# sha256 校验
if ($win.sha256) {
  $got = (Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash.ToLower()
  if ($got -ne $win.sha256.ToLower()) {
    Remove-Item -LiteralPath $dest -Force
    Write-Error "sha256 校验不匹配（期望 $($win.sha256)，得到 $got），已拒绝安装"
    exit 1
  }
  Write-Host '[omr] sha256 校验通过'
}

# 运行安装器
$installArgs = if ($Silent) { @('/S') } else { @() }
Write-Host '[omr] 启动安装器…'
try {
  Start-Process -FilePath $dest -ArgumentList $installArgs -Wait
} catch {
  Install-ViaNpm -Reason "安装器执行失败：$($_.Exception.Message)"
}
Write-Host '[omr] 完成。登录地址：http://127.0.0.1:18681/admin'
Ensure-Bun
