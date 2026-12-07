## Why

项目早期的需求和设计写在 codemap/zread 生成的代码导览、superpowers 的计划、手写的需求设计文档和一套通用 SDD 模板里。今后只用 OpenSpec 做规格驱动开发，这些旧文档要清理掉；但其中 OpenSpec 还没有记录、而且现在仍然成立的行为，必须先落到 OpenSpec 里，否则清理之后就只剩代码可查。旧文档大多已经过期（微信登录、微信支付、阿里云、后端语音转写接口都已不存在），所以这次**以现在的代码为准**，逐条核实后再写。

## What Changes

- 为 11 个已经实现、但还没有规格的能力补写**基线规格**（只描述现状，不引入新行为，不改代码）。
- 每条要求都对照真实代码核实过；旧文档与代码不一致的地方以代码为准，差异记录在 design.md。
- 随后清理旧文档（本变更之外的整理动作，见 design.md 的「清理范围」）。

## Capabilities

### New Capabilities

- `task/hierarchy`: 年/月/周/日四级任务模型、父子关系、级联删除、查询接口、展示状态
- `chat/streaming-reply`: 聊天消息的发送与流式回复、帧协议、消息持久化、历史与上下文窗口
- `chat/llm-tools`: 模型的工具调用约定、当前开放的工具目录、轮数上限、模型提供方切换
- `chat/assistant-behavior`: 助手的行为规则、回复格式约定、偏好注入、习惯记忆、主动问候
- `planning/nightly-batch`: 每晚批量排期任务的时间、窗口、读写范围和失败处理
- `calendar/sync`: 把任务同步到手机系统日历的触发、窗口、幂等和回执
- `voice/input`: 语音输入、语音播报和相关权限与失败处理
- `legal/consent`: 用户协议与隐私政策的发布、版本、同意与重新同意
- `user/profile-settings`: 个人信息、偏好设置、账号删除
- `auth/session-guard`: 默认受保护的访问控制、公开路由豁免、用户数据隔离、令牌与账号状态
- `robot/control`: 底盘、机械臂、摄像头的接入约定（代码保留，当前不对模型开放）

### Modified Capabilities

（无。已有规格的行为没有变化。）

## Impact

- 只新增 OpenSpec 文档，不改任何运行代码、接口、数据库或部署。
- 归档后 `openspec/specs/` 从 12 项增加到 23 项。
- 配套动作（不属于本变更的规格内容）：把现有 12 个英文规格译成中文、写 `openspec/config.yaml` 的项目背景、删除旧文档、重写 `frontend/SETUP.md`。
