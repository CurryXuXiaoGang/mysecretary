## Context

动机和范围见 `proposal.md`；要求见 `specs/user/profile-settings/spec.md`。以下只写和做法有关的现状。

- 现在的头像是 `frontend/lib/widgets/avatar_widget.dart` 里的 emoji 列表：用户头像 32 个（职业、动物等），秘书头像 8 个。选择结果用 `SharedPreferences` 存**序号**（键 `user_avatar_index`、`ai_avatar_index`），越界时取最近的合法值。
- 秘书头像出现在 4 处：聊天页顶部（36px）、消息气泡旁（32px）、「关于」页（80px）、「我的」页入口行（36px），外加选择器里的网格（56px）。
- 仓库里没有任何图片资源：`frontend/assets/images/` 和 `assets/icons/` 都只有 `.gitkeep`；`pubspec.yaml` 已登记这两个目录，但没有 `flutter_svg`。
- 后端 `users.avatar_url` 字段存在、也在 `GET /users/me` 里返回，但客户端从不使用；用户头像和秘书头像都只存本机。
- 我这边没有生图工具，不能直接画图。

## Goals / Non-Goals

**Goals:**

- 秘书头像换成 20 张图片，运行时零网络依赖，授权干净。
- 以后调整头像列表（增删、换顺序）不会让老用户的选择错位。

**Non-Goals:**

- 不抽象成「头像主题」或「可远程更新的头像包」。20 张图随 App 发布，要换就发新版。
- 不把用户头像改成图片。用户头像继续用现有 emoji 列表和序号存储，一行都不动。
- 不在应用里新增「第三方素材」页面（理由见决策 5）。

## Decisions

### 1. 图片怎么来：用 DiceBear 生成后导出 PNG，打包进 App

用 DiceBear 的 HTTP 接口（固定版本 `9.x`）按固定参数生成，导出 256×256 PNG，提交进仓库。选它的原因：风格统一、参数可复现、授权清楚，不用我手绘。

放弃的方案：

- **运行时调 DiceBear 接口取图**：用户断网就没头像，还要给图片服务做可用性和隐私考虑（请求会泄露设备 IP）；规格也要求断网可用。
- **我用代码手绘矢量人物**：质量没把握，容易显得业余，正是这次要消除的「怪怪的」。
- **用户用自己的 AI 生图工具出图**：效果可能最好，但要用户动手，授权也要用户自己负责。DiceBear 路线已让用户看过预览并认可。
- **同时用 Notionists、Open Peeps**：预览时被淘汰，衣服随机（背包、闪电 T 恤），圆形裁切后脸偏小，没法固定成商务形象。

### 2. 导出 PNG 而不是 SVG

项目没有 `flutter_svg`，为 20 张小图新增依赖不值得；PNG 直接用 Flutter 自带的图片组件。最大显示 80px，按 3 倍屏是 240px，256px 够用。

### 3. 20 张图的构成和固定参数

编号即稳定标识，文件名与标识相同（`frontend/assets/images/avatars/<标识>.png`）。接口前缀均为 `https://api.dicebear.com/9.x/<风格>/png?size=256`。

西装款（风格 `avataaars`）共用参数：`clothing=blazerAndShirt&clothesColor=262e33&facialHairProbability=0&mouth=twinkle&eyes=default&eyebrows=defaultNatural&accessoriesColor=262e33`。

