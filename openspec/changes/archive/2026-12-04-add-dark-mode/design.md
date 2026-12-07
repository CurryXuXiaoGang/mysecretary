## Context

动机和范围见 proposal.md，外观行为见 specs/user/appearance/spec.md。现状（已核对代码）：

- 上一个变更（`refresh-ui-style`）已把所有页面的颜色收进 `frontend/lib/theme/app_theme.dart` 的 `AppColors`（`ThemeExtension`，目前只有 `light` 一个实例）；页面一律用 `context.colors` 取色，没有找到"页面里直接写浅色值"的地方。`context.colors` 在主题里没有挂 `AppColors` 时（测试里的裸 `MaterialApp`）退回浅色，这一点要保留。
- 全仓库搜索后，需要为深色单独处理的只有两处：`app_theme.dart` 里的顶栏状态栏图标（写死 `SystemUiOverlayStyle.dark`）和装配 `ThemeData` 时直接引用的 `AppColors.light`；以及 `legal_page.dart` 里 WebView 的白色背景。开关滑块原来固定是白色，深色下放在浅主色轨道上对比只有约 2.7，要改成选中时用 `onPrimary`（浅色下 `onPrimary` 本来就是白色，所以浅色不变）。
- 充值页余额卡和 `SnackBar` 用的是 `ink` / `onInk` / `onInkWeak` 这组"近黑块"颜色，浅色下是 `#0F1011`；深色下页面背景本身就是近黑，同样的值会和背景糊在一起，要单独给值。
- 协议页的内容是服务端下发的整段 HTML（JSON 的 `html` 字段，用 `loadHtmlString` 加载，JavaScript 关闭）。HTML 自带一段浅色样式：`body` 文字 `#333`、`h2` 下划线 `#eee`、表格边框 `#ddd`，没有行内样式，元素只有 `h1`、`p`、`strong`、`table`、`td`、`th`。内容存在服务端数据库里，改它要动后端种子和版本号。
- Android 的 `MainActivity` 已声明 `configChanges` 含 `uiMode`，系统切换深浅色不会重建 Activity，页面状态天然保留。Android 启动屏在深色下本来就跟随系统（`values-night` 和 `drawable-v21` 都用系统背景色），不会闪白；iOS 的启动屏是写死的白色。
- `ThemeData` 切换时 Flutter 会插值，但 `AppColors.lerp` 现在写成"过了一半整体跳变"，主题切换时这组颜色会突然变而不是渐变。

## Goals / Non-Goals

**Goals:**

- App 跟随系统深浅色，运行中切换立即生效，颜色平滑过渡。
- 深色下所有页面不出现整块白底，文字对比度满足规格里的 4.5:1。
- 浅色界面的外观和代码行为保持原样，不因为加深色而变化。

**Non-Goals:**

- 不做手动切换入口、不新增本地存储。
- 不改后端和协议文本；不动 iOS 启动屏和 Android 原生资源。
- 不引入新依赖，不改 `pubspec.yaml`。

## Decisions

### 1. 深色色值

沿用 Linear 深色风格：近黑背景，靠明度逐级抬亮来分层，细边框，一个强调色。中性色直接取 Linear 的值，其余按同样原则推导。

| 角色 | 浅色 | 深色 | 来源 |
|---|---|---|---|
| 页面背景 `background` | `#F7F8F8` | `#0F1011` | Linear Panel Dark |
| 卡片 `card` | `#FFFFFF` | `#191A1B` | Linear Level 3 Surface |
| 次级底 `subtle` | `#F3F4F5` | `#232427` | 推导：介于卡片和 Linear 次级表面 `#28282C` 之间 |
| 细边框 `border` | `#E6E6E6` | `#23252A` | Linear Border Primary |
| 加强边框 `borderStrong` | `#D0D6E0` | `#34343A` | Linear Border Secondary |
| 主文字 `textPrimary` | `#0F1011` | `#F7F8F8` | Linear Primary Text |
| 次文字 `textSecondary` | `#5B6068` | `#D0D6E0` | Linear Secondary Text |
| 弱文字 `textWeak` | `#6B7078` | `#8A8F98` | Linear Tertiary Text |
| 禁用 `disabled` | `#B4B8BF` | `#62666D` | Linear Quaternary Text |
| 主色 `primary` | `#4F6AF0` | `#8296F7` | 推导：同色相浅一档 |
| 主色上的文字 `onPrimary` | `#FFFFFF` | `#0F1011` | 推导 |
| 主色上的弱文字 `onPrimaryWeak` | 白 60% | 近黑 80% | 推导：用户气泡里的时间戳；浅色值就是原来的 60% 白，深色下近黑 70% 只有 4.17、80% 为 5.1，所以取 80% |
| 主色浅底 `primarySoft` | 主色 10% | 主色 16% | 深色底上要略浓才看得见 |
| 成功 / 警告 / 危险 | `#10B981` / `#F59E0B` / `#EF4444` | `#34D399` / `#FBBF24` / `#F87171` | 推导：同色相浅一档；对应的 Soft 底同样取 16% |
| 近黑块 `ink` | `#0F1011` | `#2A2C31` | 推导：抬亮一档的深灰，用于余额卡和提示条 |
| 近黑块上的文字 `onInk` / `onInkWeak` | 白 / 白 70% | `#F7F8F8` / 其 70% | |

