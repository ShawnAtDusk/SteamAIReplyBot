#!/usr/bin/env bash
set -euo pipefail

# Installs the latest Linux Mihomo (Clash.Meta) binary into ./bin/mihomo
# Supports amd64 (x86_64) and arm64 (aarch64).

VERSION="${MIHOMO_VERSION:-v1.19.12}"
ARCH_RAW="$(uname -m)"
case "$ARCH_RAW" in
  x86_64|amd64) ARCH="amd64" ;;
  aarch64|arm64) ARCH="arm64" ;;
  *)
    echo "Unsupported architecture: $ARCH_RAW" >&2
    exit 1
    ;;
esac

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BIN_DIR="${REPO_ROOT}/bin"
mkdir -p "$BIN_DIR"

ASSET="mihomo-linux-${ARCH}-${VERSION}.gz"
URL="https://github.com/MetaCubeX/mihomo/releases/download/${VERSION}/${ASSET}"
TMP_GZ="$(mktemp /tmp/mihomo.XXXXXX.gz)"
trap 'rm -f "$TMP_GZ"' EXIT

echo "[install-mihomo] Downloading ${URL} ..."
curl -fsSL "$URL" -o "$TMP_GZ"
gzip -dc "$TMP_GZ" > "${BIN_DIR}/mihomo"
chmod +x "${BIN_DIR}/mihomo"

echo "[install-mihomo] Installed successfully: ${BIN_DIR}/mihomo"
"${BIN_DIR}/mihomo" -v || true
