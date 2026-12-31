# 界面设计基线

> 范围：App 和网页版的界面设计规范和约定，只写已对照代码核实的现状。
> 与规格的分工：每项界面行为的具体要求在 `openspec/specs/`（见文末索引），本文管设计原则、令牌和页面结构；**令牌值以本文为准**（规格里写的「具体色值见设计文档」指这里），`frontend/lib/theme/app_theme.dart` 是它的实现，两者不一致就是缺陷。
> 总览见 [prd.md](prd.md)，技术架构见 [arch.md](arch.md)。

## 1. 设计原则

- **一个强调色，其余是灰阶。** 主色只用于主按钮、选中状态、开关、链接、用户气泡和关键数字；图标和装饰默认用次文字色；状态色只用于表示状态（来源：归档变更 `refresh-ui-style` 决策 5）。
- **层次靠 1px 细边框，不靠阴影和渐变。** 卡片、输入框、分割线都用 `border`；主题里卡片、弹窗、底部弹层、按钮、导航栏的 elevation 都是 0（`app_theme.dart` 的 `cardTheme`、`dialogTheme`、`bottomSheetTheme`、`navigationBarTheme`）。`frontend/lib` 里没有 `Gradient`、`BoxShadow` 的使用。
- **不让 Material 3 自己着色。** 不用 `fromSeed`，`ColorScheme` 全部显式指定，`surfaceTint` 一律透明（`app_theme.dart` 的 `_build`）。
- **样式集中，页面不写裸色值。** 颜色用 `context.colors`、字号用 `AppText`、圆角用 `AppRadius`。现存的例外都是内容或品牌色：支付宝蓝（`pages/billing/billing_page.dart`，网页是 `web/src/theme.css` 的 `--alipay`）、协议页 WebView 的浅色白底（`pages/legal/legal_page.dart`），以及若干 `Colors.transparent`。
- **跟随手机系统的深浅色，没有手动开关。** `themeMode` 固定为 `ThemeMode.system`（`main.dart`），整个 `frontend/lib` 里没有别的 `ThemeMode` 用法。深色规则见 `user/appearance`。
- **字体用平台默认，不打包字体**（`pubspec.yaml` 没有 `fonts` 配置）。
- **新增页面先对照现有页面保持一致。**

## 2. 令牌

`openspec/mockup-template.html` 里的 CSS 变量是这一节令牌的拷贝，用来画 HTML 原型；改令牌时一起改。

### 颜色

来源：`app_theme.dart` 的 `AppColors`（`light`、`dark` 两个实例，由脚本提取）。浅色、深色各一套，页面通过 `context.colors.<角色>` 取值。带透明度的色值是 ARGB 里的透明度。

| 角色 | 用途 | 浅色 | 深色 |
|---|---|---|---|
| `background` | 页面底色 | `#F7F8F8` | `#0F1011` |
| `card` | 卡片、输入框、弹窗、底部导航的底色 | `#FFFFFF` | `#191A1B` |
| `subtle` | 次级底：禁用的输入框、气泡里的任务卡片 | `#F3F4F5` | `#232427` |
| `border` | 卡片、输入框、分割线的 1px 边框 | `#E6E6E6` | `#23252A` |
| `borderStrong` | 更深一档的边框（`ColorScheme.outline`） | `#D0D6E0` | `#34343A` |
| `textPrimary` | 正文和标题 | `#0F1011` | `#F7F8F8` |
| `textSecondary` | 副标题、说明、默认图标 | `#5B6068` | `#D0D6E0` |
| `textWeak` | 时间戳、占位符、未选中的导航项 | `#6B7078` | `#8A8F98` |
| `disabled` | 禁用态的文字和图标 | `#B4B8BF` | `#62666D` |
| `primary` | 主色：主按钮、选中状态、开关、链接、用户气泡、关键数字 | `#4F6AF0` | `#8296F7` |
| `onPrimary` | 主色底上的文字和图标 | `#FFFFFF` | `#0F1011` |
| `onPrimaryWeak` | 主色底上的弱文字（如用户气泡里的时间戳） | `#FFFFFF` 透明度 60% | `#0F1011` 透明度 80% |
| `primarySoft` | 主色淡底 | `#4F6AF0` 透明度 10% | `#8296F7` 透明度 16% |
| `success` | 完成、成功 | `#10B981` | `#34D399` |
| `successSoft` | 成功状态的淡底 | `#10B981` 透明度 10% | `#34D399` 透明度 16% |
| `warning` | 警告（如问候气泡的图标） | `#F59E0B` | `#FBBF24` |
| `warningSoft` | 警告淡底（如余额不足横幅） | `#F59E0B` 透明度 10% | `#FBBF24` 透明度 16% |
| `danger` | 危险、错误、删除、取消录音 | `#EF4444` | `#F87171` |
| `dangerSoft` | 危险操作的淡底 | `#EF4444` 透明度 10% | `#F87171` 透明度 16% |
| `ink` | 近黑实心面板（提示条、充值页余额卡） | `#0F1011` | `#2A2C31` |
| `onInk` | `ink` 上的文字 | `#FFFFFF` | `#F7F8F8` |
| `onInkWeak` | `ink` 上的弱文字 | `#FFFFFF` 透明度 70% | `#F7F8F8` 透明度 70% |

