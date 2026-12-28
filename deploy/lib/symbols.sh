#!/usr/bin/env bash
# save-symbols.sh 和 symbolicate.sh 共用：符号目录和工具的位置。

# 符号只留在本机，不进仓库
# shellcheck disable=SC2034
SYMBOLS_DIR="${MYSECRETARY_SYMBOLS_DIR:-$HOME/.mysecretary-symbols}"

# find_tool 名字：先找 PATH，再找最新的 NDK
find_tool() {
  command -v "$1" 2>/dev/null && return 0
  local ndk="${ANDROID_NDK_HOME:-}" found
  if [ -z "$ndk" ]; then
    ndk="${ANDROID_HOME:-$HOME/Library/Android/sdk}/ndk"
    ndk="$ndk/$(find "$ndk" -mindepth 1 -maxdepth 1 2>/dev/null | sed 's|.*/||' | sort -V | tail -n 1)"
  fi
  for found in "$ndk"/toolchains/llvm/prebuilt/*/bin/"$1"; do
    [ -x "$found" ] && { printf '%s\n' "$found"; return 0; }
  done
  return 1
}

# 去掉 -、转小写，不是十六进制编号的返回失败
normalize_id() {
  local id
  id="$(printf '%s' "$1" | tr -d -- '-' | tr 'A-F' 'a-f')"
  [[ "$id" =~ ^[0-9a-f]{8,64}$ ]] && printf '%s\n' "$id"
}
