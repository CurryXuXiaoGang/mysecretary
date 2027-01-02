# web/access Specification

## Purpose

规定用户在浏览器里怎样进入「我的秘书」：访问地址、登录注册、登录状态的保持与结束、协议确认、导航栏和子页面的返回，以及网页的语言和外观。

## Requirements

### Requirement: 网页地址不含登录页
系统 SHALL 在服务域名上提供网页，`/` 是主页，直接打开或刷新任一网页地址 SHALL 得到对应页面。秘书 SHALL NOT 提供登录、注册、找回密码页；访问 `/login`、`/register`、`/forgot-password` SHALL 按主页处理。`/api` 下的接口和 `/health` 的行为 SHALL NOT 因此改变，`/api` 下不存在的路径 SHALL 返回 404。

#### Scenario: 未登录访问主页
- **WHEN** 未登录的浏览器打开 `/`
- **THEN** SHALL 跳到登录服务的 `/login`（线上是 `https://curryxu.com/login`），`next` 带回秘书的原网址

#### Scenario: 旧的登录地址
- **WHEN** 已登录的浏览器打开 `/login`
- **THEN** SHALL 显示主页

#### Scenario: 刷新任务详情
- **WHEN** 已登录用户刷新 `/task/123`
- **THEN** SHALL 仍显示这条任务

#### Scenario: 不存在的接口
- **WHEN** 请求 `GET /api/no-such-path`
- **THEN** SHALL 返回 404，不是网页

### Requirement: 网页用共享登录保持与结束登录
在 curryxu.com 登录后打开秘书 SHALL 直接是已登录状态。访问令牌过期时网页 SHALL 自动续期并继续原操作；续期被拒 SHALL 跳登录页并带 `next`，网页自己在后台取数据时被拒的除外：SHALL NOT 离开正在看的页面，用户回到网页时再跳；续期成功、重发后仍 401 SHALL 显示错误、不跳转；网络错误和 503 SHALL NOT 导致退出。主页 SHALL 提供「退出」，退出 SHALL 结束三个子域共用的登录；同一个浏览器里别的秘书标签页 SHALL 也去登录页，没保存的插件 SHALL 一起清掉，注销账号也一样。网页调登录服务时 SHALL 带凭证，除 `Content-Type` 和 `Accept-Language` 外 SHALL NOT 带别的请求头，任何 2xx SHALL 视为成功。网页脚本 SHALL NOT 能读到令牌，本地存储里 SHALL NOT 有令牌。

#### Scenario: 从博客或主页过来
- **WHEN** 已在 curryxu.com 登录，打开秘书
- **THEN** SHALL 直接显示主页

#### Scenario: 登录后跳回
- **WHEN** 未登录打开 `/task/123`，在 curryxu.com 登录成功
- **THEN** SHALL 回到 `/task/123`

#### Scenario: 别处改了密码
- **WHEN** 用户改了密码，旧访问令牌到期后在网页操作
- **THEN** SHALL 跳到登录页

#### Scenario: 退出
- **WHEN** 点「退出」
- **THEN** SHALL 到登录页，再打开秘书仍要求登录

#### Scenario: 开着几个标签页时退出
- **WHEN** 开着两个秘书的标签页，在其中一个里点「退出」
- **THEN** 另一个 SHALL 也去登录页

#### Scenario: 网页在后台时登录过期
- **WHEN** 用户在反馈页写到一半去忙别的，网页自己去取数据时续期被拒
- **THEN** SHALL 停在这一页，写的内容 SHALL 还在；用户回来以后 SHALL 跳到登录页

#### Scenario: 测试模式下续期
- **WHEN** 测试模式下网页向登录服务续期
- **THEN** 请求 SHALL NOT 带测试账户头，SHALL 成功

#### Scenario: 协议版本更新
- **WHEN** 协议出了新版本而用户还没同意，网页续期被拒
- **THEN** SHALL 跳登录页，确认后跳回原页面、不用重输密码

#### Scenario: 关掉浏览器再来
- **WHEN** 刷新令牌仍有效时隔天打开秘书
- **THEN** SHALL 直接显示主页

