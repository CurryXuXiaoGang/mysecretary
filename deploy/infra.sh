#!/usr/bin/env bash
# 部署 base 栈（镜像仓库、数据库、证书、负载均衡、DNS、发信域名、预算告警等）。可重复运行：
# 栈已经和模板一致就什么都不改并以 0 退出；上次创建失败的栈会先清理再重建。
set -euo pipefail
# shellcheck source=lib/common.sh
. "$(dirname "$0")/lib/common.sh"

latest_postgres16() {
  # shellcheck disable=SC2016
  aws rds describe-db-engine-versions --engine postgres \
    --query 'DBEngineVersions[?starts_with(EngineVersion, `16.`)].EngineVersion' --output text |
    tr '\t' '\n' | sort -t. -k2,2n | tail -n 1
}

main() {
  load_config
  preflight
  [ -n "$BUDGET_EMAIL" ] || die "deploy.local.env 里缺少 BUDGET_EMAIL（预算告警的收件邮箱）。参考 deploy.example.env。"

  local zone_line zone_id zone_name
  zone_line="$(aws route53 list-hosted-zones-by-name --dns-name "$HOSTED_ZONE_NAME" --max-items 1 \
    --query 'HostedZones[0].[Id,Name]' --output text)"
  zone_id="$(printf '%s' "$zone_line" | awk '{print $1}')"
  zone_name="$(printf '%s' "$zone_line" | awk '{print $2}')"
  [ "$zone_name" = "${HOSTED_ZONE_NAME}." ] ||
    die "在 Route 53 里找不到域名 ${HOSTED_ZONE_NAME} 的托管区。请先确认域名已注册、托管区已创建。"
  zone_id="${zone_id##*/}"

  local site_status
  site_status="$(stack_status "$SITE_STACK")"
  [ "$site_status" = "NONE" ] ||
    die "栈 ${SITE_STACK} 已经存在：共用资源已经归 curryxu 仓库管，这里的旧模板不能再更新 ${BASE_STACK}。没有改动任何资源。"

  prepare_stack "$BASE_STACK"
  local status
  status="$(stack_status "$BASE_STACK")"

  # 已存在的栈沿用当前的数据库版本，避免这次脚本顺手把数据库升级了
  local engine_version=""
  if is_stack_ready "$status"; then
    engine_version="$(stack_parameter "$BASE_STACK" DbEngineVersion)"
  fi
  if [ -z "$engine_version" ] || [ "$engine_version" = "None" ]; then
    engine_version="$(latest_postgres16)"
    [ -n "$engine_version" ] || die "查不到 PostgreSQL 16 的可用版本，请检查区域和权限。"
  fi

  if [ "$status" = "NONE" ]; then
    purge_scheduled_secrets
  fi

  lookup_network
  log "部署栈 ${BASE_STACK}（PostgreSQL ${engine_version}；首次创建约需 15–20 分钟，之后没有变化就是几秒）"
  cfn_deploy "$BASE_STACK" "$DEPLOY_DIR/cfn/base.yaml" \
    "ProjectName=${PROJECT_NAME}" \
    "DomainName=${DOMAIN_NAME}" \
    "HostedZoneId=${zone_id}" \
    "HostedZoneName=${HOSTED_ZONE_NAME}" \
    "SesFromAddress=${SES_FROM_ADDRESS}" \
    "VpcId=${VPC_ID}" \
    "SubnetIds=${SUBNET_IDS}" \
    "DbEngineVersion=${engine_version}" \
    "BudgetEmail=${BUDGET_EMAIL}" \
    "BudgetLimitUsd=${BUDGET_LIMIT_USD}"

  ensure_termination_protection "$BASE_STACK"
  log "栈 ${BASE_STACK}：$(stack_status "$BASE_STACK")，地址 $(stack_output "$BASE_STACK" Url)"
}

main "$@"
