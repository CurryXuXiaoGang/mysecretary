## Why

主人想让秘书把笔记记进自己的印象笔记。2027-01-02 核实过：国内版印象笔记现在有官方的个人令牌页（`https://app.yinxiang.com/third/skills-oauth/`，「印象笔记 SKILL」），会员登录后自己点「生成新 Token」就能拿到，不用申请、不用审核，随时能撤销，和有道云笔记「填自己的密钥」是同一种做法。

## What Changes

- 新增官方插件「印象笔记」（编号 `yinxiang-notes`，只接国内版）：用户填自己的 Skill Token，聊天里记、搜、看最近、读；插件页能写一条、看最近的笔记、选记到哪个笔记本。
- 名单 `yinxiang_notes.allowed_user_ids` 控制谁看得到，默认空（谁都看不到），能写 `"*"`。
- 网页（电脑、手机浏览器）和 App（Android、iPhone）用的是服务端给的同一套页面和连接界面，两端都能用，客户端代码不改。
- 笔记本只有一层，选择页点一下笔记本就选中（有道云笔记的选择页不变）。

**不做**

- 国际版 Evernote。开发者令牌页已经停发（官方文档：除非确有必要，不发开发者令牌）；现在只有官方 MCP（`mcp.evernote.com`，网页授权、仅付费账号、测试版），不是「填令牌」的做法，要另做一套授权流程。
- 旧的开发者令牌（`DeveloperToken.action`）和它的 EDAM 接口：有效期短、权限能删笔记，不用。
- 修改、删除笔记，剪藏网页，标签，附件。

## Capabilities

### New Capabilities

- `plugin/yinxiang-notes`: 印象笔记插件——谁看得到、怎么连接、能做什么、对方出错时怎么办。

### Modified Capabilities

- `plugin/chat`: 笔记插件的清单里加上印象笔记。

## Impact

- 后端：新增 `plugins/yinxiang-notes/`；笔记插件的共用部分加两个可选项（各家自己的叫法、单层笔记本）；使用统计清单、配置样例、部署手册。没有新表、没有迁移、没有新依赖。
- 新的第三方接收方：北京印象笔记科技有限公司（`app.yinxiang.com`）。隐私政策要先改（在 curryxu 仓库），政策上线前名单保持为空。
- `openspec/prd.md`（插件清单与第三方账号边界）、`openspec/arch.md`（对外依赖表）要跟着改；`design.md` 不改。
