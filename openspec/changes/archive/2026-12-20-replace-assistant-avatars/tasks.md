> 备注：2026-12-20 已随 PR #75 合并并发布（release `app-v1.0.0-68cc30b2`）。任务 5.2 的真机人工验证尚未做：飞行模式下选择器可用、旧版选 🚀 后升级显示默认头像、重启后保持所选头像、17–20 号办公图标在聊天里是否显得怪。做的时候勾掉 5.2；图标显得怪就换成别的中性人像，规格不用改。

## 1. 准备图片和声明

- [x] 1.1 按 design.md 决策 3 的参数，用 DiceBear 接口（固定 `9.x`）导出除品牌图标以外的 19 张，即 `suit_1`–`suit_8`、`line_1`–`line_4`、`neutral_1`–`neutral_3`、`icon_briefcase`、`icon_clock`、`icon_pen`、`icon_laptop`，共 19 张 256×256 PNG，放进 `frontend/assets/images/avatars/`，文件名与标识一致。验证：目录下有这 19 个文件，用 `sips -g pixelWidth -g pixelHeight` 逐个检查均为 256×256，并逐张打开目检没有损坏或接口报错的内容。
- [x] 1.2 用 `sips -Z 256` 把 `frontend/ios/Runner/Assets.xcassets/AppIcon.appiconset/Icon-App-1024x1024@1x.png` 缩成 `brand.png`，放进同一目录。验证：文件存在且为 256×256，目检是靛蓝底加白色星光对话气泡。
- [x] 1.3 在同一目录写 `NOTICE.md`，按 design.md 决策 5 列出 Avataaars、Lorelei、Icons（Bootstrap Icons）和品牌图标四项；MIT 许可证正文到 Bootstrap Icons 官方仓库的 LICENSE 文件取原文，逐字粘贴，不凭记忆写。验证：文件含这四项；MIT 正文与官方仓库一致（给出核对的网址）；如果仍连不上 `avataaars.com`，在文件里如实写「条款来自 DiceBear 许可证页面和导出文件的元数据，未核对作者官网原文」。
- [x] 1.4 在 `frontend/pubspec.yaml` 的 `assets:` 下登记 `assets/images/avatars/`。验证：`flutter pub get` 成功；任务 2.1 的测试能读到每一张图。
- [x] 1.5 统计 20 张图的总大小。验证：用 `du` 或 `ls -l` 得出数字，写进 PR 描述；超过 1 MB 就停下来跟用户商量。

## 2. 头像定义与存储

- [x] 2.1 先写测试（`frontend/test/avatar_names_test.dart` 改写，必要时拆出新文件），先让它们失败：秘书头像恰好 20 个、标识唯一、顺序与 design.md 决策 3 的表一致；中英文名称都非空，英文名不含汉字；每个头像的图片文件都能从应用资源里读出来；默认是 `suit_1`；存了不认识的标识时回退默认；只存在旧键 `ai_avatar_index` 时显示默认头像；用户头像的序号存取行为不变。验证：运行 `flutter test test/avatar_names_test.dart`，实现前红、实现后绿。
- [x] 2.2 改 `frontend/lib/widgets/avatar_widget.dart`：秘书头像定义改为「标识 + 图片路径 + 名称」，用户头像的 emoji 定义和序号存储原样保留；秘书头像的选择改存标识，新键 `assistant_avatar_id`，旧键不读不删。验证：任务 2.1 中关于定义、默认、回退、旧键的测试通过。
- [x] 2.3 秘书头像组件改为圆形裁切显示图片，保留尺寸参数，去掉对它无意义的字号参数。验证：用 widget 测试在 80、36、32 三个尺寸下渲染，确认能找到图片且不抛异常；`flutter analyze` 没有新增问题。
- [x] 2.4 秘书头像选择器列出 20 个图片头像，仍为每行 4 个，选中有描边，名称显示在下方，「确认」才生效。验证：widget 测试覆盖「打开后有 20 项」「选中并确认后秘书头像变化」「选中后不确认就关闭，头像不变」「选中后用户头像不变」。

## 3. 文案

- [x] 3.1 在 `frontend/lib/l10n/app_zh.arb` 和 `app_en.arb` 里删除 8 个旧秘书头像名称（`avatarAiAssistant`、`avatarRobotArm`、`avatarIdea`、`avatarCrystalBall`、`avatarStar`、`avatarBrain`、`avatarRocket`、`avatarRainbow`），按 design.md 决策 3 的表新增 20 个名称，中英文一起写，然后运行 `flutter gen-l10n`。验证：`test/l10n_parity_test.dart` 和 `test/no_hardcoded_cjk_test.dart` 通过；生成的 `app_localizations*.dart` 一并提交；`grep` 确认代码里没有残留对旧 8 个名称的引用。

## 4. 页面接入与文档

- [x] 4.1 把聊天页顶部、消息气泡、「关于」页、「我的」页入口行 4 处对秘书头像组件的调用，改成新的参数。验证：`flutter analyze` 无错误；`test/about_page_test.dart` 和现有聊天、设置相关测试仍然通过。
- [x] 4.2 更新 `docs/architecture.md` 里描述头像组件的一行，补一句「秘书头像为打包图片，用户头像为 emoji」。验证：阅读该处，确认和代码现状一致。

## 5. 整体验证

- [x] 5.1 在 `frontend/` 下运行 `flutter analyze` 和 `flutter test`。验证：两个命令都通过，没有被跳过的头像相关测试。
- [ ] 5.2 在模拟器或真机上逐项人工验证并记录结果：浅色和深色下，聊天页顶部、消息气泡、「关于」页、「我的」页入口行、选择器里的头像都显示正常；切到英文后名称为英文；开启飞行模式后选择器仍能打开并选择；先装旧版并把秘书头像选成 🚀，再升级到新版，显示默认头像；重启后保持所选头像。同时看一眼 17–20 号办公图标在聊天里是否显得怪，如果怪，就按 design.md 的风险处理换成别的中性人像。验证：每一项在 PR 描述里写明「已验证」或「未验证」，不得省略。
- [x] 5.3 运行 `openspec validate replace-assistant-avatars --strict`。验证：输出通过。
