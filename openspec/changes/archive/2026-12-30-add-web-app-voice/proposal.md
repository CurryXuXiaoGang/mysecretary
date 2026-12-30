## Why

网页版还不能说话：手机上按住麦克风就能记事、回复能读出来，网页只能打字。域名拆分之后网页改用登录 Cookie，而语音接口只认手机的令牌，网页接不上。

这是分批计划第 4 批的前半（4A）。后半是网页充值（4B），要主人先和支付宝另签网页收款，所以语音先做。

## What Changes

- 网页的聊天框加麦克风（主页和任务详情页）：点一下开始说，文字边说边出现在输入框，再点一下结束，改好再发。不用一直按住。
- 网页聊天上方加朗读开关：默认关，只记在这个浏览器里，只用设备自带的声音。
- 后端的语音接口也接受网页的登录 Cookie，但只接受秘书自己的网页发起的连接。手机 App 的接法不变。
- 网页任务备注里的 `https://` 链接能点，和手机一致。

不做：网页充值、浏览器里到点提醒（后面各自一批）；不改手机 App；不改隐私政策（在 curryxu 仓库，见 design.md 的风险）。

## Capabilities

### New Capabilities
- `web/voice`：网页上的语音输入和朗读回复。

### Modified Capabilities
- `auth/session-guard`：语音握手可以用 Cookie，要校验来源。
- `voice/input`：「缺少令牌」的说法跟着改。
- `auth/test-account`：语音握手可以用地址参数进测试账户。
- `web/calendar`：任务备注里的链接能点。

## Impact

- 代码：`web/src/chat/` 和新的 `web/src/voice/`；`backend/src/voice/`、`session/`、`common/guards/`、`web-static.ts`。
- 接口：`/api/voice/transcribe` 多接受 Cookie 和 `?test=1`。`POST /chat/messages` 的 `inputType` 以前被校验丢掉、一律存成打字，这次真的存下来（手机说的也一样）。旧版 App 不受影响。
- 数据库、依赖、部署配置：不变。合并后自动部署后端和网页，不构建新的安装包，手机不用重装。
- 基线：改 `openspec/prd.md`（平台表的语音一行、能力地图）、`design.md`（网页布局，顺带删掉已经不存在的登录和协议页）、`arch.md`（Cookie 红线、网页模块）。
- 在 `fix-test-account-requests` 之后做。两个变更和其他未归档的变更没有改同一条要求，归档不用排队。
