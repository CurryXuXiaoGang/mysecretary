#!/usr/bin/env bash
# site-migrate.sh：步 6、8、9 各自只放行固定的变更清单，导入前核对线上属性，导入后做漂移检查。
# 变更清单和线上属性的 --query 都用真的 jmespath 对样例响应执行。
# shellcheck source=helpers.sh
. "$(dirname "$0")/helpers.sh"

ALB_SG=base-AlbSecurityGroupId
TG_ARN=arn:aws:elasticloadbalancing:ap-southeast-1:123456789012:targetgroup/mysecretary-tg/abc
TASK_SG=sg-0task
SECRET_ARN=arn:aws:secretsmanager:ap-southeast-1:123456789012:secret:mysecretary/app-db-AbCdEf

write_site() { # 状态
  mkdir -p "$STUB_DIR/stacks"
  cat >"$STUB_DIR/stacks/mysecretary-site.json" <<EOF
{"Stacks":[{"StackStatus":"$1","Parameters":[
  {"ParameterKey":"TargetGroupArn","ParameterValue":"$TG_ARN"},
  {"ParameterKey":"TaskSecurityGroupId","ParameterValue":"$TASK_SG"}],"Outputs":[]}]}
EOF
}

write_live() { # 与模板一致的线上属性
  cat >"$STUB_DIR/repo.json" <<'EOF'
{"repositories":[{"repositoryName":"mysecretary-backend","imageTagMutability":"IMMUTABLE","imageScanningConfiguration":{"scanOnPush":true}}]}
EOF
  cat >"$STUB_DIR/lifecycle.json" <<'EOF'
{"lifecyclePolicyText":"{\"rules\":[{\"rulePriority\":1,\"description\":\"只保留最近 10 个镜像\",\"selection\":{\"tagStatus\":\"any\",\"countType\":\"imageCountMoreThan\",\"countNumber\":10},\"action\":{\"type\":\"expire\"}}]}"}
EOF
  cat >"$STUB_DIR/sg.json" <<EOF
{"SecurityGroups":[{"Description":"Backend tasks - app port from the load balancer only (tasks have a public IP but no open inbound)","VpcId":"vpc-0abc",
  "IpPermissions":[{"IpProtocol":"tcp","FromPort":3000,"ToPort":3000,"UserIdGroupPairs":[{"GroupId":"$ALB_SG"}],"IpRanges":[],"Ipv6Ranges":[],"PrefixListIds":[]}]}]}
EOF
  cat >"$STUB_DIR/tg.json" <<'EOF'
{"TargetGroups":[{"TargetGroupName":"mysecretary-tg","TargetType":"ip","Protocol":"HTTP","Port":3000,"VpcId":"vpc-0abc","HealthCheckProtocol":"HTTP","HealthCheckPath":"/health",
  "Matcher":{"HttpCode":"200"},"HealthCheckIntervalSeconds":30,"HealthCheckTimeoutSeconds":5,"HealthyThresholdCount":2,"UnhealthyThresholdCount":3}]}
EOF
  cat >"$STUB_DIR/tgattr.json" <<'EOF'
{"Attributes":[{"Key":"stickiness.enabled","Value":"false"},{"Key":"deregistration_delay.timeout_seconds","Value":"30"}]}
EOF
  cat >"$STUB_DIR/secret.json" <<EOF
{"ARN":"$SECRET_ARN","Name":"mysecretary/app-db","Description":"Application database account mysecretary_app (generated once, not rotated)"}
EOF
}

