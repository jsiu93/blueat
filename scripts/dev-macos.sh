#!/bin/bash
# [INPUT]: 项目的 Rust 工具链、NSH CLI 与 macOS AppKit 宿主。
# [OUTPUT]: 带蓝牙用途声明的 NSH 开发或原生测试进程。
# [POS]: BlueAT 的 macOS 开发入口，给 NSH 注入宿主打包步骤。
# [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md

set -euo pipefail

case "${1:-dev}" in
  -h|--help)
    printf '%s\n' 'Usage: scripts/dev-macos.sh [dev [args...]]' \
      '       scripts/dev-macos.sh test App.tsx < steps.js'
    exit 0
    ;;
  dev|test)
    mode="${1:-dev}"
    if (( $# > 0 )); then shift; fi
    ;;
  *)
    printf '%s\n' 'Use dev or test. Run scripts/dev-macos.sh --help for examples.' >&2
    exit 2
    ;;
esac

if [[ "$(uname -s)" != Darwin ]]; then
  printf '%s\n' 'The BlueAT development bundle requires macOS.' >&2
  exit 1
fi

scripts_dir="$(cd "$(dirname "$0")" && pwd -P)"
cd "$scripts_dir/.."
unset RUSTUP_TOOLCHAIN

export BLUEAT_REAL_CARGO="${CARGO:-$(command -v cargo)}"
export BLUEAT_HOST_TARGET="${CARGO_TARGET_DIR:-$PWD/target}"
export BLUEAT_MACOS_DIR="$PWD/.nsh/dev-macos"
export CARGO_TARGET_DIR="$BLUEAT_MACOS_DIR/target"
export CARGO="$scripts_dir/dev-macos-cargo.sh"

exec nsh "$mode" --target macos "$@"
