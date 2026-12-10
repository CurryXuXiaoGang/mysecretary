#!/usr/bin/env bash
# 聚合检查：根据各个检查组的结果决定 ci-ok 是否通过。
# 用法：ci-ok.sh <判断改动路径的结果> <检查组的结果>...
# 结果取值是 GitHub 的 needs.<job>.result：success / failure / cancelled / skipped。
# 判断改动路径这一步必须是 success，否则后面的组都会被跳过，会被误当成"全部跳过"而通过。
# 检查组可以是 success 或 skipped；failure、cancelled 或其他任何值都算失败。
set -euo pipefail

if [ "$#" -lt 2 ]; then
  echo "用法：ci-ok.sh <判断改动路径的结果> <检查组的结果>..." >&2
  exit 2
fi

changes_result="$1"
shift

if [ "$changes_result" != "success" ]; then
  echo "判断改动路径这一步没有成功（${changes_result}），无法确定该跑哪些检查，聚合检查失败。" >&2
  exit 1
fi

status=0
for result in "$@"; do
  case "$result" in
    success | skipped) ;;
    *)
      echo "有检查组的结果是 ${result}，聚合检查失败。" >&2
      status=1
      ;;
  esac
done

if [ "$status" -eq 0 ]; then
  echo "所有被触发的检查都通过了。"
fi
exit "$status"
