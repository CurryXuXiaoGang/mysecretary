#!/usr/bin/env bash
# release.sh：镜像标签（干净 / dirty）、标签已存在就不重复推送、发布失败要非 0 退出。
# shellcheck source=helpers.sh
. "$(dirname "$0")/helpers.sh"

compute_tag_in() { # 仓库路径 → 在 $OUT 里得到 compute_image_tag 的结果
  # shellcheck disable=SC2016
  run env DEPLOY_REPO_ROOT="$1" bash -c '. "$1"; compute_image_tag' _ "$DEPLOY_DIR/lib/common.sh"
}

test_clean_tree_tag_is_the_short_sha() {
  local repo sha
  repo="$(make_git_repo)"
  sha="$(git -C "$repo" rev-parse --short=8 HEAD)"
  compute_tag_in "$repo"
  assert_rc "计算成功" 0
  assert_eq "干净工作区的标签就是短 SHA" "$sha" "$OUT"
}

test_dirty_tree_tag_carries_a_dirty_marker() {
  local repo sha
  repo="$(make_git_repo)"
  sha="$(git -C "$repo" rev-parse --short=8 HEAD)"
  printf 'changed\n' >>"$repo/file.txt"
  compute_tag_in "$repo"
  assert_rc "计算成功" 0
  printf '%s' "$OUT" | grep -qE "^${sha}-dirty-[0-9a-f]{8}$" || fail "脏工作区的标签应为 ${sha}-dirty-<8 位哈希>，实际：$OUT"
}

test_untracked_file_also_makes_the_tree_dirty() {
  local repo
  repo="$(make_git_repo)"
  printf 'new\n' >"$repo/new.txt"
  compute_tag_in "$repo"
  printf '%s' "$OUT" | grep -q -- '-dirty-' || fail "未跟踪的新文件也应算脏，实际：$OUT"
}

test_changes_outside_the_image_are_dirty_but_do_not_change_the_tag() {
  local repo before after
  repo="$(make_git_repo)"
  printf 'image change\n' >>"$repo/backend/src/app.ts"
  compute_tag_in "$repo"
  before="$OUT"
  printf 'docs change\n' >>"$repo/file.txt"
  printf 'notes\n' >"$repo/NOTES.md"
  printf 'backend docs\n' >"$repo/backend/SETUP.md"
  mkdir -p "$repo/deploy/lib" && printf 'echo hi\n' >"$repo/deploy/lib/common.sh"
  compute_tag_in "$repo"
  after="$OUT"
  assert_eq "改文档不会换标签（否则每改一行文档都要重新发布）" "$before" "$after"
  printf '%s' "$after" | grep -q -- '-dirty-' || fail "仍然要带 dirty 标记，实际：$after"
}

test_only_docs_changed_is_dirty_with_a_stable_tag() {
  local repo first second
  repo="$(make_git_repo)"
  printf 'docs\n' >>"$repo/file.txt"
  compute_tag_in "$repo"
  first="$OUT"
  printf 'more docs\n' >>"$repo/file.txt"
  compute_tag_in "$repo"
  second="$OUT"
  printf '%s' "$first" | grep -q -- '-dirty-' || fail "只改了文档也要带 dirty 标记，实际：$first"
  assert_eq "镜像输入没变，标签不变" "$first" "$second"
}

test_web_source_changes_the_dirty_tag() {
  local repo first second
  repo="$(make_git_repo)"
  printf 'docs\n' >>"$repo/file.txt"
  compute_tag_in "$repo"
  first="$OUT"
  mkdir -p "$repo/web/src" && printf 'export {}\n' >"$repo/web/src/new.ts"
  compute_tag_in "$repo"
  second="$OUT"
  [ "$first" != "$second" ] || fail "网页改动会进镜像，标签应当变化，两次都是：$first"
}

test_dirty_tag_depends_on_the_content_of_the_changes() {
  local repo first second third
  repo="$(make_git_repo)"
  printf 'edit one\n' >>"$repo/backend/src/app.ts"
  compute_tag_in "$repo"
  first="$OUT"
  printf 'edit two\n' >>"$repo/backend/src/app.ts"
  compute_tag_in "$repo"
  second="$OUT"
  git -C "$repo" checkout -q -- backend/src/app.ts
  printf 'edit one\n' >>"$repo/backend/src/app.ts"
  compute_tag_in "$repo"
  third="$OUT"
  [ "$first" != "$second" ] || fail "不同的改动应得到不同的标签（否则标签不可变的仓库会让第二次脏构建被当成已推送）"
  assert_eq "同样的改动得到同一个标签" "$first" "$third"
}