品牌色（不随深浅色变化）：支付宝蓝 `alipayBlue` `#1677FF`，其上文字 `onAlipayBlue` `#FFFFFF`，只用于充值页的支付宝入口。

### 字号

来源：`AppText`（字重和行高随字号一起定，不带颜色，颜色在使用处由 `context.colors` 补上）。

| 样式 | 字号 | 字重 | 行高 | 用途 |
|---|---|---|---|---|
| `display` | 32 | w600 | 1.2 | 登录、注册、找回密码页的大标题 |
| `title` | 20 | w600 | 1.3 | 页面内的标题 |
| `heading` | 17 | w600 | 1.3 | 顶栏、弹窗和卡片的标题 |
| `body` | 15 | w400 | 1.5 | 正文、列表主文字、弹窗内容 |
| `bodyStrong` | 15 | w600 | 1.5 | 按钮文字和需要强调的正文 |
| `caption` | 13 | w400 | 1.5 | 副标题、说明 |
| `captionStrong` | 13 | w600 | 1.5 | 小号的加粗标签 |
| `micro` | 11 | w500 | 1.4 | 底部导航标签、小徽标 |

### 圆角

来源：`AppRadius`。

| 档位 | 圆角 | 用途 |
|---|---|---|
| `sm` | 8 | 气泡里的任务卡片 |
| `md` | 12 | 卡片、按钮、输入框 |
| `lg` | 20 | 弹窗、底部弹层的顶部 |
| `full` | 999 | 胶囊和圆形元素 |

## 3. 导航与页面

底部三个标签（`widgets/main_scaffold.dart`，顶部有一条 1px `border`，选中项用主色、未选中用 `textWeak`，没有胶囊高亮）：

| 顺序 | 标签 | 图标（未选中 / 选中） | 路由 |
|---|---|---|---|
| 1 | 聊天 | `chat_outlined` / `chat` | `/chat`（默认初始页） |
| 2 | 日历 | `calendar_month_outlined` / `calendar_month` | `/calendar` |
| 3 | 我的 | `person_outline` / `person` | `/settings` |

路由守卫（`main.dart`）：未登录只能打开登录、注册、找回密码和两份协议，别的都回 `/login`；打开 App 时没连上、本机的登录还在的，停在 `/offline`，连上以后进聊天页，点通知打开的接着打开那条任务或那个提问；已登录但本机同意的协议版本和已知最新版本不同，跳 `/legal/reconfirm`。另外，新用户注册或登录成功后由登录页和注册页直接跳到 `/onboarding`（不是守卫规则）。

测试模式下（`user/test-account-mode`），所有登录后的页面顶部有一条常驻横条（`widgets/test_mode_banner.dart`，放在 `MaterialApp.router` 的 `builder` 里，所以 `ShellRoute` 之外的二级页也有），颜色用 `warningSoft`、`warning`、`textPrimary`、`primary`，不新增令牌。

路由全部在 `main.dart` 的路由表里，逐条列出：