### Requirement: 网页的语言与外观
网页 SHALL 支持简体中文和英文，规则与 `user/language` 一致：账号选过语言时用账号的；否则依次用浏览器里记着的语言、秘书记录的语言、浏览器语言；打开网页和标签页重新可见时取到的资料 SHALL 立即应用；每个接口请求 SHALL 带当前语言。网页 SHALL 跟随系统深浅色，不提供手动开关。

#### Scenario: 英文浏览器首次进入
- **WHEN** 浏览器为英文、新账号第一次进入
- **THEN** 页面 SHALL 为英文

#### Scenario: 系统切到深色
- **WHEN** 打开期间系统切为深色
- **THEN** 页面 SHALL 立即变深色，已输入内容不丢

#### Scenario: 标签页切回来时跟上账号
- **WHEN** 秘书网页开着中文，用户在另一个标签页的主页选了 English，再切回秘书
- **THEN** 网页 SHALL 变为英文

### Requirement: 网页打开时同步时区
每次打开网页恢复登录后，若浏览器时区与账号记录不同，网页 SHALL 更新账号时区。

#### Scenario: 新账号
- **WHEN** Europe/London 浏览器里的新账号第一次进入
- **THEN** 账号时区 SHALL 记为 Europe/London

### Requirement: 网页首次进入先做基础设置
`needsOnboarding` 为真时网页 SHALL 先进入 `/onboarding`，依次设置问候时间、睡眠和工作时段，默认值与手机端相同；保存成功后进入主页，失败 SHALL 提示并停留。引导页 SHALL NOT 询问时区。

#### Scenario: 新账号
- **WHEN** 新账号第一次进入网页
- **THEN** SHALL 显示引导页

#### Scenario: 老账号
- **WHEN** 已完成过设置的账号进入
- **THEN** SHALL 直接进入主页

### Requirement: 秘书网页的协议链接指向主站
秘书网页里的《用户协议》和《隐私政策》入口 SHALL 打开 curryxu.com 上的页面。秘书 SHALL NOT 自己提供协议页或重新确认页。

#### Scenario: 从设置页查看协议
- **WHEN** 用户在设置页点《隐私政策》
- **THEN** SHALL 打开 curryxu.com 的隐私政策

### Requirement: 浏览器恢复页面时核对账户
用户离开本站再后退回来时（例如从第三方的授权页），浏览器可能原样恢复之前的页面。恢复后网页 SHALL 核对现在登录的是不是同一个账户：换了账户 SHALL 改为显示现在这个账户的主页，已经退出 SHALL 回到登录页，没有变 SHALL 保持原样。

#### Scenario: 离开期间换了账户
- **WHEN** 用户在一个标签页去了飞书的授权页，又在另一个标签页切到测试账户，再回到前一个标签页按后退
- **THEN** SHALL 显示测试账户的主页，SHALL NOT 显示原来账户的内容

### Requirement: 标签页的标题和图标
浏览器标签页的标题 SHALL 是界面语言对应的产品名（中文「我的秘书」，英文 mysecretary），切换语言后 SHALL 跟着变；SHALL 有自己的图标，和手机 App 的一样。

#### Scenario: 换成英文
- **WHEN** 用户在设置页把语言换成 English
- **THEN** 标签页标题 SHALL 变成 mysecretary

### Requirement: 手机浏览器里点输入框不放大页面
在只有触屏的设备上点输入框、下拉框，页面 SHALL NOT 自己放大；键盘收起以后，页面 SHALL 和点之前一样宽。

#### Scenario: 在 iPhone 上聊天
- **WHEN** 用户用 iPhone 的 Safari 打开主页，点聊天输入框，发一句，再收起键盘
- **THEN** 「发送」SHALL 一直整个在屏幕里，页面 SHALL 和点之前一样宽

### Requirement: 每一页顶上有和 curryxu.com 一样的页眉
网页登录后的每一页 SHALL 在顶上显示一行页眉，文字、间距、展开收起、键盘操作和读屏名 SHALL 与 curryxu.com 的页眉一致：左边「curryxu」，右边「博客」「我的秘书」「每日 AI 新闻」「下载」（下拉）「账号」和语言按钮；窄于 768 像素时导航收进菜单按钮。「我的秘书」SHALL 标成当前（加粗、`aria-current`），点了 SHALL 回秘书主页且不整页刷新；其余链接 SHALL 在当前标签页打开对应的网站。「账号」SHALL 直接写「账号」，SHALL NOT 为此多发请求。语言按钮 SHALL 和设置页的「语言」是同一件事：立即生效并写进账号，写失败时保持刚选的语言、说明保存失败。取登录状态中、登录失效和出错页 SHALL NOT 显示页眉。手机 App 里 SHALL NOT 有它。

