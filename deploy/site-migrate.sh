#!/usr/bin/env bash
# 切换时段里建 mysecretary-site 的几步（总方案步 6、8、9），管理员运行。每步先列变更集，输入 yes 才执行。
# 用法：site-migrate.sh step6 | step8 | check | step9-import | drift | step9
#   step6         新建栈：新证书、挂到监听器、主机名规则转发到现有目标组
#   step8         加秘书自己的数据库入站规则（临时规则和共用栈的 U3 先做完，见 design.md）
#   check         只读：核对要导入的 4 个资源线上属性和模板一致
#   step9-import  先 check，再把 4 个资源导入本栈，导入后做漂移检查
#   drift         只读：对本栈做一次漂移检查
#   step9         补上 4 个输出
# 步 10 用 deploy/infra.sh。切换做完后本脚本和 cfn/migration/ 可以删掉。
set -euo pipefail
# shellcheck source=lib/common.sh
. "$(dirname "$0")/lib/common.sh"

MIGRATION_DIR="$DEPLOY_DIR/cfn/migration"

previous() { printf 'ParameterKey=%s,UsePreviousValue=true' "$1"; }
value() { printf 'ParameterKey=%s,ParameterValue=%s' "$1" "$2"; }

only_step6() { changes_are_exactly "$1" Add:Certificate Add:ListenerCertificate Add:HostRule; }
only_step8() { changes_are_exactly "$1" Add:DbIngress; }
only_import() { changes_are_exactly "$1" Import:Repository Import:TaskSecurityGroup Import:TargetGroup Import:AppDbSecret; }
only_outputs() { changes_are_exactly "$1"; }

require_site_ready() {
  local status
  status="$(stack_status "$SITE_STACK")"
  is_stack_ready "$status" || die "栈 ${SITE_STACK} 的状态是 ${status}，不能继续。"
}

# 本栈当前的参数值（步 6、8 记下的现有目标组和任务安全组，共用栈去掉输出以后也还在）
site_parameter() {
  local value
  value="$(stack_parameter "$SITE_STACK" "$1")"
  [ -n "$value" ] && [ "$value" != "None" ] || die "栈 ${SITE_STACK} 没有参数 $1，前面的步骤是不是没做完？"
  printf '%s\n' "$value"
}

step6() {
  local status listener target_group
  status="$(stack_status "$SITE_STACK")"
  case "$status" in
    NONE | REVIEW_IN_PROGRESS) ;;
    *) die "栈 ${SITE_STACK} 已经是 ${status}，步 6 只用来新建。" ;;
  esac
  listener="$(shared_output HttpsListenerArn)"
  target_group="$(shared_output TargetGroupArn)"
  changeset_apply "$SITE_STACK" "$MIGRATION_DIR/site-step6.yaml" CREATE only_step6 --parameters \
    "$(value DomainName "$DOMAIN_NAME")" \
    "$(value HttpsListenerArn "$listener")" \
    "$(value TargetGroupArn "$target_group")"
}

step8() {
  require_site_ready
  local db_sg task_sg
  db_sg="$(shared_output DbSecurityGroupId)"
  task_sg="$(shared_output TaskSecurityGroupId)"
  changeset_apply "$SITE_STACK" "$MIGRATION_DIR/site-step8.yaml" UPDATE only_step8 --parameters \
    "$(previous DomainName)" "$(previous HttpsListenerArn)" "$(previous TargetGroupArn)" \
    "$(value DbSecurityGroupId "$db_sg")" \
    "$(value TaskSecurityGroupId "$task_sg")"
}

# 一项不一致就记下，全部查完再退出
CHECK_FAILED=0
expect() { # 名称 期望 实际
  if [ "$2" = "$3" ]; then
    log "一致：$1"
  else
    warn "$1 和模板不一致：期望「$2」，线上「$3」"
    CHECK_FAILED=1
  fi
}

same_json() { # JSON JSON
  python3 -I -c 'import json, sys; sys.exit(0 if json.loads(sys.argv[1]) == json.loads(sys.argv[2]) else 1)' "$1" "$2"
}

