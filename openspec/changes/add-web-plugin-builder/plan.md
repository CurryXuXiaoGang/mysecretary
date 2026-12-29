# 在网页上新建和修改自己的插件（add-web-plugin-builder）实现计划

> **给执行计划的智能体：** 必须使用 superpowers:subagent-driven-development 逐个任务执行，并遵守 superpowers:test-driven-development。步骤用复选框（`- [ ]`）记录进度。做完一个任务，把 `tasks.md` 里对应的复选框也勾上，一起提交。

**目标：** 手机上能建、能改的自建插件，在网页上都能建、能改，两边建出来的可以互相改。

**架构：** 只动 `web/`，后端一行不改。逻辑（步骤、检查、代填、状态）是一组不碰界面的纯函数，放在 `web/src/builder/`，照手机的 Dart 代码搬，用例和样例也同一份；整份状态是一个能存成文字的对象，存在标签页里，刷新和去登录回来都接着填。页面 `pages/PluginBuilder.tsx` 只管外框：步数、底部按钮、后退当上一步、离开前先问。

**技术栈：** React 19、React Router 7（换成 `createBrowserRouter`，为了能拦住离开）、TypeScript、Vite、Vitest、Testing Library。不加依赖。

**规格：** `openspec/changes/add-web-plugin-builder/` 下的 `proposal.md`、`design.md`、`tasks.md`、`mockups/` 和 `specs/`；手机的规格是 `plugin/builder`（在 `redesign-plugin-builder`、`add-plugin-reminders` 两个变更里）。执行者要一起读。

## 全局约束

- **文字：** 和手机 `frontend/lib/l10n/app_zh.arb`、`app_en.arb` 用同样的键，逐字一样；只有「怎么打开插件」「提醒是手机响」「离开前先问」三处是网页自己的。界面引号照文案原样（直引号）。界面里不出现「内容池」「提示词」「记录本」「插件页」「模型」，英文不出现 pool、prompt、record book、plugin page、model。
- **发给后端的：** 四个请求（预览、试写、新建、保存）都带插件自己的语言，不是界面的语言；保存是整份替换，每一项的 `key`、没碰过的「什么时候用」、提醒都要原样带回去。
- **颜色、字号、圆角**只用 `web/src/theme.css` 里已有的变量和取值，深浅色都要看；触屏上输入框的字是 16 像素。
- **不做：** 不改手机 App、后端、接口和数据库；不申请浏览器的通知权限；不加依赖。
- **测试：** 先放测试，看着它因为缺功能而失败，再放实现。测试名里带 Scenario 的对应规格场景，不要改名。
- **构建镜像时没有 `frontend/` 目录：** `*.test.ts(x)` 以外的文件不能直接 `import` 手机的样例或文案，只能像 `builder/fixtures.ts` 那样用 `import.meta.glob`。
- **命令：** 从仓库根目录开始。用 `./node_modules/.bin/vitest`，不用 `npx`。类型检查是 `./node_modules/.bin/tsc -b --noEmit`，lint 是 `./node_modules/.bin/oxlint`（一条提示都不要有）。
- **diff 代码块：** 基于本分支开工时的提交，按任务顺序应用。每个任务的简报文件里用下面的命令取出第几个 diff，再在仓库根目录应用；对不上时照内容手改：

```bash
# pick.sh 简报文件 第几个
awk -v n="$2" '/^```diff$/{c++; on=(c==n); next} /^```$/{on=0} on' "$1" | git apply --index -
```

- **提交：** 每个任务提交一次，只加自己改的文件，提交信息结尾带 `Co-Authored-By` 一行。不推送、不开 PR，由主会话做。

## 要改的文件

| 文件 | 内容 | 任务 |
|---|---|---|
| `web/src/builder/texts.ts`（新）、`i18n.ts`、`sharedtexts.test.ts`（新）、`deploy/ci/changes.sh` | 170 句文字和手机逐字比；改到手机文案和样例的 PR 也跑网页 | 1 |
| `web/src/builder/draft.ts`、`flow.ts`（新） | 插件包读写；每类有哪几步、每步查什么、认出是哪类、后端的原因回哪一步 | 2 |
| `web/src/builder/autofill.ts`（新） | 图标、简介、两句话、问话替用户写好，自己改过的不再动 | 3 |
| `web/src/builder/state.ts`、`tabDraft.ts`（新）、`api.ts` | 整份状态；留在标签页里；后端每条原因 | 4 |
| `web/src/pages/PluginBuilder.tsx`、`Crashed.tsx`、`builder/useBuilder.ts`、`controls.tsx`、`basics.tsx`、`steps.tsx`、`edit.ts`、`problems.ts`（新），`main.tsx`、`App.tsx` | 外框、后退、离开前先问、第 1 步和各类的第 2 步 | 5 |
| `web/src/builder/remind.tsx`（新）、`steps.tsx`、`controls.tsx`、`plugins/Blocks.tsx`、`Chart.tsx` | 每天看一眼、提醒、写内容、试写 | 6 |
| `web/src/builder/result.tsx`、`more.tsx`（新）、`steps.tsx` | 建好以后是这样、保存、更多设置 | 7 |
| `web/src/pages/Plugins.tsx`、`PluginDetail.tsx`、`i18n.ts` | 「新建插件」「编辑」两个入口，读不出来的能改也能删 | 8 |
| `openspec/`、`README.md`、`docs/` | 文档 | 9 |

`web/src/theme.css`、`builder/steps.tsx`、`buildersteps.test.tsx` 几个任务都会加，按顺序做就不会冲突。

## 和 tasks.md 的对应

| 计划 | 做完勾 tasks.md | 计划 | 做完勾 tasks.md |
|---|---|---|---|
| Task 1 | 不勾（1.2 的一半） | Task 6 | 2.3、2.4 |
| Task 2 | 1.1 | Task 7 | 2.5、2.6 |
| Task 3 | 1.2 | Task 8 | 2.7 |
| Task 4 | 不勾（1.3 的一半） | Task 9 | 3.1 |
| Task 5 | 1.3、2.1、2.2 | Task 10 | 3.2、3.3 |

3.4 是上线后由主人做的，不在这份计划里。

## 这份计划验证过什么

下面的代码在仓库外的副本里按任务顺序跑过，仓库里的代码没有动。文中的失败和通过数量都是实际输出。最后网页全部测试 780 条通过，类型检查、lint、构建通过。

**连本机真实的后端走过一遍，16 项全过：** 五类用途各在网页上建一个，再各改一次名字，存下来的内容除名字外一字不差；手机建的、带提醒和记录的插件，在网页上只改名字，别的和两条记录都不变，已有的项删不了也改不了类型；有记录的选项被去掉时说「已经有记录，原来的选项不能删改，只能加」；给「帮我写东西」加了提醒以后，再编辑直接进更多设置；后端说名字太长时，「去改」回到填名字的那一步；英文界面、手机宽度改中文插件，仍是中文插件；建满 20 个一进来就说。

**真浏览器里：**

- 这一遍抓到一个只有真 Chrome 才会出的崩溃：新版 Chrome 的 `scrollIntoView` 返回 Promise，不能当成 effect 的返回值。测试环境（`builder/testPage.ts`）照着改了，再写错会有一百多条失败。
- 用拼音打图标上的字，选好字之前框里的字母不动，图标也不变；只用键盘能从选例子一路走到最后，换例子时光标不丢。
- iPhone 17e 模拟器的 Safari：键盘、开提醒、后退一步、保存、存好以后再后退，都对；点输入框页面不放大。从左边往右滑没法自动测（自动点按的工具滑不动 Safari），等同于工具栏的后退。
- 390、320 宽没有横向滚动；五类用途的每一步浅色和深色都看过。

**故意改坏 31 处，补了两条测试以后都抓得到**，比如：保存时丢掉每一项的 `key` 或提醒；换过类型还发单位；自己改过的又被代填盖掉；手机上改过还接着旧的填；存好以后后退回到填好的表单；打拼音时改框里的字；没改过的也留在标签页里；退出登录留着没保存的。

---

### Task 1：文字和 CI（tasks.md 1.2 的一半）

**文件：**
- 新建：`web/src/builder/texts.ts`
- 新建：`web/src/sharedtexts.test.ts`
- 修改：`deploy/ci/changes.sh`
- 修改：`deploy/tests/test_ci_changes.sh`
- 修改：`web/src/i18n.ts`

**接口：**
- 产出：`dict`（`{ zh, en }`，测试用）、`tIn(lang, key, vars?)`（按指定的语言取文字，代填时用）、`t(key, vars?)` 不变；新的键都以 `pluginBuilder` 开头，另有 `leaveTitle`、`leaveBody`、`leaveStay`、`leaveGo`。

- [ ] **步骤 1：放测试**

```diff
diff --git a/deploy/tests/test_ci_changes.sh b/deploy/tests/test_ci_changes.sh
index 58f380b..4b68c94 100755
--- a/deploy/tests/test_ci_changes.sh
+++ b/deploy/tests/test_ci_changes.sh
@@ -30,6 +30,7 @@ test_only_frontend_changed() {
   assert_out_contains "前端组要跑" "frontend=true"
   assert_out_contains "后端组跳过" "backend=false"
   assert_out_contains "部署脚本组跳过" "deploy_scripts=false"
+  assert_out_contains "网页组跳过" "web=false"
 }
 
 test_only_docs_changed_runs_nothing() {
@@ -116,6 +117,19 @@ test_only_web_changed() {
   assert_out_contains "前端组跳过" "frontend=false"
 }
 
+test_phone_texts_run_web_too() {
+  changes_for frontend/lib/l10n/app_en.arb
+  assert_out_contains "前端组要跑" "frontend=true"
+  assert_out_contains "网页组要跑（sharedtexts.test.ts 逐字比对）" "web=true"
+  assert_out_contains "后端组跳过" "backend=false"
+}
+
+test_phone_samples_run_web_too() {
+  changes_for frontend/test/fixtures/plugin_scenes_zh.json
+  assert_out_contains "前端组要跑" "frontend=true"
+  assert_out_contains "网页组要跑（和手机读同一份样例）" "web=true"
+}
+
 test_backend_only_change_skips_web() {
   changes_for backend/src/app.ts
   assert_out_contains "网页组跳过" "web=false"
diff --git a/web/src/sharedtexts.test.ts b/web/src/sharedtexts.test.ts
new file mode 100644
index 0000000..a6f6cc9
--- /dev/null
+++ b/web/src/sharedtexts.test.ts
@@ -0,0 +1,24 @@
+import { expect, it } from 'vitest';
+import en from '../../frontend/lib/l10n/app_en.arb?raw';
+import zh from '../../frontend/lib/l10n/app_zh.arb?raw';
+import { dict } from './i18n';
+
+// 同一个键，网页和手机的文字要一字不差。手机改了一句，这里会指出是哪一句
+const phone = { zh: JSON.parse(zh) as Record<string, string>, en: JSON.parse(en) as Record<string, string> };
+const shared = Object.keys(dict.zh).filter((k) => k in phone.zh) as (keyof typeof dict.zh)[];
+// 有意不一样的
+const different: string[] = [];
+
+it('复盘、新建插件的文字都在比', () => {
+  const missing = Object.keys(phone.zh).filter((k) => /^pluginBuilder/.test(k) && !(k in dict.zh));
+  expect(missing).toEqual(['pluginBuilderScenePageNote']); // 怎么打开插件：网页的入口不一样，用自己的一句
+  expect(shared.filter((k) => k.startsWith('review')).length).toBeGreaterThan(15);
+});
+it.each(['zh', 'en'] as const)('%s：和手机一字不差', (lang) => {
+  const wrong = shared.filter((k) => !different.includes(k) && dict[lang][k] !== phone[lang][k]).map((k) => `${k}\n  网页：${dict[lang][k]}\n  手机：${phone[lang][k]}`);
+  expect(wrong).toEqual([]);
+});
+it('新建、编辑插件的文字用大白话：不出现内部用词', () => {
+  for (const [k, text] of Object.entries(dict.zh)) if (/^pluginBuilder/.test(k)) expect(text, k).not.toMatch(/内容池|提示词|记录本|插件页|模型/);
+  for (const [k, text] of Object.entries(dict.en)) if (/^pluginBuilder/.test(k)) expect(text, k).not.toMatch(/\b(pool|prompt|record book|plugin page|model)\b/i);
+});
```

- [ ] **步骤 2：看着它失败**

运行：`cd web && ./node_modules/.bin/vitest run src/sharedtexts.test.ts`

预期：`sharedtexts.test.ts` 整个跑不起来：`i18n.ts` 还没有导出 `dict`。`bash deploy/tests/test_ci_changes.sh` 有 2 条失败：`test_phone_texts_run_web_too`、`test_phone_samples_run_web_too`。

- [ ] **步骤 3：放实现**

```diff
diff --git a/deploy/ci/changes.sh b/deploy/ci/changes.sh
index 103b0fd..e12c60e 100755
--- a/deploy/ci/changes.sh
+++ b/deploy/ci/changes.sh
@@ -33,6 +33,11 @@ while IFS= read -r path; do
       backend=true
       frontend=true
       ;;
+    # 网页的测试读这些：文案逐字比对（web/src/sharedtexts.test.ts），插件的样例和手机同一份
+    frontend/lib/l10n/*.arb | frontend/test/fixtures/plugin_*)
+      frontend=true
+      web=true
+      ;;
     frontend/*) frontend=true ;;
     web/*) web=true ;;
   esac
diff --git a/web/src/builder/texts.ts b/web/src/builder/texts.ts
new file mode 100644
index 0000000..89dcceb
--- /dev/null
+++ b/web/src/builder/texts.ts
@@ -0,0 +1,132 @@
+// 新建、编辑插件的文字：键和内容都和手机 frontend/lib/l10n/ 一样，sharedtexts.test.ts 逐字比
+export const builderZh = {
+  pluginBuilderNew: '新建插件', pluginBuilderTitleNew: '新建插件', pluginBuilderTitleEdit: '编辑插件', pluginBuilderPrev: '上一步', pluginBuilderNext: '下一步',
+  pluginBuilderSave: '保存', pluginBuilderSaving: '正在保存…', pluginBuilderPurposeTitle: '你想让它帮你做什么？', pluginBuilderFirstStep: '第 1 步',
+  pluginBuilderResultTitle: '建好以后是这样', pluginBuilderMore: '更多设置', pluginBuilderPartBasics: '名字和图标', pluginBuilderPartSaves: '要记的',
+  pluginBuilderSavesYes: '要记东西', pluginBuilderSavesNo: '不记东西', pluginBuilderUsesSaves: '这一项要用到记下的东西', pluginBuilderPartDoes: '秘书会做什么',
+  pluginBuilderDoesSave: '记一条', pluginBuilderDoesRecent: '告诉我最近的', pluginBuilderDoesWrite: '按我的要求写', pluginBuilderDoesPlan: '整理成任务',
+  pluginBuilderAddDoes: '＋ 再加一项（最多 {max} 项）', pluginBuilderWithRecent: '带上最近 {days} 天记过的', pluginBuilderSayHint: '你会怎么说',
+  pluginBuilderWithStored: '带上存着的全部内容', pluginBuilderPartDaily: '每天给我一张', pluginBuilderCardNone: '不给', pluginBuilderCardSummary: '昨天和这周的数',
+  pluginBuilderCardOwn: '我写好的一批', pluginBuilderCardAi: 'AI 每天现写', pluginBuilderPartPage: '点开插件看到什么', pluginBuilderSeeSaved: '记过的内容',
+  pluginBuilderSeeLines: '我写好的内容', pluginBuilderSeeText: '一段说明', pluginBuilderSeeIntro: '只有简介', pluginBuilderPageTextHint: '写给自己看的说明',
+  pluginBuilderFix: '去改', pluginBuilderSceneChat: '平时聊天时', pluginBuilderSceneStore: '想到一件事时', pluginBuilderSceneDaily: '每天第一次打开聊天时',
+  pluginBuilderSceneDailyNote: '今天没看到的话，从明天开始', pluginBuilderScenePageLog: '想翻以前的记录时', pluginBuilderScenePageInbox: '想看还有什么没安排时',
+  pluginBuilderScenePageLines: '想看全部内容时', pluginBuilderScenePageOther: '点开插件时', pluginBuilderSceneOrganize: '想安排时',
+  pluginBuilderAlsoAsk: '也可以问"{text}"', pluginBuilderSayWith: '{say}：{material}', pluginBuilderDone: '改好了', pluginBuilderExamplesHint: '点一个现成的，改改就行',
+  pluginBuilderReady: '图标、颜色、简介已经配好', pluginBuilderChange: '改', pluginBuilderCollapse: '收起', pluginBuilderFieldsTitle: '每次记什么',
+  pluginBuilderFieldHint: '比如：个数', pluginBuilderFieldHintText: '比如：想法', pluginBuilderFieldHintBoolean: '比如：早起',
+  pluginBuilderFieldHintChoice: '比如：花在哪', pluginBuilderUnitHint: '单位，可以不写', pluginBuilderOptionsHint: '选项，用逗号分开', pluginBuilderAggSum: '加起来',
+  pluginBuilderAggLatest: '只看最近一次', pluginBuilderAddItem: '＋ 再记一项（最多 {max} 项）', pluginBuilderTalkTitle: '你会怎么跟秘书说？', pluginBuilderSaySave: '记的时候',
+  pluginBuilderSayAsk: '问的时候', pluginBuilderTalkHint: '替你写好了，改成你平时的说法就行。说类似的话它也听得懂', pluginBuilderTalkOld: '以前设好的还在用。写一句平时的说法，就改成听这句',
+  pluginBuilderSayStore: '想到一件事时，说', pluginBuilderSayPlan: '想安排时，说', pluginBuilderInboxHint: '都替你写好了，不想改就直接下一步',
+  pluginBuilderGlanceTitle: '每天要不要看一眼？', pluginBuilderGlance: '每天第一次打开聊天时，告诉我昨天和这周的数', pluginBuilderSourceTitle: '每天的内容从哪来？',
+  pluginBuilderSourceOwn: '我自己写好一批', pluginBuilderSourceOwnHint: '每天出一条，出完从头再来。不扣点', pluginBuilderSourceAi: '让 AI 每天现写',
+  pluginBuilderSourceAiHint: '你说清楚要什么，它每天写一条新的。每天约 1 点', pluginBuilderLinesTitle: '把内容写进来', pluginBuilderLinesHint: '一行一条',
+  pluginBuilderLinesCount: '一行一条。写了 {count} 条，够 {count} 天', pluginBuilderOrderTitle: '怎么出', pluginBuilderOrderShuffled: '打乱',
+  pluginBuilderRequestTitle: '你想让它写什么？', pluginBuilderRequestHint: '比如：写一句给上班族打气的话，30 个字以内',
+  pluginBuilderRequestDailyNote: '{count}/{max}，每天按这个写，不和前几天重复', pluginBuilderRequestLabel: '你的要求',
+  pluginBuilderRequestNote: '{count}/{max}，以后每次都按这个写', pluginBuilderTryTitle: '先试一次？（可以跳过）', pluginBuilderTry: '试写一次（约 1 点）',
+  pluginBuilderTrying: '正在写…', pluginBuilderTryAgain: '不满意就回上一步改要求，再试一次', pluginBuilderTryAgainHere: '不满意就改改要求，再试一次',
+  pluginBuilderMaterialHint: '给它一段内容，比如这周做了什么', pluginBuilderCantCreate: '你还不能新建插件', pluginBuilderFull: '最多建 {max} 个插件，先删掉一个再来',
+  pluginBuilderMissing: '还差：{items}', pluginBuilderNeedName: '写一下名字', pluginBuilderNeedGlyph: '图标上的字', pluginBuilderNeedIntro: '写一句简介',
+  pluginBuilderNeedFields: '写一下每次记什么', pluginBuilderNeedSaves: '选上"要记东西"，或者去掉要用到它的几项', pluginBuilderNeedOptions: '写几个选项',
+  pluginBuilderNeedTalk: '写一句你会怎么说', pluginBuilderNeedRequest: '写一句要求', pluginBuilderNeedLines: '至少写一条内容', pluginBuilderNeedPageText: '写一段说明',
+  pluginBuilderNeedAnything: '至少选一样它要做的事', pluginBuilderDuplicate: '和别的重名了', pluginBuilderTooManyItems: '每次最多记 {max} 项',
+  pluginBuilderTooManyDoes: '秘书最多做 {max} 件事', pluginBuilderWhenTooLong: '有一项以前写的"什么时候用"太长了，改一下"你会怎么说"就好', pluginBuilderTooFewOptions: '至少写两个选项',
+  pluginBuilderOptionDuplicate: '有两个选项一样', pluginBuilderOptionLocked: '已经有记录，原来的选项不能删改，只能加', pluginBuilderLineTooLong: '第 {n} 条太长了，最多 {max} 个字',
+  pluginBuilderPageNeedsLines: '每天那张用你写好的内容时，这里才看得到', pluginBuilderAutoIntroLog: '说一句，就记下{item}', pluginBuilderAutoIntroLogEmpty: '说一句，就记下',
+  pluginBuilderAutoIntroDaily: '每天给你一条', pluginBuilderAutoIntroDailyAi: '每天由 AI 写一条', pluginBuilderAutoIntroWrite: '按你的要求写，写好直接用',
+  pluginBuilderAutoIntroInbox: '先存着，有空再安排', pluginBuilderAutoSayText: '记一下{item}', pluginBuilderAutoSayNumber: '记一下{item} 10{unit}',
+  pluginBuilderAutoSayBoolean: '记一下，{item}了', pluginBuilderAutoSayChoice: '记一下{item}：{option}', pluginBuilderAutoAsk: '最近{name}怎么样',
+  pluginBuilderName: '名字', pluginBuilderIntro: '一句话简介', pluginBuilderGlyph: '图标上的字', pluginBuilderColor: '颜色', pluginBuilderColorN: '第 {n} 种颜色',
+  pluginBuilderTooLong: '最多 {max} 个字', pluginBuilderFieldText: '文字', pluginBuilderFieldNumber: '数字', pluginBuilderFieldBoolean: '是/否',
+  pluginBuilderFieldChoice: '选项', pluginBuilderPoolOrderSequential: '按顺序', pluginBuilderTooManyOptions: '最多 {max} 个选项',
+  pluginBuilderOptionTooLong: '每个选项最多 {max} 个字', pluginBuilderTooManyPool: '最多 {max} 条', pluginBuilderNeedRemindTime: '加一个时间',
+  pluginBuilderNeedRemindDay: '选一下哪几天', pluginBuilderNeedRemindText: '写一句到时候说什么', pluginBuilderTooManyTimes: '最多 {max} 个时间',
+  pluginBuilderAutoIntroRemind: '到点叫你一声', pluginBuilderAutoRemindNumber: '今天{item}多少？', pluginBuilderAutoRemindBoolean: '今天{item}了吗？',
+  pluginBuilderAutoRemind: '该记{name}了，说一句就行', pluginBuilderRemindTitle: '要不要到点提醒你？', pluginBuilderRemindSave: '到点提醒我记',
+  pluginBuilderRemindLater: '不想要就关着，建好以后也能再加', pluginBuilderRemindTimes: '几点', pluginBuilderRemindAddTime: '＋ 再加一个时间', pluginBuilderRemindDays: '哪几天',
+  pluginBuilderRemindEveryDay: '每天', pluginBuilderRemindWorkdays: '工作日', pluginBuilderRemindCustom: '自己选',
+  pluginBuilderRemindDayNames: '一 二 三 四 五 六 日', pluginBuilderRemindText: '到时候说', pluginBuilderRemindPreview: '到时候手机上会显示',
+  pluginBuilderRemindNow: '现在', pluginBuilderRemindCaution: '有些手机的省电设置会拦掉提醒，漏了会出事的别靠它，比如吃药', pluginBuilderRemindTimeTitle: '什么时候叫你？',
+  pluginBuilderPartRemind: '到点提醒', pluginBuilderRemindMe: '到点提醒我', pluginBuilderSceneRemind: '到点提醒你时', pluginBuilderSceneRemindNote: '点开，回一句就行',
+  pluginEdit: '编辑', pluginReminderTestAccount: '测试账户不发通知',
+};
+export const builderEn: Record<keyof typeof builderZh, string> = {
+  pluginBuilderNew: 'New plugin', pluginBuilderTitleNew: 'New plugin', pluginBuilderTitleEdit: 'Edit plugin', pluginBuilderPrev: 'Back',
+  pluginBuilderNext: 'Next', pluginBuilderSave: 'Save', pluginBuilderSaving: 'Saving…', pluginBuilderPurposeTitle: 'What should it do for you?',
+  pluginBuilderFirstStep: 'Step 1', pluginBuilderResultTitle: 'This is how it will look', pluginBuilderMore: 'More settings',
+  pluginBuilderPartBasics: 'Name and icon', pluginBuilderPartSaves: 'What it saves', pluginBuilderSavesYes: 'Saves things',
+  pluginBuilderSavesNo: 'Saves nothing', pluginBuilderUsesSaves: 'This uses saved records', pluginBuilderPartDoes: 'What your secretary does',
+  pluginBuilderDoesSave: 'Save a record', pluginBuilderDoesRecent: 'Show me recent records', pluginBuilderDoesWrite: 'Write what I want',
+  pluginBuilderDoesPlan: 'Turn it into tasks', pluginBuilderAddDoes: '+ Add another (up to {max})',
+  pluginBuilderWithRecent: 'Include what I saved in the last {days, plural, =1{1 day} other{{days} days}}', pluginBuilderSayHint: "What you'll say",
+  pluginBuilderWithStored: 'Include everything saved so far', pluginBuilderPartDaily: 'A card every day', pluginBuilderCardNone: 'None',
+  pluginBuilderCardSummary: "Yesterday's and this week's numbers", pluginBuilderCardOwn: 'Lines I wrote', pluginBuilderCardAi: 'AI writes it daily',
+  pluginBuilderPartPage: 'What you see when you open it', pluginBuilderSeeSaved: 'What I saved', pluginBuilderSeeLines: 'The lines I wrote',
+  pluginBuilderSeeText: 'A short text', pluginBuilderSeeIntro: 'Just the intro', pluginBuilderPageTextHint: 'A note to yourself',
+  pluginBuilderFix: 'Fix it', pluginBuilderSceneChat: 'In everyday chat', pluginBuilderSceneStore: 'When something comes to mind',
+  pluginBuilderSceneDaily: 'The first time you open the chat each day', pluginBuilderSceneDailyNote: "If you don't see it today, it starts tomorrow",
+  pluginBuilderScenePageLog: 'When you want to look back', pluginBuilderScenePageInbox: "When you want to see what's not planned yet",
+  pluginBuilderScenePageLines: 'When you want to see every line', pluginBuilderScenePageOther: 'When you open it',
+  pluginBuilderSceneOrganize: 'When you want to plan', pluginBuilderAlsoAsk: 'You can also ask "{text}"', pluginBuilderSayWith: '{say}: {material}',
+  pluginBuilderDone: 'Done', pluginBuilderExamplesHint: 'Pick one and tweak it', pluginBuilderReady: 'Icon, color and intro are set',
+  pluginBuilderChange: 'Edit', pluginBuilderCollapse: 'Hide', pluginBuilderFieldsTitle: 'What to save each time', pluginBuilderFieldHint: 'e.g. Reps',
+  pluginBuilderFieldHintText: 'e.g. Thoughts', pluginBuilderFieldHintBoolean: 'e.g. Worked out', pluginBuilderFieldHintChoice: 'e.g. Spent on',
+  pluginBuilderUnitHint: 'Unit, optional', pluginBuilderOptionsHint: 'Options, separated by commas', pluginBuilderAggSum: 'Add up',
+  pluginBuilderAggLatest: 'Latest only', pluginBuilderAddItem: '+ Save another (up to {max})',
+  pluginBuilderTalkTitle: 'How will you tell your secretary?', pluginBuilderSaySave: 'When you save', pluginBuilderSayAsk: 'When you ask',
+  pluginBuilderTalkHint: "Already written for you. Change it to how you'd say it; similar phrases work too",
+  pluginBuilderTalkOld: "What you set before still works. Write what you'd say and it will go by that instead",
+  pluginBuilderSayStore: 'When something comes to mind, say', pluginBuilderSayPlan: 'When you want to plan, say',
+  pluginBuilderInboxHint: "All written for you. If you're happy with it, just tap Next", pluginBuilderGlanceTitle: 'Want a look every day?',
+  pluginBuilderGlance: "When I first open the chat each day, tell me yesterday's and this week's numbers",
+  pluginBuilderSourceTitle: "Where does each day's line come from?", pluginBuilderSourceOwn: "I'll write them",
+  pluginBuilderSourceOwnHint: 'One a day, starting over when they run out. Free', pluginBuilderSourceAi: 'AI writes a new one each day',
+  pluginBuilderSourceAiHint: 'Say what you want and it writes a fresh one daily. About 1 point a day', pluginBuilderLinesTitle: 'Write your lines',
+  pluginBuilderLinesHint: 'One per line',
+  pluginBuilderLinesCount: 'One per line. {count, plural, =1{1 line, enough for 1 day} other{{count} lines, enough for {count} days}}',
+  pluginBuilderOrderTitle: 'In what order', pluginBuilderOrderShuffled: 'Shuffled', pluginBuilderRequestTitle: 'What should it write?',
+  pluginBuilderRequestHint: 'e.g. One line to cheer up office workers, under 20 words',
+  pluginBuilderRequestDailyNote: '{count}/{max}. It follows this every day and never repeats the last few days',
+  pluginBuilderRequestLabel: 'What you want', pluginBuilderRequestNote: '{count}/{max}. Every time it writes, it follows this',
+  pluginBuilderTryTitle: 'Try it first? (optional)', pluginBuilderTry: 'Try it (about 1 point)', pluginBuilderTrying: 'Writing…',
+  pluginBuilderTryAgain: 'Not happy with it? Go back, change what you want and try again',
+  pluginBuilderTryAgainHere: 'Not happy with it? Change what you want and try again',
+  pluginBuilderMaterialHint: 'Give it something to work with, like what you did this week', pluginBuilderCantCreate: "You can't create plugins yet",
+  pluginBuilderFull: 'You can have at most {max} plugins of your own. Delete one first', pluginBuilderMissing: 'Still needed: {items}',
+  pluginBuilderNeedName: 'a name', pluginBuilderNeedGlyph: 'the letters on the icon', pluginBuilderNeedIntro: 'a one-line intro',
+  pluginBuilderNeedFields: 'what to save each time', pluginBuilderNeedSaves: 'turn on "Saves things", or remove what needs it',
+  pluginBuilderNeedOptions: 'the options', pluginBuilderNeedTalk: "what you'll say", pluginBuilderNeedRequest: 'what you want it to write',
+  pluginBuilderNeedLines: 'at least one line', pluginBuilderNeedPageText: 'the text to show',
+  pluginBuilderNeedAnything: 'at least one thing for it to do', pluginBuilderDuplicate: 'This name is used twice',
+  pluginBuilderTooManyItems: 'You can save at most {max} things each time',
+  pluginBuilderTooManyDoes: 'Your secretary can do at most {max} things with it',
+  pluginBuilderWhenTooLong: "One \"when to use it\" from before is too long. Change what you'll say and it will be rewritten",
+  pluginBuilderTooFewOptions: 'Write at least two options', pluginBuilderOptionDuplicate: 'Two options are the same',
+  pluginBuilderOptionLocked: 'It already has records: you can add options, but not change or remove them',
+  pluginBuilderLineTooLong: 'Line {n} is too long: {max} characters at most',
+  pluginBuilderPageNeedsLines: 'You can only see your lines here when the daily card uses them',
+  pluginBuilderAutoIntroLog: 'Say it and your {item} is saved', pluginBuilderAutoIntroLogEmpty: "Say it and it's saved",
+  pluginBuilderAutoIntroDaily: 'One for you every day', pluginBuilderAutoIntroDailyAi: 'Written by AI every day',
+  pluginBuilderAutoIntroWrite: 'Writes it your way, ready to use', pluginBuilderAutoIntroInbox: 'Save it now, plan it later',
+  pluginBuilderAutoSayText: 'Log {item}', pluginBuilderAutoSayNumber: 'Log {item}: 10 {unit}', pluginBuilderAutoSayBoolean: 'Log it: {item}',
+  pluginBuilderAutoSayChoice: 'Log {item}: {option}', pluginBuilderAutoAsk: "How's {name} lately?", pluginBuilderName: 'Name',
+  pluginBuilderIntro: 'One-line intro', pluginBuilderGlyph: 'Letters on the icon', pluginBuilderColor: 'Color', pluginBuilderColorN: 'Color {n}',
+  pluginBuilderTooLong: 'At most {max} characters', pluginBuilderFieldText: 'Text', pluginBuilderFieldNumber: 'Number',
+  pluginBuilderFieldBoolean: 'Yes/No', pluginBuilderFieldChoice: 'Choice', pluginBuilderPoolOrderSequential: 'In order',
+  pluginBuilderTooManyOptions: 'At most {max} options', pluginBuilderOptionTooLong: 'Each option: at most {max} characters',
+  pluginBuilderTooManyPool: 'At most {max} entries', pluginBuilderNeedRemindTime: 'a time', pluginBuilderNeedRemindDay: 'which days',
+  pluginBuilderNeedRemindText: 'what it should say', pluginBuilderTooManyTimes: 'At most {max} times',
+  pluginBuilderAutoIntroRemind: 'A nudge at the time you pick', pluginBuilderAutoRemindNumber: '{item} today?',
+  pluginBuilderAutoRemindBoolean: '{item} today?', pluginBuilderAutoRemind: 'Time for {name}. One line is enough',
+  pluginBuilderRemindTitle: 'Want a reminder?', pluginBuilderRemindSave: 'Remind me to log it',
+  pluginBuilderRemindLater: 'Leave it off if you like. You can add it later', pluginBuilderRemindTimes: 'When',
+  pluginBuilderRemindAddTime: '+ Add a time', pluginBuilderRemindDays: 'Which days', pluginBuilderRemindEveryDay: 'Every day',
+  pluginBuilderRemindWorkdays: 'Weekdays', pluginBuilderRemindCustom: 'Pick days', pluginBuilderRemindDayNames: 'Mon Tue Wed Thu Fri Sat Sun',
+  pluginBuilderRemindText: 'What it says', pluginBuilderRemindPreview: 'What you will see on your phone', pluginBuilderRemindNow: 'now',
+  pluginBuilderRemindCaution: "Some phones block reminders to save power. Don't rely on this for anything you can't miss, like medicine",
+  pluginBuilderRemindTimeTitle: 'When should it nudge you?', pluginBuilderPartRemind: 'Reminder', pluginBuilderRemindMe: 'Remind me',
+  pluginBuilderSceneRemind: 'When it reminds you', pluginBuilderSceneRemindNote: 'Open it and just reply', pluginEdit: 'Edit',
+  pluginReminderTestAccount: "Test accounts don't send notifications",
+};
diff --git a/web/src/i18n.ts b/web/src/i18n.ts
index 2b1f3fa..f59d282 100644
--- a/web/src/i18n.ts
+++ b/web/src/i18n.ts
@@ -1,4 +1,5 @@
 import { useSyncExternalStore } from 'react';
+import { builderEn, builderZh } from './builder/texts';
 
 const zh = {
   appName: '我的秘书',
@@ -73,7 +74,10 @@ const zh = {
   reviewPostponedTitle: '延期最多的', reviewPostponedLine: '原定 {date} · 延期 {count} 次',
   reviewPostponedLineDone: '原定 {date} · 延期 {count} 次 · 已打勾', reviewEmpty: '这个月没有可以复盘的任务',
   reviewEmptyHint: '过了原定日子的任务，或者打了勾的任务，才会算进来',
+  ...builderZh,
   // 只有网页才有的说明
+  pluginBuilderRemindOnPhone: '到点是手机上的 App 响，网页不响。保存以后，手机下次打开 App 就排上',
+  pluginBuilderOpenOnWeb: '点主页右上角的"插件"，再点"{name}"', leaveTitle: '还没保存，要离开吗？', leaveBody: '离开以后，填过的内容不会留着。', leaveStay: '留下', leaveGo: '离开',
   pluginStopsLater: '手机下次打开 App 以后才不再响', deleteExpired: '登录已失效，账户还没有注销。重新登录后再注销一次。', goToLogin: '去登录',
 };
 export type Key = keyof typeof zh;
@@ -167,11 +171,14 @@ const en: Record<Key, string> = {
   reviewPostponedLine: 'Set for {date} · postponed {count, plural, one{{count} time} other{{count} times}}',
   reviewPostponedLineDone: 'Set for {date} · postponed {count, plural, one{{count} time} other{{count} times}} · checked off',
   reviewEmpty: 'Nothing to review this month', reviewEmptyHint: 'Tasks count once their day has passed or once you check them off',
+  ...builderEn,
+  pluginBuilderRemindOnPhone: "The app on your phone rings at that time; the web doesn't. After you save, it's set the next time you open the app",
+  pluginBuilderOpenOnWeb: 'Tap "Plugins" at the top right of the home page, then "{name}"', leaveTitle: 'Leave without saving?', leaveBody: "What you've filled in won't be kept.", leaveStay: 'Stay', leaveGo: 'Leave',
   pluginStopsLater: 'Your phone stops reminding you the next time you open the app',
   deleteExpired: 'Your login has expired and your account has not been deleted. Log in again, then delete it.', goToLogin: 'Log in',
 };
 
-const dict = { zh, en };
+export const dict = { zh, en };
 const listeners = new Set<() => void>();
 const stored = () => localStorage.getItem('lang') as Lang | null;
 let current: Lang = stored() ?? (navigator.language.startsWith('zh') ? 'zh' : 'en');
@@ -193,7 +200,9 @@ export const useLang = () =>
   useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, getLang);
 // 英文单复数，和手机文案的写法一样：{count, plural, one{{count} time} other{{count} times}}
 const PLURAL = /\{(\w+), plural, (?:one|=1)\{((?:[^{}]|\{\w+\})*)\} other\{((?:[^{}]|\{\w+\})*)\}\}/g;
-export function t(key: Key, vars: Record<string, string | number> = {}): string {
-  return dict[current][key].replace(PLURAL, (_, name, one, other) => (vars[name] === 1 ? one : other))
+export const t = (key: Key, vars?: Record<string, string | number>) => tIn(current, key, vars);
+// 按指定的语言取：替用户写的句子跟插件的语言，不跟界面的
+export function tIn(lang: Lang, key: Key, vars: Record<string, string | number> = {}): string {
+  return dict[lang][key].replace(PLURAL, (_, name, one, other) => (vars[name] === 1 ? one : other))
     .replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? ''));
 }
```

- [ ] **步骤 4：全部通过**

运行（三条可以同时跑）：`cd web && ./node_modules/.bin/vitest run`、`./node_modules/.bin/tsc -b --noEmit`、`./node_modules/.bin/oxlint`，再跑 `bash deploy/tests/test_ci_changes.sh`

预期：529 条通过；类型检查和 lint 没有任何输出；CI 判断的测试 16 条通过。

- [ ] **步骤 5：不勾 `tasks.md`（1.2 的另一半在 Task 3），提交**

```bash
git commit -m "网页：新建插件的文字，和手机逐字比；改手机文案的 PR 也跑网页"
```

### Task 2：插件包读写、每一步的检查（tasks.md 1.1）

**文件：**
- 新建：`web/src/builder/draft.test.ts`
- 新建：`web/src/builder/draft.ts`
- 新建：`web/src/builder/fixtures.ts`
- 新建：`web/src/builder/flow.test.ts`
- 新建：`web/src/builder/flow.ts`

**接口：**
- 用到：Task 1 的 `tIn`。
- 产出：`draft.ts` 的 `Draft`、`Field`、`Ability`、`readDraft(json)`、`writeDraft(d)`、`copyDraft(d)`、`readInfo(json, lang)`、`startExample(e)`；`flow.ts` 的 `Step`、`Issue`、`stepsOf(kind)`、`purposeOf(d)`、`issuesOf(step, d, limits, lang, recorded?)`、`stepForPath(kind, path)`、`addTime`、`toggleDay`、`turnRemind`、`remindLine`。
- `fixtures.ts` 只有测试用：和手机读同一份样例。

- [ ] **步骤 1：放测试**

```diff
diff --git a/web/src/builder/draft.test.ts b/web/src/builder/draft.test.ts
new file mode 100644
index 0000000..335d27c
--- /dev/null
+++ b/web/src/builder/draft.test.ts
@@ -0,0 +1,114 @@
+import { describe, expect, it } from 'vitest';
+import { Ability, blankAbility, blankField, copyDraft, Field, readDraft, readInfo, startExample, writeDraft } from './draft';
+import { draftOf, infoOf } from './fixtures';
+
+// 手机 plugin_models_test.dart 里草稿和 BuilderInfo 的用例，逐条搬过来
+const water = {
+  name: '喝水记录', icon: { glyph: '水', color: '#2563EB' }, intro: '每天记一记',
+  record: { fields: [{ key: 'f1', label: '杯数', type: 'number', unit: '杯' }] },
+  abilities: [{ action: 'add_record', when: '用户说喝了水时', example: '刚喝了两杯水' }, { action: 'show_recent', when: '问最近', recentDays: 7 }],
+  daily: { source: 'records_summary' }, page: { show: 'records' },
+};
+
+describe('草稿的读', () => {
+  it('要记的、两项本事、昨天和这周的数、记过的内容', () => {
+    const d = readDraft(water);
+    expect(d).toMatchObject({ name: '喝水记录', glyph: '水', color: '#2563EB', hasRecord: true, daily: 'records_summary', page: 'records' });
+    expect(d.fields).toMatchObject([{ key: 'f1', label: '杯数', type: 'number', unit: '杯' }]);
+    expect(d.abilities).toMatchObject([{ action: 'add_record', example: '刚喝了两杯水' }, { action: 'show_recent', recentDays: 7 }]);
+  });
+  it('自己写好的一批', () => {
+    const d = readDraft({ name: '每日一句', icon: { glyph: '日', color: '#7C3AED' }, intro: '…', abilities: [],
+      daily: { source: 'pool', pool: ['第一句', '第二句'], order: 'random' }, page: { show: 'pool' } });
+    expect(d).toMatchObject({ daily: 'pool', pool: ['第一句', '第二句'], poolOrder: 'random', page: 'pool' });
+  });
+  it('缺的都有默认；不认识的做法、类型、每天那张、点开看的，和手机一样处理', () => {
+    expect(readDraft({ name: '', icon: { glyph: '', color: '#7C3AED' }, intro: '' })).toMatchObject({
+      hasRecord: false, fields: [], abilities: [], daily: 'none', page: 'none', remindOn: false });
+    const odd = readDraft({ name: '怪', record: { fields: [{ label: '几', type: 'emoji' }] }, abilities: [{ action: 'fly' }], daily: { source: 'moon' }, page: { show: 'sky' } });
+    expect(odd).toMatchObject({ fields: [{ type: 'text' }], abilities: [{ action: 'add_record' }], daily: 'none', page: 'none', color: '#7C3AED' });
+  });
+  it('有提醒就是开着', () => {
+    const remind = { times: ['17:30'], days: [1, 2, 3, 4, 5], text: '今天怎么样？' };
+    const d = readDraft({ name: '下班三问', remind });
+    expect(d).toMatchObject({ remindOn: true, remindTimes: ['17:30'], remindDays: [1, 2, 3, 4, 5], remindText: '今天怎么样？' });
+    expect(writeDraft(d).remind).toEqual(remind);
+    expect(writeDraft({ ...d, remindOn: false })).not.toHaveProperty('remind');
+    expect(readDraft({ name: '喝水' }).remindOn).toBe(false);
+  });
+});
+
+describe('草稿的写', () => {
+  it('没有例句的不发例句；不带 version 和 language', () => {
+    const j = writeDraft(readDraft({ ...water, abilities: [{ action: 'add_record', when: '用户说喝了水时' }] }));
+    expect(j).toMatchObject({ name: '喝水记录', icon: { glyph: '水' }, record: { fields: [{}] }, daily: { source: 'records_summary' }, page: { show: 'records' } });
+    expect(j.abilities).toEqual([{ action: 'add_record', when: '用户说喝了水时' }]);
+    expect(j).not.toHaveProperty('version');
+    expect(j).not.toHaveProperty('language');
+  });
+  it('单位只跟数字走，选项只跟选项走，带着 key：换过类型留下的旧值不发', () => {
+    const d = readDraft({ name: '记录', icon: { glyph: '记', color: '#2563EB' }, intro: '…', abilities: [], record: { fields: [
+      { key: 'f1', label: '杯数', type: 'number', unit: '杯', agg: 'latest' }, { key: 'f2', label: '餐次', type: 'choice', options: ['早', '晚'] }] } });
+    const fields = [{ ...d.fields[0], type: 'text' as const }, { ...d.fields[1], type: 'boolean' as const }];
+    expect(writeDraft({ ...d, fields }).record).toEqual({ fields: [{ key: 'f1', label: '杯数', type: 'text' }, { key: 'f2', label: '餐次', type: 'boolean' }] });
+    expect(d.fields[0].unit).toBe('杯'); // 换回来还在
+  });
+  it('不记东西就没有 record', () => expect(writeDraft(readDraft({ name: '空的' }))).not.toHaveProperty('record'));
+  it('只看最近一次：读得出、发得回；没标明的是加起来，发的时候不写', () => {
+    const agg = (value?: string) => readDraft({ ...water, record: { fields: [{ key: 'f1', label: '体重', type: 'number', unit: '公斤', ...(value ? { agg: value } : {}) }] } });
+    const out = (value?: string) => (writeDraft(agg(value)).record as { fields: object[] }).fields[0];
+    expect(agg('latest').fields[0].latestOnly).toBe(true);
+    expect(out('latest')).toEqual({ key: 'f1', label: '体重', type: 'number', unit: '公斤', agg: 'latest' });
+    expect([agg().fields[0].latestOnly, agg('sum').fields[0].latestOnly]).toEqual([false, false]);
+    expect(out()).not.toHaveProperty('agg');
+  });
+  it('没有「什么时候用」时不发，用户以前自己写过的照发', () => {
+    const only = (a: Partial<Ability>) => (writeDraft({ ...readDraft(water), abilities: [{ ...blankAbility(), ...a }] }).abilities as object[])[0];
+    expect(only({ example: '今天早上 62.5 公斤' })).toEqual({ action: 'add_record', example: '今天早上 62.5 公斤' });
+    expect(only({ when: '用户说体重时' })).toEqual({ action: 'add_record', when: '用户说体重时' });
+  });
+  it('不记东西时，勾着的「带上记过的」不发；改回来还在', () => {
+    const d = draftOf('inbox', 'inbox', { hasRecord: false, page: 'none' });
+    const abilities = d.abilities.slice(1);
+    expect((writeDraft({ ...d, abilities }).abilities as object[])[0]).not.toHaveProperty('recentDays');
+    expect((writeDraft({ ...d, abilities, hasRecord: true }).abilities as object[])[0]).toMatchObject({ recentDays: 31 });
+  });
+  it('什么都不改就保存：每个例子、旧插件、带提醒的，发出去的和取回来的一样', () => {
+    for (const lang of ['zh', 'en'] as const) for (const p of infoOf(lang).purposes) for (const e of p.examples) expect(writeDraft(copyDraft(e.draft)), e.id).toEqual(writeDraft(e.draft));
+    const full = { ...water, page: { show: 'text', text: '给自己看的' }, daily: { source: 'model', prompt: '写一句' }, remind: { times: ['09:00', '21:00'], days: [6, 7], text: '几杯？\n够不够？' } };
+    expect(writeDraft(readDraft(full))).toEqual(full);
+    const pool = { ...water, daily: { source: 'pool', pool: ['一', '二'], order: 'sequential' }, page: { show: 'pool' } };
+    expect(writeDraft(readDraft(pool))).toEqual(pool);
+  });
+});
+
+describe('每一项有自己的编号', () => {
+  it('读出来的、新加的、抄一份的都不重复；编号不发出去', () => {
+    const d = readDraft({ ...water, record: { fields: [{ label: '一' }, { label: '二' }] } });
+    const ids = [...d.fields, blankField(), blankField(), ...copyDraft(d).fields].map((f: Field) => f.id);
+    expect(new Set(ids).size).toBe(ids.length);
+    expect(JSON.stringify(writeDraft(d))).not.toContain('"id"');
+  });
+});
+
+describe('新建插件要的信息', () => {
+  const purpose = (id: string) => ({ id, title: '记东西，回头看', description: '你说一句，它记下来', glyph: '记', color: '#2563EB',
+    examples: [{ id: 'water', label: '喝水', sample: '', draft: { name: '喝水记录', icon: { glyph: '水', color: '#2563EB' }, intro: '…', abilities: [] } }] });
+  it('用途、例子、颜色和上限', () => {
+    const info = readInfo({ canCreate: true, purposes: [purpose('log')], colors: ['#7C3AED', '#2563EB'], limits: { name: 12, fields: 6 } }, 'zh');
+    expect(info).toMatchObject({ lang: 'zh', canCreate: true, colors: ['#7C3AED', '#2563EB'], limits: { name: 12 },
+      purposes: [{ kind: 'log', title: '记东西，回头看', glyph: '记', examples: [{ id: 'water', label: '喝水', sample: '', draft: { name: '喝水记录' } }] }] });
+  });
+  it('Scenario App 不认识的用途：跳过，不报错', () => {
+    const info = readInfo({ canCreate: true, purposes: [{ id: 'someday', schedule: '以后才有的东西' }, purpose('write'), purpose('inbox')], colors: [], limits: {} }, 'zh');
+    expect(info.purposes.map((p) => p.kind)).toEqual(['write', 'inbox']);
+  });
+  it('例子的问话：先放进草稿，提醒还是关着；例子自己不变', () => {
+    const [e] = readInfo({ canCreate: true, colors: [], limits: {}, purposes: [{ ...purpose('log'), examples: [{ id: 'w', label: '体重', ask: '今天体重多少？', draft: { name: '体重记录' } }] }] }, 'zh').purposes[0].examples;
+    expect(startExample(e)).toMatchObject({ remindOn: false, remindText: '今天体重多少？' });
+    expect(e.draft.remindText).toBe('');
+  });
+  it('没有 purposes 的按不能新建处理', () => {
+    expect(readInfo({ canCreate: true, colors: [], limits: {} }, 'zh')).toMatchObject({ canCreate: false, purposes: [] });
+  });
+});
diff --git a/web/src/builder/fixtures.ts b/web/src/builder/fixtures.ts
new file mode 100644
index 0000000..9dd7312
--- /dev/null
+++ b/web/src/builder/fixtures.ts
@@ -0,0 +1,14 @@
+// 测试用：和手机读同一份样例，都是后端的真实返回。
+// 用 glob、不用 import：构建镜像时没有 frontend 目录，那时类型检查也要过
+import { copyDraft, Draft, PurposeKind, readInfo } from './draft';
+
+const files = import.meta.glob<Record<string, unknown>>('../../../frontend/test/fixtures/plugin_*.json', { eager: true, import: 'default' });
+const read = (name: string) => files[`../../../frontend/test/fixtures/${name}.json`];
+export const builderJson = { zh: read('plugin_builder_zh'), en: read('plugin_builder_en') };
+export const scenesJson = read('plugin_scenes_zh') as Record<'log' | 'afterWork' | 'daily' | 'write' | 'inbox' | 'remind', object[]>;
+
+export const infoOf = (lang: 'zh' | 'en' = 'zh') => readInfo(builderJson[lang], lang);
+export const exampleOf = (kind: PurposeKind, id: string, lang: 'zh' | 'en' = 'zh') =>
+  infoOf(lang).purposes.find((p) => p.kind === kind)!.examples.find((e) => e.id === id)!;
+export const draftOf = (kind: PurposeKind, id: string, change: Partial<Draft> = {}, lang: 'zh' | 'en' = 'zh'): Draft =>
+  ({ ...copyDraft(exampleOf(kind, id, lang).draft), ...change });
diff --git a/web/src/builder/flow.test.ts b/web/src/builder/flow.test.ts
new file mode 100644
index 0000000..c656b74
--- /dev/null
+++ b/web/src/builder/flow.test.ts
@@ -0,0 +1,202 @@
+import { describe, expect, it } from 'vitest';
+import { Action, blankAbility, blankField, copyDraft, Draft, Field, PurposeKind, readDraft, writeDraft } from './draft';
+import { addTime, EVERY_DAY, issuesOf, purposeOf, remindDays, Step, stepForPath, stepsOf, toggleDay, turnRemind, WORKDAYS } from './flow';
+import { draftOf, exampleOf, infoOf } from './fixtures';
+
+// 手机 plugin_builder_flow_test.dart 的用例，逐条搬过来，名字也一样
+const info = infoOf();
+// 这一步的问题，写成「哪一处 问题」；还没填的前面加「还差」
+const issues = (step: Step, draft: Draft, lang: 'zh' | 'en' = 'zh') => issuesOf(step, draft, info.limits, lang)
+  .map((i) => `${i.missing ? '还差 ' : ''}${i.path} ${i.problem}${i.max === undefined ? '' : ` ${i.max}`}`);
+const first = (d: Draft, change: Partial<Field>): Draft => ({ ...d, fields: d.fields.map((f, i) => (i ? f : { ...f, ...change })) });
+const ability = (d: Draft, at: number, change: object): Draft => ({ ...d, abilities: d.abilities.map((a, i) => (i === at ? { ...a, ...change } : a)) });
+const does = (action: Action) => ({ ...blankAbility(), action });
+
+describe('每类用途有哪几步', () => {
+  it('Scenario 只问这一类需要的：帮我写东西后面只有三步', () => {
+    expect(stepsOf('write')).toEqual(['writeSetup', 'writeTalk', 'result']);
+    expect(stepsOf('log')).toEqual(['logSetup', 'logTalk', 'logDaily', 'logRemind', 'result']);
+    expect(stepsOf('daily')).toEqual(['dailySetup', 'dailyContent', 'result']);
+    expect(stepsOf('inbox')).toEqual(['inboxSetup', 'result']);
+    expect(stepsOf('remind')).toEqual(['remindSetup', 'remindTime', 'result']);
+  });
+});
+
+describe('认出是哪类用途', () => {
+  it('每个例子都能认回自己的用途，中英文都是', () => {
+    for (const lang of ['zh', 'en'] as const) for (const p of infoOf(lang).purposes) for (const e of p.examples) expect(purposeOf(e.draft), `${lang} ${e.id}`).toBe(p.kind);
+  });
+  it('用这几步能改出来的样子也认得：不看一眼、让 AI 每天现写', () => {
+    expect(purposeOf(draftOf('log', 'water', { daily: 'none' }))).toBe('log');
+    expect(purposeOf(draftOf('daily', 'line', { daily: 'model', page: 'none' }))).toBe('daily');
+  });
+  it('记东西开了提醒还是记东西', () => expect(purposeOf(draftOf('log', 'weight', { remindOn: true }))).toBe('log'));
+  it('Scenario 混着搭的认不出', () => {
+    const inbox = draftOf('inbox', 'inbox'), water = draftOf('log', 'water'), report = draftOf('write', 'report'), line = draftOf('daily', 'line');
+    const mixed: Record<string, Draft> = {
+      记东西又每天有AI写的卡片: { ...water, daily: 'model' }, 记东西但点开是一段说明: { ...water, page: 'text' }, 记东西但只会记: { ...water, abilities: water.abilities.slice(0, 1) },
+      帮我写东西又带上记过的: { ...ability(report, 0, { recentDays: 7 }), hasRecord: true }, 帮我写东西有两种写法: { ...report, abilities: [...report.abilities, does('ask_model')] },
+      每天给我一条但点开什么都没有: { ...line, page: 'none' }, 每天给我一条又会写东西: { ...line, abilities: [does('ask_model')] },
+      收集箱记的是数字: first(inbox, { type: 'number' }), 收集箱每天有卡片: { ...inbox, daily: 'records_summary' }, 收集箱整理时不带存着的: ability(inbox, 1, { recentDays: 0 }),
+      周报加了提醒: { ...report, remindOn: true }, 每天给我一条加了提醒: { ...line, remindOn: true }, 收集箱加了提醒: { ...inbox, remindOn: true },
+      到点叫我又有每天的卡片: draftOf('remind', 'walk', { daily: 'model' }), 到点叫我把提醒关了: draftOf('remind', 'walk', { remindOn: false }), 什么都没有: readDraft({}),
+    };
+    for (const [what, d] of Object.entries(mixed)) expect(purposeOf(d), what).toBeNull();
+  });
+});
+
+describe('每一步的检查：没填的', () => {
+  it('例子原样时每一步都没有问题', () => {
+    const all: [PurposeKind, string][] = [['log', 'water'], ['log', 'weight'], ['log', 'spending'], ['log', 'checkin'], ['write', 'report'], ['write', 'email'],
+      ['write', 'translate'], ['inbox', 'inbox'], ['log', 'after-work'], ['remind', 'walk'], ['remind', 'drink']];
+    for (const [kind, id] of all) for (const step of [...stepsOf(kind), 'more'] as Step[]) expect(issues(step, draftOf(kind, id)), `${id} ${step}`).toEqual([]);
+  });
+  it('记东西：名字、要记的名字、两句话', () => {
+    const d = draftOf('log', 'custom', { intro: '说一句，就记下' });
+    expect(issues('logSetup', d)).toEqual(['还差 name name', '还差 record.fields.0.label fieldLabel']);
+    expect(issues('logTalk', d)).toEqual(['还差 abilities.0.example talk', '还差 abilities.1.example talk']);
+    expect(issues('logSetup', { ...d, fields: [], name: '俯卧撑' })).toEqual(['还差 record.fields fields']);
+  });
+  it('选项一个没写也算还差', () => expect(issues('logSetup', first(draftOf('log', 'water'), { type: 'choice' }))).toEqual(['还差 record.fields.0.options options']));
+  it('每天给我一条：一条都没写；让 AI 写时没写要求', () => {
+    expect(issues('dailyContent', draftOf('daily', 'line'))).toEqual(['还差 daily.pool pool']);
+    expect(issues('dailyContent', draftOf('daily', 'line', { daily: 'model' }))).toEqual(['还差 daily.prompt prompt']);
+  });
+  it('帮我写东西：要求和怎么说', () => {
+    const d = draftOf('write', 'own', { name: '翻译', intro: '翻译' });
+    expect(issues('writeSetup', d)).toEqual(['还差 abilities.0.prompt prompt']);
+    expect(issues('writeTalk', d)).toEqual(['还差 abilities.0.example talk']);
+  });
+  it('提醒：没选时间、没选哪几天、没写话；关着就不查', () => {
+    const d = draftOf('log', 'weight', { remindOn: true, remindTimes: [], remindDays: [], remindText: ' ' });
+    for (const step of ['logRemind', 'more'] as Step[]) expect(issues(step, d), step).toEqual(['还差 remind.times remindTime', '还差 remind.days remindDay', '还差 remind.text remindText']);
+    expect(issues('logRemind', { ...d, remindOn: false })).toEqual([]);
+  });
+  it('到点叫我：名字和说的话在一步，时间在下一步', () => {
+    const d = draftOf('remind', 'own', { intro: '到点叫你一声', remindTimes: [] });
+    expect(issues('remindSetup', d)).toEqual(['还差 name name', '还差 remind.text remindText']);
+    expect(issues('remindTime', d)).toEqual(['还差 remind.times remindTime']);
+  });
+  it('简介或图标清空了', () => expect(issues('logSetup', draftOf('log', 'water', { intro: ' ', glyph: '' }))).toEqual(['还差 icon.glyph glyph', '还差 intro intro']));
+});
+
+describe('每一步的检查：不对的', () => {
+  it('Scenario 输入时提示超长：名字第 13 个字', () => expect(issues('logSetup', draftOf('log', 'water', { name: '一二三四五六七八九十一二三' }))).toEqual(['name tooLong 12']));
+  it('超长：简介、要记的名字、单位、两句话、要求；首尾空格不算', () => {
+    const d = first(draftOf('log', 'water', { name: '  喝水记录  ', intro: '字'.repeat(31) }), { label: '字'.repeat(9), unit: '一二三四五' });
+    expect(issues('logSetup', d)).toEqual(['intro tooLong 30', 'record.fields.0.label tooLong 8', 'record.fields.0.unit tooLong 4']);
+    expect(issues('logTalk', ability(d, 0, { example: '字'.repeat(31) }))).toEqual(['abilities.0.example tooLong 30']);
+    expect(issues('writeSetup', ability(draftOf('write', 'report'), 0, { prompt: '字'.repeat(501) }))).toEqual(['abilities.0.prompt tooLong 500']);
+  });
+  it('英文插件的简介最多 80 个字符，图标是一到两个大写字母', () => {
+    expect(issues('logSetup', draftOf('log', 'water', { intro: 'a'.repeat(80) }, 'en'), 'en')).toEqual([]);
+    expect(issues('logSetup', draftOf('log', 'water', { intro: 'a'.repeat(81), glyph: 'w' }, 'en'), 'en')).toEqual(['icon.glyph glyph', 'intro tooLong 80']);
+  });
+  it('重名、数量超过上限', () => {
+    const d = draftOf('log', 'spending');
+    expect(issues('logSetup', { ...d, fields: d.fields.map((f, i) => (i === 2 ? { ...f, label: '金额' } : f)) })).toEqual(['record.fields.2.label duplicate']);
+    expect(issues('logSetup', { ...d, fields: Array.from({ length: 7 }, (_, i) => ({ ...blankField(), label: `第${i}项` })) })).toEqual(['record.fields tooMany 6']);
+  });
+  it('选项：太少、太多、太长、重复', () => {
+    const d = draftOf('log', 'spending');
+    const withOptions = (options: string[]) => issues('logSetup', { ...d, fields: d.fields.map((f, i) => (i === 1 ? { ...f, options } : f)) });
+    expect(withOptions(['吃饭'])).toEqual(['record.fields.1.options tooFewOptions 6']);
+    expect(withOptions(Array.from({ length: 7 }, (_, i) => `${i}`))).toEqual(['record.fields.1.options tooManyOptions 6']);
+    expect(withOptions(['吃饭', '一二三四五六七八九'])).toEqual(['record.fields.1.options optionTooLong 8']);
+    expect(withOptions(['吃饭', '吃饭'])).toEqual(['record.fields.1.options optionDuplicate']);
+  });
+  it('提醒：话太长、时间太多', () => {
+    const d = draftOf('remind', 'walk', { remindText: '字'.repeat(101), remindTimes: Array.from({ length: 7 }, (_, i) => `0${i}:00`) });
+    expect(issues('remindSetup', d)).toEqual(['remind.text tooLong 100']);
+    expect(issues('remindTime', d)).toEqual(['remind.times tooManyTimes 6']);
+  });
+  it('自己写的内容：太多条、某一条太长', () => {
+    expect(issues('dailyContent', draftOf('daily', 'line', { pool: Array(101).fill('一条') }))).toEqual(['daily.pool tooManyLines 100']);
+    expect(issues('dailyContent', draftOf('daily', 'line', { pool: ['第一条', '字'.repeat(201)] }))).toEqual(['daily.pool.1 lineTooLong 200']);
+  });
+});
+
+describe('更多设置：全部都查', () => {
+  it('名字、内容、要求、说明一起查，每条都指到那一处', () => {
+    expect(issues('more', ability(draftOf('log', 'water', { name: '', daily: 'model', page: 'text' }), 0, { example: '' })))
+      .toEqual(['还差 name name', '还差 abilities.0.example talk', '还差 daily.prompt prompt', '还差 page.text pageText']);
+  });
+  it('超长：每天现写的要求、点开看的说明、以前写过的「秘书什么时候用」', () => {
+    const d = ability(draftOf('log', 'water', { daily: 'model', dailyPrompt: '字'.repeat(501), page: 'text', pageText: '字'.repeat(501) }), 1, { when: '字'.repeat(61) });
+    expect(issues('more', d)).toEqual(['abilities.1.when tooLong 60', 'daily.prompt tooLong 500', 'page.text tooLong 500']);
+  });
+  it('以前写过「秘书什么时候用」的旧插件，没有例句也可以', () => {
+    const d = ability(draftOf('log', 'water'), 1, { example: '', when: '用户问最近喝了多少水时' });
+    expect([issues('more', d), issues('logTalk', d)]).toEqual([[], []]);
+  });
+  it('要用到记过的内容，却没有要记的', () => {
+    expect(issues('more', draftOf('log', 'water', { hasRecord: false, fields: [] })))
+      .toEqual(['还差 abilities.0.action saves', '还差 abilities.1.action saves', '还差 daily.source saves', '还差 page.show saves']);
+  });
+  it('帮我写东西点错「要记东西」、勾了带最近的、又改回不记：还认得出是帮我写', () => {
+    expect(purposeOf(ability(draftOf('write', 'report'), 0, { recentDays: 7 }))).toBe('write');
+  });
+  it('点开看写好的内容，每天那张却不是写好的内容；三样都没有', () => {
+    expect(issues('more', draftOf('daily', 'line', { daily: 'none' }))).toEqual(['page.show pagePool']);
+    const empty: Draft = { ...readDraft({}), name: '空的', glyph: '空', intro: '空的' };
+    expect(issues('more', empty)).toEqual(['还差 abilities nothing']);
+    expect(issues('more', { ...copyDraft(empty), remindOn: true, remindTimes: ['09:00'], remindDays: [1], remindText: '喝水' }), '只有提醒也算一样').toEqual([]);
+    expect(issues('more', { ...empty, abilities: Array.from({ length: 4 }, () => ({ ...blankAbility(), when: '随时' })), hasRecord: true, fields: [{ ...blankField(), label: '事' }] }))
+      .toEqual(['abilities tooManyAbilities 3']);
+  });
+});
+
+describe('有记录时', () => {
+  it('原来的选项少了一个或改了：不对；只加没有问题；新加的项不管', () => {
+    const recorded = [{ ...blankField(), key: 'f1', label: '花在哪', type: 'choice' as const, options: ['吃饭', '交通'] }];
+    const check = (options: string[]) => issuesOf('logSetup', draftOf('log', 'water', { fields: [
+      { ...recorded[0], options }, { ...blankField(), label: '和谁', type: 'choice', options: ['家人', '同事'] }] }), info.limits, 'zh', recorded).map((i) => `${i.path} ${i.problem}`);
+    expect(check(['吃饭', '交通', '看病'])).toEqual([]);
+    expect(check(['交通', '吃饭'])).toEqual([]);
+    expect(check(['吃饭', '看病'])).toEqual(['record.fields.0.options optionLocked']);
+  });
+});
+
+describe('按 path 找到能改的那一步', () => {
+  it('Scenario 后端发现的问题能直接去改：名字回到填名字的那一步', () => {
+    expect((['log', 'daily', 'write', 'inbox', 'remind'] as const).map((k) => stepForPath(k, 'name'))).toEqual(['logSetup', 'dailySetup', 'writeSetup', 'inboxSetup', 'remindSetup']);
+    for (const path of ['intro', 'icon.glyph', 'icon.color']) expect(stepForPath('log', path)).toBe('logSetup');
+  });
+  it.each<[PurposeKind | null, string, Step | null]>([
+    ['log', 'record.fields.0.label', 'logSetup'], ['log', 'abilities.1.example', 'logTalk'], ['write', 'abilities.0.prompt', 'writeSetup'], ['write', 'abilities.0.example', 'writeTalk'],
+    ['daily', 'daily.pool.3', 'dailyContent'], ['daily', 'daily.prompt', 'dailyContent'], ['inbox', 'abilities.0.example', 'inboxSetup'],
+    ['log', 'remind.text', 'logRemind'], ['log', 'remind.times', 'logRemind'], ['remind', 'remind.text', 'remindSetup'], ['remind', 'remind.days', 'remindTime'], ['write', 'remind.text', 'more'],
+    ['inbox', 'record.fields.0.label', 'more'], ['log', 'abilities.0.when', 'more'], ['inbox', 'abilities.1.prompt', 'more'], ['daily', 'page.show', 'more'], [null, 'name', 'more'],
+    ['log', 'plugins', null], ['log', '', 'more'],
+  ])('%s 的 %s 去 %s', (kind, path, step) => expect(stepForPath(kind, path)).toBe(step));
+});
+
+it('时间按先后排、不重复；哪几天写成每天、工作日或者自己选', () => {
+  let d = addTime(addTime(draftOf('remind', 'walk'), '09:30'), '15:00');
+  expect(d.remindTimes).toEqual(['09:30', '10:00', '15:00']);
+  d = toggleDay(toggleDay(d, 3), 7);
+  expect(d.remindDays).toEqual([1, 2, 4, 5, 7]);
+  expect([EVERY_DAY, WORKDAYS, [], [1, 3]].map(remindDays)).toEqual(['every', 'workdays', 'custom', 'custom']);
+});
+
+describe('第一次打开提醒先填好', () => {
+  it('每天 21:00 和一句问话，给早就建好的体重插件加提醒也是；改过再关再开，改过的还在', () => {
+    const d = turnRemind(draftOf('log', 'weight'), true, 'zh');
+    expect(d).toMatchObject({ remindOn: true, remindTimes: ['21:00'], remindDays: EVERY_DAY, remindText: '今天体重多少？' });
+    const mine = { ...d, remindTimes: ['22:00'], remindDays: [6], remindText: '称了吗？' };
+    expect(turnRemind(turnRemind(mine, false, 'zh'), true, 'zh')).toEqual(mine);
+  });
+  it('问话用插件自己的语言写', () => expect(turnRemind(draftOf('log', 'weight', {}, 'en'), true, 'en').remindText).toBe('Weight today?'));
+  it('例子自带的时间不动', () => {
+    expect(turnRemind(turnRemind(draftOf('log', 'after-work'), false, 'zh'), true, 'zh')).toMatchObject({ remindTimes: ['17:30'], remindDays: WORKDAYS });
+  });
+  it('周报没有现成的问话，等用户写', () => expect(issues('more', turnRemind(draftOf('write', 'report'), true, 'zh'))).toEqual(['还差 remind.text remindText']));
+});
+
+it('不改原来那一份：每个改草稿的函数都给新的', () => {
+  const d = Object.freeze(draftOf('log', 'weight'));
+  const before = JSON.stringify(writeDraft(d));
+  addTime(d, '09:00'); toggleDay(d, 1); turnRemind(d, true, 'zh');
+  expect(JSON.stringify(writeDraft(d))).toBe(before);
+  expect(exampleOf('log', 'weight').draft.remindTimes).toEqual([]);
+});
```

- [ ] **步骤 2：看着它失败**

运行：`cd web && ./node_modules/.bin/vitest run src/builder`

预期：`draft.test.ts`、`flow.test.ts` 两个文件跑不起来：`./draft`、`./flow` 还不存在。

- [ ] **步骤 3：放实现**

```diff
diff --git a/web/src/builder/draft.ts b/web/src/builder/draft.ts
new file mode 100644
index 0000000..13dd018
--- /dev/null
+++ b/web/src/builder/draft.ts
@@ -0,0 +1,107 @@
+import { Lang } from '../i18n';
+
+// 自建插件的草稿：读后端的插件包，改完再写回同样的形状。规则和手机 models/recipe_draft.dart 一样
+export type FieldType = 'text' | 'number' | 'boolean' | 'choice';
+export type Action = 'add_record' | 'show_recent' | 'ask_model' | 'suggest_tasks';
+export type Daily = 'none' | 'pool' | 'model' | 'records_summary';
+export type PageShow = 'none' | 'records' | 'pool' | 'text';
+
+// id 只在这个页面里用：删掉中间一项时，后面几项的展开状态和红字跟着自己走
+export type Field = { id: string; key?: string; label: string; type: FieldType; unit: string; latestOnly: boolean; options: string[] };
+export type Ability = { id: string; action: Action; when: string; example: string; prompt: string; recentDays: number };
+export type Draft = {
+  name: string; glyph: string; color: string; intro: string;
+  hasRecord: boolean; fields: Field[]; abilities: Ability[];
+  daily: Daily; pool: string[]; poolOrder: 'sequential' | 'random'; dailyPrompt: string;
+  page: PageShow; pageText: string;
+  // 开没开和内容分开记：关掉再打开，改过的时间和话都还在；只有开着才发给后端
+  remindOn: boolean; remindTimes: string[]; remindDays: number[]; remindText: string;
+};
+
+type Json = Record<string, unknown>;
+const text = (x: unknown) => (typeof x === 'string' ? x : '');
+const object = (x: unknown) => (typeof x === 'object' && x !== null ? x as Json : undefined);
+// 存坏了的插件也要读得进来，才改得了、删得掉：不是这一种的都不要
+const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
+const objects = (x: unknown) => list(x).map((v) => object(v) ?? {});
+const texts = (x: unknown) => list(x).filter((v) => typeof v === 'string');
+const numbers = (x: unknown) => list(x).filter((v) => typeof v === 'number');
+const oneOf = <T extends string>(x: unknown, all: readonly T[], or: T) => (all.includes(x as T) ? x as T : or);
+
+const newId = () => crypto.randomUUID();
+export const blankField = (): Field => ({ id: newId(), label: '', type: 'text', unit: '', latestOnly: false, options: [] });
+export const blankAbility = (): Ability => ({ id: newId(), action: 'add_record', when: '', example: '', prompt: '', recentDays: 0 });
+
+export function readDraft(json: unknown): Draft {
+  const p = object(json) ?? {};
+  const icon = object(p.icon), record = object(p.record), daily = object(p.daily), page = object(p.page), remind = object(p.remind);
+  return {
+    name: text(p.name), glyph: text(icon?.glyph), color: text(icon?.color) || '#7C3AED', intro: text(p.intro),
+    hasRecord: record !== undefined,
+    fields: objects(record?.fields).map((f) => ({
+      ...blankField(), key: text(f.key) || undefined, label: text(f.label), type: oneOf(f.type, ['text', 'number', 'boolean', 'choice'], 'text'),
+      unit: text(f.unit), latestOnly: f.agg === 'latest', options: texts(f.options),
+    })),
+    abilities: objects(p.abilities).map((a) => ({
+      ...blankAbility(), action: oneOf(a.action, ['add_record', 'show_recent', 'ask_model', 'suggest_tasks'], 'add_record'),
+      when: text(a.when), example: text(a.example), prompt: text(a.prompt), recentDays: typeof a.recentDays === 'number' ? a.recentDays : 0,
+    })),
+    daily: oneOf(daily?.source, ['pool', 'model', 'records_summary'], 'none' as Daily),
+    pool: texts(daily?.pool), poolOrder: oneOf(daily?.order, ['sequential', 'random'], 'sequential'), dailyPrompt: text(daily?.prompt),
+    page: oneOf(page?.show, ['records', 'pool', 'text'], 'none' as PageShow), pageText: text(page?.text),
+    remindOn: remind !== undefined, remindTimes: texts(remind?.times), remindDays: numbers(remind?.days), remindText: text(remind?.text),
+  };
+}
+
+// 保存是整份替换：这里漏写一个键，用户存一次就丢一次
+export function writeDraft(d: Draft): Json {
+  return {
+    name: d.name, icon: { glyph: d.glyph, color: d.color }, intro: d.intro,
+    ...(d.hasRecord ? { record: { fields: d.fields.map(writeField) } } : {}),
+    abilities: d.abilities.map((a) => ({
+      action: a.action,
+      ...(a.when ? { when: a.when } : {}), // 没有就不发，后端按例句写
+      ...(a.example ? { example: a.example } : {}), ...(a.prompt ? { prompt: a.prompt } : {}),
+      ...(d.hasRecord && a.recentDays > 0 ? { recentDays: a.recentDays } : {}),
+    })),
+    ...(d.daily === 'pool' ? { daily: { source: 'pool', pool: d.pool, order: d.poolOrder } } : {}),
+    ...(d.daily === 'model' ? { daily: { source: 'model', prompt: d.dailyPrompt } } : {}),
+    ...(d.daily === 'records_summary' ? { daily: { source: 'records_summary' } } : {}),
+    ...(d.page === 'text' ? { page: { show: 'text', text: d.pageText } } : d.page === 'none' ? {} : { page: { show: d.page } }),
+    ...(d.remindOn ? { remind: { times: d.remindTimes, days: d.remindDays, text: d.remindText } } : {}),
+  };
+}
+// 单位和汇总方式只属于数字，选项只属于选项：换过类型留下的旧值不发，后端会当成不合格
+const writeField = (f: Field): Json => ({
+  ...(f.key ? { key: f.key } : {}), label: f.label, type: f.type,
+  ...(f.type === 'number' && f.unit ? { unit: f.unit } : {}), ...(f.type === 'number' && f.latestOnly ? { agg: 'latest' } : {}),
+  ...(f.type === 'choice' ? { options: f.options } : {}),
+});
+// 抄一份会发给后端的内容，每一项换新的编号
+export const copyDraft = (d: Draft): Draft => readDraft(writeDraft(d));
+
+// GET /plugins/builder
+export type PurposeKind = 'log' | 'daily' | 'write' | 'inbox' | 'remind';
+export type Example = { id: string; label: string; draft: Draft; sample: string; ask: string };
+export type Purpose = { kind: PurposeKind; title: string; description: string; glyph: string; color: string; examples: Example[] };
+// lang：这些文字和例子是什么语言的，照例子建出来的插件就是什么语言
+export type BuilderInfo = { lang: Lang; canCreate: boolean; purposes: Purpose[]; colors: string[]; limits: Record<string, number> };
+
+const KINDS: readonly PurposeKind[] = ['log', 'daily', 'write', 'inbox', 'remind'];
+export function readInfo(json: unknown, lang: Lang): BuilderInfo {
+  const p = object(json) ?? {};
+  return {
+    lang, canCreate: p.canCreate === true && Array.isArray(p.purposes),
+    // 网页不认识的用途跳过：每一类有哪几步写在 flow.ts 里
+    purposes: objects(p.purposes).filter((x) => KINDS.includes(x.id as PurposeKind)).map((x) => ({
+      kind: x.id as PurposeKind, title: text(x.title), description: text(x.description), glyph: text(x.glyph), color: text(x.color),
+      examples: objects(x.examples).map((e) => ({ id: text(e.id), label: text(e.label), draft: readDraft(e.draft), sample: text(e.sample), ask: text(e.ask) })),
+    })),
+    colors: texts(p.colors), limits: (object(p.limits) ?? {}) as Record<string, number>,
+  };
+}
+// 从这个例子开始填：一份新的，问话先放好（提醒还是关着的，打开才用上）
+export function startExample(e: Example): Draft {
+  const d = copyDraft(e.draft);
+  return d.remindOn ? d : { ...d, remindText: e.ask };
+}
diff --git a/web/src/builder/flow.ts b/web/src/builder/flow.ts
new file mode 100644
index 0000000..a7b8b6f
--- /dev/null
+++ b/web/src/builder/flow.ts
@@ -0,0 +1,157 @@
+import { Lang, tIn } from '../i18n';
+import { Action, Daily, Draft, Field, PurposeKind } from './draft';
+
+// 新建、编辑插件的流程：每类用途有哪几步、每一步查什么、按结构认出是哪类用途。都是纯函数，规则和手机 builder_flow.dart 一样
+
+// 第一步「选用途」不在里面；more 是「更多设置」那一页
+export type Step = 'logSetup' | 'logTalk' | 'logDaily' | 'logRemind' | 'dailySetup' | 'dailyContent' | 'writeSetup' | 'writeTalk'
+  | 'inboxSetup' | 'remindSetup' | 'remindTime' | 'result' | 'more';
+const STEPS: Record<PurposeKind, Step[]> = {
+  log: ['logSetup', 'logTalk', 'logDaily', 'logRemind', 'result'], daily: ['dailySetup', 'dailyContent', 'result'],
+  write: ['writeSetup', 'writeTalk', 'result'], inbox: ['inboxSetup', 'result'], remind: ['remindSetup', 'remindTime', 'result'],
+};
+export const stepsOf = (kind: PurposeKind): Step[] => STEPS[kind];
+
+// 这几步表达不了的（混着搭过的）返回 null，用「更多设置」改
+export function purposeOf(d: Draft): PurposeKind | null {
+  const does = (...want: Action[]) => d.abilities.length === want.length && d.abilities.every((a, i) => a.action === want[i]);
+  const daily = (...ok: Daily[]) => ok.includes(d.daily);
+  const showsRecords = d.hasRecord && d.page === 'records';
+  if (showsRecords && does('add_record', 'show_recent') && daily('none', 'records_summary')) return 'log';
+  if (d.remindOn) return !d.hasRecord && does() && daily('none') && d.page === 'none' ? 'remind' : null;
+  if (showsRecords && does('add_record', 'suggest_tasks') && d.abilities[1].recentDays > 0
+    && d.fields.length === 1 && d.fields[0].type === 'text' && daily('none')) return 'inbox';
+  if (d.hasRecord) return null;
+  if (does('ask_model') && daily('none') && d.page === 'none') return 'write';
+  return does() && ((daily('pool') && d.page === 'pool') || (daily('model') && d.page === 'none')) ? 'daily' : null;
+}
+
+export type Problem = 'name' | 'glyph' | 'intro' | 'fields' | 'saves' | 'fieldLabel' | 'options' | 'talk' | 'prompt' | 'pool' | 'pageText' | 'nothing'
+  | 'tooLong' | 'duplicate' | 'tooMany' | 'tooFewOptions' | 'tooManyOptions' | 'optionTooLong' | 'optionDuplicate' | 'optionLocked' | 'tooManyLines'
+  | 'lineTooLong' | 'tooManyAbilities' | 'pagePool' | 'remindTime' | 'remindDay' | 'remindText' | 'tooManyTimes';
+// path 和后端 issues 的写法一样，比如 record.fields.0.label。missing：还没填，写在按钮上方；否则是填得不对，标在那一处下面
+export type Issue = { path: string; problem: Problem; missing: boolean; max?: number };
+
+// 这一步的全部问题；没有问题才能点下一步。lang 是插件的语言；recorded 是已经有记录的插件编辑前要记的几项，选项只能加
+export function issuesOf(step: Step, d: Draft, limits: Record<string, number>, lang: Lang, recorded: Field[] = []): Issue[] {
+  const out: Issue[] = [];
+  const missing = (path: string, problem: Problem) => { out.push({ path, problem, missing: true }); };
+  const wrong = (path: string, problem: Problem, limit?: string) => { out.push({ path, problem, missing: false, max: limit === undefined ? undefined : limits[limit] }); };
+  const over = (count: number, limit: string) => count > (limits[limit] ?? count);
+  const text = (path: string, value: string, limit: string, problem: Problem) => {
+    if (!value.trim()) missing(path, problem);
+    else if (over(value.trim().length, limit)) wrong(path, 'tooLong', limit);
+  };
+
+  const basics = () => {
+    text('name', d.name, 'name', 'name');
+    if (!d.glyph) missing('icon.glyph', 'glyph');
+    else if (!(lang === 'zh' ? /^[\u4e00-\u9fff]$/ : /^[A-Z]{1,2}$/).test(d.glyph)) wrong('icon.glyph', 'glyph');
+    text('intro', d.intro, lang === 'zh' ? 'introZh' : 'introEn', 'intro');
+  };
+  const options = (path: string, all: string[]) => {
+    if (!all.length) missing(path, 'options');
+    else if (all.length < 2) wrong(path, 'tooFewOptions', 'options');
+    else if (over(all.length, 'options')) wrong(path, 'tooManyOptions', 'options');
+    else if (all.some((o) => over(o.length, 'optionLabel'))) wrong(path, 'optionTooLong', 'optionLabel');
+    else if (new Set(all).size < all.length) wrong(path, 'optionDuplicate');
+  };
+  const fields = () => {
+    if (!d.hasRecord) return;
+    if (!d.fields.length) return missing('record.fields', 'fields');
+    if (over(d.fields.length, 'fields')) return wrong('record.fields', 'tooMany', 'fields');
+    const seen = new Set<string>();
+    d.fields.forEach((f, i) => {
+      const path = `record.fields.${i}`, label = f.label.trim();
+      text(`${path}.label`, f.label, 'fieldLabel', 'fieldLabel');
+      if (label && seen.has(label)) wrong(`${path}.label`, 'duplicate');
+      seen.add(label);
+      if (f.type === 'number' && over(f.unit.trim().length, 'unit')) wrong(`${path}.unit`, 'tooLong', 'unit');
+      if (f.type !== 'choice') return;
+      const before = recorded.find((r) => f.key && r.key === f.key)?.options ?? [];
+      if (before.every((o) => f.options.includes(o))) options(`${path}.options`, f.options);
+      else wrong(`${path}.options`, 'optionLocked');
+    });
+  };
+  // 以前建的插件写的是「秘书什么时候用」，没有例句也行
+  const talkOf = (i: number) => { if (d.abilities[i].example.trim() || !d.abilities[i].when.trim()) text(`abilities.${i}.example`, d.abilities[i].example, 'example', 'talk'); };
+  const promptOf = (i: number) => { if (['ask_model', 'suggest_tasks'].includes(d.abilities[i].action)) text(`abilities.${i}.prompt`, d.abilities[i].prompt, 'prompt', 'prompt'); };
+  const talk = () => d.abilities.forEach((_, i) => talkOf(i));
+  const prompts = () => d.abilities.forEach((_, i) => promptOf(i));
+  const abilities = () => {
+    if (over(d.abilities.length, 'abilities')) return wrong('abilities', 'tooManyAbilities', 'abilities');
+    d.abilities.forEach((a, i) => {
+      if (['add_record', 'show_recent'].includes(a.action) && !d.hasRecord) missing(`abilities.${i}.action`, 'saves');
+      if (over(a.when.trim().length, 'when')) wrong(`abilities.${i}.when`, 'tooLong', 'when');
+      talkOf(i);
+      promptOf(i);
+    });
+  };
+  const daily = () => {
+    if (d.daily === 'records_summary' && !d.hasRecord) missing('daily.source', 'saves');
+    if (d.daily === 'model') text('daily.prompt', d.dailyPrompt, 'prompt', 'prompt');
+    if (d.daily !== 'pool') return;
+    if (!d.pool.length) return missing('daily.pool', 'pool');
+    if (over(d.pool.length, 'pool')) return wrong('daily.pool', 'tooManyLines', 'pool');
+    const long = d.pool.findIndex((line) => over(line.length, 'poolItem'));
+    if (long >= 0) wrong(`daily.pool.${long}`, 'lineTooLong', 'poolItem');
+  };
+  const page = () => {
+    if (d.page === 'none' && !d.abilities.length && d.daily === 'none' && !d.remindOn) missing('abilities', 'nothing');
+    if (d.page === 'records' && !d.hasRecord) missing('page.show', 'saves');
+    if (d.page === 'pool' && d.daily !== 'pool') wrong('page.show', 'pagePool');
+    if (d.page === 'text') text('page.text', d.pageText, 'pageText', 'pageText');
+  };
+  const remindWhen = () => {
+    if (!d.remindOn) return;
+    if (!d.remindTimes.length) missing('remind.times', 'remindTime');
+    else if (over(d.remindTimes.length, 'remindTimes')) wrong('remind.times', 'tooManyTimes', 'remindTimes');
+    if (!d.remindDays.length) missing('remind.days', 'remindDay');
+  };
+  const remindText = () => { if (d.remindOn) text('remind.text', d.remindText, 'remindText', 'remindText'); };
+
+  const checks: Record<Step, (() => void)[]> = {
+    logSetup: [basics, fields], logTalk: [talk], logDaily: [], logRemind: [remindWhen, remindText],
+    dailySetup: [basics], dailyContent: [daily], writeSetup: [basics, prompts], writeTalk: [talk], inboxSetup: [basics, talk],
+    remindSetup: [basics, remindText], remindTime: [remindWhen], result: [],
+    more: [basics, fields, abilities, daily, page, remindWhen, remindText],
+  };
+  checks[step].forEach((check) => check());
+  return out;
+}
+
+// 后端返回的问题该回哪一步改。kind 是现在的内容属于哪类用途；返回 null 表示和填的内容无关（已经建满了）
+export function stepForPath(kind: PurposeKind | null, path: string): Step | null {
+  if (path === 'plugins') return null;
+  if (kind === null) return 'more';
+  if (path === 'name' || path === 'intro' || path.startsWith('icon.')) return stepsOf(kind)[0];
+  const talk = /^abilities\..*\.example$/.test(path);
+  if (kind === 'log') return path.startsWith('record.') ? 'logSetup' : talk ? 'logTalk' : path.startsWith('remind.') ? 'logRemind' : 'more';
+  if (kind === 'daily') return path.startsWith('daily.') ? 'dailyContent' : 'more';
+  if (kind === 'write') return path.endsWith('.prompt') ? 'writeSetup' : talk ? 'writeTalk' : 'more';
+  if (kind === 'inbox') return talk ? 'inboxSetup' : 'more';
+  return path === 'remind.text' ? 'remindSetup' : path.startsWith('remind.') ? 'remindTime' : 'more';
+}
+
+// 到点提醒
+export const WORKDAYS = [1, 2, 3, 4, 5];
+export const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7];
+export const remindDays = (days: number[]) => (`${days}` === `${EVERY_DAY}` ? 'every' : `${days}` === `${WORKDAYS}` ? 'workdays' : 'custom');
+const inOrder = (all: string[]) => [...new Set(all)].sort();
+export const addTime = (d: Draft, time: string): Draft => ({ ...d, remindTimes: inOrder([...d.remindTimes, time]) });
+export const toggleDay = (d: Draft, day: number): Draft =>
+  ({ ...d, remindDays: (d.remindDays.includes(day) ? d.remindDays.filter((x) => x !== day) : [...d.remindDays, day]).sort() });
+
+// 到点问的那句，按要记的第一项写；不记东西、还没写记什么时是空的
+export function remindLine(d: Draft, lang: Lang): string {
+  const item = d.fields[0]?.label.trim();
+  if (!item) return '';
+  if (d.fields[0].type === 'number') return tIn(lang, 'pluginBuilderAutoRemindNumber', { item });
+  if (d.fields[0].type === 'boolean') return tIn(lang, 'pluginBuilderAutoRemindBoolean', { item });
+  return d.name.trim() && tIn(lang, 'pluginBuilderAutoRemind', { name: d.name.trim() });
+}
+// 第一次打开先填好每天 21:00，要记东西的再填好一句问话；关掉再打开，改过的都还在。lang 是插件的语言
+export const turnRemind = (d: Draft, on: boolean, lang: Lang): Draft => (!on ? { ...d, remindOn: false } : {
+  ...d, remindOn: true, remindTimes: d.remindTimes.length ? d.remindTimes : ['21:00'], remindDays: d.remindDays.length ? d.remindDays : EVERY_DAY,
+  remindText: d.remindText.trim() ? d.remindText : remindLine(d, lang),
+});
```

- [ ] **步骤 4：全部通过**

运行（三条可以同时跑）：`cd web && ./node_modules/.bin/vitest run`、`./node_modules/.bin/tsc -b --noEmit`、`./node_modules/.bin/oxlint`

预期：598 条通过；类型检查和 lint 没有任何输出。

- [ ] **步骤 5：勾上 `tasks.md` 的对应项，提交**

```bash
git commit -m "网页：插件包的读写和每一步的检查，照手机搬"
```

### Task 3：代填（tasks.md 1.2）

**文件：**
- 新建：`web/src/builder/autofill.test.ts`
- 新建：`web/src/builder/autofill.ts`

**接口：**
- 用到：Task 2 的 `Draft`、`Purpose`、`remindLine`，Task 1 的 `tIn`。
- 产出：`Auto`、`startAuto(purpose, lang, example)`、`applyAuto(draft, auto)`（返回 `{ draft, auto }`）。

- [ ] **步骤 1：放测试**

```diff
diff --git a/web/src/builder/autofill.test.ts b/web/src/builder/autofill.test.ts
new file mode 100644
index 0000000..0814d1e
--- /dev/null
+++ b/web/src/builder/autofill.test.ts
@@ -0,0 +1,130 @@
+import { describe, expect, it } from 'vitest';
+import { applyAuto, startAuto } from './autofill';
+import { blankAbility, Draft, Field, PurposeKind, startExample, writeDraft } from './draft';
+import { draftOf, exampleOf, infoOf } from './fixtures';
+import { EVERY_DAY, issuesOf, stepsOf, turnRemind } from './flow';
+
+// 手机 plugin_builder_flow_test.dart「能代填的先代填」，逐条搬过来，名字也一样
+const issues = (step: Parameters<typeof issuesOf>[0], d: Draft, lang: 'zh' | 'en' = 'zh') => issuesOf(step, d, infoOf(lang).limits, lang).map((i) => `${i.path} ${i.problem}`);
+const purpose = (kind: PurposeKind, lang: 'zh' | 'en' = 'zh') => infoOf(lang).purposes.find((p) => p.kind === kind)!;
+// 从例子开始填，每改一次就代填一遍
+function filler(kind: PurposeKind, id: string, lang: 'zh' | 'en' = 'zh', from = startExample(exampleOf(kind, id, lang))) {
+  let state = applyAuto(from, startAuto(purpose(kind, lang), lang, startExample(exampleOf(kind, id, lang))));
+  const edit = (change: Partial<Draft> | ((d: Draft) => Draft)) => {
+    state = applyAuto(typeof change === 'function' ? change(state.draft) : { ...state.draft, ...change }, state.auto);
+    return state.draft;
+  };
+  return { get draft() { return state.draft; }, edit, item: (change: Partial<Field>) => edit((d) => ({ ...d, fields: d.fields.map((f, i) => (i ? f : { ...f, ...change })) })) };
+}
+const examples = (d: Draft) => d.abilities.map((a) => a.example);
+
+it('Scenario 给体重开提醒：例子的问话先放好，还没开就不发', () => {
+  const { draft } = filler('log', 'weight');
+  expect([draft.remindOn, draft.remindText, 'remind' in writeDraft(draft)]).toEqual([false, '今天体重多少？', false]);
+  expect(writeDraft(turnRemind(draft, true, 'zh')).remind).toEqual({ times: ['21:00'], days: EVERY_DAY, text: '今天体重多少？' });
+});
+it('Scenario 提醒的话跟着第一项变：自己改过之后不再变', () => {
+  const f = filler('log', 'custom');
+  expect(f.item({ label: '个数', type: 'number' }).remindText).toBe('今天个数多少？');
+  expect(f.item({ label: '俯卧撑', type: 'number' }).remindText).toBe('今天俯卧撑多少？');
+  expect(f.item({ label: '早起', type: 'boolean' }).remindText).toBe('今天早起了吗？');
+  f.edit({ name: '心情本' });
+  expect(f.item({ label: '心情', type: 'text' }).remindText).toBe('该记心情本了，说一句就行');
+  f.edit({ remindText: '起了没？' });
+  expect(f.item({ label: '起床', type: 'boolean' }).remindText).toBe('起了没？');
+});
+it('例子写好的问话和说法一样，一直留着', () => {
+  for (const [id, text] of [['water', '今天喝了几杯水？'], ['after-work', '今天最满意的一件事？\n卡在哪了？\n明天先做什么？']]) {
+    const f = filler('log', id);
+    f.edit({ name: '我的本子' });
+    expect(f.item({ label: '别的' }).remindText).toBe(text);
+  }
+});
+it('到点叫我：简介写好，说的话等用户写；没有名字时图标用「叫」', () => {
+  expect(filler('remind', 'own').draft).toMatchObject({ glyph: '叫', intro: '到点叫你一声', remindText: '' });
+});
+it('Scenario 只写了名字和一项：图标、简介、两句话都写好，每一步都没有问题', () => {
+  const f = filler('log', 'custom');
+  expect([f.draft.glyph, f.draft.intro, ...examples(f.draft)], '名字和要记的都没写时，两句话先空着').toEqual(['记', '说一句，就记下', '', '']);
+  f.edit({ name: '俯卧撑' });
+  const d = f.item({ label: '个数', type: 'number', unit: '个' });
+  expect([d.glyph, d.intro, ...examples(d)]).toEqual(['俯', '说一句，就记下个数', '记一下个数 10个', '最近俯卧撑怎么样']);
+  for (const step of stepsOf('log')) expect(issues(step, d), step).toEqual([]);
+});
+it('「是/否」的提示照着填，替用户写好的话是通顺的', () => expect(examples(filler('log', 'custom').item({ label: '早起', type: 'boolean' }))[0]).toBe('记一下，早起了'));
+it('「记的时候」按第一项的类型写', () => {
+  const say = (change: Partial<Field>) => examples(filler('log', 'custom').item({ label: '打卡', ...change }))[0];
+  expect([say({ type: 'text' }), say({ type: 'boolean' }), say({ type: 'choice', options: ['早上', '晚上'] }), say({ type: 'number' })])
+    .toEqual(['记一下打卡', '记一下，打卡了', '记一下打卡：早上', '记一下打卡 10']);
+});
+it('英文插件用英文写，图标取第一个字母', () => {
+  const f = filler('log', 'custom', 'en');
+  f.edit({ name: 'push-ups' });
+  const d = f.item({ label: 'Reps', type: 'number' });
+  expect([d.glyph, d.intro, ...examples(d)]).toEqual(['P', 'Say it and your Reps is saved', 'Log Reps: 10', "How's push-ups lately?"]);
+});
+it('Scenario 改过的不再自动变：图标改成「撑」，再改名字也不动；清空了也算改过', () => {
+  const f = filler('log', 'custom');
+  f.edit({ name: '俯卧撑' });
+  expect(examples(f.item({ label: '个数' }))[0]).toBe('记一下个数');
+  f.edit((d) => ({ ...d, glyph: '撑', abilities: d.abilities.map((a, i) => (i ? a : { ...a, example: '' })) }));
+  f.edit({ name: '仰卧起坐' });
+  const d = f.item({ label: '次数' });
+  expect([d.glyph, ...examples(d)], '没碰过的还跟着变').toEqual(['撑', '', '最近仰卧起坐怎么样']);
+});
+it('「更多设置」里删掉一项、换了做法：不出错，剩下的那句照样跟着变', () => {
+  const f = filler('log', 'custom');
+  f.edit((d) => ({ ...d, name: '俯卧撑', abilities: d.abilities.slice(1) }));
+  expect(examples(f.draft)).toEqual(['最近俯卧撑怎么样']);
+  f.edit((d) => ({ ...d, abilities: [{ ...d.abilities[0], action: 'ask_model' }] }));
+  expect(examples(f.edit({ name: '仰卧起坐' })), '换成让 AI 写之后不再替他写').toEqual(['最近俯卧撑怎么样']);
+  expect(f.edit({ name: '跑步', abilities: [] }).abilities).toEqual([]);
+  expect(examples(f.edit({ abilities: [{ ...blankAbility(), action: 'show_recent' }] })), '再加回来的也不管').toEqual(['']);
+});
+it('例子自带的图标和简介：名字和第一项没改时先不动，改了就照新内容写；说法一直留着', () => {
+  const f = filler('log', 'water');
+  const look = () => [f.draft.glyph, f.draft.intro];
+  f.item({ unit: '毫升' });
+  expect(look()).toEqual(['水', '喝水，说一句就记下']);
+  f.edit({ name: '俯卧撑' });
+  f.item({ label: '个数' });
+  expect(look(), '不能还写着喝水').toEqual(['俯', '说一句，就记下个数']);
+  expect(examples(f.draft)[0]).toBe('刚喝了两杯水');
+  expect(f.edit({ name: '' }).glyph, '名字里没有字时用这一类自己的字').toBe('记');
+  f.edit({ name: '喝水记录' });
+  f.item({ label: '杯数' });
+  expect(look(), '改回来还是原来的').toEqual(['水', '喝水，说一句就记下']);
+  f.edit({ intro: '多喝水，少生病' });
+  expect(f.edit({ name: '喝水本' }).intro, '自己写过的不动').toBe('多喝水，少生病');
+});
+it('例子的简介以后端给的为准：每一类没改过内容时都不换成网页里那句', () => {
+  for (const p of infoOf().purposes) {
+    const example = { ...startExample(p.examples[0]), intro: '后端新写的一句' };
+    expect(applyAuto(example, startAuto(p, 'zh', example)).draft.intro, p.kind).toBe('后端新写的一句');
+  }
+});
+it('每天给我一条：换成让 AI 写，简介跟着换；换回来也换回来', () => {
+  const f = filler('daily', 'line');
+  expect(f.edit({ daily: 'model' }).intro).toBe('每天由 AI 写一条');
+  expect(f.edit({ daily: 'pool' }).intro).toBe('每天给你一条');
+});
+describe('代填的都不超过上限', () => {
+  it('自己写：简介按用途写一句；中文取最长', () => {
+    expect(filler('write', 'own').draft.intro).toBe('按你的要求写，写好直接用');
+    const f = filler('log', 'custom');
+    f.edit({ name: '字'.repeat(12) });
+    const d = f.item({ label: '字'.repeat(8), type: 'choice', options: ['选'.repeat(8), '二'] });
+    for (const step of stepsOf('log')) expect(issues(step, d), step).toEqual([]);
+  });
+  it('英文取最长', () => {
+    const f = filler('log', 'custom', 'en');
+    f.edit({ name: 'n'.repeat(12) });
+    const d = turnRemind(f.item({ label: 'L'.repeat(8), type: 'choice', options: ['o'.repeat(8), 'p'] }), true, 'en');
+    for (const step of ['logTalk', 'logSetup', 'logRemind'] as const) expect(issues(step, d, 'en'), step).toEqual([]);
+  });
+});
+it('状态能存成文字再读回来，接着代填', () => {
+  const start = startAuto(purpose('log'), 'zh', startExample(exampleOf('log', 'custom')));
+  const saved = JSON.parse(JSON.stringify(applyAuto(draftOf('log', 'custom', { name: '俯卧撑' }), start)));
+  expect(applyAuto({ ...saved.draft, name: '跑步' }, saved.auto).draft.glyph).toBe('跑');
+});
```

- [ ] **步骤 2：看着它失败**

运行：`cd web && ./node_modules/.bin/vitest run src/builder`

预期：`autofill.test.ts` 整个跑不起来：`./autofill` 还不存在。

- [ ] **步骤 3：放实现**

```diff
diff --git a/web/src/builder/autofill.ts b/web/src/builder/autofill.ts
new file mode 100644
index 0000000..ca01222
--- /dev/null
+++ b/web/src/builder/autofill.ts
@@ -0,0 +1,79 @@
+import { Key, Lang, tIn } from '../i18n';
+import { Draft, Purpose } from './draft';
+import { remindLine } from './flow';
+
+// 替用户配好图标上的字、简介、「自己定」的两句话和到点问的那句，随填的内容变；用户自己改过（包括清空）的那一处以后不再动。
+// 规则和手机 builder_flow.dart 的 AutoFill 一样。整份能存成文字，刷新以后接着用
+type Slot = 'glyph' | 'intro' | 'say' | 'ask' | 'remind';
+export type Auto = {
+  purpose: Pick<Purpose, 'kind' | 'glyph'>; lang: Lang;
+  example: Pick<Draft, 'name' | 'glyph' | 'intro' | 'daily'> & { item: string };
+  filled: Partial<Record<Slot, string>>; // 还归我们管的几处，和上次填的内容
+};
+
+const itemOf = (d: Draft) => d.fields[0]?.label.trim() ?? '';
+const actions = { say: 'add_record', ask: 'show_recent' } as const;
+// 这句话属于哪一项本事；在「更多设置」里删掉或换了做法就没有了
+const abilityAt = (d: Draft, slot: 'say' | 'ask') => d.abilities.findIndex((a) => a.action === actions[slot]);
+const read = (d: Draft, slot: Slot) => (slot === 'say' || slot === 'ask' ? d.abilities[abilityAt(d, slot)]?.example : d[slot === 'remind' ? 'remindText' : slot]);
+const write = (d: Draft, slot: Slot, value: string): Draft => {
+  if (slot !== 'say' && slot !== 'ask') return { ...d, [slot === 'remind' ? 'remindText' : slot]: value };
+  const at = abilityAt(d, slot);
+  return { ...d, abilities: d.abilities.map((a, i) => (i === at ? { ...a, example: value } : a)) };
+};
+
+function glyphOf({ example, lang, purpose }: Auto, name: string) {
+  if (name === example.name && example.glyph) return example.glyph;
+  return (lang === 'zh' ? /[\u4e00-\u9fff]/ : /[A-Za-z]/).exec(name)?.[0].toUpperCase() ?? purpose.glyph;
+}
+function introOf({ example, lang, purpose: { kind } }: Auto, d: Draft) {
+  const item = itemOf(d);
+  // 内容还是例子原来的：用例子的简介。「每天给我一条」换了内容从哪来也算改过
+  if (example.intro && d.name.trim() === example.name && item === example.item && (kind !== 'daily' || d.daily === example.daily)) return example.intro;
+  const line: Record<Purpose['kind'], Key> = {
+    log: item ? 'pluginBuilderAutoIntroLog' : 'pluginBuilderAutoIntroLogEmpty', daily: d.daily === 'model' ? 'pluginBuilderAutoIntroDailyAi' : 'pluginBuilderAutoIntroDaily',
+    write: 'pluginBuilderAutoIntroWrite', inbox: 'pluginBuilderAutoIntroInbox', remind: 'pluginBuilderAutoIntroRemind',
+  };
+  return tIn(lang, line[kind], { item });
+}
+function sayOf(lang: Lang, d: Draft) {
+  const item = itemOf(d);
+  if (!item) return '';
+  const { type, unit, options } = d.fields[0];
+  if (type === 'number') return tIn(lang, 'pluginBuilderAutoSayNumber', { item, unit: unit.trim() }).trim();
+  if (type === 'boolean') return tIn(lang, 'pluginBuilderAutoSayBoolean', { item });
+  if (type === 'choice' && options.length) return tIn(lang, 'pluginBuilderAutoSayChoice', { item, option: options[0] });
+  return tIn(lang, 'pluginBuilderAutoSayText', { item });
+}
+const valuesOf = (auto: Auto, d: Draft): Partial<Record<Slot, string>> => ({
+  glyph: glyphOf(auto, d.name.trim()), intro: introOf(auto, d),
+  ...(auto.purpose.kind === 'log' ? {
+    say: sayOf(auto.lang, d), ask: d.name.trim() && tIn(auto.lang, 'pluginBuilderAutoAsk', { name: d.name.trim() }), remind: remindLine(d, auto.lang),
+  } : {}),
+});
+
+// example 是例子原来的草稿。图标和简介总归我们管；别的几处，例子空着、或者写的正好和算出来的一样，才归我们管
+export function startAuto({ kind, glyph }: Purpose, lang: Lang, example: Draft): Auto {
+  const auto: Auto = {
+    purpose: { kind, glyph }, lang, filled: {},
+    example: { name: example.name, glyph: example.glyph, intro: example.intro, daily: example.daily, item: itemOf(example) },
+  };
+  for (const [slot, value] of Object.entries(valuesOf(auto, example)) as [Slot, string][]) {
+    const own = read(example, slot) ?? '';
+    if (slot === 'glyph' || slot === 'intro' || !own || own === value) auto.filled[slot] = own;
+  }
+  return auto;
+}
+
+// 草稿改了之后调用：和上次填的不一样，就是用户自己改过，以后不再管
+export function applyAuto(draft: Draft, auto: Auto): { draft: Draft; auto: Auto } {
+  const values = valuesOf(auto, draft);
+  const filled: Auto['filled'] = {};
+  let next = draft;
+  for (const [slot, last] of Object.entries(auto.filled) as [Slot, string][]) {
+    if (read(draft, slot) !== last) continue;
+    filled[slot] = values[slot]!;
+    next = write(next, slot, values[slot]!);
+  }
+  return { draft: next, auto: { ...auto, filled } };
+}
```

- [ ] **步骤 4：全部通过**

运行（三条可以同时跑）：`cd web && ./node_modules/.bin/vitest run`、`./node_modules/.bin/tsc -b --noEmit`、`./node_modules/.bin/oxlint`

预期：614 条通过；类型检查和 lint 没有任何输出。

- [ ] **步骤 5：勾上 `tasks.md` 的对应项，提交**

```bash
git commit -m "网页：图标、简介和说法替用户写好，自己改过的不再动"
```

### Task 4：整份状态、留在标签页里（tasks.md 1.3 的一半）

**文件：**
- 新建：`web/src/builder/state.test.ts`
- 新建：`web/src/builder/state.ts`
- 新建：`web/src/builder/tabDraft.test.ts`
- 新建：`web/src/builder/tabDraft.ts`
- 修改：`web/src/api.test.ts`
- 修改：`web/src/api.ts`

**接口：**
- 用到：Task 2、3 的全部产出。
- 产出：`state.ts` 的 `State`、`Act`、`reduce(s, act, info)`、`startNew(lang)`、`editing(id, pkg, hasRecords, uiLang, info)`、`current`、`atEntry`、`progressOf`、`issuesNow`、`isDirty`、`packageOf`、`stepFor`、`triedFor`；`tabDraft.ts` 的 `keepDraft`、`keptDraft`、`dropDraft`、`dropDrafts`；`ApiError.issues`。

- [ ] **步骤 1：放测试**

```diff
diff --git a/web/src/api.test.ts b/web/src/api.test.ts
index 5a1ec06..3ca4f98 100644
--- a/web/src/api.test.ts
+++ b/web/src/api.test.ts
@@ -57,6 +57,13 @@ describe('api', () => {
     await expect(api('/users/me')).rejects.toMatchObject({ status });
     expect(signedOut).not.toHaveBeenCalled();
   });
+  it('自建插件不合格：每一处的原因都带上；别的错误没有', async () => {
+    const issues = [{ path: 'name', reason: '名字太长了' }, { path: 'record.fields.0.label', reason: '和别的重名了' }];
+    fetchMock.mockImplementationOnce(async () => json(400, { message: '插件不合格', issues }));
+    await expect(api('/plugins/mine', 'POST', {})).rejects.toMatchObject({ status: 400, message: '插件不合格', issues });
+    fetchMock.mockImplementationOnce(async () => json(400, { message: '参数错误', issues: '不是一条条的' }));
+    await expect(api('/plugins/mine', 'POST', {})).rejects.toMatchObject({ issues: undefined });
+  });
   it('503 不续期、不退出', async () => {
     fetchMock.mockResolvedValueOnce(json(503, { message: '登录服务暂时不可用' }));
     await expect(api('/users/me')).rejects.toMatchObject({ status: 503 });
diff --git a/web/src/builder/state.test.ts b/web/src/builder/state.test.ts
new file mode 100644
index 0000000..ac71356
--- /dev/null
+++ b/web/src/builder/state.test.ts
@@ -0,0 +1,142 @@
+import { describe, expect, it } from 'vitest';
+import { Draft, readDraft, writeDraft } from './draft';
+import { infoOf } from './fixtures';
+import { Act, atEntry, editing, issuesNow, isDirty, packageOf, progressOf, reduce, startNew, State, stepFor, triedFor } from './state';
+
+const info = infoOf();
+const run = (s: State, ...acts: Act[]) => acts.reduce((x, a) => reduce(x, a, info), s);
+const purpose = (kind: string) => info.purposes.find((p) => p.kind === kind)!;
+const pick = (kind: string): Act => ({ type: 'choose', purpose: purpose(kind) });
+const edit = (change: (d: Draft) => Draft): Act => ({ type: 'edit', change });
+const name = (value: string) => edit((d) => ({ ...d, name: value }));
+const next: Act = { type: 'next' }, back: Act = { type: 'back' };
+const at = (s: State) => s.step;
+
+describe('一步一步走', () => {
+  it.each([['log', 6], ['daily', 4], ['write', 4], ['inbox', 3], ['remind', 4]] as const)('%s 一共 %d 步，走到头再一步步退回第一步，填过的都在', (kind, total) => {
+    let s = run(startNew('zh'), pick(kind), name('我的'));
+    expect(progressOf(s)).toEqual([2, total]);
+    for (let i = 3; i <= total; i++) { s = run(s, next); expect(progressOf(s)).toEqual([i, total]); }
+    expect(at(s)).toBe('result');
+    for (let i = total - 1; i >= 2; i--) s = run(s, back);
+    expect([progressOf(s), atEntry(s)]).toEqual([[2, total], false]);
+    s = run(s, back);
+    expect([at(s), atEntry(s), progressOf(s)]).toEqual([null, true, null]);
+    expect(run(s, pick(kind)).works[s.exampleId].draft.name).toBe('我的');
+  });
+  it('再选同一类，停在上次那个例子；选另一类从头开始，再选回来也从头', () => {
+    const s = run(startNew('zh'), pick('log'), { type: 'example', id: 'weight' }, name('称重'), back, pick('log'));
+    expect([s.exampleId, s.works.weight.draft.name]).toEqual(['weight', '称重']);
+    const other = run(s, back, pick('write'), back, pick('log'));
+    expect([other.exampleId, other.works.water.draft.name, 'weight' in other.works]).toEqual(['water', '喝水记录', false]);
+  });
+  it('在例子之间切换，各自改过的都还在', () => {
+    const s = run(startNew('zh'), pick('write'), name('我的周报'), { type: 'example', id: 'translate' }, name('我的翻译'), { type: 'example', id: 'report' });
+    expect([s.works.report.draft.name, s.works.translate.draft.name]).toEqual(['我的周报', '我的翻译']);
+  });
+  it('改名字，没碰过的图标和问的那句跟着变', () => {
+    const s = run(startNew('zh'), pick('log'), { type: 'example', id: 'custom' }, name('俯卧撑'));
+    expect(s.works.custom.draft).toMatchObject({ glyph: '俯' });
+    expect(s.works.custom.draft.abilities[1].example).toBe('最近俯卧撑怎么样');
+  });
+});
+
+describe('更多设置和混着搭', () => {
+  const result = () => run(startNew('zh'), pick('log'), next, next, next, next);
+  it('从最后一步点进去，返回和「改好了」都回最后一步', () => {
+    const more = run(result(), { type: 'more' });
+    expect([at(more), progressOf(more), atEntry(more)]).toEqual(['more', null, false]);
+    expect([at(run(more, back)), at(run(more, next))]).toEqual(['result', 'result']);
+  });
+  it('Scenario 混着搭：没有步数了，最后一步的上一步回到更多设置；改回来又有', () => {
+    const mixed = run(result(), { type: 'more' }, edit((d) => ({ ...d, daily: 'model', dailyPrompt: '写一句' })), next);
+    expect([at(mixed), progressOf(mixed), at(run(mixed, back)), at(run(mixed, back, back))]).toEqual(['result', null, 'more', null]);
+    expect(progressOf(run(mixed, { type: 'more' }, edit((d) => ({ ...d, daily: 'records_summary' })), next))).toEqual([6, 6]);
+  });
+  it('「去改」到能改的那一步；进了更多设置的，返回回最后一步', () => {
+    const s = result();
+    expect([stepFor(s, 'name'), stepFor(s, 'plugins')]).toEqual(['logSetup', null]);
+    expect(at(run(s, { type: 'fix', path: 'name' }))).toBe('logSetup');
+    const more = run(s, { type: 'fix', path: 'abilities.0.when' });
+    expect([at(more), at(run(more, back))]).toEqual(['more', 'result']);
+  });
+});
+
+describe('编辑', () => {
+  const pkg = (change: object = {}) => ({ version: 1, language: 'zh', ...writeDraft(infoOf().purposes[0].examples[1].draft), ...change });
+  const recorded = { ...pkg(), record: { fields: [{ key: 'f1', label: '体重', type: 'number', unit: '公斤', agg: 'latest' }] } };
+  const open = (p: object = recorded, hasRecords = true) => editing('u-1', p, hasRecords, 'en', info);
+  it('Scenario 按用途打开：从第 2 步开始，在这一步返回就离开；插件的语言不跟界面', () => {
+    const s = open();
+    expect([at(s), atEntry(s), s.lang, progressOf(s)]).toEqual(['logSetup', true, 'zh', [2, 6]]);
+    expect(atEntry(run(s, next))).toBe(false);
+  });
+  it('Scenario 混着搭过的插件：直接打开更多设置，返回就离开', () => {
+    const s = open({ ...recorded, daily: { source: 'model', prompt: '写一句' } });
+    expect([at(s), atEntry(s), at(run(s, next)), atEntry(run(s, next))]).toEqual(['more', true, 'result', false]);
+  });
+  it('语言认不出来的按界面的；改名字图标不跟着变', () => {
+    expect(open(pkg({ language: 'fr' })).lang).toBe('en');
+    expect(run(open(), name('跑步')).works[''].draft.glyph).toBe('重');
+  });
+  it('发出去的：什么都不改和取回来的一样，带着插件自己的语言', () => {
+    const { version, ...rest } = recorded;
+    expect(version).toBe(1);
+    expect(packageOf(open())).toEqual(rest);
+  });
+  it('有记录的选项不能删；没有记录的随便改', () => {
+    const choice = { ...recorded, record: { fields: [{ key: 'f1', label: '花在哪', type: 'choice', options: ['吃饭', '交通'] }] } };
+    const drop = edit((d) => ({ ...d, fields: d.fields.map((f) => ({ ...f, options: ['吃饭', '看病'] })) }));
+    expect(issuesNow(run(open(choice), drop), info).map((i) => i.problem)).toEqual(['optionLocked']);
+    expect(issuesNow(run(open(choice, false), drop), info)).toEqual([]);
+  });
+
+  const when = { ...recorded, abilities: [{ action: 'add_record', when: '用户说称了体重时', example: '62.5' }, { action: 'show_recent', example: '最近' }] };
+  const first = (s: State) => writeDraft(s.works[''].draft).abilities as Record<string, unknown>[];
+  it('以前写过的「秘书什么时候用」：没碰的原样发；改了说法就不带；改回来又有', () => {
+    const say = (text: string): Act => ({ type: 'say', index: 0, text });
+    expect(first(open(when))[0].when).toBe('用户说称了体重时');
+    expect(first(run(open(when), say('称了 62.5')))[0]).not.toHaveProperty('when');
+    expect(first(run(open(when), say('称了 62.5'), say('62.5')))[0].when).toBe('用户说称了体重时');
+  });
+  it('换了做法又换回来：带几天、什么时候用都还是原来的；换成整理成任务默认带上存着的', () => {
+    const p = { ...recorded, abilities: [{ action: 'ask_model', when: '要写时', example: '写一下', prompt: '写三句', recentDays: 14 }] };
+    const does = (action: 'ask_model' | 'suggest_tasks' | 'add_record'): Act => ({ type: 'does', index: 0, action });
+    expect(first(run(open(p), does('suggest_tasks')))[0]).toMatchObject({ recentDays: 31 });
+    expect(first(run(open(p), does('add_record')))[0]).not.toHaveProperty('recentDays');
+    expect(first(run(open(p), does('add_record'), does('ask_model')))[0]).toMatchObject({ recentDays: 14, when: '要写时' });
+  });
+});
+
+describe('改过没有', () => {
+  it('刚选了用途、换了例子、来回走都不算；改了一个字算，改回来又不算', () => {
+    let s = run(startNew('zh'), pick('log'), { type: 'example', id: 'custom' }, next, back);
+    expect(isDirty(s)).toBe(false);
+    s = run(s, name('跑'));
+    expect(isDirty(s)).toBe(true);
+    expect(isDirty(run(s, { type: 'example', id: 'water' })), '改过的例子不是现在这个也算').toBe(true);
+    expect(isDirty(run(s, name('')))).toBe(false);
+    expect(isDirty(run(startNew('zh'), pick('write'), { type: 'material', text: '写了点别的' })), '给它试写的内容也算').toBe(true);
+  });
+});
+
+describe('试写', () => {
+  const written: Act = { type: 'tried', exampleId: 'report', prompt: '写三段', material: '改了登录页', text: '本周完成……' };
+  it('结果记在点的那个例子上；要求改了就不再用，改回来又有；没写出来的原因也一样', () => {
+    const start = run(startNew('zh'), pick('write'), edit((d) => ({ ...d, abilities: d.abilities.map((a) => ({ ...a, prompt: '写三段' })) })), { type: 'example', id: 'email' }, written);
+    expect(triedFor(start, '写三段')).toBeUndefined();
+    const s = run(start, { type: 'example', id: 'report' });
+    expect(triedFor(s, ' 写三段 ')?.text).toBe('本周完成……');
+    expect(triedFor(s, '写两段')).toBeUndefined();
+    const failed = run(s, { type: 'tried', exampleId: 'report', prompt: '写两段', material: '', reason: '这次没写出来' });
+    expect([triedFor(failed, '写两段')?.reason, triedFor(failed, '写三段')?.text]).toEqual(['这次没写出来', '本周完成……']);
+  });
+});
+
+it('整份状态能存成文字再读回来，接着填', () => {
+  const s = run(startNew('zh'), pick('log'), { type: 'example', id: 'custom' }, name('俯卧撑'), next);
+  const back2: State = JSON.parse(JSON.stringify(s));
+  expect(back2).toEqual(s);
+  expect(run(back2, back, name('跑步')).works.custom.draft.glyph).toBe('跑');
+  expect(readDraft(packageOf(back2)).name).toBe('俯卧撑');
+});
diff --git a/web/src/builder/tabDraft.test.ts b/web/src/builder/tabDraft.test.ts
new file mode 100644
index 0000000..2bfc874
--- /dev/null
+++ b/web/src/builder/tabDraft.test.ts
@@ -0,0 +1,42 @@
+import { beforeEach, expect, it, vi } from 'vitest';
+import { infoOf } from './fixtures';
+import { reduce, startNew } from './state';
+import { dropDraft, dropDrafts, keepDraft, keptDraft } from './tabDraft';
+
+const info = infoOf();
+const state = reduce(startNew('zh'), { type: 'choose', purpose: info.purposes[0] }, info);
+beforeEach(() => sessionStorage.clear());
+
+it('存了什么样，取出来还是什么样；按账号和插件分开', () => {
+  keepDraft('u1', state);
+  keepDraft('u1', { ...state, pluginId: 'u-7' }, '原来的内容');
+  expect(keptDraft('u1', null)).toEqual(state);
+  expect(keptDraft('u1', 'u-7', '原来的内容')).toMatchObject({ pluginId: 'u-7' });
+  expect([keptDraft('u2', null), keptDraft('u1', 'u-8')]).toEqual([null, null]);
+});
+it('编辑的插件后来在别处改过、存的格式是旧的、存坏了：都当没有', () => {
+  keepDraft('u1', { ...state, pluginId: 'u-7' }, '原来的内容');
+  expect(keptDraft('u1', 'u-7', '手机上改过的内容')).toBeNull();
+  const key = Object.keys(sessionStorage)[0], kept = JSON.parse(sessionStorage.getItem(key)!);
+  for (const bad of [JSON.stringify({ ...kept, format: 0 }), '{', 'null']) {
+    sessionStorage.setItem(key, bad);
+    expect(keptDraft('u1', 'u-7', '原来的内容'), bad).toBeNull();
+  }
+});
+it('存不下时不出错，照样能接着填', () => {
+  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('满了', 'QuotaExceededError'); });
+  expect(() => keepDraft('u1', state)).not.toThrow();
+  full.mockRestore();
+});
+it('只删一个、只删一个账号的、全删；别的东西不动', () => {
+  const put = () => { for (const user of ['u1', 'u10']) { keepDraft(user, state); keepDraft(user, { ...state, pluginId: 'u-7' }); } };
+  sessionStorage.setItem('别的', '1');
+  put();
+  dropDraft('u1', null);
+  expect([keptDraft('u1', null), keptDraft('u1', 'u-7')?.pluginId]).toEqual([null, 'u-7']);
+  put();
+  dropDrafts('u1'); // u10 的开头也是 u1，不能一起删
+  expect([keptDraft('u1', 'u-7'), keptDraft('u10', 'u-7')?.pluginId]).toEqual([null, 'u-7']);
+  dropDrafts();
+  expect(Object.keys(sessionStorage)).toEqual(['别的']);
+});
```

- [ ] **步骤 2：看着它失败**

运行：`cd web && ./node_modules/.bin/vitest run src/builder src/api.test.ts`

预期：`state.test.ts`、`tabDraft.test.ts` 跑不起来（`./state`、`./tabDraft` 还不存在）；`api.test.ts` 有 1 条失败：「自建插件不合格：每一处的原因都带上；别的错误没有」。

- [ ] **步骤 3：放实现**

```diff
diff --git a/web/src/api.ts b/web/src/api.ts
index 0b96236..07d36c3 100644
--- a/web/src/api.ts
+++ b/web/src/api.ts
@@ -1,7 +1,8 @@
 import { getLang, t } from './i18n';
 
 export class ApiError extends Error {
-  constructor(public status: number, message: string, public code?: string, public retryAfter?: number) {
+  // issues：自建插件哪几处不合格，一处一条
+  constructor(public status: number, message: string, public code?: string, public retryAfter?: number, public issues?: { path: string; reason: string }[]) {
     super(message);
   }
 }
@@ -114,6 +115,6 @@ async function toError(res: Response): Promise<ApiError> {
   else if (typeof data.message === 'string') {
     message = data.message.includes('ThrottlerException') ? t('errorThrottled') : data.message;
   }
-  return new ApiError(res.status, message, data.code, data.retryAfterSeconds);
+  return new ApiError(res.status, message, data.code, data.retryAfterSeconds, Array.isArray(data.issues) ? data.issues : undefined);
 }
 
diff --git a/web/src/builder/state.ts b/web/src/builder/state.ts
new file mode 100644
index 0000000..bcbd6a3
--- /dev/null
+++ b/web/src/builder/state.ts
@@ -0,0 +1,111 @@
+import { Lang } from '../i18n';
+import { applyAuto, Auto, startAuto } from './autofill';
+import { Action, BuilderInfo, Draft, Field, Purpose, readDraft, startExample, writeDraft } from './draft';
+import { Issue, issuesOf, purposeOf, Step, stepForPath, stepsOf } from './flow';
+
+// 新建、编辑一个插件的全部状态，能存成文字：刷新、去登录再回来，从这里接着填。规则和手机 builder_controller.dart 一样
+type Tried = { prompt: string; material: string; text?: string; reason?: string }; // text 是写出来的，reason 是没写出来的原因
+export type Work = {
+  draft: Draft; auto: Auto | null; // 编辑时没有代填：以前写好的都算用户自己写的
+  material: string; // 试写时给它的内容
+  start: string; // 一开始的样子，用来认出改过没有
+  tried?: Tried; failed?: Tried;
+};
+export type State = {
+  pluginId: string | null; lang: Lang; // 插件的语言：新建时是选的那个例子的语言，编辑时是插件自己的
+  recorded: Field[]; // 已经有记录的插件，编辑前要记的几项：不能删、不能改类型，选项只能加
+  before: { action: Action; example: string; when: string; recentDays: number; id: string }[]; // 编辑前的每项本事，改了又改回来时用
+  purpose: Purpose | null; works: Record<string, Work>; exampleId: string; // 各个例子改到什么样都留着
+  step: Step | null; // null 是第一步「选用途」
+  detour: boolean; // 从最后一步点进「更多设置」：返回时回最后一步
+  visit: number; // 每换一步加一：取来的样子只给那一次用
+};
+export type Act =
+  | { type: 'choose'; purpose: Purpose } | { type: 'example'; id: string } | { type: 'edit'; change: (d: Draft) => Draft }
+  | { type: 'say'; index: number; text: string } | { type: 'does'; index: number; action: Action } | { type: 'material'; text: string }
+  | { type: 'next' } | { type: 'back' } | { type: 'more' } | { type: 'fix'; path: string }
+  | ({ type: 'tried'; exampleId: string } & Tried);
+
+const look = (draft: Draft, material: string) => JSON.stringify([writeDraft(draft), material]);
+const work = (draft: Draft, auto: Auto | null, material: string): Work => ({ draft, auto, material, start: look(draft, material) });
+
+export const startNew = (lang: Lang): State =>
+  ({ pluginId: null, lang, recorded: [], before: [], purpose: null, works: {}, exampleId: '', step: null, detour: false, visit: 0 });
+
+// 认得出是哪类用途就从那一类的第 2 步开始，认不出的直接打开「更多设置」
+export function editing(pluginId: string, pkg: unknown, hasRecords: boolean, uiLang: Lang, info: BuilderInfo): State {
+  const draft = readDraft(pkg), language = (pkg as { language?: unknown } | null)?.language, kind = purposeOf(draft);
+  const s: State = {
+    ...startNew(language === 'zh' || language === 'en' ? language : uiLang), pluginId, recorded: hasRecords ? draft.fields : [],
+    before: draft.abilities.map(({ id, action, example, when, recentDays }) => ({ id, action, example, when, recentDays })),
+    purpose: info.purposes.find((p) => p.kind === kind) ?? null, works: { '': work(draft, null, '') },
+  };
+  return { ...s, step: steps(s)[0] };
+}
+
+export const current = (s: State) => s.works[s.exampleId];
+// 现在的内容还能用这一类的几步改；混着搭过的只能用「更多设置」改
+export const kindNow = (s: State) => (s.purpose && s.works[s.exampleId] && purposeOf(current(s).draft) === s.purpose.kind ? s.purpose.kind : null);
+const steps = (s: State): Step[] => { const kind = kindNow(s); return kind ? stepsOf(kind) : ['more', 'result']; };
+// 第几步、一共几步；第一步、「更多设置」和混着搭过的没有
+export const progressOf = (s: State): [number, number] | null =>
+  (s.step === null || s.step === 'more' || !kindNow(s) ? null : [steps(s).indexOf(s.step) + 2, steps(s).length + 1]);
+// 在开头那一步，再返回就离开这一页：新建是第一步，编辑是打开时的那一步
+export const atEntry = (s: State) => (s.pluginId === null ? s.step === null : !s.detour && s.step === steps(s)[0]);
+export const issuesNow = (s: State, info: BuilderInfo): Issue[] => (s.step === null ? [] : issuesOf(s.step, current(s).draft, info.limits, s.lang, s.recorded));
+export const stepFor = (s: State, path: string) => stepForPath(kindNow(s), path);
+export const isDirty = (s: State) => Object.values(s.works).some((w) => look(w.draft, w.material) !== w.start);
+// 发给后端的：带上插件自己的语言，界面是别的语言时，检查还按插件的来
+export const packageOf = (s: State, change: Partial<Draft> = {}) => ({ language: s.lang, ...writeDraft({ ...current(s).draft, ...change }) });
+// 要求改了，旧的结果和原因都不再用；改回一模一样的又有
+export const triedFor = (s: State, prompt: string): Tried | undefined =>
+  [current(s).failed, current(s).tried].find((x) => x?.prompt === prompt.trim());
+
+export function reduce(s: State, act: Act, info: BuilderInfo): State {
+  const go = (step: Step | null, detour = false): State => ({ ...s, step, detour, visit: s.visit + 1 });
+  const open = (from: State, purpose: Purpose, id: string): State => {
+    if (from.works[id]) return { ...from, exampleId: id };
+    const example = purpose.examples.find((e) => e.id === id)!, begin = startExample(example);
+    const { draft, auto } = applyAuto(begin, startAuto(purpose, from.lang, begin));
+    return { ...from, exampleId: id, works: { ...from.works, [id]: work(draft, auto, example.sample) } };
+  };
+  const set = (id: string, change: Partial<Work>): State => ({ ...s, works: { ...s.works, [id]: { ...s.works[id], ...change } } });
+  // 改草稿都走这里：改完把还归我们管的几处代填一遍
+  const edit = (change: (d: Draft) => Draft): State => {
+    const { draft, auto } = current(s), next = change(draft);
+    return set(s.exampleId, auto ? applyAuto(next, auto) : { draft: next });
+  };
+  const ability = (index: number, change: (a: Draft['abilities'][number]) => Partial<Draft['abilities'][number]>) => edit((d) => ({
+    ...d, abilities: d.abilities.map((a, i) => {
+      if (i !== index) return a;
+      const next = { ...a, ...change(a) }, was = s.before.find((b) => b.id === a.id);
+      // 换了说法、换了做法，「秘书什么时候用」由后端按新的重写；改回原来的，原来写的也回来
+      return { ...next, when: was?.action === next.action && was.example.trim() === next.example.trim() ? was.when : '' };
+    }),
+  }));
+
+  switch (act.type) {
+    case 'choose': { // 再选同一类保留填过的，选另一类从头开始
+      const same = s.purpose?.kind === act.purpose.kind;
+      const next = same ? s : open({ ...s, lang: info.lang, purpose: act.purpose, works: {} }, act.purpose, act.purpose.examples[0].id);
+      return { ...next, step: steps(next)[0], detour: false, visit: s.visit + 1 };
+    }
+    case 'example': return open(s, s.purpose!, act.id);
+    case 'edit': return edit(act.change);
+    case 'say': return ability(act.index, () => ({ example: act.text }));
+    case 'does': return ability(act.index, (a) => {
+      const was = s.before.find((b) => b.id === a.id);
+      // 整理成任务默认带上还存着的内容，不然整理不出什么
+      return { action: act.action, recentDays: was?.action === act.action ? was.recentDays : act.action === 'suggest_tasks' ? info.limits.recentDays ?? 31 : 0 };
+    });
+    case 'material': return set(s.exampleId, { material: act.text });
+    case 'next': return go(s.step === 'more' ? 'result' : steps(s)[steps(s).indexOf(s.step!) + 1]);
+    case 'back': return s.detour ? go('result') : go(steps(s)[steps(s).indexOf(s.step!) - 1] ?? null);
+    case 'more': return go('more', true);
+    case 'fix': { const step = stepFor(s, act.path); return step ? go(step, step === 'more') : s; }
+    case 'tried': {
+      const { exampleId, prompt, material, text, reason } = act;
+      return s.works[exampleId] ? set(exampleId, reason === undefined ? { tried: { prompt, material, text }, failed: undefined } : { failed: { prompt, material, reason } }) : s;
+    }
+  }
+}
diff --git a/web/src/builder/tabDraft.ts b/web/src/builder/tabDraft.ts
new file mode 100644
index 0000000..0a211a0
--- /dev/null
+++ b/web/src/builder/tabDraft.ts
@@ -0,0 +1,26 @@
+import { State } from './state';
+
+// 没保存的内容留在这个标签页里：刷新、登录过期去登录再回来，接着填；关掉标签页就没了。按账号和插件分开
+const FORMAT = 1; // State 的样子变了就加一：旧的读不对，不如从头填
+const PREFIX = 'pluginDraft:';
+const key = (userId: string, pluginId: string | null) => `${PREFIX}${userId}:${pluginId ?? 'new'}`;
+
+// base：编辑时，打开那会儿插件的内容。后来在别处改过，就不接着旧的填
+export function keepDraft(userId: string, state: State, base = '') {
+  try {
+    sessionStorage.setItem(key(userId, state.pluginId), JSON.stringify({ format: FORMAT, base, state }));
+  } catch { /* 存不下：不影响接着填，只是刷新以后没有 */ }
+}
+export function keptDraft(userId: string, pluginId: string | null, base = ''): State | null {
+  try {
+    const kept = JSON.parse(sessionStorage.getItem(key(userId, pluginId)) ?? 'null') as { format: number; base: string; state: State } | null;
+    return kept?.format === FORMAT && kept.base === base ? kept.state : null;
+  } catch {
+    return null;
+  }
+}
+export const dropDraft = (userId: string, pluginId: string | null) => sessionStorage.removeItem(key(userId, pluginId));
+// 退出登录全删；清空测试数据只删测试账户的
+export const dropDrafts = (userId = '') => {
+  for (const k of Object.keys(sessionStorage)) if (k.startsWith(PREFIX + (userId && `${userId}:`))) sessionStorage.removeItem(k);
+};
```

- [ ] **步骤 4：全部通过**

运行（三条可以同时跑）：`cd web && ./node_modules/.bin/vitest run`、`./node_modules/.bin/tsc -b --noEmit`、`./node_modules/.bin/oxlint`

预期：640 条通过；类型检查和 lint 没有任何输出。

- [ ] **步骤 5：不勾 `tasks.md`（1.3 的另一半在 Task 5），提交**

```bash
git commit -m "网页：新建插件的整份状态，刷新和去登录回来接着填"
```

### Task 5：外框、后退、第 1 步和各类的第 2 步（tasks.md 1.3、2.1、2.2）

**文件：**
- 新建：`web/src/builder.test.tsx`
- 新建：`web/src/builder/basics.tsx`
- 新建：`web/src/builder/controls.tsx`
- 新建：`web/src/builder/edit.ts`
- 新建：`web/src/builder/problems.ts`
- 新建：`web/src/builder/steps.tsx`
- 新建：`web/src/builder/testPage.ts`
- 新建：`web/src/builder/useBuilder.ts`
- 新建：`web/src/buildersteps.test.tsx`
- 新建：`web/src/pages/Crashed.tsx`
- 新建：`web/src/pages/PluginBuilder.tsx`
- 新建：`web/src/testRouter.tsx`
- 修改：`web/src/App.tsx`
- 修改：`web/src/comeback.ts`
- 修改：`web/src/main.tsx`
- 修改：`web/src/theme.css`

**接口：**
- 用到：Task 1 到 4 的全部产出。
- 产出：`useBuilder(userId, info, begin, base)`（`Builder` 类型：`state`、`dispatch`、`issues`、`scenes`、`rejected`、`failure`、`save(onSaved, onFailed)`、`tryWrite()`、`trying`、`canTry`、`request`、`reload()`、`forget()`、`finished()`、`dirty`、`saving`）；`controls.tsx` 的 `Input`、`Chips`、`Pick`、`Toggle`、`Options`、`Label`、`Note`、`Remove`；`basics.tsx` 的 `Basics`、`Fields`、`Talk`、`TalkNote`、`Lines`、`DailyRequest`、`WithExamples`；`edit.ts` 的 `issueAt`、`editDraft`、`useFocusNew`。
- 这一步 `steps.tsx` 的 `views` 是 `Partial`：第 3 步起还没画的几步先空着，Task 6、7 补上。
- `testPage.ts`、`testRouter.tsx` 只有测试用。

- [ ] **步骤 1：放测试**

```diff
diff --git a/web/src/builder.test.tsx b/web/src/builder.test.tsx
new file mode 100644
index 0000000..1204640
--- /dev/null
+++ b/web/src/builder.test.tsx
@@ -0,0 +1,208 @@
+import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
+import { cleanup, render, screen, within } from '@testing-library/react';
+import { createMemoryRouter, RouterProvider } from 'react-router-dom';
+import { browserBack, button, choice, click, field, json, next, open, path, plugin, sent, server, setUp, start, tearDown, text, title, type, weight } from './builder/testPage';
+import { setLang } from './i18n';
+import { Crashed } from './pages/Crashed';
+import { cookie, gone as redirected, inTest, signIn } from './testSession';
+
+beforeEach(setUp);
+afterEach(tearDown);
+
+describe('直接打开', () => {
+  it('Scenario 英文界面改中文插件：仍是中文插件，图标上的汉字不算错', async () => {
+    setLang('en', true);
+    await open('/plugins/u-1/edit');
+    expect(title()).toBe('Keep a log');
+    expect(button('Next').disabled).toBe(false);
+    for (let i = 0; i < 4; i++) await click(button('Next'));
+    await click(button('Save'));
+    expect(sent('PUT', '/api/plugins/mine/u-1')[0]).toMatchObject({ language: 'zh', icon: { glyph: '重' } });
+    expect(sent('POST', '/api/plugins/mine/preview').every((x) => x.language === 'zh')).toBe(true);
+    expect(path()).toBe('/plugins/u-1'); // 直接打开的没有上一页，存好去详情页
+  });
+  it('已经建满：一进来就说，不等填完保存才说；编辑不受影响', async () => {
+    server.shelf = Array.from({ length: 20 }, (_, i) => plugin(`u-${i}`));
+    server.stored['u-0'] = { package: weight };
+    await open('/plugins/new');
+    expect(text()).toContain('最多建 20 个插件，先删掉一个再来');
+    expect(screen.queryByRole('button', { name: /记东西/ })).toBeNull();
+    cleanup();
+    await open('/plugins/u-0/edit');
+    expect(title()).toBe('记东西，回头看');
+  });
+  it.each([['/api/plugins/builder', '/plugins/new'], ['/api/plugins/mine/u-1', '/plugins/u-1/edit']])('%s 取不到：说明原因，能重试', async (url, at) => {
+    server.answer = (_, to) => (to === url ? json({ message: '服务器开小差了' }, 500) : undefined);
+    await open(at);
+    expect(text()).toContain('服务器开小差了');
+    server.answer = () => undefined;
+    await click(button('重试'));
+    expect(text()).not.toContain('服务器开小差了');
+    expect(document.querySelector('.builder')).toBeTruthy();
+  });
+});
+
+it('画页面时出了错：不露出路由自带的英文报错页；点「重试」重新打开这一页，没保存的内容不留', async () => {
+  vi.spyOn(console, 'error').mockImplementation(() => {});
+  sessionStorage.setItem('pluginDraft:u1:new', '{}');
+  const Broken = () => { throw new Error('boom'); };
+  render(<RouterProvider router={createMemoryRouter([{ path: '*', element: <Broken />, errorElement: <Crashed /> }])} />);
+  expect(document.body.textContent).toBe('操作失败，请稍后重试 重试');
+  await click(button('重试'));
+  expect([redirected, Object.keys(sessionStorage)]).toEqual([['/'], []]);
+});
+
+describe('读不出来的插件', () => {
+  const remove = (name: string) => within(screen.getByRole('dialog')).getByRole('button', { name });
+  beforeEach(() => {
+    server.shelf = [plugin('u-1', { needsFix: true })];
+    server.stored = { 'u-1': { package: { ...weight, name: '一二三四五六七八九十一二三' }, needsFix: true, hasRecords: true } };
+  });
+  it('改不好就删：先确认；没删掉在对话框里说原因，再点能删；删完回列表，改到一半的也不再问', async () => {
+    await open('/plugins', '/plugins/u-1/edit');
+    await type(field('名字'), '体重');
+    await click(button('删除'));
+    expect(screen.getByRole('dialog').textContent).toContain('删除后，这个插件和它记下的内容都会删除');
+    server.answer = (method) => (method === 'DELETE' ? json({ message: '服务器开小差了' }, 500) : undefined);
+    await click(remove('删除'));
+    expect(within(screen.getByRole('dialog')).getByRole('alert').textContent).toBe('服务器开小差了');
+    server.answer = () => undefined;
+    await click(remove('删除'));
+    expect([path(), screen.queryByRole('dialog'), screen.queryByText('体重记录')]).toEqual(['/plugins', null, null]);
+    expect(Object.keys(sessionStorage)).toEqual([]);
+  });
+  it('内容整个取不到：说明原因，也能删；已经不在了的没有「删除」', async () => {
+    server.answer = (method, url) => (method === 'GET' && url === '/api/plugins/mine/u-1' ? json({ message: '服务器开小差了' }, 500) : undefined);
+    await open('/plugins/u-1/edit');
+    expect(text()).toContain('服务器开小差了');
+    await click(button('删除'));
+    await click(remove('删除'));
+    expect(path()).toBe('/plugins');
+    cleanup();
+    await open('/plugins/u-0/edit');
+    expect(text()).toContain('插件不存在');
+    expect(screen.queryByRole('button', { name: '删除' })).toBeNull();
+  });
+  it('存坏的内容什么形状都读得进来，不会白屏', async () => {
+    server.stored['u-1'].package = { record: { fields: [null, 3, { label: 5, options: [1, '甲'] }] }, abilities: 'x', remind: { times: [9], days: ['一'] } };
+    await open('/plugins/u-1/edit');
+    expect(title()).toBe('更多设置');
+    expect(document.querySelector('header')!.textContent).toContain('删除');
+  });
+});
+
+describe('Scenario 后退是上一步，填过的不会白填', () => {
+  it('Scenario 填到第 3 步按了浏览器的后退：回到第 2 步，填过的都在；页面上的返回和「上一步」也一样', async () => {
+    await start(/^记东西/);
+    await type(field('名字'), '我的水');
+    await next();
+    expect(text()).toContain('3/6');
+    await browserBack();
+    expect([path(), text().includes('2/6'), field('名字').value]).toEqual(['/plugins/new', true, '我的水']);
+    await next();
+    await click(button('返回'));
+    expect(text()).toContain('2/6');
+    await click(button('上一步'));
+    expect(text()).toContain('你想让它帮你做什么？');
+    await click(button(/^记东西/));
+    expect(field('名字').value).toBe('我的水');
+  });
+  it('Scenario 填到一半刷新：还在第 3 步，填过的都在', async () => {
+    await start(/^记东西/);
+    await click(choice('自己定'));
+    await type(field('名字'), '俯卧撑');
+    await type(field('每次记什么'), '个数');
+    await next();
+    cleanup();
+    await open('/plugins/new');
+    expect(text()).toContain('3/6');
+    expect(field('记的时候').value).toBe('记一下个数');
+    await click(button('上一步'));
+    await type(field('名字'), '跑步');
+    await next();
+    expect(field('问的时候').value).toBe('最近跑步怎么样'); // 代填也接着
+  });
+  it('Scenario 登录过期：点保存时去登录，回来以后填过的都在，再点能存上', async () => {
+    await start(/^先存着/);
+    await type(field('名字'), '灵感箱');
+    await next();
+    cookie.user = null;
+    await click(button('保存'));
+    expect(redirected).toHaveLength(1);
+    cleanup();
+    signIn();
+    await open('/plugins/new');
+    expect(title()).toBe('建好以后是这样');
+    await click(button('保存'));
+    expect(sent('POST', '/api/plugins/mine').at(-1)).toMatchObject({ name: '灵感箱' });
+    expect(path()).toBe('/plugins/u-new');
+  });
+  it('Scenario 不要了：退回第 1 步再返回，先问；留下什么都不变，离开以后再新建从头开始', async () => {
+    await start(/^帮我写东西/);
+    await type(field('名字'), '我的周报');
+    await browserBack();
+    await browserBack();
+    expect(path()).toBe('/plugins/new');
+    const ask = () => screen.getByRole('dialog', { name: '还没保存，要离开吗？' });
+    await click(within(ask()).getByRole('button', { name: '留下' }));
+    expect([path(), screen.queryByRole('dialog')]).toEqual(['/plugins/new', null]);
+    await click(button(/^帮我写东西/));
+    expect(field('名字').value).toBe('我的周报');
+    await click(button('上一步'));
+    await click(button('返回'));
+    await click(within(ask()).getByRole('button', { name: '离开' }));
+    expect(path()).toBe('/plugins');
+    cleanup();
+    await start(/^帮我写东西/);
+    expect(field('名字').value).toBe('周报助手');
+  });
+  it('Scenario 只是看看：点「编辑」什么都没改就返回，不问；只选了用途就走，也不问', async () => {
+    await open('/plugins/u-1', '/plugins/u-1/edit');
+    await browserBack();
+    expect(path()).toBe('/plugins/u-1');
+    cleanup();
+    await start(/^记东西/);
+    await browserBack();
+    await browserBack();
+    expect(path()).toBe('/plugins');
+  });
+  it('选了用途、什么都没改就走：不留着，再来从头开始', async () => {
+    await start(/^记东西/);
+    await next();
+    await click(button('上一步'));
+    await click(button('上一步'));
+    await click(button('返回'));
+    expect([path(), Object.keys(sessionStorage)]).toEqual(['/plugins', []]);
+  });
+  it('编辑到一半，插件在手机上改过：用新的内容，不接着旧的填', async () => {
+    await open('/plugins/u-1/edit');
+    await type(field('名字'), '网页上改的');
+    cleanup();
+    await open('/plugins/u-1/edit');
+    expect(field('名字').value).toBe('网页上改的');
+    cleanup();
+    server.stored['u-1'].package = { ...weight, name: '手机上改的' };
+    await open('/plugins/u-1/edit');
+    expect(field('名字').value).toBe('手机上改的');
+  });
+  it('退出登录、换了账户看不到；新建和编辑各记各的', async () => {
+    await start(/^记东西/);
+    await type(field('名字'), '我的水');
+    cleanup();
+    await open('/plugins/u-1/edit');
+    expect(field('名字').value).toBe('体重记录');
+    cleanup();
+    inTest();
+    await open('/plugins/new');
+    expect(text()).toContain('你想让它帮你做什么？');
+    cleanup();
+    localStorage.removeItem('testMode');
+    await open('/settings');
+    await click(button('退出登录'));
+    await click(within(screen.getByRole('dialog')).getByRole('button', { name: '退出' }));
+    cleanup();
+    signIn();
+    await open('/plugins/new');
+    expect(text()).toContain('你想让它帮你做什么？');
+  });
+});
diff --git a/web/src/builder/testPage.ts b/web/src/builder/testPage.ts
new file mode 100644
index 0000000..4a25356
--- /dev/null
+++ b/web/src/builder/testPage.ts
@@ -0,0 +1,97 @@
+// 测试用：整页画出来，后端是假的。照着手机 plugin_builder_page_test.dart 的用例走
+import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
+import { createElement, useEffect } from 'react';
+import { NavigateFunction, useLocation, useNavigate } from 'react-router-dom';
+import { vi } from 'vitest';
+import { App } from '../App';
+import { getLang, setLang } from '../i18n';
+import { MemoryRouter } from '../testRouter';
+import { cookie, LOGIN, resetSession, signIn, subOf } from '../testSession';
+import { builderJson, scenesJson } from './fixtures';
+
+export const json = (body: unknown, status = 200) => new Response(body === undefined ? null : JSON.stringify(body), { status });
+export const plugin = (id: string, extra = {}) => ({
+  id, name: '体重记录', intro: '体重，说一句就记下', icon: { glyph: '重', color: '#2563EB' }, needsAccount: false, hasDailyCard: false, installed: true,
+  serviceName: null, connection: null, kind: 'recipe', mine: true, needsFix: false, reminder: null, description: '说明', dataLocation: '你的账号里', willDo: ['记一条'], cannotDo: ['别的'], ...extra,
+});
+export const weight = { version: 1, language: 'zh', name: '体重记录', icon: { glyph: '重', color: '#2563EB' }, intro: '体重，说一句就记下',
+  record: { fields: [{ key: 'f1', label: '体重', type: 'number', unit: '公斤', agg: 'latest' }] },
+  abilities: [{ action: 'add_record', example: '今天早上 62.5 公斤' }, { action: 'show_recent', example: '最近体重怎么样' }], page: { show: 'records' },
+  remind: { times: ['21:00'], days: [1, 2, 3, 4, 5, 6, 7], text: '今天体重多少？' } };
+
+type Reply = Response | Promise<Response>;
+type Stored = { package: Record<string, unknown>; needsFix?: boolean; hasRecords?: boolean };
+// 假后端：每条用例开始时重置，用例里可以改
+export const server = {
+  answer: (() => undefined) as (method: string, url: string, body: Record<string, unknown>) => Reply | undefined, // 不管的走默认
+  shelf: [] as Record<string, unknown>[], // 插件列表
+  stored: {} as Record<string, Stored>, // 自己建的，编辑时取的那份
+  canCreate: true,
+  scenes: scenesJson.log, // 最后一步
+};
+const user = (id: string) => ({
+  id, nickname: id === 't1' ? '测试员' : '阿明', assistantName: '小白', assistantAvatar: null, userAvatar: null, language: getLang(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
+  morningGreetingTime: '23:59:00', nightSummaryTime: '23:59:00', sleepStartTime: '23:00', sleepEndTime: '07:00', workStartTime: '09:00', workEndTime: '18:00', isTestAccount: id === 't1', canUseTestAccount: true,
+});
+const fetchMock = vi.fn();
+export const sent = (method: string, url: string) => fetchMock.mock.calls.filter((c) => c[0] === url && (c[1].method ?? 'GET') === method).map((c) => (c[1].body ? JSON.parse(c[1].body) : undefined));
+
+export function setUp() {
+  localStorage.clear();
+  sessionStorage.clear();
+  setLang('zh', true);
+  resetSession();
+  signIn();
+  Object.assign(server, { answer: () => undefined, shelf: [plugin('u-1')], stored: { 'u-1': { package: weight, hasRecords: true } }, canCreate: true, scenes: scenesJson.log });
+  fetchMock.mockReset().mockImplementation(async (url: string, init: RequestInit = {}) => {
+    const method = init.method ?? 'GET', { stored } = server;
+    const special = server.answer(method, url, init.body ? JSON.parse(init.body as string) : {});
+    if (special) return special;
+    if (url === `${LOGIN}/auth/refresh`) return json({}, cookie.user === null ? 401 : 200);
+    if (url.startsWith('/api') && cookie.user === null) return json({ message: '请先登录' }, 401);
+    if (url === '/api/users/me') return json(user(subOf(init)));
+    if (url === '/api/billing/quota') return json({ balance: 10, estimatedReplies: 5 });
+    if (url === '/api/plugins/builder') return json({ ...builderJson[getLang()], canCreate: server.canCreate });
+    if (url === '/api/plugins') return json(server.shelf);
+    if (url === '/api/plugins/mine/preview') return json({ scenes: server.scenes });
+    if (url === '/api/plugins/mine/try') return json({ text: '本周完成：登录页改版。' });
+    if (url === '/api/plugins/mine' && method === 'POST') { server.shelf = [...server.shelf, plugin('u-new')]; return json({ id: 'u-new' }, 201); }
+    const mine = /^\/api\/plugins\/mine\/([\w-]+)$/.exec(url)?.[1];
+    if (mine && !stored[mine]) return json({ message: '插件不存在' }, 404);
+    if (mine && method === 'GET') return json({ id: mine, needsFix: false, hasRecords: false, ...stored[mine] });
+    if (mine && method === 'PUT') { stored[mine].package = JSON.parse(init.body as string); return json(undefined, 204); }
+    if (mine && method === 'DELETE') { server.shelf = server.shelf.filter((p) => p.id !== mine); return json(undefined, 204); }
+    const one = server.shelf.find((p) => url === `/api/plugins/${p.id}`);
+    if (one) return json(one);
+    return url.startsWith('/api/plugins/') ? json({ message: '插件不存在' }, 404) : json(url.includes('/tasks') ? { tasks: [], marks: {} } : []);
+  });
+  vi.stubGlobal('fetch', fetchMock);
+  Element.prototype.scrollIntoView = vi.fn(() => Promise.resolve()) as never; // jsdom 没有；新版 Chrome 里它返回 Promise
+  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
+}
+export const tearDown = () => { cleanup(); vi.unstubAllGlobals(); };
+
+let go: NavigateFunction;
+function Probe() {
+  const navigate = useNavigate();
+  useEffect(() => { go = navigate; }, [navigate]);
+  return createElement('output', { 'data-testid': 'path' }, useLocation().pathname);
+}
+export const path = () => screen.getByTestId('path').textContent;
+export const flush = () => act(async () => { await new Promise((r) => setTimeout(r)); });
+export const open = async (...at: string[]) => {
+  render(createElement(MemoryRouter, { initialEntries: at, initialIndex: at.length - 1 }, createElement(App), createElement(Probe)));
+  await flush();
+};
+export const browserBack = async () => { await act(async () => { await go(-1); }); await flush(); };
+export const goTo = async (to: string) => { await act(async () => { await go(to); }); await flush(); };
+export const click = async (el: Element) => { await act(async () => { fireEvent.click(el); }); await flush(); };
+export const type = async (el: Element, value: string) => { await act(async () => { fireEvent.change(el, { target: { value } }); }); };
+export const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
+export const choice = (name: string | RegExp) => screen.getByRole('radio', { name }) as HTMLInputElement;
+export const field = (name: string | RegExp) => screen.getByRole('textbox', { name }) as HTMLTextAreaElement;
+export const next = () => click(button('下一步'));
+export const text = () => document.querySelector('.page')!.textContent!;
+export const title = () => document.querySelector('.page h2')!.textContent;
+// 从插件列表点「新建插件」进来，选一类
+export const start = async (purpose: RegExp) => { await open('/plugins', '/plugins/new'); await click(button(purpose)); };
diff --git a/web/src/buildersteps.test.tsx b/web/src/buildersteps.test.tsx
new file mode 100644
index 0000000..5c65274
--- /dev/null
+++ b/web/src/buildersteps.test.tsx
@@ -0,0 +1,361 @@
+// 新建、编辑插件里每一步的界面：照手机 plugin_builder_page_test.dart 的分组和用例
+import { afterEach, beforeEach, describe, expect, it } from 'vitest';
+import { act, cleanup, fireEvent, screen } from '@testing-library/react';
+import { builderJson } from './builder/fixtures';
+import { browserBack, button, choice, click, field, flush, goTo, json, next, open, sent, server, setUp, start, tearDown, text, title, type, plugin } from './builder/testPage';
+import { setLang } from './i18n';
+beforeEach(setUp);
+afterEach(tearDown);
+
+const LOG = /^记东西/, DAILY = /^每天给我一条/, WRITE = /^帮我写东西/, INBOX = /^先存着/, REMIND = /^到点叫我/;
+const head = () => document.querySelector('header')!.textContent!; // 第几步写在这里
+const query = (name: string | RegExp) => screen.queryByRole('button', { name });
+const box = (name: string, i = 0) => screen.getAllByRole('textbox', { name })[i] as HTMLTextAreaElement;
+const select = (name: string | RegExp, i = 0) => screen.getAllByRole('combobox', { name })[i] as HTMLSelectElement;
+const removes = () => screen.getAllByRole('button', { name: '删除' });
+const nextOn = () => !button('下一步').disabled;
+const pick = async (el: Element, value: string) => { await act(async () => { fireEvent.change(el, { target: { value } }); }); await flush(); };
+const preview = () => sent('POST', '/api/plugins/mine/preview').at(-1);
+const glyph = () => document.querySelector('.builder .picon')!.textContent;
+const toResult = async () => { while (query('下一步')) await next(); };
+// 先不回，等用例说回什么
+const held = () => {
+  let done!: (r: Response) => void;
+  return { reply: new Promise<Response>((r) => { done = r; }), done: async (r: Response) => { await act(async () => done(r)); await flush(); } };
+};
+const answerAt = (at: string, reply: () => Response | Promise<Response>) => { server.answer = (_, url) => (url === at ? reply() : undefined); };
+const full = () => Array.from({ length: 20 }, (_, i) => plugin(`u-${i}`));
+const FULL = '最多建 20 个插件，先删掉一个再来';describe('第一步选用途', () => {
+  it('问"你想让它帮你做什么？"，每类一张卡，写明名字和用起来的样子，没有"下一步"', async () => {
+    await open('/plugins/new');
+    expect(text()).toContain('你想让它帮你做什么？');
+    expect(head()).toContain('第 1 步');
+    for (const p of builderJson.zh.purposes as { title: string; description: string }[]) {
+      expect(screen.getByRole('button', { name: new RegExp(`^${p.title}`) }).textContent).toBe(p.title + p.description);
+    }
+    expect(query('下一步')).toBeNull();
+  });
+  it('Scenario 只问这一类需要的：点"帮我写东西"直接进第 2 步，一共 4 步', async () => {
+    await start(WRITE);
+    expect([title(), head().includes('2/4')]).toEqual(['帮我写东西', true]);
+    for (const progress of ['3/4', '4/4']) {
+      await next();
+      expect(head()).toContain(progress);
+    }
+    expect(title()).toBe('建好以后是这样');
+  });
+  it('每一类的步数对得上：记东西 6 步，每天给我一条 4 步，先存着 3 步，到点叫我 4 步', async () => {
+    await open('/plugins/new');
+    for (const [name, progress] of [[LOG, '2/6'], [DAILY, '2/4'], [INBOX, '2/3'], [REMIND, '2/4']] as const) {
+      await click(button(name));
+      expect(head()).toContain(progress);
+      await click(button('上一步'));
+    }
+  });
+  it('Scenario App 不认识的用途：只显示认识的，不报错', async () => {
+    answerAt('/api/plugins/builder', () => json({ ...builderJson.zh, purposes: [{ id: 'someday', title: '以后才有的' }, ...(builderJson.zh.purposes as object[])] }));
+    await open('/plugins/new');
+    expect(text()).not.toContain('以后才有的');
+    expect(button(LOG)).toBeTruthy();
+  });
+  it('换了界面语言：还没选用途时几张卡跟着换，建出来的也是新语言的；新的还没取回来就点了，仍是原来语言的', async () => {
+    await open('/plugins/new');
+    await act(async () => setLang('en', true));
+    await flush();
+    await click(button(/^Save now, plan later/));
+    await click(button('Next'));
+    expect(preview()).toMatchObject({ language: 'en', name: 'Inbox' });
+    cleanup();
+    sessionStorage.clear();
+    setLang('zh', true);
+    await open('/plugins/new');
+    answerAt('/api/plugins/builder', () => held().reply);
+    await act(async () => setLang('en', true));
+    await click(button(INBOX));
+    await click(button('Next'));
+    expect(preview()).toMatchObject({ language: 'zh', name: '收集箱' });
+  });
+  it('换了界面语言：已经在填的不动', async () => {
+    await start(LOG);
+    await type(field('名字'), 'My water');
+    await act(async () => setLang('en', true));
+    await flush();
+    expect([title(), field('Name').value]).toEqual(['记东西，回头看', 'My water']);
+  });
+  it('刚换完语言就进来：等新的取回来再画，不拿旧语言的例子', async () => {
+    await open('/plugins', '/plugins/new');
+    await browserBack();
+    await act(async () => setLang('en', true));
+    const wait = held();
+    answerAt('/api/plugins/builder', () => wait.reply);
+    await goTo('/plugins/new');
+    expect(text()).toContain('Loading');
+    expect(text()).not.toContain('记东西');
+    await wait.done(json(builderJson.en));
+    expect(button(/^Keep a log/)).toBeTruthy();
+  });
+  it('进来时插件列表还没加载好、之后才知道满了：还没选用途就改口', async () => {
+    const wait = held();
+    answerAt('/api/plugins', () => wait.reply);
+    await open('/plugins/new');
+    expect(button(LOG)).toBeTruthy();
+    await wait.done(json(full()));
+    expect(text()).toContain(FULL);
+    expect(query(LOG)).toBeNull();
+  });
+  it('进来时插件列表还没加载好、已经在填了才知道满了：不打断', async () => {
+    const wait = held();
+    answerAt('/api/plugins', () => wait.reply);
+    await open('/plugins/new');
+    await click(button(LOG));
+    await wait.done(json(full()));
+    expect(query('下一步')).not.toBeNull();
+  });
+  it('英文界面用英文', async () => {
+    setLang('en', true);
+    await open('/plugins/new');
+    expect(text()).toContain('What should it do for you?');
+    await click(button(/^Keep a log/));
+    expect(head()).toContain('2/6');
+  });
+});
+
+describe('每一步当场检查', () => {
+  it('没填好时"下一步"点不了，按钮上方写还差什么', async () => {
+    await start(DAILY);
+    expect(nextOn()).toBe(true);
+    expect(text()).not.toContain('还差');
+    await next();
+    expect(head()).toContain('3/4');
+    expect(nextOn()).toBe(false);
+    expect(screen.getByText('还差：至少写一条内容')).toBeTruthy();
+  });
+});
+
+describe('图标上的字，正在打的时候', () => {
+  const compose = async (el: Element, value: string) => {
+    fireEvent.compositionStart(el);
+    await type(el, value);
+  };
+  const commit = async (el: Element) => { await act(async () => { fireEvent.compositionEnd(el); }); };
+
+  it('英文插件：带联想的键盘打的字母马上算数，不会卡在"还差"；这个词打完了框里才换成大写，不打断键盘', async () => {
+    setLang('en', true);
+    await start(/^Keep a log/);
+    await click(button('Edit'));
+    const input = field('Letters on the icon');
+    await type(input, '');
+    expect(button('Next').disabled).toBe(true);
+    await compose(input, 'd');
+    expect([input.value, glyph()]).toEqual(['d', 'D']);
+    expect(button('Next').disabled).toBe(false);
+    await commit(input);
+    expect(input.value).toBe('D');
+  });
+  it('中文插件：拼音选好字才整理；没选字、直接留下字母的算没填', async () => {
+    await start(LOG);
+    await click(button('改'));
+    const input = field('图标上的字');
+    await compose(input, 'wo');
+    expect(input.value).toBe('wo'); // 拼音还没选字，不能动它
+    await type(input, '我');
+    await commit(input);
+    expect([input.value, glyph()]).toEqual(['我', '我']);
+    await compose(input, 'ab');
+    await commit(input);
+    expect(input.value).toBe('');
+    expect(screen.getByText('还差：图标上的字')).toBeTruthy();
+  });
+});
+
+describe('返回第一步', () => {
+  it('再选同一类，填过的还在；选另一类再选回来，从头开始', async () => {
+    await start(LOG);
+    await type(field('名字'), '多喝水');
+    await click(button('上一步'));
+    await click(button(LOG));
+    expect(field('名字').value).toBe('多喝水');
+    await click(button('上一步'));
+    await click(button(INBOX));
+    await click(button('上一步'));
+    await click(button(LOG));
+    expect(field('名字').value).toBe('喝水记录');
+  });
+});
+
+describe('记东西：第 2 步', () => {
+  const from = async (example?: string) => {
+    await start(LOG);
+    if (example) await click(choice(example));
+  };
+
+  it('Scenario 点一个现成的例子：名字、要记的、第 3 步的两句话都填好', async () => {
+    await from('体重');
+    await click(choice('喝水'));
+    expect(field('名字').value).toBe('喝水记录');
+    expect(button(/杯数/).textContent).toBe('杯数数字 · 杯');
+    expect(select('杯数 加起来').value).toBe('sum');
+    await next();
+    expect([field('记的时候').value, field('问的时候').value]).toEqual(['刚喝了两杯水', '这周喝了多少水']);
+  });
+  it('在例子之间切换，各自改过的都还在', async () => {
+    await from();
+    await type(field('名字'), '多喝水');
+    await click(choice('记账'));
+    expect(field('名字').value).toBe('记账本');
+    expect(text()).toContain('数字 · 元');
+    expect(text()).toContain('选项 · 吃饭、交通、购物、其他');
+    await click(choice('喝水'));
+    expect(field('名字').value).toBe('多喝水');
+  });
+  it('换个例子：展开过的收起来；例子那一排不重画，只用键盘的人光标不丢', async () => {
+    await from();
+    await click(button('改'));
+    const other = choice('体重');
+    other.focus();
+    await click(other);
+    expect(document.activeElement).toBe(other);
+    expect(screen.queryByRole('radiogroup', { name: '颜色' })).toBeNull();
+  });
+  it('图标、颜色、简介收成一行"已经配好"，点"改"才展开', async () => {
+    await from();
+    expect(text()).toContain('喝水，说一句就记下');
+    expect(text()).toContain('图标、颜色、简介已经配好');
+    expect(screen.queryByRole('radiogroup', { name: '颜色' })).toBeNull();
+    await click(button('改'));
+    expect(screen.getByRole('radiogroup', { name: '颜色' })).toBeTruthy();
+    expect([field('一句话简介').value, field('图标上的字').value]).toEqual(['喝水，说一句就记下', '水']);
+    await click(button('收起'));
+    expect(screen.queryByRole('radiogroup', { name: '颜色' })).toBeNull();
+  });
+  it('换个颜色：选中的跟着换，存的是这个颜色', async () => {
+    await from();
+    await click(button('改'));
+    await click(choice('第 3 种颜色'));
+    expect([choice('第 3 种颜色').checked, choice('第 2 种颜色').checked]).toEqual([true, false]);
+    await toResult();
+    expect(preview().icon.color).toBe('#0891B2');
+  });
+  it('"自己定"：提示跟着类型换，照着填不会对不上', async () => {
+    await from('自己定');
+    expect(screen.getByPlaceholderText('比如：想法')).toBeTruthy();
+    await pick(select(/文字$/), 'number');
+    expect(screen.getByPlaceholderText('比如：个数')).toBeTruthy();
+    await pick(select(/数字$/), 'boolean');
+    expect(screen.getByPlaceholderText('比如：早起')).toBeTruthy();
+  });
+  it('清空了简介：那一行开着不收起，按钮上方写还差什么', async () => {
+    await from();
+    await click(button('改'));
+    await type(field('一句话简介'), '');
+    expect(screen.getByText('还差：写一句简介')).toBeTruthy();
+    expect(field('一句话简介').value).toBe('');
+    expect(button('收起').disabled).toBe(true);
+  });
+  it('Scenario 输入时提示超长：第 13 个字当场标红，下一步点不了', async () => {
+    await from();
+    await type(field('名字'), '一二三四五六七八九十一二三');
+    expect(screen.getByText('最多 12 个字')).toBeTruthy();
+    expect(screen.getByText('13/12')).toBeTruthy();
+    expect(field('名字').getAttribute('aria-invalid')).toBe('true');
+    expect(nextOn()).toBe(false);
+    expect(text()).not.toContain('还差');
+  });
+  it('Scenario 只写了名字和一项：图标是"俯"，别的都写好了，能一路点到最后一步', async () => {
+    await from('自己定');
+    expect(screen.getByText('还差：写一下名字、写一下每次记什么')).toBeTruthy();
+    await type(field('名字'), '俯卧撑');
+    await type(box('每次记什么'), '个数');
+    await pick(select(/文字$/), 'number');
+    await type(field('单位，可以不写'), '个');
+    expect(glyph()).toBe('俯');
+    expect(text()).toContain('说一句，就记下个数');
+    for (const progress of ['3/6', '4/6', '5/6', '6/6']) {
+      await next();
+      expect(head()).toContain(progress);
+    }
+  });
+  it('一直没填的只在按钮上方说，不标红；填过又清空的当场标红', async () => {
+    await from('自己定');
+    const red = () => document.querySelectorAll('[aria-invalid=true]').length;
+    expect(screen.getByText('还差：写一下名字、写一下每次记什么')).toBeTruthy();
+    expect(red()).toBe(0);
+    await type(field('名字'), '跑');
+    await type(field('名字'), '');
+    expect(red()).toBe(1);
+  });
+  it('加一项、删一项；到 6 项就不能再加；两项重名当场标红', async () => {
+    await from();
+    const add = '＋ 再记一项（最多 6 项）';
+    await click(button(add));
+    await type(box('每次记什么'), '杯数');
+    expect(screen.getByText('和别的重名了')).toBeTruthy();
+    expect(nextOn()).toBe(false);
+    await type(box('每次记什么'), '备注');
+    expect(nextOn()).toBe(true);
+    for (let i = 2; i < 6; i++) await click(button(add));
+    expect(query(add)).toBeNull();
+    await click(removes().at(-1)!);
+    expect(button(add)).toBeTruthy();
+  });
+  it('收起的一行点了展开，展开的能删', async () => {
+    await from('记账');
+    expect(query('删除')).toBeNull();
+    await click(button(/备注/));
+    expect(box('每次记什么').value).toBe('备注');
+    expect(removes()).toHaveLength(1);
+  });
+  it('因为有错自己展开的，改好了也不收起：正打着字，输入框不会没了', async () => {
+    await from('记账');
+    await click(button(/花在哪/));
+    await type(field('选项，用逗号分开'), '吃饭');
+    await click(choice('喝水'));
+    await click(choice('记账'));
+    expect(screen.getByText('至少写两个选项')).toBeTruthy(); // 换回来时有错，自己展开
+    const options = field('选项，用逗号分开');
+    await type(options, '吃饭，交');
+    expect(options.isConnected).toBe(true);
+
+    await click(button('改'));
+    await type(field('一句话简介'), '');
+    expect(button('收起').disabled).toBe(true);
+    const intro = field('一句话简介');
+    await type(intro, '记');
+    expect(intro.isConnected).toBe(true);
+    await click(button('收起'));
+    expect(screen.queryByRole('textbox', { name: '一句话简介' })).toBeNull();
+  });
+  it('删掉中间一项：后面那项的字和标红都跟着它走', async () => {
+    await from('记账');
+    await click(button(/花在哪/));
+    await click(button(/备注/));
+    await type(box('每次记什么', 1), '一二三四五六七八九');
+    await click(removes()[0]);
+    expect(screen.getAllByRole('textbox', { name: '每次记什么' }).map((x) => (x as HTMLInputElement).value)).toEqual(['一二三四五六七八九']);
+    expect(screen.getByText('最多 8 个字')).toBeTruthy();
+  });
+  it('只剩一项时不能删；数字能改成只看最近一次', async () => {
+    await from();
+    await click(button(/杯数/));
+    expect(query('删除')).toBeNull();
+    await pick(select('杯数 加起来'), 'latest');
+    expect(select('杯数 加起来').value).toBe('latest');
+    await toResult();
+    expect(preview().record.fields[0].agg).toBe('latest');
+  });
+  it('选项用逗号分开写；太少、重复当场说', async () => {
+    await from('记账');
+    await click(button(/花在哪/));
+    const options = field('选项，用逗号分开');
+    expect(options.value).toBe('吃饭，交通，购物，其他');
+    await type(options, '吃饭');
+    expect(screen.getByText('至少写两个选项')).toBeTruthy();
+    await type(options, '吃饭，吃饭');
+    expect(screen.getByText('有两个选项一样')).toBeTruthy();
+    await type(options, '吃饭、交通,打车');
+    expect(nextOn()).toBe(true);
+    await toResult();
+    expect(preview().record.fields[1].options).toEqual(['吃饭', '交通', '打车']);
+  });
+});
+
diff --git a/web/src/testRouter.tsx b/web/src/testRouter.tsx
new file mode 100644
index 0000000..2aa037e
--- /dev/null
+++ b/web/src/testRouter.tsx
@@ -0,0 +1,9 @@
+// 测试用：和线上一样的路由（能拦住离开），写法和 react-router 自带的 MemoryRouter 相同
+import { ReactNode, useState } from 'react';
+import { createMemoryRouter, RouterProvider } from 'react-router-dom';
+
+type Props = { children?: ReactNode; initialEntries?: string[]; initialIndex?: number };
+export function MemoryRouter({ children, initialEntries = ['/'], initialIndex }: Props) {
+  const [router] = useState(() => createMemoryRouter([{ path: '*', element: <>{children}</> }], { initialEntries, initialIndex }));
+  return <RouterProvider router={router} />;
+}
```

- [ ] **步骤 2：看着它失败**

运行：`cd web && ./node_modules/.bin/vitest run src/builder.test.tsx src/buildersteps.test.tsx`

预期：`builder.test.tsx` 整个跑不起来（`./pages/Crashed` 还不存在）；`buildersteps.test.tsx` 的 30 条全部失败：现在 `/plugins/new` 会被当成编号叫 new 的插件，说找不到。

- [ ] **步骤 3：放实现**

```diff
diff --git a/web/src/App.tsx b/web/src/App.tsx
index 1319608..9ef1464 100644
--- a/web/src/App.tsx
+++ b/web/src/App.tsx
@@ -1,5 +1,6 @@
 import { ReactNode, useCallback, useEffect, useRef, useState } from 'react';
 import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
+import { dropDrafts } from './builder/tabDraft';
 import { api, ApiError, logout, onSignedOut, onTestSessionLost, testMode, toLogin } from './api';
 import { Comebacks, watchComeback } from './comeback';
 import { getLang, hasExplicitLang, setLang, t, useLang } from './i18n';
@@ -12,6 +13,7 @@ import { Settings } from './pages/Settings';
 import { Onboarding } from './pages/Onboarding';
 import { Feedback } from './pages/Feedback';
 import { About } from './pages/About';
+import { PluginBuilder } from './pages/PluginBuilder';
 import { PluginDetail } from './pages/PluginDetail';
 import { PluginPage } from './pages/PluginPage';
 import { Plugins } from './pages/Plugins';
@@ -165,7 +167,10 @@ export function App() {
     };
   }, [navigate, reload, reloadData, comeBack]);
 
-  const signOut = () => void logout().then(signedOut);
+  const signOut = () => {
+    dropDrafts(); // 没保存的插件不留给下一个人
+    void logout().then(signedOut);
+  };
 
   const switchToTest = async () => {
     if (switching.current) return;
@@ -187,6 +192,7 @@ export function App() {
     if (!current(id)) return;
     await api('/test-account/reset', 'POST');
     if (!current(id)) return;
+    dropDrafts(id);
     localStorage.setItem('testReset', String(Date.now()));
     await reloadData(location.key);
   };
@@ -217,6 +223,8 @@ export function App() {
         <Route path="/task/:id" element={<TaskPage user={user} />} />
         <Route path="/review" element={<Review />} />
         <Route path="/plugins" element={<Plugins />} />
+        <Route path="/plugins/new" element={<PluginBuilder userId={user.id} />} />
+        <Route path="/plugins/:id/edit" element={<PluginBuilder userId={user.id} />} />
         <Route path="/plugins/:id" element={<PluginDetail />} />
         <Route path="/plugin/:id" element={<PluginPage />} />
         <Route path="*" element={<Navigate to="/" replace />} />
diff --git a/web/src/builder/basics.tsx b/web/src/builder/basics.tsx
new file mode 100644
index 0000000..f926a81
--- /dev/null
+++ b/web/src/builder/basics.tsx
@@ -0,0 +1,158 @@
+import { Fragment, ReactNode, useState } from 'react';
+import { getLang, Key, t } from '../i18n';
+import { PluginIcon } from '../plugins/PluginIcon';
+import { Chips, Input, Label, Note, Pick, Remove } from './controls';
+import { blankField, Field, FieldType } from './draft';
+import { editDraft, issueAt, useFocusNew } from './edit';
+import { current } from './state';
+import { Builder } from './useBuilder';
+
+// 几类用途都用的几块：现成的例子、名字和图标、每次记什么、怎么跟秘书说
+
+function Examples({ b }: { b: Builder }) {
+  const all = b.state.pluginId === null ? b.state.purpose!.examples : []; // 编辑时没有
+  if (all.length < 2) return null;
+  return (
+    <div className="col">
+      <Note>{t('pluginBuilderExamplesHint')}</Note>
+      <Chips name={t('pluginBuilderExamplesHint')} options={all.map((e) => [e.id, e.label])} value={b.state.exampleId} onChange={(id) => b.dispatch({ type: 'example', id })} />
+    </div>
+  );
+}
+
+// 上面一排例子，下面是选中那个的内容。换一个，下面重新画，展开过的收起来；那一排留着，只用键盘的人光标不丢
+export const WithExamples = ({ b, children }: { b: Builder; children: ReactNode }) => <><Examples b={b} /><Fragment key={b.state.exampleId}>{children}</Fragment></>;
+
+// 图标上的字：中文留最后输入的一个汉字，英文留前两个字母、转大写
+const cleanGlyph = (lang: 'zh' | 'en') => (raw: string) =>
+  (lang === 'zh' ? raw.match(/[\u4e00-\u9fff]/g)?.at(-1) ?? '' : raw.replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase());
+
+// 图标、颜色、简介都替用户配好了，收成一行，点「改」才展开；有没填好的就自己展开，填好了也不收，免得正打着字框没了
+export function Basics({ b }: { b: Builder }) {
+  const { draft } = current(b.state), { limits, colors } = b.info, { lang } = b.state;
+  const bad = ['icon.glyph', 'icon.color', 'intro'].some((path) => issueAt(b, path));
+  const [open, setOpen] = useState(bad);
+  if (bad && !open) setOpen(true);
+  return (
+    <>
+      <Input label={t('pluginBuilderName')} value={draft.name} max={limits.name} issue={issueAt(b, 'name')} onChange={(name) => editDraft(b, { name })} />
+      <div className="card row">
+        <PluginIcon icon={draft} />
+        <span className="grow"><span className="intro">{draft.intro}</span><span className="weak">{t('pluginBuilderReady')}</span></span>
+        <button type="button" className="link" disabled={bad} aria-expanded={open} onClick={() => setOpen(!open)}>{t(open ? 'pluginBuilderCollapse' : 'pluginBuilderChange')}</button>
+      </div>
+      {open && (
+        <>
+          <Input label={t('pluginBuilderIntro')} value={draft.intro} max={limits[lang === 'zh' ? 'introZh' : 'introEn']} issue={issueAt(b, 'intro')} onChange={(intro) => editDraft(b, { intro })} />
+          <Input label={t('pluginBuilderGlyph')} value={draft.glyph} clean={cleanGlyph(lang)} issue={issueAt(b, 'icon.glyph')} onChange={(glyph) => editDraft(b, { glyph })} />
+          <Label>{t('pluginBuilderColor')}</Label>
+          <div className="chips" role="radiogroup" aria-label={t('pluginBuilderColor')}>
+            {colors.map((color, i) => (
+              <input key={color} type="radio" name="plugin-color" className="dot" style={{ color }} aria-label={t('pluginBuilderColorN', { n: i + 1 })}
+                checked={color === draft.color} onChange={() => editDraft(b, { color })} />
+            ))}
+          </div>
+        </>
+      )}
+    </>
+  );
+}
+
+const typeNames: Record<FieldType, Key> = {
+  text: 'pluginBuilderFieldText', number: 'pluginBuilderFieldNumber', boolean: 'pluginBuilderFieldBoolean', choice: 'pluginBuilderFieldChoice',
+};
+const typeHints: Record<FieldType, Key> = {
+  text: 'pluginBuilderFieldHintText', number: 'pluginBuilderFieldHint', boolean: 'pluginBuilderFieldHintBoolean', choice: 'pluginBuilderFieldHintChoice',
+};
+// 选项写在一行里，用逗号或顿号分开
+const splitOptions = (raw: string) => raw.split(/[,，、]/).map((x) => x.trim()).filter(Boolean);
+const sameList = (split: (raw: string) => string[]) => (a: string, c: string) => `${split(a)}` === `${split(c)}`;
+
+function FieldCard({ b, field, index }: { b: Builder; field: Field; index: number }) {
+  const path = `record.fields.${index}`, { recorded, lang } = b.state, { limits } = b.info, { fields } = current(b.state).draft;
+  const locked = field.key !== undefined && recorded.some((r) => r.key === field.key); // 已经有记录：不能删、不能改类型
+  const bad = ['label', 'unit', 'options'].some((part) => issueAt(b, `${path}.${part}`));
+  const [open, setOpen] = useState(bad || !field.label);
+  if (bad && !open) setOpen(true);
+  const edit = (change: Partial<Field>) => editDraft(b, { fields: fields.map((f) => (f.id === field.id ? { ...f, ...change } : f)) });
+  const agg = field.type === 'number' && (
+    <Pick name={`${field.label} ${t('pluginBuilderAggSum')}`} value={field.latestOnly ? 'latest' : 'sum'} onChange={(v) => edit({ latestOnly: v === 'latest' })}
+      options={[['sum', t('pluginBuilderAggSum')], ['latest', t('pluginBuilderAggLatest')]]} />
+  );
+  if (!open) {
+    const extra = field.type === 'number' ? field.unit : field.type === 'choice' ? field.options.join(getLang() === 'zh' ? '、' : ', ') : '';
+    return (
+      <div className="card row fieldrow">
+        <button type="button" className="grow" aria-expanded={false} onClick={() => setOpen(true)}>
+          <span className="grow">{field.label}</span><span className="weak">{[t(typeNames[field.type]), extra].filter(Boolean).join(' · ')}</span>
+        </button>
+        {agg}
+      </div>
+    );
+  }
+  return (
+    <div className="card col">
+      <div className="row top">
+        <Input name={t('pluginBuilderFieldsTitle')} placeholder={t(typeHints[field.type])} value={field.label} max={limits.fieldLabel} issue={issueAt(b, `${path}.label`)} onChange={(label) => edit({ label })} />
+        {fields.length > 1 && !locked && <Remove onClick={() => editDraft(b, { fields: fields.filter((f) => f.id !== field.id) })} />}
+      </div>
+      <div className="chips">
+        <Pick name={`${field.label} ${t(typeNames[field.type])}`} value={field.type} disabled={locked} onChange={(type) => edit({ type })}
+          options={(Object.keys(typeNames) as FieldType[]).map((x) => [x, t(typeNames[x])])} />
+        {field.type === 'number' && (
+          <div className="unit"><Input name={t('pluginBuilderUnitHint')} placeholder={t('pluginBuilderUnitHint')} value={field.unit} issue={issueAt(b, `${path}.unit`)} onChange={(unit) => edit({ unit })} /></div>
+        )}
+        {agg}
+      </div>
+      {field.type === 'choice' && (
+        <Input name={t('pluginBuilderOptionsHint')} placeholder={t('pluginBuilderOptionsHint')} value={field.options.join(lang === 'zh' ? '，' : ', ')} same={sameList(splitOptions)}
+          issue={issueAt(b, `${path}.options`)} onChange={(raw) => edit({ options: splitOptions(raw) })} />
+      )}
+    </div>
+  );
+}
+
+export function Fields({ b }: { b: Builder }) {
+  const { fields } = current(b.state).draft, max = b.info.limits.fields ?? Infinity;
+  const box = useFocusNew(fields.map((f) => f.id));
+  return (
+    <div className="col" ref={box}>
+      <Label>{t('pluginBuilderFieldsTitle')}</Label>
+      {fields.map((f, i) => <FieldCard key={f.id} b={b} field={f} index={i} />)}
+      {fields.length < max && <button type="button" className="link add" onClick={() => editDraft(b, { fields: [...fields, blankField()] })}>{t('pluginBuilderAddItem', { max })}</button>}
+    </div>
+  );
+}
+
+// 第 index 项本事「你会怎么跟秘书说」
+export const Talk = ({ b, index, label, placeholder }: { b: Builder; index: number; label?: string; placeholder?: string }) => (
+  <Input label={label} name={placeholder ?? t('pluginBuilderTalkTitle')} placeholder={placeholder} value={current(b.state).draft.abilities[index].example}
+    issue={issueAt(b, `abilities.${index}.example`)} onChange={(text) => b.dispatch({ type: 'say', index, text })} />
+);
+// 以前建的插件没写过例句、用的是当时设的「什么时候用」：说清楚还在用，别说「替你写好了」
+export const TalkNote = ({ b, text }: { b: Builder; text: string }) =>
+  <Note>{current(b.state).draft.abilities.some((a) => !a.example.trim() && a.when) ? t('pluginBuilderTalkOld') : text}</Note>;
+
+// 自己写好的内容：一行一条，空行不算
+const splitLines = (raw: string) => raw.split('\n').map((x) => x.trim()).filter(Boolean);
+export function Lines({ b }: { b: Builder }) {
+  const { pool, poolOrder } = current(b.state).draft;
+  return (
+    <>
+      <Input name={t('pluginBuilderLinesTitle')} value={pool.join('\n')} same={sameList(splitLines)} rows={4}
+        note={pool.length ? t('pluginBuilderLinesCount', { count: pool.length }) : t('pluginBuilderLinesHint')}
+        issue={b.issues.find((i) => i.path.startsWith('daily.pool'))} onChange={(raw) => editDraft(b, { pool: splitLines(raw) })} />
+      <Label>{t('pluginBuilderOrderTitle')}</Label>
+      <Chips name={t('pluginBuilderOrderTitle')} value={poolOrder} onChange={(v) => editDraft(b, { poolOrder: v })}
+        options={[['sequential', t('pluginBuilderPoolOrderSequential')], ['random', t('pluginBuilderOrderShuffled')]]} />
+    </>
+  );
+}
+// 每天现写的：写给 AI 的要求
+export function DailyRequest({ b }: { b: Builder }) {
+  const { dailyPrompt } = current(b.state).draft;
+  return (
+    <Input name={t('pluginBuilderRequestTitle')} placeholder={t('pluginBuilderRequestHint')} value={dailyPrompt} rows={3} issue={issueAt(b, 'daily.prompt')}
+      note={t('pluginBuilderRequestDailyNote', { count: dailyPrompt.trim().length, max: b.info.limits.prompt })} onChange={(v) => editDraft(b, { dailyPrompt: v })} />
+  );
+}
diff --git a/web/src/builder/controls.tsx b/web/src/builder/controls.tsx
new file mode 100644
index 0000000..52556ee
--- /dev/null
+++ b/web/src/builder/controls.tsx
@@ -0,0 +1,89 @@
+import { ReactNode, useId, useRef, useState } from 'react';
+import { t } from '../i18n';
+import { Issue } from './flow';
+import { issueText } from './problems';
+
+// 新建插件的几步都用的小控件。单选、多选、下拉、开关都是浏览器自带的，键盘和读屏不用另做
+
+type InputProps = {
+  value: string; onChange: (value: string) => void; issue?: Issue;
+  label?: string; name?: string; // name：没有标签的框，读屏念什么
+  placeholder?: string; note?: string; max?: number; rows?: number;
+  clean?: (raw: string) => string; // 只收某几种字时整理一下
+  same?: (typed: string, value: string) => boolean; // 框里的字和 value 算不算一样：结尾多个逗号不算变
+};
+// 内容以 value 为准：代填、换例子时跟着变。填得不对的、填过又清空的当场标红；一直没填的只在按钮上方说
+export function Input({ value, onChange, issue, label, name, placeholder, note, max, rows, clean, same = (a, b) => a === b }: InputProps) {
+  const id = useId();
+  const [raw, setRaw] = useState(value);
+  const [typed, setTyped] = useState(false);
+  const composing = useRef(false);
+  const [last, setLast] = useState(value);
+  if (last !== value) { // 外面换了内容
+    setLast(value);
+    if (!same(raw, value)) { setRaw(value); setTyped(false); }
+  }
+  const take = (next: string) => {
+    const tidy = clean ? clean(next) : next;
+    setRaw(composing.current ? next : tidy); // 输入法还在组字：先算数，框里的字等它打完再整理，不然会打断它
+    setTyped(true);
+    setLast(tidy);
+    onChange(tidy);
+  };
+  const error = issue && (!issue.missing || typed) ? issueText(issue) : '';
+  const props = {
+    id, value: raw, placeholder, 'aria-label': label ? undefined : name, 'aria-invalid': error ? true : undefined, 'aria-describedby': error || note ? `${id}-note` : undefined,
+    onChange: (e: { target: { value: string } }) => take(e.target.value),
+    onCompositionStart: () => { composing.current = true; },
+    onCompositionEnd: (e: { currentTarget: { value: string } }) => { composing.current = false; if (clean) take(e.currentTarget.value); },
+  };
+  return (
+    <div className="field">
+      {label && <label className="lab" htmlFor={id}>{label}</label>}
+      <div className={error ? 'inp bad' : 'inp'}>
+        {rows ? <div className="grower tall" data-text={raw}><textarea rows={rows} {...props} /></div> : <input {...props} autoComplete="off" />}
+        {max !== undefined && <span className="weak" aria-hidden>{raw.trim().length}/{max}</span>}
+      </div>
+      {(error || note) && <span id={`${id}-note`} className={error ? 'error small' : 'weak'}>{error || note}</span>}
+    </div>
+  );
+}
+
+export function Chips<T extends string>({ name, options, value, onChange }: { name: string; options: [T, string][]; value: T; onChange: (value: T) => void }) {
+  const group = useId();
+  return (
+    <div className="chips" role="radiogroup" aria-label={name}>
+      {options.map(([v, text]) => (
+        <label key={v} className="chip"><input type="radio" name={group} checked={v === value} onChange={() => onChange(v)} />{text}</label>
+      ))}
+    </div>
+  );
+}
+
+export function Pick<T extends string>({ name, options, value, onChange, disabled }: { name: string; options: [T, string][]; value: T; onChange: (value: T) => void; disabled?: boolean }) {
+  return (
+    <select className="chip" aria-label={name} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as T)}>
+      {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
+    </select>
+  );
+}
+
+export const Toggle = ({ text, on, onChange }: { text: string; on: boolean; onChange: (on: boolean) => void }) => (
+  <label className="card row"><span className="grow">{text}</span><input type="checkbox" role="switch" className="switch" checked={on} onChange={(e) => onChange(e.target.checked)} /></label>
+);
+
+// 大卡片二选一
+export function Options<T extends string>({ name, options, value, onChange }: { name: string; options: [T, string, string][]; value: T; onChange: (value: T) => void }) {
+  const group = useId();
+  return (
+    <div className="col" role="radiogroup" aria-label={name}>
+      {options.map(([v, title, hint]) => (
+        <label key={v} className="option"><input type="radio" name={group} checked={v === value} onChange={() => onChange(v)} /><b>{title}</b><small>{hint}</small></label>
+      ))}
+    </div>
+  );
+}
+
+export const Label = ({ children }: { children: ReactNode }) => <div className="lab">{children}</div>;
+export const Note = ({ children }: { children: ReactNode }) => <div className="weak">{children}</div>;
+export const Remove = ({ onClick }: { onClick: () => void }) => <button type="button" className="remove" aria-label={t('remove')} title={t('remove')} onClick={onClick}>×</button>;
diff --git a/web/src/builder/edit.ts b/web/src/builder/edit.ts
new file mode 100644
index 0000000..24671e6
--- /dev/null
+++ b/web/src/builder/edit.ts
@@ -0,0 +1,18 @@
+import { useLayoutEffect, useRef } from 'react';
+import { Draft } from './draft';
+import { Builder } from './useBuilder';
+
+export const issueAt = (b: Builder, path: string) => b.issues.find((i) => i.path === path);
+export const editDraft = (b: Builder, change: Partial<Draft>) => b.dispatch({ type: 'edit', change: (d) => ({ ...d, ...change }) });
+
+// 刚加出来的一项，光标直接放进去
+export function useFocusNew(ids: string[]) {
+  const box = useRef<HTMLDivElement>(null);
+  const known = useRef(ids);
+  useLayoutEffect(() => {
+    const added = ids.length > known.current.length;
+    known.current = ids;
+    if (added) box.current?.querySelector<HTMLElement>(':scope > .card:last-of-type input, :scope > .card:last-of-type select')?.focus();
+  }, [ids]);
+  return box;
+}
diff --git a/web/src/builder/problems.ts b/web/src/builder/problems.ts
new file mode 100644
index 0000000..7150635
--- /dev/null
+++ b/web/src/builder/problems.ts
@@ -0,0 +1,24 @@
+import { getLang, Key, t } from '../i18n';
+import { Issue, Problem } from './flow';
+
+// 一处问题怎么说：没填的说还差什么，不对的说哪里不对
+const say: Record<Problem, Key> = {
+  name: 'pluginBuilderNeedName', glyph: 'pluginBuilderNeedGlyph', intro: 'pluginBuilderNeedIntro', fields: 'pluginBuilderNeedFields', fieldLabel: 'pluginBuilderNeedFields',
+  saves: 'pluginBuilderNeedSaves', options: 'pluginBuilderNeedOptions', talk: 'pluginBuilderNeedTalk', prompt: 'pluginBuilderNeedRequest', pool: 'pluginBuilderNeedLines',
+  pageText: 'pluginBuilderNeedPageText', nothing: 'pluginBuilderNeedAnything', tooLong: 'pluginBuilderTooLong', duplicate: 'pluginBuilderDuplicate',
+  tooMany: 'pluginBuilderTooManyItems', tooManyAbilities: 'pluginBuilderTooManyDoes', tooFewOptions: 'pluginBuilderTooFewOptions', tooManyOptions: 'pluginBuilderTooManyOptions',
+  optionTooLong: 'pluginBuilderOptionTooLong', optionDuplicate: 'pluginBuilderOptionDuplicate', optionLocked: 'pluginBuilderOptionLocked', tooManyLines: 'pluginBuilderTooManyPool',
+  lineTooLong: 'pluginBuilderLineTooLong', pagePool: 'pluginBuilderPageNeedsLines', remindTime: 'pluginBuilderNeedRemindTime', remindDay: 'pluginBuilderNeedRemindDay',
+  remindText: 'pluginBuilderNeedRemindText', tooManyTimes: 'pluginBuilderTooManyTimes',
+};
+export const issueText = ({ path, problem, max = 0 }: Issue): string =>
+  (path.endsWith('.when') ? t('pluginBuilderWhenTooLong') : t(say[problem], { max, n: Number(path.split('.').at(-1)) + 1 }));
+
+// 没有自己的框可标的问题，写在按钮上方
+const boxless = (path: string) => ['record.fields', 'abilities', 'page.show', 'remind.times'].includes(path) || path.endsWith('.when');
+// 按钮上方的几行：没有框可标的一条一行，然后是「还差：……」，同样的话只说一遍
+export function footerLines(issues: Issue[]): string[] {
+  const missing = [...new Set(issues.filter((i) => i.missing).map(issueText))];
+  const lines = issues.filter((i) => !i.missing && boxless(i.path)).map(issueText);
+  return missing.length ? [...lines, t('pluginBuilderMissing', { items: missing.join(getLang() === 'zh' ? '、' : ', ') })] : lines;
+}
diff --git a/web/src/builder/steps.tsx b/web/src/builder/steps.tsx
new file mode 100644
index 0000000..c3490d3
--- /dev/null
+++ b/web/src/builder/steps.tsx
@@ -0,0 +1,54 @@
+import { ReactNode } from 'react';
+import { t } from '../i18n';
+import { onTap } from '../onTap';
+import { Basics, Fields, Talk, TalkNote, WithExamples } from './basics';
+import { Input, Label, Options } from './controls';
+import { editDraft, issueAt } from './edit';
+import { Step } from './flow';
+import { current } from './state';
+import { Builder } from './useBuilder';
+
+type P = { b: Builder };
+
+const Purposes = ({ b }: P) => (
+  <>
+    <h3>{t('pluginBuilderPurposeTitle')}</h3>
+    {b.info.purposes.map((p) => (
+      <button key={p.kind} type="button" className="option" onClick={onTap(() => b.dispatch({ type: 'choose', purpose: p }))}><b>{p.title}</b><small>{p.description}</small></button>
+    ))}
+  </>
+);
+
+const DailySetup = ({ b }: P) => (
+  <>
+    <Basics b={b} />
+    <Label>{t('pluginBuilderSourceTitle')}</Label>
+    {/* 自己写好的，点开插件能看到全部；AI 现写的没有可列的 */}
+    <Options name={t('pluginBuilderSourceTitle')} value={current(b.state).draft.daily === 'model' ? 'model' : 'pool'}
+      onChange={(v) => editDraft(b, { daily: v, page: v === 'pool' ? 'pool' : 'none' })}
+      options={[['pool', t('pluginBuilderSourceOwn'), t('pluginBuilderSourceOwnHint')], ['model', t('pluginBuilderSourceAi'), t('pluginBuilderSourceAiHint')]]} />
+  </>
+);
+
+const WriteSetup = ({ b }: P) => {
+  const { abilities } = current(b.state).draft, { prompt } = abilities[0];
+  return (
+    <WithExamples b={b}>
+      <Basics b={b} />
+      <Input label={t('pluginBuilderRequestLabel')} placeholder={t('pluginBuilderRequestHint')} value={prompt} rows={3} issue={issueAt(b, 'abilities.0.prompt')}
+        note={t('pluginBuilderRequestNote', { count: prompt.trim().length, max: b.info.limits.prompt })}
+        onChange={(v) => editDraft(b, { abilities: abilities.map((a, i) => (i ? a : { ...a, prompt: v })) })} />
+    </WithExamples>
+  );
+};
+
+const views: Partial<Record<Step, (p: P) => ReactNode>> = {
+  logSetup: ({ b }) => <WithExamples b={b}><Basics b={b} /><Fields b={b} /></WithExamples>,
+  logTalk: ({ b }) => <><h3>{t('pluginBuilderTalkTitle')}</h3><Talk b={b} index={0} label={t('pluginBuilderSaySave')} /><Talk b={b} index={1} label={t('pluginBuilderSayAsk')} /><TalkNote b={b} text={t('pluginBuilderTalkHint')} /></>,
+  dailySetup: DailySetup, writeSetup: WriteSetup,
+  inboxSetup: ({ b }) => <><Basics b={b} /><Talk b={b} index={0} label={t('pluginBuilderSayStore')} /><Talk b={b} index={1} label={t('pluginBuilderSayPlan')} /><TalkNote b={b} text={t('pluginBuilderInboxHint')} /></>,
+};
+export function StepView({ b }: P) {
+  const View = b.state.step === null ? Purposes : views[b.state.step];
+  return View && <View b={b} />;
+}
diff --git a/web/src/builder/useBuilder.ts b/web/src/builder/useBuilder.ts
new file mode 100644
index 0000000..e3199ed
--- /dev/null
+++ b/web/src/builder/useBuilder.ts
@@ -0,0 +1,91 @@
+import { useEffect, useReducer, useRef, useState } from 'react';
+import { api, ApiError } from '../api';
+import { PluginBlock } from '../plugins/types';
+import { useAction } from '../plugins/useAction';
+import { useMounted } from '../useMounted';
+import { BuilderInfo } from './draft';
+import { Act, current, isDirty, issuesNow, packageOf, reduce, State } from './state';
+import { dropDraft, keepDraft } from './tabDraft';
+
+// 后端按草稿生成的「建好以后是这样」，按用户会遇到的场合排好
+type Card = { title?: string; blocks: PluginBlock[] };
+export type Scene =
+  | { type: 'chat'; say?: string; reply: string; card: Card; ai: boolean; alsoAsk?: string } | { type: 'daily'; card: Card; ai: boolean }
+  | { type: 'remind'; schedule: string; text: string; answer?: string; reply?: string; card?: Card } | { type: 'page'; blocks: PluginBlock[] }
+  | { type: 'organize'; say?: string; list: string; agree: string; done: string; card?: Card };
+type Shown = { visit: number; scenes?: Scene[]; rejected?: { path: string; reason: string }[]; failure?: string };
+
+// 写给 AI 的要求：每天现写的那张，或者「帮我写东西」的那项
+const requestOf = (s: State) => {
+  const { daily, dailyPrompt, abilities } = current(s).draft;
+  return (daily === 'model' ? dailyPrompt : abilities.find((a) => a.action === 'ask_model')?.prompt ?? '').trim();
+};
+const reasons = (e: ApiError) => (e.issues ? { rejected: e.issues } : { failure: e.message });
+
+export function useBuilder(userId: string, info: BuilderInfo, begin: State, base: string) {
+  const [state, dispatch] = useReducer((s: State, act: Act) => reduce(s, act, info), begin);
+  const [shown, setShown] = useState<Shown>({ visit: -1 });
+  const [attempt, setAttempt] = useState(0);
+  const [trying, setTrying] = useState<string[]>([]); // 正在给哪几个例子试写
+  const { busy: saving, run, mine } = useAction();
+  const done = useRef(false); // 已经存好、删掉了，或者说了不要：离开时不用再问
+  const mounted = useMounted();
+  const { visit, step } = state;
+
+  const started = state.purpose !== null || state.pluginId !== null; // 还没选用途的不用留
+  useEffect(() => { if (started) keepDraft(userId, state, base); }, [started, userId, state, base]);
+  const forget = () => {
+    done.current = true;
+    dropDraft(userId, state.pluginId);
+  };
+
+  // 进到要画样子的那一步就取。「每天看一眼」画的是打开之后的样子，取不到就不画，不挡着往下走
+  useEffect(() => {
+    if (step !== 'result' && step !== 'logDaily') return;
+    let live = true;
+    const glance = step === 'logDaily';
+    api<{ scenes: Scene[] }>('/plugins/mine/preview', 'POST', packageOf(state, glance ? { daily: 'records_summary', remindOn: false } : {})).then(
+      ({ scenes }) => { if (live) setShown({ visit, scenes }); },
+      (e: ApiError) => { if (live && !glance) setShown({ visit, ...reasons(e) }); },
+    );
+    return () => { live = false; };
+  }, [visit, attempt]); // eslint-disable-line react-hooks/exhaustive-deps
+
+  // 存好以后一直算正在保存，等页面离开，免得再点一次又建一个。没存上的原因在 rejected、failure 里
+  const save = (onSaved: (id: string) => void, onFailed: () => void) => run(async (live) => {
+    setShown((x) => ({ visit: x.visit, scenes: x.scenes }));
+    const { pluginId } = state, body = packageOf(state);
+    try {
+      const id = pluginId ?? (await api<{ id: string }>('/plugins/mine', 'POST', body)).id;
+      if (pluginId) await api(`/plugins/mine/${encodeURIComponent(pluginId)}`, 'PUT', body);
+      forget();
+      if (live()) onSaved(id);
+      return true;
+    } catch (e) {
+      if (!live()) return;
+      setShown((x) => ({ ...x, ...reasons(e as ApiError) }));
+      onFailed();
+    }
+  });
+
+  const request = step === null ? '' : requestOf(state);
+  const tryWrite = async () => {
+    if (!mine()) return;
+    const { exampleId } = state, daily = current(state).draft.daily === 'model', material = current(state).material.trim();
+    setTrying((x) => [...x, exampleId]);
+    const result = await api<{ text: string }>('/plugins/mine/try', 'POST', { mode: daily ? 'daily' : 'write', prompt: request, ...(daily ? {} : { material }), language: state.lang })
+      .then(({ text }) => ({ text }), (e: Error) => ({ reason: e.message }));
+    if (!mounted.current) return;
+    dispatch({ type: 'tried', exampleId, prompt: request, material, ...result });
+    setTrying((x) => x.filter((id) => id !== exampleId));
+  };
+
+  const now = shown.visit === visit ? shown : { visit };
+  return {
+    info, state, dispatch, saving, save, forget, finished: () => done.current, request, tryWrite, ...now as Shown,
+    reload: () => { setShown({ visit: -1 }); setAttempt((n) => n + 1); },
+    trying: trying.includes(state.exampleId), canTry: request !== '' && request.length <= (info.limits.prompt ?? Infinity),
+    issues: issuesNow(state, info), dirty: isDirty(state),
+  };
+}
+export type Builder = ReturnType<typeof useBuilder>;
diff --git a/web/src/comeback.ts b/web/src/comeback.ts
index adefe35..2433d33 100644
--- a/web/src/comeback.ts
+++ b/web/src/comeback.ts
@@ -41,7 +41,7 @@ export function watchComeback(run: () => Promise<boolean>): () => void {
 }
 
 // value 变了才做；刚画出来的那次不做，页面自己会取
-export function useChanged(value: number, run: () => unknown) {
+export function useChanged(value: unknown, run: () => unknown) {
   const seen = useRef(value);
   const latest = useRef(run);
   useEffect(() => { latest.current = run; });
diff --git a/web/src/main.tsx b/web/src/main.tsx
index ac6ba16..bd7033a 100644
--- a/web/src/main.tsx
+++ b/web/src/main.tsx
@@ -1,9 +1,10 @@
 import { createRoot } from 'react-dom/client';
-import { BrowserRouter } from 'react-router-dom';
+import { createBrowserRouter, RouterProvider } from 'react-router-dom';
 import { App } from './App';
+import { Crashed } from './pages/Crashed';
 import './theme.css';
 
 // 以前版本把令牌存在本地，现在用登录服务的 Cookie
 for (const key of ['access', 'refresh', 'ownerAccess', 'ownerRefresh']) localStorage.removeItem(key);
 
-createRoot(document.getElementById('root')!).render(<BrowserRouter><App /></BrowserRouter>);
+createRoot(document.getElementById('root')!).render(<RouterProvider router={createBrowserRouter([{ path: '*', element: <App />, errorElement: <Crashed /> }])} />);
diff --git a/web/src/pages/Crashed.tsx b/web/src/pages/Crashed.tsx
new file mode 100644
index 0000000..322a03d
--- /dev/null
+++ b/web/src/pages/Crashed.tsx
@@ -0,0 +1,12 @@
+import { browser } from '../api';
+import { dropDrafts } from '../builder/tabDraft';
+import { t } from '../i18n';
+
+// 画页面时出了错：代替路由自带的英文报错页。没保存的插件内容可能就是原因，不留着，不然一打开又出错
+export function Crashed() {
+  const again = () => {
+    dropDrafts();
+    browser.go(location.pathname + location.search);
+  };
+  return <div className="page"><div className="plugins"><p className="error" role="alert">{t('errorGeneric')} <button onClick={again}>{t('retry')}</button></p></div></div>;
+}
diff --git a/web/src/pages/PluginBuilder.tsx b/web/src/pages/PluginBuilder.tsx
new file mode 100644
index 0000000..3adce97
--- /dev/null
+++ b/web/src/pages/PluginBuilder.tsx
@@ -0,0 +1,184 @@
+import { ReactNode, useLayoutEffect, useRef, useState } from 'react';
+import { useBlocker, useLocation, useNavigate, useParams } from 'react-router-dom';
+import { api, testMode } from '../api';
+import { BuilderInfo, readInfo } from '../builder/draft';
+import { footerLines } from '../builder/problems';
+import { atEntry, editing, progressOf, startNew, State } from '../builder/state';
+import { StepView } from '../builder/steps';
+import { dropDraft, keptDraft } from '../builder/tabDraft';
+import { Builder, useBuilder } from '../builder/useBuilder';
+import { useLoad } from '../calendar/useLoad';
+import { useChanged } from '../comeback';
+import { Dialog } from '../Dialog';
+import { t, useLang } from '../i18n';
+import { onTap } from '../onTap';
+import { PluginSummary } from '../plugins/types';
+import { useAction } from '../plugins/useAction';
+import { PageHeader } from './PageHeader';
+
+// 新建、编辑自己的插件
+type Stored = { package: unknown; needsFix: boolean; hasRecords: boolean };
+
+// 读不出来的插件，改不好就在这里删掉
+function RemoveBroken({ id, onRemoved }: { id: string; onRemoved: () => void }) {
+  const [asking, setAsking] = useState(false);
+  const { busy, error, run } = useAction();
+  const remove = () => run(async (live) => {
+    await api(`/plugins/mine/${encodeURIComponent(id)}`, 'DELETE');
+    if (live()) onRemoved();
+    return true;
+  });
+  return (
+    <>
+      <button type="button" className="error" onClick={() => setAsking(true)}>{t('remove')}</button>
+      {asking && (
+        <Dialog title={t('remove')} onClose={() => setAsking(false)}>
+          <p>{t('pluginDeleteConfirm')}</p>
+          {error && <p className="error" role="alert">{error}</p>}
+          <div className="actions">
+            <button type="button" onClick={() => setAsking(false)} autoFocus>{t('cancel')}</button>
+            <button type="button" className="error" disabled={busy} onClick={() => void remove()}>{t('remove')}</button>
+          </div>
+        </Dialog>
+      )}
+    </>
+  );
+}
+
+// 还差什么写在按钮上面
+function Footer({ b, onSave }: { b: Builder; onSave: () => void }) {
+  const { state, dispatch, issues, saving } = b, { step } = state;
+  return (
+    <div className="stepfoot">
+      {footerLines(issues).map((line) => <div key={line} className="error small">{line}</div>)}
+      <div className="row">
+        {step !== 'more' && !atEntry(state) &&
+          <button type="button" className="outlined" disabled={saving} onClick={onTap(() => dispatch({ type: 'back' }))}>{t('pluginBuilderPrev')}</button>}
+        {step === 'result'
+          ? <button type="button" className="primary" disabled={!b.scenes || saving} onClick={onTap(onSave)}>{t(saving ? 'pluginBuilderSaving' : 'pluginBuilderSave')}</button>
+          : <button type="button" className="primary" disabled={issues.length > 0} onClick={onTap(() => dispatch({ type: 'next' }))}>{t(step === 'more' ? 'pluginBuilderDone' : 'pluginBuilderNext')}</button>}
+      </div>
+    </div>
+  );
+}
+
+function Frame({ id, tail, children }: { id: string | null; tail?: ReactNode; children: ReactNode }) {
+  return (
+    <div className="page">
+      <PageHeader title={t(id === null ? 'pluginBuilderTitleNew' : 'pluginBuilderTitleEdit')} fallback="/plugins">{tail}</PageHeader>
+      <div className="plugins">{children}</div>
+    </div>
+  );
+}
+
+// begin、base 只看第一次的；info 会跟着界面语言换，已经在填的不受影响
+type FormProps = { userId: string; info: BuilderInfo; begin: State; base: string; needsFix: boolean; full: boolean };
+function Form({ userId, info, begin, base, needsFix, full }: FormProps) {
+  const b = useBuilder(userId, info, begin, base);
+  const { state, dispatch, saving } = b, { step, pluginId } = state;
+  const navigate = useNavigate();
+  const { key, pathname, state: from } = useLocation(); // from：列表是从哪个入口进来的，带回去
+  const box = useRef<HTMLDivElement>(null);
+  const toTop = () => { box.current?.scrollIntoView(); }; // 不能把它的返回值给 effect：新版 Chrome 里是 Promise
+  const [asTest] = useState(testMode.on); // 换了账户时整页会换掉，不拦
+  const entry = atEntry(state), progress = progressOf(state);
+
+  // 浏览器的后退等于「上一步」，在开头那一步才离开；改过、没保存的，离开前先问。正在保存时哪也不去
+  const [asking, setAsking] = useState(false); // 正在问要不要离开
+  const blocker = useBlocker(({ nextLocation, historyAction }) => {
+    if (b.finished() || nextLocation.pathname === pathname || testMode.on() !== asTest) return false;
+    if (saving) return true;
+    if (historyAction === 'POP' && !entry) { dispatch({ type: 'back' }); return true; }
+    setAsking(b.dirty);
+    if (!b.dirty) b.forget(); // 什么都没改就走：不留着，再来从头开始
+    return b.dirty;
+  });
+  const { state: blocked, reset } = blocker;
+  useLayoutEffect(() => { if (blocked === 'blocked' && !asking) reset!(); }, [blocked, asking, reset]);
+  const leave = () => {
+    b.forget();
+    blocker.proceed?.();
+  };
+
+  useLayoutEffect(toTop, [state.visit]); // 每换一步都从最上面看起
+
+  const detail = (id: string) => `/plugins/${encodeURIComponent(id)}`;
+  const back = () => {
+    if (saving) return;
+    if (!entry) return dispatch({ type: 'back' });
+    if (key !== 'default') navigate(-1);
+    else navigate(pluginId && !needsFix ? detail(pluginId) : '/plugins', { replace: true }); // 读不出来的插件没有详情页
+  };
+  const save = () => void b.save((id) => {
+    // 编辑是从详情页或列表进来的，回去；没有上一页、或者是新建的，换成它的详情页，后退不会回到填好的表单
+    if (pluginId && key !== 'default') navigate(-1);
+    else navigate(detail(id), { replace: true, state: from });
+  }, toTop); // 没存上：原因写在最上面
+  const removed = () => {
+    b.forget();
+    navigate('/plugins', { replace: true, state: from });
+  };
+  // 建满了一进来就说，免得填完了才知道存不了；已经在填的不打断
+  if (full && pluginId === null && state.purpose === null) return <Frame id={null}><p>{t('pluginBuilderFull', { max: info.limits.plugins })}</p></Frame>;
+  const title = step === null ? t('pluginBuilderTitleNew') : step === 'result' ? t('pluginBuilderResultTitle') : step === 'more' ? t('pluginBuilderMore') : state.purpose!.title;
+  return (
+    <div className="page builderpage" ref={box}>
+      <PageHeader title={title} onBack={back}>
+        <span className="weak">{step === null ? t('pluginBuilderFirstStep') : progress?.join('/')}</span>
+        {needsFix && pluginId && <RemoveBroken id={pluginId} onRemoved={removed} />}
+      </PageHeader>
+      <div className="steps" aria-hidden><i style={{ width: `${step === null ? 8 : progress ? (progress[0] / progress[1]) * 100 : 100}%` }} /></div>
+      {/* 换一步就重新画：展开过的收起来 */}
+      <div className="builder" key={state.visit}><StepView b={b} /></div>
+      {step !== null && <Footer b={b} onSave={save} />}
+      {asking && (
+        <Dialog title={t('leaveTitle')} onClose={() => setAsking(false)}>
+          <p>{t('leaveBody')}</p>
+          <div className="actions">
+            <button type="button" onClick={() => setAsking(false)} autoFocus>{t('leaveStay')}</button>
+            <button type="button" className="error" onClick={leave}>{t('leaveGo')}</button>
+          </div>
+        </Dialog>
+      )}
+    </div>
+  );
+}
+
+function Load({ userId, id }: { userId: string; id: string | null }) {
+  const lang = useLang();
+  const info = useLoad<unknown>('/plugins/builder');
+  const stored = useLoad<Stored>(id === null ? null : `/plugins/mine/${encodeURIComponent(id)}`);
+  const all = useLoad<PluginSummary[]>(id === null ? '/plugins' : null);
+  const navigate = useNavigate();
+  const { state: from } = useLocation();
+  useChanged(lang, info.reload); // 换了界面语言，用途和例子的文字重新取；取到的那一刻是什么语言，就是什么语言的
+  const [known, setKnown] = useState<{ json: unknown; read: BuilderInfo }>();
+  if (info.data !== undefined && info.data !== known?.json) setKnown({ json: info.data, read: readInfo(info.data, lang) });
+  const read = known?.read;
+  const [begun, setBegun] = useState<{ begin: State; base: string }>();
+  if (!begun && read?.canCreate && (id === null || stored.data)) {
+    const base = id === null ? '' : JSON.stringify(stored.data);
+    // 读不出来的旧插件，后端认不出原来有哪几项，不锁；这里也不锁，才改得好
+    const begin = keptDraft(userId, id, base) ?? (id === null ? startNew(lang) : editing(id, stored.data!.package, stored.data!.hasRecords && !stored.data!.needsFix, lang, read));
+    setBegun({ begin, base });
+  }
+  if (read && begun) {
+    const mine = all.data?.filter((p) => p.mine).length ?? 0;
+    return <Form userId={userId} info={read} {...begun} needsFix={stored.data?.needsFix ?? false} full={mine >= (read.limits.plugins ?? Infinity)} />;
+  }
+  if (read && !read.canCreate) return <Frame id={id}><p>{t('pluginBuilderCantCreate')}</p></Frame>;
+  const failed = [info, stored].find((x) => x.error);
+  if (!failed) return <Frame id={id}><p className="weak">{t('loading')}</p></Frame>;
+  const removed = () => {
+    dropDraft(userId, id);
+    navigate('/plugins', { replace: true, state: from });
+  };
+  // 取不到这个插件的，也可能是内容坏了：留一个删除
+  const tail = id !== null && failed === stored && stored.status !== 404 && <RemoveBroken id={id} onRemoved={removed} />;
+  return <Frame id={id} tail={tail}><p className="error">{failed.error} <button onClick={() => void failed.reload()}>{t('retry')}</button></p></Frame>;
+}
+
+export function PluginBuilder({ userId }: { userId: string }) {
+  const { id = null } = useParams();
+  return <Load key={`${id}:${userId}`} userId={userId} id={id} />;
+}
diff --git a/web/src/theme.css b/web/src/theme.css
index d681125..b799ad8 100644
--- a/web/src/theme.css
+++ b/web/src/theme.css
@@ -35,7 +35,7 @@ select{font:inherit;color:var(--text2);background:var(--background);border:0;cur
 .grower textarea{resize:none;border-radius:20px;max-height:116px;scrollbar-width:none} /* 滚动条占了宽度，折行就和垫着的那一份对不上 */
 .grower::after{content:attr(data-text) " ";visibility:hidden;overflow:hidden;white-space:pre-wrap;overflow-wrap:anywhere;padding:12px;border:1px solid}
 /* 触屏上字小于 16 像素时，iPhone 一点输入框就把整页放大，「发送」跑到屏幕外，键盘收起来也不恢复 */
-@media (pointer:coarse){input,textarea,select,.grower{font-size:16px}.grower,.grower textarea{max-height:122px}}
+@media (pointer:coarse){input,textarea,select,select.chip,.grower{font-size:16px}.grower,.grower textarea{max-height:122px}}
 .banner{background:var(--warning-soft);padding:8px 16px;font-size:13px}
 /* 测试模式：横条占掉顶部，页面用剩下的高度 */
 .testmode{height:100dvh;display:flex;flex-direction:column}
@@ -144,6 +144,34 @@ a[aria-disabled=true]{opacity:.5;cursor:default}
 .periods{padding:4px 16px}.periods.list li{display:block;padding:10px 0}.periods.list li+li{border:0}
 .periods .row{flex-wrap:wrap;gap:0 8px} /* 窄屏加大字号放不下时，数字折到下一行 */
 .periods b{display:inline-block;min-width:44px;margin:0 0 0 8px;color:var(--text);font-size:15px;text-align:right}
+/* 新建、编辑插件 */
+.builderpage{min-height:100dvh;display:flex;flex-direction:column}.testmode .builderpage{min-height:0}
+.steps{flex:none;height:4px;background:var(--primary-soft)}.steps i{display:block;height:100%;background:var(--primary)}
+.builder{flex:1;display:flex;flex-direction:column;gap:12px;padding:16px;overflow-wrap:anywhere}.builder .card,.builder p{margin:0}.builder h3{margin:0;font-size:20px;line-height:1.3}
+.builder b,.stepfoot b{font-weight:600}.builder .grow>.intro,.builder .grow>.weak{display:block}.col,.field{display:flex;flex-direction:column;gap:8px}.field{gap:6px;min-width:0}.row>.field,.unit>.field{flex:1}.top{align-items:flex-start}.small{font-size:13px}
+.lab{font-size:13px;font-weight:600;color:var(--text2)}.link{align-self:center;padding:4px 0;color:var(--primary);font-size:13px;font-weight:600}.link.add{align-self:flex-start;min-height:32px}.chips>.link.add{align-self:center}
+/* 底下的按钮贴着屏幕底，内容在上面滚 */
+.stepfoot{position:sticky;bottom:0;display:flex;flex-direction:column;gap:8px;padding:12px 16px;border-top:1px solid var(--border);background:var(--background)}
+.stepfoot .row>button{flex:1;min-height:48px;padding:10px 16px}
+/* 输入框：字数在框里靠右 */
+.inp{display:flex;align-items:center;gap:8px;padding:0 12px;border:1px solid var(--border);border-radius:12px;background:var(--card)}
+.inp:focus-within{outline:2px solid var(--primary);outline-offset:-1px}.inp.bad{border-color:var(--danger)}.inp>.weak{flex:none}
+.inp input,.inp textarea{padding:11px 0;border:0;border-radius:0;background:none;outline:0}
+.grower.tall,.grower.tall textarea{max-height:240px}.grower.tall textarea{border-radius:0}.grower.tall::after{padding:11px 0;border:0}
+/* 选一个：看得见的是整块，圆点藏起来；键盘移到它时整块有框 */
+.chips{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
+.chip{padding:5px 12px;border:1px solid var(--border);border-radius:999px;background:var(--card);color:var(--text2);font-size:13px;cursor:pointer}
+.option{display:block;width:100%;padding:12px 16px;border:1px solid var(--border);border-radius:12px;background:var(--card);color:var(--text);text-align:left;cursor:pointer}.option small{display:block;font-size:13px;color:var(--text2)}
+.chip>input,.option>input{position:absolute;width:1px;height:1px;margin:0;padding:0;opacity:0;pointer-events:none}
+.chip:has(:checked),.option:has(:checked){border-color:var(--primary);background:var(--primary-soft)}.chip:has(:checked){color:var(--primary);font-weight:600}
+.chip:has(:focus-visible),.option:has(:focus-visible){outline:2px solid var(--primary);outline-offset:2px}select.chip:disabled{opacity:.5;cursor:default}
+.dot{appearance:none;width:32px;height:32px;margin:0;padding:0;border:3px solid var(--background);border-radius:50%;background:currentColor;cursor:pointer}.dot:checked{outline:2px solid currentColor}
+.dot:focus-visible{outline:3px solid var(--primary)}
+input[type=checkbox].switch{appearance:none;flex:none;position:relative;width:44px;height:26px;margin:0;padding:0;border:0;border-radius:999px;background:var(--border);cursor:pointer}
+.switch::after{content:"";position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:#FFF;transition:left .15s}input.switch.switch:checked{background:var(--primary)}.switch:checked::after{left:21px}
+.switch:focus-visible{outline:2px solid var(--primary);outline-offset:2px}
+.fieldrow{min-height:48px;padding:4px 12px}.fieldrow>button{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0 8px;padding:6px 0;color:var(--text);text-align:left}.fieldrow>button>.grow{flex:1 0 auto;max-width:100%}
+.remove{flex:none;width:40px;height:40px;padding:0;color:var(--weak);font-size:18px}.unit{flex:0 1 150px;display:flex}.time{gap:0}.time input{width:auto;padding:8px 10px}
 /* 插件积木：插件页和聊天卡片共用，积木之间的间距由外层定 */
 .outlined{flex:none;min-height:44px;padding:4px 16px;border:1px solid var(--border);border-radius:12px;background:var(--card);font-weight:600}
 .entry{display:flex;flex-direction:column;gap:8px}.entry textarea{min-height:72px;max-height:50dvh;resize:vertical;field-sizing:content}
```

- [ ] **步骤 4：全部通过**

运行（三条可以同时跑）：`cd web && ./node_modules/.bin/vitest run`、`./node_modules/.bin/tsc -b --noEmit`、`./node_modules/.bin/oxlint`

预期：686 条通过；类型检查和 lint 没有任何输出。

- [ ] **步骤 5：勾上 `tasks.md` 的对应项，提交**

```bash
git commit -m "网页：新建、编辑插件的外框，后退当上一步，离开前先问"
```

### Task 6：每天看一眼、提醒、写内容、试写（tasks.md 2.3、2.4）

**文件：**
- 新建：`web/src/builder/remind.tsx`
- 修改：`web/src/builder/controls.tsx`
- 修改：`web/src/builder/steps.tsx`
- 修改：`web/src/buildersteps.test.tsx`
- 修改：`web/src/plugins/Blocks.tsx`
- 修改：`web/src/plugins/Chart.tsx`
- 修改：`web/src/theme.css`

**接口：**
- 用到：Task 5 的 `Builder` 和小控件。
- 产出：`remind.tsx` 的 `LogRemind`、`RemindSetup`、`RemindTime`、`MoreRemind`、`Push`；`controls.tsx` 多一个 `CardView`；`Blocks`、`Chart` 多一个可选的 `plain`（只给看样子，不放「复制」）。

- [ ] **步骤 1：放测试**

```diff
diff --git a/web/src/buildersteps.test.tsx b/web/src/buildersteps.test.tsx
index 5c65274..b7c42ce 100644
--- a/web/src/buildersteps.test.tsx
+++ b/web/src/buildersteps.test.tsx
@@ -1,9 +1,11 @@
 // 新建、编辑插件里每一步的界面：照手机 plugin_builder_page_test.dart 的分组和用例
-import { afterEach, beforeEach, describe, expect, it } from 'vitest';
+import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
 import { act, cleanup, fireEvent, screen } from '@testing-library/react';
-import { builderJson } from './builder/fixtures';
-import { browserBack, button, choice, click, field, flush, goTo, json, next, open, sent, server, setUp, start, tearDown, text, title, type, plugin } from './builder/testPage';
+import { builderJson, scenesJson } from './builder/fixtures';
+import { browserBack, button, choice, click, field, flush, goTo, json, next, open, path, sent, server, setUp, start, tearDown, text, title, type, plugin } from './builder/testPage';
 import { setLang } from './i18n';
+import { inTest } from './testSession';
+
 beforeEach(setUp);
 afterEach(tearDown);
 
@@ -12,11 +14,21 @@ const head = () => document.querySelector('header')!.textContent!; // 第几步
 const query = (name: string | RegExp) => screen.queryByRole('button', { name });
 const box = (name: string, i = 0) => screen.getAllByRole('textbox', { name })[i] as HTMLTextAreaElement;
 const select = (name: string | RegExp, i = 0) => screen.getAllByRole('combobox', { name })[i] as HTMLSelectElement;
+const tick = (name: string) => screen.getByRole('checkbox', { name }) as HTMLInputElement;
+const toggle = () => screen.getByRole('switch') as HTMLInputElement;
 const removes = () => screen.getAllByRole('button', { name: '删除' });
 const nextOn = () => !button('下一步').disabled;
 const pick = async (el: Element, value: string) => { await act(async () => { fireEvent.change(el, { target: { value } }); }); await flush(); };
 const preview = () => sent('POST', '/api/plugins/mine/preview').at(-1);
+const push = () => document.querySelector('.push'); // 通知的样子没有别的认法
 const glyph = () => document.querySelector('.builder .picon')!.textContent;
+const times = () => Array.from(document.querySelectorAll<HTMLInputElement>('input[type="time"]'), (x) => x.value);
+const setTime = async (i: number, value: string) => {
+  const el = document.querySelectorAll('input[type="time"]')[i];
+  await type(el, value);
+  await act(async () => { fireEvent.blur(el); });
+};
+const nexts = async (n: number) => { for (let i = 0; i < n; i++) await next(); };
 const toResult = async () => { while (query('下一步')) await next(); };
 // 先不回，等用例说回什么
 const held = () => {
@@ -25,7 +37,12 @@ const held = () => {
 };
 const answerAt = (at: string, reply: () => Response | Promise<Response>) => { server.answer = (_, url) => (url === at ? reply() : undefined); };
 const full = () => Array.from({ length: 20 }, (_, i) => plugin(`u-${i}`));
-const FULL = '最多建 20 个插件，先删掉一个再来';describe('第一步选用途', () => {
+const FULL = '最多建 20 个插件，先删掉一个再来';
+const TRY = '/api/plugins/mine/try', SAVE = '/api/plugins/mine', PREVIEW = '/api/plugins/mine/preview';
+const PHONE = '到点是手机上的 App 响，网页不响。保存以后，手机下次打开 App 就排上';
+const CAUTION = '有些手机的省电设置会拦掉提醒，漏了会出事的别靠它，比如吃药';
+
+describe('第一步选用途', () => {
   it('问"你想让它帮你做什么？"，每类一张卡，写明名字和用起来的样子，没有"下一步"', async () => {
     await open('/plugins/new');
     expect(text()).toContain('你想让它帮你做什么？');
@@ -359,3 +376,426 @@ describe('记东西：第 2 步', () => {
   });
 });
 
+describe('记东西：第 3、4 步', () => {
+  it('两句话清空了：写还差什么；改名字、改要记的，没碰过的那句跟着变', async () => {
+    await start(LOG);
+    await click(choice('自己定'));
+    await type(field('名字'), '跑步');
+    await type(box('每次记什么'), '公里数');
+    await next();
+    expect([field('记的时候').value, field('问的时候').value]).toEqual(['记一下公里数', '最近跑步怎么样']);
+    expect(text()).toContain('替你写好了，改成你平时的说法就行。说类似的话它也听得懂');
+    await type(field('问的时候'), '');
+    expect(screen.getByText('还差：写一句你会怎么说')).toBeTruthy();
+    expect(nextOn()).toBe(false);
+    await click(button('上一步'));
+    await type(field('名字'), '夜跑');
+    await next();
+    expect([field('问的时候').value, field('记的时候').value]).toEqual(['', '记一下公里数']); // 清空过的不再自动写
+  });
+  it('每天看一眼：画的是后端按草稿算出来的样子；关掉就不画了', async () => {
+    server.scenes = [{ type: 'daily', ai: false, card: { title: '喝水记录', blocks: [{ type: 'text', text: '昨天 6 杯，这周一共 12 杯' }] } }];
+    await start(LOG);
+    await nexts(2);
+    expect(text()).toContain('每天要不要看一眼？');
+    expect(text()).toContain('昨天 6 杯，这周一共 12 杯');
+    await click(toggle());
+    expect(text()).not.toContain('昨天 6 杯，这周一共 12 杯');
+    expect(nextOn()).toBe(true);
+  });
+  it('每天看一眼：样子取不到就不画，不挡着往下走', async () => {
+    answerAt(PREVIEW, () => json({ message: '服务器开小差了' }, 500));
+    await start(LOG);
+    await nexts(2);
+    expect(text()).toContain('每天要不要看一眼？');
+    expect(text()).not.toContain('服务器开小差了');
+    expect(nextOn()).toBe(true);
+  });
+});
+
+describe('记东西：第 5 步，要不要到点提醒', () => {
+  const at5 = async (example = '体重') => {
+    await start(LOG);
+    await click(choice(example));
+    await nexts(3);
+    expect(head()).toContain('5/6');
+  };
+  const turnedOn = async () => { await at5(); await click(toggle()); };
+  const ADD = '＋ 再加一个时间';
+
+  it('默认关着，不挡着往下走', async () => {
+    await at5();
+    expect(text()).toContain('要不要到点提醒你？');
+    expect(text()).toContain('不想要就关着，建好以后也能再加');
+    expect(text()).not.toContain('几点');
+    await next();
+    expect(preview().remind).toBeUndefined();
+  });
+  it('Scenario 给体重开提醒：每天 21:00 和问话都填好，下面画出通知，写明网页不响', async () => {
+    await turnedOn();
+    expect(times()).toEqual(['21:00']);
+    expect(field('到时候说').value).toBe('今天体重多少？');
+    expect(screen.getByText('7/100')).toBeTruthy();
+    for (const part of ['21:00', '体重记录', '今天体重多少？', '现在']) expect(push()!.textContent).toContain(part);
+    expect(screen.getByText(PHONE)).toBeTruthy();
+    expect(screen.getByText(CAUTION)).toBeTruthy();
+    await next();
+    expect(preview().remind).toEqual({ times: ['21:00'], days: [1, 2, 3, 4, 5, 6, 7], text: '今天体重多少？' });
+  });
+  it('Scenario 不申请通知权限：在网页上打开提醒，浏览器不弹窗', async () => {
+    const ask = vi.fn();
+    vi.stubGlobal('Notification', { permission: 'default', requestPermission: ask });
+    await turnedOn();
+    await next();
+    await click(button('保存'));
+    expect(sent('POST', SAVE)).toHaveLength(1);
+    expect(ask).not.toHaveBeenCalled();
+  });
+  it('例子自带提醒的打开时就开着：下班三问 17:30，写明网页不响', async () => {
+    await at5('下班三问');
+    expect(toggle().checked).toBe(true);
+    expect(times()).toEqual(['17:30']);
+    expect(push()!.textContent).toContain('17:30');
+    expect(screen.getByText(PHONE)).toBeTruthy();
+  });
+  it('提醒没填完就退回上一步：每天看一眼的样子照样画，不带没填完的提醒', async () => {
+    await at5('喝水'); // 体重的例子没开「每天看一眼」
+    await click(toggle());
+    await type(field('到时候说'), '');
+    expect(screen.getByText('还差：写一句到时候说什么')).toBeTruthy();
+    await click(button('上一步'));
+    expect(text()).toContain('昨天 6 杯，这周一共 18 杯');
+    expect(preview().remind).toBeUndefined();
+  });
+  it('加时间、改时间、去掉时间：离开框才按先后排，一样的不重复，最多 6 个；一个都没有时还差一个时间', async () => {
+    await turnedOn();
+    await click(button(ADD));
+    expect(times()).toEqual(['09:00', '21:00']); // 从 09:00 往后找没用过的整点
+    const last = document.querySelectorAll('input[type="time"]')[1];
+    await type(last, '08:05');
+    expect(times()).toEqual(['09:00', '08:05']);
+    await act(async () => { fireEvent.blur(last); });
+    expect(times()).toEqual(['08:05', '09:00']);
+    expect(push()!.textContent).toMatch(/^08:05/); // 通知上的钟是最早的那个
+    await setTime(1, '08:05');
+    expect(times()).toEqual(['08:05']);
+    for (let i = 0; i < 5; i++) await click(button(ADD));
+    expect(times()).toEqual(['08:05', '09:00', '10:00', '11:00', '12:00', '13:00']);
+    expect(query(ADD)).toBeNull();
+    while (times().length) await click(removes()[0]);
+    expect(screen.getByText('还差：加一个时间')).toBeTruthy();
+    expect(nextOn()).toBe(false);
+    expect(push()).toBeNull();
+  });
+  it('哪几天：每天、工作日，或者自己选；一天都没选时还差哪几天', async () => {
+    await turnedOn();
+    expect(screen.queryByRole('checkbox', { name: '一' })).toBeNull();
+    await click(choice('工作日'));
+    await click(choice('自己选'));
+    expect(screen.getAllByRole('checkbox')).toHaveLength(7);
+    await click(tick('六'));
+    await next();
+    expect(preview().remind.days).toEqual([1, 2, 3, 4, 5, 6]);
+    await click(button('上一步'));
+    expect(screen.getAllByRole('checkbox')).toHaveLength(7); // 不是每天也不是工作日，回来还是自己选
+    for (const day of ['一', '二', '三', '四', '五', '六']) await click(tick(day));
+    expect(screen.getByText('还差：选一下哪几天')).toBeTruthy();
+    expect(nextOn()).toBe(false);
+  });
+  it('通知的样子跟着写的话变，几行都画出来；太长当场说', async () => {
+    await turnedOn();
+    await type(field('到时候说'), '称了吗？\n多少？');
+    expect(push()!.textContent).toContain('称了吗？\n多少？');
+    await type(field('到时候说'), '字'.repeat(101));
+    expect(screen.getByText('最多 100 个字')).toBeTruthy();
+    await type(field('到时候说'), '');
+    expect(screen.getByText('还差：写一句到时候说什么')).toBeTruthy();
+  });
+  it('测试账户里：写明不发通知', async () => {
+    inTest();
+    await turnedOn();
+    expect(screen.getByText('测试账户不发通知')).toBeTruthy();
+    expect(text()).not.toContain(PHONE);
+  });
+  it('编辑早就建好的体重插件：打开提醒，问话也填好', async () => {
+    const weightExample = (builderJson.zh.purposes as { examples: { id: string; draft: Record<string, unknown> }[] }[])[0].examples.find((e) => e.id === 'weight')!;
+    server.stored['u-1'] = { package: { version: 1, language: 'zh', ...weightExample.draft }, hasRecords: true };
+    await open('/plugins/u-1/edit');
+    await nexts(3);
+    await click(toggle());
+    expect(field('到时候说').value).toBe('今天体重多少？');
+    await next();
+    expect(preview().remind.times).toEqual(['21:00']);
+  });
+});
+
+describe('每天给我一条', () => {
+  const OWN = /^我自己写好一批/, AI = /^让 AI 每天现写/;
+  const lines = () => field('把内容写进来');
+  const request = () => field('你想让它写什么？');
+
+  it('第 2 步：名字、内容从哪来二选一，写明扣不扣点；只有一个例子，不显示例子那一排', async () => {
+    await start(DAILY);
+    expect(field('名字').value).toBe('每日一句');
+    expect(text()).toContain('每天出一条，出完从头再来。不扣点');
+    expect(text()).toContain('你说清楚要什么，它每天写一条新的。每天约 1 点');
+    expect(text()).not.toContain('点一个现成的，改改就行');
+  });
+  it('自己写好一批：一行一条，写了几条就说够几天；空行不算；能选打乱', async () => {
+    await start(DAILY);
+    await next();
+    expect(text()).toContain('把内容写进来');
+    await type(lines(), '先完成，再完美\n\n  今天也要记得喝水  \n难的事，拆小一点就不难了\n');
+    expect(screen.getByText('一行一条。写了 3 条，够 3 天')).toBeTruthy();
+    expect(nextOn()).toBe(true);
+    await click(choice('打乱'));
+    await next();
+    expect(head()).toContain('4/4');
+    await click(button('上一步'));
+    expect(choice('打乱').checked).toBe(true);
+    expect(lines().value).toContain('今天也要记得喝水');
+  });
+  it('两种来源来回切：两边写过的都还在，发给后端的只有现在这一种', async () => {
+    await start(DAILY);
+    await next();
+    await type(lines(), '先完成，再完美');
+    await click(button('上一步'));
+    await click(choice(AI));
+    await next();
+    await type(request(), '写一句打气的话');
+    await next();
+    expect([preview().daily, preview().page]).toEqual([{ source: 'model', prompt: '写一句打气的话' }, undefined]);
+    await click(button('上一步'));
+    await click(button('上一步'));
+    await click(choice(OWN));
+    await next();
+    expect(lines().value).toBe('先完成，再完美');
+    await next();
+    expect([preview().daily, preview().page]).toEqual([{ source: 'pool', pool: ['先完成，再完美'], order: 'sequential' }, { show: 'pool' }]);
+  });
+  it('某一条太长当场说是第几条', async () => {
+    await start(DAILY);
+    await next();
+    await type(lines(), `第一条\n${'长'.repeat(201)}`);
+    expect(screen.getByText('第 2 条太长了，最多 200 个字')).toBeTruthy();
+    expect(nextOn()).toBe(false);
+  });
+  it('Scenario 没填就点不了下一步：让 AI 每天现写，没写要求时写着还差一句要求', async () => {
+    await start(DAILY);
+    await click(choice(AI));
+    expect(text()).toContain('每天由 AI 写一条'); // 简介跟着换
+    await next();
+    expect(text()).toContain('你想让它写什么？');
+    expect(screen.getByText('还差：写一句要求')).toBeTruthy();
+    expect(nextOn()).toBe(false);
+    await type(request(), '写一句打气的话');
+    expect(screen.getByText('7/500，每天按这个写，不和前几天重复')).toBeTruthy();
+    expect(nextOn()).toBe(true);
+  });
+});
+
+describe('帮我写东西', () => {
+  const REPORT = '写成三段：本周完成、遇到的问题、下周计划。语气正式，300 字以内。';
+
+  it('例子填好名字和要求；字数写在下面', async () => {
+    await start(WRITE);
+    expect([field('名字').value, field('你的要求').value]).toEqual(['周报助手', REPORT]);
+    expect(screen.getByText('34/500，以后每次都按这个写')).toBeTruthy();
+  });
+  it('Scenario 切换例子不丢内容', async () => {
+    await start(WRITE);
+    await type(field('你的要求'), '写成两段');
+    await click(choice('翻译'));
+    expect(field('你的要求').value).toMatch(/^把我给的内容翻译成英文/);
+    await click(choice('周报'));
+    expect(field('你的要求').value).toBe('写成两段');
+  });
+  it('自己写：名字和要求都空着，写了才能下一步', async () => {
+    await start(WRITE);
+    await click(choice('自己写'));
+    expect(screen.getByText('还差：写一下名字、写一句要求')).toBeTruthy();
+    await type(field('名字'), '起标题');
+    await type(field('你的要求'), '起三个标题');
+    await next();
+    expect(screen.getByText('还差：写一句你会怎么说')).toBeTruthy();
+  });
+});
+
+describe('试写一次', () => {
+  const REPORT = '本周完成：登录页改版，修复 2 个缺陷。';
+  const TRY_BUTTON = '试写一次（约 1 点）';
+  const FAILED = '这次没写出来，没有扣点。稍后再试';
+  const NO_CREDIT = '点数不够，充值后才能让 AI 写';
+  const material = () => field('先试一次？（可以跳过）');
+  const atTry = async (reply = () => json({ text: REPORT }) as Response | Promise<Response>) => {
+    answerAt(TRY, reply);
+    await start(WRITE);
+    await next();
+  };
+  const tryIt = () => click(button(TRY_BUTTON));
+  const changeRequest = async (value: string) => {
+    await click(button('上一步'));
+    await type(field('你的要求'), value);
+    await next();
+  };
+
+  it('Scenario 试写成功：要求和给的内容都带上，结果显示在下面，不满意可以回去改', async () => {
+    await atTry();
+    expect(text()).toContain('先试一次？（可以跳过）');
+    expect(material().value).toMatch(/^改了登录页/);
+    await tryIt();
+    expect(sent('POST', TRY)).toEqual([{ mode: 'write', prompt: '写成三段：本周完成、遇到的问题、下周计划。语气正式，300 字以内。',
+      material: '改了登录页，修了两个 bug，和产品对了下周需求', language: 'zh' }]);
+    expect(text()).toContain(REPORT);
+    expect(text()).toContain('不满意就回上一步改要求，再试一次');
+  });
+  it('写的时候按钮不能点；写好了又能点', async () => {
+    const wait = held();
+    await atTry(() => wait.reply);
+    await tryIt();
+    expect(button('正在写…').disabled).toBe(true);
+    await wait.done(json({ text: REPORT }));
+    expect(button(TRY_BUTTON).disabled).toBe(false);
+  });
+  it('要求改了之后，旧的结果不再显示；改回来又有', async () => {
+    await atTry();
+    await tryIt();
+    await changeRequest('写成两段');
+    expect(text()).not.toContain(REPORT);
+    await changeRequest('写成三段：本周完成、遇到的问题、下周计划。语气正式，300 字以内。');
+    expect(text()).toContain(REPORT);
+  });
+  it('Scenario 试写时点数不够：说明点数不够，还能继续下一步', async () => {
+    await atTry(() => json({ message: NO_CREDIT, code: 'INSUFFICIENT_CREDITS' }, 402));
+    await tryIt();
+    expect(screen.getByRole('alert').textContent).toBe(NO_CREDIT);
+    expect(nextOn()).toBe(true);
+  });
+  it('Scenario 试写失败不扣点：说明这次没写出来、没有扣点', async () => {
+    await atTry(() => json({ message: FAILED }, 502));
+    await tryIt();
+    expect(screen.getByRole('alert').textContent).toBe(FAILED);
+  });
+  it('连着点两下只写一次；写的时候换到别的例子，没写出来的原因还在原来那个例子下面，再试就没了', async () => {
+    const wait = held();
+    await atTry(() => wait.reply);
+    const go = button(TRY_BUTTON);
+    fireEvent.click(go, { detail: 1 });
+    fireEvent.click(go, { detail: 2 });
+    await flush();
+    await click(button('上一步'));
+    await click(choice('翻译'));
+    await next();
+    expect(button(TRY_BUTTON).disabled).toBe(false); // 这个例子没在写
+    await wait.done(json({ message: FAILED }, 502));
+    expect(sent('POST', TRY)).toHaveLength(1);
+    expect(text()).not.toContain(FAILED);
+    await click(button('上一步'));
+    await click(choice('周报'));
+    await next();
+    expect(text()).toContain(FAILED);
+    answerAt(TRY, () => json({ text: REPORT }));
+    await tryIt();
+    expect(text()).not.toContain(FAILED);
+    expect(text()).toContain(REPORT);
+  });
+  it('没写出来之后改了要求：上次的原因不再显示', async () => {
+    await atTry(() => json({ message: NO_CREDIT, code: 'INSUFFICIENT_CREDITS' }, 402));
+    await tryIt();
+    await changeRequest('写成两段');
+    expect(text()).not.toContain(NO_CREDIT);
+  });
+  it('还在写就离开这一页：结果回来不出错，也不把人拉回来', async () => {
+    const errors = vi.spyOn(console, 'error');
+    const wait = held();
+    await atTry(() => wait.reply);
+    await tryIt();
+    for (let i = 0; i < 3; i++) await browserBack();
+    expect(path()).toBe('/plugins');
+    await wait.done(json({ text: REPORT }));
+    expect(path()).toBe('/plugins');
+    expect(errors).not.toHaveBeenCalled();
+    errors.mockRestore();
+  });
+  it('每天现写的也能试：不带材料', async () => {
+    answerAt(TRY, () => json({ text: '先挑最小的那件。' }));
+    await start(DAILY);
+    await click(choice(/^让 AI 每天现写/));
+    await next();
+    expect(button(TRY_BUTTON).disabled).toBe(true); // 还没写要求
+    await type(field('你想让它写什么？'), '写一句打气的话');
+    await tryIt();
+    expect(sent('POST', TRY)).toEqual([{ mode: 'daily', prompt: '写一句打气的话', language: 'zh' }]);
+    expect(text()).toContain('先挑最小的那件。');
+    expect(screen.queryByRole('textbox', { name: '先试一次？（可以跳过）' })).toBeNull();
+  });
+});
+
+describe('先存着，回头再安排', () => {
+  const said = () => [field('想到一件事时，说').value, field('想安排时，说').value];
+
+  it('第 2 步：名字、想到一件事时怎么说、想安排时怎么说，都写好了', async () => {
+    await start(INBOX);
+    expect(field('名字').value).toBe('收集箱');
+    expect(said()).toEqual(['先记下来：周五前交报销单', '把收集箱整理一下']);
+    expect(text()).toContain('都替你写好了，不想改就直接下一步');
+    expect(text()).toContain('先存着，有空再安排');
+    await next();
+    expect(head()).toContain('3/3');
+  });
+  it('清空一句：当场说还差什么；改成自己的说法就能往下走', async () => {
+    await start(INBOX);
+    await type(field('想安排时，说'), '');
+    expect(screen.getByText('还差：写一句你会怎么说')).toBeTruthy();
+    expect(nextOn()).toBe(false);
+    await type(field('想安排时，说'), '帮我理一理');
+    expect(nextOn()).toBe(true);
+    expect(said()[0]).toBe('先记下来：周五前交报销单');
+  });
+});
+
+describe('到点叫我', () => {
+  beforeEach(() => { server.scenes = scenesJson.remind; });
+
+  it('Scenario 只叫一声：点"起来走走"一路点到保存，工作日 10:00 和 15:00 响，没有别的能力', async () => {
+    await start(REMIND);
+    expect([field('名字').value, field('到时候说').value]).toEqual(['起来走走', '坐了好久，起来走走']);
+    await next();
+    expect(text()).toContain('什么时候叫你？');
+    expect(times()).toEqual(['10:00', '15:00']);
+    expect(push()!.textContent).toContain('坐了好久，起来走走');
+    await next();
+    expect(head()).toContain('4/4');
+    await click(button('保存'));
+    const saved = sent('POST', SAVE).at(-1);
+    expect(saved.remind).toEqual({ times: ['10:00', '15:00'], days: [1, 2, 3, 4, 5], text: '坐了好久，起来走走' });
+    expect([saved.abilities, saved.record, saved.daily, saved.page]).toEqual([[], undefined, undefined, undefined]);
+  });
+  it('自己写：名字和说的话都空着，写了才能下一步；切换例子，各自改过的都还在', async () => {
+    await start(REMIND);
+    await type(field('到时候说'), '该动一动了');
+    await click(choice('自己写'));
+    expect(screen.getByText('还差：写一下名字、写一句到时候说什么')).toBeTruthy();
+    expect(nextOn()).toBe(false);
+    await type(field('名字'), '关电脑');
+    await type(field('到时候说'), '该睡了');
+    expect(nextOn()).toBe(true);
+    await click(choice('起来走走'));
+    expect(field('到时候说').value).toBe('该动一动了');
+  });
+  it('选时间那一步写明网页不响，照样能保存', async () => {
+    await start(REMIND);
+    await next();
+    expect(screen.getByText(PHONE)).toBeTruthy();
+    await next();
+    expect(button('保存').disabled).toBe(false);
+  });
+  it('测试账户里：选时间那一步写明不发通知', async () => {
+    inTest();
+    await start(REMIND);
+    await next();
+    expect(screen.getByText('测试账户不发通知')).toBeTruthy();
+    expect(text()).not.toContain(PHONE);
+  });
+});
+
```

- [ ] **步骤 2：看着它失败**

运行：`cd web && ./node_modules/.bin/vitest run src/buildersteps.test.tsx`

预期：29 条失败，都因为还没有这个功能：

- 每天看一眼：画的是后端按草稿算出来的样子；关掉就不画了
- 每天看一眼：样子取不到就不画，不挡着往下走
- 默认关着，不挡着往下走
- Scenario 给体重开提醒：每天 21:00 和问话都填好，下面画出通知，写明网页不响
- Scenario 不申请通知权限：在网页上打开提醒，浏览器不弹窗
- 例子自带提醒的打开时就开着：下班三问 17:30，写明网页不响
- 提醒没填完就退回上一步：每天看一眼的样子照样画，不带没填完的提醒
- 加时间、改时间、去掉时间：离开框才按先后排，一样的不重复，最多 6 个；一个都没有时还差一个时间
- 哪几天：每天、工作日，或者自己选；一天都没选时还差哪几天
- 通知的样子跟着写的话变，几行都画出来；太长当场说
- 测试账户里：写明不发通知
- 编辑早就建好的体重插件：打开提醒，问话也填好
- 自己写好一批：一行一条，写了几条就说够几天；空行不算；能选打乱
- 两种来源来回切：两边写过的都还在，发给后端的只有现在这一种
- 某一条太长当场说是第几条
- Scenario 没填就点不了下一步：让 AI 每天现写，没写要求时写着还差一句要求
- Scenario 试写成功：要求和给的内容都带上，结果显示在下面，不满意可以回去改
- 写的时候按钮不能点；写好了又能点
- 要求改了之后，旧的结果不再显示；改回来又有
- Scenario 试写时点数不够：说明点数不够，还能继续下一步
- Scenario 试写失败不扣点：说明这次没写出来、没有扣点
- 连着点两下只写一次；写的时候换到别的例子，没写出来的原因还在原来那个例子下面，再试就没了
- 没写出来之后改了要求：上次的原因不再显示
- 还在写就离开这一页：结果回来不出错，也不把人拉回来
- 每天现写的也能试：不带材料
- Scenario 只叫一声：点"起来走走"一路点到保存，工作日 10:00 和 15:00 响，没有别的能力
- 自己写：名字和说的话都空着，写了才能下一步；切换例子，各自改过的都还在
- 选时间那一步写明网页不响，照样能保存
- 测试账户里：选时间那一步写明不发通知

- [ ] **步骤 3：放实现**

```diff
diff --git a/web/src/builder/controls.tsx b/web/src/builder/controls.tsx
index 52556ee..2acd629 100644
--- a/web/src/builder/controls.tsx
+++ b/web/src/builder/controls.tsx
@@ -1,5 +1,7 @@
 import { ReactNode, useId, useRef, useState } from 'react';
 import { t } from '../i18n';
+import { Blocks } from '../plugins/Blocks';
+import { PluginBlock } from '../plugins/types';
 import { Issue } from './flow';
 import { issueText } from './problems';
 
@@ -84,6 +86,10 @@ export function Options<T extends string>({ name, options, value, onChange }: {
   );
 }
 
+// 样子和聊天里的插件卡片一样，没有「打开插件」
+export const CardView = ({ name, blocks }: { name: string; blocks: PluginBlock[] }) => (
+  <div className="card plugincard"><div className="row">{name}</div><Blocks blocks={blocks} plain /></div>
+);
 export const Label = ({ children }: { children: ReactNode }) => <div className="lab">{children}</div>;
 export const Note = ({ children }: { children: ReactNode }) => <div className="weak">{children}</div>;
 export const Remove = ({ onClick }: { onClick: () => void }) => <button type="button" className="remove" aria-label={t('remove')} title={t('remove')} onClick={onClick}>×</button>;
diff --git a/web/src/builder/remind.tsx b/web/src/builder/remind.tsx
new file mode 100644
index 0000000..eb1069b
--- /dev/null
+++ b/web/src/builder/remind.tsx
@@ -0,0 +1,99 @@
+import { ReactNode, useState } from 'react';
+import { testMode } from '../api';
+import { t } from '../i18n';
+import { PluginIcon } from '../plugins/PluginIcon';
+import { Basics, WithExamples } from './basics';
+import { Chips, Input, Label, Note, Remove, Toggle } from './controls';
+import { Draft } from './draft';
+import { editDraft, issueAt } from './edit';
+import { addTime, EVERY_DAY, remindDays, toggleDay, turnRemind, WORKDAYS } from './flow';
+import { current } from './state';
+import { Builder } from './useBuilder';
+
+// 到点提醒：几点、哪几天、说什么、通知的样子。只在手机上响，不申请浏览器的通知权限
+
+const PhoneOnly = () => <div className="notice">{t(testMode.on() ? 'pluginReminderTestAccount' : 'pluginBuilderRemindOnPhone')}</div>;
+const Switch = ({ b, text }: { b: Builder; text: string }) =>
+  <Toggle text={text} on={current(b.state).draft.remindOn} onChange={(on) => b.dispatch({ type: 'edit', change: (d) => turnRemind(d, on, b.state.lang) })} />;
+
+// 每个时间一个框，直接改；离开这个框再排先后、去重复，边打边排的话正在改的框会跑掉
+function Times({ b }: { b: Builder }) {
+  const { remindTimes: times } = current(b.state).draft, max = b.info.limits.remindTimes ?? Infinity;
+  const [typing, setTyping] = useState<{ at: number; text: string } | null>(null);
+  const settle = () => {
+    const text = typing?.text;
+    if (typing && text && /^\d\d:\d\d$/.test(text)) b.dispatch({ type: 'edit', change: (d) => addTime({ ...d, remindTimes: d.remindTimes.filter((_, i) => i !== typing.at) }, text) });
+    setTyping(null);
+  };
+  // 加一个 9:00，已经有了就往后找一个整点
+  const free = () => Array.from({ length: 24 }, (_, i) => `${String((9 + i) % 24).padStart(2, '0')}:00`).find((x) => !times.includes(x))!;
+  return (
+    <>
+      <Label>{t('pluginBuilderRemindTimes')}</Label>
+      <div className="chips">
+        {times.map((time, i) => (
+          <span key={time} className="row time">
+            <input type="time" aria-label={`${t('pluginBuilderRemindTimes')} ${time}`} value={typing?.at === i ? typing.text : time}
+              onChange={(e) => setTyping({ at: i, text: e.target.value })} onBlur={settle} />
+            <Remove onClick={() => editDraft(b, { remindTimes: times.filter((x) => x !== time) })} />
+          </span>
+        ))}
+        {times.length < max && <button type="button" className="link add" onClick={() => b.dispatch({ type: 'edit', change: (d) => addTime(d, free()) })}>{t('pluginBuilderRemindAddTime')}</button>}
+      </div>
+    </>
+  );
+}
+function Days({ b }: { b: Builder }) {
+  const { remindDays: days } = current(b.state).draft;
+  const [custom, setCustom] = useState(remindDays(days) === 'custom'); // 点了「自己选」、还没改哪几天，七天也要露出来
+  const names = t('pluginBuilderRemindDayNames').split(' ');
+  return (
+    <>
+      <Label>{t('pluginBuilderRemindDays')}</Label>
+      <Chips name={t('pluginBuilderRemindDays')} value={custom ? 'custom' : remindDays(days)}
+        options={[['every', t('pluginBuilderRemindEveryDay')], ['workdays', t('pluginBuilderRemindWorkdays')], ['custom', t('pluginBuilderRemindCustom')]]}
+        onChange={(v) => { setCustom(v === 'custom'); if (v !== 'custom') editDraft(b, { remindDays: v === 'every' ? EVERY_DAY : WORKDAYS }); }} />
+      {custom && (
+        <div className="chips">
+          {EVERY_DAY.map((day) => (
+            <label key={day} className="chip"><input type="checkbox" checked={days.includes(day)} onChange={() => b.dispatch({ type: 'edit', change: (d) => toggleDay(d, day) })} />{names[day - 1]}</label>
+          ))}
+        </div>
+      )}
+    </>
+  );
+}
+const What = ({ b }: { b: Builder }) => (
+  <Input label={t('pluginBuilderRemindText')} value={current(b.state).draft.remindText} max={b.info.limits.remindText} rows={1} issue={issueAt(b, 'remind.text')}
+    onChange={(remindText) => editDraft(b, { remindText })} />
+);
+// 锁屏上的一条通知。两个系统长得不一样，只画出内容，不照着谁画
+export const Push = ({ draft, text }: { draft: Draft; text: string }) => (
+  <div className="push">
+    <b>{draft.remindTimes[0]}</b>
+    <div className="card row top"><PluginIcon icon={draft} size={32} /><span className="grow"><b>{draft.name}</b><span className="notes">{text}</span></span><span className="weak">{t('pluginBuilderRemindNow')}</span></div>
+  </div>
+);
+const Preview = ({ b }: { b: Builder }) => {
+  const { draft } = current(b.state);
+  return draft.remindTimes.length > 0 && <><Label>{t('pluginBuilderRemindPreview')}</Label><Push draft={draft} text={draft.remindText} /><Note>{t('pluginBuilderRemindCaution')}</Note></>;
+};
+
+// 记东西第 5 步
+export const LogRemind = ({ b }: { b: Builder }) => (
+  <>
+    <h3>{t('pluginBuilderRemindTitle')}</h3>
+    <Switch b={b} text={t('pluginBuilderRemindSave')} />
+    {current(b.state).draft.remindOn ? <><PhoneOnly /><Times b={b} /><Days b={b} /><What b={b} /><Preview b={b} /></> : <Note>{t('pluginBuilderRemindLater')}</Note>}
+  </>
+);
+// 到点叫我第 2、3 步
+export const RemindSetup = ({ b }: { b: Builder }) => <WithExamples b={b}><Basics b={b} /><What b={b} /></WithExamples>;
+export const RemindTime = ({ b }: { b: Builder }) => <><h3>{t('pluginBuilderRemindTimeTitle')}</h3><PhoneOnly /><Times b={b} /><Days b={b} /><Preview b={b} /></>;
+// 更多设置里的，样子到最后一步看
+export const MoreRemind = ({ b }: { b: Builder }): ReactNode => (
+  <>
+    <Switch b={b} text={t('pluginBuilderRemindMe')} />
+    {current(b.state).draft.remindOn && <><PhoneOnly /><Times b={b} /><Days b={b} /><What b={b} /><Note>{t('pluginBuilderRemindCaution')}</Note></>}
+  </>
+);
diff --git a/web/src/builder/steps.tsx b/web/src/builder/steps.tsx
index c3490d3..47a048e 100644
--- a/web/src/builder/steps.tsx
+++ b/web/src/builder/steps.tsx
@@ -1,10 +1,11 @@
 import { ReactNode } from 'react';
 import { t } from '../i18n';
 import { onTap } from '../onTap';
-import { Basics, Fields, Talk, TalkNote, WithExamples } from './basics';
-import { Input, Label, Options } from './controls';
+import { Basics, DailyRequest, Fields, Lines, Talk, TalkNote, WithExamples } from './basics';
+import { CardView, Input, Label, Note, Options, Toggle } from './controls';
 import { editDraft, issueAt } from './edit';
 import { Step } from './flow';
+import { LogRemind, RemindSetup, RemindTime } from './remind';
 import { current } from './state';
 import { Builder } from './useBuilder';
 
@@ -19,6 +20,33 @@ const Purposes = ({ b }: P) => (
   </>
 );
 
+const LogDaily = ({ b }: P) => {
+  const { draft } = current(b.state), on = draft.daily === 'records_summary', sample = b.scenes?.find((s) => s.type === 'daily');
+  return (
+    <>
+      <h3>{t('pluginBuilderGlanceTitle')}</h3>
+      <Toggle text={t('pluginBuilderGlance')} on={on} onChange={(v) => editDraft(b, { daily: v ? 'records_summary' : 'none' })} />
+      {on && sample && <CardView name={draft.name} blocks={sample.card.blocks} />}
+    </>
+  );
+};
+
+// 试写一次：真的按现在的要求写一遍，约扣 1 点，可以不点；结果不保存
+const Try = ({ b, daily }: P & { daily?: boolean }) => {
+  const { material, tried, failed } = current(b.state), prompt = b.request;
+  const reason = failed?.prompt === prompt ? failed.reason : undefined, written = tried?.prompt === prompt ? tried.text : undefined;
+  return (
+    <div className="col">
+      {!daily && (
+        <Input label={t('pluginBuilderTryTitle')} placeholder={t('pluginBuilderMaterialHint')} value={material} rows={2} onChange={(text) => b.dispatch({ type: 'material', text })} />
+      )}
+      <button type="button" className="outlined" disabled={b.trying || !b.canTry} onClick={onTap(() => void b.tryWrite())}>{t(b.trying ? 'pluginBuilderTrying' : 'pluginBuilderTry')}</button>
+      {reason && !b.trying && <span className="error small" role="alert">{reason}</span>}
+      {written !== undefined && <><CardView name={current(b.state).draft.name} blocks={[{ type: 'text', text: written }]} /><Note>{t(daily ? 'pluginBuilderTryAgainHere' : 'pluginBuilderTryAgain')}</Note></>}
+    </div>
+  );
+};
+
 const DailySetup = ({ b }: P) => (
   <>
     <Basics b={b} />
@@ -29,6 +57,9 @@ const DailySetup = ({ b }: P) => (
       options={[['pool', t('pluginBuilderSourceOwn'), t('pluginBuilderSourceOwnHint')], ['model', t('pluginBuilderSourceAi'), t('pluginBuilderSourceAiHint')]]} />
   </>
 );
+const DailyContent = ({ b }: P) => (current(b.state).draft.daily === 'model'
+  ? <><h3>{t('pluginBuilderRequestTitle')}</h3><DailyRequest b={b} /><Try b={b} daily /></>
+  : <><h3>{t('pluginBuilderLinesTitle')}</h3><Lines b={b} /></>);
 
 const WriteSetup = ({ b }: P) => {
   const { abilities } = current(b.state).draft, { prompt } = abilities[0];
@@ -45,8 +76,10 @@ const WriteSetup = ({ b }: P) => {
 const views: Partial<Record<Step, (p: P) => ReactNode>> = {
   logSetup: ({ b }) => <WithExamples b={b}><Basics b={b} /><Fields b={b} /></WithExamples>,
   logTalk: ({ b }) => <><h3>{t('pluginBuilderTalkTitle')}</h3><Talk b={b} index={0} label={t('pluginBuilderSaySave')} /><Talk b={b} index={1} label={t('pluginBuilderSayAsk')} /><TalkNote b={b} text={t('pluginBuilderTalkHint')} /></>,
-  dailySetup: DailySetup, writeSetup: WriteSetup,
+  logDaily: LogDaily, logRemind: LogRemind, dailySetup: DailySetup, dailyContent: DailyContent, writeSetup: WriteSetup,
+  writeTalk: ({ b }) => <><h3>{t('pluginBuilderTalkTitle')}</h3><Talk b={b} index={0} /><Try b={b} /></>,
   inboxSetup: ({ b }) => <><Basics b={b} /><Talk b={b} index={0} label={t('pluginBuilderSayStore')} /><Talk b={b} index={1} label={t('pluginBuilderSayPlan')} /><TalkNote b={b} text={t('pluginBuilderInboxHint')} /></>,
+  remindSetup: RemindSetup, remindTime: RemindTime,
 };
 export function StepView({ b }: P) {
   const View = b.state.step === null ? Purposes : views[b.state.step];
diff --git a/web/src/plugins/Blocks.tsx b/web/src/plugins/Blocks.tsx
index eabf04d..526a2ac 100644
--- a/web/src/plugins/Blocks.tsx
+++ b/web/src/plugins/Blocks.tsx
@@ -80,14 +80,15 @@ function Input({ block, onAction, busy }: Acting<'input'>) {
   );
 }
 
-type Props = { onAction?: OnAction; busy?: boolean };
-function Block({ block, onAction, busy = false }: Props & { block: PluginBlock }) {
+// plain：只给看样子的，旁边不放「复制」，标明能复制的文字除外
+type Props = { onAction?: OnAction; busy?: boolean; plain?: boolean };
+function Block({ block, onAction, busy = false, plain }: Props & { block: PluginBlock }) {
   switch (block.type) {
     case 'section': return <h3>{block.title}</h3>;
     case 'text': return (
       <div className="copyable">
         <span className="notes">{block.text}</span>
-        {block.text && <CopyButton text={block.text} always={block.copyable} />}
+        {block.text && (!plain || block.copyable) && <CopyButton text={block.text} always={block.copyable} />}
       </div>
     );
     case 'card_list': return (
@@ -109,7 +110,7 @@ function Block({ block, onAction, busy = false }: Props & { block: PluginBlock }
         {block.text && <CopyButton text={block.text} />}
       </div>
     );
-    case 'chart': return <Chart chart={block} />;
+    case 'chart': return <Chart chart={block} plain={plain} />;
     default: return null; // 以后新加的积木：跳过，其余照常
   }
 }
diff --git a/web/src/plugins/Chart.tsx b/web/src/plugins/Chart.tsx
index 3366502..08ac5b4 100644
--- a/web/src/plugins/Chart.tsx
+++ b/web/src/plugins/Chart.tsx
@@ -119,7 +119,7 @@ function useWidth(chart: ChartBlock) {
   return [box, width] as const;
 }
 
-export function Chart({ chart }: { chart: ChartBlock }) {
+export function Chart({ chart, plain }: { chart: ChartBlock; plain?: boolean }) {
   const [box, width] = useWidth(chart);
   // 以后新加的画法，旧页面跳过
   if (!['line', 'bar', 'month'].includes(chart.kind)) return null;
@@ -129,7 +129,7 @@ export function Chart({ chart }: { chart: ChartBlock }) {
       <div><b className="big">{chart.value}</b>{chart.suffix && <span className="weak"> {chart.suffix}</span>}</div>
       {chart.note && <div className="weak">{chart.note}</div>}
       <div ref={box} className="plot">{chart.kind === 'month' ? <Cells chart={chart} width={width} /> : <Lines chart={chart} width={width} />}</div>
-      <CopyButton text={chartText(chart)} />
+      {!plain && <CopyButton text={chartText(chart)} />}
     </div>
   );
 }
diff --git a/web/src/theme.css b/web/src/theme.css
index b799ad8..058deee 100644
--- a/web/src/theme.css
+++ b/web/src/theme.css
@@ -172,6 +172,9 @@ input[type=checkbox].switch{appearance:none;flex:none;position:relative;width:44
 .switch:focus-visible{outline:2px solid var(--primary);outline-offset:2px}
 .fieldrow{min-height:48px;padding:4px 12px}.fieldrow>button{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0 8px;padding:6px 0;color:var(--text);text-align:left}.fieldrow>button>.grow{flex:1 0 auto;max-width:100%}
 .remove{flex:none;width:40px;height:40px;padding:0;color:var(--weak);font-size:18px}.unit{flex:0 1 150px;display:flex}.time{gap:0}.time input{width:auto;padding:8px 10px}
+.builder .msg{margin:0}.builder .group .blocks{padding:12px 16px 4px}.builder .plugincard{gap:6px}
+.push{display:flex;flex-direction:column;gap:10px;max-width:420px;padding:14px 12px 12px;border-radius:12px;background:#0F1011}.push>b{color:#FFF;font-size:20px;text-align:center}.push .notes{display:block;font-size:13px}
+@media (prefers-color-scheme:dark){.push{background:#2A2C31}}
 /* 插件积木：插件页和聊天卡片共用，积木之间的间距由外层定 */
 .outlined{flex:none;min-height:44px;padding:4px 16px;border:1px solid var(--border);border-radius:12px;background:var(--card);font-weight:600}
 .entry{display:flex;flex-direction:column;gap:8px}.entry textarea{min-height:72px;max-height:50dvh;resize:vertical;field-sizing:content}
```

- [ ] **步骤 4：全部通过**

运行（三条可以同时跑）：`cd web && ./node_modules/.bin/vitest run`、`./node_modules/.bin/tsc -b --noEmit`、`./node_modules/.bin/oxlint`

预期：722 条通过；类型检查和 lint 没有任何输出。

- [ ] **步骤 5：勾上 `tasks.md` 的对应项，提交**

```bash
git commit -m "网页新建插件：提醒、每天的内容和试写一次"
```

### Task 7：建好以后是这样、保存、更多设置（tasks.md 2.5、2.6）

**文件：**
- 新建：`web/src/builder/more.tsx`
- 新建：`web/src/builder/result.tsx`
- 修改：`web/src/builder/steps.tsx`
- 修改：`web/src/buildersteps.test.tsx`
- 修改：`web/src/theme.css`

**接口：**
- 用到：Task 6 的 `CardView`、`Push`、`MoreRemind`。
- 产出：`Result`、`More`；`views` 改回完整的 `Record`。

- [ ] **步骤 1：放测试**

```diff
diff --git a/web/src/buildersteps.test.tsx b/web/src/buildersteps.test.tsx
index b7c42ce..9372b79 100644
--- a/web/src/buildersteps.test.tsx
+++ b/web/src/buildersteps.test.tsx
@@ -12,8 +12,10 @@ afterEach(tearDown);
 const LOG = /^记东西/, DAILY = /^每天给我一条/, WRITE = /^帮我写东西/, INBOX = /^先存着/, REMIND = /^到点叫我/;
 const head = () => document.querySelector('header')!.textContent!; // 第几步写在这里
 const query = (name: string | RegExp) => screen.queryByRole('button', { name });
+const radio = (name: string) => screen.queryByRole('radio', { name });
 const box = (name: string, i = 0) => screen.getAllByRole('textbox', { name })[i] as HTMLTextAreaElement;
 const select = (name: string | RegExp, i = 0) => screen.getAllByRole('combobox', { name })[i] as HTMLSelectElement;
+const does = (i: number) => select('秘书会做什么', i);
 const tick = (name: string) => screen.getByRole('checkbox', { name }) as HTMLInputElement;
 const toggle = () => screen.getByRole('switch') as HTMLInputElement;
 const removes = () => screen.getAllByRole('button', { name: '删除' });
@@ -30,6 +32,15 @@ const setTime = async (i: number, value: string) => {
 };
 const nexts = async (n: number) => { for (let i = 0; i < n; i++) await next(); };
 const toResult = async () => { while (query('下一步')) await next(); };
+const inOrder = (...parts: string[]) => {
+  let at = 0;
+  for (const part of parts) {
+    const found = text().indexOf(part, at);
+    expect(found, part).toBeGreaterThanOrEqual(0);
+    at = found + part.length;
+  }
+};
+const count = (part: string) => text().split(part).length - 1;
 // 先不回，等用例说回什么
 const held = () => {
   let done!: (r: Response) => void;
@@ -799,3 +810,526 @@ describe('到点叫我', () => {
   });
 });
 
+describe('最后一步：建好以后是这样', () => {
+  const LINES = '先完成，再完美\n今天也要记得喝水\n难的事，拆小一点就不难了';
+  // 除了「每天给我一条」要写内容，别的什么都不改
+  const atResult = async (purpose: RegExp, scenes: object[]) => {
+    server.scenes = scenes;
+    await start(purpose);
+    await next();
+    if (purpose === DAILY) await type(field('把内容写进来'), LINES);
+    await toResult();
+  };
+  const PLACEHOLDER = '（AI 会按你的要求写在这里）';
+  const tryThenNext = async (before = async () => {}) => {
+    answerAt(TRY, () => json({ text: '本周完成：登录页改版' }));
+    await click(button('上一步'));
+    await click(button('试写一次（约 1 点）'));
+    await before();
+    await next();
+  };
+  const rejected = (at: string, issues: [string, string][]) => answerAt(at, () => json({ message: issues[0][1], issues: issues.map(([p, reason]) => ({ path: p, reason })) }, 400));
+
+  it('记东西：三个场合按顺序；Scenario 示例和说的话对得上', async () => {
+    await atResult(LOG, scenesJson.log);
+    expect([title(), head().includes('6/6')]).toEqual(['建好以后是这样', true]);
+    inOrder('平时聊天时', '刚喝了两杯水', '记好了', '已记下：杯数 2杯', '也可以问"这周喝了多少水"',
+      '每天第一次打开聊天时', '昨天 6 杯，这周一共 18 杯', '今天没看到的话，从明天开始',
+      '想翻以前的记录时', '最近 14 天一共 64 杯，记了 12 天', '杯数 2杯', '点主页右上角的"插件"，再点"喝水记录"');
+    expect(screen.getAllByText('12-24')).toHaveLength(2); // 图的最后一天，和今天那条记录；日期只写月和日
+  });
+  it('Scenario 最后一步也有图：先是图，下面只列 3 条记录，都在同一块里', async () => {
+    await atResult(LOG, scenesJson.log);
+    const chart = screen.getByRole('img');
+    const rows = screen.getAllByText(/^杯数 \d+杯$/);
+    expect(rows.map((x) => x.textContent)).toEqual(['杯数 2杯', '杯数 6杯', '杯数 4杯']);
+    expect(chart.compareDocumentPosition(rows[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
+    expect(rows[2].closest('.card')!.contains(chart)).toBe(true);
+  });
+  it('只是给看样子：图和文字旁边都没有「复制」；试写出来的那段才有', async () => {
+    await atResult(LOG, scenesJson.log);
+    expect(document.querySelector('.builder svg')).toBeTruthy();
+    expect(query('复制')).toBeNull();
+  });
+  it('Scenario 下班三问：平时说的那句分给三项；到点提醒那块画出通知和一问一答，放在翻记录前面', async () => {
+    server.scenes = scenesJson.afterWork;
+    await start(LOG);
+    await click(choice('下班三问'));
+    await toResult();
+    inOrder('平时聊天时', '到点提醒你时', '工作日 17:30', '点开，回一句就行', '想翻以前的记录时');
+    expect(count('今天最满意的一件事？\n卡在哪了？\n明天先做什么？')).toBe(2); // 通知上一次，点开以后秘书问一次
+    expect(screen.getAllByText('登录页上线了；测试环境老是挂；明天先写周报')).toHaveLength(2);
+    expect(screen.getAllByText('已记下：满意的事 登录页上线了，卡住的地方 测试环境老是挂，明天先做 明天先写周报')).toHaveLength(2);
+    expect(push()!.textContent).toContain('17:30');
+  });
+  it('每天给我一条：卡片，和想看全部内容时', async () => {
+    await atResult(DAILY, scenesJson.daily);
+    inOrder('每天第一次打开聊天时', '先完成，再完美', '想看全部内容时', '今天也要记得喝水', '难的事，拆小一点就不难了');
+    expect(text()).not.toContain('平时聊天时'); // 没有的场合不显示
+    expect(screen.queryByRole('img')).toBeNull();
+  });
+  it('先存着：存一件事、看还有什么、安排到从这里拿走为止', async () => {
+    await atResult(INBOX, scenesJson.inbox);
+    inOrder('想到一件事时', '先记下来：周五前交报销单', '存好了，先不排进日程', '想看还有什么没安排时', '给妈妈买生日礼物',
+      '想安排时', '把收集箱整理一下', '都建，礼物改到周日', '建好了，这两条已经从收集箱拿走', '已拿走：\n周五前交报销单\n给妈妈买生日礼物');
+    expect(text()).toContain('1. 交报销单，周五');
+  });
+  it('到点叫我：写明哪几天几点，画出通知；只叫一声，没有「点开，回一句就行」', async () => {
+    await atResult(REMIND, scenesJson.remind);
+    inOrder('到点提醒你时', '工作日 10:00、15:00', '坐了好久，起来走走');
+    expect(text()).not.toContain('点开，回一句就行');
+  });
+  it('帮我写东西：没试过就是占位文字；用户说的话带上那段内容', async () => {
+    await atResult(WRITE, scenesJson.write);
+    expect(screen.getByText('帮我把这周写成周报：改了登录页，修了两个 bug，和产品对了下周需求')).toBeTruthy();
+    expect(screen.getByText(PLACEHOLDER)).toBeTruthy();
+    expect(query('复制')).toBeNull(); // 占位文字不用复制
+  });
+  it('试写之后换了给它的内容、没再试：最后一步说的话和写出来的是同一次的', async () => {
+    await atResult(WRITE, scenesJson.write);
+    await tryThenNext(() => type(field('先试一次？（可以跳过）'), '写了三篇文档'));
+    expect(text()).toContain('本周完成：登录页改版');
+    expect(text()).toContain('改了登录页，修了两个 bug');
+    expect(text()).not.toContain('写了三篇文档');
+  });
+  it('试写过、没改过要求：最后一步显示试写的结果，能复制；改了要求又变回占位文字', async () => {
+    await atResult(WRITE, scenesJson.write);
+    await tryThenNext();
+    expect(screen.getByText('本周完成：登录页改版')).toBeTruthy();
+    expect(button('复制')).toBeTruthy();
+    await click(button('上一步'));
+    await click(button('上一步'));
+    await type(field('你的要求'), '写成两段');
+    await nexts(2);
+    expect(screen.getByText(PLACEHOLDER)).toBeTruthy();
+  });
+  it('Scenario 全部用预填的内容：先存着一个字不改，保存成功，打开这个插件的详情页', async () => {
+    await atResult(INBOX, scenesJson.inbox);
+    await click(button('保存'));
+    const saved = sent('POST', SAVE).at(-1);
+    expect(saved.name).toBe('收集箱');
+    expect(saved.abilities.map((a: { example: string }) => a.example)).toEqual(['先记下来：周五前交报销单', '把收集箱整理一下']);
+    expect(saved.abilities.some((a: object) => 'when' in a)).toBe(false); // 由后端按例句生成
+    expect(path()).toBe('/plugins/u-new');
+  });
+  it('Scenario 后端发现的问题能直接去改：名字不合格，"去改"回到填名字的那一步，内容都还在', async () => {
+    await atResult(LOG, scenesJson.log);
+    rejected(SAVE, [['name', '名字最多 12 个字符'], ['abilities.0.example', '跟秘书说的那句话最多 30 个字符']]);
+    await click(button('保存'));
+    expect(text()).toContain('名字最多 12 个字符');
+    expect(text()).toContain('跟秘书说的那句话最多 30 个字符');
+    expect(screen.getAllByRole('button', { name: '去改' })).toHaveLength(2);
+    await click(screen.getAllByRole('button', { name: '去改' })[0]);
+    expect([head().includes('2/6'), field('名字').value]).toEqual([true, '喝水记录']);
+    await nexts(4);
+    expect(text()).not.toContain('名字最多 12 个字符'); // 重新走到最后一步，旧的原因不再显示
+    await click(button('保存'));
+    await click(screen.getAllByRole('button', { name: '去改' })[1]);
+    expect(head()).toContain('3/6');
+  });
+  it('到 20 个上限：显示原因，没有"去改"', async () => {
+    await atResult(LOG, scenesJson.log);
+    rejected(SAVE, [['plugins', '最多建 20 个插件']]);
+    await click(button('保存'));
+    expect(screen.getByRole('alert').textContent).toBe('最多建 20 个插件');
+    expect(query('去改')).toBeNull();
+  });
+  it('生成样子时后端就说不合格：原因和"去改"照样显示，保存点不了', async () => {
+    rejected(PREVIEW, [['record.fields.0.label', '每一项的名字最多 8 个字符']]);
+    await start(LOG);
+    await toResult();
+    expect(text()).toContain('每一项的名字最多 8 个字符');
+    expect(button('保存').disabled).toBe(true);
+    await click(button('去改'));
+    expect(head()).toContain('2/6');
+  });
+  it('连不上网：说明原因，能重试；保存失败也说明原因，内容还在', async () => {
+    let broken = true;
+    server.answer = (_, url) => (broken && url.startsWith(SAVE) ? json({ message: '服务器开小差了' }, 500) : undefined);
+    await start(LOG);
+    await toResult();
+    expect(text()).toContain('服务器开小差了');
+    expect(button('保存').disabled).toBe(true);
+    broken = false;
+    await click(button('重试'));
+    expect(text()).toContain('平时聊天时');
+    broken = true;
+    await click(button('保存'));
+    expect(text()).toContain('服务器开小差了');
+    expect(text()).toContain('平时聊天时');
+    expect(button('保存').disabled).toBe(false);
+    expect(sent('POST', SAVE)).toHaveLength(1);
+  });
+  it('说法本来就以冒号结尾：后面接内容时不会有两个冒号', async () => {
+    await atResult(WRITE, [{ type: 'chat', say: '帮我翻译：', reply: '写好了', ai: true,
+      card: { title: '翻译助手', blocks: [{ type: 'text', text: PLACEHOLDER, copyable: true }] } }]);
+    expect(screen.getByText('帮我翻译：改了登录页，修了两个 bug，和产品对了下周需求')).toBeTruthy();
+  });
+  it('点保存没成：自己滚回上面，看得到原因', async () => {
+    await atResult(INBOX, scenesJson.inbox);
+    rejected(SAVE, [['plugins', '最多建 20 个插件']]);
+    const scroll = vi.mocked(Element.prototype.scrollIntoView).mockClear();
+    await click(button('保存'));
+    expect(scroll.mock.contexts).toEqual([document.querySelector('.page')]);
+  });
+  it('回去改了再进来，早先取的样子晚到了也不用', async () => {
+    const waits: ReturnType<typeof held>[] = [];
+    answerAt(PREVIEW, () => { waits.push(held()); return waits.at(-1)!.reply; });
+    const scene = (name: string) => json({ scenes: [{ type: 'daily', ai: false, card: { title: name, blocks: [{ type: 'text', text: `${name}的样子` }] } }] });
+    await start(INBOX);
+    await next();
+    await click(button('上一步'));
+    await type(field('名字'), '杂事');
+    await next();
+    await waits[1].done(scene('杂事'));
+    await waits[0].done(scene('收集箱'));
+    expect(text()).toContain('杂事的样子');
+    expect(text()).not.toContain('收集箱的样子');
+  });
+  it('保存的时候按钮不能点，不会存两次', async () => {
+    await atResult(INBOX, scenesJson.inbox);
+    const wait = held();
+    answerAt(SAVE, () => wait.reply);
+    const save = button('保存');
+    fireEvent.click(save, { detail: 1 });
+    fireEvent.click(save, { detail: 2 });
+    await flush();
+    expect(button('正在保存…').disabled).toBe(true);
+    expect(button('上一步').disabled).toBe(true);
+    await wait.done(json({ id: 'u-new' }, 201));
+    expect(sent('POST', SAVE)).toHaveLength(1);
+  });
+});
+
+describe('更多设置', () => {
+  beforeEach(() => { server.scenes = []; });
+  // 走到这一类的最后一步，点进「更多设置」
+  const more = async (purpose = LOG, fill?: () => Promise<void>) => {
+    await start(purpose);
+    if (fill) await fill();
+    await toResult();
+    await click(button('更多设置'));
+  };
+  const done = () => click(button('改好了'));
+  const doneOn = () => !button('改好了').disabled;
+  const say = (i: number) => box('你会怎么说', i);
+  const ADD = '＋ 再加一项（最多 3 项）';
+  const save = async () => { await done(); await click(button('保存')); return sent('POST', SAVE).at(-1); };
+  const noProgress = () => expect(head()).not.toMatch(/\d\/\d/);
+
+  it('一页列出全部选项，没有步数；"改好了"回到最后一步，重新生成样子', async () => {
+    await more();
+    for (const name of ['名字和图标', '要记的', '每次记什么', '秘书会做什么', '每天给我一张', '点开插件看到什么', '到点提醒']) {
+      expect(screen.getByText(name)).toBeTruthy();
+    }
+    noProgress();
+    expect(query('上一步')).toBeNull();
+    const before = sent('POST', PREVIEW).length;
+    await done();
+    expect(head()).toContain('6/6');
+    expect(sent('POST', PREVIEW)).toHaveLength(before + 1);
+  });
+  it('从这里返回也回到最后一步', async () => {
+    await more();
+    await browserBack();
+    expect([path(), head().includes('6/6')]).toEqual(['/plugins/new', true]);
+  });
+  it('Scenario 混着搭：喝水记录的卡片改成让 AI 每天现写，保存后两样都有；最后一步的上一步也回到更多设置', async () => {
+    await more();
+    await click(choice('AI 每天现写'));
+    expect(screen.getByText('还差：写一句要求')).toBeTruthy();
+    expect(doneOn()).toBe(false);
+    await type(field('你想让它写什么？'), '写一句提醒喝水的话');
+    await done();
+    expect(title()).toBe('建好以后是这样');
+    noProgress();
+    await click(button('上一步'));
+    expect(title()).toBe('更多设置');
+    const saved = await save();
+    expect(saved.daily).toEqual({ source: 'model', prompt: '写一句提醒喝水的话' });
+    expect(saved.abilities.map((a: { action: string }) => a.action)).toEqual(['add_record', 'show_recent']);
+    expect(saved.record).toBeTruthy();
+  });
+  it('混着搭之后又改回来：又认得出是记东西', async () => {
+    await more();
+    await click(choice('不给'));
+    await done();
+    expect(head()).toContain('6/6');
+  });
+  it('秘书会做什么：加一项、换做法、删一项，最多 3 项', async () => {
+    await more();
+    await click(button(ADD));
+    expect(query(ADD)).toBeNull();
+    await pick(does(2), 'ask_model');
+    expect(text()).toContain('还差');
+    await type(say(2), '帮我写一句喝水的提醒');
+    await type(field('你的要求'), '写短一点');
+    expect(doneOn()).toBe(true);
+    await click(does(1).parentElement!.querySelector('button')!);
+    expect(button(ADD)).toBeTruthy();
+    expect(say(1).value).toBe('帮我写一句喝水的提醒');
+  });
+  it('自己定的插件也能在这里删掉一项', async () => {
+    await more(LOG, async () => {
+      await click(choice('自己定'));
+      await type(field('名字'), '俯卧撑');
+      await type(box('每次记什么'), '个数');
+    });
+    await click(does(0).parentElement!.querySelector('button')!);
+    expect(say(0).value).toBe('最近俯卧撑怎么样');
+    expect(doneOn()).toBe(true);
+  });
+  it('带上记过的内容：让 AI 写时可以带最近几天的', async () => {
+    await more();
+    await pick(does(1), 'ask_model');
+    await type(field('你的要求'), '写成一段');
+    await click(tick('带上最近 7 天记过的'));
+    expect((await save()).abilities[1]).toEqual({ action: 'ask_model', example: '这周喝了多少水', prompt: '写成一段', recentDays: 7 });
+  });
+  it('不记东西了：要用到记录的几样当场说还差什么', async () => {
+    await more();
+    await click(choice('不记东西'));
+    expect(screen.getByText('还差：选上"要记东西"，或者去掉要用到它的几项')).toBeTruthy();
+    expect(doneOn()).toBe(false);
+    await click(choice('要记东西'));
+    expect(text()).toContain('杯数');
+    expect(doneOn()).toBe(true);
+  });
+  it('收集箱改成不记东西：看不见的"带上还存着的"不会挡着"改好了"', async () => {
+    await more(INBOX);
+    await click(choice('不记东西'));
+    await click(does(0).parentElement!.querySelector('button')!);
+    await click(choice('只有简介'));
+    expect(text()).not.toContain('还差');
+    expect(doneOn()).toBe(true);
+  });
+  it('收集箱点了"不记东西"又点回来：还带着存着的内容，不会悄悄没了', async () => {
+    await more(INBOX);
+    await click(choice('不记东西'));
+    await click(choice('要记东西'));
+    await done();
+    expect(preview().abilities[1].recentDays).toBe(31);
+    expect(head()).toContain('3/3');
+  });
+  it('选"整理成任务"：默认带上存着的内容，不然整理不出什么', async () => {
+    await more();
+    await click(button(ADD));
+    await pick(does(2), 'suggest_tasks');
+    expect(tick('带上存着的全部内容').checked).toBe(true);
+  });
+  it('不记东西时，要用到记录的那几项旁边都标出来', async () => {
+    await more();
+    expect(text()).not.toContain('这一项要用到记下的东西');
+    await click(choice('不记东西'));
+    expect(screen.getAllByText('这一项要用到记下的东西')).toHaveLength(4); // 记一条、告诉我最近的、昨天和这周的数、记过的内容
+  });
+  it('换了做法又换回原来的：还认得出是哪一类', async () => {
+    await more(INBOX);
+    await pick(does(1), 'ask_model');
+    await pick(does(1), 'suggest_tasks');
+    await done();
+    expect(head()).toContain('3/3');
+  });
+  it('每天那张换成 AI 写、又换回自己写好的：点开还是看全部内容', async () => {
+    await more(DAILY, async () => {
+      await next();
+      await type(field('把内容写进来'), '先完成，再完美');
+    });
+    await click(choice('AI 每天现写'));
+    await click(choice('我写好的一批'));
+    await done();
+    expect(head()).toContain('4/4');
+  });
+  it('不记东西的插件再加一项：先给"按我的要求写"，不会一加就说还差要记的', async () => {
+    await more(WRITE);
+    await click(button(ADD));
+    expect([does(0).value, does(1).value]).toEqual(['ask_model', 'ask_model']);
+    expect(text()).not.toContain('要记东西"');
+  });
+  it('点开插件看到一段说明：没写时还差一段说明', async () => {
+    await more();
+    await click(choice('一段说明'));
+    expect(screen.getByText('还差：写一段说明')).toBeTruthy();
+    await type(field('一段说明'), '每天八杯水');
+    expect(doneOn()).toBe(true);
+    await click(choice('只有简介'));
+    expect(screen.queryByRole('textbox', { name: '一段说明' })).toBeNull();
+  });
+  it('Scenario 每周五问一次周报：从这里加提醒，写了问的话才能"改好了"', async () => {
+    await more(WRITE);
+    expect(text()).not.toContain(CAUTION);
+    await click(toggle());
+    expect(text()).toContain(CAUTION);
+    expect(screen.getByText('还差：写一句到时候说什么')).toBeTruthy();
+    await click(choice('自己选'));
+    for (const day of ['一', '二', '三', '四', '六', '日']) await click(tick(day));
+    await type(field('到时候说'), '这周干了什么？');
+    expect(push()).toBeNull(); // 这一页已经很长，样子在最后一步看
+    await done();
+    expect(preview().remind).toEqual({ times: ['21:00'], days: [5], text: '这周干了什么？' });
+    expect(title()).toBe('建好以后是这样');
+    noProgress();
+  });
+  it('改用我写好的一批：卡片和点开看到的都能选它', async () => {
+    await more();
+    expect(radio('我写好的内容')).toBeNull();
+    await click(choice('我写好的一批'));
+    await type(field('把内容写进来'), '先喝一杯\n再喝一杯');
+    await click(choice('我写好的内容'));
+    expect(doneOn()).toBe(true);
+    await click(choice('昨天和这周的数'));
+    expect(choice('记过的内容').checked).toBe(true); // 点开看到的自动换回记过的内容
+    expect(doneOn()).toBe(true);
+  });
+});
+
+describe('编辑', () => {
+  type Pkg = Record<string, unknown>;
+  const draft = (purpose: number, id?: string) => {
+    const { examples } = (builderJson.zh.purposes as { examples: { id: string; draft: Pkg }[] }[])[purpose];
+    return structuredClone((examples.find((e) => e.id === id) ?? examples[0]).draft);
+  };
+  const water = (change: Pkg = {}): Pkg => ({ version: 1, language: 'zh', ...draft(0), ...change });
+  const edit = async (pkg: Pkg, more: { hasRecords?: boolean; needsFix?: boolean } = {}) => {
+    server.stored['u-1'] = { package: pkg, ...more };
+    await open('/plugins', '/plugins/u-1/edit');
+  };
+  const put = () => sent('PUT', '/api/plugins/mine/u-1').at(-1);
+  const save = async () => { await toResult(); await click(button('保存')); return put(); };
+  const saveFromMore = async () => { await click(button('改好了')); await click(button('保存')); return put(); };
+  const summary = (abilities: object[]) => water({ abilities });
+  const writing = () => summary([{ action: 'ask_model', example: '帮我写个总结', prompt: '写短一点', recentDays: 14 }]);
+
+  it('以前设过带最近 14 天的：写的就是 14 天', async () => {
+    await edit(writing());
+    expect(tick('带上最近 14 天记过的').checked).toBe(true);
+  });
+  it('Scenario 按用途打开：从第 2 步开始，全都填好；不显示例子；在这一步返回就离开', async () => {
+    await edit(water());
+    expect([head().includes('2/6'), field('名字').value]).toEqual([true, '喝水记录']);
+    expect(text()).toContain('杯数');
+    expect(text()).not.toContain('点一个现成的，改改就行');
+    expect(query('上一步')).toBeNull();
+    await next();
+    expect([field('记的时候').value, field('问的时候').value]).toEqual(['刚喝了两杯水', '这周喝了多少水']);
+    await click(button('上一步'));
+    await browserBack();
+    expect(path()).toBe('/plugins');
+  });
+  it('改完保存：发到这个插件，改过名字图标不跟着变，回到来的那一页', async () => {
+    await edit(water());
+    await type(field('名字'), '多喝水');
+    const body = await save();
+    expect([body.name, body.icon.glyph]).toEqual(['多喝水', '水']);
+    expect(path()).toBe('/plugins');
+  });
+  it('Scenario 混着搭过的插件：直接打开更多设置，内容都在；返回就离开', async () => {
+    await edit(water({ daily: { source: 'model', prompt: '写一句提醒喝水的话' } }));
+    expect([title(), field('名字').value, field('你想让它写什么？').value]).toEqual(['更多设置', '喝水记录', '写一句提醒喝水的话']);
+    expect(box('你会怎么说').value).toBe('刚喝了两杯水');
+    await browserBack();
+    expect(path()).toBe('/plugins');
+  });
+  it('以前写过的"秘书什么时候用"：没碰的原样发回去，改了说法的那项不带', async () => {
+    await edit(summary([{ action: 'add_record', when: '用户说喝了水时', example: '刚喝了两杯水' }, { action: 'show_recent', when: '用户问最近喝了多少水时' }]));
+    await next();
+    expect(nextOn()).toBe(true); // 旧插件没有例句也能过
+    await type(field('记的时候'), '喝了一杯水');
+    expect((await save()).abilities).toEqual([{ action: 'add_record', example: '喝了一杯水' }, { action: 'show_recent', when: '用户问最近喝了多少水时' }]);
+  });
+  it('Scenario 有记录时不能删字段：已有的项不能删、不能改类型、选项只能加；能改名字、加新的', async () => {
+    const spending = draft(0, 'spending') as Pkg & { record: { fields: Pkg[] } };
+    spending.record.fields = spending.record.fields.map((f, i) => ({ ...f, key: `f${i + 1}` }));
+    await edit({ version: 1, language: 'zh', ...spending }, { hasRecords: true });
+    await click(button(/金额/));
+    expect(query('删除')).toBeNull();
+    expect(select(/^金额 数字/).disabled).toBe(true);
+    await click(button(/花在哪/));
+    const options = field('选项，用逗号分开');
+    await type(options, '吃饭，交通');
+    expect(screen.getByText('已经有记录，原来的选项不能删改，只能加')).toBeTruthy();
+    expect(nextOn()).toBe(false);
+    await type(options, '吃饭，交通，购物，其他，看病');
+    await click(button('＋ 再记一项（最多 6 项）'));
+    expect(removes()).toHaveLength(1); // 新加的还能删
+    await type(box('每次记什么', 2), '和谁');
+    const { fields } = (await save()).record;
+    expect(fields.map((f: { key?: string }) => f.key)).toEqual(['f1', 'f2', 'f3', undefined]);
+    expect(fields[1].options).toHaveLength(5);
+  });
+  it('有记录时在更多设置里也不能改成不记', async () => {
+    await edit(water({ daily: { source: 'model', prompt: '写一句' } }), { hasRecords: true });
+    expect(choice('要记东西')).toBeTruthy();
+    expect(radio('不记东西')).toBeNull();
+  });
+  it('存着的内容超过现在的数量上限：按钮上方说清楚是哪里超了，删到够为止', async () => {
+    await edit(water({ record: { fields: Array.from({ length: 7 }, (_, i) => ({ label: `第${i + 1}项`, type: 'text' })) } }));
+    expect(screen.getByText('每次最多记 6 项')).toBeTruthy();
+    expect(nextOn()).toBe(false);
+    await click(button(/第7项/));
+    await click(button('删除'));
+    expect(text()).not.toContain('每次最多记 6 项');
+    expect(nextOn()).toBe(true);
+  });
+  it('存着的提醒时间太多：按钮上方说最多几个，去掉就好', async () => {
+    await edit(water({ remind: { times: ['07:00', '08:00', '09:00', '10:00', '11:00', '12:00', '13:00'], days: [1], text: '喝水' } }));
+    await nexts(3);
+    expect(screen.getByText('最多 6 个时间')).toBeTruthy();
+    expect(nextOn()).toBe(false);
+    await click(removes()[0]);
+    expect(nextOn()).toBe(true);
+  });
+  it('插件是中文的，界面是英文：上限和图标的规则按插件的语言', async () => {
+    setLang('en', true);
+    await edit(water());
+    await click(button('Edit'));
+    expect(screen.getByText('9/30')).toBeTruthy();
+    for (let i = 0; i < 4; i++) await click(button('Next'));
+    expect(sent('POST', PREVIEW).map((x) => x.language)).toEqual(['zh', 'zh']);
+    expect(button('Save').disabled).toBe(false);
+  });
+  it('以前建的插件，什么都不改就保存：内容和原来一样', async () => {
+    const old = {
+      language: 'zh', name: '读书会', icon: { glyph: '书', color: '#2563EB' }, intro: '记读了什么，写书评',
+      record: { fields: [{ key: 'f1', label: '页数', type: 'number', unit: '页' }, { key: 'f2', label: '哪本', type: 'choice', options: ['小说', '历史'] }] },
+      abilities: [{ action: 'add_record', when: '用户说读了多少页时' }, { action: 'ask_model', when: '用户要写书评时', example: '写个书评', prompt: '写两百字', recentDays: 14 }],
+      daily: { source: 'pool', pool: ['开卷有益', '每天十页'], order: 'random' },
+      page: { show: 'text', text: '每周日整理一次' },
+    };
+    await edit({ version: 1, ...old }, { hasRecords: true });
+    expect(title()).toBe('更多设置');
+    expect(await saveFromMore()).toEqual(old);
+  });
+  it('以前只写了"什么时候用"、没写例句的：打了字又删掉，原来的还在', async () => {
+    await edit(summary([{ action: 'add_record', when: '用户说喝了水时' }, { action: 'show_recent', when: '用户问喝了多少时' }]));
+    await next();
+    expect(text()).toContain('以前设好的还在用。写一句平时的说法，就改成听这句');
+    await type(field('记的时候'), '喝');
+    await type(field('记的时候'), '');
+    expect(nextOn()).toBe(true);
+    await type(field('问的时候'), '这周喝了多少');
+    expect((await save()).abilities).toEqual([{ action: 'add_record', when: '用户说喝了水时' }, { action: 'show_recent', example: '这周喝了多少' }]);
+  });
+  it('换了做法又换回来：没碰过的说法和"什么时候用"都还是原来的', async () => {
+    await edit(summary([{ action: 'add_record', when: '用户说喝了水时' }]));
+    await pick(does(0), 'show_recent');
+    expect(button('改好了').disabled).toBe(true); // 换成别的做法，要重新写怎么说
+    await pick(does(0), 'add_record');
+    expect((await saveFromMore()).abilities).toEqual([{ action: 'add_record', when: '用户说喝了水时' }]);
+  });
+  it('带着最近 14 天记录的那一项，换了做法又换回来：还是 14 天', async () => {
+    await edit(writing());
+    await pick(does(0), 'show_recent');
+    await pick(does(0), 'ask_model');
+    expect(tick('带上最近 14 天记过的').checked).toBe(true);
+  });
+  it('插件包里的语言认不出来：按界面的语言，存得上', async () => {
+    await edit(water({ language: 'fr' }), { needsFix: true });
+    expect((await save()).language).toBe('zh');
+  });
+  it('读不出来的旧插件：后端不锁，这里也不锁，才改得好', async () => {
+    await edit(water({ record: { fields: [{ key: 'f1', label: '杯数', type: 'number', unit: '杯' }] } }), { hasRecords: true, needsFix: true });
+    await click(button(/杯数/));
+    expect(select(/^杯数 数字/).disabled).toBe(false);
+  });
+});
```

- [ ] **步骤 2：看着它失败**

运行：`cd web && ./node_modules/.bin/vitest run src/buildersteps.test.tsx`

预期：39 条失败，都因为还没有这个功能：

- 记东西：三个场合按顺序；Scenario 示例和说的话对得上
- Scenario 最后一步也有图：先是图，下面只列 3 条记录，都在同一块里
- 只是给看样子：图和文字旁边都没有「复制」；试写出来的那段才有
- Scenario 下班三问：平时说的那句分给三项；到点提醒那块画出通知和一问一答，放在翻记录前面
- 每天给我一条：卡片，和想看全部内容时
- 先存着：存一件事、看还有什么、安排到从这里拿走为止
- 到点叫我：写明哪几天几点，画出通知；只叫一声，没有「点开，回一句就行」
- 帮我写东西：没试过就是占位文字；用户说的话带上那段内容
- 试写之后换了给它的内容、没再试：最后一步说的话和写出来的是同一次的
- 试写过、没改过要求：最后一步显示试写的结果，能复制；改了要求又变回占位文字
- Scenario 后端发现的问题能直接去改：名字不合格，"去改"回到填名字的那一步，内容都还在
- 到 20 个上限：显示原因，没有"去改"
- 生成样子时后端就说不合格：原因和"去改"照样显示，保存点不了
- 连不上网：说明原因，能重试；保存失败也说明原因，内容还在
- 说法本来就以冒号结尾：后面接内容时不会有两个冒号
- 回去改了再进来，早先取的样子晚到了也不用
- 一页列出全部选项，没有步数；"改好了"回到最后一步，重新生成样子
- 从这里返回也回到最后一步
- Scenario 混着搭：喝水记录的卡片改成让 AI 每天现写，保存后两样都有；最后一步的上一步也回到更多设置
- 混着搭之后又改回来：又认得出是记东西
- 秘书会做什么：加一项、换做法、删一项，最多 3 项
- 自己定的插件也能在这里删掉一项
- 带上记过的内容：让 AI 写时可以带最近几天的
- 不记东西了：要用到记录的几样当场说还差什么
- 收集箱改成不记东西：看不见的"带上还存着的"不会挡着"改好了"
- 收集箱点了"不记东西"又点回来：还带着存着的内容，不会悄悄没了
- 选"整理成任务"：默认带上存着的内容，不然整理不出什么
- 不记东西时，要用到记录的那几项旁边都标出来
- 换了做法又换回原来的：还认得出是哪一类
- 每天那张换成 AI 写、又换回自己写好的：点开还是看全部内容
- 不记东西的插件再加一项：先给"按我的要求写"，不会一加就说还差要记的
- 点开插件看到一段说明：没写时还差一段说明
- Scenario 每周五问一次周报：从这里加提醒，写了问的话才能"改好了"
- 改用我写好的一批：卡片和点开看到的都能选它
- 以前设过带最近 14 天的：写的就是 14 天
- Scenario 混着搭过的插件：直接打开更多设置，内容都在；返回就离开
- 有记录时在更多设置里也不能改成不记
- 换了做法又换回来：没碰过的说法和"什么时候用"都还是原来的
- 带着最近 14 天记录的那一项，换了做法又换回来：还是 14 天

- [ ] **步骤 3：放实现**

```diff
diff --git a/web/src/builder/more.tsx b/web/src/builder/more.tsx
new file mode 100644
index 0000000..5484dd3
--- /dev/null
+++ b/web/src/builder/more.tsx
@@ -0,0 +1,94 @@
+import { ReactNode } from 'react';
+import { Key, t } from '../i18n';
+import { Basics, DailyRequest, Fields, Lines, Talk } from './basics';
+import { Chips, Input, Pick, Remove } from './controls';
+import { Ability, Action, blankAbility, blankField, Daily, PageShow } from './draft';
+import { editDraft, issueAt, useFocusNew } from './edit';
+import { MoreRemind } from './remind';
+import { current } from './state';
+import { Builder } from './useBuilder';
+
+// 更多设置：一页列出全部选项，给想混着搭的人
+type P = { b: Builder };
+const Part = ({ title, children }: { title: string; children: ReactNode }) => <section className="part"><b>{title}</b>{children}</section>;
+// 选了不记东西、这一项却要用到记下的东西：在它旁边标出来
+const UsesSaves = ({ b, path }: P & { path: string }) => issueAt(b, path)?.problem === 'saves' && <span className="error small">{t('pluginBuilderUsesSaves')}</span>;
+
+const does: Record<Action, Key> = { add_record: 'pluginBuilderDoesSave', show_recent: 'pluginBuilderDoesRecent', ask_model: 'pluginBuilderDoesWrite', suggest_tasks: 'pluginBuilderDoesPlan' };
+function AbilityCard({ b, ability: a, index }: P & { ability: Ability; index: number }) {
+  const { abilities, hasRecord } = current(b.state).draft, { limits } = b.info;
+  const edit = (change: Partial<Ability>) => editDraft(b, { abilities: abilities.map((x) => (x.id === a.id ? { ...x, ...change } : x)) });
+  // 整理成任务带的是还存着的全部，天数只表示「带」；让 AI 写带最近几天的，以前设过的照旧，没有就是 7 天
+  const days = a.action === 'suggest_tasks' ? limits.recentDays ?? 31 : a.recentDays || 7;
+  return (
+    <div className="card col">
+      <div className="row between">
+        <Pick name={t('pluginBuilderPartDoes')} value={a.action} options={(Object.keys(does) as Action[]).map((x) => [x, t(does[x])])} onChange={(action) => b.dispatch({ type: 'does', index, action })} />
+        <Remove onClick={() => editDraft(b, { abilities: abilities.filter((x) => x.id !== a.id) })} />
+      </div>
+      <UsesSaves b={b} path={`abilities.${index}.action`} />
+      <Talk b={b} index={index} placeholder={t('pluginBuilderSayHint')} />
+      {(a.action === 'ask_model' || a.action === 'suggest_tasks') && (
+        <>
+          <Input name={t('pluginBuilderRequestLabel')} placeholder={t('pluginBuilderRequestLabel')} value={a.prompt} max={limits.prompt} rows={2} issue={issueAt(b, `abilities.${index}.prompt`)} onChange={(prompt) => edit({ prompt })} />
+          {hasRecord && (
+            <label className="small"><input type="checkbox" checked={a.recentDays > 0} onChange={(e) => edit({ recentDays: e.target.checked ? days : 0 })} />
+              {a.action === 'suggest_tasks' ? t('pluginBuilderWithStored') : t('pluginBuilderWithRecent', { days })}</label>
+          )}
+        </>
+      )}
+    </div>
+  );
+}
+
+export function More({ b }: P) {
+  const { draft: d } = current(b.state), max = b.info.limits.abilities ?? Infinity;
+  const box = useFocusNew(d.abilities.map((a) => a.id));
+  const daily: [Daily, string][] = [
+    ['none', t('pluginBuilderCardNone')], ...(d.hasRecord || d.daily === 'records_summary' ? [['records_summary', t('pluginBuilderCardSummary')] as [Daily, string]] : []),
+    ['pool', t('pluginBuilderCardOwn')], ['model', t('pluginBuilderCardAi')],
+  ];
+  const page: [PageShow, string][] = [
+    ...(d.hasRecord || d.page === 'records' ? [['records', t('pluginBuilderSeeSaved')] as [PageShow, string]] : []),
+    ...(d.daily === 'pool' ? [['pool', t('pluginBuilderSeeLines')] as [PageShow, string]] : []), ['text', t('pluginBuilderSeeText')], ['none', t('pluginBuilderSeeIntro')],
+  ];
+  const setDaily = (v: Daily) => editDraft(b, {
+    daily: v,
+    // 点开看的是写好的内容，卡片却不再用它：换成记过的内容，没有就只剩简介。换成写好的一批、点开还什么都没有：就看全部内容
+    page: v !== 'pool' && d.page === 'pool' ? (d.hasRecord ? 'records' : 'none') : v === 'pool' && !d.hasRecord && d.page === 'none' ? 'pool' : d.page,
+  });
+  return (
+    <>
+      <Part title={t('pluginBuilderPartBasics')}><Basics b={b} /></Part>
+      <Part title={t('pluginBuilderPartSaves')}>
+        {/* 已经有记录的不能改成不记 */}
+        <Chips name={t('pluginBuilderPartSaves')} value={d.hasRecord ? 'yes' : 'no'}
+          options={[['yes', t('pluginBuilderSavesYes')], ...(b.state.recorded.length ? [] : [['no', t('pluginBuilderSavesNo')] as ['no', string]])]}
+          onChange={(v) => editDraft(b, { hasRecord: v === 'yes', fields: v === 'yes' && !d.fields.length ? [blankField()] : d.fields })} />
+        {d.hasRecord && <Fields b={b} />}
+      </Part>
+      <Part title={t('pluginBuilderPartDoes')}>
+        <div className="col" ref={box}>
+          {d.abilities.map((a, i) => <AbilityCard key={a.id} b={b} ability={a} index={i} />)}
+          {d.abilities.length < max && (
+            <button type="button" className="link add" onClick={() => editDraft(b, { abilities: [...d.abilities, { ...blankAbility(), action: d.hasRecord ? 'add_record' : 'ask_model' }] })}>{t('pluginBuilderAddDoes', { max })}</button>
+          )}
+        </div>
+      </Part>
+      <Part title={t('pluginBuilderPartDaily')}>
+        <Chips name={t('pluginBuilderPartDaily')} options={daily} value={d.daily} onChange={setDaily} />
+        <UsesSaves b={b} path="daily.source" />
+        {d.daily === 'pool' && <Lines b={b} />}
+        {d.daily === 'model' && <DailyRequest b={b} />}
+      </Part>
+      <Part title={t('pluginBuilderPartPage')}>
+        <Chips name={t('pluginBuilderPartPage')} options={page} value={d.page} onChange={(v) => editDraft(b, { page: v })} />
+        <UsesSaves b={b} path="page.show" />
+        {d.page === 'text' && (
+          <Input name={t('pluginBuilderSeeText')} placeholder={t('pluginBuilderPageTextHint')} value={d.pageText} max={b.info.limits.pageText} rows={2} issue={issueAt(b, 'page.text')} onChange={(pageText) => editDraft(b, { pageText })} />
+        )}
+      </Part>
+      <Part title={t('pluginBuilderPartRemind')}><MoreRemind b={b} /></Part>
+    </>
+  );
+}
diff --git a/web/src/builder/result.tsx b/web/src/builder/result.tsx
new file mode 100644
index 0000000..2ab2055
--- /dev/null
+++ b/web/src/builder/result.tsx
@@ -0,0 +1,94 @@
+import { Fragment, ReactNode } from 'react';
+import { t } from '../i18n';
+import { Blocks } from '../plugins/Blocks';
+import { PluginBlock } from '../plugins/types';
+import { CardView, Note } from './controls';
+import { purposeOf } from './flow';
+import { Push } from './remind';
+import { current, stepFor, triedFor } from './state';
+import { Builder, Scene } from './useBuilder';
+
+// 最后一步：建好以后是这样。按用户会遇到的场合一块一块画，内容由后端按草稿生成
+
+const Bubble = ({ me, children }: { me?: boolean; children: string }) => <div className={me ? 'msg me' : 'msg'}><div className="bubble">{children}</div></div>;
+
+// 点开插件看到的：有图先画图，下面一条一行，日期只写月和日
+function Page({ blocks }: { blocks: PluginBlock[] }) {
+  const rows = blocks.flatMap((x) => (x.type === 'card_list' ? x.items.map((i) => [i.title ?? i.body ?? '', i.meta]) : x.type === 'text' ? [[x.text, undefined]] : []));
+  return (
+    <div className="card group">
+      {blocks.some((x) => x.type === 'chart') && <div className="blocks"><Blocks blocks={blocks.filter((x) => x.type === 'chart')} plain /></div>}
+      {rows.map(([text, day], i) => <div key={i} className="kv"><span>{text}</span>{day && <span className="weak">{day.replace(/^\d{4}-/, '')}</span>}</div>)}
+    </div>
+  );
+}
+
+function SceneView({ b, scene, request }: { b: Builder; scene: Scene; request?: string }): ReactNode {
+  const { draft, material } = current(b.state), kind = purposeOf(draft);
+  // AI 写的内容：试写过、之后没改过要求就用试写的结果，能复制；不然是后端给的占位文字
+  const tried = request === undefined ? undefined : triedFor(b.state, request);
+  const written = (blocks: PluginBlock[]) => blocks.map((x): PluginBlock => (x.type === 'text' ? { ...x, text: tried?.text ?? x.text, copyable: tried?.text !== undefined } : x));
+  // 用户说的话后面带上给它的内容；显示的是试写结果时，就用试写那次给的。说法本来就以冒号结尾的，不再多加一个
+  const said = (say: string) => {
+    const given = tried?.text === undefined ? material.trim() : tried.material;
+    return request !== undefined && given ? t('pluginBuilderSayWith', { say: say.replace(/\s*[：:]$/, ''), material: given }) : say;
+  };
+  switch (scene.type) {
+    case 'chat': return (
+      <>
+        <b>{t(kind === 'inbox' ? 'pluginBuilderSceneStore' : 'pluginBuilderSceneChat')}</b>
+        {scene.say && <Bubble me>{said(scene.say)}</Bubble>}
+        <Bubble>{scene.reply}</Bubble>
+        <CardView name={draft.name} blocks={request === undefined ? scene.card.blocks : written(scene.card.blocks)} />
+        {scene.alsoAsk && <Note>{t('pluginBuilderAlsoAsk', { text: scene.alsoAsk })}</Note>}
+      </>
+    );
+    case 'daily': return (
+      <><b>{t('pluginBuilderSceneDaily')}</b><CardView name={draft.name} blocks={request === undefined ? scene.card.blocks : written(scene.card.blocks)} /><Note>{t('pluginBuilderSceneDailyNote')}</Note></>
+    );
+    case 'remind': return (
+      <>
+        <b>{t('pluginBuilderSceneRemind')}</b>
+        <Note>{scene.schedule}</Note>
+        <Push draft={draft} text={scene.text} />
+        {scene.answer && <><Note>{t('pluginBuilderSceneRemindNote')}</Note><Bubble>{scene.text}</Bubble><Bubble me>{scene.answer}</Bubble><Bubble>{scene.reply!}</Bubble><CardView name={draft.name} blocks={scene.card!.blocks} /></>}
+      </>
+    );
+    case 'page': return (
+      <>
+        <b>{t(kind === 'log' ? 'pluginBuilderScenePageLog' : kind === 'inbox' ? 'pluginBuilderScenePageInbox' : kind === 'daily' ? 'pluginBuilderScenePageLines' : 'pluginBuilderScenePageOther')}</b>
+        <Page blocks={scene.blocks} />
+        <Note>{t('pluginBuilderOpenOnWeb', { name: draft.name })}</Note>
+      </>
+    );
+    case 'organize': return (
+      <>
+        <b>{t('pluginBuilderSceneOrganize')}</b>
+        {scene.say && <Bubble me>{scene.say}</Bubble>}
+        <Bubble>{scene.list}</Bubble><Bubble me>{scene.agree}</Bubble><Bubble>{scene.done}</Bubble>
+        {scene.card && <CardView name={draft.name} blocks={scene.card.blocks} />}
+      </>
+    );
+    default: return null; // 以后新加的场合：跳过
+  }
+}
+
+export function Result({ b }: { b: Builder }) {
+  const { scenes, rejected = [], failure, saving } = b, { draft } = current(b.state);
+  // AI 写的几段对话和「让 AI 写」的几项一一对应
+  const requests = draft.abilities.filter((a) => a.action === 'ask_model').map((a) => a.prompt);
+  const chats = scenes?.filter((x) => x.type === 'chat' && x.ai) ?? [];
+  const requestFor = (s: Scene) => (s.type === 'chat' && s.ai ? requests[chats.indexOf(s)] : s.type === 'daily' && s.ai ? draft.dailyPrompt : undefined);
+  return (
+    <>
+      {rejected.map((issue, i) => (
+        <div key={i} className="row error" role="alert"><span className="grow">{issue.reason}</span>
+          {stepFor(b.state, issue.path) && <button type="button" className="link" disabled={saving} onClick={() => b.dispatch({ type: 'fix', path: issue.path })}>{t('pluginBuilderFix')}</button>}</div>
+      ))}
+      {failure && <p className="error" role="alert">{failure} {!scenes && <button type="button" onClick={b.reload}>{t('retry')}</button>}</p>}
+      {scenes?.map((scene, i) => <Fragment key={i}><div className="scene"><SceneView b={b} scene={scene} request={requestFor(scene)} /></div></Fragment>)}
+      {(scenes || rejected.length > 0) && <button type="button" className="link add" disabled={saving} onClick={() => b.dispatch({ type: 'more' })}>{t('pluginBuilderMore')}</button>}
+      {!scenes && !failure && !rejected.length && <p className="weak">{t('loading')}</p>}
+    </>
+  );
+}
diff --git a/web/src/builder/steps.tsx b/web/src/builder/steps.tsx
index 47a048e..24caf31 100644
--- a/web/src/builder/steps.tsx
+++ b/web/src/builder/steps.tsx
@@ -5,7 +5,9 @@ import { Basics, DailyRequest, Fields, Lines, Talk, TalkNote, WithExamples } fro
 import { CardView, Input, Label, Note, Options, Toggle } from './controls';
 import { editDraft, issueAt } from './edit';
 import { Step } from './flow';
+import { More } from './more';
 import { LogRemind, RemindSetup, RemindTime } from './remind';
+import { Result } from './result';
 import { current } from './state';
 import { Builder } from './useBuilder';
 
@@ -73,15 +75,15 @@ const WriteSetup = ({ b }: P) => {
   );
 };
 
-const views: Partial<Record<Step, (p: P) => ReactNode>> = {
+const views: Record<Step, (p: P) => ReactNode> = {
   logSetup: ({ b }) => <WithExamples b={b}><Basics b={b} /><Fields b={b} /></WithExamples>,
   logTalk: ({ b }) => <><h3>{t('pluginBuilderTalkTitle')}</h3><Talk b={b} index={0} label={t('pluginBuilderSaySave')} /><Talk b={b} index={1} label={t('pluginBuilderSayAsk')} /><TalkNote b={b} text={t('pluginBuilderTalkHint')} /></>,
   logDaily: LogDaily, logRemind: LogRemind, dailySetup: DailySetup, dailyContent: DailyContent, writeSetup: WriteSetup,
   writeTalk: ({ b }) => <><h3>{t('pluginBuilderTalkTitle')}</h3><Talk b={b} index={0} /><Try b={b} /></>,
   inboxSetup: ({ b }) => <><Basics b={b} /><Talk b={b} index={0} label={t('pluginBuilderSayStore')} /><Talk b={b} index={1} label={t('pluginBuilderSayPlan')} /><TalkNote b={b} text={t('pluginBuilderInboxHint')} /></>,
-  remindSetup: RemindSetup, remindTime: RemindTime,
+  remindSetup: RemindSetup, remindTime: RemindTime, result: Result, more: More,
 };
 export function StepView({ b }: P) {
   const View = b.state.step === null ? Purposes : views[b.state.step];
-  return View && <View b={b} />;
+  return <View b={b} />;
 }
diff --git a/web/src/theme.css b/web/src/theme.css
index 058deee..52dafd1 100644
--- a/web/src/theme.css
+++ b/web/src/theme.css
@@ -172,6 +172,8 @@ input[type=checkbox].switch{appearance:none;flex:none;position:relative;width:44
 .switch:focus-visible{outline:2px solid var(--primary);outline-offset:2px}
 .fieldrow{min-height:48px;padding:4px 12px}.fieldrow>button{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0 8px;padding:6px 0;color:var(--text);text-align:left}.fieldrow>button>.grow{flex:1 0 auto;max-width:100%}
 .remove{flex:none;width:40px;height:40px;padding:0;color:var(--weak);font-size:18px}.unit{flex:0 1 150px;display:flex}.time{gap:0}.time input{width:auto;padding:8px 10px}
+/* 建好以后是这样 */
+.scene{display:flex;flex-direction:column;gap:8px}.scene+.scene,.part+.part{padding-top:16px;border-top:1px solid var(--border)}.part{display:flex;flex-direction:column;gap:10px}
 .builder .msg{margin:0}.builder .group .blocks{padding:12px 16px 4px}.builder .plugincard{gap:6px}
 .push{display:flex;flex-direction:column;gap:10px;max-width:420px;padding:14px 12px 12px;border-radius:12px;background:#0F1011}.push>b{color:#FFF;font-size:20px;text-align:center}.push .notes{display:block;font-size:13px}
 @media (prefers-color-scheme:dark){.push{background:#2A2C31}}
```

- [ ] **步骤 4：全部通过**

运行（三条可以同时跑）：`cd web && ./node_modules/.bin/vitest run`、`./node_modules/.bin/tsc -b --noEmit`、`./node_modules/.bin/oxlint`

预期：775 条通过；类型检查和 lint 没有任何输出。

- [ ] **步骤 5：勾上 `tasks.md` 的对应项，提交**

```bash
git commit -m "网页新建插件：最后一步的样子、更多设置"
```

### Task 8：入口和读不出来的插件（tasks.md 2.7）

**文件：**
- 修改：`web/src/builder.test.tsx`
- 修改：`web/src/i18n.ts`
- 修改：`web/src/pages/PluginDetail.tsx`
- 修改：`web/src/pages/Plugins.tsx`
- 修改：`web/src/plugins.test.tsx`

**接口：**
- 用到：Task 5 的路由 `/plugins/new`、`/plugins/<编号>/edit`。
- 产出：无。

- [ ] **步骤 1：放测试**

```diff
diff --git a/web/src/builder.test.tsx b/web/src/builder.test.tsx
index 1204640..e839b6b 100644
--- a/web/src/builder.test.tsx
+++ b/web/src/builder.test.tsx
@@ -206,3 +206,76 @@ describe('Scenario 后退是上一步，填过的不会白填', () => {
     expect(text()).toContain('你想让它帮你做什么？');
   });
 });
+
+describe('从哪里进', () => {
+  it('Scenario 在电脑上建一个体重插件：列表的「新建插件」，选用途、点例子、一路点到保存，打开它的详情页', async () => {
+    await open('/plugins');
+    await click(screen.getByRole('link', { name: '新建插件' }));
+    expect(path()).toBe('/plugins/new');
+    await click(button(/^记东西，回头看/));
+    await click(choice('体重'));
+    for (let i = 0; i < 4; i++) await next();
+    expect(title()).toBe('建好以后是这样');
+    await click(button('保存'));
+    expect(sent('POST', '/api/plugins/mine')).toEqual([{ language: 'zh', name: '体重记录', icon: { glyph: '重', color: '#2563EB' }, intro: '体重，说一句就记下',
+      record: { fields: [{ label: '体重', type: 'number', unit: '公斤', agg: 'latest' }] },
+      abilities: [{ action: 'add_record', example: '今天早上 62.5 公斤' }, { action: 'show_recent', example: '最近体重怎么样' }], page: { show: 'records' } }]);
+    expect(path()).toBe('/plugins/u-new');
+    await browserBack();
+    expect(path()).toBe('/plugins'); // 不会回到填好的表单，再点一次又建一个
+  });
+  it('从设置页进的插件列表：新建完、看完详情，一路返回还回设置页', async () => {
+    await open('/settings');
+    await click(screen.getByRole('link', { name: /插件/ }));
+    await click(screen.getByRole('link', { name: '新建插件' }));
+    await click(button(/^先存着/));
+    await next();
+    await click(button('保存'));
+    expect(path()).toBe('/plugins/u-new');
+    await click(button('返回'));
+    await click(button('返回'));
+    expect(path()).toBe('/settings');
+  });
+  it('Scenario 只改名字：详情页的「编辑」，记过的和提醒都不变，存好回到详情页', async () => {
+    await open('/plugins', '/plugins/u-1');
+    await click(screen.getByRole('link', { name: '编辑' }));
+    expect(path()).toBe('/plugins/u-1/edit');
+    expect([title(), field('名字').value]).toEqual(['记东西，回头看', '体重记录']);
+    expect(screen.queryByRole('radio', { name: '喝水' })).toBeNull(); // 编辑时没有现成的例子
+    await type(field('名字'), '称重');
+    for (let i = 0; i < 4; i++) await next();
+    await click(button('保存'));
+    const { version, ...rest } = weight;
+    expect([version, sent('PUT', '/api/plugins/mine/u-1')]).toEqual([1, [{ ...rest, name: '称重' }]]);
+    expect(path()).toBe('/plugins/u-1');
+    await browserBack();
+    expect(path()).toBe('/plugins');
+  });
+  it('Scenario 不能新建的用户：看不到两个入口，直接打开也说明还不能', async () => {
+    server.canCreate = false;
+    await open('/plugins');
+    expect(screen.queryByRole('link', { name: '新建插件' })).toBeNull();
+    cleanup();
+    await open('/plugins/u-1');
+    expect(screen.queryByRole('link', { name: '编辑' })).toBeNull();
+    for (const at of ['/plugins/new', '/plugins/u-1/edit']) {
+      cleanup();
+      await open(at);
+      expect(text()).toContain('你还不能新建插件');
+    }
+  });
+  it('读不出来的插件：列表里点它进编辑，当场说哪里不对，改好能存上，回到列表', async () => {
+    server.shelf = [plugin('u-1', { needsFix: true })];
+    server.stored = { 'u-1': { package: { ...weight, name: '一二三四五六七八九十一二三' }, needsFix: true, hasRecords: true } };
+    await open('/plugins');
+    await click(screen.getByRole('link', { name: /体重记录/ }));
+    expect(path()).toBe('/plugins/u-1/edit');
+    expect(text()).toContain('最多 12 个字');
+    expect(button('下一步').disabled).toBe(true);
+    await type(field('名字'), '体重');
+    for (let i = 0; i < 4; i++) await next();
+    await click(button('保存'));
+    expect(sent('PUT', '/api/plugins/mine/u-1')).toHaveLength(1);
+    expect(path()).toBe('/plugins');
+  });
+});
diff --git a/web/src/plugins.test.tsx b/web/src/plugins.test.tsx
index e00b921..2ff4ca9 100644
--- a/web/src/plugins.test.tsx
+++ b/web/src/plugins.test.tsx
@@ -268,13 +268,13 @@ describe('授权没成功，回到列表', () => {
 });
 
 describe('读不出来的自建插件', () => {
-  it('带标签；点开说明要在手机上改，取消不发请求', async () => {
+  it('不能新建插件的用户：带标签；点开说明读不出来，可以删除；取消不发请求', async () => {
     shelf.u1 = [broken()];
     await open('/plugins');
     expect(row('背单词').getByText('需要修改')).toBeTruthy();
     expect(screen.queryByRole('link', { name: /背单词/ })).toBeNull();
     await click(button(/背单词/));
-    expect(dialog().textContent).toContain('这个插件的内容读不出来，请在手机 App 里修改，或者删除它');
+    expect(dialog().textContent).toContain('这个插件的内容读不出来，可以删除它');
     expect(dialog().textContent).toContain('删除后，这个插件和它记下的内容都会删除');
     await click(inDialog('取消'));
     expect(screen.queryByRole('dialog')).toBeNull();
@@ -654,10 +654,9 @@ describe('自建插件的详情', () => {
       expect(dialog().textContent).not.toContain('响');
     });
 
-  it('带「我建的」，能打开、卸载、删除，说明要修改用手机；官方插件没有删除', async () => {
+  it('带「我建的」，能打开、卸载、删除，不能新建的用户没有「编辑」；官方插件没有删除', async () => {
     await open('/plugins/u-7');
     expect(screen.getByText('我建的')).toBeTruthy();
-    expect(screen.getByText('要修改请用手机 App')).toBeTruthy();
     expect(link('打开').getAttribute('href')).toBe('/plugin/u-7');
     expect(button('卸载')).toBeTruthy();
     expect(button('删除')).toBeTruthy();
@@ -665,7 +664,6 @@ describe('自建插件的详情', () => {
     cleanup();
     await open('/plugins/ai-news');
     noButton('删除');
-    expect(screen.queryByText('要修改请用手机 App')).toBeNull();
   });
   it('删除先确认，取消不发请求；确认后回到列表，不再出现，后退也回不到它', async () => {
     await open('/plugins');
```

- [ ] **步骤 2：看着它失败**

运行：`cd web && ./node_modules/.bin/vitest run src/builder.test.tsx src/plugins.test.tsx`

预期：5 条失败，都因为还没有这个功能：

- 不能新建插件的用户：带标签；点开说明读不出来，可以删除；取消不发请求
- Scenario 在电脑上建一个体重插件：列表的「新建插件」，选用途、点例子、一路点到保存，打开它的详情页
- 从设置页进的插件列表：新建完、看完详情，一路返回还回设置页
- Scenario 只改名字：详情页的「编辑」，记过的和提醒都不变，存好回到详情页
- 读不出来的插件：列表里点它进编辑，当场说哪里不对，改好能存上，回到列表

- [ ] **步骤 3：放实现**

```diff
diff --git a/web/src/i18n.ts b/web/src/i18n.ts
index f59d282..88f381a 100644
--- a/web/src/i18n.ts
+++ b/web/src/i18n.ts
@@ -59,8 +59,8 @@ const zh = {
   pluginConnect: '同意并连接{service}', pluginConnected: '已连接{service}', pluginNeedsReauthWarning: '授权已失效，需要重新连接{service}',
   pluginDisconnect: '断开连接',
   pluginDisconnectConfirm: '断开后秘书不能再读写你在{service}里的内容，已经存进去的不会被删除。要彻底取消授权，请到{service}里操作。',
-  pluginDeleteConfirm: '删除后，这个插件和它记下的内容都会删除', pluginEditOnPhone: '要修改请用手机 App',
-  pluginNeedsFixHint: '这个插件的内容读不出来，请在手机 App 里修改，或者删除它', linkOpenFailed: '打不开这个链接',
+  pluginDeleteConfirm: '删除后，这个插件和它记下的内容都会删除',
+  pluginNeedsFixHint: '这个插件的内容读不出来，可以删除它', linkOpenFailed: '打不开这个链接',
   viewOriginal: '查看原文', search: '搜索', pluginDailyCardLabel: '每日卡片', pluginOpenPlugin: '打开插件',
   connectDenied: '你在{service}里取消了授权', connectUnavailable: '{service}暂时连不上，请稍后再试',
   connectSetupFailed: '在{service}里准备笔记表失败，请稍后重试', connectExpired: '链接已失效，请重新连接',
@@ -152,8 +152,8 @@ const en: Record<Key, string> = {
   pluginConnect: 'Agree and connect {service}', pluginConnected: 'Connected to {service}',
   pluginNeedsReauthWarning: 'Authorization expired, reconnect {service}', pluginDisconnect: 'Disconnect',
   pluginDisconnectConfirm: 'After disconnecting, the assistant can no longer read or write in your {service}. Content already saved there will not be deleted. To revoke access completely, do it in {service}.',
-  pluginDeleteConfirm: 'Deleting removes this plugin and everything it recorded.', pluginEditOnPhone: 'Use the mobile app to edit it',
-  pluginNeedsFixHint: "This plugin can't be read. Fix it in the mobile app, or delete it", linkOpenFailed: "Couldn't open this link",
+  pluginDeleteConfirm: 'Deleting removes this plugin and everything it recorded.',
+  pluginNeedsFixHint: "This plugin can't be read. You can delete it", linkOpenFailed: "Couldn't open this link",
   viewOriginal: 'View original', search: 'Search', pluginDailyCardLabel: 'Daily card', pluginOpenPlugin: 'Open plugin',
   connectDenied: 'You cancelled authorization in {service}',
   connectUnavailable: '{service} is temporarily unavailable. Please try again later',
diff --git a/web/src/pages/PluginDetail.tsx b/web/src/pages/PluginDetail.tsx
index 81ca32c..1e30d28 100644
--- a/web/src/pages/PluginDetail.tsx
+++ b/web/src/pages/PluginDetail.tsx
@@ -21,6 +21,7 @@ const refusals = new Map<string | null, Key>([
 function Detail({ id }: { id: string }) {
   const path = `/plugins/${encodeURIComponent(id)}`;
   const { data, error, status, reload } = useLoad<Info>(path);
+  const canCreate = useLoad<{ canCreate: boolean }>('/plugins/builder').data?.canCreate === true; // 没取到就当不能，不提示
   const { busy, error: failure, run, reset, mine } = useAction();
   useComeback(() => { if (!busy) void reload(); }); // 正在装卸的，做完自己会重取
   const [connect, setConnect] = useConnectResult();
@@ -122,9 +123,9 @@ function Detail({ id }: { id: string }) {
                   onClick={(e) => { if (busy) e.preventDefault(); }}>{t('pluginOpen')}</Link>}
               {!toConnect && plugin.installed && plugin.needsAccount &&
                 <button disabled={busy} onClick={() => setAsking('disconnect')}>{t('pluginDisconnect')}</button>}
+              {plugin.mine && canCreate && <Link to={`${path}/edit`} state={state} aria-disabled={busy} onClick={(e) => { if (busy) e.preventDefault(); }}>{t('pluginEdit')}</Link>}
               {plugin.installed && <button disabled={busy} onClick={() => setAsking('uninstall')}>{t('pluginUninstall')}</button>}
               {plugin.mine && <button className="error" disabled={busy} onClick={() => setAsking('remove')}>{t('remove')}</button>}
-              {plugin.mine && <p className="weak">{t('pluginEditOnPhone')}</p>}
             </div>
           </>
         )}
diff --git a/web/src/pages/Plugins.tsx b/web/src/pages/Plugins.tsx
index 368d835..3ea8d40 100644
--- a/web/src/pages/Plugins.tsx
+++ b/web/src/pages/Plugins.tsx
@@ -13,6 +13,7 @@ import { PageHeader } from './PageHeader';
 
 export function Plugins() {
   const { data, error, reload } = useLoad<PluginSummary[]>('/plugins');
+  const canCreate = useLoad<{ canCreate: boolean }>('/plugins/builder').data?.canCreate === true; // 没取到就当不能，不提示
   const [connect] = useConnectResult();
   // from：从哪个入口进来的，返回去那里。不用上一页：上一页可能是详情，也可能是第三方的授权页
   const { state } = useLocation();
@@ -44,6 +45,7 @@ export function Plugins() {
         </span>
       </>
     );
+    if (p.needsFix && canCreate) return <li key={p.id}><Link className="open" to={`${detail}/edit`} state={state}>{body}{chevron}</Link></li>;
     if (p.needsFix) {
       // 内容读不出来，它的详情和页面都打不开
       return (
@@ -71,7 +73,9 @@ export function Plugins() {
 
   return (
     <div className="page">
-      <PageHeader title={t('pluginsTitle')} onBack={() => navigate(state?.from ?? '/')} />
+      <PageHeader title={t('pluginsTitle')} onBack={() => navigate(state?.from ?? '/')}>
+        {canCreate && <Link to="/plugins/new" state={state}>{t('pluginBuilderNew')}</Link>}
+      </PageHeader>
       <div className="plugins">
         {/* 这里不知道是哪家服务，说不出更具体的原因 */}
         {connect !== null && <p className="error" role="alert">{t(connect === 'linkExpired' ? 'connectExpired' : 'errorGeneric')}</p>}
```

- [ ] **步骤 4：全部通过**

运行（三条可以同时跑）：`cd web && ./node_modules/.bin/vitest run`、`./node_modules/.bin/tsc -b --noEmit`、`./node_modules/.bin/oxlint`

预期：780 条通过；类型检查和 lint 没有任何输出。

- [ ] **步骤 5：勾上 `tasks.md` 的对应项，提交**

```bash
git commit -m "网页：插件列表能新建，详情能编辑，读不出来的能改也能删"
```

### Task 9：文档（tasks.md 3.1）

**文件：**
- 修改：`README.md`
- 修改：`docs/architecture.md`
- 修改：`openspec/design.md`
- 修改：`openspec/prd.md`

- [ ] **步骤 1：改文档**

```diff
diff --git a/README.md b/README.md
index 45cdf7b..ea32480 100644
--- a/README.md
+++ b/README.md
@@ -6,7 +6,7 @@
 
 ## 网页版
 
-电脑上可以用浏览器打开 <https://mysecretary.curryxu.com>，和 App 用同一套账号（账号、登录页和用户协议在 <https://curryxu.com>，代码在 curryxu 仓库）。目前支持聊天、日历和任务详情（勾选完成、删除日级任务）、按月复盘、设置和新手引导、意见反馈、关于、注销账号、复制、使用插件（安装卸载、连接账号、插件页、聊天里的插件卡片和每日卡片）；头像选择和 App 同步。新建和修改自建插件、语音、充值、到点提醒和写入系统日历还没有。
+电脑上可以用浏览器打开 <https://mysecretary.curryxu.com>，和 App 用同一套账号（账号、登录页和用户协议在 <https://curryxu.com>，代码在 curryxu 仓库）。目前支持聊天、日历和任务详情（勾选完成、删除日级任务）、按月复盘、设置和新手引导、意见反馈、关于、注销账号、复制、使用插件（安装卸载、连接账号、插件页、聊天里的插件卡片和每日卡片、新建和修改自己的插件）；头像选择和 App 同步。语音、充值、到点提醒和写入系统日历还没有。
 
 ## 下载安装（Android）
 
diff --git a/docs/architecture.md b/docs/architecture.md
index d918b33..0189d77 100644
--- a/docs/architecture.md
+++ b/docs/architecture.md
@@ -178,7 +178,7 @@ frontend/lib/
 
 ### 网页版（`web/`）
 
-React 单页应用，和 App 调同一套 `/api` 接口，目前有聊天、日历、任务详情、按月复盘（`/review`）、设置、新手引导、意见反馈、关于、注销账号、复制、测试账户和插件（列表 `/plugins`、详情 `/plugins/<编号>`、插件页 `/plugin/<编号>`、聊天里的插件卡片和每日卡片；页面在 `src/pages/`，积木和卡片在 `src/plugins/`）。聊天用 `fetch` 读 SSE 流；登录用登录服务的 Cookie，脚本读不到令牌。人离开再回来时重取看得到的内容（`src/comeback.ts`）。后端的 `web-static.ts` 提供打包产物并给页面加 CSP（脚本只允许同源）；没有产物时不启用。
+React 单页应用，和 App 调同一套 `/api` 接口，目前有聊天、日历、任务详情、按月复盘（`/review`）、设置、新手引导、意见反馈、关于、注销账号、复制、测试账户和插件（列表 `/plugins`、详情 `/plugins/<编号>`、插件页 `/plugin/<编号>`、聊天里的插件卡片和每日卡片、新建 `/plugins/new` 和编辑 `/plugins/<编号>/edit`；页面在 `src/pages/`，积木和卡片在 `src/plugins/`，新建和编辑的步骤、检查、代填在 `src/builder/`，照手机搬，用例和样例也同一份）。聊天用 `fetch` 读 SSE 流；登录用登录服务的 Cookie，脚本读不到令牌。人离开再回来时重取看得到的内容（`src/comeback.ts`）。后端的 `web-static.ts` 提供打包产物并给页面加 CSP（脚本只允许同源）；没有产物时不启用。
 
 ## 7. 部署架构（AWS）
 
diff --git a/openspec/design.md b/openspec/design.md
index 9850461..bf3bc3a 100644
--- a/openspec/design.md
+++ b/openspec/design.md
@@ -129,7 +129,8 @@
 - **账号页面**：`/settings`（设置，退出在这里）、`/onboarding`（注册后的两步引导：问候时间、睡眠和工作时段）、`/feedback`、`/about`、`/review`（按月复盘，入口在设置页点数下面，见第 4d 节）（`web/src/pages/`）。预置头像和手机端是同一套（`web/src/avatar.tsx`）。
 - **测试模式**：登录后的页面顶部有常驻横条，带「切回我的账户」（`web/src/TestBanner.tsx`）。
 - **复制**：消息、插件卡片、插件页的文字和提示条、任务备注旁有复制按钮（`web/src/copy.tsx`）；标明能复制的文字下方一直显示「复制」。
-- **插件**：入口是主页顶栏和设置页的「插件」。`/plugins` 是列表，分「已安装」和「还没安装」，已安装的点开进插件页、「管理」进详情；`/plugins/<编号>` 是详情，装卸、连接和断开账号、删除自建插件，操作按钮在「数据存在哪」「它会」「它碰不到」之后；`/plugin/<编号>` 是插件页，没安装时转到详情页（`web/src/pages/`）。授权在当前标签页打开第三方页面。没有新建和修改自建插件。
+- **插件**：入口是主页顶栏和设置页的「插件」。`/plugins` 是列表，分「已安装」和「还没安装」，已安装的点开进插件页、「管理」进详情；`/plugins/<编号>` 是详情，装卸、连接和断开账号、删除自建插件，操作按钮在「数据存在哪」「它会」「它碰不到」之后；`/plugin/<编号>` 是插件页，没安装时转到详情页（`web/src/pages/`）。授权在当前标签页打开第三方页面。
+- **新建、编辑自己的插件**：`canCreate` 为真时，列表右上角有「新建插件」（`/plugins/new`），自己建的详情里有「编辑」（`/plugins/<编号>/edit`），点「需要修改」的也进编辑，右上角能删。步骤、每一步的检查、代填和文字照手机搬（`web/src/builder/`，见第 5 节）；网页自己的：浏览器的后退等于「上一步」，改过没保存的离开前先问，没保存的留在这个标签页里（`sessionStorage` 的 `pluginDraft:<用户编号>:<插件编号或 new>`），刷新、去登录再回来接着填；提醒写明是手机响、网页不响。
 - **插件卡片**：聊天气泡里显示插件名、内容和「打开插件」，和插件页用同一套积木组件（`web/src/plugins/PluginCard.tsx`、`Blocks.tsx`）。
 - **每日卡片**：打开主页时在问候之后显示，每个浏览器每个账户每天一次，记在 `localStorage` 的 `dailyCards:<用户编号>`（`web/src/plugins/daily.ts`）。
 - **其他页面**：`/login`、`/register`、`/forgot-password`（右上角切换语言）、`/legal/terms`、`/legal/privacy`（沙盒 iframe 展示）、`/legal/reconfirm`。
@@ -189,7 +190,7 @@
 - **账号连接状态变了**：在这台手机上连接、重新连接或断开账号之后，插件页重新取；发现授权过期、或者在别处断开时不重取，页面上没记下的内容还在（`providers/plugin_page_provider.dart`）。
 - **聊天里的插件卡片**：随助手消息一起保存，在气泡里画出，点开进插件页或插件详情页（`pages/chat/widgets/message_bubble.dart`）。
 - **卡片可以带专供复制的全文**：卡片格式有一个可选字段 `copy_text`（不超过 2000 字，计入整份说明书的 64 KB 上限），不显示在卡片上、不朗读、不交给模型，只在长按复制时用；没有这个字段的卡片按显示的内容复制。飞书笔记在笔记比卡片显示的更长时填它，插件页上全文合计有上限（`backend/src/plugins/feishu-notes/feishu-notes.page.ts`）；聊天里搜笔记、看最近的笔记，以及「记一条」之后的确认卡片，也在笔记比卡片显示的更长时填它（`feishu-notes.provider.ts`）。规格见 `user/copy-text`，复制的交互见第 4c 节。
-- **新建、编辑插件的文字用大白话**：界面和后端返回的原因里不出现内容池、提示词、记录本、插件页、模型（英文 pool、prompt、record book、plugin page、model），由 `test/l10n_parity_test.dart` 和 `recipe-package.spec.ts` 检查。
+- **新建、编辑插件的文字用大白话**：界面和后端返回的原因里不出现内容池、提示词、记录本、插件页、模型（英文 pool、prompt、record book、plugin page、model），由 `test/l10n_parity_test.dart` 和 `recipe-package.spec.ts` 检查。网页用同样的键，和手机逐字比（`web/src/sharedtexts.test.ts`）：手机改了一句，网页也要改，不然 PR 过不了。
 - **外部链接**只用系统浏览器打开，只认 http 和 https（`services/link_opener.dart`）。
 - **每日卡片**：装了插件的用户每天第一次打开聊天页时显示；同一台设备同一天显示过就不再请求（`services/plugin_daily_cards.dart`）。
 
diff --git a/openspec/prd.md b/openspec/prd.md
index 16693b6..e4eb6b8 100644
--- a/openspec/prd.md
+++ b/openspec/prd.md
@@ -11,7 +11,7 @@
 - **用户**：个人用户；界面和助手支持中文和英文（`user/language`）。
 - **怎么开始**：账号在 curryxu.com（邮箱加验证码注册、自己取昵称，和博客共用），之后在秘书里可以改昵称和秘书的名字；昵称和 curryxu.com 账号共用，改一处另一处跟着变（测试账户的昵称除外）；第一次进入秘书先走一遍基础设置（时区、问候时间、睡眠和工作时段、日历权限、任务提醒），然后在聊天里排日程。
 - **平台**：官方只提供 Android 安装包，发布在 GitHub Releases；iOS 工程在仓库里，没有对外发布，作者用 Xcode 直接装自己的 iPhone（见第 5 节）。另有网页版，和 App 用同一套账号、同一段对话，功能范围见第 5 节。
-- **插件**：官方插件目录里的插件装上后，可以给秘书增加能力、在聊天里出卡片、有自己的页面；官方插件由我们自己写，目前有「每日AI新闻」、「飞书笔记」（需要连接飞书账号，只对白名单用户可见）和拆解方案类插件（如《表达力 12 周》，只对界面语言相同的用户可见）；白名单用户还可以在 App 内按用途一步步自建插件、只供自己使用（见第 3 节 `plugin`）。
+- **插件**：官方插件目录里的插件装上后，可以给秘书增加能力、在聊天里出卡片、有自己的页面；官方插件由我们自己写，目前有「每日AI新闻」、「飞书笔记」（需要连接飞书账号，只对白名单用户可见）和拆解方案类插件（如《表达力 12 周》，只对界面语言相同的用户可见）；白名单用户还可以在 App 和网页上按用途一步步自建插件、只供自己使用（见第 3 节 `plugin`）。
 - **运营**：云端服务是作者个人运营的，不承诺长期可用（README）。想连自己的后端要自己部署。
 
 ## 2. 核心原则
@@ -71,7 +71,7 @@
 | 设置、新手引导、反馈、关于、注销账号、测试账户 | 有 | 代码相同 | 有（引导只有问候时间、睡眠和工作时段两步，设置里没有日历权限和任务提醒） |
 | 复制消息、插件卡片和任务备注 | 有 | 代码相同 | 有 |
 | 语音输入与朗读 | 有 | 代码相同 | 无 |
-| 插件 | 有 | 代码相同 | 能用：列表、详情和装卸、账号连接、插件页、聊天卡片和每日卡片；新建和修改自建插件只能在手机上 |
+| 插件 | 有 | 代码相同 | 能用：列表、详情和装卸、账号连接、插件页、聊天卡片和每日卡片、新建和修改自建插件（设好的提醒在手机上响，网页不响） |
 | 同步系统日历 | 有 | 有（iOS 用 EventKit，需要用户授予完整访问，`calendar/sync`） | 无 |
 | 任务到点通知 | 有 | 有（`notification/task-reminder`） | 无 |
 | 插件到点提醒 | 有 | 有（`notification/plugin-reminder`，变更 `add-plugin-reminders`） | 不响；插件页和详情上写着几点「手机提醒你」，回答过的，问和答在聊天记录里看得到 |
@@ -89,7 +89,7 @@
 - **iOS 上的支付宝充值、苹果内购**：见第 5 节；等 iOS 上架时再做。
 - **手动切换深浅色**：App 内没有这个入口，只跟随系统（`user/appearance`）。
 - **用昵称登录**：登录只用邮箱加密码（登录服务的规定）。
-- **连接第三方账号、对外部开发者开放插件**：飞书笔记（`add-feishu-notes-plugin`，2026-12-22 上线）需要连接飞书账号，只对白名单用户可见；其余官方插件不连任何第三方账号。官方插件由我们自己写；白名单用户可以在 App 里按用途一步步自建只给自己用的插件（`add-plugin-recipes`、`redesign-plugin-builder`）；上架给别人用、对外部开发者开放还没做（以后的变更 `add-plugin-market`）。
+- **连接第三方账号、对外部开发者开放插件**：飞书笔记（`add-feishu-notes-plugin`，2026-12-22 上线）需要连接飞书账号，只对白名单用户可见；其余官方插件不连任何第三方账号。官方插件由我们自己写；白名单用户可以在 App 和网页上按用途一步步自建只给自己用的插件（`add-plugin-recipes`、`redesign-plugin-builder`）；上架给别人用、对外部开发者开放还没做（以后的变更 `add-plugin-market`）。
 - **插件读写任务和日程**：插件拿到的上下文只有用户编号、时区、语言和当前时间，插件模块不引用任务服务（`backend/src/plugins/plugin.types.ts`）；任务内容的编辑仍只走聊天（含页面内嵌聊天框），插件没有这个能力。
 - **在界面上编辑任务内容（创建、修改、拆解）**：只走聊天，见第 2 节原则 1。页面上可直接做的只有勾选完成和删除日级任务。
 - **测试账户**：作者自用的内部工具，不是给用户的功能；只有配置名单里的用户在「我的」页（网页是设置页）看得到入口，App 在测试模式下不写系统日历、不发本地通知（`auth/test-account`、`user/test-account-mode`）。
```

- [ ] **步骤 2：检查**

运行：`grep -rn "只能在手机上\|没有新建和修改自建插件\|要修改请用手机" openspec/prd.md openspec/design.md README.md docs web/src`（预期没有输出）

- [ ] **步骤 3：勾上 `tasks.md` 的 3.1，提交**

```bash
git commit -m "文档：网页上能新建和修改自己的插件"
```

### Task 10：收尾检查（tasks.md 3.2、3.3，主会话做）

- [ ] **步骤 1：** 网页测试、类型、构建、lint 和部署脚本的测试全跑一遍，把通过数写进 `tasks.md`。
- [ ] **步骤 2：** 连本机真实的后端走一遍「这份计划验证过什么」里的几件事，逐项写进 `tasks.md`。
- [ ] **步骤 3：** 真 Chrome 里对照原型，浅色和深色、中文和英文、1280、390、320 宽；iPhone 模拟器的 Safari 里走一遍。
