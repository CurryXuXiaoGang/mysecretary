#!/usr/bin/env bash
# 运行全部桩测试：deploy/tests/run.sh。不需要 AWS 凭证，不会改动任何真实资源。
set -u
cd "$(dirname "$0")" || exit 1
status=0
for f in test_*.sh; do
  echo "== $f"
  bash "$f" || status=1
done
if [ "$status" -eq 0 ]; then echo "全部通过"; else echo "有失败"; fi
exit "$status"
