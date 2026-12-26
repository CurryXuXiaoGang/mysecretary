#!/usr/bin/env bash
# 删除本项目在 AWS 上的全部资源。必须输入项目名确认；删除数据库前先留一份最终快照。
# 不会动域名 curryxu.com 和它的托管区。登录服务或博客的栈还在时，直接拒绝运行。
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

# 负载均衡访问日志的桶里有文件时 CloudFormation 删不掉它，所以删基础栈之前先清空
empty_alb_logs_bucket() {
  local bucket="${PROJECT_NAME}-alb-logs-${ACCOUNT_ID}-${AWS_REGION}"
  if ! aws s3api head-bucket --bucket "$bucket" >/dev/null 2>&1; then
    return 0
  fi
  log "清空负载均衡访问日志桶 ${bucket}"
  aws s3 rm "s3://${bucket}" --recursive >/dev/null
}

final_snapshot() {
  if ! aws rds describe-db-instances --db-instance-identifier "$DB_INSTANCE_ID" >/dev/null 2>&1; then
    log "没有找到数据库 ${DB_INSTANCE_ID}，不需要快照"
    return 0
  fi
  local snapshot_id
  snapshot_id="${PROJECT_NAME}-final-$(date +%Y%m%d-%H%M%S)"
  log "为数据库创建最终快照 ${snapshot_id}"
  aws rds create-db-snapshot --db-instance-identifier "$DB_INSTANCE_ID" --db-snapshot-identifier "$snapshot_id" >/dev/null
  aws rds wait db-snapshot-available --db-snapshot-identifier "$snapshot_id"
  FINAL_SNAPSHOT_ID="$snapshot_id"
}

delete_secrets() {
  local name
  for name in "${PROJECT_NAME}/db" "${PROJECT_NAME}/jwt" "${PROJECT_NAME}/app-db" "$APP_CONFIG_SECRET_NAME" "$TOKEN_SECRET_NAME"; do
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

即将删除项目 ${PROJECT_NAME} 在 AWS（${AWS_REGION}，账号 ${ACCOUNT_ID}）上的全部资源：
  运维栈 ${OPS_STACK}（错误分诊，没有部署过就跳过）、应用栈 ${APP_STACK}、基础栈 ${BASE_STACK}（数据库、负载均衡器及其访问日志桶、镜像仓库、证书、DNS 记录、发信域名身份、预算、告警主题）、
  拆库用的任务栈、五个 Secrets Manager 密钥（含 GitHub 令牌）、沙盒收件人邮箱身份。Issue 仓库里已有的 Issue 不会被删除。
基础栈里的 curryxu/db、blog/db 密钥随栈删除，保留默认恢复期。删除数据库之前会先留一份最终快照。不会删除域名 ${HOSTED_ZONE_NAME} 和它的托管区。

EOF
  printf '请输入项目名 %s 确认：' "$PROJECT_NAME"
  local typed=""
  read -r typed || true
  if [ "$typed" != "$PROJECT_NAME" ]; then
    log "输入与项目名不一致，没有删除任何东西。"
    exit 1
  fi

  FINAL_SNAPSHOT_ID=""
  # 运维栈用了基础栈导出的告警主题，不先删它，基础栈就删不掉
  delete_stack_and_wait "$OPS_STACK"
  delete_stack_and_wait "$APP_STACK"
  # 拆库任务栈引用了基础栈的导出，要先删
  delete_stack_and_wait "$DB_ADMIN_STACK"

  local base_status
  base_status="$(stack_status "$BASE_STACK")"
  if [ "$base_status" != "NONE" ]; then
    final_snapshot
    disable_db_deletion_protection
    empty_alb_logs_bucket
  fi
  delete_stack_and_wait "$BASE_STACK"
  delete_secrets
  delete_sandbox_identities

  log "清理完成。域名 ${HOSTED_ZONE_NAME} 和托管区保持原样。"
  if [ -n "$FINAL_SNAPSHOT_ID" ]; then
    log "数据库最终快照：${FINAL_SNAPSHOT_ID}（会一直保留并产生少量存储费，不需要时用 aws rds delete-db-snapshot 删除）"
  fi
}

main "$@"
