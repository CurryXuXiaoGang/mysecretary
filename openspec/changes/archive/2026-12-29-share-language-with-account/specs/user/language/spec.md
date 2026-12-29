## MODIFIED Requirements

### Requirement: 默认语言与记住选择

账号选过语言时（`GET /users/me` 的 `languageRev` 大于 0；令牌不带 `language_rev` 时它是 0，见「语言跟着账号走」），当前语言 SHALL 是账号的语言，盖过本机记着的选择和手机系统语言。账号没选过（`languageRev` 为 0），或者还取不到资料（没登录、断网）时，当前语言 SHALL 按下列顺序确定：本机上记着的语言；已登录时秘书记录的语言；手机系统语言。系统语言为中文（含简体、繁体和各地区变体）时用 `zh`，其余一律用 `en`。本机记着的语言来自三处：用户在本机的明确选择、最近一次取到的账号语言、退出登录时正在显示的语言。本机记过之后 MUST NOT 再随手机系统语言变化。在这项功能上线之前就已存在的账号，服务端记录的语言 SHALL 为中文，因此在账号没选过、本机也没记过的情况下它们的界面 SHALL 保持中文。退出登录后，登录页 SHALL 沿用本机记着的语言。

#### Scenario: 全新安装且系统为英文

- **WHEN** 手机系统语言为英文，用户全新安装后首次打开 App，尚未登录
- **THEN** 登录页 SHALL 以英文显示

#### Scenario: 全新安装且系统为繁体中文

- **WHEN** 手机系统语言为繁体中文，用户全新安装后首次打开 App
- **THEN** 登录页 SHALL 以中文显示

#### Scenario: 老账号升级后保持中文

- **WHEN** 手机系统语言为英文，一个在本功能上线之前就已登录的账号升级 App 后启动，本机没有记过语言选择
- **THEN** 界面 SHALL 以中文显示，SHALL NOT 因为系统语言是英文而改成英文

#### Scenario: 明确选择之后不再随系统变化

- **WHEN** 用户明确选择了中文，之后把手机系统语言改为英文并重新打开 App
- **THEN** 界面 SHALL 仍以中文显示

#### Scenario: 账号的选择盖过本机
- **WHEN** 手机上记着中文，账号后来在 curryxu.com 主页选了 English，App 重新取到资料
- **THEN** 界面 SHALL 变为英文，SHALL NOT 把中文写回任何地方

#### Scenario: 账号没选过时谁也不往上推
- **WHEN** 账号没选过语言，手机上记着 English，App 启动并恢复会话
- **THEN** 界面 SHALL 为英文，客户端 SHALL NOT 为语言发任何写请求

#### Scenario: 退出后沿用
- **WHEN** 界面为英文的用户退出登录
- **THEN** 登录页 SHALL 仍为英文

### Requirement: 语言写入秘书资料
秘书第一次为某人建资料时，账号选过语言的 SHALL 用账号的语言，没选过的 SHALL 用该次请求的语言。`GET /users/me` 返回的资料 SHALL 包含 `language` 和 `languageRev`。用户在语言入口做出选择时，客户端 SHALL 立即切换界面，已登录时 SHALL 调用一次 `PATCH /users/me/settings`，带 `accountLanguage`。只有用户的这个动作 SHALL 发 `accountLanguage`；启动、登录、恢复会话 SHALL NOT 发任何语言写请求。请求失败时界面 SHALL 保持用户刚选的语言，客户端 SHALL NOT 补写，下次取到资料时仍以账号为准。保存还没回来时，较早发出的取资料结果 SHALL NOT 把刚选的语言改回去。

#### Scenario: 英文界面第一次进入
- **WHEN** 新账号在英文界面第一次进入秘书
- **THEN** 资料语言 SHALL 为 `en`

#### Scenario: 切换语言同步
- **WHEN** 用户把语言从中文改为 English
- **THEN** 服务端记录 SHALL 变为 `en`

#### Scenario: 本机没有选择时不覆盖服务端
- **WHEN** 系统为英文的新设备登录一个记录为 `zh` 的账号
- **THEN** 界面 SHALL 为中文，服务端记录和账号语言都不变

#### Scenario: 切换语言同步到服务端
- **WHEN** 已登录用户把语言改为 English
- **THEN** 客户端 SHALL 调用 `PATCH /users/me/settings` 传入 `{ accountLanguage: "en" }`

#### Scenario: 断网时点的切换不补写
- **WHEN** 账号选过中文，用户断网时切到 English，之后联网重新打开 App
- **THEN** 客户端 SHALL NOT 补发写请求，界面 SHALL 回到中文

#### Scenario: 旧的取资料结果晚到
- **WHEN** 用户刚选了 English，一个在选择之前发出的 `GET /users/me` 之后才返回中文
- **THEN** 界面 SHALL 仍为英文

## ADDED Requirements

### Requirement: 语言跟着账号走
语言 SHALL 和 curryxu.com 账号共用：账号选过语言时，秘书各端（手机 App、网页版、服务端任务）SHALL 以它为准；在秘书里做的选择 SHALL 写进账号。账号没选过时，秘书 SHALL NOT 自己把任何语言推给账号。App 和网页在取到资料时应用账号语言；在别处改过之后，最晚到下一次访问令牌续期后取资料时生效。

#### Scenario: 主页改了，秘书跟着变
- **WHEN** 用户在 curryxu.com 主页选 English，之后打开秘书网页版
- **THEN** 网页 SHALL 以英文显示，秘书 SHALL 用英文回复

#### Scenario: 秘书改了，账号跟着变
- **WHEN** 用户在秘书「我的」页选 English 并保存成功
- **THEN** 账号语言 SHALL 为 `en`
