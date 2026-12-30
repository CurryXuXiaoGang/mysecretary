## Context

见 proposal.md。转写接口（`/api/voice/transcribe`，WebSocket）和识别流程是现成的，手机在用，协议不变。网页的访问令牌在脚本读不到的 Cookie 里，浏览器也不能给 WebSocket 加请求头，所以现在的握手规则（只认 `Authorization` 头、`X-Test-Account` 头）网页都满足不了。

2026-12-27 在真 Chrome 里验证过：握手会自动带上登录 Cookie 和 `Origin`；麦克风是 48 kHz，把 `AudioContext` 定成 16 kHz 后浏览器自己换算，正好每秒 32000 字节；握手被拒时脚本只知道连接失败（代码 1006），看不到状态码；这台 Mac 上有本机的中文声音。

## Goals / Non-Goals

**Goals：** 手机的接法一字不动；网页不多拿到任何令牌；音频仍只在内存里转发。

**Non-Goals：** 改识别服务和协议；网页模仿「按住上滑取消」。

## Decisions

### D1 握手认 Cookie，同时校验来源
握手和普通请求共用一段取令牌的代码：有 `Authorization` 头只看它，否则用登录 Cookie，并要求 `Origin` 是秘书自己。握手虽然是 `GET`，也要校验：Cookie 对所有子域有效，而浏览器不限制别的网站发起 WebSocket，不校验的话 `blog.curryxu.com` 上的脚本就能用用户的身份连进来。
- 放弃先用接口换一张一次性票据再连：多一个接口和一份要过期的状态，防的是同一件事。
- 放弃把令牌放进地址：会进负载均衡的访问日志。

### D2 测试账户用地址参数 `?test=1`
只有这个握手认。服务端照样核对名单，它不是权限凭证，写在地址里没有风险。放弃用 WebSocket 子协议传：要在应答里回显，绕弯。

### D3 点一下开始、再点一下结束
电脑上一直按着鼠标说话很累；手机浏览器里长按会弹出系统菜单。放弃和手机一样的按住说话。取消用按钮，不用上滑。

