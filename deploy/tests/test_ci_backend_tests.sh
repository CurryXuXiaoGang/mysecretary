#!/usr/bin/env bash
# deploy/ci/run-backend-tests.sh：后端测试要真的连上数据库跑，不能把静默跳过当成通过。
# shellcheck source=helpers.sh
. "$(dirname "$0")/helpers.sh"

# 假的 psql 和 npm：记录调用，退出码和输出由 STUB_PSQL_RC、STUB_NPM_RC、STUB_NPM_OUT 决定
stub_tools() {
  cat >"$STUB_DIR/bin/psql" <<'EOF'
#!/usr/bin/env bash
echo "psql $*" >>"$STUB_LOG"
exit "${STUB_PSQL_RC:-0}"
EOF
  cat >"$STUB_DIR/bin/npm" <<'EOF'
#!/usr/bin/env bash
echo "npm $*" >>"$STUB_LOG"
printf '%s\n' "${STUB_NPM_OUT:-Tests 12 passed}"
exit "${STUB_NPM_RC:-0}"
EOF
  chmod +x "$STUB_DIR/bin/psql" "$STUB_DIR/bin/npm"
}

run_backend_tests() { # 额外的 env 变量...
  run env TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/mysecretary_test \
    CHECK_DB_TRIES=2 CHECK_DB_INTERVAL=0 "$@" \
    bash -c "cd '$TEST_TMP' && exec '$DEPLOY_DIR/ci/run-backend-tests.sh'"
}

test_passes_when_database_is_reachable_and_tests_pass() {
  stub_tools
  run_backend_tests
  assert_rc "通过" 0
  assert_called "连的是管理库 postgres" 'psql postgresql://postgres:postgres@localhost:5432/postgres'
  assert_called "跑了测试" '^npm test'
}

test_fails_before_running_tests_when_database_is_unreachable() {
  stub_tools
  run_backend_tests STUB_PSQL_RC=2
  assert_rc_nonzero "连不上库时失败"
  assert_out_contains "说明原因" "连不上测试数据库"
  assert_not_called "没有继续跑测试" '^npm'
}

test_fails_when_database_tests_were_silently_skipped() {
  stub_tools
  run_backend_tests "STUB_NPM_OUT=[test-db] 无法准备测试库（x），依赖数据库的测试将被跳过：boom"
  assert_rc_nonzero "有静默跳过时失败"
  assert_out_contains "说明原因" "被跳过"
}

test_fails_when_tests_fail() {
  stub_tools
  run_backend_tests STUB_NPM_RC=1 "STUB_NPM_OUT=1 test failed"
  assert_rc_nonzero "测试失败时失败"
}

test_fails_without_test_database_url() {
  stub_tools
  run bash -c "cd '$TEST_TMP' && exec '$DEPLOY_DIR/ci/run-backend-tests.sh'"
  assert_rc_nonzero "没有设置 TEST_DATABASE_URL"
  assert_out_contains "说明原因" "TEST_DATABASE_URL"
}

run_tests
