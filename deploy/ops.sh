#!/usr/bin/env bash
# 部署运维栈（错误分诊）：GitHub 令牌 → CloudFormation 栈 → 分诊程序代码。用管理员凭证在本机运行，不经 CI。
# 可重复运行：令牌没变不上传，栈没变不改，代码没变不更新。
# 前提：应用栈已经发布（日志订阅挂在它的日志组上）；本地有令牌文件（见 deploy.example.env 的 GITHUB_TOKEN_FILE）。
set -euo pipefail
# shellcheck source=lib/common.sh
. "$(dirname "$0")/lib/common.sh"

LAMBDA_SRC="$DEPLOY_DIR/lambda/error-triage"

# 只读本地文件，不调用任何 AWS：令牌文件有问题就在改动任何东西之前退出
check_token_file() {
  local file="$GITHUB_TOKEN_FILE" dir base token
  [ -f "$file" ] ||
    die "找不到 ${file}。请创建这个文件，里面只放 GitHub 细粒度令牌（只授权 Issue 仓库 ${ISSUE_REPO} 的 Issues 读写），见 deploy/deploy.example.env。"
  dir="$(dirname "$file")"
  base="$(basename "$file")"
  if git -C "$dir" ls-files --error-unmatch -- "$base" >/dev/null 2>&1; then
    die "${file} 被 git 跟踪了，上传后令牌就会进入仓库历史。请先运行 git rm --cached '${file}'，并确认 .gitignore 里有它，然后重试。"
  fi
  if git -C "$dir" rev-parse --is-inside-work-tree >/dev/null 2>&1 &&
    ! git -C "$dir" check-ignore -q -- "$base"; then
    warn "${file} 没有被 .gitignore 忽略，小心不要把它提交进仓库。"
  fi
  token="$(tr -d '[:space:]' <"$file")"
  case "$token" in
    "" | YOUR_* | your_*) die "${file} 里还没有填令牌（是空的，或仍是占位符）。" ;;
  esac
}

# 令牌放在独立的密钥里，不放进应用容器启动时会读的 app-config。与云上相同就不写，不产生多余的版本。
upload_token() {
  local file="$GITHUB_TOKEN_FILE" name="$TOKEN_SECRET_NAME" existing rc=0
  existing="$(aws secretsmanager get-secret-value --secret-id "$name" --query SecretString --output text 2>&1)" || rc=$?
  if [ "$rc" -ne 0 ]; then
    case "$existing" in
      *ResourceNotFoundException*)
        log "创建密钥 ${name}"
        aws secretsmanager create-secret --name "$name" \
          --description "GitHub token for the error-triage Lambda (Issues on the inbox repo only)" \
          --secret-string "file://${file}" \
          --tags "Key=Project,Value=${PROJECT_NAME}" >/dev/null
        return 0
        ;;
      *"marked for deletion"* | *"scheduled for deletion"*)
        log "密钥 ${name} 在删除等待期，先恢复"
        aws secretsmanager restore-secret --secret-id "$name" >/dev/null
        existing=""
        ;;
      *) die "读取密钥 ${name} 失败：${existing}" ;;
    esac
  fi
  if [ "$existing" = "$(cat "$file")" ]; then
    log "密钥 ${name} 内容没有变化，不更新"
    return 0
  fi
  log "更新密钥 ${name}（令牌有变化）"
  aws secretsmanager put-secret-value --secret-id "$name" --secret-string "file://${file}" >/dev/null
}