### D4 录音处理
- `AudioContext` 定为 16 kHz，一小段 `AudioWorklet` 把采样转成 16 位整数，主线程攒够 100 毫秒发一块（和手机一样）。工作脚本单独成文件，不能内联：现有的 CSP 不允许 `data:` 脚本。
- 点击时先建 `AudioContext` 再请求麦克风：Safari 要求在点击里启动声音。
- 拿到麦克风以后才连服务端：第一次要等用户点「允许」，先连上的话服务端 10 秒听不到声音就断了。连上之前录到的先留着，连上补发。从麦克风打开算起 10 秒还没连上（包括声音脚本一直下不完），就关掉麦克风、说用不了，不让人一直白说。
- 正在问能不能用麦克风时切走看一眼，不算取消，回来点了「允许」直接开始录；允许的时候人还没回来，就不录。
- 录到一半麦克风断开（拔掉、蓝牙断了）：马上停，不接着录空的。
- 录的时候请浏览器别让屏幕自动锁上：点一下就松手，手机 30 秒没人碰就锁屏，说不满 60 秒。不支持的浏览器就算了。
- Firefox 147 及更早不能把 48 kHz 的麦克风接到 16 kHz 上（[bug 1674892](https://bugzilla.mozilla.org/show_bug.cgi?id=1674892)，148 修好），这时提示语音暂时不可用。放弃自己写换算：为少数旧版本多一段要调的代码。
- 不加依赖。

### D5 连不上时续期一次再重连
脚本看不到失败原因，所以连不上就先发一个普通请求（`/users/me`）：登录过期会照平时那样续期，续不了去登录页；请求成了再连一次，还连不上才提示。每次录音最多一次，和手机一致。

### D6 说到一半出错，保留已识别的文字
手机现在是恢复成录音前的样子。网页一次常常说得更长，全丢可惜，所以留下。手机这次不改。

### D7 朗读默认关，不用账号上的开关
账号上的「语音播报」默认是开的，直接沿用的话，电脑上收到第一条回复就会突然出声。所以网页单独记在这个浏览器里，默认关。
- 朗读用浏览器自带的 `speechSynthesis`，只选标明在本机合成的声音，免得把回复内容送给第三方。有些 Windows 上只有联网的声音，这时开关打不开并说明原因。
- 声音优先取浏览器默认的那个，没有就取这种语言平时用的（苹果设备上的 Tingting、Samantha），再没有取第一个：苹果设备一种语言有一二十个声音，排在最前面的是搞怪的。粤语的声音不用：拿它读普通话听不懂。新开的 Chrome 第一次给声音列表要 1 到 1.6 秒，所以最多等 5 秒，到了就往下走。语速用浏览器默认值：手机的 0.55 是另一套刻度。
- 只读本页收到的回复。全文交给浏览器前先按句子切开：太长的一段在 Chrome 里会读到一半停住。英文句号后面是空格加大写字母才算一句完了，编号、小数、「a.m.」和网址不会被切碎。

### D8 网页响应头
CSP 的 `connect-src` 写明秘书自己的 `wss://` 地址：各浏览器对 `'self'` 算不算 WebSocket 说法不一（[webappsec-csp #7](https://github.com/w3c/webappsec-csp/issues/7)）。

### D9 任务备注的链接
只认 `https://`，截到空白或中文标点为止，和手机的 `notes_text.dart` 同一套规则。

### D10 `inputType` 真的收下来
`POST /chat/messages` 的 `inputType` 没有校验标记，被统一的校验去掉了：手机说的消息发的是 2，存下来一直是 1。`chat/streaming-reply` 本来就规定照请求保存，所以是修一个旧问题：加上标记，2 是说的，别的都算打字，不挡消息（和使用统计 `add-usage-analytics` 同一种写法）。旧数据补不回来；使用统计的 `message_sent` 用到它。

## 影响范围

```mermaid
flowchart LR
  Composer["web 聊天输入框"]:::chg --> Voice["web/src/voice：录音、连接、朗读"]:::add
  ChatView["web 聊天区"]:::chg --> Voice
  Task["web 任务详情"]:::chg
  App["Flutter App"]:::same --> Gateway
  Voice -- "Cookie + Origin" --> Gateway["voice：握手"]:::chg
  Voice -- "续期" --> Login["登录服务"]:::same
  Gateway --> Token["common：从请求取令牌"]:::chg
  Token --> Session["session：会话解析"]:::same
  Gateway --> Engine["voice：识别会话"]:::same --> Transcribe["Amazon Transcribe"]:::same
  Static["网页响应头"]:::chg
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef add fill:#BBF7D0,stroke:#16A34A,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937
```

```mermaid
sequenceDiagram
  participant U as 用户
  participant W as 网页
  participant L as 登录服务
  participant S as 秘书后端
  U->>W: 点麦克风
  rect rgba(250, 204, 21, 0.3)
  W->>S: WebSocket 握手（Cookie、Origin）
  S->>S: 取令牌、校验来源、解析账户
  alt 令牌过期
    S-->>W: 401，连接失败
    W->>L: 续期
    W->>S: 再连一次
  end
  end
  S-->>W: ready
  W->>S: 补发先前的录音，继续送
  S-->>W: 边识别边返回文字
  U->>W: 再点一下
  W->>S: stop
  S-->>W: 全文，放进输入框
```

| 位置 | 改什么 | 任务 |
|---|---|---|
| common：从请求取令牌 | 从守卫里提出来，握手共用 | 1.1 |
| voice：握手 | 认 Cookie、校验来源、认 `?test=1` | 1.1 |
| 网页响应头 | `connect-src` 加 `wss://` | 1.2 |
| chat：收消息 | `inputType` 不再丢掉：2 是说的，别的都算打字 | 1.1 |
| web/src/voice | 录音、连接、朗读 | 2.1、2.2、3.1 |
| web 聊天输入框 | 麦克风、录音中的样子、`inputType` | 2.3 |
| web 聊天区 | 朗读开关 | 3.1 |
| web 任务详情 | 备注里的链接 | 4.1 |

## 界面

原型：`mockups/chat-voice.html`，左右对照，可以切深色。

| 编号 | 说明 |
|---|---|
| 1 | 新增：朗读开关，在状态文字右边。关着是灰色，打开是主色；打不开的原因写在下面一行 |
| 2 | 新增：麦克风按钮，在输入框左边。输入框窄了，灰色的提示字放不下时以省略号结尾 |
| 3 | 新增：录音中的一行：秒数和「取消」 |
| 4 | 修改：录音中麦克风变成「结束」，输入框只读、文字实时出现，发送不可用 |
| 5 | 新增：语音用不了时的提示，和现在的「内容太长」同一个位置 |

任务详情页的小改：

<table><tr><th>改前</th><th>改后</th></tr><tr><td><pre>
| 备注
| 先听一遍 https://example.com/a，
| 再跟读三遍
</pre></td><td><pre>
| 备注
| 先听一遍 [1 https://example.com/a]，
| 再跟读三遍
</pre></td></tr></table>

1 修改：能点，在新标签页打开。

## 与旧文档不一致

- `openspec/arch.md` 的红线「Cookie 写请求要求 `Origin` 是秘书自己」要加上语音握手。
- `openspec/design.md` 3b 还列着网页的登录、注册、协议页，拆分登录时已经删掉，这次一起改正。
- 拆分登录时写进规格的「语音只带 Cookie 返回 401」改成能连上；当时网页没有语音，没有别的原因。

## Risks / Trade-offs

- 隐私政策写的是「使用按住说话输入时……按住期间采集」，网页是点一下 → 采集什么、发给谁、不保存，这些都没变；建议下次更新政策时把「按住期间」改成「录音期间」。改政策要升版本、重新同意，由主人定。
- 能打开 `curryxu.com` 任一子域的脚本就能带上 Cookie → 握手校验来源；每个用户同时只有一路识别，每次最长 60 秒。
- 识别按时长付费，网页让人更容易说长 → 上限不变，仍是每次 60 秒、每人一路。
- 发布那几分钟新网页可能连到旧后端 → 语音提示暂时不可用，刷新后正常。
- iPhone 的 Safari 只能在模拟器里用合成的声音测，电脑 Safari 和安卓浏览器没有测 → 放进上线后的验收。

## Migration Plan

不改数据库和配置（`app.public_url` 已经是必填项）。合并后自动部署；回滚镜像即可。
