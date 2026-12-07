#!/usr/bin/env bash
# 初始化生产数据库的表结构。只在表不存在时才建，已初始化就明确说"跳过"、不改任何东西。
set -euo pipefail
# shellcheck source=lib/common.sh
. "$(dirname "$0")/lib/common.sh"

main() {
  load_config
  preflight
  require_task_definition
  run_oneoff_task db-init '["node","/app/deploy/db-init.js"]'
}

main "$@"
