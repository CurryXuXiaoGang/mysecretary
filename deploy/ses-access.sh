#!/usr/bin/env bash
# 申请 SES 生产发信权限（只在从未申请过时提交一次），并为沙盒期间的收件人创建邮箱身份。可重复运行。
set -euo pipefail
# shellcheck source=lib/common.sh
. "$(dirname "$0")/lib/common.sh"

submit_request() {
  local use_case_file="$DEPLOY_DIR/ses/use-case.txt"
  [ -f "$use_case_file" ] || die "找不到用途描述文件 ${use_case_file}。"
  log "提交 SES 生产权限申请（事务类邮件，网站 ${SES_WEBSITE_URL}）"
  local contact=()
  if [ -n "$BUDGET_EMAIL" ]; then contact=(--additional-contact-email-addresses "$BUDGET_EMAIL"); fi
  aws sesv2 put-account-details \
    --production-access-enabled \
    --mail-type TRANSACTIONAL \
    --website-url "$SES_WEBSITE_URL" \
    --use-case-description "$(cat "$use_case_file")" \
    --contact-language EN \
    ${contact[@]+"${contact[@]}"}
}

ensure_sandbox_recipients() {
  local addr
  # shellcheck disable=SC2046
  for addr in $(printf '%s' "$SES_SANDBOX_RECIPIENTS" | tr ',' ' '); do
    if aws sesv2 get-email-identity --email-identity "$addr" >/dev/null 2>&1; then
      log "收件人 ${addr} 的邮箱身份已存在，跳过"
    else
      aws sesv2 create-email-identity --email-identity "$addr" >/dev/null
      log "已为 ${addr} 创建邮箱身份：请到该邮箱点击 AWS 发来的确认链接（沙盒期间只能给已确认的邮箱发信）"
    fi
  done
}

main() {
  load_config
  preflight

  local status
  status="$(ses_account_status)"
  case "$status" in
    NONE)
      submit_request
      status="$(ses_account_status)"
      log "SES 生产权限：已提交申请（当前状态 ${status}）。$(ses_status_text "$status")"
      ;;
    *)
      log "SES 生产权限：$(ses_status_text "$status")。不再重复提交。"
      ;;
  esac

  if [ "$status" != "ENABLED" ]; then
    ensure_sandbox_recipients
  fi

  local identity
  identity="$(aws sesv2 get-email-identity --email-identity "$HOSTED_ZONE_NAME" \
    --query '[VerifiedForSendingStatus,DkimAttributes.Status]' --output text 2>/dev/null || true)"
  if [ -n "$identity" ]; then
    log "发信域名 ${HOSTED_ZONE_NAME}（可发信 / DKIM 状态）：${identity}"
  else
    log "发信域名 ${HOSTED_ZONE_NAME} 还没有创建，先运行 deploy/infra.sh。"
  fi
}

main "$@"
