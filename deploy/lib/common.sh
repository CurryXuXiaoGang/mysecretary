#!/usr/bin/env bash
# 所有部署脚本共用的函数，由其他脚本 source，不单独运行。
# 兼容 macOS 自带的 bash 3.2：不用关联数组、mapfile、${var,,}。

if [ -n "${_DEPLOY_COMMON_LOADED:-}" ]; then return 0; fi
_DEPLOY_COMMON_LOADED=1

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPO_ROOT="${DEPLOY_REPO_ROOT:-$(cd "$DEPLOY_DIR/.." && pwd)}"

log() { printf '[%s] %s\n' "$(date +%H:%M:%S)" "$*"; }
warn() { printf '[警告] %s\n' "$*" >&2; }
die() {
  printf '[错误] %s\n' "$*" >&2
  exit 1
}

# ---------------------------------------------------------------- 配置

# 这里设置的变量由 source 本文件的各个脚本使用
# shellcheck disable=SC2034
load_config() {
  local env_file="${DEPLOY_ENV_FILE:-$DEPLOY_DIR/deploy.local.env}"
  if [ -f "$env_file" ]; then
    # shellcheck disable=SC1090
    . "$env_file"
  fi
  : "${AWS_REGION:=ap-southeast-1}"
  : "${PROJECT_NAME:=mysecretary}"
  : "${DOMAIN_NAME:=mysecretary.curryxu.com}"
  : "${HOSTED_ZONE_NAME:=curryxu.com}"
  : "${SES_WEBSITE_URL:=https://github.com/CurryXuXiaoGang}"
  : "${SES_SANDBOX_RECIPIENTS:=}"
  : "${BUDGET_EMAIL:=}" # 只用作 SES 生产权限申请的联系邮箱
  : "${SECRETS_FILE:=$DEPLOY_DIR/secrets.local.yaml}"
  : "${DB_SSLMODE:=verify-full}"
  : "${EXPECTED_ACCOUNT_ID:=}"
  : "${ISSUE_REPO:=CurryXuXiaoGang/mysecretary}"
  : "${ALLOW_PUBLIC_ISSUE_REPO:=false}"
  : "${TRIAGE_ENABLED:=true}"
  : "${TRIAGE_DAILY_LIMIT:=10}"
  : "${FEEDBACK_DAILY_LIMIT:=30}"
  : "${GITHUB_TOKEN_FILE:=$DEPLOY_DIR/github-issue-token.local}"

  BASE_STACK="${PROJECT_NAME}-base"
  # 秘书自己的资源以后住在这个栈里（还不存在也没关系，见 own_output）
  SITE_STACK="${PROJECT_NAME}-site"
  APP_STACK="${PROJECT_NAME}-app"
  OPS_STACK="${PROJECT_NAME}-ops"
  ECR_REPO="${PROJECT_NAME}-backend"
  CLUSTER_NAME="${PROJECT_NAME}"
  SERVICE_NAME="${PROJECT_NAME}-backend"
  TASK_FAMILY="${PROJECT_NAME}-backend"
  LOG_GROUP="/ecs/${PROJECT_NAME}"
  APP_CONFIG_SECRET_NAME="${PROJECT_NAME}/app-config"
  TOKEN_SECRET_NAME="${PROJECT_NAME}/github-issue-token"
  DB_ADMIN_STACK="${PROJECT_NAME}-db-admin"
  DB_ADMIN_FAMILY="${PROJECT_NAME}-db-admin"
  TRIAGE_FUNCTION="${PROJECT_NAME}-error-triage"
  TRIAGE_FILTER_NAME="${PROJECT_NAME}-error-triage"

  export AWS_REGION AWS_DEFAULT_REGION="$AWS_REGION" AWS_PAGER=""
}

# ---------------------------------------------------------------- 前置检查

