#!/bin/bash
# [INPUT]: NSH 的 Cargo 参数、原生宿主产物和开发包 plist。
# [OUTPUT]: 通过签名验证的 AppKit 包，及 NSH 预期路径上的启动器。
# [POS]: 只改写 macOS 开发宿主的产物位置。Cargo 仍负责 Rust 重建。
# [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md

set -euo pipefail

host_name=nsh-app-blueat-native-macos-host
cargo_args=("$@")
package=""
profile=debug
triple=""

if [[ "${1:-}" == build ]]; then
  while (( $# > 0 )); do
    case "$1" in
      -p|--package) package="$2"; shift ;;
      --target) triple="$2/"; shift ;;
      --release) profile=release ;;
    esac
    shift
  done
fi

export CARGO="$BLUEAT_REAL_CARGO"
if [[ "$package" != "$host_name" ]]; then
  exec "$CARGO" "${cargo_args[@]}"
fi

# NSH 给启动器留独立产物目录。真实宿主沿用项目的 Cargo 缓存。
CARGO_TARGET_DIR="$BLUEAT_HOST_TARGET" "$CARGO" "${cargo_args[@]}"
host="$BLUEAT_HOST_TARGET/$triple$profile/$host_name"
launcher="$CARGO_TARGET_DIR/$triple$profile/$host_name"
scripts_dir="$(cd "$(dirname "$0")" && pwd -P)"
bundle_dir="$BLUEAT_MACOS_DIR/$triple$profile"
bundle="$bundle_dir/BlueAT Dev.app"
mkdir -p "$bundle_dir" "$(dirname "$launcher")"

stage="$(mktemp -d "$bundle_dir/.sign.XXXXXX")"
lock="$bundle_dir/.install-lock"
locked=0
cleanup() {
  if (( locked )); then rm -f "$lock"; fi
  rm -rf "$stage"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

staged_bundle="$stage/BlueAT Dev.app"
mkdir -p "$staged_bundle/Contents/MacOS"
cp "$scripts_dir/dev-macos.Info.plist" "$staged_bundle/Contents/Info.plist"
cp "$host" "$staged_bundle/Contents/MacOS/$host_name"
/usr/bin/codesign --force --sign - "$staged_bundle"
/usr/bin/codesign --verify --strict "$staged_bundle"

BLUEAT_BUNDLED_NSH_HOST="$bundle/Contents/MacOS/$host_name" \
  rustc --edition=2024 "$scripts_dir/dev-macos-launcher.rs" -o "$stage/launcher"

until /usr/bin/shlock -f "$lock" -p "$$"; do
  sleep 1
done
locked=1

# 开发包路径和标识固定。最后替换可执行文件，再交给 NSH 启动。
mkdir -p "$bundle/Contents/MacOS" "$bundle/Contents/_CodeSignature"
mv -f "$staged_bundle/Contents/Info.plist" "$bundle/Contents/Info.plist"
mv -f "$staged_bundle/Contents/_CodeSignature/CodeResources" "$bundle/Contents/_CodeSignature/CodeResources"
mv -f "$staged_bundle/Contents/MacOS/$host_name" "$bundle/Contents/MacOS/$host_name"
/usr/bin/codesign --verify --strict "$bundle"
mv -f "$stage/launcher" "$launcher"
