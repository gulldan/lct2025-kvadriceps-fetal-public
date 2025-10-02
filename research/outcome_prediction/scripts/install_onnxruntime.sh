#!/usr/bin/env bash
set -euo pipefail

ORT_VERSION="1.18.0"
PLATFORM="manylinux_2_17_x86_64"
CPU_ARCH="cpu"

echo "Determining project root..."
PROJECT_ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
THIRDPARTY_DIR="$PROJECT_ROOT/third_party"
mkdir -p "$THIRDPARTY_DIR"

URL="https://github.com/microsoft/onnxruntime/releases/download/v${ORT_VERSION}/onnxruntime-linux-x64-${ORT_VERSION}.tgz"
ARCHIVE="$THIRDPARTY_DIR/onnxruntime-${ORT_VERSION}.tgz"
INSTALL_DIR="$THIRDPARTY_DIR/onnxruntime-${ORT_VERSION}"

if [[ ! -f "$ARCHIVE" ]]; then
  echo "Downloading ONNX Runtime ${ORT_VERSION}..."
  curl -L "$URL" -o "$ARCHIVE"
else
  echo "Archive already exists at $ARCHIVE. Skipping download."
fi

if [[ -d "$INSTALL_DIR" ]]; then
  echo "Existing ONNX Runtime directory found. Remove it if you need a clean install: $INSTALL_DIR"
else
  echo "Extracting to $INSTALL_DIR..."
  mkdir -p "$INSTALL_DIR"
  tar -xzf "$ARCHIVE" -C "$INSTALL_DIR" --strip-components=1
fi

echo "ONNX Runtime installed under $INSTALL_DIR" \
     "\nInclude path : $INSTALL_DIR/include" \
     "\nLibrary path : $INSTALL_DIR/lib"
