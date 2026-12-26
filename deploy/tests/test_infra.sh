#!/usr/bin/env bash
# infra.sh：部署秘书自己的栈 mysecretary-site，维护秘书域名的解析记录；不碰共用栈。
# shellcheck source=helpers.sh
. "$(dirname "$0")/helpers.sh"

SHARED="HttpsListenerArn AlbSecurityGroupId DbSecurityGroupId LoadBalancerDnsName LoadBalancerZoneId"

# 共用栈已经交给 curryxu、里面没有秘书的资源；秘书的栈还不存在
stub_infra_environment() {
  stub_happy_environment
  stub_stack_files
  stub_route53_files
  # shellcheck disable=SC2086
  write_stack mysecretary-base UPDATE_COMPLETE base $SHARED
  stub_change_sets "Add Certificate" "Add HostRule"
  stub cloudformation_execute-change-set <<'EOF'
printf '{"Stacks":[{"StackStatus":"CREATE_COMPLETE","Outputs":[]}]}\n' >"$STUB_DIR/stacks/mysecretary-site.json"
EOF
  RUN_STDIN=$'yes\n'
}

test_first_create_deploys_the_site_stack_and_writes_the_record() {
  stub_infra_environment
  run "$DEPLOY_DIR/infra.sh"
  assert_rc "首次创建成功" 0
  assert_call_count "只执行一次" 'cloudformation execute-change-set' 1
  assert_called "部署的是秘书自己的栈" 'create-change-set --stack-name mysecretary-site .*--change-set-type CREATE'
  assert_called "带项目标签" '--tags Key=Project,Value=mysecretary'
  local pair
  for pair in HttpsListenerArn=base-HttpsListenerArn AlbSecurityGroupId=base-AlbSecurityGroupId \
    DbSecurityGroupId=base-DbSecurityGroupId VpcId=vpc-0abc DomainName=mysecretary.curryxu.com; do
    assert_called "传入 $pair" "create-change-set .*ParameterKey=${pair%%=*},ParameterValue=${pair#*=}( |\$)"
  done
  assert_called "写解析记录" 'change-resource-record-sets --hosted-zone-id Z0TEST .*UPSERT.*base-LoadBalancerZoneId.*base-LoadBalancerDnsName'
  assert_before "栈建好才改解析" 'execute-change-set' 'change-resource-record-sets'
  assert_not_called "不动共用栈" '(create-change-set|delete-stack|update-termination-protection) --stack-name mysecretary-base'
}

test_matching_record_is_left_alone() {
  stub_infra_environment
  write_record 'Base-LoadBalancerDnsName.' base-LoadBalancerZoneId
  run "$DEPLOY_DIR/infra.sh"
  assert_rc "成功" 0
  assert_not_called "值一致（大小写、末尾的点不算）就不改" 'change-resource-record-sets'
  assert_out_contains "说明没改" "不改"
}

test_stale_record_is_updated() {
  stub_infra_environment
  write_record 'old.example.com.' base-LoadBalancerZoneId
  run "$DEPLOY_DIR/infra.sh"
  assert_rc "成功" 0
  assert_call_count "改一次" 'change-resource-record-sets' 1
}

test_unfinished_migration_is_refused() {
  stub_infra_environment
  write_stack mysecretary-base UPDATE_COMPLETE base "TargetGroupArn" "HttpsListenerArn"
  run "$DEPLOY_DIR/infra.sh"
  assert_rc_nonzero "共用栈里还有秘书的资源时拒绝"
  assert_out_contains "说明原因" "切换没做完"
  assert_no_mutation "切换没做完时"
}

test_missing_shared_stack_is_refused() {
  stub_infra_environment
  mv "$STUB_DIR/stacks/mysecretary-base.json" "$STUB_DIR/gone.json"
  run "$DEPLOY_DIR/infra.sh"
  assert_rc_nonzero "共用栈不存在时拒绝"
  assert_out_contains "说明归谁管" "curryxu"
  assert_no_mutation "共用栈不存在时"
}

test_missing_shared_output_stops_before_deploying() {
  stub_infra_environment
  write_stack mysecretary-base UPDATE_COMPLETE base HttpsListenerArn AlbSecurityGroupId DbSecurityGroupId
  run "$DEPLOY_DIR/infra.sh"
  assert_rc_nonzero "缺输出时退出"
  assert_out_contains "指出缺哪个" "LoadBalancerDnsName"
  assert_no_mutation "缺输出时"
}

test_missing_hosted_zone_stops_before_deploying() {
  stub_infra_environment
  printf '{"HostedZones":[]}\n' >"$STUB_DIR/zones.json"
  run "$DEPLOY_DIR/infra.sh"
  assert_rc_nonzero "找不到托管区时退出"
  assert_out_contains "指出托管区" "托管区"
  assert_no_mutation "找不到托管区时"
}

test_app_db_secret_in_deletion_window_is_purged_before_create() {
  stub_infra_environment
  stub secretsmanager_describe-secret <<'EOF'
case "$*" in *mysecretary/app-db*) echo 1700000000 ;; *) echo None ;; esac
EOF
  run "$DEPLOY_DIR/infra.sh"
  assert_rc "成功" 0
  assert_call_count "只清这一个" 'secretsmanager delete-secret' 1
  assert_called "清的是应用库密钥" 'delete-secret --secret-id mysecretary/app-db --force-delete-without-recovery'
  assert_before "先清再部署" 'delete-secret' 'create-change-set'
}

