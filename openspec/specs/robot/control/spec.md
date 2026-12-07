## Purpose

描述机器人控制模块（底盘服务、机械臂服务、摄像头服务）的行为契约。这三个模块的源码已存在于仓库中，但当前不向模型开放（见 openspec/specs/chat/robot-tools，不在此重复）；待机器人控制迁移到独立容器后再重新接入。本规范涵盖：ZMQ 通信端点与报文格式、动作词汇与参数限制、死路推算常量、超时与错误处理、并发互斥、摄像头拍照与视觉流程，以及安全停止规则。

## Requirements

### Requirement: 底盘服务通过 ZMQ REQ 套接字通信

底盘服务 SHALL 通过 ZMQ REQ 套接字连接到本机端点 `tcp://localhost:5556`；该地址硬编码在源码中，无对应配置文件键。每次执行动作序列时 MUST 创建新的套接字并在序列结束后关闭，无论成功或失败。发送报文格式为 JSON：`{ source: "secretary", vx, vy, vz, priority: 2 }`，仲裁优先级固定为 2（高于空闲的 0/1，低于紧急的 4，允许物理端覆盖）。

#### Scenario: 底盘连接正常
- **WHEN** 执行任意动作序列
- **THEN** 系统 SHALL 连接 `tcp://localhost:5556`，每条 ZMQ 报文中 `source` 字段为 `"secretary"`，`priority` 字段为 `2`，序列结束后套接字 SHALL 被关闭

#### Scenario: 底盘服务未启动
- **WHEN** 向 `tcp://localhost:5556` 发送指令后 500ms 内未收到应答
- **THEN** 系统 SHALL 中止序列，向调用方返回包含"机器人未连接"的失败描述，并尝试 best-effort 停止指令（忽略停止指令本身的错误）

### Requirement: 底盘动作词汇与死路推算

底盘 SHALL 支持四种动作类型：`move`（平移）、`rotate`（原地旋转）、`wait`（纯等待）、`stop`（立即停止）。运动控制采用死路推算（无编码器/IMU 反馈），线速度固定为 `0.25 m/s`，角速度固定为 `0.5 rad/s`。动作序列 MUST 按顺序逐步执行，每步完成后方可执行下一步。

平移速度映射：
- `forward`：vx = +0.25，vy = 0
- `backward`：vx = −0.25，vy = 0
- `left`（左平移）：vx = 0，vy = +0.25
- `right`（右平移）：vx = 0，vy = −0.25

旋转速度映射：
- `left`（左转）：vz = +0.5
- `right`（右转）：vz = −0.5

持续时间公式：
- 平移：`⌈distance_m / 0.25⌉` 秒
- 旋转：`⌈(degrees × π / 180) / 0.5⌉` 秒

`wait` 动作 MUST 仅执行 `sleep(duration_ms)`，不发送任何 ZMQ 报文。

#### Scenario: 执行单步平移
- **WHEN** 执行 `{ type: "move", direction: "forward", distance_m: 1.0 }`
- **THEN** 系统 SHALL 先发送 vx=0.25 的速度指令，等待 4000ms，再发送零速停止指令，返回描述"前进1米"

#### Scenario: 执行旋转
- **WHEN** 执行 `{ type: "rotate", direction: "left", degrees: 90 }`
- **THEN** 系统 SHALL 发送 vz=+0.5 的旋转指令，等待约 3142ms，再发送零速停止指令，返回描述"左转90度"

#### Scenario: 多步序列返回汇总
- **WHEN** 执行包含两步动作的序列（如左转90度 + 前进1米）
- **THEN** 系统 SHALL 返回"已完成：左转90度，前进1米"

#### Scenario: wait 不发送 ZMQ 报文
- **WHEN** 执行 `{ type: "wait", duration_ms: 500 }`
- **THEN** 系统 SHALL 仅等待 500ms，不向底盘发送任何报文（序列结束的 finally 停止指令除外）

### Requirement: 底盘并发互斥与安全停止

同一时刻 MUST 只允许一个动作序列在执行。若前一序列尚未完成，新的调用 SHALL 立即返回"机器人正在执行其他任务，请稍后再试"，不发送任何 ZMQ 报文。无论序列成功、失败还是中途出错，`finally` 块 MUST 向底盘发送一次 best-effort 零速停止指令（`{ vx:0, vy:0, vz:0, priority:2 }`）以确保物理停止。

#### Scenario: 并发请求被拒绝
- **WHEN** 一个序列正在执行期间收到第二个执行请求
- **THEN** 第二个请求 SHALL 立即返回"机器人正在执行其他任务，请稍后再试"，不发送任何 ZMQ 报文

