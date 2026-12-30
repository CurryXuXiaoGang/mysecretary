# ops/client-crash-reporting Specification

## Purpose
让发布版的 App 和网页版在出错或崩溃时把错误类型和代码位置告诉后端，并进错误分诊开成 Issue；上报里没有错误消息原文、用户内容和用户标识。

## Requirements

### Requirement: App 和网页版上报程序错误
发布版的 App 和网页版 SHALL 在出现下列错误时向秘书后端上报：App 的界面框架错误、未被捕获的异步错误；网页的未捕获错误、未处理的 Promise 拒绝、界面渲染错误。开发调试版 SHALL NOT 上报。网络不通、请求超时、请求被取消、接口返回错误状态、图片加载失败 SHALL NOT 上报。网页里不来自本站脚本的错误（浏览器扩展、别的来源的脚本）SHALL NOT 上报。上报本身失败 SHALL NOT 让用户看到任何提示，也 SHALL NOT 再产生新的上报。

#### Scenario: App 里未捕获的异常
- **WHEN** 发布版 App 里一段异步代码抛出没有被接住的异常
- **THEN** 后端 SHALL 收到一条含错误类型、代码位置、平台和版本号的上报

#### Scenario: 网页渲染出错
- **WHEN** 发布版网页的某个界面在渲染时抛错
- **THEN** 后端 SHALL 收到一条平台为网页的上报

#### Scenario: 断网
- **WHEN** 因为断网，一次接口请求失败且没有被接住
- **THEN** 客户端 SHALL NOT 上报

### Requirement: 原生崩溃和无响应在下次打开时带堆栈补报
App SHALL 在下次启动时补报上一次的原生层崩溃和无响应，并尽量带堆栈。Android：Java 层未捕获异常 SHALL 带堆栈；原生代码崩溃在 Android 12 及以上 SHALL 带崩溃线程的堆栈；无响应在 Android 11 及以上 SHALL 带主线程堆栈；系统没有提供 trace 时 SHALL 只报原因和时间。iOS：系统给出的崩溃和卡死诊断 SHALL 带出错线程的堆栈。同一次崩溃 SHALL 只报一次。用户划掉、系统回收内存、更新安装导致的退出 SHALL NOT 上报。上报 SHALL NOT 包含内存内容、寄存器内容或系统日志。

#### Scenario: Android 原生崩溃
- **WHEN** Android 14 上 App 因原生代码崩溃退出后重新打开
- **THEN** 后端 SHALL 收到一条含模块名和偏移（有函数名则带函数名）的上报

#### Scenario: iOS 崩溃
- **WHEN** iOS App 原生崩溃后重新打开并拿到系统诊断
- **THEN** 后端 SHALL 收到一条含二进制名、二进制标识和偏移的上报

#### Scenario: 从最近任务里划掉
- **WHEN** 用户从最近任务里划掉 App 后重新打开
- **THEN** 客户端 SHALL NOT 上报

### Requirement: 上报内容不含用户内容和用户标识
一条上报 SHALL 只包含：错误类型名、堆栈帧（函数名、文件或二进制名、行列号或偏移、二进制标识）、平台、App 版本号、页面模板、发生时间。上报 SHALL NOT 包含错误消息原文、聊天内容、任务内容、插件记录、昵称、邮箱、用户编号、令牌、完整网址或查询参数。页面模板里的编号 SHALL 换成占位。后端 SHALL 丢弃请求里多出来的字段，并拒绝不符合格式的字段值，不能靠客户端自觉。上报请求 SHALL NOT 带登录凭证或 Cookie。

#### Scenario: 错误消息里带着聊天原文
- **WHEN** 解析一段含用户聊天内容的数据时抛出异常
- **THEN** 上报请求、后端日志和 Issue 里 SHALL NOT 出现这段内容

#### Scenario: 已登录的网页上报
- **WHEN** 已经登录的网页版出错并上报
- **THEN** 上报请求 SHALL NOT 带 Cookie 和 Authorization 请求头

#### Scenario: 客户端多发了字段
- **WHEN** 上报请求里带了一个 `message` 字段
- **THEN** 后端日志里 SHALL NOT 出现它的值

#### Scenario: 任务详情页出错
- **WHEN** 在某个任务的详情页出错
- **THEN** 上报里的页面 SHALL 是 `/task/:id`，SHALL NOT 含任务编号

### Requirement: 后端把上报记成一条可分诊的错误
上报接口 SHALL 不要求登录，并 SHALL 不记录是谁报的。接受的上报 SHALL 记成一条 ERROR 级别日志，按 `ops/error-triage` 现有规则去重和开 Issue。同一平台、同一错误类型、同一处应用代码的上报 SHALL 归到同一个 Issue，与页面、版本号无关。开出的 Issue SHALL 能看出平台、错误类型、版本号、页面和代码位置。

#### Scenario: 登录页出错
- **WHEN** 没有登录的 App 在登录页出错并上报
- **THEN** 后端 SHALL 接受这条上报

#### Scenario: 同一错误反复发生
- **WHEN** 同一处代码的错误在不同页面、不同版本先后报上来
- **THEN** SHALL 只有一个 Issue，出现次数累加

#### Scenario: 格式不对
- **WHEN** 请求体缺少错误类型，或错误类型里含空格
- **THEN** 后端 SHALL 返回 400，SHALL NOT 记 ERROR 日志

### Requirement: 网页堆栈换算回源码位置
后端 SHALL 把网页上报里压缩后的代码位置换算成源文件和行号再记录。换算不了的（网页是旧版本）SHALL 保留原位置，且同一处错误 SHALL NOT 只因为脚本文件名里的版本指纹不同而变成新的 Issue。

#### Scenario: 当前版本的网页
- **WHEN** 当前版本网页上报一个错误
- **THEN** 记录里的代码位置 SHALL 是源文件名和行号

### Requirement: 限流
后端 SHALL 限制：同一 IP 每小时最多接受 20 条，全部来源每小时最多接受 60 条，超出 SHALL 返回 429。每个北京时间自然日里，客户端上报最多让 5 个互不相同的错误进入分诊；超出的 SHALL 只记 WARN 日志，SHALL NOT 占用分诊当天剩下的名额。后端重启后计数可以清零。

#### Scenario: 有人刷接口
- **WHEN** 同一 IP 一小时内发第 21 条
- **THEN** 后端 SHALL 返回 429

#### Scenario: 一天里第 6 种错误
- **WHEN** 当天第 6 个互不相同的客户端错误报上来
- **THEN** 后端 SHALL NOT 为它记 ERROR 日志

### Requirement: 离线和重复
客户端在发送前 SHALL 先把上报存在本机，后端明确收下或明确拒绝（400）后删除；发不出去、返回 429 或 5xx 时保留，下次启动再发。本机最多保留 10 条，超过 7 天的丢弃。同一次运行里同一处错误 SHALL 只上报一次。补发的上报 SHALL 带出错当时的版本号和时间。

#### Scenario: 离线时出错
- **WHEN** 没有网络时 App 出错，之后联网重新打开
- **THEN** 后端 SHALL 收到这条上报

#### Scenario: 循环里反复抛错
- **WHEN** 同一处错误在一次运行里抛了 100 次
- **THEN** 客户端 SHALL 只发一条
