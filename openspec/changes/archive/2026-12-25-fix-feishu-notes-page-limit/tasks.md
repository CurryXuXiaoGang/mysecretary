## 1. 后端：分组封顶

- [x] 1.1 在 `backend/src/i18n/messages.ts` 新增 `plugin.feishuNotes.earlier`（中文「更早」，英文「Earlier」）。验证：`backend/src/i18n/messages.spec.ts` 通过（它检查每条文案中英文齐全、英文里没有汉字）。
- [x] 1.2 在 `backend/src/plugins/feishu-notes/feishu-notes.page.ts` 里，`groupNotesByDate` 之后加一步：分组数超过 `⌊(PLUGIN_LIMITS.pageBlocks − 1) ÷ 2⌋`（目前 29）时，保留最新的「上限 − 1」组，其余所有分组的笔记按原顺序并成一组，组标题用 `plugin.feishuNotes.earlier`；不超过时不动。先写测试看它失败，再改实现。验证：`feishu-notes.page.spec.ts` 新增用例通过——30 条笔记落在 30 个不同日期：整页过 `validatePage`、积木数不超过 60、有 28 个日期组加 1 个「更早」组、「更早」里是最早的 2 条、30 条笔记全部出现、每组内最新在前；30 条落在 29 个日期：29 组、没有「更早」、与改动前的页面完全相同（积木数 59）；29 个日期加 1 条记录时间未知：28 个日期组加 1 个「更早」，「更早」里有第 29 个日期的笔记和那条未知的、没有单独的「未知日期」组；英文界面：标题是 `Earlier`、整页没有汉字；30 条各 2000 字、落在 30 个不同日期的最坏情况：整页过 `validatePage`，带全文的仍不超过 24 KB。
- [x] 1.3 确认「写一条」提交后刷新的页面也受益。验证：`feishu-notes.page.spec.ts`（现有的 `handleAction` 测试也在这里）新增用例通过——最近 30 条笔记落在 30 个不同日期时，`handleAction` 处理 `add_note` 返回的页面过 `validateActionResult`，toast 仍是「已记到飞书」。
- [x] 1.4 后端整体检查。验证：在 `backend/` 下 `./node_modules/.bin/vitest run`（不要和前端测试并行跑）全部通过，`./node_modules/.bin/tsc --noEmit -p tsconfig.build.json` 无输出。

## 2. 校验

- [x] 2.1 校验本变更。验证：`openspec validate fix-feishu-notes-page-limit --strict` 通过。

## 3. 部署后确认

- [x] 3.1 部署后确认。验证：后端部署流水线成功；开发者在手机上打开飞书笔记插件页，页面正常显示、分组和之前一样（线上笔记不够 30 个不同日期，复现不了「更早」，那部分由 1.2 的测试保证）。
