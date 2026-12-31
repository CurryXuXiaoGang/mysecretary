#!/usr/bin/env bash
# 构建 linux/arm64 镜像（标签 = git 提交，工作区有改动带 dirty 标记），标签不在仓库里才推送，
# 部署 app 栈并等服务稳定。发布失败或被回滚时以非 0 退出。
# 环境变量 DESIRED_COUNT（默认 1）：首次部署时 deploy.sh 先用 0 建出任务定义，建好数据库表后再用 1 启动服务。
set -euo pipefail
# shellcheck source=lib/common.sh
. "$(dirname "$0")/lib/common.sh"

image_exists() {
  local out rc=0
  out="$(aws ecr describe-images --repository-name "$ECR_REPO" --image-ids "imageTag=$1" 2>&1)" || rc=$?
  if [ "$rc" -eq 0 ]; then return 0; fi
  case "$out" in
    *ImageNotFoundException*) return 1 ;;
    *) die "查询镜像仓库失败：${out}" ;;
  esac
}

# 默认值要和 backend/Dockerfile 的 NODE_IMAGE 一样（deploy/tests/test_release.sh 会对）
NODE_IMAGE=public.ecr.aws/docker/library/node:24-bookworm-slim
NODE_FALLBACK_IMAGE=docker.io/library/node:24-bookworm-slim

# 打印这次构建用的基础镜像：默认来源拉不到（比如被限流）时换 Docker Hub 上的同一个官方镜像
node_base_image() {
  if docker image inspect "$NODE_IMAGE" >/dev/null 2>&1 ||
    docker pull --platform linux/arm64 "$NODE_IMAGE" >&2; then
    printf '%s\n' "$NODE_IMAGE"
    return 0
  fi
  warn "拉不到 ${NODE_IMAGE}，换 ${NODE_FALLBACK_IMAGE}"
  docker pull --platform linux/arm64 "$NODE_FALLBACK_IMAGE" >&2 || die "两个来源都拉不到 node 基础镜像。"
  printf '%s\n' "$NODE_FALLBACK_IMAGE"
}

push_image_if_needed() {
  local repo_uri="$1" tag="$2"
  if image_exists "$tag"; then
    log "镜像 ${repo_uri}:${tag} 已在仓库里，跳过构建和推送"
    return 0
  fi
  log "构建镜像 ${repo_uri}:${tag}（linux/arm64）"
  aws ecr get-login-password | docker login --username AWS --password-stdin "${repo_uri%%/*}" >/dev/null
  local base
  base="$(node_base_image)"
  docker build --platform linux/arm64 --build-arg "NODE_IMAGE=${base}" -f "$REPO_ROOT/backend/Dockerfile" -t "${repo_uri}:${tag}" "$REPO_ROOT"
  log "推送镜像"
  docker push "${repo_uri}:${tag}"
}

main() {
  load_config
  preflight --docker

  local base_status
  base_status="$(stack_status "$BASE_STACK")"
  is_stack_ready "$base_status" || die "共用栈 ${BASE_STACK} 的状态是 ${base_status}。它归 curryxu 仓库管，请到那边处理。"

  local secret_arn
  secret_arn="$(aws secretsmanager describe-secret --secret-id "$APP_CONFIG_SECRET_NAME" --query ARN --output text 2>/dev/null)" ||
    die "找不到密钥 ${APP_CONFIG_SECRET_NAME}。请先运行 deploy/secrets.sh。"

  local tag repo_uri count
  tag="$(compute_image_tag)"
  repo_uri="$(own_output RepositoryUri)"
  count="${DESIRED_COUNT:-1}"
  log "镜像标签：${tag}"
  case "$tag" in
    *-dirty-*) warn "工作区有未提交的改动，镜像标签带 dirty 标记；这个版本无法对应到某一次干净的提交。" ;;
  esac

  # 先把部署要用的值都读出来：缺哪个在构建镜像之前就停
  local cluster target_group task_sg db_endpoint app_db_secret alert_topic
  cluster="$(shared_output ClusterName)"
  target_group="$(own_output TargetGroupArn)"
  task_sg="$(own_output TaskSecurityGroupId)"
  db_endpoint="$(shared_output DbEndpoint)"
  app_db_secret="$(own_output AppDbSecretArn)"
  alert_topic="$(shared_output AlertTopicArn)"

  push_image_if_needed "$repo_uri" "$tag"

  prepare_stack "$APP_STACK"
  lookup_network
  log "部署栈 ${APP_STACK}（镜像 ${tag}，期望任务数 ${count}）"
  if ! cfn_deploy "$APP_STACK" "$DEPLOY_DIR/cfn/app.yaml" \
    "ProjectName=${PROJECT_NAME}" \
    "ImageTag=${tag}" \
    "SubnetIds=${SUBNET_IDS}" \
    "AppConfigSecretArn=${secret_arn}" \
    "DesiredCount=${count}" \
    "DbSslMode=${DB_SSLMODE}" \
    "RepositoryUri=${repo_uri}" \
    "ClusterName=${cluster}" \
    "TargetGroupArn=${target_group}" \
    "TaskSecurityGroupId=${task_sg}" \
    "DbEndpoint=${db_endpoint}" \
    "AppDbSecretArn=${app_db_secret}" \
    "AlertTopicArn=${alert_topic}"; then
    report_failed_rollout
    die "发布失败（镜像 ${tag}）。"
  fi

  aws ecs wait services-stable --cluster "$CLUSTER_NAME" --services "$SERVICE_NAME" ||
    {
      report_failed_rollout
      die "服务没有在预期时间内稳定。"
    }
  local task_definition
  task_definition="$(stack_output "$APP_STACK" TaskDefinitionArn)"
  # 旧任务排空期间新部署还是 IN_PROGRESS，等它收尾；被回滚（主部署不再是这次的任务定义）或已失败的不会进入等待
  local settle_limit="${RELEASE_SETTLE_SECONDS:-300}" settle_step="${RELEASE_SETTLE_INTERVAL:-10}" waited=0
  while ! service_on_release "$task_definition" && service_rollout_in_progress "$task_definition" && [ "$waited" -lt "$settle_limit" ]; do
    sleep "$settle_step"
    waited=$((waited + settle_step))
  done
  if ! service_on_release "$task_definition"; then
    report_failed_rollout
    die "服务没有运行在这次发布的版本上（可能已被回滚）。"
  fi

  log "发布完成：镜像 ${tag}，$(aws ecs describe-services --cluster "$CLUSTER_NAME" --services "$SERVICE_NAME" \
    --query 'services[0].[runningCount,desiredCount]' --output text | awk '{print "运行 " $1 " / 期望 " $2}') 个任务"
}

main "$@"