# 用法：preflight [--docker]。任何一项不满足就退出，此前不调用任何会改动资源的命令。
preflight() {
  local need_docker=0
  if [ "${1:-}" = "--docker" ]; then need_docker=1; fi

  command -v aws >/dev/null 2>&1 ||
    die "找不到 aws 命令。请安装 AWS CLI v2：https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html"

  local version
  version="$(aws --version 2>&1 | head -n 1)"
  case "$version" in
    aws-cli/[2-9].* | aws-cli/[1-9][0-9].*) ;;
    *) die "AWS CLI 版本太旧（${version:-未知}）。请安装 AWS CLI v2 后重试。" ;;
  esac

  if [ "$need_docker" = 1 ]; then
    command -v docker >/dev/null 2>&1 || die "找不到 docker 命令。请先安装并启动 Docker Desktop。"
    docker info >/dev/null 2>&1 || die "Docker 没有在运行。请先启动 Docker Desktop，等它就绪后重新运行。"
  fi

  [ "$AWS_REGION" = "ap-southeast-1" ] ||
    die "区域必须是 ap-southeast-1（现在是 ${AWS_REGION}）。请检查 deploy.local.env 里的 AWS_REGION 和环境变量。"

  ACCOUNT_ID="$(aws sts get-caller-identity --query Account --output text 2>/dev/null)" ||
    die "AWS 凭证无效或已过期。请运行 aws configure（或 aws sso login）后重试。"
  [ -n "$ACCOUNT_ID" ] || die "拿不到 AWS 账号 ID，请检查凭证。"
  if [ -n "$EXPECTED_ACCOUNT_ID" ] && [ "$ACCOUNT_ID" != "$EXPECTED_ACCOUNT_ID" ]; then
    die "当前凭证属于账号 ${ACCOUNT_ID}，但 deploy.local.env 里期望的是 ${EXPECTED_ACCOUNT_ID}。"
  fi
  log "AWS 账号 ${ACCOUNT_ID}，区域 ${AWS_REGION}"
}

# ---------------------------------------------------------------- 查询

# 默认 VPC 和它的公有子网（每个可用区一个，排序后顺序稳定，避免参数被误判为变化）
lookup_network() {
  VPC_ID="$(aws ec2 describe-vpcs --filters Name=isDefault,Values=true --query 'Vpcs[0].VpcId' --output text)"
  if [ -z "$VPC_ID" ] || [ "$VPC_ID" = "None" ]; then
    die "这个区域没有默认 VPC。请先在 EC2 控制台创建默认 VPC，或修改模板指定网络。"
  fi
  SUBNET_IDS="$(aws ec2 describe-subnets \
    --filters "Name=vpc-id,Values=${VPC_ID}" Name=default-for-az,Values=true \
    --query 'sort(Subnets[].SubnetId)' --output text | tr '\t' ',')"
  case "$SUBNET_IDS" in
    *,*) ;;
    *) die "默认 VPC 里的子网少于两个（${SUBNET_IDS:-没有}），负载均衡器需要至少两个可用区。" ;;
  esac
}

# 打印栈状态；栈不存在时打印 NONE。注意：不要写成 local x="$(stack_status …)"，会吞掉失败。
stack_status() {
  local out rc=0
  out="$(aws cloudformation describe-stacks --stack-name "$1" --query 'Stacks[0].StackStatus' --output text 2>&1)" || rc=$?
  if [ "$rc" -eq 0 ]; then
    printf '%s\n' "$out"
    return 0
  fi
  case "$out" in
    *"does not exist"*) echo NONE ;;
    *) die "查询栈 $1 失败：${out}" ;;
  esac
}

stack_output() {
  aws cloudformation describe-stacks --stack-name "$1" \
    --query "Stacks[0].Outputs[?OutputKey=='$2'].OutputValue | [0]" --output text
}

stack_parameter() {
  aws cloudformation describe-stacks --stack-name "$1" \
    --query "Stacks[0].Parameters[?ParameterKey=='$2'].ParameterValue | [0]" --output text
}

# IMPORT_ROLLBACK_COMPLETE：导入失败后栈退回到导入前的稳定状态，可以重新导入
is_stack_ready() {
  case "$1" in
    CREATE_COMPLETE | UPDATE_COMPLETE | UPDATE_ROLLBACK_COMPLETE | IMPORT_COMPLETE | IMPORT_ROLLBACK_COMPLETE) return 0 ;;
    *) return 1 ;;
  esac
}