| 路由 | 页面 | 从哪里进入 | 用途 |
|---|---|---|---|
| `/login` | 登录页 | 未登录时的默认落点；退出登录后 | 邮箱和密码登录（开了两步验证的账号再输一次 6 位验证码），右上角切换语言 |
| `/register` | 注册页 | 登录页的「注册账号」 | 邮箱验证码、昵称、密码注册 |
| `/forgot-password` | 重置密码页 | 登录页的「忘记密码」 | 邮箱验证码重置密码 |
| `/offline` | 连不上页 | 打开 App 时没连上，本机的登录还在 | 写明原因和登录还在，点「重试」或切回 App 时再连；用着用着断网不到这里（从测试账户切回时没连上的例外） |
| `/onboarding` | 基础设置（引导） | 新用户登录或注册成功后 | 依次设置时区、问候时间、睡眠和工作时段、日历同步权限、任务提醒 |
| `/chat` | 聊天页 | 标签 1；App 的默认初始页 | 和秘书对话、管理任务；余额不足时显示横幅 |
| `/calendar` | 日历页 | 标签 2 | 月视图打点、查看、勾选完成和向左滑动删除日级任务；底部常驻内嵌聊天框（输入条 + 向上展开面板，带页面上下文） |
| `/settings` | 「我的」页 | 标签 3 | 个人资料、点数入口、复盘入口、秘书设置、插件分区、语言、使用数据统计开关（副标题写明记什么、不记什么）、关于、反馈、协议、退出和注销；名单内的用户有「切换到测试账户」，测试模式下换成「切回我的账户」「清空测试数据」，没有退出和注销，也没有系统日历权限、任务提醒和使用数据统计三行 |
| `/billing` | 充值页 | 「我的」页；聊天页余额不足横幅；复盘页写建议时点数不够 | 余额、套餐充值、订单与退款 |
| `/review` | 复盘页 | 「我的」页「日程」分组 | 按月看安排和打勾了多少、这个月到期的目标和结果、各时段的打勾情况、延期最多的任务、秘书的建议；可以翻月，点一个目标或者一条延期的任务进详情；底部常驻内嵌聊天框（带正在看的月份） |
| `/task/:id` | 任务详情页 | 日历页的任务行；任务到点通知 | 查看任务和它的上级链；日级任务可勾选完成和点按钮删除（AppBar 右侧）；底部常驻内嵌聊天框（输入条 + 向上展开面板，带任务编号上下文） |
| `/ask/:id` | 提问页 | 点开插件的到点提醒 | 和聊天页同一段对话，最下面是插件在问的那句，回一句就行；返回到点开之前的那一页（App 原来没在运行的，到聊天页） |
| `/about` | 关于页 | 「我的」页 | 产品介绍和联系方式 |
| `/feedback` | 意见反馈页 | 「我的」页 | 提交意见反馈 |
| `/legal/terms` | 用户协议页 | 「我的」页；登录和注册页的协议链接 | WebView 展示服务端下发的协议 |
| `/legal/privacy` | 隐私政策页 | 同上 | WebView 展示服务端下发的隐私政策 |
| `/legal/reconfirm` | 协议更新确认页 | 路由守卫自动跳转 | 协议版本变化后必须重新确认才能继续使用 |
| `/plugins` | 插件列表页 | 聊天页插件抽屉的「全部插件」 | 官方插件目录 |
| `/plugins/:id` | 插件详情页 | 插件列表；插件页里的 `app:open_detail` 动作；聊天里的插件卡片 | 登记表（数据存在哪、能做什么、碰不到什么）、安装和卸载；设了到点提醒的，能只在这台手机关掉；自建的练习计划有"开始练"，点了回到聊天、把开始那句话写进输入框 |
| `/plugins/new` | 新建插件页 | 插件列表页右上角"新建插件"按钮（`canCreate` 为真时显示） | 第一步选用途（记东西、每天给我一条、帮我写东西、先存着回头再安排、到点叫我、按周练习），之后只问这一类要的几步，每一步当场检查；最后一步按用户会遇到的场合画出建好以后的样子，可以进"更多设置"改全部选项；保存后自动安装，进详情页 |
| `/plugins/:id/edit` | 编辑插件页 | 自建插件详情页的"编辑"按钮（`canCreate` 为真时显示） | 同上，内容预填：认得出是哪类用途就从那一类的第 2 步开始，认不出直接打开"更多设置"；有记录的几项不能删、不能改类型，选项只能加 |
| `/plugin/:id` | 通用插件页 | 插件抽屉里已安装的插件；插件详情页；聊天里的插件卡片 | 按插件返回的页面说明书画出插件的页面，按钮点击回传给插件 |
| `/settings/plugins` | 管理插件页 | 插件抽屉的「管理插件」；「我的」页的插件分区 | 查看已安装的插件并卸载 |

## 3b. 网页布局

网页版（`web/`）沿用第 2 节令牌，用原生 CSS 变量实现（`web/src/theme.css`，只定义用到的角色），深浅色跟随系统。

