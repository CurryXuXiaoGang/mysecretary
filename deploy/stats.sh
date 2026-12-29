#!/usr/bin/env bash
# 使用统计报表，在生产库上只读查询，结果打印到本机。
set -euo pipefail
# shellcheck source=lib/common.sh
. "$(dirname "$0")/lib/common.sh"
# shellcheck source=lib/stats.sh
. "$(dirname "$0")/lib/stats.sh"

usage() {
  cat >&2 <<'EOT'
用法：
  deploy/stats.sh active    [起] [止]             每天的日活、周活、月活
  deploy/stats.sh retention [起] [止]             按首次出现那天分组的次日、7 日、30 日留存
  deploy/stats.sh events    [起] [止]             各事件的次数和人数
  deploy/stats.sh funnel    步骤1,步骤2,… [起] [止]  依次走到每一步的人数，例如 app_open,message_sent
  deploy/stats.sh hours     [起] [止]             按钟点看使用时段
  deploy/stats.sh path      账号编号 [起] [止]      一个人的操作顺序
日期写成 2026-12-01，按北京时间，含起止两天。不写就是最近 30 天，path 是最近 7 天。
active 和 retention 每天 03:30 算到前一天；其余的查到此刻，只有最近 180 天的。
EOT
  exit 1
}

main() {
  local report="${1:-}" file rc=0 arg command
  [ "$#" -eq 0 ] || shift
  case "$report" in
    active | retention | events | hours | funnel)
      file="$(mktemp)"
      # shellcheck disable=SC2064
      trap "rm -f '$file'" EXIT
      stats_sql "$report" "$@" >"$file"
      "$DEPLOY_DIR/admin-run-sql.sh" "$file" || rc=$?
      return "$rc"
      ;;
    path)
      stats_check_user "${1:-}"
      stats_check_range "${@:2}"
      command='"node","/app/deploy/admin/usage-path.js"'
      for arg in "$@"; do command="${command},\"${arg}\""; done
      load_config
      preflight
      require_task_definition
      run_oneoff_task usage-path "[${command}]"
      ;;
    *) usage ;;
  esac
}

main "$@"
