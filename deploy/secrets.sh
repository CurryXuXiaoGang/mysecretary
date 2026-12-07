#!/usr/bin/env bash
# 把你自己的配置（DeepSeek key 等）从本地文件上传到 Secrets Manager。
# 可重复运行：内容和云上一致就不写，所以不会产生多余的密钥版本。
set -euo pipefail
# shellcheck source=lib/common.sh
. "$(dirname "$0")/lib/common.sh"

# 取 deepseek.api_key 的值。只做简单的缩进解析；容器启动时入口脚本还会用真正的 YAML 解析器再校验一遍。
read_deepseek_key() {
  awk '
    /^[^[:space:]#]/ { in_ds = ($0 ~ /^deepseek:[[:space:]]*(#.*)?$/); next }
    in_ds && /^[[:space:]]+api_key:/ {
      v = $0
      sub(/^[[:space:]]+api_key:[[:space:]]*/, "", v)
      sub(/[[:space:]]+#.*$/, "", v)
      gsub(/^["\047]|["\047]$/, "", v)
      print v
      exit
    }
  ' "$1"
}

check_local_file() {
  local file="$1"
  [ -f "$file" ] || die "找不到 ${file}。请复制 deploy/secrets.example.yaml 为 deploy/secrets.local.yaml 并填写。"

  if git -C "$(dirname "$file")" ls-files --error-unmatch -- "$(basename "$file")" >/dev/null 2>&1; then
    die "${file} 被 git 跟踪了，上传后密钥就会进入仓库历史。请先运行 git rm --cached '${file}'，并确认 .gitignore 里有它，然后重试。"
  fi
  if git -C "$(dirname "$file")" rev-parse --is-inside-work-tree >/dev/null 2>&1 &&
    ! git -C "$(dirname "$file")" check-ignore -q -- "$(basename "$file")"; then
    warn "${file} 没有被 .gitignore 忽略，小心不要把它提交进仓库。"
  fi

  local key
  key="$(read_deepseek_key "$file")"
  case "$key" in
    "" | YOUR_* | your_*) die "${file} 缺少必填项：deepseek.api_key" ;;
  esac
}

main() {
  load_config
  local file="$SECRETS_FILE"
  check_local_file "$file"
  preflight

  local name="$APP_CONFIG_SECRET_NAME" existing rc=0
  existing="$(aws secretsmanager get-secret-value --secret-id "$name" --query SecretString --output text 2>&1)" || rc=$?
  if [ "$rc" -ne 0 ]; then
    case "$existing" in
      *ResourceNotFoundException*)
        log "创建密钥 ${name}"
        aws secretsmanager create-secret --name "$name" \
          --description "mysecretary backend personal config (includes the model API key)" \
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
  log "更新密钥 ${name}（内容有变化）"
  aws secretsmanager put-secret-value --secret-id "$name" --secret-string "file://${file}" >/dev/null
  log "容器是启动时才读这份配置的：运行 deploy/restart.sh 让新配置生效"
}

main "$@"