- **主页 `/`**：顶栏是秘书头像和秘书名、右侧「插件」和昵称（点击进设置页），「插件」左边还有回主站的入口：宽屏是文字「curryxu.com」，窄屏放不下网址、是小房子图标（都在当前标签页打开）；聊天里两边气泡带头像。视口宽度不小于 900 像素时左日历（月历加当天任务）右聊天；更窄时分「聊天」「日历」两个标签（`web/src/pages/Home.tsx`）。
- **内嵌聊天**：宽屏主页的聊天带选中日期的页面上下文；任务详情页 `/task/:id` 下方是带任务编号的聊天框。窄屏的「日历」标签底部是带选中日期的聊天框：平时只有输入框和一个展开的小箭头，发送后在上方展开，占内容区的一半（`web/src/chat/InlineChat.tsx`）。复盘页 `/review` 底部也是这个聊天框，带正在看的月份，电脑宽度和手机宽度都有。直接打开任务详情、复盘页不加主动问候和每日卡片。
- **日历**：今天没被选中时是 `primarySoft` 底、`primary` 字，选中的那天是 `primary` 底；圆点 1 到 3 个，和手机一样。勾选圈 24 像素：过了点没打勾是 `warning`，正在做是 `primary`，还没开始是 `textWeak`，打了勾是 `success`；过了点的再写「未确认」，不只靠颜色（`web/src/calendar/`）。
- **输入框**：随内容长到 4 行，再多在框里滚动。有键盘的设备 Enter 发送、Shift+Enter 换行；只有触屏的设备 Enter 换行，点「发送」才发，点了键盘不收起来（`web/src/chat/Composer.tsx`）。触屏上所有输入框的字是 16 像素，比别处大一号：再小 iPhone 一点就把整页放大。
- **人回来就重取**：切回标签页、换回浏览器，或者 15 秒没碰过又动了一下，看得到的内容都重取一次，旧内容留着、不闪；插件自己的页面除外。主页上再看一遍该不该问候、出每日卡片（`web/src/comeback.ts`）。
- **删除日级任务**：当天任务行和详情页顶栏各有「删除」按钮，没有左滑手势。
- **充值 `/billing`**：入口是点数不足的横幅、设置页的余额那一行，和复盘页写建议时点数不够的提示。内容和顺序照手机的充值页，单列，付款按钮固定在底部，说明写在按钮上方。点了在同一个标签页打开支付宝；回来以后页面上方写到没到账，不盖遮罩、不弹提示条（`web/src/pages/Billing.tsx`、`web/src/billing/`）。
- **账号页面**：`/settings`（设置，退出在这里；「使用数据统计」开关和语言在同一组，测试账户下不显示；设置页的开关都是同一种滑动样式）、`/onboarding`（注册后的两步引导：问候时间、睡眠和工作时段）、`/feedback`、`/about`、`/review`（按月复盘，入口在设置页点数下面，见第 4d 节）（`web/src/pages/`）。预置头像和手机端是同一套（`web/src/avatar.tsx`）。
- **测试模式**：登录后的页面顶部有常驻横条，带「切回我的账户」（`web/src/TestBanner.tsx`）。
- **复制**：消息、插件卡片、插件页的文字和提示条、任务备注旁有复制按钮（`web/src/copy.tsx`）；标明能复制的文字下方一直显示「复制」。
- **插件**：入口是主页顶栏和设置页的「插件」。`/plugins` 是列表，分「已安装」和「还没安装」，已安装的点开进插件页、「管理」进详情；`/plugins/<编号>` 是详情，装卸、连接和断开账号、删除自建插件，操作按钮在「数据存在哪」「它会」「它碰不到」之后；`/plugin/<编号>` 是插件页，没安装时转到详情页（`web/src/pages/`）。授权在当前标签页打开第三方页面。
- **新建、编辑自己的插件**：`canCreate` 为真时，列表右上角有「新建插件」（`/plugins/new`），自己建的详情里有「编辑」（`/plugins/<编号>/edit`），点「需要修改」的也进编辑，右上角能删。步骤、每一步的检查、代填和文字照手机搬（`web/src/builder/`，见第 5 节）；网页自己的：浏览器的后退等于「上一步」，改过没保存的离开前先问，没保存的留在这个标签页里（`sessionStorage` 的 `pluginDraft:<用户编号>:<插件编号或 new>`），刷新、去登录再回来接着填；设提醒的那一步写明手机会响，再写这台电脑响不响，没打开的带「去设置」。
- **插件卡片**：聊天气泡里显示插件名、内容和「打开插件」，和插件页用同一套积木组件（`web/src/plugins/PluginCard.tsx`、`Blocks.tsx`）。
- **每日卡片**：打开主页时在问候之后显示，每个浏览器每个账户每天一次，记在 `localStorage` 的 `dailyCards:<用户编号>`（`web/src/plugins/daily.ts`）。
- **语音**：输入框左边是麦克风，点一下开始、再点一下结束，不用按住；录音时上方一行是秒数和「取消」，麦克风变成实心的「说完了」，输入框只读、文字实时出现，「发送」不可用；说完留在框里改好再发。用不了时在原来「内容太长」的位置说明原因（`web/src/voice/`、`chat/Composer.tsx`）。聊天上方右侧是「朗读」开关，默认关，记在 `localStorage` 的 `readAloud`，和手机的「语音播报」无关；只用设备自带的声音。
- **到点提醒**：设置页「语言」下面一组是「在这台电脑上提醒我」，默认关，记在 `localStorage` 的 `remindHere`；手机浏览器里、不能弹通知的浏览器里没有这一组，测试账户里换成「测试账户不发通知」；浏览器没让弹时，说明换成 `warning` 字，写去哪里允许；打开过、后来被关掉的，开关也换成 `warning` 色。弹的是系统通知：任务只有标题，插件是插件名和那句话。点了在当前标签页打开任务详情，或者提问页 `/ask/:id`：和主页同一段对话，插件在问的那句画在最下面，回过就不再问（离开再返回、刷新都算回过，下一次提醒照样问），插件没有了时顶上一条 `subtle` 底的说明（`web/src/reminders/`、`pages/Ask.tsx`）。
- **任务备注**：`https://` 开头的地址能点，在新标签页打开，到空白或中文标点为止，和手机一样（`web/src/calendar/NotesText.tsx`）。