#### Scenario: 回 curryxu.com
- **WHEN** 用户点页眉左边的「curryxu」
- **THEN** 当前标签页 SHALL 打开 curryxu.com 的主页

#### Scenario: 在插件页点「我的秘书」
- **WHEN** 用户在插件列表点页眉的「我的秘书」
- **THEN** SHALL 显示秘书主页，页面 SHALL NOT 整页刷新，聊天里没发出的草稿 SHALL 还在

#### Scenario: 手机浏览器里打开菜单
- **WHEN** 用户在 390 像素宽的浏览器里点菜单按钮，再按 Esc
- **THEN** 菜单 SHALL 列出各个链接，按 Esc 后 SHALL 收起，焦点 SHALL 回到菜单按钮

#### Scenario: 在页眉换语言
- **WHEN** 中文界面的用户点「English」
- **THEN** 页面 SHALL 立即变成英文，账号的语言 SHALL 写成英文

### Requirement: 第二行是秘书自己的页面
页眉下面 SHALL 有第二行导航（新用户引导页除外）：左边秘书头像和名字，右边「聊天与日历」「目标与复盘」「插件」「设置」，当前所在的 SHALL 用主色加下划线并带 `aria-current`；插件详情、插件页、新建和编辑插件 SHALL 算「插件」，充值、反馈、关于 SHALL 算「设置」，任务详情 SHALL 算「聊天与日历」。窄于 900 像素时 SHALL NOT 显示头像和名字，项目是「聊天」「日历」「目标与复盘」「插件」「设置」一行，主页 SHALL NOT 另有聊天和日历的标签；放不下时 SHALL 能横着滑，当前那个 SHALL 看得见，SHALL NOT 换行或截断。

#### Scenario: 手机浏览器里切到日历
- **WHEN** 用户在 390 像素宽的浏览器里点「日历」，进设置页，再点「日历」
- **THEN** 两次 SHALL 都显示月历，「日历」SHALL 标成当前

#### Scenario: 任务详情算在聊天与日历下
- **WHEN** 电脑上的用户打开一条任务的详情
- **THEN** 「聊天与日历」SHALL 标成当前

### Requirement: 从导航栏离开和点返回一样
新建或编辑插件的页面上有没保存的改动时，点页眉或第二行里任何会离开这一页的链接 SHALL 先问，规则同 `web/plugin-builder` 的「后退是上一步，填过的不会白填」。按住修饰键在新标签页打开的 SHALL NOT 问。

#### Scenario: 填了一半点「插件」
- **WHEN** 用户新建插件填了名字，点第二行的「插件」
- **THEN** SHALL 先问要不要离开，选「留下」SHALL 什么都不变

#### Scenario: 填了一半点「博客」
- **WHEN** 用户新建插件填了名字，点页眉的「博客」，在问的那一句里选「留下」
- **THEN** SHALL 留在原页面，填过的内容 SHALL 还在

### Requirement: 子页面的面包屑写着什么就去什么
子页面左上角 SHALL 在内容区写「栏目名 › 标题」，读屏名是「返回」。点它 SHALL 去写着的那一页：上一页正是那一页的 SHALL 后退回去（滚动位置、搜索的字都在），从别处进来的（聊天卡片、提醒、第三方授权回来、直接打开）SHALL 打开那一页。任务详情从复盘进来的 SHALL 写「目标与复盘」，从另一条任务进来的 SHALL 写「任务详情」，其余写「聊天与日历」。浏览器后退 SHALL 不受影响。新建插件过了第一步 SHALL 只画「‹」，仍是上一步。

#### Scenario: 从市场进详情再回列表
- **WHEN** 用户在市场里搜了一个词，点开一个插件，再点「插件 ›」
- **THEN** SHALL 回到市场，搜的词 SHALL 还在

#### Scenario: 从聊天卡片进插件页
- **WHEN** 用户点聊天卡片上的「打开插件」，再点「插件 ›」
- **THEN** SHALL 显示插件列表；按浏览器后退 SHALL 回到插件页
