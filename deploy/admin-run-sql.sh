#!/usr/bin/env bash
# 在生产库上执行一个 SQL 文件，把输出或错误打印到本机。用法：admin-run-sql.sh 文件.sql
# 文件里要事务就自己写 BEGIN / COMMIT。SQL 放进一次性任务的命令覆盖里，所以文件不能太大（约 5 KB）。
set -euo pipefail
# shellcheck source=lib/common.sh
. "$(dirname "$0")/lib/common.sh"

main() {
  local file="${1:-}"
  [ -n "$file" ] || die "用法：deploy/admin-run-sql.sh 文件.sql"
  [ -f "$file" ] || die "找不到文件 ${file}。"

  local encoded
  encoded="$(base64 <"$file" | tr -d '\n')"
  # 覆盖总长度上限是 8192 字符，扣掉固定部分后留给 SQL 的 base64 大约 7000
  if [ "${#encoded}" -gt 7000 ]; then
    die "SQL 文件太大（编码后 ${#encoded} 字符，上限约 7000，相当于原文约 5 KB）。请把它拆成几个文件分别执行。"
  fi

  load_config
  preflight
  require_task_definition
  run_oneoff_task run-sql '["node","/app/deploy/admin/run-sql.js"]' "[{\"name\":\"SQL_BASE64\",\"value\":\"${encoded}\"}]"
}

main "$@"