stub_migrate_environment() {
  stub_happy_environment
  stub_stack_files
  write_stack mysecretary-base UPDATE_COMPLETE base HttpsListenerArn TargetGroupArn DbSecurityGroupId TaskSecurityGroupId AlbSecurityGroupId
  write_site UPDATE_COMPLETE
  write_live
  stub_query ecr_describe-repositories repo.json
  stub_query ecr_get-lifecycle-policy lifecycle.json
  stub_query ec2_describe-security-groups sg.json
  stub_query elbv2_describe-target-groups tg.json
  stub_query elbv2_describe-target-group-attributes tgattr.json
  stub_query secretsmanager_describe-secret secret.json
  stub_change_sets "Import Repository" "Import TaskSecurityGroup" "Import TargetGroup" "Import AppDbSecret"
  stub cloudformation_create-change-set <<'EOF'
prev=""
for a in "$@"; do
  if [ "$prev" = "--resources-to-import" ]; then cp "${a#file://}" "$STUB_DIR/import.json"; fi
  prev="$a"
done
EOF
  stub cloudformation_detect-stack-drift <<'EOF'
echo drift-1
EOF
  printf '{"DetectionStatus":"DETECTION_COMPLETE","StackDriftStatus":"IN_SYNC"}\n' >"$STUB_DIR/drift.json"
  stub_query cloudformation_describe-stack-drift-detection-status drift.json
}

migrate() { # 子命令 [输入]
  RUN_STDIN="${2-yes}"
  run "$DEPLOY_DIR/site-migrate.sh" "$1"
  RUN_STDIN=""
}

test_step6_creates_the_stack_after_listing_and_yes() {
  stub_migrate_environment
  mv "$STUB_DIR/stacks/mysecretary-site.json" "$STUB_DIR/gone.json"
  set_changes "Add Certificate" "Add ListenerCertificate" "Add HostRule"
  migrate step6
  assert_rc "成功" 0
  assert_called "新建类型和步 6 模板" 'create-change-set .*--change-set-type CREATE --template-body file://.*/cfn/migration/site-step6.yaml --tags Key=Project,Value=mysecretary'
  assert_called "转发到现有目标组" 'ParameterKey=TargetGroupArn,ParameterValue=base-TargetGroupArn'
  assert_before "先列清单再执行" 'describe-change-set' 'execute-change-set'
  assert_called "等建好" 'wait stack-create-complete'
}

test_step6_refuses_an_existing_stack() {
  stub_migrate_environment
  migrate step6
  assert_rc_nonzero "栈已存在时拒绝"
  assert_no_mutation "栈已存在时"
}

test_anything_but_yes_executes_nothing() {
  stub_migrate_environment
  set_changes "Add DbIngress"
  migrate step8 "no"
  assert_rc_nonzero "退出"
  assert_called "删掉变更集" 'delete-change-set'
  assert_not_called "不执行" 'execute-change-set'
}

test_step8_adds_only_the_db_rule() {
  stub_migrate_environment
  set_changes "Add DbIngress"
  migrate step8
  assert_rc "成功" 0
  assert_called "传入现有任务安全组" 'ParameterKey=TaskSecurityGroupId,ParameterValue=base-TaskSecurityGroupId'
  : >"$STUB_LOG"
  set_changes "Add DbIngress" "Modify HostRule False - Properties"
  migrate step8
  assert_rc_nonzero "多一项就拒绝"
  assert_not_called "不执行" 'execute-change-set'
}

test_import_checks_then_imports_with_the_identifiers_and_detects_drift() {
  stub_migrate_environment
  migrate step9-import
  assert_rc "成功" 0
  assert_called "导入类型" 'create-change-set .*--change-set-type IMPORT .*--resources-to-import file://'
  assert_before "先核对线上属性" 'describe-target-group-attributes' 'create-change-set'
  assert_before "导入后做漂移检查" 'execute-change-set' 'detect-stack-drift'
  assert_called "等导入完成" 'wait stack-import-complete'
  assert_eq "导入清单：4 个资源各自的标识" \
    "AppDbSecret:Id=$SECRET_ARN Repository:RepositoryName=mysecretary-backend TargetGroup:TargetGroupArn=$TG_ARN TaskSecurityGroup:Id=$TASK_SG" \
    "$(python3 -I -c 'import json,sys; print(" ".join(sorted(r["LogicalResourceId"]+":"+k+"="+v for r in json.load(open(sys.argv[1])) for k,v in r["ResourceIdentifier"].items())))' "$STUB_DIR/import.json")"
}

