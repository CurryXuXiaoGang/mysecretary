#!/usr/bin/env bash
# 删除秘书自己在 AWS 上的资源。必须输入项目名确认。
# 不动共用栈、数据库里的数据和域名 curryxu.com。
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

# 解析记录由 infra.sh 维护、不归任何栈。按线上现有的值原样删除；没有就跳过。
delete_dns_record() {
  local zone_id record
  zone_id="$(aws route53 list-hosted-zones-by-name --dns-name "$HOSTED_ZONE_NAME" --max-items 1 \
    --query "HostedZones[?Name=='${HOSTED_ZONE_NAME}.'] | [0].Id" --output text)"
  [ -n "$zone_id" ] && [ "$zone_id" != "None" ] || die "在 Route 53 里找不到域名 ${HOSTED_ZONE_NAME} 的托管区，解析记录没有删。"
  zone_id="${zone_id##*/}"
  record="$(aws route53 list-resource-record-sets --hosted-zone-id "$zone_id" \
    --query "ResourceRecordSets[?Name=='${DOMAIN_NAME}.' && Type=='A'] | [0]" --output json)"
  if [ -z "$record" ] || [ "$record" = "null" ]; then
    log "解析记录 ${DOMAIN_NAME} 不存在，跳过"
    return 0
  fi
  log "删除解析记录 ${DOMAIN_NAME}"
  aws route53 change-resource-record-sets --hosted-zone-id "$zone_id" \
    --change-batch "{\"Changes\":[{\"Action\":\"DELETE\",\"ResourceRecordSet\":${record}}]}" >/dev/null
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
  require_split_done
  # 放在最前面：等删到秘书的栈才发现的话，运维栈和应用栈已经删掉了
  local site_status
  site_status="$(stack_status "$SITE_STACK")"
  if [ "$site_status" != "NONE" ] && termination_protected "$SITE_STACK"; then
    die "栈 ${SITE_STACK} 开着终止保护，什么都没删。确实要拆，先运行 aws cloudformation update-termination-protection --region ${AWS_REGION} --stack-name ${SITE_STACK} --no-enable-termination-protection，再运行本脚本。"
  fi

  cat <<EOF

即将删除项目 ${PROJECT_NAME} 在 AWS（${AWS_REGION}，账号 ${ACCOUNT_ID}）上秘书自己的资源：
  运维栈 ${OPS_STACK}（错误分诊，没有部署过就跳过）、应用栈 ${APP_STACK}、拆库用的任务栈、秘书的栈 ${SITE_STACK}
  （镜像仓库和里面的镜像、任务安全组、目标组、应用库密钥、证书、监听器规则）、解析记录 ${DOMAIN_NAME}、
  应用配置和 GitHub 令牌两个 Secrets Manager 密钥、沙盒收件人邮箱身份。Issue 仓库里已有的 Issue 不会被删除。
不会删除共用栈 ${BASE_STACK}、数据库里的数据和域名 ${HOSTED_ZONE_NAME}。ai-daily 借用任务安全组，删之前先确认它不再用。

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
  delete_stack_and_wait "$SITE_STACK"
  delete_dns_record
  delete_secrets
  delete_sandbox_identities

  log "清理完成。共用栈 ${BASE_STACK} 和域名 ${HOSTED_ZONE_NAME} 保持原样。"
}

main "$@"