# 把分诊代码打成 zip，打印它的路径。固定文件顺序、时间戳和权限，同样的源码每次打出同样的字节，
# 才能和函数的 CodeSha256 比较。测试文件不打包。
package_code() {
  local LC_ALL=C work zip p f
  local files=()
  work="$(mktemp -d)"
  zip="$work/error-triage.zip"
  mkdir "$work/src"
  for p in "$LAMBDA_SRC"/*.mjs; do
    f="$(basename "$p")"
    case "$f" in *.test.mjs | test-helpers.mjs) continue ;; esac
    cp "$p" "$work/src/$f"
    chmod 644 "$work/src/$f"
    TZ=UTC touch -t 202001010000 "$work/src/$f"
    files+=("$f")
  done
  (cd "$work/src" && TZ=UTC zip -X -q "$zip" "${files[@]}")
  printf '%s\n' "$zip"
}

# Lambda 的 CodeSha256 是 zip 内容 SHA-256 的 Base64
code_sha256() {
  openssl dgst -sha256 -binary "$1" | base64
}

sync_function_code() {
  local zip wanted current
  zip="$(package_code)"
  wanted="$(code_sha256 "$zip")"
  current="$(aws lambda get-function-configuration --function-name "$TRIAGE_FUNCTION" --query CodeSha256 --output text)"
  if [ "$current" = "$wanted" ]; then
    log "分诊程序代码没有变化，不更新"
  else
    log "更新分诊程序代码"
    aws lambda update-function-code --function-name "$TRIAGE_FUNCTION" --zip-file "fileb://${zip}" >/dev/null
    aws lambda wait function-updated --function-name "$TRIAGE_FUNCTION"
  fi
  rm -rf "$(dirname "$zip")"
}

deploy_ops_stack() {
  cfn_deploy "$OPS_STACK" "$DEPLOY_DIR/cfn/ops.yaml" \
    "ProjectName=${PROJECT_NAME}" \
    "IssueRepo=${ISSUE_REPO}" \
    "AllowPublicIssueRepo=${ALLOW_PUBLIC_ISSUE_REPO}" \
    "TriageEnabled=$1" \
    "DailyNewIssueLimit=${TRIAGE_DAILY_LIMIT}" \
    "DailyFeedbackLimit=${FEEDBACK_DAILY_LIMIT}" \
    "AlertTopicArn=${ALERT_TOPIC_ARN}"
}

main() {
  load_config
  case "$TRIAGE_ENABLED" in
    true | false) ;;
    *) die "TRIAGE_ENABLED 只能是 true 或 false（现在是 ${TRIAGE_ENABLED}）。" ;;
  esac
  case "$ALLOW_PUBLIC_ISSUE_REPO" in
    true | false) ;;
    *) die "ALLOW_PUBLIC_ISSUE_REPO 只能是 true 或 false（现在是 ${ALLOW_PUBLIC_ISSUE_REPO}）。" ;;
  esac
  case "$TRIAGE_DAILY_LIMIT" in
    "" | *[!0-9]* | 0) die "TRIAGE_DAILY_LIMIT 必须是正整数（现在是 ${TRIAGE_DAILY_LIMIT}）。" ;;
  esac
  case "$FEEDBACK_DAILY_LIMIT" in
    "" | *[!0-9]*) die "FEEDBACK_DAILY_LIMIT 必须是非负整数，0 表示暂停开反馈 Issue（现在是 ${FEEDBACK_DAILY_LIMIT}）。" ;;
  esac
  case "$ISSUE_REPO" in
    */*) ;;
    *) die "ISSUE_REPO 要写成 owner/repo（现在是 ${ISSUE_REPO}）。" ;;
  esac
  check_token_file
  preflight

  local base_status app_status groups
  base_status="$(stack_status "$BASE_STACK")"
  is_stack_ready "$base_status" || die "共用栈 ${BASE_STACK} 的状态是 ${base_status}。它归 curryxu 仓库管，请到那边处理。"
  app_status="$(stack_status "$APP_STACK")"
  is_stack_ready "$app_status" ||
    die "应用栈 ${APP_STACK} 的状态是 ${app_status}。日志订阅要挂在应用的日志组上，请先发布应用（deploy/release.sh），再运行本命令。"
  groups="$(aws logs describe-log-groups --log-group-name-prefix "$LOG_GROUP" \
    --query "logGroups[?logGroupName=='${LOG_GROUP}'].logGroupName" --output text)"
  { [ -n "$groups" ] && [ "$groups" != "None" ]; } ||
    die "找不到日志组 ${LOG_GROUP}。请先发布应用（deploy/release.sh），再运行本命令。"

  ALERT_TOPIC_ARN="$(shared_output AlertTopicArn)"
  upload_token

  prepare_stack "$OPS_STACK"
  local ops_status just_created=0
  ops_status="$(stack_status "$OPS_STACK")"
  log "部署栈 ${OPS_STACK}（Issue 仓库 ${ISSUE_REPO}，放行公开仓库 ${ALLOW_PUBLIC_ISSUE_REPO}，每天最多 ${TRIAGE_DAILY_LIMIT} 个新 Issue，反馈每天最多 ${FEEDBACK_DAILY_LIMIT} 个，分诊开关 ${TRIAGE_ENABLED}）"

  # 函数刚建好时只有占位代码，这时日志订阅一开，真实日志会白白报错。所以第一次创建先不开订阅，
  # 并且只要订阅当前不存在、而这次要打开它（包括首次部署中途失败后的重跑），就先换好代码再开。
  if [ "$ops_status" = "NONE" ]; then
    deploy_ops_stack "false"
    just_created=1
  fi
  if [ "$TRIAGE_ENABLED" = "true" ] && ! triage_filter_exists; then
    sync_function_code
    log "分诊程序代码已就绪，打开日志订阅"
    deploy_ops_stack "true"
  else
    # 刚创建且开关就是关闭时，栈已经是目标状态，不必再部署一次
    if [ "$just_created" = 0 ]; then deploy_ops_stack "$TRIAGE_ENABLED"; fi
    sync_function_code
  fi

  echo
  echo "====== 错误分诊 ======"
  echo "运维栈 ${OPS_STACK}：$(stack_status "$OPS_STACK")"
  echo "Issue 仓库：${ISSUE_REPO}（放行公开仓库：${ALLOW_PUBLIC_ISSUE_REPO}）"
  if triage_filter_exists; then
    echo "错误分诊：运行中（每天最多新开 ${TRIAGE_DAILY_LIMIT} 个 Issue）"
  else
    echo "错误分诊：已停止（TRIAGE_ENABLED=${TRIAGE_ENABLED}）"
  fi
  if [ "$FEEDBACK_DAILY_LIMIT" = "0" ]; then
    echo "用户反馈：已暂停开 Issue（FEEDBACK_DAILY_LIMIT=0），反馈留在数据库里待同步"
  else
    echo "用户反馈：每天最多新开 ${FEEDBACK_DAILY_LIMIT} 个 Issue"
  fi
  echo "======================"
}

main "$@"