## 4. 聊天界面约定

- **任务卡片**：助手回复里以 `·` 开头的行渲染成任务卡片，`· 任务名 · 时间` 用第二个 `·` 拆开标题和时间（`pages/chat/widgets/message_bubble.dart`）。这是前后端的共同约定，后端提示词里的回复格式规则见 `chat/assistant-behavior`，不能只改一边。
- **回复里不用 Markdown**：提示词的「禁止」节明确不许表格、标题、加粗、斜体（`backend/src/chat/prompts/system-prompt.zh.ts`、`system-prompt.en.ts`）。
- **问候气泡**：本地生成的问候在气泡上方带「智能问候」标签（`message_bubble.dart`），规则见 `chat/assistant-behavior`。
- **没得到回答**：原因写在那句话正下面，靠右，`caption` 字号、`danger` 色，再说一句、重新打开聊天页或者后来取到了回答就收起来；聊天记录取不到时同样一行，靠左，带「重试」，最新的写在最下面，更早的写在最上面（`pages/chat/widgets/chat_message_list.dart`）。点数不足的只出横幅。规则见 `chat/app-conversation`。
- **只在手机上的消息**：问候、每日卡片、没发出去的话，重取记录时留在原处（`providers/chat_merge.dart`，和网页 `web/src/chat/merge.ts` 同一套规则，改一边要改另一边）。
- **收起键盘**：点输入条外面、在外面拖动就收起；输入条上的发送键、麦克风算里面，点了不收（`pages/chat/widgets/chat_composer.dart`）。
- **按住说话**：用指针按下和抬起判断（`pages/chat/widgets/voice_mic_button.dart`）；识别出的文字实时进输入框；原地松开进输入框，上滑松开直接发送，下滑松开改字，取消用框里的「✕」。完整规则见 `voice/input`。

## 4a. 取不到、切回来

- **日历页**：还在取的转圈；没取到的写原因和「重试」，以前取到过任务的留着、原因写在列表上面；自动重取（切回来、回复结束）没取到的不提；服务端说没有才写「暂无安排」（`task/hierarchy`）。
- **从后台切回来**：聊天记录、日历选中那天和当月圆点、打开着的任务详情、点数、插件列表悄悄重取，不闪、不提示，没取到就还是原来的；只拉下通知栏的不算（`main.dart` 和 `providers/app_return_provider.dart`，规则见 `chat/app-conversation`）。

## 4b. 内嵌聊天框约定

规格见 `chat/inline-chat`、`chat/page-context`。

- **位置与布局**：日历页、任务详情页和复盘页底部各有一个常驻的 `InlineChat` 组件，页面用 `Column[Expanded(内容区), 面板, 输入条]` 纵向布局，面板展开时内容区自然收缩（`frontend/lib/pages/chat/widgets/inline_chat.dart`）。
- **输入条**：与聊天页结构相同（麦克风键、输入框、发送键），占位文字因页面而异（日历页「跟秘书说说这一天…」，详情页「跟秘书说说这条任务…」，复盘页「跟秘书说说这个月…」）；没发出去的字，日历页和聊天页是同一份，切走再回来还在；发送时带上「用户此刻正在看」的上下文（日历页传选中日期，详情页传任务编号，复盘页传正在看的月份）（`chat/page-context`）。
- **把手**：输入条正上方有一条 36×4px 的灰色圆角细条，点一下切换面板展开/收起，展开时点把手或面板头部的收起按钮都可以收起；发送消息时面板自动展开；每次进入页面默认收起。
- **面板**：高度固定为可用高度的一半（键盘弹出时内容区变矮，面板跟着变矮）；面板头部有助手头像、状态文字、朗读开关、收起按钮；面板正文是与聊天页同一段历史的 `ChatMessageList`（`frontend/lib/pages/chat/widgets/chat_message_list.dart`）。
- **能力**：五处聊天框（聊天页、日历页、详情页、复盘页、提问页）共用同一份 `chatProvider`，同一段 `chat_messages`，全部聊天能力一致（流式回复、语音输入、回复朗读、任务卡片、余额不足提示）。
- **朗读**：每个页面各自持有朗读器，只有当前可见的页面出声，详情页压在日历页上时一条回复只朗读一遍（`frontend/lib/pages/chat/widgets/chat_speaker.dart`，D6）。
- **提问页**：不用 `InlineChat`，整页就是对话，插件在问的那句画在最下面（`frontend/lib/pages/plugins/plugin_ask_page.dart`）；回的第一句带上是在回答哪个插件，之后和聊天页一样；没得到回复就再问一遍（`notification/plugin-reminder`）。

## 4c. 复制交互约定

规格见 `user/copy-text`。复制只做整块，不做选中其中一段。