# 共用值（数据库地址、集群、告警主题、别的库的密钥）：读共用栈的输出
shared_output() {
  local value
  value="$(stack_output "$BASE_STACK" "$1")" || exit 1
  [ -n "$value" ] && [ "$value" != "None" ] || die "共用栈 ${BASE_STACK} 没有输出 $1。"
  printf '%s\n' "$value"
}

# 注意：这两个函数在 $(…) 里运行，bash 在那里不继承 set -e，所以每次查询都要自己 || exit 1。
# 秘书自己的值（镜像仓库、目标组、任务安全组、应用库密钥）：新栈有就用新栈的，否则读共用栈。
# 新栈不存在、没就绪、没有这个输出，都当作没有；查栈状态报别的错（比如没权限）直接退出。
own_output() {
  local status value=""
  status="$(stack_status "$SITE_STACK")" || exit 1
  if is_stack_ready "$status"; then
    value="$(stack_output "$SITE_STACK" "$1")" || exit 1
  fi
  if [ -n "$value" ] && [ "$value" != "None" ]; then
    printf '%s\n' "$value"
    return 0
  fi
  shared_output "$1"
}

# 分诊是否在运行：应用日志组上有没有分诊的日志订阅
triage_filter_exists() {
  local name
  name="$(aws logs describe-subscription-filters --log-group-name "$LOG_GROUP" \
    --filter-name-prefix "$TRIAGE_FILTER_NAME" --query 'subscriptionFilters[0].filterName' --output text 2>/dev/null || true)"
  [ -n "$name" ] && [ "$name" != "None" ]
}

# ---------------------------------------------------------------- 共用资源

# 共用栈 mysecretary-base 里还有秘书的资源时（搬到 mysecretary-site 的切换没做完）退出：
# 这时建秘书的栈会重名，删解析记录会删掉共用栈正在管的那条。
require_split_done() {
  local status value
  status="$(stack_status "$BASE_STACK")"
  [ "$status" != "NONE" ] || die "共用栈 ${BASE_STACK} 不存在。它归 curryxu 仓库管，请先在那边部署。"
  value="$(stack_output "$BASE_STACK" TargetGroupArn)"
  [ -z "$value" ] || [ "$value" = "None" ] ||
    die "共用栈 ${BASE_STACK} 里还有秘书的资源（切换没做完）。没有改动任何资源。"
}

# ---------------------------------------------------------------- 栈的幂等处理

# 等到栈不再处于 *_IN_PROGRESS，打印最终状态
wait_stack_settled() {
  local name="$1" status waited=0 interval="${POLL_INTERVAL:-15}" max="${STACK_WAIT_MAX:-3600}"
  while :; do
    status="$(stack_status "$name")"
    case "$status" in
      # 建了变更集还没执行的空栈，不会自己变化
      REVIEW_IN_PROGRESS)
        printf '%s\n' "$status"
        return 0
        ;;
      *_IN_PROGRESS)
        [ "$waited" -lt "$max" ] || die "等待栈 ${name} 结束超过 ${max} 秒（状态 ${status}），请到 CloudFormation 控制台查看。"
        log "栈 ${name} 状态 ${status}，等待…" >&2
        sleep "$interval"
        waited=$((waited + interval))
        ;;
      *)
        printf '%s\n' "$status"
        return 0
        ;;
    esac
  done
}

# 部署前把栈整理到可以 deploy 的状态。失败的"首次创建"必须先删掉才能重建（CloudFormation 的限制）。
prepare_stack() {
  local name="$1" status
  status="$(wait_stack_settled "$name")"
  case "$status" in
    NONE | REVIEW_IN_PROGRESS | CREATE_COMPLETE | UPDATE_COMPLETE | UPDATE_ROLLBACK_COMPLETE | IMPORT_COMPLETE | IMPORT_ROLLBACK_COMPLETE) ;;
    ROLLBACK_COMPLETE | CREATE_FAILED | ROLLBACK_FAILED)
      warn "栈 ${name} 处于 ${status}（上一次创建失败），先删除再重建。"
      aws cloudformation delete-stack --stack-name "$name"
      aws cloudformation wait stack-delete-complete --stack-name "$name" ||
        die "栈 ${name} 清理失败，请在 CloudFormation 控制台查看原因，处理后重新运行。"
      ;;
    *)
      die "栈 ${name} 处于 ${status}，脚本不会自动处理。请到 CloudFormation 控制台查看原因（可能需要手动继续回滚或删除），处理后重新运行。"
      ;;
  esac
}