#### Scenario: 序列结束后自动停止
- **WHEN** 任意动作序列执行完毕或中途出错
- **THEN** 系统 SHALL 在 `finally` 块中向底盘发送零速停止指令（忽略该指令自身的错误），然后关闭套接字

### Requirement: 机械臂通过 ZMQ 控制关节角度

机械臂服务 SHALL 通过 ZMQ REQ 套接字连接到本机端点 `tcp://localhost:5557`；该地址硬编码，无配置文件键。指令报文格式：`{ source: "secretary", priority: 2, speed, joints: { <关节名>: <角度（度）> } }`，默认速度为 `500`，可由调用方指定（范围 100–3000）。

支持的关节名及角度限制：
- `gripper`（夹爪）：0–90（0 = 完全夹紧，90 = 完全张开）
- `base`（底座旋转）：±180
- `shoulder`（肩关节）：±90
- `elbow`（肘关节）：±120
- `wrist_flex`（腕部屈伸）：±90
- `wrist_roll`（腕部旋转）：±180

传入 `home: true` 时 MUST 以空 `joints: {}` 发送，使机械臂回到初始位置。机械臂同样 MUST 维护并发互斥锁：忙碌时 SHALL 返回"机械臂正在执行其他任务，请稍后再试"。

#### Scenario: 移动单个关节
- **WHEN** 调用 `moveJoints({ gripper: 90 }, 500)`
- **THEN** 系统 SHALL 发送 `{ source:"secretary", priority:2, speed:500, joints:{gripper:90} }` 到 `tcp://localhost:5557`，收到成功应答后返回"已完成：…"

#### Scenario: 回到初始位置
- **WHEN** 调用 `home()`
- **THEN** 系统 SHALL 发送 `joints: {}` 的指令，使机械臂回零位

#### Scenario: 机械臂超时
- **WHEN** 向 `tcp://localhost:5557` 发送指令后 500ms 内未收到应答
- **THEN** 系统 SHALL 返回"执行失败：机械臂未连接"，套接字 MUST 被关闭

### Requirement: 摄像头拍照并将图像传入模型

摄像头服务 SHALL 调用 `rpicam-jpeg` 命令行工具拍摄一张分辨率为 640×480 的 JPEG 照片（曝光时间 500ms），将其以 Base64 编码附加前缀 `__IMAGE_JPEG__` 返回。收到图像后，LLM 服务 MUST 将其以 `image_url` content block（`data:image/jpeg;base64,<b64>`）构造为 ToolMessage 传入下一轮模型调用，使模型能够"看到"现场画面。临时文件保存在系统 temp 目录，拍照后 MUST 删除。发给客户端的 `tool_result` 帧里 SHALL NOT 带图像数据：拍照成功时显示「[已拍摄照片]」，摄像头繁忙时显示「[摄像头正忙，请稍后再试]」。

#### Scenario: 拍照成功
- **WHEN** `capture_image` 工具被调用且摄像头空闲
- **THEN** 系统 SHALL 执行 `rpicam-jpeg -o <tmp>.jpg --width 640 --height 480 -t 500 --nopreview`，读取文件后以 `image_url` block 传入模型，并删除临时文件，客户端收到的 `tool_result` SHALL 为「[已拍摄照片]」

#### Scenario: 摄像头繁忙
- **WHEN** 一次拍照正在进行期间再次调用 `capture_image`
- **THEN** 系统 SHALL 立即返回 `__IMAGE_JPEG__BUSY`，不启动新的拍照进程，模型收到的工具结果 SHALL 是该原始文本，客户端收到的 `tool_result` SHALL 为「[摄像头正忙，请稍后再试]」而不是「[已拍摄照片]」

#### Scenario: 拍照失败
- **WHEN** `rpicam-jpeg` 命令退出非零状态（如摄像头未连接）
- **THEN** 系统 SHALL 抛出"拍照失败：<原始错误>"，模型收到工具执行出错信息

### Requirement: 机器人功能暂未向模型开放，启动不依赖原生库

机器人控制功能（`control_robot`、`control_arm`、`capture_image` 三个工具）当前 SHALL NOT 向模型开放；后端启动和聊天处理 SHALL NOT 依赖 `zeromq` 原生库的存在。详细规范见 `openspec/specs/chat/robot-tools`，本文件不重复其内容。

机器人控制的设计意图是在底盘服务、机械臂服务与 MySecretary 后端同在同一台树莓派上运行时，作为本地进程通信工具使用；未来 SHOULD 迁移到独立容器，届时三个工具将重新注册并向模型开放。

#### Scenario: 缺少原生库时后端正常启动
- **WHEN** 后端在未安装 `zeromq` 的环境中启动
- **THEN** 后端 SHALL 成功启动并正常处理聊天请求，不尝试连接底盘或机械臂，`GET /health` SHALL 返回 HTTP 200（详见 openspec/specs/chat/robot-tools）
