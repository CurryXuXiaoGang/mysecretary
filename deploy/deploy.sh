#!/usr/bin/env bash
# 部署入口。用法：deploy.sh all | infra | secrets | ses | release | restart | db-init | status | ops
# all 可以反复运行：每一步都先检查现状，没有变化就什么都不做。
set -euo pipefail
# shellcheck source=lib/common.sh
. "$(dirname "$0")/lib/common.sh"

usage() {
  cat <<'EOF'
用法：deploy/deploy.sh <命令>
  all       基础设施 → 密钥 → SES 申请 → 发布 → 初始化数据库（可重复运行）
  infra     只部署基础栈（数据库、负载均衡、DNS、证书、发信域名…）
  secrets   只上传你的个人配置（DeepSeek key 等）
  ses       只处理 SES 生产权限申请和沙盒收件人
  release   只构建镜像并发布后端
  restart   不换镜像，滚动重启服务（改了个人配置并上传之后用它让新配置生效）
  db-init   只初始化数据库（已初始化会跳过）
  status    查看当前状态
  ops       部署运维栈（错误分诊）：GitHub 令牌、日志订阅、分诊程序。要先发布应用；不包含在 all 里
EOF
}

print_next_steps() {
  local ses
  ses="$(ses_account_status)"
  echo
  echo "下一步："
  if [ "$ses" != "ENABLED" ]; then
    echo "  1. SES 还在沙盒：到 ${SES_SANDBOX_RECIPIENTS:-沙盒收件人} 的邮箱里点击 AWS 发来的确认链接，之后这些邮箱才能收到验证码；"
    echo "     生产权限审批通过后任何邮箱都能收到（运行 deploy/status.sh 查看进度）。"
  fi
  echo "  2. 在 DeepSeek 后台设置用量或余额告警，因为注册不设限；如果开启了联网搜索，也到 Tavily 后台设用量上限和告警。"
  echo "  3. 用 deploy/admin-list-users.sh 随时查看有谁注册了。"
}

all() {
  load_config
  preflight --docker

  bash "$DEPLOY_DIR/infra.sh"
  bash "$DEPLOY_DIR/secrets.sh"
  bash "$DEPLOY_DIR/ses-access.sh"

  # 后端启动时会读数据库（协议文本种子），空库会启动失败；而建表要用任务定义，它在应用栈里。
  # 所以应用栈还没有时，先用 0 个任务建出任务定义，建好表之后再把服务启动起来。
  local app_status
  app_status="$(stack_status "$APP_STACK")"
  if ! is_stack_ready "$app_status"; then
    log "首次部署：先创建任务定义（不启动服务），初始化数据库后再启动"
    DESIRED_COUNT=0 bash "$DEPLOY_DIR/release.sh"
  fi
  bash "$DEPLOY_DIR/db-init.sh"
  DESIRED_COUNT=1 bash "$DEPLOY_DIR/release.sh"

  bash "$DEPLOY_DIR/status.sh"
  print_next_steps
}

main() {
  case "${1:-}" in
    all) all ;;
    infra) exec bash "$DEPLOY_DIR/infra.sh" ;;
    secrets) exec bash "$DEPLOY_DIR/secrets.sh" ;;
    ses) exec bash "$DEPLOY_DIR/ses-access.sh" ;;
    release) exec bash "$DEPLOY_DIR/release.sh" ;;
    restart) exec bash "$DEPLOY_DIR/restart.sh" ;;
    db-init) exec bash "$DEPLOY_DIR/db-init.sh" ;;
    status) exec bash "$DEPLOY_DIR/status.sh" ;;
    ops) exec bash "$DEPLOY_DIR/ops.sh" ;;
    *)
      usage
      [ -z "${1:-}" ] || exit 1
      ;;
  esac
}

main "$@"