test_failed_first_creation_of_the_site_stack_is_recreated() {
  stub_infra_environment
  write_stack mysecretary-site ROLLBACK_COMPLETE site
  stub cloudformation_delete-stack <<'EOF'
mv "$STUB_DIR/stacks/mysecretary-site.json" "$STUB_DIR/deleted-site.json"
EOF
  run "$DEPLOY_DIR/infra.sh"
  assert_rc "清理后重建" 0
  assert_before "先删再部署" 'delete-stack --stack-name mysecretary-site' 'create-change-set'
}

test_site_stack_in_an_unrecoverable_state_is_left_alone() {
  stub_infra_environment
  write_stack mysecretary-site UPDATE_ROLLBACK_FAILED site
  run "$DEPLOY_DIR/infra.sh"
  assert_rc_nonzero "无法自动处理的状态要退出"
  assert_out_contains "说出状态" "UPDATE_ROLLBACK_FAILED"
  assert_no_mutation "无法处理时"
}

test_without_yes_nothing_is_changed() {
  stub_infra_environment
  RUN_STDIN=$'y\n'
  run "$DEPLOY_DIR/infra.sh"
  assert_rc_nonzero "没输入 yes 就退出"
  assert_out_contains "列出清单" "Add	HostRule"
  assert_called "删掉变更集" 'cloudformation delete-change-set'
  assert_not_called "不执行、不改解析" 'execute-change-set|change-resource-record-sets'
}

test_replacing_the_db_rule_or_host_rule_stops() {
  local row
  for row in "Modify DbIngress Conditional - Properties" "Modify HostRule True - Properties" \
    "Modify AppDbSecret Conditional - Properties" "Remove Repository - Delete"; do
    stub_infra_environment
    write_stack mysecretary-site UPDATE_COMPLETE site
    set_changes "$row"
    : >"$STUB_LOG"
    run "$DEPLOY_DIR/infra.sh"
    assert_rc_nonzero "$row：停下"
    assert_out_contains "让人告诉协调方" "协调方"
    assert_not_called "不执行、不改解析" 'execute-change-set|change-resource-record-sets'
  done
}

test_in_place_changes_are_applied_after_yes() {
  stub_infra_environment
  write_stack mysecretary-site UPDATE_COMPLETE site
  set_changes "Modify HostRule False - Properties" "Modify Repository - - DeletionPolicy"
  run "$DEPLOY_DIR/infra.sh"
  assert_rc "成功" 0
  assert_called "更新类型" 'create-change-set .*--change-set-type UPDATE'
  assert_called "等更新完成" 'wait stack-update-complete'
}

test_empty_change_set_is_not_an_error() {
  stub_infra_environment
  write_stack mysecretary-site UPDATE_COMPLETE site
  stub cloudformation_wait <<'EOF'
case "$*" in *change-set-create-complete*) exit 255 ;; esac
EOF
  printf '{"Status":"FAILED","StatusReason":"The submitted information didn'"'"'t contain changes.","Changes":[]}\n' >"$STUB_DIR/changes.json"
  RUN_STDIN=""
  run "$DEPLOY_DIR/infra.sh"
  assert_rc "没有变化也成功" 0
  assert_not_called "不执行" 'execute-change-set'
  assert_called "解析记录照样维护" 'change-resource-record-sets'
}

test_unexecuted_new_stack_is_created_again_without_waiting() {
  stub_infra_environment
  write_stack mysecretary-site REVIEW_IN_PROGRESS site
  run "$DEPLOY_DIR/infra.sh"
  assert_rc "成功" 0
  assert_called "按新建处理" 'create-change-set .*--change-set-type CREATE'
  assert_not_called "不删栈" 'delete-stack'
}

# 最终模板不带保留策略（删秘书的栈要能删干净）；阶段模板和最终模板只差设计里写的那几步
test_templates_of_each_stage_match() {
  local dir="$DEPLOY_DIR/cfn/migration"
  assert_eq "最终模板没有 Retain" 0 "$(grep -c 'Policy: Retain' "$DEPLOY_DIR/cfn/site.yaml" || true)"
  assert_eq "导入模板 4 个资源各带两种 Retain" 8 "$(grep -c 'Policy: Retain' "$dir/site-step9-import.yaml" || true)"
  body() { sed -n '/^Resources:/,$p' "$1"; }
  assert_eq "导入时不加输出" 0 "$(grep -c '^Outputs:' "$dir/site-step9-import.yaml" || true)"
  assert_eq "步 8 只在步 6 后面加一个资源" "$(body "$dir/site-step6.yaml")" "$(body "$dir/site-step8.yaml" | sed '/# 独立的规则资源/,$d')"
  assert_eq "导入模板不改步 8 已有的资源" "$(body "$dir/site-step8.yaml")" \
    "$(body "$dir/site-step9-import.yaml" | head -n "$(body "$dir/site-step8.yaml" | wc -l)")"
  assert_eq "步 9 补输出 = 导入模板 + 输出" "$(body "$dir/site-step9-import.yaml")" \
    "$(body "$dir/site-step9.yaml" | sed '/^Outputs:/,$d')"
  assert_eq "最终模板 = 步 9 去掉 Retain、参数换成本栈资源" "$(body "$DEPLOY_DIR/cfn/site.yaml")" \
    "$(body "$dir/site-step9.yaml" | sed -e '/Policy: Retain/d' -e 's/!Ref TargetGroupArn$/!Ref TargetGroup/' -e 's/!Ref TaskSecurityGroupId$/!Ref TaskSecurityGroup/')"
}

run_tests