深色下的对比度（按 WCAG 算出，背景 / 卡片 / 次级底三种底色）：

| 前景 | 对页面背景 | 对卡片 | 对次级底 |
|---|---|---|---|
| 主文字 | 17.9 | 16.4 | 14.6 |
| 次文字 | 13.0 | 11.9 | 10.6 |
| 弱文字 | 5.9 | 5.4 | 4.8 |
| 主色（文字、图标） | 6.9 | 6.4 | 5.7 |

另：主色按钮上的近黑文字对主色底为 6.9，用户气泡里的弱文字（`onPrimaryWeak` 叠在主色上）为 5.1；主色文字放在主色浅底（卡片上叠 16%）上为 4.9；成功、警告、危险文字放在各自的浅底上分别为 6.6、7.4、5.0；近黑块上的主文字为 13.1。均不低于规格要求的 4.5。

支付宝蓝（`#1677FF`）按钮上的文字、"支"字标和加载转圈是支付宝的品牌元素，不随主题变色，固定为白色（新增 `AppColors.onAlipayBlue` 常量）；否则深色下这些元素会跟着 `onPrimary` 变成近黑色。

放弃的方案：

- **深色下也用 `#4F6AF0`**：它放在卡片上做文字（链接、选中的导航项、时间标签）只有 3.9，达不到 4.5；单独加一个 `primaryText` 令牌又要把约 50 处 `c.primary` 逐个判断是填充还是文字。改用"主色整体浅一档、`onPrimary` 变近黑"（Material 3 深色的惯用做法），代码里所有主色上的文字本来就取 `c.onPrimary`，不用改任何调用点。
- **纯黑 `#000000` 背景**：OLED 上拖影明显，和浅色界面的层次感也对不上；采用 `#0F1011`。
- **余额卡在深色下改成主色浓色块**：会和"只有主色按钮和选中状态用主色"的规则冲突，仍用中性抬亮色。

### 2. 主题装配：一份代码出两套 `ThemeData`

把 `AppTheme.light` 现在的装配代码抽成一个私有方法，参数是 `AppColors` 和 `Brightness`；`AppTheme.light` 和新增的 `AppTheme.dark` 各调用一次。差异只有四处：`ColorScheme.light` / `ColorScheme.dark`、文字主题的基础（`ThemeData(brightness: ...)`）、顶栏状态栏图标（`SystemUiOverlayStyle.dark` / `.light`，状态栏透明不变）、挂在 `extensions` 里的 `AppColors` 实例。其余组件主题（按钮、输入框、开关、弹窗、底部弹层、`SnackBar`、导航栏）都已经只读 `AppColors`，不用改。

`AppColors.light` 保持原值不变，`context.colors` 的"没挂主题时退回浅色"保持不变。

放弃的方案：复制一份 `dark` getter 整体改色——约 140 行重复，以后加一个组件主题要改两遍。

### 3. 跟随系统，不做手动开关

`MaterialApp` 增加 `darkTheme: AppTheme.dark`，`themeMode` 用 `ThemeMode.system`（即默认值，显式写出以表明意图）。不新增设置项、不保存任何偏好。

放弃的方案：在"我的"页加"跟随系统 / 浅色 / 深色"三选一。需要新增界面和本地保存，不属于样式改动，而且用户目前只要"跟随系统"；留作以后单独的变更，加上它不需要改本次的任何设计。

### 4. 颜色平滑过渡

`AppColors.lerp` 改成逐字段 `Color.lerp`，`copyWith` 保持返回自身（本类不需要局部覆盖）。`MaterialApp` 切换主题时默认有约 200ms 的插值动画，这样系统外观切换时卡片、文字、边框是渐变而不是突变。

### 5. 协议页：客户端追加覆盖样式

