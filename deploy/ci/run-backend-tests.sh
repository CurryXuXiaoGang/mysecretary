#!/usr/bin/env bash
# 运行后端单元测试，并保证依赖数据库的测试真的跑了，而不是被静默跳过。
# 在 backend/ 目录下运行；需要设置 TEST_DATABASE_URL（库名以 _test 结尾）。
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
bash "$here/check-test-db.sh"

log="$(mktemp)"
trap 'rm -f "$log"' EXIT

npm test 2>&1 | tee "$log"

if grep -qF '[test-db] 无法准备测试库' "$log"; then
  echo "有依赖数据库的测试被跳过了（日志里有「无法准备测试库」），检查失败。" >&2
  exit 1
fi