- **长按弹菜单**：长按聊天气泡、插件卡片、插件页的文字块和提示条，在手指按下的位置附近弹出一个只有「复制」一项的小菜单（`frontend/lib/widgets/copy_actions.dart` 的 `CopyOnLongPress`，长按时有一次轻触觉反馈）。菜单底色 `card`、1px `border` 边框、圆角 `md`、elevation 0、无阴影，图标 `Icons.content_copy_outlined`（18px、`textSecondary`），文字 `AppText.body`、`textPrimary`；点菜单以外只收起菜单，不复制。
- **AI 写好的内容直接看得见「复制」**：`text` 积木带 `copyable` 时（自建插件里 AI 写的内容，以及飞书笔记授权失效时带回的没记下的全文），除了能长按，文字下面还有一个「复制」（同一个文件的 `CopyTextLink`，`AppText.captionStrong`、`primary`，点击区域不小于 40×40，读屏时是单独一个按钮），点一下复制整段。规格见 `plugin/page`「页面说明书的格式」。
- **备注用按钮**：任务详情页「备注」标题行最右边有一个图标按钮（同一个图标，18px、`textSecondary`，点击区域不小于 40×40，提示文字「复制」），点一下复制整段备注。
- **关于页的联系邮箱**：「联系我们」里两行邮箱整行可点，右边一个复制图标（同一个图标，18px、`textSecondary`，提示文字「复制」），点一下复制这一行的邮箱，不打开邮件应用；窄屏或大字号下邮箱在自己那一格里换行，不把图标挤出屏幕。「版本」「更新时间」两行不可点（`frontend/lib/pages/about/about_page.dart`）。
- **第一次回复后的提示**：用户在聊天页第一次看到秘书正常答完一条回复时，弹一条约 3 秒的提示「长按消息或卡片可以复制」，样式是现成的 `snackBarTheme`；每台设备只提示一次（本机存 `copy_hint_done`），用户自己长按弹出过复制菜单的设备不再提示；回复出错结束、聊天页被别的页面盖住、日历页、详情页和复盘页的内嵌聊天框里收到的回复都不触发（`pages/chat/widgets/copy_hint_host.dart`，只挂在聊天页的消息列表外面）。
- **复制后的提示**：用主题里现成的 `snackBarTheme`（`ink` 底），文字「已复制」，显示约 1.5 秒，连续复制时先收掉上一条再弹新的；菜单项和提示都放在 ARB 里（`commonCopy`、`commonCopied`）。
- **复制什么**：气泡复制消息原文，不含流式输出时的光标、时间和「智能问候」标签；卡片有专供复制的全文就复制全文，没有就按「标题、正文、链接网址」各占一行；文字块、提示条、备注复制原文。
- **不提供复制**：正在流式输出的那条气泡、文字为空的气泡、一项内容都没有的卡片；按钮、输入框、搜索框、分组标题、空状态也不接长按。
- **手势**：最里层的目标优先——长按气泡里的卡片复制这张卡片，长按卡片以外的地方复制整条消息；长按带动作的卡片只弹菜单，不触发卡片动作，点一下仍触发。

## 4d. 复盘页约定

规格见 `task/monthly-review`、`task/goal-outcome`、`task/review-advice`。

- **顺序**：翻月、总数、这个月的目标、各时段、延期最多的、秘书的建议，聊天框固定在最下面，只有上面的内容滚动。没有任务时不显示总数和各时段；目标也没有时是空状态。

- **数字由服务端给**：App 和网页都只显示 `GET /tasks/review` 返回的数，不另算（`frontend/lib/pages/review/review_page.dart`、`web/src/pages/Review.tsx`）。两边内容和文字一样；网页把月份写在地址里，刷新、返回还是那个月。
- **横条**：一根表示打勾数占安排数的百分比，底 `primarySoft`、填充 `primary`，高 8、全圆角，不引图表库；只用一种颜色，做得少不换警告色。数字直接写在旁边：件数 `caption`、`textSecondary`（网页是 `textWeak`），百分比 `bodyStrong`、`textPrimary`。窄屏加大字号放不下时，数字折到下一行。
- **目标的结果**：标签全圆角、`micro`、字一律 `textSecondary`，底色达成了用 `successSoft`、还没确认用 `warningSoft`、没做到和进行中用 `subtle`。没做到不用红色，因为不是出错；到期了没说结果的写「还没确认」，不写「没做到」。页面上不放改结果的按钮，跟秘书说一声就变。
- **秘书的建议**：点了才写，写之前写明通常扣几点，正在写时按钮不可点；写好以后数字变了只出一行小字，不弹窗、不自动重写。
- **措辞**：写「打勾」，不写「完成」，因为做了但没打勾的任务算不出来；没有延期记录时不写「没有拖延」（2026-12-25 之前的延期没有记）。

## 5. 插件界面约定

