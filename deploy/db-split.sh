#!/usr/bin/env bash
# 拆三库和收尾。用法：db-split.sh step1|step2|revoke
#   step1        建 curryxu、blog 库和账号，不碰秘书库
#   step2        建 mysecretary_app，把秘书库的表交给它（切换窗口执行）
#   revoke       撤掉主账号在三个应用账号里的成员身份（切换稳定后执行，做完删掉任务栈）
# 前提：基础栈已按当前模板更新过（deploy.sh infra，三个应用账号密钥在里面），当前代码版本的镜像已发布。
# 跑之前要在终端里输入项目名确认。
set -euo pipefail
# shellcheck source=lib/common.sh
. "$(dirname "$0")/lib/common.sh"

main() {
  local step="${1:-}"
  case "$step" in
    step1 | step2 | revoke) ;;
    *) die "用法：deploy/db-split.sh step1|step2|revoke" ;;
  esac

  load_config
  preflight

  local answer=""
  printf '将在账号 %s 的生产数据库上执行 %s。输入项目名 %s 确认：' "$ACCOUNT_ID" "$step" "$PROJECT_NAME"
  read -r answer || true
  [ "$answer" = "$PROJECT_NAME" ] || die "没有确认，什么都没做。"

  local tag repo
  tag="$(compute_image_tag)"
  repo="$(own_output RepositoryUri)"
  aws ecr describe-images --repository-name "$ECR_REPO" --image-ids "imageTag=${tag}" >/dev/null 2>&1 ||
    die "镜像仓库里没有当前代码版本 ${tag}。要在已经发布过的提交上运行（发布见 deploy/release.sh）。"

  local db_endpoint db_secret app_db_secret curryxu_db_secret blog_db_secret
  db_endpoint="$(shared_output DbEndpoint)"
  db_secret="$(shared_output DbSecretArn)"
  app_db_secret="$(own_output AppDbSecretArn)"
  curryxu_db_secret="$(shared_output CurryxuDbSecretArn)"
  blog_db_secret="$(shared_output BlogDbSecretArn)"

  prepare_stack "$DB_ADMIN_STACK"
  cfn_deploy "$DB_ADMIN_STACK" "$DEPLOY_DIR/cfn/db-admin.yaml" \
    "ProjectName=${PROJECT_NAME}" \
    "ImageUri=${repo}:${tag}" \
    "DbSslMode=${DB_SSLMODE}" \
    "DbEndpoint=${db_endpoint}" \
    "DbSecretArn=${db_secret}" \
    "AppDbSecretArn=${app_db_secret}" \
    "CurryxuDbSecretArn=${curryxu_db_secret}" \
    "BlogDbSecretArn=${blog_db_secret}"

  # 下面两个变量由 run_oneoff_task 使用
  # shellcheck disable=SC2034
  TASK_FAMILY="$DB_ADMIN_FAMILY"
  # shellcheck disable=SC2034
  LOG_GROUP="/ecs/${PROJECT_NAME}-db-admin"
  run_oneoff_task "db-split-${step}" "[\"${step}\"]"
}

main "$@"
