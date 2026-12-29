#!/usr/bin/env bash
# 本机构建出发布版之后运行，把符号按二进制编号存到 ~/.mysecretary-symbols/，供 symbolicate.sh 换算原生地址。
# 用法：deploy/save-symbols.sh [构建目录...]
# 不带参数时扫 Android 的中间产物、flutter build ios 的产物和 Xcode 直装的 DerivedData。
# 目录用 MYSECRETARY_SYMBOLS_DIR 覆盖。发版流水线也用它收集 Android 符号，存成保留 90 天的构建产物。
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/symbols.sh
. "$here/lib/symbols.sh"

if [ "$#" -eq 0 ]; then
  root="${DEPLOY_REPO_ROOT:-$(dirname "$here")}"
  set -- "$root/frontend/build/app/intermediates/merged_native_libs/release" \
    "$root/frontend/build/ios" \
    "$HOME"/Library/Developer/Xcode/DerivedData/Runner-*/Build/Products/Release-iphoneos
fi

saved=0

store() { # 源文件 平台 编号
  local dest="$SYMBOLS_DIR/$2/$3"
  mkdir -p "$dest"
  cp "$1" "$dest/"
  saved=$((saved + 1))
  echo "$2 ${1##*/} $3"
}

save_so() {
  local file="$1" name="${1##*/}" id
  id="$("$readelf" -n "$file" 2>/dev/null | sed -n 's/.*Build ID: *//p' | head -n 1)"
  if ! id="$(normalize_id "$id")"; then
    echo "跳过 ${name}：没有 build id，换算不了（${file}）"
  elif ! "$readelf" -S "$file" | grep -E '\.(symtab|debug_info)' >/dev/null; then
    echo "跳过 ${name}：已剥离，不含符号（${file}）"
  else
    store "$file" android "$id"
  fi
}

save_dwarf() {
  local file="$1" uuid rest id
  while read -r _ uuid rest; do
    if id="$(normalize_id "$uuid")"; then store "$file" ios "$id"; fi
  done < <("$dwarfdump" --uuid "$file")
}

for dir in "$@"; do
  [ -d "$dir" ] || continue
  while IFS= read -r file; do
    case "$file" in
      *.dSYM/*)
        dwarfdump="$(find_tool dwarfdump)" || { echo "找不到 dwarfdump（装 Xcode 命令行工具）" >&2; exit 1; }
        save_dwarf "$file"
        ;;
      *)
        readelf="$(find_tool llvm-readelf)" || { echo "找不到 llvm-readelf（装 Android NDK）" >&2; exit 1; }
        save_so "$file"
        ;;
    esac
  done < <(find "$dir" -type f \( -name '*.so' -o -path '*.dSYM/Contents/Resources/DWARF/*' \))
done

if [ "$saved" -eq 0 ]; then
  echo "没有找到带符号的库或 dSYM，先做一次发布版构建" >&2
  exit 1
fi
echo "存了 $saved 个文件到 $SYMBOLS_DIR"