# 用法：cfn_deploy 栈名 模板文件 Key=Value ...
cfn_deploy() {
  local stack="$1" template="$2"
  shift 2
  aws cloudformation deploy \
    --stack-name "$stack" \
    --template-file "$template" \
    --capabilities CAPABILITY_IAM \
    --no-fail-on-empty-changeset \
    --tags "Project=${PROJECT_NAME}" \
    --parameter-overrides "$@"
}

# ---------------------------------------------------------------- 先看变更集再执行（秘书的栈 mysecretary-site）

describe_change_set() { # 栈 变更集名 查询
  aws cloudformation describe-change-set --stack-name "$1" --change-set-name "$2" --query "$3" --output text
}

drop_change_set() { # 栈 变更集名
  aws cloudformation delete-change-set --stack-name "$1" --change-set-name "$2" >/dev/null ||
    warn "变更集 $2 没有删掉，请手动删除。"
}

# 用法：changeset_apply 栈 模板 CREATE|UPDATE|IMPORT 检查函数 [create-change-set 的其他参数...]
# 建变更集 → 列出清单 → 检查函数放行 → 输入 yes 才执行这同一份。其他情况删掉变更集，什么都不改。
changeset_apply() {
  local stack="$1" template="$2" type="$3" check="$4" name rows reason answer waiter
  shift 4
  name="site-$(date +%s)"
  aws cloudformation create-change-set --stack-name "$stack" --change-set-name "$name" --change-set-type "$type" \
    --template-body "file://${template}" --tags "Key=Project,Value=${PROJECT_NAME}" "$@" >/dev/null ||
    die "建变更集失败。没有改动任何资源。"

  if ! aws cloudformation wait change-set-create-complete --stack-name "$stack" --change-set-name "$name"; then
    reason="$(describe_change_set "$stack" "$name" '[Status,StatusReason]')"
    drop_change_set "$stack" "$name"
    case "$reason" in
      *"didn't contain changes"* | *"No updates are to be performed"*)
        log "变更集为空，栈 ${stack} 没有要改的"
        return 0
        ;;
      *) die "变更集生成失败：${reason}" ;;
    esac
  fi

  rows="$(describe_change_set "$stack" "$name" \
    'Changes[].ResourceChange.[Action, LogicalResourceId, Replacement || `"-"`, PolicyAction || `"-"`, join(`","`, Scope || `[]`) || `"-"`]')"
  [ "$rows" != None ] || rows=""
  printf '栈 %s 的变更清单（动作 逻辑ID Replacement PolicyAction Scope）：\n%s\n' "$stack" "${rows:-（没有资源变更，只改输出）}"
  DB_RULE_ID=""
  if ! "$check" "$rows"; then
    drop_change_set "$stack" "$name"
    die "变更清单不符合预期，没有执行。停下，把上面的清单告诉协调方。"
  fi

  if [ -n "$DB_RULE_ID" ]; then
    printf '变更清单把 DbIngress 标成替换。已核对现有规则 %s：所在安全组、来源安全组（栈里的 TaskSecurityGroup）、协议 tcp、端口 5432 都和模板一致，判断是预览误报。\n' "$DB_RULE_ID"
    printf '确认按误报处理，输入 yes：'
    answer=""
    read -r answer || true
    if [ "$answer" != yes ]; then
      drop_change_set "$stack" "$name"
      die "没有输入 yes，什么都没改。"
    fi
  fi

  printf '输入 yes 执行：'
  answer=""
  read -r answer || true
  if [ "$answer" != yes ]; then
    drop_change_set "$stack" "$name"
    die "没有输入 yes，什么都没改。"
  fi

  case "$type" in
    CREATE) waiter="stack-create-complete" ;;
    IMPORT) waiter="stack-import-complete" ;;
    *) waiter="stack-update-complete" ;;
  esac
  aws cloudformation execute-change-set --stack-name "$stack" --change-set-name "$name" || die "执行变更集失败。"
  aws cloudformation wait "$waiter" --stack-name "$stack" ||
    die "没有等到栈 ${stack} 更新成功。请到 CloudFormation 控制台查看事件。"

  if [ -n "$DB_RULE_ID" ]; then
    local after
    after="$(db_rule_ids "$DB_RULE_GROUP" "$DB_RULE_SOURCE")" || die "更新完成，但查不到数据库规则，请马上核对安全组 ${DB_RULE_GROUP}。"
    [ "$after" = "$DB_RULE_ID" ] ||
      die "更新完成，但数据库规则编号变了：之前 ${DB_RULE_ID}，现在 ${after:-没有}。请马上核对安全组 ${DB_RULE_GROUP}，并告诉协调方。"
    log "数据库规则编号没变：${DB_RULE_ID}"
  fi
}

