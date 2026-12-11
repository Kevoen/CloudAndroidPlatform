#!/usr/bin/env bash
# ==============================================================================
# CloudAndroid Platform - 1Panel 宿主机一次性内核初始化脚本
#
# 适用系统：Ubuntu 22.04 / 24.04 LTS、Debian 12 (x86_64 完整内核，非 OpenVZ/LXC)
# 仅负责 1Panel 编排无法替代的宿主机底层准备：
#   1. 加载并持久化 Android Redroid 必需的 binder_linux 内核模块
#   2. 初始化持久化宿主机目录 (/opt/cloudandroid/*)
#   3. （可选）提前拉取 GHCR 上的 Redroid Full/Lite 镜像
# ==============================================================================
set -euo pipefail

HOST_ROOT="${CLOUDANDROID_ROOT:-/opt/cloudandroid}"
PULL_PREFIX=""
REDROID_VERSION="${REDROID_VERSION:-12.0.0_64only}"

usage() {
  cat <<EOF
Usage: sudo ./init-host-binder.sh [OPTIONS]

Options:
  --root <path>                宿主机持久化目录 (默认: ${HOST_ROOT})
  --pull-redroid <prefix>      可选：提前拉取 Redroid 镜像，例如 ghcr.io/<user>/<repo>
  --redroid-version <ver>      Redroid 基础版本 (默认: ${REDROID_VERSION})
  -h, --help                   显示帮助信息
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --root) HOST_ROOT="$2"; shift 2 ;;
    --pull-redroid) PULL_PREFIX="$2"; shift 2 ;;
    --redroid-version) REDROID_VERSION="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "[ERROR] 未知参数: $1" >&2; usage; exit 1 ;;
  esac
done

if [[ "${EUID}" -ne 0 ]]; then
  echo "[ERROR] 请使用 root 或 sudo 运行本脚本。" >&2
  exit 1
fi

step() { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
ok()   { printf '\033[1;32m[OK]\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[WARN]\033[0m %s\n' "$*"; }

ARCH="$(uname -m)"
if [[ "${ARCH}" != "x86_64" ]]; then
  warn "检测到当前架构为 ${ARCH}，默认构建的镜像针对 x86_64 (linux/amd64)。"
fi

step "1/3 启用并持久化 binder_linux 内核模块（无需 /dev/kvm）"
if ! modinfo binder_linux >/dev/null 2>&1; then
  if command -v apt-get >/dev/null 2>&1; then
    echo "正在尝试安装 linux-modules-extra-$(uname -r)..."
    apt-get update -qq
    apt-get install -y "linux-modules-extra-$(uname -r)" || warn "未能安装 linux-modules-extra，继续检查内核内置 binderfs..."
  else
    warn "未检测到 apt-get，请确认当前内核已启用 CONFIG_ANDROID_BINDERFS。"
  fi
fi

modprobe binder_linux devices="binder,hwbinder,vndbinder" 2>/dev/null || true
mkdir -p /etc/modules-load.d /etc/modprobe.d
echo 'binder_linux' > /etc/modules-load.d/cloudandroid-redroid.conf
echo 'options binder_linux devices="binder,hwbinder,vndbinder"' > /etc/modprobe.d/cloudandroid-redroid.conf

if grep -qE '[[:space:]]binder$' /proc/filesystems || [[ -e /dev/binder ]]; then
  ok "binderfs / binder_linux 已就绪（支持多云手机并发运行）"
else
  echo "[ERROR] 当前内核不支持 CONFIG_ANDROID_BINDERFS 或 /dev/binder，无法运行 Redroid。" >&2
  echo "        请确认服务器为完整 KVM/独立机 Ubuntu 22.04/24.04 或 Debian 12 内核。" >&2
  exit 1
fi

step "2/3 初始化宿主机持久化目录 (${HOST_ROOT})"
mkdir -p \
  "${HOST_ROOT}/data" \
  "${HOST_ROOT}/apks" \
  "${HOST_ROOT}/screenshots" \
  "${HOST_ROOT}/db"
ok "目录已就绪：${HOST_ROOT}/{data,apks,screenshots,db}"

step "3/3 检查 Docker 与可选预拉取 Redroid 镜像"
if ! command -v docker >/dev/null 2>&1; then
  warn "未检测到 docker 命令，请确认 1Panel 已安装并启动 Docker 服务。"
else
  ok "Docker 已就绪：$(docker --version)"
  if [[ -n "${PULL_PREFIX}" ]]; then
    PREFIX_LOWER="$(echo "${PULL_PREFIX}" | tr '[:upper:]' '[:lower:]')"
    echo "正在预拉取 Redroid Full & Lite 镜像..."
    docker pull "${PREFIX_LOWER}-redroid:${REDROID_VERSION}_mindthegapps_ndk_magisk"
    docker pull "${PREFIX_LOWER}-redroid:${REDROID_VERSION}_ndk_magisk"
    ok "Redroid 镜像预拉取完成"
  else
    echo "跳过预拉取：首次在网页创建云手机时后端也会自动从 GHCR 拉取对应 Redroid 镜像。"
  fi
fi

echo ""
echo "============================================================"
echo "  宿主机初始化完成！现在可以前往 1Panel -> 容器 -> 编排 部署："
echo "  1) 粘贴 docker-compose.1panel.yml"
echo "  2) 配置环境变量 ADMIN_PASSWORD / JWT_SECRET"
echo "  3) 在 1Panel 网站中反向代理 127.0.0.1:8080 并开启 HTTPS"
echo "============================================================"