| 序号 | 标识 | 中文名 | 英文名 | 独有参数 |
|---|---|---|---|---|
| 1 | `suit_1` | 短发眼镜 | Bob with glasses | `seed=a1&top=bob&hairColor=2c1b18&skinColor=ffdbb4&accessories=prescription02&accessoriesProbability=100&backgroundColor=e0e7ff` |
| 2 | `suit_2` | 直发 | Straight hair | `seed=a2&top=straight01&hairColor=4a312c&skinColor=edb98a&accessoriesProbability=0&backgroundColor=ffe4e6` |
| 3 | `suit_3` | 丸子头 | Hair bun | `seed=a3&top=bun&hairColor=2c1b18&skinColor=ffdbb4&accessories=round&accessoriesProbability=100&backgroundColor=dcfce7` |
| 4 | `suit_4` | 中长发 | Mid-length hair | `seed=a4&top=longButNotTooLong&hairColor=724133&skinColor=ffdbb4&accessoriesProbability=0&backgroundColor=fef3c7` |
| 5 | `suit_5` | 男士眼镜 | Man with glasses | `seed=a5&top=shortFlat&hairColor=2c1b18&skinColor=ffdbb4&accessories=prescription01&accessoriesProbability=100&backgroundColor=e0e7ff` |
| 6 | `suit_6` | 男士短发 | Man, short hair | `seed=a6&top=theCaesarAndSidePart&hairColor=2c1b18&skinColor=edb98a&accessoriesProbability=0&backgroundColor=e0f2fe` |
| 7 | `suit_7` | 男士微卷 | Man, wavy hair | `seed=a7&top=shortWaved&hairColor=4a312c&skinColor=ffdbb4&accessoriesProbability=0&backgroundColor=ede9fe` |
| 8 | `suit_8` | 长卷发 | Long curly hair | `seed=a8&top=curvy&hairColor=2c1b18&skinColor=ffdbb4&accessoriesProbability=0&backgroundColor=ffe4e6` |

线条款（风格 `lorelei`，共用 `beardProbability=0`）：

| 序号 | 标识 | 中文名 | 英文名 | 独有参数 |
|---|---|---|---|---|
| 9 | `line_1` | 线条·圆框 | Line art, round glasses | `seed=Amy&backgroundColor=e0e7ff&glassesProbability=100` |
| 10 | `line_2` | 线条·清爽 | Line art, clean | `seed=Sophia&backgroundColor=ffe4e6&glassesProbability=0` |
| 11 | `line_3` | 线条·眼镜 | Line art, glasses | `seed=Daniel&backgroundColor=dcfce7&glassesProbability=100` |
| 12 | `line_4` | 线条·柔和 | Line art, soft | `seed=Emma&backgroundColor=fef3c7&glassesProbability=0` |

中性款：

| 序号 | 标识 | 中文名 | 英文名 | 来源和参数 |
|---|---|---|---|---|
| 13 | `neutral_1` | 中性·碎发 | Neutral, layered hair | `avataaars`，共用参数加 `hairColor=2c1b18&skinColor=ffdbb4&seed=n1&top=shaggyMullet&accessoriesProbability=0&backgroundColor=e0f2fe` |
| 14 | `neutral_2` | 中性·圆框 | Neutral, round glasses | 同上，`seed=n2&top=shavedSides&accessories=round&accessoriesProbability=100&backgroundColor=ede9fe` |
| 15 | `neutral_3` | 中性·黑框 | Neutral, dark frames | 同上，`seed=n4&top=shaggy&accessories=prescription01&accessoriesProbability=100&backgroundColor=fef3c7` |
| 16 | `brand` | 星光气泡 | Sparkle bubble | 取自 iOS 应用图标 `frontend/ios/Runner/Assets.xcassets/AppIcon.appiconset/Icon-App-1024x1024@1x.png`，用 `sips -Z 256` 缩到 256px |
| 17 | `icon_briefcase` | 公文包 | Briefcase | 风格 `icons`：`seed=b&icon=briefcase&backgroundColor=9fa8da` |
| 18 | `icon_clock` | 时钟 | Clock | `seed=c&icon=clock&backgroundColor=80cbc4` |
| 19 | `icon_pen` | 钢笔 | Pen | `seed=d&icon=pen&backgroundColor=ce93d8` |
| 20 | `icon_laptop` | 笔记本电脑 | Laptop | `seed=e&icon=laptop&backgroundColor=90caf9` |

默认头像是 `suit_1`。选择器按上表顺序排列，每行 4 个，共 5 行；3 组之间不加分隔标题，保持和用户头像选择器同样的单一网格。

图片提交后就是最终产物，不在仓库里放生成脚本；上表就是复现记录。

### 4. 存稳定标识，不再存序号；旧序号直接作废

秘书头像改存**标识字符串**（新键 `assistant_avatar_id`），读到不认识的标识就回退默认头像。旧键 `ai_avatar_index` 不再读取，也不删除。

