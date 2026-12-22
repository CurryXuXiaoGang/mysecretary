## 1. 准备分支、图片和声明

- [x] 1.1 从最新主干开新分支，把本变更目录带过去：当前分支 `archive-replace-assistant-avatars` 已经以 #76 合并，不在它上面继续。先 `git fetch`，从 `origin/main` 开新分支（`openspec/changes/replace-user-avatars/` 是未提交的新文件，会随检出带过去）。验证：`git branch --show-current` 是新分支；`git merge-base --is-ancestor origin/main HEAD` 成功；变更目录里四份文档都在；`git status` 里除了这个目录没有别的改动。
- [x] 1.2 按 design.md 决策 2 的参数表，用 DiceBear 接口（固定 `9.x`）导出 12 张 256×256 PNG，放进 `frontend/assets/images/avatars/`，文件名为 `owner_1.png` – `owner_12.png`。验证：目录下有这 12 个文件；用 `sips -g pixelWidth -g pixelHeight` 逐个检查均为 256×256；逐张打开目检，没有损坏或接口报错的内容，且和预览一致（深色背景、含蓄微笑、对应的西装和眼镜）。
- [x] 1.3 更新同目录的 `NOTICE.md`：文件头「20 张」改为「32 张」；表里补一行 `owner_1.png` – `owner_12.png`，来源 Avataaars、作者和条款与现有 Avataaars 一行相同；生成参数的指引补上本变更归档后的位置（`replace-user-avatars` 的 `design.md`）。验证：阅读该文件，三处都改了，没有动 Lorelei、Icons 和品牌图标的内容，也没有新增来源。
- [x] 1.4 统计 32 张图的总大小，并确认 `frontend/pubspec.yaml` 已登记 `assets/images/avatars/`（不需要改）。验证：用 `du` 或 `ls -l` 得出数字，写进 PR 描述；新增的 12 张预计 150 KB 左右，超过 500 KB 就停下来跟用户商量。

## 2. 头像定义与存储

- [x] 2.1 先写测试，先让它们失败（改写 `frontend/test/avatar_names_test.dart` 和 `frontend/test/assistant_avatar_test.dart` 里关于用户头像的部分）：用户头像恰好 12 个、标识唯一、顺序与 design.md 决策 2 的表一致、默认是 `owner_1`；中文名与表一致，英文名与表一致且不含汉字；每张图都能从应用资源里读出来；每张图左上角像素的相对亮度不超过 0.2（在 `tester.runAsync` 里解码 PNG 取像素）；存了不认识的标识时回退默认；只存在旧键 `user_avatar_index` 时显示默认头像；选择后写入新键 `user_avatar_id`，不改旧键，也不动秘书头像的标识。验证：运行 `flutter test test/avatar_names_test.dart test/assistant_avatar_test.dart`，实现前红、实现后绿。
- [x] 2.2 改 `frontend/lib/widgets/avatar_widget.dart`，按 design.md 决策 4、5：用户头像改为 12 个图片定义，状态里的用户部分从序号改成标识，读写新键 `user_avatar_id`，旧键不读不删；把秘书头像的图片定义、圆形图片组件、选择器泛化成两种头像共用；删除 32 个 emoji 定义、emoji 渲染组件和用户头像组件上的字号参数。验证：任务 2.1 中关于定义、默认、回退、存取的测试通过；秘书头像原有的测试一个不改也仍然通过；`flutter analyze` 没有新增问题；`grep 'Color(0x' frontend/lib/widgets/avatar_widget.dart` 没有输出。
- [x] 2.3 用户头像组件显示为圆形图片，在 64px 和 32px 下都能显示。验证：widget 测试在这两个尺寸下渲染，确认能找到对应的图片资源、组件大小与参数一致、不抛异常。
- [x] 2.4 用户头像选择器列出 12 个图片头像，每行 4 个，选中有描边，名称显示在下方，点「确认」才生效。验证：widget 测试覆盖「打开后有 12 项」「选中并确认后用户头像变化」「选中后不确认就关闭，头像不变」「更换用户头像后秘书头像不变」。

## 3. 文案

- [x] 3.1 在 `frontend/lib/l10n/app_zh.arb` 和 `app_en.arb` 里删除旧的 25 个用户头像名称（`avatarProgrammer` 到 `avatarSuperhero`，32 个 emoji 共用这 25 个名称），按 design.md 决策 2 的表新增 12 个名称（键名 `userAvatarOwner1` – `userAvatarOwner12`），中英文一起写，然后运行 `flutter gen-l10n`。验证：`test/l10n_parity_test.dart` 和 `test/no_hardcoded_cjk_test.dart` 通过；生成的 `app_localizations*.dart` 一并提交；`grep` 确认代码和测试里没有残留对旧名称的引用。`avatarPickUser`（「选择我的头像」）保持不变。

## 4. 页面接入与文档

- [x] 4.1 去掉两处用户头像调用上已经没有意义的字号参数：「我的」页顶部（`settings_page.dart`）和聊天消息气泡（`message_bubble.dart`）；「我的」页的 `_pickUserAvatar` 改成按标识读写；头像入口行的 `isAi` 参数和从未被执行的用户分支一并删除，入口行只剩秘书。验证：`flutter analyze` 无错误；设置、聊天相关的现有测试仍然通过；`grep -n 'fontSize' frontend/lib/widgets/avatar_widget.dart` 和两处调用点没有输出与头像相关的结果。
- [x] 4.2 更新 `docs/architecture.md` 里描述头像的一行：改成「两种头像都是 `assets/images/avatars/` 下打包的图片，按标识存在本机」。验证：阅读该处，和代码现状一致。
- [x] 4.3 更新基线文档 `openspec/design.md` 第 1 节「样式集中，页面不写裸色值」那一条：去掉「emoji 头像配色表（`widgets/avatar_widget.dart`）」这个例外，其余例外不动。验证：`grep -n 'emoji 头像' openspec/design.md` 没有输出；任务 2.2 里 `Color(0x` 的检查已经证明这个例外确实不存在了。

## 5. 整体验证

- [x] 5.1 在 `frontend/` 下运行 `flutter analyze` 和 `flutter test`。验证：两个命令都通过，没有被跳过的头像相关测试。（实际结果：`flutter test` 580 个全过；`flutter analyze` 在含中文的工作区路径下分析服务会崩溃，改用 `dart analyze lib test`，结果与主干一致，都是 57 条既有提示，我改过的文件里没有新增。）
- [x] 5.2 在模拟器或真机上逐项人工验证并记录结果：浅色和深色下，「我的」页顶部、聊天消息旁、选择器里的头像都显示正常；深色下深底圆形头像的边缘是否融进页面背景（`owner_9` 背景最深），融得看不清就把背景色调亮一档；切到英文后名称为英文；开启飞行模式后选择器仍能打开并选择；先装旧版并把用户头像选成 🦊，再升级到新版，显示默认头像；重启后保持所选头像；更换用户头像时秘书头像不变；32px 的聊天小图里，9–12 号墨镜头像是否显得「装」，如果怪，就换成别的，总数仍是 12。验证：每一项在 PR 描述里写明「已验证」或「未验证」，不得省略。（结果：2026-12-22 合并发布 `app-v1.0.0-ffe05e17` 后，用户在手机上装新版检查，口头确认没有问题；没有逐项记录，所以这 8 项在 PR #86 的描述里仍写着「未验证」。）
- [x] 5.3 运行 `openspec validate replace-user-avatars --strict`。验证：输出通过。