# 给 release.sh 用的环境：临时 git 仓库当 REPO_ROOT
release_env() {
  stub_happy_environment
  RELEASE_REPO="$(make_git_repo)"
  RELEASE_SHA="$(git -C "$RELEASE_REPO" rev-parse --short=8 HEAD)"
}

run_release() {
  run env DEPLOY_REPO_ROOT="$RELEASE_REPO" "$DEPLOY_DIR/release.sh"
}

test_existing_tag_is_not_pushed_again() {
  release_env
  run_release
  assert_rc "发布成功" 0
  assert_not_called "标签已存在就不构建" '^docker build'
  assert_not_called "标签已存在就不推送" '^docker push'
  assert_not_called "标签已存在就不登录仓库" 'ecr get-login-password'
  assert_call_count "部署一次应用栈" 'cloudformation deploy' 1
  assert_called "部署用的是这个提交的标签" "ImageTag=${RELEASE_SHA}"
  assert_called "等待服务稳定" 'ecs wait services-stable'
}

test_missing_tag_is_built_for_arm64_and_pushed_before_deploying() {
  release_env
  stub ecr_describe-images <<'EOF'
echo "An error occurred (ImageNotFoundException) when calling the DescribeImages operation: The image with imageId {imageTag:x} does not exist" >&2
exit 254
EOF
  run_release
  assert_rc "发布成功" 0
  assert_call_count "构建一次" '^docker build' 1
  assert_call_count "推送一次" '^docker push' 1
  assert_called "构建 linux/arm64" '^docker build --platform linux/arm64'
  assert_before "先推送再部署" '^docker push' 'cloudformation deploy'
}

# 镜像不在仓库里、本机也没有基础镜像；拉取时地址匹配 $1 的会失败
stub_base_image_pull() {
  stub ecr_describe-images <<'EOF'
echo "An error occurred (ImageNotFoundException) when calling the DescribeImages operation" >&2
exit 254
EOF
  cat >"$STUB_DIR/bin/docker" <<EOF
#!/usr/bin/env bash
echo "docker \$*" >>"\$STUB_LOG"
case "\$*" in
  "image inspect"*) exit 1 ;;
  pull*$1*) echo "toomanyrequests: Data limit exceeded" >&2; exit 1 ;;
esac
cat >/dev/null 2>&1 <&0 || true
EOF
}

test_base_image_comes_from_the_default_source() {
  release_env
  stub_base_image_pull nothing-fails
  run_release
  assert_rc "发布成功" 0
  assert_called "用默认来源构建" '^docker build .*NODE_IMAGE=public\.ecr\.aws/'
  assert_not_called "不碰备用来源" 'docker\.io/'
}

test_base_image_falls_back_to_docker_hub() {
  release_env
  stub_base_image_pull public.ecr.aws
  run_release
  assert_rc "发布成功" 0
  assert_called "用备用来源构建" '^docker build .*NODE_IMAGE=docker\.io/library/node:24-bookworm-slim '
  assert_out_contains "说明换了来源" "换 docker.io/"
}

test_release_stops_when_no_source_has_the_base_image() {
  release_env
  stub_base_image_pull node
  run_release
  assert_rc_nonzero "发布失败"
  assert_not_called "不构建" '^docker build'
  assert_not_called "不部署" 'cloudformation deploy'
}

test_dockerfile_and_release_agree_on_the_base_image() {
  local in_dockerfile in_script
  in_dockerfile="$(sed -n 's/^ARG NODE_IMAGE=//p' "$DEPLOY_DIR/../backend/Dockerfile")"
  in_script="$(sed -n 's/^NODE_IMAGE=//p' "$DEPLOY_DIR/release.sh")"
  assert_eq "默认基础镜像一致" "$in_dockerfile" "$in_script"
  assert_eq "备用来源是同名同标签" "docker.io/library/${in_script##*/}" "$(sed -n 's/^NODE_FALLBACK_IMAGE=//p' "$DEPLOY_DIR/release.sh")"
}

test_releasing_the_same_commit_twice_pushes_once() {
  release_env
  stub ecr_describe-images <<'EOF'
if grep -q '^docker push' "$STUB_LOG"; then
  echo '{}'
else
  echo "An error occurred (ImageNotFoundException) when calling the DescribeImages operation" >&2
  exit 254
fi
EOF
  run_release
  assert_rc "第一次发布成功" 0
  run_release
  assert_rc "第二次发布成功" 0
  assert_call_count "整个过程只推送一次" '^docker push' 1
  assert_call_count "整个过程只构建一次" '^docker build' 1
}

