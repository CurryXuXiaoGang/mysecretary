#!/usr/bin/env bash
# 按客户端崩溃 Issue 里的「二进制 名 编号」行和帧里的偏移换算函数名和行号。
# 用法：deploy/symbolicate.sh <Issue 正文文件> [符号目录]
# 符号目录缺省是 ~/.mysecretary-symbols。CI 发布的 APK 先下载构建产物（版本抄 Issue 里的）：
#   V='1.0.0+481234'
#   RUN=$(gh api "repos/{owner}/{repo}/actions/artifacts?name=android-symbols-${V/+/%2B}" -q '.artifacts[0].workflow_run.id')
#   gh run download "$RUN" -n "android-symbols-$V" -D ~/.mysecretary-symbols
# 本机构建的包用 save-symbols.sh 存。
# 正文原样输出，换算出来的帧在行尾加 => 结果；换算不了的不动。Issue 内容不可信，只用校验过的字段拼路径和参数。
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/symbols.sh
. "$here/lib/symbols.sh"

issue="${1:-}"
[ -f "$issue" ] || { echo "用法：deploy/symbolicate.sh <Issue 正文文件> [符号目录]" >&2; exit 2; }
symbols="${2:-$SYMBOLS_DIR}"

binary_re='^二进制 ([A-Za-z0-9_.+-]+) ([0-9a-f-]+)$'
frame_re='^[[:space:]]+at (.*\()?([^ ():]+):0:([0-9]{1,13})\)?$'

names=()
ids=()
while IFS= read -r line || [ -n "$line" ]; do
  line="${line%$'\r'}"
  [[ "$line" =~ $binary_re ]] || continue
  name="${BASH_REMATCH[1]}"
  id="$(normalize_id "${BASH_REMATCH[2]}")" || continue
  [ "$name" != . ] && [ "$name" != .. ] || continue
  names+=("$name")
  ids+=("$id")
  [ -f "$symbols/android/$id/$name" ] || [ -f "$symbols/ios/$id/$name" ] ||
    echo "没有 $name 的符号（编号 ${id}），它的帧原样输出" >&2
done <"$issue"

# 多行结果（内联）用 <- 连起来
join_lines() {
  awk 'NR > 1 { printf " <- " } { printf "%s", $0 }'
}

resolve_android() { # 库 偏移
  local tool
  tool="$(find_tool llvm-symbolizer)" || { echo "找不到 llvm-symbolizer（装 Android NDK）" >&2; return 0; }
  # 输出是“函数、位置”两行一组，查不到时是 ??
  "$tool" --obj="$1" "$2" | awk '
    NF == 0 { exit }
    fn == "" { fn = $0; next }
    { if (fn != "??") print fn " (" $0 ")"; fn = "" }' | join_lines
}

resolve_ios() { # dSYM 里的二进制 编号 偏移
  local tool arch
  tool="$(find_tool atos)" && arch="$(find_tool dwarfdump)" || { echo "找不到 atos、dwarfdump（装 Xcode）" >&2; return 0; }
  arch="$("$arch" --uuid "$1" | tr -d -- '-' | tr 'A-F' 'a-f' | sed -n "s/^uuid: $2 (\([a-z0-9_]*\)).*/\1/p" | head -n 1)"
  # 查不到时 atos 把地址原样打出来
  "$tool" -o "$1" -arch "${arch:-arm64}" -i --offset "$3" | awk '/^0x/ { exit } NF { print }' | join_lines
}

resolve_frame() { # 路径 十进制偏移
  local path="$1" name="${1##*/}" offset i id result=""
  offset="$(printf '0x%x' "$((10#$2))")"
  case "$path" in "$name" | "node_modules/so/$name" | "node_modules/macho/$name") ;; *) return 0 ;; esac
  for ((i = 0; i < ${#names[@]}; i++)); do
    [ "${names[i]}" = "$name" ] || continue
    id="${ids[i]}"
    if [ -f "$symbols/android/$id/$name" ]; then
      result="$(resolve_android "$symbols/android/$id/$name" "$offset")" || result=""
    elif [ -f "$symbols/ios/$id/$name" ]; then
      result="$(resolve_ios "$symbols/ios/$id/$name" "$id" "$offset")" || result=""
    fi
    break
  done
  printf '%s' "$result"
}

while IFS= read -r line || [ -n "$line" ]; do
  line="${line%$'\r'}"
  if [[ "$line" =~ $frame_re ]]; then
    result="$(resolve_frame "${BASH_REMATCH[2]}" "${BASH_REMATCH[3]}")"
    [ -z "$result" ] || line="$line => $result"
  fi
  printf '%s\n' "$line"
done <"$issue"
