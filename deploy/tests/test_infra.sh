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

test_replacing_anything_but_the_db_rule_stops() {
  local row
  for row in "Modify HostRule True - Properties" "Modify HostRule Conditional - Properties" \
    "Modify Certificate True - Properties" "Modify AppDbSecret Conditional - Properties" "Remove Repository - Delete"; do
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

# 步 10 的实际清单：DbIngress 标替换、HostRule 不标。安全组规则和栈资源都用真的 jmespath 查样例
stub_flagged_db_rule() {
  stub_infra_environment
  mkdir -p "$STUB_DIR/stacks"
  printf '{"Stacks":[{"StackStatus":"UPDATE_COMPLETE","Parameters":[{"ParameterKey":"DbSecurityGroupId","ParameterValue":"base-DbSecurityGroupId"}],"Outputs":[]}]}\n' \
    >"$STUB_DIR/stacks/mysecretary-site.json"
  set_changes "Modify DbIngress True - Properties" "Modify HostRule False - Properties"
  stub cloudformation_execute-change-set <<'EOF'
:
EOF
  printf '{"StackResourceDetail":{"PhysicalResourceId":"sg-task"}}\n' >"$STUB_DIR/task.json"
  printf '{"StackResourceDetail":{"PhysicalResourceId":"sgr-1"}}\n' >"$STUB_DIR/ingress.json"
  stub cloudformation_describe-stack-resource <<EOF
query=""; file=""; prev=""
for a in "\$@"; do
  case "\$prev" in
    --query) query="\$a" ;;
    --logical-resource-id) case "\$a" in TaskSecurityGroup) file=task.json ;; DbIngress) file=ingress.json ;; esac ;;
  esac
  prev="\$a"
done
python3 -I "$TESTS_DIR/jmes.py" "\$query" "\$STUB_DIR/\$file"
EOF
  write_rules '{"SecurityGroupRuleId":"sgr-1","IsEgress":false,"IpProtocol":"tcp","FromPort":5432,"ToPort":5432,"ReferencedGroupInfo":{"GroupId":"sg-task"}}'
  stub_query ec2_describe-security-group-rules rules.json
  RUN_STDIN=$'yes\nyes\n'
}

# 匹配规则之外固定放几条不该算数的：别人的 5432、临时端口段、出站
write_rules() {
  printf '{"SecurityGroupRules":[%s%s{"SecurityGroupRuleId":"sgr-login","IsEgress":false,"IpProtocol":"tcp","FromPort":5432,"ToPort":5432,"ReferencedGroupInfo":{"GroupId":"sg-login"}},{"SecurityGroupRuleId":"sgr-temp","IsEgress":false,"IpProtocol":"tcp","FromPort":5432,"ToPort":5433,"ReferencedGroupInfo":{"GroupId":"sg-task"}},{"SecurityGroupRuleId":"sgr-out","IsEgress":true,"IpProtocol":"-1"}]}\n' \
    "$1" "${1:+,}" >"$STUB_DIR/rules.json"
}

test_flagged_db_rule_that_matches_is_applied_after_a_second_yes() {
  stub_flagged_db_rule
  run "$DEPLOY_DIR/infra.sh"
  assert_rc "成功" 0
  assert_out_contains "列给人看" "已核对现有规则 sgr-1"
  assert_call_count "执行一次" 'execute-change-set' 1
  assert_call_count "执行前后各查一次规则" 'describe-security-group-rules --filters Name=group-id,Values=base-DbSecurityGroupId' 2
  assert_out_contains "说明编号没变" "规则编号没变：sgr-1"
}

test_flagged_db_rule_needs_both_yes() {
  local input
  for input in $'no\n' $'yes\nno\n'; do
    stub_flagged_db_rule
    RUN_STDIN="$input"
    : >"$STUB_LOG"
    run "$DEPLOY_DIR/infra.sh"
    assert_rc_nonzero "少一个 yes 就停"
    assert_not_called "不执行" 'execute-change-set'
  done
}

