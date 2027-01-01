## Why

主人希望把有道云笔记给其他用户用：他们填自己的 API Key，连自己的有道账号。现在名单只认用户编号，没法对所有人开放。

## What Changes

- `youdao_notes.allowed_user_ids` 里写 `"*"` 就对所有人可见，写法和插件市场、自建插件、外部服务的名单一致。名单为空、没配 `plugins.token_keys` 时照旧谁都看不到。
- 取密钥的步骤改给不熟悉的人看：先说要绑手机号，说清用同一个号登录、最后点哪个按钮（中英文）。
- 存什么、发给谁不变。什么时候开由主人改线上配置决定。

## 不做什么

- 不走插件市场上架；飞书笔记的名单不动；手机不改（步骤由后端下发）。

## Capabilities

### Modified Capabilities
- `plugin/youdao-notes`: 名单支持 `"*"`；取密钥的步骤。

## Impact

- 后端 `notes.provider.ts`、`youdao.plugin.ts`；`config.example.yaml`、`docs/configuration.md`、`deploy/README.md`、`openspec/prd.md`。没有迁移；design.md、arch.md（项目级）不改。
