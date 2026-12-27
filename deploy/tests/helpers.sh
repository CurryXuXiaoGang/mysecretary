#!/usr/bin/env bash
# 桩测试的公共函数：把假的 aws / docker 放到 PATH 最前面，记录每一次调用，按测试需要返回预设输出。
# 这些测试不会接触真实的 AWS，也不需要凭证。

TESTS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# 由 source 本文件的各个测试使用
# shellcheck disable=SC2034
DEPLOY_DIR="$(cd "$TESTS_DIR/.." && pwd)"

PASSES=0
FAILS=0
FAILED_THIS=0
OUT=""
RC=0

# 任何会改动资源的调用：aws 的写操作、cloudformation deploy、docker 构建/推送/登录
MUTATING_RE='^aws [a-z0-9]+ (create-|update-|delete-|put-|modify-|register-|deregister-|run-|start-|stop-|restore-|tag-|untag-|enable-|disable-|send-|import-|upload-|batch-|set-|deploy( |$))|^docker (build|push|login)'

setup_stubs() {
  TEST_TMP="$(mktemp -d)"
  STUB_DIR="$TEST_TMP/stub"
  mkdir -p "$STUB_DIR/bin" "$STUB_DIR/responses"
  STUB_LOG="$STUB_DIR/calls.log"
  : >"$STUB_LOG"
  export STUB_DIR STUB_LOG TEST_TMP
  unset AWS_REGION AWS_DEFAULT_REGION AWS_PROFILE DESIRED_COUNT DEPLOY_REPO_ROOT
  unset STUB_AWS_VERSION STUB_DOCKER_INFO_RC STUB_STACK_STATUS STUB_TASK_EXIT STUB_CURL_CODE STUB_GH_VIEW_RC STUB_GH_RC

  cat >"$STUB_DIR/bin/aws" <<'EOF'
#!/usr/bin/env bash
echo "aws $*" >>"$STUB_LOG"
if [ "${1:-}" = "--version" ]; then
  echo "${STUB_AWS_VERSION:-aws-cli/2.17.0 Python/3.12.0 Darwin/25.4.0 exe/x86_64}"
  exit 0
fi
key="${1:-}_${2:-}"
counter="$STUB_DIR/count_$key"
n=$(($(cat "$counter" 2>/dev/null || echo 0) + 1))
echo "$n" >"$counter"
STUB_CALL_N="$n"
# mysecretary-site 默认不存在；要它存在的测试先 touch "$STUB_DIR/site" 并自己给响应
if [ "$key" = "cloudformation_describe-stacks" ] && [ ! -f "$STUB_DIR/site" ]; then
  case "$*" in
    *"--stack-name mysecretary-site "*)
      echo "An error occurred (ValidationError) when calling the DescribeStacks operation: Stack with id mysecretary-site does not exist" >&2
      exit 254
      ;;
  esac
fi
script="$STUB_DIR/responses/$key.sh"
if [ -f "$script" ]; then
  # shellcheck disable=SC1090
  . "$script"
  exit 0
fi
if [ "$key" = "sts_get-caller-identity" ]; then echo 123456789012; fi
exit 0
EOF
  cat >"$STUB_DIR/bin/docker" <<'EOF'
#!/usr/bin/env bash
echo "docker $*" >>"$STUB_LOG"
if [ "${1:-}" = "info" ]; then exit "${STUB_DOCKER_INFO_RC:-0}"; fi
cat >/dev/null 2>&1 <&0 || true
exit 0
EOF
  cat >"$STUB_DIR/bin/curl" <<'EOF'
#!/usr/bin/env bash
echo "curl $*" >>"$STUB_LOG"
printf '%s' "${STUB_CURL_CODE:-200}"
EOF
  # gh：记录调用，把 --notes-file 的内容留在 $STUB_DIR/notes.txt；"release view"默认表示 release 不存在（退出 1）
  cat >"$STUB_DIR/bin/gh" <<'EOF'
#!/usr/bin/env bash
echo "gh $*" >>"$STUB_LOG"
prev=""
for a in "$@"; do
  if [ "$prev" = "--notes-file" ]; then cp "$a" "$STUB_DIR/notes.txt"; fi
  prev="$a"