原因：旧的 8 个 emoji 和新的 20 张图没有任何对应关系，沿用序号会让选过 🚀（序号 6）的用户莫名其妙变成第 7 号头像。用标识还能让以后增删、换顺序都不影响已有选择。不删旧键是因为：删除要多写代码，留着无害，万一回滚到旧版本，用户原来的选择还在。

放弃的方案：

- **沿用序号，把旧序号映射到新头像**：8 个旧项都是科技概念物件，没有合适的对应，硬映射毫无意义。
- **加载时迁移并删除旧键**：多一段只跑一次的代码，还让回滚失去旧选择，不值得。

### 5. 版权声明随 App 打包，不新增 App 内页面

在 `frontend/assets/images/avatars/` 里放一份 `NOTICE.md`，内容有四项：

- Avataaars：作者 Pablo Stanley，条款「Free for personal and commercial use」；
- Lorelei：作者 Lisa Wischofsky，CC0 1.0；
- Icons：基于 Bootstrap Icons，MIT，版权 The Bootstrap Authors，附完整许可证正文；
- 品牌图标：本项目自有。

依据：DiceBear 许可证页面（`https://www.dicebear.com/licenses/`）列出了这几个风格的许可，导出的 SVG 自带的元数据里也写明 Avataaars 是「Free for personal and commercial use」。作者官网 `avataaars.com` 我在这台电脑上连不上（连接被重置），没有核对到原文。唯一明确要求附带声明的是 MIT 的办公图标，打进 App 包里的 `NOTICE.md` 即满足「声明随作品一起分发」。

放弃的方案：在「关于」页加「第三方素材」列表。当前没有任何一项要求在界面里署名，加页面是多余的。

### 6. 显示：圆形裁切，背景色画在图里

图片自带背景色，界面里只做圆形裁切和固定尺寸，不再叠加渐变底色。现有头像定义里有一个渐变色字段，实际渲染时从未使用，新的图片头像不带这个字段。

深色界面下，浅色粉彩底的圆形头像是小面积色块，按设计稿不额外处理；实机在深色下确认一遍即可，见任务。

## 与旧文档或旧设计不一致的地方

- `docs/architecture.md` 描述头像组件的那一行要同步（它只写了组件名，需补一句「秘书头像为打包图片，用户头像为 emoji」）。
- 旧做法里秘书头像和用户头像共用同一种定义和存储方式（emoji + 序号）；新做法两者分开：秘书头像存标识、用图片，用户头像不变。
- 现有 `avatar_names_test.dart` 假设所有头像都是 emoji 定义，需要改成分别覆盖两套。

## Risks / Trade-offs

- **插画秘书配 emoji 用户，风格可能不协调** → 预览时看着可以接受；这次只换秘书头像，上线后看实际效果，再决定用户头像要不要换（另开变更）。
- **17–20 是办公图标，是物件不是人** → 用户之前反感「机械臂、创意」这类物件，担心同样的怪感；预览里用户没有反对。实机看了觉得怪，就把这 4 张换成别的中性人像，总数仍是 20，不影响规格。
- **13–15 的「中性」是发型上的中性，不能保证所有人都看不出性别** → 规格里只说「中性款」，没有承诺具体性别；不满意就换参数重导。
- **Avataaars 的授权原文没核对到** → 见决策 5。DiceBear 页面和 SVG 元数据两处一致，风险低；如果之后能访问官网，再对一遍原文。
- **`pubspec.yaml` 的资源目录不递归** → `assets/images/` 只包含该目录下的直接文件，不含子目录。需要单独登记 `assets/images/avatars/`，漏了会在运行时找不到图。任务里用测试读取每张图来兜底。
- **老用户的旧选择作废** → 这是预期行为，已在规格里写成场景；线上活跃用户很少，影响面小。
- **包体增加** → 20 张 256px PNG，预计共几百 KB，任务里量一下实际大小。

## Migration Plan

只有客户端发版，后端、数据库、部署都不动。

1. 合并后随下一次正常的 Android/iOS 构建发布。
2. 升级后第一次打开，所有用户显示默认头像 `suit_1`；用户在「我的」页重选后写入新键。
3. 回滚：发回旧版本即可。旧键没被删，旧版本里用户原来的 emoji 选择仍在；新键在旧版本里是无用数据，不影响运行。
