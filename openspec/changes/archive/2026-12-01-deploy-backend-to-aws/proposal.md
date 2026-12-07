## Why

后端目前只能跑在本机或树莓派上：手机 App 要么靠 USB 的 `adb reverse`，要么靠一条已经离线的 ngrok 隧道才连得上，离开电脑就不能用。需要一个稳定、带 HTTPS 的云端后端。AWS 账号里域名 `curryxu.com` 和托管区已经就绪、默认 VPC 是空的，所以直接在 AWS 上部署，并且全部用**可重复运行的脚本**完成，不靠手点控制台。

## What Changes

- 新增 `deploy/` 目录：两个 CloudFormation 模板（`base` 有状态、`app` 常变）、bash 部署脚本、Dockerfile
- 后端容器化：`linux/arm64` 镜像，推到 ECR，在 ECS Fargate 上以单任务运行
- 域名 `mysecretary.curryxu.com`：ALB 终止 HTTPS（ACM 证书用 DNS 验证，由模板自动写记录），80 端口跳转到 443
- 数据库用 RDS PostgreSQL（非公网，只放行 ECS 任务的安全组）；**不建 Redis**（后端代码里没有任何引用）
- 邮件走 SES：`curryxu.com` 域名身份 + DKIM + DMARC；脚本在部署时提交生产权限申请（网站地址填 GitHub 主页）
- 配置与密钥放 Secrets Manager，容器启动时渲染出 `config.yaml`，**不改**应用现有的配置加载方式
- 后端小改动：新增无需登录的 `GET /health`；**暂时注释掉机器人相关接线**——`ChatModule` 对 `RobotModule` / `ArmModule` / `CameraModule` 的引用，以及 `LlmService` 里三个服务的注入和 `control_robot` / `control_arm` / `capture_image` 三个工具；把 `zeromq` 从 `dependencies` 移到 `devDependencies`，云端镜像不再需要这个原生模块。`robot/`、`arm/`、`camera/` 源码保留，机器人今后放到单独的容器里（另起变更）
- 云端运行配置：`app.env=production`（`synchronize` 关闭）、`app.mode=dev_test`（充值直接到账）、`llm.provider=deepseek`、`email.provider=ses`、`TZ=Asia/Shanghai`
- 运维脚本：初始化数据库、查看已注册用户、执行任意 SQL 文件、带确认的销毁（保留数据库最终快照）
- 费用保护：月度预算告警；CloudWatch 日志只保留 14 天

## Capabilities

### New Capabilities

- `ops/health-check`: 供负载均衡器和部署流程使用的存活检查接口
- `chat/robot-tools`: 后端不再向大模型提供机器人、机械臂、摄像头三个工具，也不在启动时依赖机器人相关的原生库
- `deploy/aws-hosting`: 部署完成后的云端系统必须具备的行为（HTTPS 域名、网络隔离、配置与密钥、真实发信、滚动发布与回滚）
- `deploy/deploy-scripts`: 部署脚本的行为（幂等、前置检查、一次性步骤只执行一次、销毁保护、管理工具）

### Modified Capabilities

无。`auth/*` 的邮件验证码行为不变，只是云端把 `email.provider` 配成 `ses`。

## Impact

- **后端代码**：新增 `health` 控制器并注册；`chat/chat.module.ts` 和 `chat/llm.service.ts` 注释掉机器人相关接线与三个工具；`package.json` 里 `zeromq` 移到 `devDependencies`；相关单元测试同步调整
- **新增文件**：`deploy/cfn/base.yaml`、`deploy/cfn/app.yaml`、`deploy/*.sh`、`backend/Dockerfile`、`backend/.dockerignore`、容器入口脚本（渲染配置）、数据库初始化脚本
- **AWS 资源**（`ap-southeast-1`，默认 VPC）：ECR、安全组、RDS、Secrets Manager、ACM、ALB、Route53 记录、SES 身份、ECS 集群与服务、IAM 角色、日志组、Budgets
- **费用**：约 71 美元/月（ALB、Fargate、RDS 为主，另有公网 IPv4 地址费约 11 美元），没有 NAT 网关和 Redis；明细见 design D10
- **外部前置条件（不属于代码）**：Docker Desktop 在运行；AWS CLI 升级到 v2（现在是 1.32）；SES 生产权限由 AWS 审批，通常要等一两天，期间沙盒下只能发给已验证的邮箱；DeepSeek 的 API key
- **已知并接受的风险**：注册不设限加充值直接到账，意味着任何人注册后可无限充点，额度上限只有 DeepSeek 账户的限额，由你自己查看注册用户

## Non-goals

- 机器人、摄像头上云（需要让云端连到家里的树莓派，单独另起变更）；在机器人拆到单独容器之前，从这份代码构建的后端**不再具备控制机器人的能力**（树莓派上已经部署的旧版本不受影响，直到你重新部署它）
- 注册白名单或邀请机制
- CI/CD（GitHub Actions 等）、多环境（staging）、CloudFront、WAF、数据库多可用区
- 手机 App 的 release 包构建与分发
- 把开发库里的数据迁到 RDS（云端从空库开始）
- 更新隐私政策里关于存储位置的描述
