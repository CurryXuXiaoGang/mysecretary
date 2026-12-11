#!/usr/bin/env bash
# 错误分诊 Lambda 的单元测试（node --test）。不需要 AWS 凭证，也不需要安装任何 npm 依赖。
# shellcheck source=helpers.sh
. "$(dirname "$0")/helpers.sh"

LAMBDA_DIR="$DEPLOY_DIR/lambda/error-triage"

test_error_triage_unit_tests_pass() {
  command -v node >/dev/null 2>&1 || {
    fail "找不到 node 命令，无法运行分诊程序的单元测试"
    return
  }
  local out rc=0
  # 传文件列表而不是目录：Node 22 以后 --test 不再递归目录
  out="$(cd "$LAMBDA_DIR" && node --test ./*.test.mjs 2>&1)" || rc=$?
  assert_eq "分诊程序单元测试退出码" "0" "$rc"
  [ "$rc" -eq 0 ] || printf '%s\n' "$out" | tail -40
}

run_tests
