## ADDED Requirements

### Requirement: 没连上网时打开 App 不当成退出登录
本机还留着登录、但启动时连不上服务（没有网、超时、服务端出错、续期没能完成）的，App SHALL 显示「连不上」页：写明原因、登录还在，并有「重试」；SHALL NOT 显示登录页，SHALL NOT 清掉本机的登录。点「重试」，或者把 App 从后台切回来时（上一次还没有结果的也一样），SHALL 再连；连上以后 SHALL 照常进入 App，从通知打开的 SHALL 接着打开那条任务或那个提问。登录服务明确答复登录已失效的，仍 SHALL 到登录页。用着用着断了网的 SHALL NOT 被带到这一页；从测试账户切回自己的账户时正好没连上的例外，那时还不知道自己是谁。登录服务自己出错的，SHALL NOT 说成没有网。已经安排好的任务和插件通知 SHALL NOT 因此清掉。

#### Scenario: 开着飞行模式打开
- **WHEN** 用户登录过，手机开着飞行模式，完全关掉 App 再打开
- **THEN** SHALL 看到「暂时连不上」和「重试」，SHALL NOT 看到登录页

#### Scenario: 连上以后
- **WHEN** 上面的情形里用户关掉飞行模式，切回 App
- **THEN** SHALL 自己连上并进入聊天页，SHALL NOT 要求重新登录

#### Scenario: 点通知打开时没网
- **WHEN** 手机没有网，用户点了一条「开会」的通知，App 从关着的状态打开；之后连上网点「重试」
- **THEN** SHALL 打开「开会」的详情页

#### Scenario: 登录真的失效了
- **WHEN** 用户在别处改了密码，本机的登录已失效，有网时打开 App
- **THEN** SHALL 到登录页

#### Scenario: 服务端正在出错
- **WHEN** 启动时服务端返回 503
- **THEN** SHALL 显示「连不上」页，登录 SHALL 留着