test_dirty_working_tree_is_published_with_a_dirty_tag() {
  release_env
  printf 'uncommitted\n' >>"$RELEASE_REPO/file.txt"
  run_release
  assert_rc "发布成功" 0
  assert_called "标签带 dirty 标记" "ImageTag=${RELEASE_SHA}-dirty-"
  assert_out_contains "警告有未提交的改动" "未提交"
}

test_first_deployment_can_start_with_zero_tasks() {
  release_env
  run env DEPLOY_REPO_ROOT="$RELEASE_REPO" DESIRED_COUNT=0 "$DEPLOY_DIR/release.sh"
  assert_rc "发布成功" 0
  assert_called "任务数为 0" 'DesiredCount=0'
}

test_failed_rollout_exits_nonzero_and_says_it_rolled_back() {
  release_env
  export STUB_STACK_STATUS=UPDATE_ROLLBACK_COMPLETE
  stub cloudformation_deploy <<'EOF'
echo "Failed to create/update the stack." >&2
exit 255
EOF
  run_release
  assert_rc_nonzero "发布失败时退出"
  assert_out_contains "说明已回滚" "回滚"
  assert_out_contains "说明发布失败" "发布失败"
}

test_service_not_on_the_new_release_is_a_failure() {
  release_env
  stub ecs_describe-services <<'EOF'
case "$*" in
  *deployments*)
    printf 'PRIMARY\tIN_PROGRESS\tarn:aws:ecs:ap-southeast-1:123456789012:task-definition/mysecretary-backend:7\n'
    printf 'ACTIVE\tCOMPLETED\tarn:aws:ecs:ap-southeast-1:123456789012:task-definition/mysecretary-backend:6\n'
    ;;
esac
EOF
  run env DEPLOY_REPO_ROOT="$RELEASE_REPO" RELEASE_SETTLE_SECONDS=2 RELEASE_SETTLE_INTERVAL=1 "$DEPLOY_DIR/release.sh"
  assert_rc_nonzero "新部署一直收不了尾时，等够时间后退出"
}

# 旧任务开始排空后 `ecs wait services-stable` 就返回了，新部署还要一会儿才 COMPLETED：这段时间要等，不能误报回滚
test_release_waits_for_the_rollout_to_finish_after_the_old_task_drains() {
  release_env
  stub ecs_describe-services <<'EOF'
case "$*" in
  *deployments*)
    polls="$TEST_TMP/rollout_polls"
    n=$(($(cat "$polls" 2>/dev/null || echo 0) + 1))
    echo "$n" >"$polls"
    if [ "$n" -le 4 ]; then
      printf 'PRIMARY\tIN_PROGRESS\tarn:aws:ecs:ap-southeast-1:123456789012:task-definition/mysecretary-backend:7\n'
    else
      printf 'PRIMARY\tCOMPLETED\tarn:aws:ecs:ap-southeast-1:123456789012:task-definition/mysecretary-backend:7\n'
    fi
    ;;
esac
EOF
  run env DEPLOY_REPO_ROOT="$RELEASE_REPO" RELEASE_SETTLE_SECONDS=30 RELEASE_SETTLE_INTERVAL=0 "$DEPLOY_DIR/release.sh"
  assert_rc "收尾完成后发布成功" 0
  assert_out_contains "说明发布完成" "发布完成"
}

test_a_rolled_back_service_is_reported_at_once_without_waiting() {
  release_env
  stub ecs_describe-services <<'EOF'
case "$*" in
  *deployments*)
    printf 'PRIMARY\tCOMPLETED\tarn:aws:ecs:ap-southeast-1:123456789012:task-definition/mysecretary-backend:6\n'
    ;;
esac
EOF
  # 不设置等待时间的环境变量：如果错误地进入等待，这个测试会卡 5 分钟
  run_release
  assert_rc_nonzero "已回滚到旧版本时退出"
  assert_out_contains "说明可能已被回滚" "回滚"
}

test_missing_secret_stops_the_release_before_building() {
  release_env
  stub secretsmanager_describe-secret <<'EOF'
echo "ResourceNotFoundException" >&2
exit 254
EOF
  run_release
  assert_rc_nonzero "没有个人配置密钥时退出"
  assert_out_contains "提示先上传密钥" "secrets.sh"
  assert_not_called "不构建" '^docker build'
}

test_unready_base_stack_stops_the_release() {
  release_env
  export STUB_STACK_STATUS=ROLLBACK_COMPLETE
  run_release
  assert_rc_nonzero "共用栈没就绪时退出"
  assert_out_contains "说明归谁管" "curryxu 仓库"
  assert_not_called "不构建" '^docker build'
}

run_tests
