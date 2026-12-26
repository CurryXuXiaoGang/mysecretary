#!/usr/bin/env bash
# 删除秘书在 AWS 上的应用层资源。必须输入项目名确认。
# 不动基础栈、数据库和域名 curryxu.com。登录服务或博客的栈还在时，直接拒绝运行。
set -euo pipefail
# shellcheck source=lib/common.sh
. "$(dirname "$0")/lib/common.sh"

delete_stack_and_wait() {
  local name="$1" status
  status="$(wait_stack_settled "$name")"
  if [ "$status" = "NONE" ]; then
    log "栈 ${name} 不存在，跳过"
    return 0
  fi
  log "删除栈 ${name}"
  aws cloudformation delete-stack --stack-name "$name"
  aws cloudformation wait stack-delete-complete --stack-name "$name" ||
    die "栈 ${name} 没有删除成功（$(stack_status "$name")）。请到 CloudFormation 控制台查看原因，处理后重新运行本脚本。"
}

delete_secrets() {
  local name
  for name in "$APP_CONFIG_SECRET_NAME" "$TOKEN_SECRET_NAME"; do
    if aws secretsmanager describe-secret --secret-id "$name" >/dev/null 2>&1; then
      log "彻底删除密钥 ${name}（不留等待期，之后才能重新部署同名密钥）"
      aws secretsmanager delete-secret --secret-id "$name" --force-delete-without-recovery >/dev/null
    fi
  done
}

delete_sandbox_identities() {
  local addr
  # shellcheck disable=SC2046
  for addr in $(printf '%s' "$SES_SANDBOX_RECIPIENTS" | tr ',' ' '); do
    if aws sesv2 get-email-identity --email-identity "$addr" >/dev/null 2>&1; then
      log "删除沙盒收件人邮箱身份 ${addr}"
      aws sesv2 delete-email-identity --email-identity "$addr" >/dev/null
    fi
  done
}

main() {
  load_config
  preflight
  require_no_sibling_stacks
  if termination_protected "$BASE_STACK"; then
    die "基础栈 ${BASE_STACK} 开着终止保护，什么都没删。整套关停的步骤见 deploy/README.md。"
  fi

  cat <<EOF

即将删除项目 ${PROJECT_NAME} 在 AWS（${AWS_REGION}，账号 ${ACCOUNT_ID}）上的应用层资源：
  运维栈 ${OPS_STACK}（错误分诊，没有部署过就跳过）、应用栈 ${APP_STACK}、拆库用的任务栈、
  应用配置和 GitHub 令牌两个 Secrets Manager 密钥、沙盒收件人邮箱身份。Issue 仓库里已有的 Issue 不会被删除。
不会删除 ${BASE_STACK}（数据库、负载均衡器、集群、发信等是共用的），不会删除数据库密钥，也不会删除域名 ${HOSTED_ZONE_NAME} 和它的托管区。

EOF
  printf '请输入项目名 %s 确认：' "$PROJECT_NAME"
  local typed=""
  read -r typed || true
  if [ "$typed" != "$PROJECT_NAME" ]; then
    log "输入与项目名不一致，没有删除任何东西。"
    exit 1
  fi

  delete_stack_and_wait "$OPS_STACK"
  delete_stack_and_wait "$APP_STACK"
  delete_stack_and_wait "$DB_ADMIN_STACK"
  delete_secrets
  delete_sandbox_identities

  log "清理完成。${BASE_STACK}、数据库和域名 ${HOSTED_ZONE_NAME} 保持原样。"
}

main "$@"
