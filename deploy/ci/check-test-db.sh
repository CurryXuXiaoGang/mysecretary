#!/usr/bin/env bash
# 后端测试开跑前先确认测试数据库连得上。
# 测试代码在连不上数据库时会把依赖数据库的测试静默跳过（见 backend/src/auth/testing/test-db.ts），
# 那样检查会显示通过，但其实没有测到。所以这里连不上就直接失败。
# 用法：TEST_DATABASE_URL=postgresql://user:pass@host:5432/xxx_test check-test-db.sh
set -euo pipefail

url="${TEST_DATABASE_URL:?没有设置 TEST_DATABASE_URL}"
admin_url="${url%/*}/postgres"
tries="${CHECK_DB_TRIES:-15}"
interval="${CHECK_DB_INTERVAL:-2}"

attempt=1
while [ "$attempt" -le "$tries" ]; do
  if psql "$admin_url" -tAc 'select 1' >/dev/null 2>&1; then
    echo "测试数据库可以连接。"
    exit 0
  fi
  echo "测试数据库还连不上（第 ${attempt}/${tries} 次）…"
  sleep "$interval"
  attempt=$((attempt + 1))
done

echo "连不上测试数据库，依赖数据库的测试无法运行，检查失败。" >&2
exit 1
