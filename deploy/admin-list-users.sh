#!/usr/bin/env bash
# 列出已注册的用户：邮箱、状态、创建时间（不含密码哈希）。通过一次性 Fargate 任务访问数据库，本机不需要直连。
set -euo pipefail
# shellcheck source=lib/common.sh
. "$(dirname "$0")/lib/common.sh"

main() {
  load_config
  preflight
  require_task_definition
  run_oneoff_task list-users '["node","/app/deploy/admin/list-users.js"]'
}

main "$@"