- 浅色：完全不变（白色 WebView 背景，原样加载服务端 HTML）。
- 深色：WebView 背景设为 `c.background`；加载前在 HTML 的 `</head>` 前（没有 `</head>` 就放在最前面）插入一段 `<style>`，把 `html, body` 的背景和文字、`h2` 下划线、`td/th` 边框、链接颜色改成当前主题的颜色，并加 `!important` 压过服务端自带样式。
- 页面里缓存第一次取到的 HTML；系统外观变化时（`didChangeDependencies` 里发现亮度变了）不重新请求网络，而是用缓存重新按当前外观拼装并加载，同时更新 WebView 背景色。
- 拼装逻辑写成一个不依赖界面的纯函数，方便单元测试。

放弃的方案：

- **深色下仍显示白色页面**：违反规格里"不出现整块白底"。
- **改服务端 HTML，用 `prefers-color-scheme`**：要动后端种子和版本号；而且 Android 的 WebView 不会跟随 App 主题，系统深色设置不一定传得进去；协议文本每次改版还要同步维护两套样式。
- **WebView 的强制深色 API（如 `setForceDark`）**：`webview_flutter` 没有跨平台暴露，需要平台代码；算法变暗的颜色也不可控。

### 6. 测试和验证

- 新增 `frontend/test/theme_mode_test.dart`：
  - 系统为浅色 / 深色时，`MaterialApp` 分别使用浅色 / 深色主题（通过测试用的平台亮度设置模拟）；
  - 运行中把平台亮度从浅切深，页面不重建状态（用一个带输入框的页面验证文字保留）；
  - 深色色值的对比度：按上面表格里的配对逐项断言不低于 4.5；
  - `AppColors.lerp` 在 0、0.5、1 处取值正确；
  - 协议页的 HTML 拼装函数：深色插入覆盖样式且位置正确（有 / 没有 `</head>` 两种），浅色原样返回。
- 现有 93 个测试保持通过，它们用的是裸 `MaterialApp`，走浅色退回逻辑。
- 目视验证：沿用上一个变更的做法，用临时的截图测试把各页面在深色下渲染成图查看，用完删除；最后交给用户在手机上看（把手机系统切到深色模式）。

## Risks / Trade-offs

- [深色下卡片对页面背景的明度对比只有约 1.09，分层主要靠 1px 细边框和相邻明度差] → 这是深色界面的常态；如果真机上觉得层次太平，只调 `card`、`subtle`、`border` 三个值。
- [主色在深色下变浅，品牌感和浅色下的 `#4F6AF0` 有差异] → 同色相浅一档，只改 `AppColors.dark.primary` 一个值即可调整。
- [余额卡改为抬亮深灰后不再是"页面唯一的深色块"，焦点感弱于浅色下] → 可接受；若不满意可单独给深色下的 `ink` 加一圈细边框或换成偏蓝的深灰。
- [协议页覆盖样式依赖服务端 HTML 的结构；以后协议改成带行内颜色的 HTML 会覆盖不全] → 覆盖规则对常用标签统一加 `!important`；协议改版时在验证清单里加一项深色下的目测。
- [iOS 深色下启动瞬间会闪白] → 本次不处理（用户当前只用 Android），已写入 proposal 的"不做什么"。
- [底部系统导航栏的图标颜色不在 App 控制范围内，Android 15 以上由系统按边到边规则处理] → 真机上看一眼；若异常再单独处理。
- [日期、时间选择器和弹窗依赖 `ColorScheme.dark`] → 设置页的时间选择器、各类弹窗在深色下逐个目测。

## Migration Plan

没有数据迁移，不动后端、部署和接口。验证方式：`flutter analyze`、`flutter test` 与基线一致，再用 `flutter run --release` 装到手机，手机系统切到深色模式查看。改动全部留在工作区、不提交；想放弃时按文件回退即可。

提交前补两件事：`openspec/config.yaml` 里"界面"一行补上深色模式（背景色值和圆角那句已经因为上一个变更需要改）；检查根目录 `README.md` 和 `docs/` 有没有写到界面外观。本变更建立在 `refresh-ui-style` 的成果之上，两者的改动都还在工作区，提交时先提交 `refresh-ui-style` 再提交本变更，或者合在一起提交。

## Open Questions

- 要不要在"我的"页提供手动的"跟随系统 / 浅色 / 深色"开关：先不做，不影响本变更的任务拆分。
- 深色下的主色、卡片和边框的具体色值：先按上表实现，用户在手机上看过后再微调，只改 `AppColors.dark`。