done
if [ "${1:-}" = "release" ] && [ "${2:-}" = "view" ]; then exit "${STUB_GH_VIEW_RC:-1}"; fi
exit "${STUB_GH_RC:-0}"
EOF
  chmod +x "$STUB_DIR/bin/aws" "$STUB_DIR/bin/docker" "$STUB_DIR/bin/curl" "$STUB_DIR/bin/gh"
}

teardown_stubs() {
  rm -rf "$TEST_TMP"
}

# stub 服务_操作 <<'EOF' ... EOF —— 定义这条 aws 命令的响应（脚本会被 source 进桩里，可用 $* 判断参数、$STUB_CALL_N 判断第几次调用）
stub() {
  cat >"$STUB_DIR/responses/$1.sh"
}

write_env() {
  printf '%s\n' "$@" >"$TEST_TMP/deploy.local.env"
}

# 一个"一切正常、栈都已就绪"的环境，测试按需覆盖其中的某几条
stub_happy_environment() {
  write_env 'BUDGET_EMAIL=me@example.com' 'SES_SANDBOX_RECIPIENTS=a@example.com'
  stub cloudformation_describe-stacks <<'EOF'
case "$*" in
  *StackStatus*) echo "${STUB_STACK_STATUS:-CREATE_COMPLETE}" ;;
  *ParameterKey*DbEngineVersion*) echo 16.4 ;;
  *ParameterKey*ImageTag*) echo abc12345 ;;
  *OutputKey*ClusterName*) echo mysecretary ;;
  *OutputKey*TaskSecurityGroupId*) echo sg-0123 ;;
  *OutputKey*RepositoryUri*) echo 123456789012.dkr.ecr.ap-southeast-1.amazonaws.com/mysecretary-backend ;;
  *OutputKey*TaskDefinitionArn*) echo arn:aws:ecs:ap-southeast-1:123456789012:task-definition/mysecretary-backend:7 ;;
  *OutputKey*Url*) echo https://mysecretary.curryxu.com ;;
  *OutputKey*) printf '%s\n' "$*" | sed -n "s/.*OutputKey=='\([A-Za-z]*\)'.*/value-\1/p" ;;
  *) echo None ;;
esac
EOF
  stub route53_list-hosted-zones-by-name <<'EOF'
printf '/hostedzone/Z0TEST\tcurryxu.com.\n'
EOF
  stub rds_describe-db-engine-versions <<'EOF'
printf '16.1\t16.4\t16.10\t16.9\n'
EOF
  stub ec2_describe-vpcs <<'EOF'
echo vpc-0abc
EOF
  stub ec2_describe-subnets <<'EOF'
printf 'subnet-a\tsubnet-b\tsubnet-c\n'
EOF
  stub secretsmanager_describe-secret <<'EOF'
case "$*" in
  *DeletedDate*) echo None ;;
  *) echo arn:aws:secretsmanager:ap-southeast-1:123456789012:secret:mysecretary/app-config-AbCdEf ;;
esac
EOF
  stub sesv2_get-account <<'EOF'
printf 'False\tNone\n'
EOF
  stub ecr_describe-images <<'EOF'
echo '{}'
EOF
  stub ecs_describe-task-definition <<'EOF'
echo arn:aws:ecs:ap-southeast-1:123456789012:task-definition/mysecretary-backend:7
EOF
  stub ecs_describe-services <<'EOF'
case "$*" in
  *deployments*) printf 'PRIMARY\tCOMPLETED\tarn:aws:ecs:ap-southeast-1:123456789012:task-definition/mysecretary-backend:7\n' ;;
  *runningCount*) printf '1\t1\n' ;;
esac
EOF
  stub ecs_run-task <<'EOF'
printf 'arn:aws:ecs:ap-southeast-1:123456789012:task/mysecretary/0123456789abcdef\tNone\n'
EOF
  stub ecs_describe-tasks <<'EOF'
case "$*" in
  *exitCode*) echo "${STUB_TASK_EXIT:-0}" ;;
  *stoppedReason*) echo "Essential container in task exited" ;;
esac
EOF
  stub logs_get-log-events <<'EOF'
echo "[task] ok"
EOF
}

# 写一个样例栈：write_stack 栈名 状态 值前缀 输出名...
write_stack() {
  local name="$1" status="$2" prefix="$3" key outputs=""
  shift 3
  for key in "$@"; do
    outputs="${outputs}${outputs:+,}{\"OutputKey\":\"${key}\",\"OutputValue\":\"${prefix}-${key}\"}"
  done
  mkdir -p "$STUB_DIR/stacks"
  printf '{"Stacks":[{"StackName":"%s","StackStatus":"%s","Parameters":[{"ParameterKey":"ImageTag","ParameterValue":"abc12345"}],"Outputs":[%s]}]}\n' \
    "$name" "$status" "$outputs" >"$STUB_DIR/stacks/$name.json"
}

