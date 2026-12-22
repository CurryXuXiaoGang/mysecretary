## Context

动机和范围见 `proposal.md`；要求见 `specs/user/profile-settings/spec.md`。以下只写和做法有关的现状。

- 用户头像现在是 `frontend/lib/widgets/avatar_widget.dart` 里的 32 个 emoji（`avatarOptions`），选择结果用 `SharedPreferences` 存**序号**（键 `user_avatar_index`，默认 0，越界取最近的合法值）。渲染是一个不带底色、不裁圆的 emoji 文字。
- 秘书头像已在上一次变更（`replace-assistant-avatars`）里换成 20 张打包图片：有图片头像定义、圆形裁切的图片组件、网格选择器，存稳定标识（键 `assistant_avatar_id`）。用户头像换成图片后和它完全同构。
- 用户头像只出现在两处：「我的」页顶部 64px（点它换头像）、聊天里自己的消息旁 32px。「我的」页「助手设置」里的头像入口行有一个「用户」分支，但唯一的调用点传的是秘书，这个分支从未执行。
- 素材目录 `frontend/assets/images/avatars/` 已登记在 `pubspec.yaml`（不递归，文件直接放在该目录下即可），里面有一份 `NOTICE.md` 声明素材来源和授权。
- 后端 `users.avatar_url` 字段存在、也在 `GET /users/me` 里返回，但客户端从不使用；两种头像都只存本机。
- 主干（`origin/main`）在这条分支之后又前进了：设置页、消息气泡、两份 ARB、`docs/architecture.md` 都有改动，还多了 `openspec/` 下的产品、设计、架构三份基线文档。动手写代码前要先把分支更新到最新主干。
- 我这边没有生图工具，不能直接画图；上一次已经验证过 DiceBear 能用。

## Goals / Non-Goals

**Goals:**

- 用户头像换成 12 张图片，运行时零网络依赖，授权干净，和秘书头像同一画风，整体是「主人、老板」的形象。
- 聊天里秘书和用户的头像一眼能分开，不会被当成同一个人。
- 以后调整头像列表（增删、换顺序）不会让老用户的选择错位。

**Non-Goals:**

- 不做「头像主题」或「可远程更新的头像包」，12 张图随 App 发布，要换就发新版。
- 不做性别或风格筛选，选择器就是一个 12 格网格。
- 不把秘书头像和用户头像合并成同一个列表；它们是两份独立的列表、两个存储键。

## Decisions

### 1. 图片怎么来：沿用 DiceBear 的 Avataaars，导出 PNG 打包

用 DiceBear 9.x 的 HTTP 接口生成风格 `avataaars`，固定参数，导出 256×256 PNG，提交进仓库。为什么用 DiceBear、为什么导出 PNG 而不是 SVG，理由和 `replace-assistant-avatars` 的决策 1、2 完全一样，这里不重复。图片提交后就是最终产物，不在仓库里放生成脚本；下面的参数表就是复现记录。

放弃的方案：

- **线条款（Lorelei）做深色底**：线条是黑色的，画在深色背景上，头发和轮廓会糊成一团，预计看不清。没有实测，因为这次的方向本来就是和秘书的西装款一脉相承。
- **用 Bootstrap 图标（皇冠、钥匙、公文包之类）当「主人」的象征**：你要的是和秘书风格类似的人像；而且上一次用户对「机械臂、创意」这类物件头像有明显反感。
- **留几个动物 emoji 当「趣味款」**：不留，三种风格混在一个选择器里正是现在「不太好」的原因。

### 2. 12 张图的构成和固定参数

编号即稳定标识，文件名与标识相同（`frontend/assets/images/avatars/<标识>.png`）。接口前缀为 `https://api.dicebear.com/9.x/avataaars/png?size=256`，共用参数：`facialHairProbability=0&eyes=default&accessoriesColor=262e33&mouth=twinkle`。其余参数每张不同，见下表。

