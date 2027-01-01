# 目标分层实现计划（界面部分）

规格：`specs/task/goal-levels/spec.md`。图：/tmp/pm-specs-1231/goal-levels-v3.html（照图做）。

## 约束
仓库公开，测试里用编的目标名。TDD。只跑相关测试文件（`--maxWorkers=2`；flutter 用 `lockf -k /tmp/mysecretary-heavy.lock`）。只改自己目录，提交写明路径，中文信息，结尾 `Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>`。不 push、不加依赖、不加使用统计。

## 接口
`GET /api/tasks/review?view=|period=[&focus=<目标编号>]` 原有字段不变，另加：
```ts
current: boolean;  // 今天在这一期里；代替原来用 next===null 判断「当前这一期」
future: boolean;   // 这一期还没开始
goalTree?: {
  level: number;                 // 本级：1年 5季 2月 3周
  goals: TreeGoal[];             // 本级卡片，最多 20（focus 的一定在里面）
  total: number; achieved: number; unconfirmed: number;  // 只数本级
  standalone: TreeGoal[];        // 单独的下一级，最多 20
  standaloneTotal: number;
};
type TreeGoal = ReviewGoal /* 原有字段 */ & { upper: {id: string; title: string} | null; children: Child[]; skipped: Child[] };
type Child = { id: string; title: string; level: number; outcome: string; period: string /* 2027-Q1、2027-01、2027W02 */; periodEnd: string /* 到期日，周目标的「到X月X日」用它 */ };
```
`goalTree` 没有（发版间隙的旧服务端）时：本级卡片用原来的 `goals`，其余为空。

## 页面
顺序：之前到期还没确认（不变）、本级、单独的下一级、以后到期（不变）、其余不变。
- 本级标题沿用现有「达成 x/y」标题，数字改用 goalTree 的；去掉「包含这期间到期的更小目标」那句。本级和单独都为空且 current 时才写怎么定目标。
- 卡片：标题（点进详情）、一行说明（沿用现有写法），有 upper 时多一行「算在「X」里 ›」点进 `/task/X`；三个结果按钮照旧。
- children 非空画方框：头「里面的{季|月|周}目标 · 达成 a / b」，每行：时间前缀（第一季 / 1月 / 到1月17日）+ 标题，右边结果（进行中、达成了、没做到、还没确认）和 ›。点行跳到 child.period，带 focus=child.id。
- skipped 非空：方框最下「还有 N 个{月|周}目标 展开」，按级别分行，展开后列法同上。children 为空只有 skipped 时也画方框（不写达成头）。
- 单独：标题「单独的{季|月|周}目标」，卡片同上但没有方框。超过 20 写「还有 N 个」（N = standaloneTotal - 列出数；本级同理用 total）。
- 跳过去后：带 focus 的卡片描主色边框并滚到看得见。
- future 为真：不写「到今天为止」那类话，不显示秘书的建议和没有内容的空状态；previous 服务端给，能翻回。
- 返回：网页跳转用 push（切换、翻页仍 replace），浏览器后退和页内返回回到原来那一期；手机 push 一个带 period、focus 的复盘页。
- 标题很长要换行不溢出；320 宽、大字号有测试。文案中英文。
英文：Quarterly/Monthly/Weekly goals inside · a / b achieved；N more monthly goals；Show；Standalone quarterly goals；Part of “X”。