test_any_property_mismatch_blocks_the_import() {
  local file from to
  while IFS='|' read -r file from to; do
    stub_migrate_environment
    sed "s|$from|$to|" "$STUB_DIR/$file" >"$STUB_DIR/$file.new" && mv "$STUB_DIR/$file.new" "$STUB_DIR/$file"
    : >"$STUB_LOG"
    migrate step9-import
    assert_rc_nonzero "$file $from -> $to：拒绝"
    assert_out_contains "说明不一致" "不一致"
    assert_not_called "不建变更集" 'create-change-set'
  done <<'EOF'
repo.json|IMMUTABLE|MUTABLE
lifecycle.json|countNumber\\":10|countNumber\\":20
sg.json|"FromPort":3000|"FromPort":22
sg.json|"IpRanges":\[\]|"IpRanges":[{"CidrIp":"0.0.0.0/0"}]
tg.json|"/health"|"/"
tgattr.json|"30"|"300"
secret.json|not rotated|rotated
EOF
}

test_import_can_be_retried_after_an_import_rollback() {
  stub_migrate_environment
  write_site IMPORT_ROLLBACK_COMPLETE
  migrate check
  assert_rc "导入回滚后能重新核对" 0
  migrate step9-import
  assert_rc "导入回滚后能重新导入" 0
  assert_call_count "导入执行一次" 'execute-change-set' 1
}

test_a_failed_import_rollback_is_still_refused() {
  stub_migrate_environment
  write_site IMPORT_ROLLBACK_FAILED
  migrate step9-import
  assert_rc_nonzero "回滚失败的栈拒绝"
  assert_no_mutation "回滚失败时"
}

test_unexpected_import_changes_block_execution() {
  stub_migrate_environment
  set_changes "Import Repository" "Import TaskSecurityGroup" "Import TargetGroup" "Import AppDbSecret" "Modify HostRule Conditional - Properties"
  migrate step9-import
  assert_rc_nonzero "停下"
  assert_out_contains "指出替换" "会被替换"
  assert_not_called "不执行" 'execute-change-set'
}

test_drift_after_import_is_reported() {
  stub_migrate_environment
  printf '{"DetectionStatus":"DETECTION_COMPLETE","StackDriftStatus":"DRIFTED"}\n' >"$STUB_DIR/drift.json"
  migrate step9-import
  assert_rc_nonzero "有漂移时非零退出"
  assert_out_contains "说明原因" "漂移检查没有通过"
}

test_step9_adds_outputs_only_and_verifies_them() {
  stub_migrate_environment
  set_changes
  migrate step9
  assert_rc_nonzero "执行后还没有输出时报错"
  assert_out_contains "指出缺哪个" "RepositoryUri"
  assert_called "执行了" 'execute-change-set'
  stub cloudformation_execute-change-set <<'EOF'
cat >"$STUB_DIR/stacks/mysecretary-site.json" <<'J'
{"Stacks":[{"StackStatus":"UPDATE_COMPLETE","Outputs":[{"OutputKey":"RepositoryUri","OutputValue":"a"},{"OutputKey":"TargetGroupArn","OutputValue":"b"},{"OutputKey":"TaskSecurityGroupId","OutputValue":"c"},{"OutputKey":"AppDbSecretArn","OutputValue":"d"}]}]}
J
EOF
  write_site IMPORT_COMPLETE
  migrate step9
  assert_rc "成功" 0
}

test_unknown_step_calls_nothing() {
  stub_migrate_environment
  migrate step7
  assert_rc_nonzero "不认识的步骤"
  assert_not_called "没有任何 AWS 调用" '^aws '
}

run_tests