| 序号 | 标识 | 中文名 | 英文名 | 独有参数 |
|---|---|---|---|---|
| 1 | `owner_1` | 短发 | Short hair | `seed=u1&top=shortFlat&hairColor=2c1b18&skinColor=ffdbb4&clothing=blazerAndShirt&clothesColor=262e33&eyebrows=flatNatural&accessoriesProbability=0&backgroundColor=1e293b` |
| 2 | `owner_2` | 卷发圆框 | Curly hair, round glasses | `seed=u2&top=shortCurly&hairColor=4a312c&skinColor=edb98a&clothing=blazerAndShirt&clothesColor=262e33&eyebrows=defaultNatural&accessories=round&accessoriesProbability=100&backgroundColor=1e3a5f` |
| 3 | `owner_3` | 齐刘海波波头 | Bob with bangs | `seed=u3&top=miaWallace&hairColor=2c1b18&skinColor=ffdbb4&clothing=blazerAndShirt&clothesColor=262e33&eyebrows=flatNatural&accessoriesProbability=0&backgroundColor=14532d` |
| 4 | `owner_4` | 银发黑框 | Silver hair, dark frames | `seed=u4&top=theCaesar&hairColor=e8e1e1&skinColor=ffdbb4&clothing=blazerAndShirt&clothesColor=262e33&eyebrows=defaultNatural&accessories=prescription01&accessoriesProbability=100&backgroundColor=3f3f46` |
| 5 | `owner_5` | 蓝西装 | Navy blazer | `seed=u5&top=shortRound&hairColor=2c1b18&skinColor=edb98a&clothing=blazerAndSweater&clothesColor=25557c&eyebrows=flatNatural&accessoriesProbability=0&backgroundColor=334155` |
| 6 | `owner_6` | 灰西装眼镜 | Grey blazer, glasses | `seed=u6&top=frizzle&hairColor=724133&skinColor=ffdbb4&clothing=blazerAndShirt&clothesColor=929598&eyebrows=defaultNatural&accessories=prescription02&accessoriesProbability=100&backgroundColor=7c2d12` |
| 7 | `owner_7` | 长发浅灰西装 | Long hair, light blazer | `seed=u7&top=straight02&hairColor=4a312c&skinColor=ffdbb4&clothing=blazerAndShirt&clothesColor=e6e6e6&eyebrows=flatNatural&accessoriesProbability=0&backgroundColor=1e293b` |
| 8 | `owner_8` | 翻领毛衣 | Collared sweater | `seed=u8&top=theCaesarAndSidePart&hairColor=724133&skinColor=edb98a&clothing=collarAndSweater&clothesColor=3c4f5c&eyebrows=defaultNatural&accessoriesProbability=0&backgroundColor=0f766e` |
| 9 | `owner_9` | 墨镜 | Sunglasses | `seed=u9&top=shortFlat&hairColor=4a312c&skinColor=ffdbb4&clothing=blazerAndShirt&clothesColor=262e33&eyebrows=flatNatural&accessories=sunglasses&accessoriesProbability=100&backgroundColor=0f172a` |
| 10 | `owner_10` | 波波头墨镜 | Bob with sunglasses | `seed=u10&top=miaWallace&hairColor=4a312c&skinColor=edb98a&clothing=blazerAndShirt&clothesColor=262e33&eyebrows=defaultNatural&accessories=wayfarers&accessoriesProbability=100&backgroundColor=44403c` |
| 11 | `owner_11` | 银发墨镜 | Silver hair, sunglasses | `seed=u11&top=shortCurly&hairColor=e8e1e1&skinColor=ffdbb4&clothing=blazerAndSweater&clothesColor=25557c&eyebrows=flatNatural&accessories=sunglasses&accessoriesProbability=100&backgroundColor=115e59` |
| 12 | `owner_12` | 方框墨镜 | Wayfarer shades | `seed=u12&top=frizzle&hairColor=a55728&skinColor=edb98a&clothing=blazerAndShirt&clothesColor=929598&eyebrows=defaultNatural&accessories=wayfarers&accessoriesProbability=100&backgroundColor=1e1b4b` |

分组：1–4 同款黑西装；5–8 换西装颜色；9–12 戴墨镜。默认头像是 `owner_1`。选择器按上表顺序排列，每行 4 个，共 3 行，不加分组标题，保持和现有选择器同样的单一网格。

表情统一用 `mouth=twinkle`（含蓄的微笑，和秘书一致）。试过 `smile`，在这套画风里是张嘴大笑，不像老板；试过 `default`，是一张微张的小嘴，不够沉稳。

### 3. 怎么和秘书区分，又不撞脸

- **背景全部是深色。** 12 个背景色的相对亮度最高 0.142（`0f766e`），秘书人像头像的 6 种粉彩底最低 0.802。聊天里左边浅底、右边深底，一眼就分得开。「深色」的判定标准写进测试：每张图左上角像素的相对亮度不超过 0.2。
- **避开秘书「中性款」的三个发型。** 预览的第一版用了 `shaggyMullet`、`shavedSides`、`shaggy`，其中有一张和秘书的「中性·碎发」是同一发型、同一发色、同一身西装，只有背景不同，会被当成同一个人。所以这三个发型全部换掉，改用 `miaWallace`、`shortCurly`、`frizzle`。
- 仍然和秘书共用的发型只有两种：`shortFlat`（1、9，秘书的男士眼镜也是）、`theCaesarAndSidePart`（8，秘书的男士短发）。靠眼镜、衣服颜色和深色背景拉开。

放弃的方案：给用户头像加一圈主色描边来区分。背景色已经够用，描边要多一层界面逻辑，还要处理深浅两种界面主题。

### 4. 存稳定标识，不再存序号；旧序号直接作废

用户头像改存**标识字符串**（新键 `user_avatar_id`），读到不认识的标识就回退默认头像 `owner_1`。旧键 `user_avatar_index` 不再读取，也不删除。

