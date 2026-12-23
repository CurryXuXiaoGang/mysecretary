## MODIFIED Requirements

### Requirement: 固定时间调度（Asia/Shanghai 02:00）

系统 SHALL 通过 cron 表达式 `0 2 * * *` 每天触发批量排期，服务器容器时区 SHALL 为 `Asia/Shanghai`（Dockerfile 中 `TZ=Asia/Shanghai`），因此实际触发时刻为北京时间每日 02:00。批量排期 SHALL 只处理 `status=1` 的普通用户，SHALL NOT 处理测试账户（`is_test` 为真，见 `auth/test-account`）。

#### Scenario: 凌晨 02:00 自动触发

- **WHEN** 服务器北京时间到达 02:00:00
- **THEN** 批量排期任务 SHALL 自动启动，逐个处理所有 `status=1` 的活跃用户

#### Scenario: 测试账户被跳过

- **WHEN** 北京时间 02:00 批量排期触发，测试账户里有年、月、周任务
- **THEN** 系统 SHALL NOT 对测试账户调用模型，SHALL NOT 为它写入任务，`batch_compute_logs` 里 SHALL NOT 出现它的记录
