# 两端共用的接口和文案（实现用；行为以 specs/plugin/market/spec.md 为准，做法见 design.md）

## 接口（都要登录，前缀 /api）

- `GET /plugins/builder`：在现有字段外多 `market: boolean`。false（或没有这个字段）时两端不出现任何市场入口和作者区。
- `GET /plugins/market` → `{ items: MarketItem[], canReview: boolean, pending: number, reports: number }`。`MarketItem` = 现有的插件摘要（和 `GET /plugins` 的一行同形）加 `authorName: string`。
- `GET /plugins` 里装过的市场插件（编号 `m-` 开头）同样带 `authorName`。
- `GET /plugins/:id`：`m-` 插件在现有详情外多 `market: { authorName: string, state: 'listed'|'delisted'|'blocked', reason: string|null }`；其他插件没有这个字段。装卸用现有接口。
- `GET /plugins/market/mine/:pluginId`（自己的插件）→ `{ id: string|null, state: 'none'|'listed'|'delisted'|'blocked', pending: boolean, rejectReason: string|null, blockReason: string|null, authorName: string|null }`。`authorName` 用来预填输入框。
- `PUT /plugins/market/mine/:pluginId/submission` `{ authorName }` → 204；400 `{ message }`（直接显示）。
- `DELETE /plugins/market/mine/:pluginId/submission` → 204（撤回）。
- `DELETE /plugins/market/mine/:pluginId/listing` → 204（作者下架）。
- `POST /plugins/market/:id/report` `{ text }`（1–200 字）→ 204；400 `{ message }`。
- 审核页：`GET /plugins/market-review/page` 和 `POST /plugins/market-review/actions`，和插件页接口同形。两端直接打开现有插件页路由 `/plugin/market-review`，不写新页面；这个编号的插件页**不显示「管理」**。

## 界面

- 插件列表页：`builder.market` 为 true 时顶部有「我的插件 / 市场」切换，默认「我的插件」（原来的内容不变）。网页的市场一侧地址是 `/plugins?tab=market`（不新增路由）；手机不新增路由。
- 市场一侧：搜索框（本地按名字、简介、作者名过滤，不分大小写）；列表行显示图标、名字、简介、作者，已装的标「已安装」，点开进现有详情页；`canReview` 时底部一行「审核」，打开 `/plugin/market-review`。
- 详情页，自己的插件（`mine` 且 `builder.market`）：一块「插件市场」：状态一行，加按状态给的按钮。
  - `pending`：状态「审核中」（`state==='listed'` 时「已上架，新版审核中」）；按钮「撤回申请」。
  - 否则按 `state`：none「还没上架」+「申请上架」；listed「已上架」+「提交新版本」「下架」；delisted「已下架」+「申请上架」；blocked「被下架：{blockReason}」+「申请上架」。
  - `rejectReason` 非空另起一行「没通过：{rejectReason}」。
  - 「下架」在 listed（不管是否 pending）时给，要确认。
  - 「申请上架」「提交新版本」弹出作者名输入（预填 authorName）和一句提醒，提交后重取状态；400 的 message 显示在弹窗或页面上。
- 详情页，市场插件（有 `market` 字段）：简介下「作者：{authorName}」；`delisted` 显示「已下架，不会再更新」，`blocked` 显示「已下架，暂停使用：{reason}」（reason 为 null 时只写「已下架，暂停使用」）；不在市场（非 listed）且没装时不给「安装」；已装时给「反映问题」，弹窗输入最多 200 字，成功后提示「已收到」。市场插件没有「编辑」「删除」。
- 删除自己的插件的确认框：它在市场上（`state==='listed'`）时多一句「市场上的也会一起下架，装了的人照常能用」。
- 注销账号的确认文字补一句：「你上架到插件市场的插件会下架。」

## 文案（中 / 英）

| 键意 | 中文 | English |
|---|---|---|
| 切换 | 我的插件 / 市场 | My plugins / Market |
| 搜索框 | 搜插件名、简介、作者 | Search name, description or author |
| 空市场 | 市场里还没有插件 | Nothing in the market yet |
| 没搜到 | 没找到 | No matches |
| 作者 | 作者：{name} | By {name} |
| 审核入口 | 审核 | Review |
| 审核副标题 | 待审核 {pending} · 问题反映 {reports} | {pending} to review · {reports} reports |
| 作者区标题 | 插件市场 | Plugin market |
| 状态 | 还没上架 / 审核中 / 已上架 / 已上架，新版审核中 / 已下架 / 被下架：{reason} | Not listed / In review / Listed / Listed, new version in review / Unlisted / Removed by reviewer: {reason} |
| 没通过 | 没通过：{reason} | Not approved: {reason} |
| 按钮 | 申请上架 / 提交新版本 / 撤回申请 / 下架 | Submit to market / Submit new version / Withdraw / Unlist |
| 作者名输入 | 作者名（别人看得到） | Author name (public) |
| 申请提醒 | 通过后，别人能看到插件里的全部文字。不要写个人信息。 | Once approved, others can see all the text in this plugin. Don't include personal information. |
| 提交 | 提交 | Submit |
| 下架确认 | 下架后市场里看不到了，已经装了的人照常能用。 | It will leave the market. People who installed it can keep using it. |
| 已下架提示 | 已下架，不会再更新 | No longer listed. It won't be updated |
| 停用提示 | 已下架，暂停使用：{reason} / 已下架，暂停使用 | Removed and disabled: {reason} / Removed and disabled |
| 反映问题 | 反映问题 | Report a problem |
| 反映提示 | 哪里有问题？只有审核的人看得到 | What's wrong? Only reviewers can see this |
| 反映成功 | 已收到 | Received |
| 删除多一句 | 市场上的也会一起下架，装了的人照常能用。 | It will also leave the market. People who installed it can keep using it. |
| 注销多一句 | 你上架到插件市场的插件会下架。 | Plugins you listed in the market will be removed. |