原因和上一次相同：旧的 32 个 emoji 和新的 12 张图没有任何对应关系，沿用序号的话，选过 🦊（序号 18）的用户会因为越界被固定到最后一张，序号 3 的用户则莫名其妙变成第 4 张。用标识还能让以后增删、换顺序都不影响已有选择。不删旧键是因为：删除要多写代码，留着无害，万一回滚到旧版本，用户原来的选择还在。

放弃的方案：把旧序号映射到最接近的新头像（旧项是职业、动物，新项是西装人像，没有合适的对应）；加载时迁移并删除旧键（多一段只跑一次的代码，还让回滚失去旧选择）。

### 5. 复用秘书头像已有的图片头像组件和选择器，不复制一份

秘书头像那边已有「图片头像定义（标识 + 名称 + 文件）、圆形裁切的图片组件、网格选择器」。用户头像和它完全同构，所以把这三样泛化成通用的，两种头像共用，而不是再抄一份用户专用的：

- 用户头像的定义列表就是 12 个同样的定义对象；
- 头像状态里的用户部分从「序号」改成「标识」，设置页按标识读写；
- 选择器统一为「列表、当前标识、标题」三个参数，返回选中的标识；
- 删除 32 个 emoji 的定义、emoji 渲染组件，以及用户头像组件上已无用处的字号参数；两个调用点（设置页顶部、消息气泡）一起去掉这个参数；
- 头像入口行里从未被执行的「用户」分支一并删除，入口行只剩秘书一种，不再需要「是否秘书」这个参数。

这会同时动到秘书头像的代码（泛化改名），但行为不变，秘书头像现有的测试保持通过就是验证。

### 6. 版权声明：沿用同一份，补上说明

12 张全部来自 Avataaars，授权条款和秘书头像里的 Avataaars 一样（见 `NOTICE.md`），不新增来源。`NOTICE.md` 要改三处：文件头「20 张」改为「32 张」，表里补一行 `owner_1.png` – `owner_12.png`，生成参数的指引补上本变更的归档位置。

## 与旧文档或旧设计不一致的地方

- `replace-assistant-avatars` 的 `design.md`（已归档，不改）写着「用户头像继续用现有 emoji 列表和序号存储，一行都不动」，被本变更取代。
- `docs/architecture.md` 的头像那一行写着「用户头像是 emoji，按序号存在本机」，要改成「两种头像都是打包图片，按标识存在本机」。该文件在主干上有改动，要在更新到最新主干后再改。
- 主干上的基线文档 `openspec/design.md` 第 1 节把「emoji 头像配色表（`widgets/avatar_widget.dart`）」列为不写裸色值的例外之一。emoji 配色表随本变更删除，这条例外要去掉。主干上的 `openspec/prd.md`、`openspec/arch.md` 没有提到头像。
- `frontend/assets/images/avatars/NOTICE.md` 写「本目录的 20 张头像」，见决策 6。
- `frontend/lib/widgets/avatar_widget.dart` 开头的注释和 `avatar_names_test.dart` 都假设「用户头像是 emoji 定义」，要改成 12 个图片定义。`assistant_avatar_test.dart` 里「用户头像仍按序号保存」的测试要改成按标识。

## Risks / Trade-offs

- **12 张里偏男性的占多数** → 这套画风的发型有限，真正看不出性别的大约是 2、3、6、10 这几张；规格里只写「尽量看不出明显性别」，没有承诺具体比例。实机看了觉得偏，就换发型参数重导，不影响规格。
- **深色界面下，深底圆形头像的边缘不明显** → 深色界面的页面背景是 `#0F1011`，`owner_9` 的背景是 `0f172a`，几乎一个色。头像里的人脸和头发仍然看得清，但圆的边缘会融进页面。任务里要在深色下实机看一遍；觉得糊，就把背景色调亮一档，规格只要求「深色」，不受影响。
- **戴墨镜的 4 张在 32px 的小图里可能显得「装」** → 没法在这台电脑上看实机效果，任务里要在手机上看一遍；觉得怪就换成别的，总数仍是 12。
- **Avataaars 的授权原文没核对到** → 和上一次一样，见 `replace-assistant-avatars` 的决策 5。DiceBear 页面和导出文件的元数据两处一致，风险低。
- **老用户的旧选择作废** → 预期行为，已在规格里写成场景；线上活跃用户很少，影响面小。
- **主干已前进，设置页和消息气泡有可能冲突** → 先更新到最新主干再动手，冲突在那时一次解决。
- **包体增加** → 12 张 256px PNG，预计共 150 KB 左右，任务里量一下实际大小。

## Migration Plan

只有客户端发版，后端、数据库、部署都不动。

1. 合并后随下一次正常的 Android/iOS 构建发布。
2. 升级后第一次打开，所有用户显示默认头像 `owner_1`；用户在「我的」页重选后写入新键。
3. 回滚：发回旧版本即可。旧键没被删，旧版本里用户原来的 emoji 选择仍在；新键在旧版本里是无用数据，不影响运行。
