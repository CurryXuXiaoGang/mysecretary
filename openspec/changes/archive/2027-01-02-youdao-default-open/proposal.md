## Why

有道云笔记是官方插件，用户填自己的密钥、只连自己的账号。现在要按账户编号开名单才看得到，主人定了现在就让它默认开放。

## What Changes

- 配了 `plugins.token_keys`，有道云笔记就对所有账户开放：看得到、能装、能连自己的密钥。
- `youdao_notes.allowed_user_ids` 不再读，换成总开关 `youdao_notes.enabled`：不写就是开，只有写成 `true`（或不写值）算开，别的值都算关。关掉后和原来名单为空一样，已存密钥的人照样能断开。
- 印象笔记、飞书笔记仍按名单，行为不变。
- 网页（电脑、手机浏览器）和手机（Android、iPhone）都从后端取插件列表，不用改、不用发新版。

## 不做什么

- 不改存什么、发给谁、统计事件；不加迁移；不改任何界面。

## Capabilities

### Modified Capabilities
- `plugin/youdao-notes`: 可见范围从名单改成默认开放加总开关。

## Impact

- 后端 `plugins.module.ts`、`personal-notes/notes.config.ts`。
- `config.example.yaml`、`deploy/README.md`、`docs/configuration.md`。
- 改 `openspec/prd.md`（有道的开放范围）和 `arch.md`（外部服务表里有道那一行）；`design.md`（界面规范）不改。
