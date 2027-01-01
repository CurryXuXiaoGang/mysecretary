## Why

curryxu主页 起草隐私政策时要求：用户填令牌的地方要先知道撤销的后果。印象笔记授权页只能「撤销全部历史 Token」，撤一次会连别的工具一起断开。

## What Changes

- 取令牌的步骤末尾加一句（中英文）：撤销要在生成它的网页上操作，会让以前生成的全部令牌失效，别的工具在用的也会断开。
- 步骤由服务端下发，网页（电脑、手机浏览器）和 App（Android、iPhone）都会显示，客户端不改。

**不做**：插件里不加撤销按钮；已连接后的页面不改。

## Capabilities

### New Capabilities

### Modified Capabilities

- `plugin/yinxiang-notes`: 取令牌的步骤要说明撤销的后果。

## Impact

只改后端一句文案。`openspec/prd.md`、`design.md`、`arch.md` 不改。
