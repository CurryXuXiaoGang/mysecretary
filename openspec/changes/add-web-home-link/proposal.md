## Why

三个站拆开之后，从 curryxu.com 能点进我的秘书，进来以后却没有回去的入口，只能改地址或按后退。2026-12-27 主人提出，希望网页版有一个合适的地方回到主页；看过电脑和手机两处的效果后定下：只在电脑上加，手机不加。

## What Changes

- 宽屏主页的顶栏加「curryxu.com」链接，在「插件」左边，在当前标签页打开，和从主页点进秘书时一样。

不做：手机浏览器里不加（主人定的）；不改手机 App；不改 curryxu.com 和博客。

## Capabilities

### New Capabilities

无

### Modified Capabilities
- `web/access`：电脑上要有回 curryxu.com 主页的入口。

## Impact

- 代码：`web/src/pages/Home.tsx`、`web/src/theme.css`。
- 接口、数据库、依赖、部署配置：不变。合并后自动部署网页，手机不用重装。
- 基线：`openspec/design.md` 3b 写着主页顶栏有什么，跟着改；`prd.md`、`arch.md` 不变。
