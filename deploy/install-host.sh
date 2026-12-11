#!/usr/bin/env bash
# ==============================================================================
# CloudAndroid Platform - Ubuntu 22.04/24.04 & Debian 12 (x86_64) Host Installer
#
# Inspired by heryandp/rooted-android-x86-docker & ayasa520/redroid-script:
#   - Enables binder_linux (binderfs + memfd) without requiring /dev/kvm
#   - Installs Docker Engine + Docker Compose plugin + ADB
#   - Builds Redroid Android 12 (64only) images with MindTheGapps + libndk + Magisk
#   - Downloads pinned scrcpy-server.jar for zero-dependency streaming & group control
#   - Generates .env & optional self-signed TLS cert (enables browser WebCodecs)
#   - Launches the CloudAndroid Platform via Docker Compose
# ==============================================================================
set -euo pipefail

INSTALL_ROOT="${CLOUDANDROID_ROOT:-/opt/cloudandroid}"
BUILD_FULL=1
BUILD_LITE=0
BUILD_VANILLA=0
SKIP_BUILD=0
ENABLE_TLS=0
SCRCPY_VERSION="${SCRCPY_SERVER_VERSION:-2.7}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

usage() {
  cat <<EOF
Usage: sudo ./install-host.sh [OPTIONS]

Options:
  --root <path>        Host data root directory (default: ${INSTALL_ROOT})
  --build-full         Build Android 12 + MindTheGapps + libndk + Magisk (default: on)
  --build-lite         Also build Android 12 + libndk + Magisk (no GApps, lower RAM)
  --build-vanilla      Also pull official redroid:12.0.0_64only-latest
  --skip-build         Skip building/pulling Redroid images (use existing local images)
  --self-signed-tls    Generate a self-signed HTTPS certificate for browser WebCodecs
  -h, --help           Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --root) INSTALL_ROOT="$2"; shift 2 ;;
    --build-full) BUILD_FULL=1; shift ;;
    --build-lite) BUILD_LITE=1; shift ;;
    --build-vanilla) BUILD_VANILLA=1; shift ;;
    --skip-build) SKIP_BUILD=1; BUILD_FULL=0; BUILD_LITE=0; BUILD_VANILLA=0; shift ;;
    --self-signed-tls) ENABLE_TLS=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "[ERROR] Unknown option: $1" >&2; usage; exit 1 ;;
  esac
done

step() { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
ok()   { printf '\033[1;32m[OK]\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[WARN]\033[0m %s\n' "$*"; }

ARCH="$(uname -m)"
if [[ "${ARCH}" != "x86_64" ]]; then
  warn "Detected architecture ${ARCH}. This script defaults to x86_64 + libndk translation."
fi

step "1/7 Enabling binder_linux kernel module (no /dev/kvm required)"
if ! modinfo binder_linux >/dev/null 2>&1; then
  echo "Installing linux-modules-extra-$(uname -r)..."
  apt-get update -qq
  apt-get install -y "linux-modules-extra-$(uname -r)" || warn "Could not install linux-modules-extra; verifying built-in binderfs..."
fi

modprobe binder_linux devices="binder,hwbinder,vndbinder" || true
echo 'binder_linux' > /etc/modules-load.d/cloudandroid-redroid.conf
echo 'options binder_linux devices="binder,hwbinder,vndbinder"' > /etc/modprobe.d/cloudandroid-redroid.conf

if grep -qE '[[:space:]]binder$' /proc/filesystems || [[ -e /dev/binder ]]; then
  ok "binderfs / binder_linux ready (multi-instance concurrent binder supported)"
else
  echo "[ERROR] Kernel does not appear to support CONFIG_ANDROID_BINDERFS or /dev/binder." >&2
  exit 1
fi

step "2/7 Installing host dependencies (Docker, ADB, build tools)"
apt-get update -qq
apt-get install -y -qq curl git unzip lzip openssl python3 python3-requests python3-tqdm android-tools-adb

if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh
fi
systemctl enable --now docker || true
ok "Docker ready: $(docker --version)"

step "3/7 Preparing host storage & private Docker network"
mkdir -p \
  "${INSTALL_ROOT}/data" \
  "${INSTALL_ROOT}/apks" \
  "${INSTALL_ROOT}/screenshots" \
  "${INSTALL_ROOT}/assets" \
  "${INSTALL_ROOT}/db"

if ! docker network inspect cloudandroid_net >/dev/null 2>&1; then
  docker network create --driver bridge cloudandroid_net
fi
ok "Host directories under ${INSTALL_ROOT} and network cloudandroid_net ready"

step "4/7 Downloading scrcpy-server v${SCRCPY_VERSION}"
SCRCPY_JAR="${INSTALL_ROOT}/assets/scrcpy-server.jar"
if [[ ! -f "${SCRCPY_JAR}" ]]; then
  curl -fL "https://github.com/Genymobile/scrcpy/releases/download/v${SCRCPY_VERSION}/scrcpy-server-v${SCRCPY_VERSION}" \
    -o "${SCRCPY_JAR}"
  ok "Downloaded ${SCRCPY_JAR}"
else
  ok "Reusing existing ${SCRCPY_JAR}"
fi

step "5/7 Building / pulling Redroid Android 12 images"
if [[ "${SKIP_BUILD}" -eq 0 ]]; then
  RS_DIR="${INSTALL_ROOT}/redroid-script"
  if [[ "${BUILD_FULL}" -eq 1 || "${BUILD_LITE}" -eq 1 ]]; then
    if [[ ! -d "${RS_DIR}" ]]; then
      git clone --depth 1 https://github.com/ayasa520/redroid-script.git "${RS_DIR}"
    fi
  fi

  if [[ "${BUILD_FULL}" -eq 1 ]]; then
    if ! docker image inspect redroid/redroid:12.0.0_64only_mindthegapps_ndk_magisk >/dev/null 2>&1; then
      echo "Building FULL image (Android 12 64only + MindTheGapps + libndk + Magisk)..."
      (cd "${RS_DIR}" && python3 redroid.py -a 12.0.0_64only -mtg -n -m)
      docker build -t redroid/redroid:12.0.0_64only_mindthegapps_ndk_magisk "${RS_DIR}"
    fi
    ok "Full image ready: redroid/redroid:12.0.0_64only_mindthegapps_ndk_magisk"
  fi

  if [[ "${BUILD_LITE}" -eq 1 ]]; then
    if ! docker image inspect redroid/redroid:12.0.0_64only_ndk_magisk >/dev/null 2>&1; then
      echo "Building LITE image (Android 12 64only + libndk + Magisk, no GApps)..."
      (cd "${RS_DIR}" && python3 redroid.py -a 12.0.0_64only -n -m)
      docker build -t redroid/redroid:12.0.0_64only_ndk_magisk "${RS_DIR}"
    fi
    ok "Lite image ready: redroid/redroid:12.0.0_64only_ndk_magisk"
  fi

  if [[ "${BUILD_VANILLA}" -eq 1 ]]; then
    docker pull redroid/redroid:12.0.0_64only-latest
    ok "Vanilla image ready: redroid/redroid:12.0.0_64only-latest"
  fi
else
  warn "Skipped Redroid image build (--skip-build)"
fi

step "6/7 Generating deploy/.env & optional TLS certificates"
ENV_FILE="${SCRIPT_DIR}/.env"
if [[ ! -f "${ENV_FILE}" ]]; then
  cp "${SCRIPT_DIR}/.env.example" "${ENV_FILE}"
  RAND_JWT="$(openssl rand -hex 32)"
  RAND_PASS="$(openssl rand -base64 12 | tr -dc 'A-Za-z0-9' | head -c 14)"
  sed -i "s|^JWT_SECRET=.*|JWT_SECRET=${RAND_JWT}|" "${ENV_FILE}"
  sed -i "s|^ADMIN_PASSWORD=.*|ADMIN_PASSWORD=${RAND_PASS}|" "${ENV_FILE}"
  sed -i "s|^DATA_ROOT=.*|DATA_ROOT=${INSTALL_ROOT}/data|" "${ENV_FILE}"
  sed -i "s|^APKS_ROOT=.*|APKS_ROOT=${INSTALL_ROOT}/apks|" "${ENV_FILE}"
  sed -i "s|^SCREENSHOTS_ROOT=.*|SCREENSHOTS_ROOT=${INSTALL_ROOT}/screenshots|" "${ENV_FILE}"
  sed -i "s|^ASSETS_ROOT=.*|ASSETS_ROOT=${INSTALL_ROOT}/assets|" "${ENV_FILE}"
  ok "Generated ${ENV_FILE} with random JWT_SECRET and admin password: ${RAND_PASS}"
else
  ok "Keeping existing ${ENV_FILE}"
fi

COMPOSE_ARGS=(-f "${SCRIPT_DIR}/docker-compose.yml")
if [[ "${ENABLE_TLS}" -eq 1 ]]; then
  mkdir -p "${SCRIPT_DIR}/certs"
  if [[ ! -f "${SCRIPT_DIR}/certs/server.crt" ]]; then
    HOST_IP="$(hostname -I | awk '{print $1}')"
    openssl req -x509 -nodes -days 365 -newkey rsa:2048 \
      -keyout "${SCRIPT_DIR}/certs/server.key" \
      -out "${SCRIPT_DIR}/certs/server.crt" \
      -subj "/CN=${HOST_IP:-cloudandroid.local}" \
      -addext "subjectAltName=IP:${HOST_IP:-127.0.0.1},DNS:localhost"
    ok "Generated self-signed TLS cert in ${SCRIPT_DIR}/certs/"
  fi
  COMPOSE_ARGS+=(-f "${SCRIPT_DIR}/docker-compose.tls.yml")
fi

step "7/7 Building and starting CloudAndroid Platform"
docker compose "${COMPOSE_ARGS[@]}" --env-file "${ENV_FILE}" up -d --build

echo ""
echo "============================================================"
echo "  CloudAndroid Platform is running!"
echo "  HTTP Console : http://<SERVER_IP>:8080"
if [[ "${ENABLE_TLS}" -eq 1 ]]; then
  echo "  HTTPS Console: https://<SERVER_IP>:8443  (WebCodecs enabled)"
fi
echo "  Credentials  : See ${ENV_FILE} (ADMIN_USERNAME / ADMIN_PASSWORD)"
echo "============================================================"
