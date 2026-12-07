## Purpose

在机器人控制迁移到独立容器之前，将机器人底盘、机械臂和摄像头工具排除在后端之外，使助手不会提供其无法执行的操作，同时后端启动时不依赖任何机器人专用的原生库。

## Requirements

### Requirement: 不向模型提供机器人工具

后端 SHALL NOT 向模型提供 `control_robot`、`control_arm` 或 `capture_image` 工具。所有其他工具 SHALL 继续提供且行为不变。

#### Scenario: 工具列表不包含机器人工具

WHEN 用户发送聊天消息
THEN 提供给模型的工具列表 SHALL NOT 包含 `control_robot`、`control_arm` 或 `capture_image`。

#### Scenario: 其他工具不受影响

WHEN 用户发送聊天消息
THEN 任务、日历及所有其他非机器人工具 SHALL 仍然被提供，且行为不变。

#### Scenario: 用户请求机器人操作

WHEN 用户要求助手移动机器人或拍照
THEN SHALL NOT 尝试任何机器人、机械臂或摄像头操作，助手 SHALL 在回复时不声称已执行该操作。

### Requirement: 启动不依赖机器人库

在未安装机器人消息库的环境中，后端 SHALL 正常启动并处理请求。启动或处理聊天 SHALL NOT 向底盘或机械臂服务建立连接，SHALL NOT 执行摄像头拍摄命令。

#### Scenario: 库不存在

WHEN 后端从不包含机器人消息库的生产安装启动
THEN 后端 SHALL 成功启动，且 `GET /health` SHALL 返回 HTTP 200。

#### Scenario: 无硬件访问

WHEN 后端处理聊天消息时
THEN SHALL NOT 尝试连接机器人或机械臂服务，也 SHALL NOT 执行摄像头命令。