规格在 `openspec/specs/plugin/`：目录和入口 `plugin/catalog`，页面和动作 `plugin/page`，聊天里的卡片 `plugin/chat`，账号连接 `plugin/account-link`，自建插件 `plugin/recipes`、`plugin/builder`；网页的见 `web/plugins`、`web/plugin-builder`。

- **入口**：聊天页左上角的按钮打开插件抽屉（`pages/chat/chat_page.dart` 的 `drawer`，内容在 `pages/chat/widgets/plugin_drawer.dart`），列出已安装的插件、「全部插件」和「管理插件」；「我的」页有插件分区。
- **自建插件入口**：`GET /plugins/builder` 的 `canCreate` 为真时，插件列表页 AppBar 右侧显示文字按钮"新建插件"（主色），点击进 `/plugins/new`。
- **到点提醒**：新建时"记东西"第 5 步和"到点叫我"第 3 步选几点、哪几天，别的几类在"更多设置"里加（`frontend/lib/pages/plugins/widgets/builder/remind_steps.dart`）；通知的样子画成锁屏上的一条，底色用 `ink`，两个系统都是这一个样子。装着、设了提醒的插件，详情页按钮下面有一行"到点在这台手机提醒我"的开关；响不了的原因写在下面，最多一条：没有通知权限（`danger` 字，带"去开启"）、这台手机上的提醒满了（`danger` 字）、测试账户不发通知（`textWeak` 字）。
- **按周练习**：新建时第 2 步写一句想练什么，让 AI 起草或者自己写，第 3 步一段一张卡，点开在原处改（手机 `pages/plugins/widgets/builder/plan_steps.dart`、`plan_stages.dart`，网页 `web/src/builder/plan.tsx`）；写明是草稿、量力而行。别的几类在"更多设置"里加。编辑时从第 3 步开始。
- **自建插件标签和详情页**：自建插件在列表里带"我建的"标签（`subtle` 底、全圆角、`AppText.micro`、`textWeak` 字）；包格式不合格时改显示"需要修改"（`warningSoft` 底、`warning` 字）；点击"需要修改"时：`canCreate` 为真进编辑页，否则弹删除确认。自建插件详情页标题下显示"我建的"标签；装着的练习计划在标题下面多一个占满一行的主按钮"开始练"（两端位置一样），这时"打开"改成次要样式，一页只留一个主按钮；点了不直接发，写进聊天的输入框由用户自己发（手机 `pages/plugins/plugin_detail_page.dart`，网页 `web/src/pages/PluginDetail.tsx`）；按钮区在"打开/卸载"下面加一行"编辑"（`canCreate` 为真时显示，进 `/plugins/:id/edit`）和"删除"（描边按钮，文字 `danger` 色）；只有练习计划的同时带"方案"标签；删除用内联确认块，文字"删除后，这个插件和它记下的内容都会删除"，有练习计划的再加一句已经排好的练习还在、以后不再排新的，确认后调 `DELETE /plugins/mine/:id`，回到上一页（从插件列表进来的回到列表）。
- **页面只用规定的积木**：插件页由后端返回的页面说明书画出，只能用九种积木：分组标题 `section`、文字 `text`、卡片列表 `card_list`、按钮行 `buttons`、搜索框 `search`、输入框 `input`、空状态 `empty`、提示条 `notice`、图 `chart`。服务端先用 `backend/src/plugins/plugin-output.ts` 检查，不合格的不下发；前端遇到不认识的积木类型就不显示它（`models/plugin_page.dart` 的 `UnsupportedBlock`，`plugin_block_view.dart` 里渲染为空），网页同样跳过（`web/src/plugins/Blocks.tsx`）。新增积木要后端、手机和网页一起改。提示条和紧跟着的按钮是在问用户一件事，合成一组，刚出现时滚到整组都看得见（手机 `plugin_block_view.dart` 的 `_Question`，网页 `Blocks.tsx` 的 `.question`）。
- **图**：`chart` 积木有三种画法，自建插件按记的内容自动选：只看最近一次的数画折线（`line`），要加起来的数画柱子（`bar`），是/否画格子（`month`，一行一周，从周一排起）。数、文字和刻度都由服务端算好（`backend/src/plugins/recipes/recipe-chart.ts`），App（`frontend/lib/pages/plugins/widgets/plugin_chart_view.dart`，位置在 `chart_layout.dart`）和网页版（`web/src/plugins/Chart.tsx`）只负责画，不引图表库。名字 `AppText.captionStrong`、`textSecondary`，大字 `title`、`textPrimary`，小字和说明 `caption`、`textSecondary`，刻度、日期和星期 `micro`、`textWeak`，格子里的几号 `micro`、`textSecondary`；线、柱子和打勾的格子用 `primary`，网格线和没做的格子用 `border`，还没到的日子只有 `border` 边框。画图区高 140，线宽 2，柱子不宽过 24、顶上圆角 4，格子不大过 40。点一天在那一天上方出提示（`ink` 底，数用 `onInk`、日期用 `onInkWeak`，圆角 `sm`），松手不收，再点同一天或者点图外面才收；折线和柱子能横着滑，竖着滑留给页面滚动。复制图上面的文字：App 长按，网页版点图旁边的「复制」。规格见 `plugin/page`「图的画法」、`plugin/recipes`「记过的内容自动画成图」。
- **动作之后**：返回新页面时，手机和网页都整页替换、回到顶部、清空输入框；新页面在问用户一件事（提示条和紧跟着的按钮）时不回顶部，留在原来的位置，那一组看不见时滚到看得见，答完也留在原处；只返回提示或动作失败时，保留原来的页面和已输入的文字。输入框没有内容时不能提交。
- **账号连接状态变了**：在这台手机上连接、重新连接或断开账号之后，插件页重新取；发现授权过期、或者在别处断开时不重取，页面上没记下的内容还在（`providers/plugin_page_provider.dart`）。
- **聊天里的插件卡片**：随助手消息一起保存，在气泡里画出，点开进插件页或插件详情页（`pages/chat/widgets/message_bubble.dart`）。
- **卡片可以带专供复制的全文**：卡片格式有一个可选字段 `copy_text`（不超过 2000 字，计入整份说明书的 64 KB 上限），不显示在卡片上、不朗读、不交给模型，只在长按复制时用；没有这个字段的卡片按显示的内容复制。飞书笔记在笔记比卡片显示的更长时填它，插件页上全文合计有上限（`backend/src/plugins/feishu-notes/feishu-notes.page.ts`）；聊天里搜笔记、看最近的笔记，以及「记一条」之后的确认卡片，也在笔记比卡片显示的更长时填它（`feishu-notes.provider.ts`）。规格见 `user/copy-text`，复制的交互见第 4c 节。
- **新建、编辑插件的文字用大白话**：界面和后端返回的原因里不出现内容池、提示词、记录本、插件页、模型（英文 pool、prompt、record book、plugin page、model），由 `test/l10n_parity_test.dart` 和 `recipe-package.spec.ts` 检查。网页用同样的键，和手机逐字比（`web/src/sharedtexts.test.ts`）：手机改了一句，网页也要改，不然 PR 过不了。每类有哪几步、每一步查什么、怎么代填是照搬的两份（手机 `pages/plugins/widgets/builder/`，网页 `web/src/builder/`），没有测试盯着两边一不一样：改了一边，要记得改另一边。
- **外部链接**只用系统浏览器打开，只认 http 和 https（`services/link_opener.dart`）。
- **每日卡片**：装了插件的用户每天第一次打开聊天页时显示；同一台设备同一天显示过就不再请求（`services/plugin_daily_cards.dart`）。

