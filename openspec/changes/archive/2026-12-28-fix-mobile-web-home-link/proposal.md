## Why

add-web-home-link 只在电脑上加了回 curryxu.com 主页的链接：当时顶栏写网址在手机上放不下，主人定了手机不加。2026-12-28 主人反馈手机浏览器里也要能回主页。

## What Changes

- 窄屏（视口窄于 900 像素）主页的顶栏加一个小房子图标，在「插件」左边，点了在当前标签页打开 curryxu.com。
- 电脑上不变，还是写着「curryxu.com」的文字链接。

不做：不改手机 App（它是单独的 Flutter 代码，这次不动 `frontend/`）；其他子页不加；不改 curryxu.com 和博客。

放哪里是主人 2026-12-28 选的（顶栏图标）。

## Capabilities

### New Capabilities

无

### Modified Capabilities
- `web/access`：回 curryxu.com 主页的入口从只有电脑有，改成手机浏览器也有。

## Impact

- 代码：`web/src/pages/Home.tsx`、`web/src/theme.css`。
- 接口、数据库、依赖、部署配置：不变。合并后自动部署网页。
- 基线：`openspec/design.md` 3b 跟着改；`prd.md`、`arch.md` 不变。
- 归档顺序：这次改的要求是 add-web-home-link 加的，要先归档它，再归档本变更。
