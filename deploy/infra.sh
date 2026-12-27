#!/usr/bin/env bash
# 部署秘书自己的栈 mysecretary-site（镜像仓库、任务安全组、目标组、应用库密钥、证书和主机名规则），并维护秘书域名的解析记录。
# 可重复运行；改栈之前列出变更集，输入 yes 才执行。负载均衡、数据库、集群、发信等共用资源在 mysecretary-base 里，归 curryxu 仓库管，这里只读它的输出。
set -euo pipefail
# shellcheck source=lib/common.sh
. "$(dirname "$0")/lib/common.sh"

# 域名 -> 负载均衡器的别名记录。记录不归任何栈管：值一致就不动，不一致或没有就 UPSERT。
ensure_dns_record() {
  local zone_id="$1" alb_dns="$2" alb_zone="$3" current want
  current="$(aws route53 list-resource-record-sets --hosted-zone-id "$zone_id" \
    --query "ResourceRecordSets[?Name=='${DOMAIN_NAME}.' && Type=='A'] | [0].AliasTarget.[DNSName,HostedZoneId,EvaluateTargetHealth]" \
    --output text)"
  want="$(printf '%s\t%s\tTrue' "${alb_dns%.}" "$alb_zone" | tr '[:upper:]' '[:lower:]')"
  current="$(printf '%s' "$current" | sed 's/\.\([[:space:]]\)/\1/' | tr '[:upper:]' '[:lower:]')"
  if [ "$current" = "$want" ]; then
    log "解析记录 ${DOMAIN_NAME} 已经指向负载均衡器，不改"
    return 0
  fi
  log "写解析记录 ${DOMAIN_NAME} -> ${alb_dns}"
  aws route53 change-resource-record-sets --hosted-zone-id "$zone_id" --change-batch \
    "{\"Changes\":[{\"Action\":\"UPSERT\",\"ResourceRecordSet\":{\"Name\":\"${DOMAIN_NAME}.\",\"Type\":\"A\",\"AliasTarget\":{\"HostedZoneId\":\"${alb_zone}\",\"DNSName\":\"${alb_dns}\",\"EvaluateTargetHealth\":true}}}]}" >/dev/null
}

main() {
  load_config
  preflight
  require_split_done

  local zone_line zone_id zone_name
  zone_line="$(aws route53 list-hosted-zones-by-name --dns-name "$HOSTED_ZONE_NAME" --max-items 1 \
    --query 'HostedZones[0].[Id,Name]' --output text)"
  zone_id="$(printf '%s' "$zone_line" | awk '{print $1}')"
  zone_name="$(printf '%s' "$zone_line" | awk '{print $2}')"
  [ "$zone_name" = "${HOSTED_ZONE_NAME}." ] ||
    die "在 Route 53 里找不到域名 ${HOSTED_ZONE_NAME} 的托管区。请先确认域名已注册、托管区已创建。"
  zone_id="${zone_id##*/}"

  local listener alb_sg db_sg alb_dns alb_zone
  listener="$(shared_output HttpsListenerArn)"
  alb_sg="$(shared_output AlbSecurityGroupId)"
  db_sg="$(shared_output DbSecurityGroupId)"
  alb_dns="$(shared_output LoadBalancerDnsName)"
  alb_zone="$(shared_output LoadBalancerZoneId)"

  prepare_stack "$SITE_STACK"
  local status
  status="$(stack_status "$SITE_STACK")"
  if [ "$status" = "NONE" ] || [ "$status" = "REVIEW_IN_PROGRESS" ]; then
    purge_scheduled_secrets
  fi

  lookup_network
  log "部署栈 ${SITE_STACK}"
  SITE_DB_SG="$db_sg"
  local type=UPDATE
  case "$status" in NONE | REVIEW_IN_PROGRESS) type=CREATE ;; esac
  changeset_apply "$SITE_STACK" "$DEPLOY_DIR/cfn/site.yaml" "$type" site_changes_are_safe --parameters \
    "ParameterKey=ProjectName,ParameterValue=${PROJECT_NAME}" \
    "ParameterKey=DomainName,ParameterValue=${DOMAIN_NAME}" \
    "ParameterKey=HttpsListenerArn,ParameterValue=${listener}" \
    "ParameterKey=VpcId,ParameterValue=${VPC_ID}" \
    "ParameterKey=AlbSecurityGroupId,ParameterValue=${alb_sg}" \
    "ParameterKey=DbSecurityGroupId,ParameterValue=${db_sg}"

  ensure_termination_protection "$SITE_STACK"
  ensure_dns_record "$zone_id" "$alb_dns" "$alb_zone"
  log "栈 ${SITE_STACK}：$(stack_status "$SITE_STACK")，地址 https://${DOMAIN_NAME}"
}

main "$@"