## 6. 双语文案约定

- 界面文案放在 `frontend/lib/l10n/app_zh.arb` 和 `app_en.arb`，**新增文案中英文一起写**。`frontend/test/l10n_parity_test.dart` 强制两份键完全一致、同一个键的参数相同、英文资源里没有汉字。
- 后端面向用户的文案放在 `backend/src/i18n/messages.ts`，每条同时有 `zh` 和 `en`，通过 `t(key, params, language)` 取用。
- 语言的选择顺序：账号选过的语言（资料里 `languageRev` 大于 0），其次本机记的，再次服务端记录的语言，最后系统语言（`providers/language_provider.dart`）。入口在登录页右上角和「我的」页，选择后立即生效；已登录时写进账号，失败不补写。退出登录后保留最后一次的语言。完整规则见 `user/language`。

## 7. 相关规格

| 想了解 | 看这里 |
|---|---|
| 深浅色怎么跟随、深色下可读性底线、状态栏图标、协议页同步 | `user/appearance` |
| 语言选择、默认语言、语言如何随请求到服务端 | `user/language` |
| 助手回复格式、`·` 渲染依赖、问候 | `chat/assistant-behavior` |
| 手机上的对话怎么显示：没得到回答写原因、没发出去的字留着、问候和卡片留在原处、切回来重取 | `chat/app-conversation` |
| 按住说话和朗读 | `voice/input` |
| 任务四级结构、勾选完成和直接删除日级任务 | `task/hierarchy` |
| 任务到点通知和引导页的开关 | `notification/task-reminder` |
| 插件到点提醒：几点响、点开怎么答、响不了时怎么说 | `notification/plugin-reminder` |
| 内嵌聊天框的形态、能力和朗读机制 | `chat/inline-chat` |
| 聊天请求携带页面上下文：格式、服务端校验与解析、提示词小节 | `chat/page-context` |
| 插件目录、页面说明书、聊天里的插件卡片 | `plugin/catalog`、`plugin/page`、`plugin/chat` |
| 自建插件：怎么新建、能做什么、存了什么 | `plugin/builder`、`plugin/recipes`、`plugin/storage` |
| 哪些地方能复制、复制什么、复制后的提示、插件卡片的专供复制全文 | `user/copy-text` |