test_flagged_db_rule_that_differs_stops() {
  local rule
  for rule in '' \
    '{"SecurityGroupRuleId":"sgr-1","IsEgress":false,"IpProtocol":"tcp","FromPort":5432,"ToPort":5432,"ReferencedGroupInfo":{"GroupId":"sg-other"}}' \
    '{"SecurityGroupRuleId":"sgr-1","IsEgress":false,"IpProtocol":"udp","FromPort":5432,"ToPort":5432,"ReferencedGroupInfo":{"GroupId":"sg-task"}}' \
    '{"SecurityGroupRuleId":"sgr-1","IsEgress":false,"IpProtocol":"tcp","FromPort":5432,"ToPort":5440,"ReferencedGroupInfo":{"GroupId":"sg-task"}}' \
    '{"SecurityGroupRuleId":"sgr-9","IsEgress":false,"IpProtocol":"tcp","FromPort":5432,"ToPort":5432,"ReferencedGroupInfo":{"GroupId":"sg-task"}}'; do
    stub_flagged_db_rule
    write_rules "$rule"
    : >"$STUB_LOG"
    run "$DEPLOY_DIR/infra.sh"
    assert_rc_nonzero "核对不过就停：${rule:-没有匹配的规则}"
    assert_out_contains "说明核对不通过" "核对不通过"
    assert_not_called "不执行" 'execute-change-set'
  done
}

test_flagged_db_rule_with_a_new_security_group_stops() {
  stub_flagged_db_rule
  write_stack mysecretary-site UPDATE_COMPLETE site
  run "$DEPLOY_DIR/infra.sh"
  assert_rc_nonzero "所在安全组对不上就停"
  assert_not_called "不执行" 'execute-change-set'
}

test_changed_db_rule_id_after_execution_is_reported() {
  stub_flagged_db_rule
  stub cloudformation_execute-change-set <<'EOF'
sed 's/sgr-1/sgr-2/' "$STUB_DIR/rules.json" >"$STUB_DIR/rules.new" && mv "$STUB_DIR/rules.new" "$STUB_DIR/rules.json"
EOF
  run "$DEPLOY_DIR/infra.sh"
  assert_rc_nonzero "编号变了要报出来"
  assert_out_contains "说出前后编号" "之前 sgr-1，现在 sgr-2"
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

# 终止保护：--query 用真的 jmespath 查样例栈
site_stack() { # True|False
  printf '{"Stacks":[{"StackStatus":"UPDATE_COMPLETE","EnableTerminationProtection":%s,"Outputs":[]}]}\n' "$1" \
    >"$STUB_DIR/stacks/mysecretary-site.json"
}

test_protection_is_enabled_after_deploy() {
  stub_infra_environment
  site_stack false
  run "$DEPLOY_DIR/infra.sh"
  assert_rc "成功" 0
  assert_called "开终止保护" 'update-termination-protection --stack-name mysecretary-site --enable-termination-protection'
  assert_before "栈部署完再开" 'execute-change-set' 'update-termination-protection'
}

test_already_protected_stack_is_left_alone() {
  stub_infra_environment
  site_stack true
  stub cloudformation_execute-change-set <<'EOF'
:
EOF
  run "$DEPLOY_DIR/infra.sh"
  assert_rc "成功" 0
  assert_not_called "已经开着就不再开" 'update-termination-protection'
}

test_failing_to_enable_protection_only_warns() {
  stub_infra_environment
  site_stack false
  stub cloudformation_update-termination-protection <<'EOF'
echo "AccessDenied" >&2
exit 254
EOF
  run "$DEPLOY_DIR/infra.sh"
  assert_rc "部署仍算成功" 0
  assert_out_contains "告警" "没能开启"
  assert_called "解析记录照样维护" 'change-resource-record-sets'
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