# describe-stacks 改成用真的 jmespath 对 write_stack 写的样例执行 --query；没写过的栈就是不存在。
# 假 aws 只按命令行匹配，--query 写错了测不出来。
stub_stack_files() {
  python3 -c 'import jmespath' 2>/dev/null || fail "这组测试需要 python 的 jmespath：pip3 install jmespath"
  touch "$STUB_DIR/site" # 由样例决定 mysecretary-site 在不在
  stub cloudformation_describe-stacks <<EOF
name=""; query=""; prev=""
for a in "\$@"; do
  case "\$prev" in --stack-name) name="\$a" ;; --query) query="\$a" ;; esac
  prev="\$a"
done
file="\$STUB_DIR/stacks/\$name.json"
if [ ! -f "\$file" ]; then
  echo "An error occurred (ValidationError) when calling the DescribeStacks operation: Stack with id \$name does not exist" >&2
  exit 254
fi
python3 -I "$TESTS_DIR/jmes.py" "\$query" "\$file"
EOF
}

# 托管区和解析记录也走真的 jmespath。write_record 别名目标 [托管区ID]；不调用就是没有记录
write_record() {
  printf '{"ResourceRecordSets":[{"Name":"mysecretary.curryxu.com.","Type":"A","AliasTarget":{"DNSName":"%s","HostedZoneId":"%s","EvaluateTargetHealth":true}}]}\n' \
    "$1" "${2:-ZALB}" >"$STUB_DIR/records.json"
}

# 让一条 aws 命令用真的 jmespath 对 $STUB_DIR/文件 执行它收到的 --query：stub_query 服务_操作 文件
stub_query() {
  stub "$1" <<EOF
query=""; format=""; prev=""
for a in "\$@"; do
  case "\$prev" in --query) query="\$a" ;; --output) format="\$a" ;; esac
  prev="\$a"
done
python3 -I "$TESTS_DIR/jmes.py" "\$query" "\$STUB_DIR/$2" "\$format"
EOF
}

# 变更集：set_changes "动作 逻辑ID [Replacement] [PolicyAction] [Scope]" ...
set_changes() {
  local row action id replacement policy scope out=""
  for row in "$@"; do
    read -r action id replacement policy scope <<<"$row"
    out="${out}${out:+,}{\"ResourceChange\":{\"Action\":\"${action}\",\"LogicalResourceId\":\"${id}\""
    [ -z "$replacement" ] || [ "$replacement" = - ] || out="${out},\"Replacement\":\"${replacement}\""
    [ -z "$policy" ] || [ "$policy" = - ] || out="${out},\"PolicyAction\":\"${policy}\""
    [ -z "$scope" ] || out="${out},\"Scope\":[\"${scope}\"]"
    out="${out}}}"
  done
  printf '{"Status":"CREATE_COMPLETE","StatusReason":null,"Changes":[%s]}\n' "$out" >"$STUB_DIR/changes.json"
}

stub_change_sets() {
  set_changes "$@"
  stub_query cloudformation_describe-change-set changes.json
}

stub_route53_files() {
  printf '{"HostedZones":[{"Id":"/hostedzone/Z0TEST","Name":"curryxu.com."}]}\n' >"$STUB_DIR/zones.json"
  printf '{"ResourceRecordSets":[]}\n' >"$STUB_DIR/records.json"
  local op file
  for op in list-hosted-zones-by-name:zones list-resource-record-sets:records; do
    file="${op#*:}"
    stub "route53_${op%%:*}" <<EOF
query=""; format=""; prev=""
for a in "\$@"; do
  case "\$prev" in --query) query="\$a" ;; --output) format="\$a" ;; esac
  prev="\$a"
done
python3 -I "$TESTS_DIR/jmes.py" "\$query" "\$STUB_DIR/$file.json" "\$format"
EOF
  done
}