# 期望值照 cfn/migration/site-step9-import.yaml；导入要求模板和线上一致，不一致的话下次更新会把线上改掉
check_resources() {
  local vpc alb_sg task_sg target_group row lifecycle
  lookup_network
  vpc="$VPC_ID"
  alb_sg="$(shared_output AlbSecurityGroupId)"
  task_sg="$(site_parameter TaskSecurityGroupId)"
  target_group="$(site_parameter TargetGroupArn)"

  row="$(aws ecr describe-repositories --repository-names "$ECR_REPO" \
    --query 'repositories[0].[repositoryName,imageTagMutability,imageScanningConfiguration.scanOnPush]' --output text)"
  expect "镜像仓库" "$(printf '%s\tIMMUTABLE\tTrue' "$ECR_REPO")" "$row"
  lifecycle="$(aws ecr get-lifecycle-policy --repository-name "$ECR_REPO" --query 'lifecyclePolicyText' --output text)"
  if same_json "$lifecycle" '{"rules":[{"rulePriority":1,"description":"只保留最近 10 个镜像","selection":{"tagStatus":"any","countType":"imageCountMoreThan","countNumber":10},"action":{"type":"expire"}}]}'; then
    log "一致：镜像仓库的保留规则"
  else
    warn "镜像仓库的保留规则和模板不一致，线上：${lifecycle}"
    CHECK_FAILED=1
  fi

  # 描述 VPC 入站规则条数 协议 起止端口 来源安全组 以及没有任何网段和前缀列表来源
  row="$(aws ec2 describe-security-groups --group-ids "$task_sg" \
    --query 'SecurityGroups[0].[Description,VpcId,length(IpPermissions),IpPermissions[0].IpProtocol,IpPermissions[0].FromPort,IpPermissions[0].ToPort,join(`,`,IpPermissions[0].UserIdGroupPairs[].GroupId),length(IpPermissions[0].IpRanges),length(IpPermissions[0].Ipv6Ranges),length(IpPermissions[0].PrefixListIds)]' \
    --output text)"
  expect "任务安全组" "$(printf 'Backend tasks - app port from the load balancer only (tasks have a public IP but no open inbound)\t%s\t1\ttcp\t3000\t3000\t%s\t0\t0\t0' "$vpc" "$alb_sg")" "$row"

  row="$(aws elbv2 describe-target-groups --target-group-arns "$target_group" \
    --query 'TargetGroups[0].[TargetGroupName,TargetType,Protocol,Port,VpcId,HealthCheckProtocol,HealthCheckPath,Matcher.HttpCode,HealthCheckIntervalSeconds,HealthCheckTimeoutSeconds,HealthyThresholdCount,UnhealthyThresholdCount]' \
    --output text)"
  expect "目标组" "$(printf '%s-tg\tip\tHTTP\t3000\t%s\tHTTP\t/health\t200\t30\t5\t2\t3' "$PROJECT_NAME" "$vpc")" "$row"
  row="$(aws elbv2 describe-target-group-attributes --target-group-arn "$target_group" \
    --query "Attributes[?Key=='deregistration_delay.timeout_seconds'].Value | [0]" --output text)"
  expect "目标组的排空时间" 30 "$row"

  # 只读名字和描述，不读密钥内容
  row="$(aws secretsmanager describe-secret --secret-id "${PROJECT_NAME}/app-db" --query '[Name,Description]' --output text)"
  expect "应用库密钥" "$(printf '%s/app-db\tApplication database account mysecretary_app (generated once, not rotated)' "$PROJECT_NAME")" "$row"

  [ "$CHECK_FAILED" = 0 ] || die "线上和模板不一致，没有导入。停下，把上面的差异告诉协调方。"
}

detect_drift() {
  local id result status drift waited=0 interval="${POLL_INTERVAL:-15}"
  id="$(aws cloudformation detect-stack-drift --stack-name "$SITE_STACK" --query StackDriftDetectionId --output text)"
  while :; do
    result="$(aws cloudformation describe-stack-drift-detection-status --stack-drift-detection-id "$id" \
      --query '[DetectionStatus,StackDriftStatus]' --output text)"
    status="$(printf '%s' "$result" | awk '{print $1}')"
    [ "$status" = DETECTION_IN_PROGRESS ] || break
    [ "$waited" -lt 600 ] || die "漂移检查超过 10 分钟没有结束。"
    sleep "$interval"
    waited=$((waited + interval + 1))
  done
  drift="$(printf '%s' "$result" | awk '{print $2}')"
  if [ "$status" = DETECTION_COMPLETE ] && [ "$drift" = IN_SYNC ]; then
    log "漂移检查通过：栈 ${SITE_STACK} 和模板一致"
    return 0
  fi
  aws cloudformation describe-stack-resource-drifts --stack-name "$SITE_STACK" \
    --stack-resource-drift-status-filters MODIFIED DELETED \
    --query 'StackResourceDrifts[].[LogicalResourceId,StackResourceDriftStatus,join(`,`,PropertyDifferences[].PropertyPath)]' --output text >&2 || true
  die "漂移检查没有通过（${status} ${drift}）。停下，把上面的差异告诉协调方，先不要做步 9 的补输出。"
}

