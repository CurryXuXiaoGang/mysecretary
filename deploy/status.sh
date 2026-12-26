#!/usr/bin/env bash
# 只读：打印各个栈的状态、服务运行情况、SES 申请状态和访问地址。
set -euo pipefail
# shellcheck source=lib/common.sh
. "$(dirname "$0")/lib/common.sh"

main() {
  load_config
  preflight

  local base_status app_status
  base_status="$(stack_status "$BASE_STACK")"
  app_status="$(stack_status "$APP_STACK")"
  echo
  echo "====== ${PROJECT_NAME} 部署状态 ======"
  echo "基础栈 ${BASE_STACK}：${base_status}"
  echo "应用栈 ${APP_STACK}：${app_status}"
  local site_status
  site_status="$(stack_status "$SITE_STACK")"
  [ "$site_status" != "NONE" ] || site_status="未部署"
  echo "秘书自己的栈 ${SITE_STACK}：${site_status}"

  local ops_status
  ops_status="$(stack_status "$OPS_STACK")"
  if [ "$ops_status" = "NONE" ]; then
    echo "运维栈 ${OPS_STACK}：未部署（错误分诊未启用，需要时运行 deploy/deploy.sh ops）"
  else
    echo "运维栈 ${OPS_STACK}：${ops_status}"
    if triage_filter_exists; then
      echo "错误分诊：运行中"
    else
      echo "错误分诊：未运行（日志订阅不存在；TRIAGE_ENABLED=false 或订阅被删除了）"
    fi
  fi

  if is_stack_ready "$app_status"; then
    echo "当前镜像标签：$(stack_parameter "$APP_STACK" ImageTag)"
    local counts
    counts="$(aws ecs describe-services --cluster "$CLUSTER_NAME" --services "$SERVICE_NAME" \
      --query 'services[0].[runningCount,desiredCount]' --output text 2>/dev/null || true)"
    if [ -n "$counts" ]; then
      echo "服务任务数：运行 $(printf '%s' "$counts" | awk '{print $1}') / 期望 $(printf '%s' "$counts" | awk '{print $2}')"
    fi
  fi

  echo "SES 生产权限：$(ses_status_text "$(ses_account_status)")"
  echo "访问地址：https://${DOMAIN_NAME}"
  if is_stack_ready "$base_status" && is_stack_ready "$app_status"; then
    local code
    code="$(curl -s -m 8 -o /dev/null -w '%{http_code}' "https://${DOMAIN_NAME}/health" 2>/dev/null || true)"
    echo "GET /health：${code:-无响应}"
  fi
  echo "==============================="
}

main "$@"