# 在临时的 git 仓库里准备一个已提交的工作区，打印路径
make_git_repo() {
  local dir="$TEST_TMP/repo"
  mkdir -p "$dir"
  git -C "$dir" init -q
  git -C "$dir" config user.email t@example.com
  git -C "$dir" config user.name t
  printf 'hello\n' >"$dir/file.txt"
  mkdir -p "$dir/backend/src"
  printf 'export const x = 1;\n' >"$dir/backend/src/app.ts"
  git -C "$dir" add file.txt backend/src/app.ts
  git -C "$dir" commit -q -m init
  printf '%s\n' "$dir"
}

# 在 $REPO（调用方设置成 make_git_repo 的返回值）里提交一个文件：commit_file 路径 内容 [提交说明]
commit_file() {
  mkdir -p "$REPO/$(dirname "$1")"
  printf '%s\n' "$2" >"$REPO/$1"
  git -C "$REPO" add "$1"
  git -C "$REPO" commit -q -m "${3:-change}"
}

# run 命令 [参数...] → 结果在 $OUT（合并后的输出）和 $RC（退出码）；标准输入取自 $RUN_STDIN（默认空）
run() {
  OUT="$(printf '%s' "${RUN_STDIN:-}" | env PATH="$STUB_DIR/bin:$PATH" DEPLOY_ENV_FILE="$TEST_TMP/deploy.local.env" \
    POLL_INTERVAL=0 LOG_WAIT_INTERVAL=0 "$@" 2>&1)" && RC=0 || RC=$?
}

fail() {
  FAILED_THIS=1
  printf '    断言失败 [%s]：%s\n' "${CURRENT_TEST:-?}" "$*"
}

assert_rc() { # 描述 期望退出码
  [ "$RC" -eq "$2" ] || fail "$1：期望退出码 $2，实际 $RC。输出：$OUT"
}
assert_rc_nonzero() {
  [ "$RC" -ne 0 ] || fail "$1：期望非 0 退出，实际 0。输出：$OUT"
}
assert_out_contains() { # 描述 文本
  printf '%s' "$OUT" | grep -qF -- "$2" || fail "$1：输出里没有「$2」。输出：$OUT"
}
assert_out_not_contains() {
  if printf '%s' "$OUT" | grep -qF -- "$2"; then fail "$1：输出里不该出现「$2」。输出：$OUT"; fi
}
assert_called() { # 描述 正则
  grep -qE -- "$2" "$STUB_LOG" || fail "$1：没有调用 /$2/。调用记录：$(cat "$STUB_LOG")"
}
assert_not_called() {
  if grep -qE -- "$2" "$STUB_LOG"; then fail "$1：不该调用 /$2/。调用记录：$(cat "$STUB_LOG")"; fi
}
assert_call_count() { # 描述 正则 次数
  local n
  n="$(grep -cE -- "$2" "$STUB_LOG" || true)"
  [ "$n" -eq "$3" ] || fail "$1：/$2/ 期望 $3 次，实际 $n 次。调用记录：$(cat "$STUB_LOG")"
}
assert_no_mutation() {
  if grep -qE -- "$MUTATING_RE" "$STUB_LOG"; then
    fail "$1：不该改动任何资源，但调用了：$(grep -E -- "$MUTATING_RE" "$STUB_LOG")"
  fi
}
assert_before() { # 描述 先发生的正则 后发生的正则
  local a b
  a="$(grep -nE -- "$2" "$STUB_LOG" | head -n 1 | cut -d: -f1)"
  b="$(grep -nE -- "$3" "$STUB_LOG" | head -n 1 | cut -d: -f1)"
  if [ -z "$a" ] || [ -z "$b" ] || [ "$a" -ge "$b" ]; then
    fail "$1：期望 /$2/ 先于 /$3/（位置 ${a:-无} / ${b:-无}）。调用记录：$(cat "$STUB_LOG")"
  fi
}
assert_eq() { # 描述 期望 实际
  [ "$2" = "$3" ] || fail "$1：期望「$2」，实际「$3」"
}

run_tests() {
  local fn
  for fn in $(declare -F | awk '{print $3}' | grep '^test_'); do
    setup_stubs
    CURRENT_TEST="$fn"
    FAILED_THIS=0
    "$fn"
    teardown_stubs
    if [ "$FAILED_THIS" = 0 ]; then
      echo "  PASS $fn"
      PASSES=$((PASSES + 1))
    else
      echo "  FAIL $fn"
      FAILS=$((FAILS + 1))
    fi
  done
  echo "$(basename "$0")：$PASSES 通过，$FAILS 失败"
  [ "$FAILS" -eq 0 ]
}
