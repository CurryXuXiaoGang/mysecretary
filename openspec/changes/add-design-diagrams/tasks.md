## 1. 原型模板

- [x] 1.1 读 `frontend/lib/theme/app_theme.dart`、`frontend/lib/pages/chat/widgets/message_bubble.dart`、`frontend/lib/widgets/main_scaffold.dart`、`frontend/lib/pages/chat/chat_page.dart`、`frontend/lib/pages/settings/settings_page.dart`，记下顶栏、列表行、卡片、聊天气泡、`·` 开头的任务卡片、主按钮、底部三标签各自用的颜色角色、边框、圆角、字号；验证：每个元素都记下出处（文件:行号），写进模板对应元素的注释
- [x] 1.2 按 design.md D7 写 `openspec/mockup-template.html`：左右并排「改前 | 改后」两个手机框、浅色和深色切换、1.1 的常用元素、「修改」「新增」「删除」三种虚线标注加编号角标（「删除」是实现时补的，见 design.md「与对话里的方案不一致的地方」）、「改后」下面的编号说明、开头的用法注释和「令牌是 `openspec/design.md` 的拷贝」提示；验证：文件里搜不到 `http://`、`https://`、`@import`、`<link`、带外部地址的 `src=`；在 Orca 对话里把模板的浅色、深色两种效果展示给用户看
- [x] 1.3 用脚本核对模板里的 CSS 变量和 `app_theme.dart` 一致：22 个颜色角色的浅色、深色值，用到的字号和圆角档位；验证：脚本输出零差异

## 2. 规则和基线

- [x] 2.1 按 design.md D9 的全文，在 `openspec/config.yaml` 的 `rules.design` 现有一条之后追加五条、`rules.tasks` 现有一条之后追加一条；验证：用 Python 的 yaml 解析成功；`openspec instructions design --change add-design-diagrams --json` 和 `openspec instructions tasks --change add-design-diagrams --json` 返回的 rules 里能看到新增条目，且和 D9 的全文逐字一致
- [x] 2.2 在 `openspec/design.md` 第 2 节「令牌」标题下加一行：模板里的 CSS 变量是这张表的拷贝，改令牌时一起改（D8）；验证：`git diff openspec/design.md` 只多出这一行，没有别的改动

## 3. 试画一遍

- [x] 3.1 拿已合并的 `add-profile-names`（PR #78，合并提交 `0d049a2`）照新规则试画一遍，检验规则和模板够不够用：改前取 `git show 0d049a2^:<文件>`，改后取 `git show 0d049a2:<文件>`（不用现在的代码，之后的插件改动动过聊天页顶部）；画后端影响范围图、改动点清单、前端 ASCII 线框和 HTML 原型，只在对话里给用户看，不提交；验证：用户看过后认可前端图能看出界面怎么变、后端图能看出改到了哪里；试画中发现规则说不清的地方，回头改 2.1 的规则和 D9 的全文，并写进 PR 描述

## 4. 校验与提交

- [x] 4.1 运行 `openspec validate add-design-diagrams --strict` 和 `openspec validate --all`；验证：两条命令都通过，`openspec/` 根目录多出的 HTML 文件没有引起报错或警告
- [ ] 4.2 在这个分支上提交，开 PR，等 CI 全绿后停下，由用户合并，不执行合并命令；验证：PR 页面的检查全部通过，PR 描述里写明模板路径、打开方式（下载后用浏览器打开）和 3.1 的结论