# 清单里恰好是这些“动作:逻辑ID”，并且没有替换。用法：changes_are_exactly 清单 动作:逻辑ID...
changes_are_exactly() {
  local rows="$1" action id replacement rest got="" want
  shift
  while IFS=$'\t' read -r action id replacement rest; do
    [ -n "$action" ] || continue
    case "$replacement" in
      True | Conditional)
        warn "${id} 会被替换（Replacement=${replacement}）。"
        return 1
        ;;
    esac
    got="${got}${action}:${id}"$'\n'
  done <<<"$rows"
  want="$([ "$#" -eq 0 ] || printf '%s\n' "$@" | sort)"
  [ "$(printf '%s' "$got" | sort)" = "$want" ] && return 0
  warn "清单应当恰好是：${*:-（没有资源变更）}"
  return 1
}

# 安全组里“来自某安全组、tcp 5432”的入站规则编号（多条时用制表符隔开，没有就是空）
db_rule_ids() { # 数据库安全组 来源安全组
  local ids
  ids="$(aws ec2 describe-security-group-rules --filters "Name=group-id,Values=$1" \
    --query "SecurityGroupRules[?IsEgress==\`false\` && IpProtocol=='tcp' && FromPort==\`5432\` && ToPort==\`5432\` && ReferencedGroupInfo.GroupId=='$2'].SecurityGroupRuleId" \
    --output text)" || return 1
  [ "$ids" = None ] || printf '%s' "$ids"
}

# 变更集把 DbIngress 标成替换时用：现有规则和模板要建的规则完全一样，才认为是预览误报。
# 通过时设 DB_RULE_ID / DB_RULE_GROUP / DB_RULE_SOURCE；有一样不同返回 1。
# 依赖 SITE_DB_SG（这次要传给模板的数据库安全组）。
db_rule_matches() {
  local current source ids physical
  current="$(stack_parameter "$SITE_STACK" DbSecurityGroupId)" || return 1
  if [ "$current" != "${SITE_DB_SG:-}" ]; then
    warn "数据库安全组要从 ${current} 换成 ${SITE_DB_SG:-（空）}。"
    return 1
  fi
  source="$(aws cloudformation describe-stack-resource --stack-name "$SITE_STACK" --logical-resource-id TaskSecurityGroup \
    --query 'StackResourceDetail.PhysicalResourceId' --output text)" || return 1
  ids="$(db_rule_ids "$current" "$source")" || return 1
  case "$ids" in
    "" | *[[:space:]]*)
      warn "安全组 ${current} 里来自 ${source} 的 tcp 5432 规则应当恰好一条，现在是：${ids:-没有}。"
      return 1
      ;;
  esac
  physical="$(aws cloudformation describe-stack-resource --stack-name "$SITE_STACK" --logical-resource-id DbIngress \
    --query 'StackResourceDetail.PhysicalResourceId' --output text)" || return 1
  case "$physical" in
    sgr-*)
      if [ "$physical" != "$ids" ]; then
        warn "栈里的 DbIngress 是规则 ${physical}，安全组里匹配的是 ${ids}。"
        return 1
      fi
      ;;
  esac
  DB_RULE_ID="$ids"
  DB_RULE_GROUP="$current"
  DB_RULE_SOURCE="$source"
}

# 平时更新秘书的栈：不许删除；除了核对过的 DbIngress 误报，任何资源标成替换都停下
site_changes_are_safe() {
  local rows="$1" action id replacement rest bad=0 db_flagged=""
  while IFS=$'\t' read -r action id replacement rest; do
    [ -n "$action" ] || continue
    case "$action" in
      Add) continue ;;
      Modify) ;;
      *)
        warn "不允许的变更：${action} ${id}。"
        bad=1
        continue
        ;;
    esac
    case "$replacement" in
      True | Conditional)
        if [ "$id" = DbIngress ]; then
          db_flagged="$replacement"
        else
          warn "${id} 会被替换（Replacement=${replacement}）。"
          bad=1
        fi
        ;;
    esac
  done <<<"$rows"
  [ "$bad" = 0 ] || return 1
  [ -z "$db_flagged" ] || db_rule_matches || {
    warn "DbIngress 会被替换（Replacement=${db_flagged}），而且核对不通过。"
    return 1
  }
}

# ---------------------------------------------------------------- 终止保护（秘书的栈）

# 查不出来就退出，不当作没开
termination_protected() {
  local value
  value="$(aws cloudformation describe-stacks --stack-name "$1" --query 'Stacks[0].EnableTerminationProtection' --output text)" ||
    die "查不到栈 $1 的终止保护状态。"
  [ "$value" = "True" ]
}

# 开不了只告警：栈本身已经部署好了
ensure_termination_protection() {
  if termination_protected "$1"; then return 0; fi
  log "开启栈 $1 的终止保护"
  aws cloudformation update-termination-protection --stack-name "$1" --enable-termination-protection >/dev/null ||
    warn "没能开启栈 $1 的终止保护（多半是权限不够）。请用有 cloudformation:UpdateTerminationProtection 权限的身份开启。"
}

# ---------------------------------------------------------------- 密钥

# 栈被删除后，它创建的密钥会进入"待删除"等待期，同名密钥在期间无法重建。
# 只清秘书自己的应用库密钥：它属于已不存在的栈，里面的值对新栈没有用。
secret_pending_deletion() {
  local deleted
  deleted="$(aws secretsmanager describe-secret --secret-id "$1" --query DeletedDate --output text 2>/dev/null || true)"
  [ -n "$deleted" ] && [ "$deleted" != "None" ]
}

purge_scheduled_secrets() {
  local name="${PROJECT_NAME}/app-db"
  if secret_pending_deletion "$name"; then
    log "密钥 ${name} 还在删除等待期，彻底删除它，好让新栈重新创建同名密钥"
    aws secretsmanager delete-secret --secret-id "$name" --force-delete-without-recovery >/dev/null
  fi
}

# ---------------------------------------------------------------- 一次性 Fargate 任务

require_task_definition() {
  aws ecs describe-task-definition --task-definition "$TASK_FAMILY" --query 'taskDefinition.taskDefinitionArn' --output text >/dev/null 2>&1 ||
    die "还没有任务定义 ${TASK_FAMILY}。请先运行 deploy/release.sh（或 deploy/deploy.sh all）。"
}

# 用法：run_oneoff_task 标签 命令JSON数组 [环境变量JSON数组]
# 用 TASK_FAMILY 指定的任务定义（默认是已发布的后端）、同一套网络跑一条命令，等它结束，把日志打印到本地，退出码就是容器退出码。
run_oneoff_task() {
  local label="$1" command_json="$2" env_json="${3:-[]}"
  local cluster sg overrides started task_arn task_id exit_code reason logs attempt

  cluster="$(shared_output ClusterName)"
  sg="$(own_output TaskSecurityGroupId)"
  lookup_network

  overrides="{\"containerOverrides\":[{\"name\":\"backend\",\"command\":${command_json},\"environment\":${env_json}}]}"
  if [ "${#overrides}" -gt 8000 ]; then
    die "命令覆盖超过 ECS 的 8192 字符上限（现在 ${#overrides}），请缩小输入。"
  fi

  log "启动一次性任务：${label}"
  started="$(aws ecs run-task \
    --cluster "$cluster" \
    --launch-type FARGATE \
    --task-definition "$TASK_FAMILY" \
    --count 1 \
    --started-by "deploy-${label}" \
    --network-configuration "awsvpcConfiguration={subnets=[${SUBNET_IDS}],securityGroups=[${sg}],assignPublicIp=ENABLED}" \
    --overrides "$overrides" \
    --query '[tasks[0].taskArn,failures[0].reason]' --output text)"
  task_arn="$(printf '%s' "$started" | awk '{print $1}')"
  if [ -z "$task_arn" ] || [ "$task_arn" = "None" ]; then
    reason="$(printf '%s' "$started" | cut -f2-)"
    die "一次性任务没有启动（${label}）：${reason}。请检查集群 ${cluster} 和任务定义 ${TASK_FAMILY} 是否存在。"
  fi
  task_id="${task_arn##*/}"

  log "等待任务 ${task_id} 结束…"
  aws ecs wait tasks-stopped --cluster "$cluster" --tasks "$task_arn"

  exit_code="$(aws ecs describe-tasks --cluster "$cluster" --tasks "$task_arn" \
    --query 'tasks[0].containers[0].exitCode' --output text)"
  reason="$(aws ecs describe-tasks --cluster "$cluster" --tasks "$task_arn" \
    --query 'tasks[0].stoppedReason' --output text)"

  # 日志写入 CloudWatch 有几秒延迟
  logs=""
  for attempt in 1 2 3 4; do
    logs="$(aws logs get-log-events --log-group-name "$LOG_GROUP" \
      --log-stream-name "backend/backend/${task_id}" --start-from-head \
      --query 'events[].[message]' --output text 2>/dev/null || true)"
    if [ -n "$logs" ]; then break; fi
    if [ "$attempt" -lt 4 ]; then sleep "${LOG_WAIT_INTERVAL:-3}"; fi
  done
  if [ -n "$logs" ]; then
    printf '%s\n' "$logs"
  else
    warn "没有取到任务日志（日志组 ${LOG_GROUP}，流 backend/backend/${task_id}）。"
  fi

  case "$exit_code" in
    None | "") die "任务没有正常运行就停止了（${reason}）。" ;;
  esac
  return "$exit_code"
}

# ---------------------------------------------------------------- 镜像标签

# 干净的工作区：git 短 SHA。有改动：<sha>-dirty-<进入镜像的那部分改动的哈希>。
# 哈希保证"同样的改动 → 同一个标签、不同的改动 → 不同标签"，否则标签不可变的仓库会让第二次脏构建被当成已推送而跳过。
# 哈希只覆盖会进入镜像的路径（与根目录 .dockerignore 的白名单一致），所以改文档、改部署脚本不会换标签、触发重新发布。
# 如果改了 .dockerignore 的白名单或 Dockerfile 的 COPY，要同步改这里。
IMAGE_INPUT_PATHS=(
  backend/Dockerfile backend/package.json backend/package-lock.json
  backend/tsconfig.json backend/tsconfig.build.json backend/nest-cli.json backend/src
  deploy/docker .dockerignore web
)

compute_image_tag() {
  local sha status hash
  sha="$(git -C "$REPO_ROOT" rev-parse --short=8 HEAD 2>/dev/null)" ||
    die "当前目录不是 git 仓库或还没有任何提交，没法给镜像打标签。"
  status="$(git -C "$REPO_ROOT" status --porcelain)"
  if [ -z "$status" ]; then
    printf '%s\n' "$sha"
    return 0
  fi
  hash="$(
    {
      git -C "$REPO_ROOT" status --porcelain -- "${IMAGE_INPUT_PATHS[@]}"
      git -C "$REPO_ROOT" diff HEAD -- "${IMAGE_INPUT_PATHS[@]}"
      git -C "$REPO_ROOT" ls-files -o --exclude-standard -z -- "${IMAGE_INPUT_PATHS[@]}" | (cd "$REPO_ROOT" && xargs -0 cat 2>/dev/null)
    } | shasum -a 256 | cut -c1-8
  )"
  printf '%s-dirty-%s\n' "$sha" "$hash"
}

# ---------------------------------------------------------------- 发布结果检查

report_failed_rollout() {
  local status
  status="$(stack_status "$APP_STACK")"
  warn "栈 ${APP_STACK} 现在的状态：${status}"
  case "$status" in
    UPDATE_ROLLBACK_COMPLETE | UPDATE_ROLLBACK_IN_PROGRESS)
      warn "新版本没能通过健康检查，已自动回滚到上一版本，上一版本一直在提供服务。"
      ;;
    ROLLBACK_COMPLETE | ROLLBACK_IN_PROGRESS)
      warn "首次创建失败，没有上一版本可回退。下次运行会先清理这个栈再重建。"
      ;;
  esac
  warn "ECS 最近的事件："
  aws ecs describe-services --cluster "$CLUSTER_NAME" --services "$SERVICE_NAME" \
    --query 'services[0].events[:5].[message]' --output text >&2 || true
  warn "容器日志：aws logs tail ${LOG_GROUP} --since 30m"
}

# 服务只剩一个已完成的主部署，且用的是这次发布的任务定义
service_on_release() {
  local expected_td="$1" deployments
  deployments="$(aws ecs describe-services --cluster "$CLUSTER_NAME" --services "$SERVICE_NAME" \
    --query 'services[0].deployments[].[status,rolloutState,taskDefinition]' --output text)"
  [ "$(printf '%s\n' "$deployments" | grep -c .)" = "1" ] || return 1
  printf '%s' "$deployments" | grep -q "^PRIMARY[[:space:]]COMPLETED[[:space:]]${expected_td}\$"
}

# 主部署用的是这次发布的任务定义，但还没到 COMPLETED。`aws ecs wait services-stable` 在旧任务开始排空、
# 部署列表只剩一项时就会返回，而新部署还要再收尾约一分钟才变成 COMPLETED，这段时间不能当作失败。
service_rollout_in_progress() {
  local expected_td="$1" deployments
  deployments="$(aws ecs describe-services --cluster "$CLUSTER_NAME" --services "$SERVICE_NAME" \
    --query 'services[0].deployments[].[status,rolloutState,taskDefinition]' --output text)"
  printf '%s\n' "$deployments" | grep -q "^PRIMARY[[:space:]]IN_PROGRESS[[:space:]]${expected_td}\$"
}

# 当前主部署的编号。强制重启用的是同一个任务定义，所以只能靠部署编号判断有没有被回滚：
# 回滚后主部署会变回重启之前的那个编号。
primary_deployment_id() {
  aws ecs describe-services --cluster "$CLUSTER_NAME" --services "$SERVICE_NAME" \
    --query "services[0].deployments[?status=='PRIMARY'].id | [0]" --output text
}

# ---------------------------------------------------------------- SES 状态

# 打印一个词：ENABLED | PENDING | GRANTED | DENIED | FAILED | NONE
ses_account_status() {
  local out enabled review
  out="$(aws sesv2 get-account --query '[ProductionAccessEnabled,Details.ReviewDetails.Status]' --output text)"
  enabled="$(printf '%s' "$out" | awk '{print $1}')"
  review="$(printf '%s' "$out" | awk '{print $2}')"
  if [ "$enabled" = "True" ]; then
    echo ENABLED
    return 0
  fi
  case "$review" in
    PENDING | GRANTED | DENIED | FAILED) echo "$review" ;;
    *) echo NONE ;;
  esac
}

ses_status_text() {
  case "$1" in
    ENABLED) echo "已开通生产权限，可以给任何邮箱发信" ;;
    GRANTED) echo "审批已通过，正在生效" ;;
    PENDING) echo "审核中（通常 24 小时内），期间仍是沙盒：只能给已验证的邮箱发信" ;;
    DENIED) echo "申请被拒绝，仍是沙盒（脚本不会重复提交，请到 AWS Support 查看原因）" ;;
    FAILED) echo "申请处理失败，仍是沙盒（脚本不会重复提交，请到 AWS Support 查看原因）" ;;
    NONE) echo "尚未申请，仍是沙盒：只能给已验证的邮箱发信" ;;
    *) echo "$1" ;;
  esac
}