step9_import() {
  require_site_ready
  check_resources
  local alb_sg secret_arn work
  alb_sg="$(shared_output AlbSecurityGroupId)"
  secret_arn="$(aws secretsmanager describe-secret --secret-id "${PROJECT_NAME}/app-db" --query ARN --output text)"
  work="$(mktemp -d)"
  printf '[%s,%s,%s,%s]\n' \
    "{\"ResourceType\":\"AWS::ECR::Repository\",\"LogicalResourceId\":\"Repository\",\"ResourceIdentifier\":{\"RepositoryName\":\"${ECR_REPO}\"}}" \
    "{\"ResourceType\":\"AWS::EC2::SecurityGroup\",\"LogicalResourceId\":\"TaskSecurityGroup\",\"ResourceIdentifier\":{\"Id\":\"$(site_parameter TaskSecurityGroupId)\"}}" \
    "{\"ResourceType\":\"AWS::ElasticLoadBalancingV2::TargetGroup\",\"LogicalResourceId\":\"TargetGroup\",\"ResourceIdentifier\":{\"TargetGroupArn\":\"$(site_parameter TargetGroupArn)\"}}" \
    "{\"ResourceType\":\"AWS::SecretsManager::Secret\",\"LogicalResourceId\":\"AppDbSecret\",\"ResourceIdentifier\":{\"Id\":\"${secret_arn}\"}}" \
    >"$work/import.json"
  log "导入清单：$(cat "$work/import.json")"
  changeset_apply "$SITE_STACK" "$MIGRATION_DIR/site-step9-import.yaml" IMPORT only_import \
    --resources-to-import "file://$work/import.json" --parameters \
    "$(previous DomainName)" "$(previous HttpsListenerArn)" "$(previous TargetGroupArn)" \
    "$(previous DbSecurityGroupId)" "$(previous TaskSecurityGroupId)" \
    "$(value ProjectName "$PROJECT_NAME")" "$(value VpcId "$VPC_ID")" "$(value ContainerPort 3000)" \
    "$(value AlbSecurityGroupId "$alb_sg")"
  rm -rf "$work"
  detect_drift
}

step9() {
  require_site_ready
  local key out
  changeset_apply "$SITE_STACK" "$MIGRATION_DIR/site-step9.yaml" UPDATE only_outputs --parameters \
    "$(previous DomainName)" "$(previous HttpsListenerArn)" "$(previous TargetGroupArn)" \
    "$(previous DbSecurityGroupId)" "$(previous TaskSecurityGroupId)" \
    "$(previous ProjectName)" "$(previous VpcId)" "$(previous ContainerPort)" "$(previous AlbSecurityGroupId)"
  for key in RepositoryUri TargetGroupArn TaskSecurityGroupId AppDbSecretArn; do
    out="$(stack_output "$SITE_STACK" "$key")"
    [ -n "$out" ] && [ "$out" != "None" ] || die "栈 ${SITE_STACK} 还没有输出 ${key}，发版和一次性任务会失败。停下，告诉协调方。"
  done
  log "4 个输出都有了"
}

main() {
  case "$# ${1:-}" in
    "1 step6" | "1 step8" | "1 check" | "1 step9-import" | "1 drift" | "1 step9") ;;
    *) die "用法：deploy/site-migrate.sh step6 | step8 | check | step9-import | drift | step9" ;;
  esac
  load_config
  preflight
  case "$1" in
    step6) step6 ;;
    step8) step8 ;;
    check)
      require_site_ready
      check_resources
      ;;
    step9-import) step9_import ;;
    drift)
      require_site_ready
      detect_drift
      ;;
    step9) step9 ;;
  esac
}

main "$@"
