#!/usr/bin/env bash
# 别站在用的资源删不掉：模板里带保留策略，基础栈开终止保护，拆除脚本遇到终止保护什么都不做。
# shellcheck source=helpers.sh
. "$(dirname "$0")/helpers.sh"

SHARED="Database DbSubnetGroup DbSecurityGroup DbSecret CurryxuDbSecret BlogDbSecret LoadBalancer AlbSecurityGroup
HttpListener HttpsListener AlbLogsBucket AlbLogsBucketPolicy Cluster SesIdentity DkimRecord1 DkimRecord2 DkimRecord3
DmarcRecord AlertTopic"

test_shared_resources_are_retained() {
  local name block
  for name in $SHARED; do
    block="$(awk -v start="  ${name}:" '$0 == start {on = 1; next} on && /^  [^ ]/ {exit} on' "$DEPLOY_DIR/cfn/base.yaml")"
    assert_eq "${name} 删除和替换时保留" 2 "$(printf '%s\n' "$block" | grep -cE '^    (DeletionPolicy|UpdateReplacePolicy): Retain$')"
  done
  assert_eq "负载均衡开删除保护" 1 "$(grep -c "Key: deletion_protection.enabled, Value: 'true'" "$DEPLOY_DIR/cfn/base.yaml")"
}

test_infra_enables_termination_protection() {
  stub_happy_environment
  run "$DEPLOY_DIR/infra.sh"
  assert_rc "部署成功" 0
  assert_called "开终止保护" 'update-termination-protection --stack-name mysecretary-base --enable-termination-protection'
}

test_teardown_refuses_while_protected() {
  stub_happy_environment
  stub cloudformation_describe-stacks <<'X'
case "$*" in
  *EnableTerminationProtection*) echo True ;;
  *) echo CREATE_COMPLETE ;;
esac
X
  RUN_STDIN=$'mysecretary\n'
  run "$DEPLOY_DIR/teardown.sh"
  RUN_STDIN=""
  assert_rc_nonzero "开着终止保护时退出"
  assert_out_contains "说明原因" "终止保护"
  assert_no_mutation "开着终止保护时"
}

run_tests
