#!/usr/bin/env bash
# 从 pubspec.yaml 取 versionName，并由时间推导 versionCode，每行输出一个 key=value，可以追加到 $GITHUB_OUTPUT。
# versionName：pubspec 里 version: x.y.z+N 的 x.y.z，由开发者手动修改；+N 不再有意义。
# versionCode：自 2026-01-01 00:00 UTC 起的分钟数。随时间严格递增、不依赖任何状态，且远大于 v1.0.0 的 2，
# 所以新版本总能覆盖安装旧版本。不用 run 序号（workflow 改名会归零）或提交数（这个仓库的历史被重写过）。
# 用法：android-version.sh <pubspec.yaml> [当前 UNIX 秒，测试用]
set -euo pipefail

pubspec="${1:?用法：android-version.sh <pubspec.yaml> [当前UNIX秒]}"
now="${2:-$(date -u +%s)}"
epoch_start=1767225600 # 2026-01-01T00:00:00Z

version_line="$(grep -E '^version:' "$pubspec" | head -n 1 || true)"
if [ -z "$version_line" ]; then
  echo "在 ${pubspec} 里找不到 version: 这一行。" >&2
  exit 1
fi

version="$(printf '%s' "$version_line" | sed -E 's/^version:[[:space:]]*//; s/[[:space:]]*(#.*)?$//')"
name="${version%%+*}"
if ! [[ "$name" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "version 的格式应该是 x.y.z 或 x.y.z+N，现在是「${version}」。" >&2
  exit 1
fi

code=$(((now - epoch_start) / 60))
if [ "$code" -le 2 ]; then
  echo "算出的 versionCode 是 ${code}，不大于已发布的 2：当前时间早于 2026-01-01？" >&2
  exit 1
fi

printf 'version_name=%s\nversion_code=%s\n' "$name" "$code"
