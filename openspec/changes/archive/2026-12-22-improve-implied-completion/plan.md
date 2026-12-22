# 改进隐含完成识别 实施计划

> **给执行者：** 必须使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 逐个 Task 执行。步骤用 `- [ ]` 勾选。每个 Task 结束时，把 `tasks.md` 里对应编号的复选框一并勾上（对应关系见下表）。

**目标：** 用户的话在意思上表明某件事做完了，助手一次就把对应任务标记完成，不用用户再补一句。

**思路：** 只改系统提示词（中英各一份）里的规则 10、11：把"列几个说法"改成"按意思判断"，补上时间推理、"这个/那个"指代、拿不准时选最像的并说明、四条不标记的边界。因为仓库里没有真模型的行为测试，所以先写一个一次性的评估脚本（接真实 Claude——本机连不上 DeepSeek，所以用 Claude 作代理——和 stub 任务服务）量出改前基线，改完再量，以结果为准。

**技术栈：** NestJS + TypeScript、LangChain.js、vitest；评估脚本直接调 `LlmService.streamChat`，不起 HTTP 服务、不连数据库。

**规格：** `openspec/changes/improve-implied-completion/specs/chat/assistant-behavior/spec.md`（要求本身）和同目录的 `design.md`（为什么只改提示词、通过线怎么定）。

## 与 tasks.md 的对应

| 本计划 | tasks.md | 内容 |
|---|---|---|
| Task 1 | 1.1、1.2、1.3 | 评估脚本、说法清单、改前基线 |
| Task 2 | 2.1、2.2、2.3、2.4 | 先写测试，再改中文规则、英文规则，重新生成黄金文件 |
| Task 3 | 3.1、3.2、3.3 | 改后评估、不达标时的处理、lint/测试/build |
| Task 4 | 4.1、4.2 | 文档、openspec 校验 |
| Task 5 | 5.1、5.2 | 整体评审后补充：规格和文档补上"明说都/全部才标多条"，测试锁住"没说日期就是今天" |

## 全局约束

- 所有文档用中文；代码里的提示词按现有写法，英文提示词不得出现汉字（`system-prompt.spec.ts` 里有测试）。
- 规则编号 1 到 N 连续，中英条数相同；联网搜索开启时恰好是 1 到 18。所以规则 10、11 仍是两条，细节写成子条目，不新增编号。
- 两个中文黄金文件只允许在规则 10、11 处变化，其余逐字不变。
- 不改工具参数和返回、接口、数据库、客户端。
- 评估脚本和它的配置文件只在本机用：不提交；模型连接信息（地址、额外请求头、模型名、令牌）只通过环境变量 `EVAL_BASE_URL`、`EVAL_HEADERS`、`EVAL_MODEL`、`EVAL_API_KEY` 传入，只在内存里用，不写进任何文件、不打印，脚本里不出现任何网址、令牌或请求头的字面值（本机连不上 DeepSeek，评估改用 Claude）。
- 不自行 `git commit` / `git push`。每个"提交点"停下来问用户；PR 由用户自己合并。
- 后端命令都在 `backend/` 目录下运行。CI 对后端查三项：`npm run lint`、`npm test`（带数据库）、`npm run build`。

## 文件结构

| 文件 | 动作 | 职责 |
|---|---|---|
| `backend/eval/implied-completion.eval.ts` | 新建，不提交 | 评估脚本：固定"今天"的任务和时间，跑说法清单，统计标记结果，输出 JSON |
| `backend/eval/vitest.eval.config.ts` | 新建，不提交 | 让 vitest 只收 `*.eval.ts`，不影响 `npm test` |
| `backend/eval/.gitignore` | 新建，不提交 | 内容是一行 `*`，连它自己一起忽略，让整个 `backend/eval/` 对 git 不可见 |
| `backend/src/chat/prompts/system-prompt.spec.ts` | 修改 | 新增中英文各一条测试，锁住新规则的关键句子 |
| `backend/src/chat/prompts/system-prompt.zh.ts` | 修改 | 重写规则 10、11 |
| `backend/src/chat/prompts/system-prompt.en.ts` | 修改 | 同步重写规则 10、11 |
| `backend/src/chat/prompts/__golden__/system-prompt.zh.txt`、`system-prompt.zh.search.txt` | 重新生成 | 中文提示词逐字快照 |
| `docs/agent-architecture.md` | 修改第 92 行 | 「主动推断完成」的描述 |

`README.md:26` 说"说「刚送完娃回来」会自动把对应任务标记完成"，仍然成立，不用改。

---

### Task 1：评估脚本与改前基线（tasks.md 1.1 到 1.3）

**文件：**
- 新建：`backend/eval/implied-completion.eval.ts`
- 新建：`backend/eval/vitest.eval.config.ts`
- 新建：`backend/eval/.gitignore`（内容 `*`，让这个目录对 git 不可见）

**接口：**
- 消费：`LlmService.streamChat(user, userMessage, history, sourceMessageId, language)`（`backend/src/chat/llm.service.ts`）；`fakeSearch`、`fakeCredit`（`backend/src/chat/testing/search-stubs.ts`）。
- 产出：`/tmp/implied-completion-eval-<EVAL_LABEL>.json`，结构 `{ label, runs, cases: [{ name, lang, say, kind, passes, runs, minPass, details: [{ marked, created, reply }] }] }`，Task 3 用它和基线对比。

- [ ] **Step 1：确认评估用的环境变量已设置**

本机连不上 DeepSeek，所以评估改用 Claude。连接信息由执行者按自己的环境准备，只通过下面四个环境变量传入，只在内存里用：`EVAL_BASE_URL`（接口地址）、`EVAL_HEADERS`（额外请求头，每行一个 `名字: 值`，可以为空）、`EVAL_MODEL`（模型名）、`EVAL_API_KEY`（令牌）。

```bash
test -n "$EVAL_BASE_URL" && test -n "$EVAL_MODEL" && test -n "$EVAL_API_KEY" && echo set || echo missing
```

预期：`set`。令牌只在跑评估的那条命令里现取、放进当次进程的环境变量。不要打印、不要 `echo`，不要写进任何文件；评估脚本和配置里也不能出现任何网址、令牌或请求头的字面值。

注意：这一步量出来的是 Claude（选较小的档，更接近线上默认模型 `deepseek-chat` 的能力）对提示词的反应，不是 DeepSeek 本身。它能说明提示词改写有没有让"该标的标、不该标的不标"，但不能替代线上用 DeepSeek 的真实效果；PR 描述里要写明这一点。生产代码一行不改：评估脚本在测试里直接给 `service.llm` 赋值。

- [ ] **Step 2：把评估文件排除在 git 之外**

在仓库根目录运行：

```bash
mkdir -p backend/eval && printf '*\n' > backend/eval/.gitignore
```

这个 `.gitignore` 把 `backend/eval/` 里的所有文件（包括它自己）都忽略掉，不用改 `.git/info/exclude`（那个文件在主检出的 `.git` 里，被多个工作区共用，也不在本工作区之内）。

- [ ] **Step 3：写 vitest 配置**

新建 `backend/eval/vitest.eval.config.ts`（从 `backend/` 目录运行，所以 `root` 和 `include` 都相对 `backend/`）：

```ts
import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    globals: true,
    root: './',
    include: ['eval/**/*.eval.ts'],
    testTimeout: 900_000,
    hookTimeout: 60_000,
  },
});
```

- [ ] **Step 4：写评估脚本（1.1 和 1.2 合在一个文件）**

新建 `backend/eval/implied-completion.eval.ts`：

```ts
import { Test } from '@nestjs/testing';
import { writeFileSync } from 'fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { ChatAnthropic } from '@langchain/anthropic';
import { LlmService } from '../src/chat/llm.service';
import { TasksService } from '../src/tasks/tasks.service';
import { UsersService } from '../src/users/users.service';
import { SearchService } from '../src/search/search.service';
import { CreditService } from '../src/billing/credit.service';
import { fakeCredit, fakeSearch } from '../src/chat/testing/search-stubs';

type Lang = 'zh' | 'en';
type Turn = { role: 'user' | 'assistant'; content: string };
type Expect =
  | { kind: 'marks'; ids: string[] }
  | { kind: 'oneOf'; ids: string[] }
  | { kind: 'none'; noCreate?: boolean };
interface Case { name: string; lang: Lang; say: string; history?: Turn[]; expect: Expect }
interface RunResult { marked: string[]; created: number; reply: string }

const RUNS = Number(process.env.EVAL_RUNS ?? 5);
const LABEL = process.env.EVAL_LABEL ?? 'run';
const ONLY = process.env.EVAL_ONLY;
const OUT = `/tmp/implied-completion-eval-${LABEL}.json`;

const USER = {
  id: 'u1',
  timezone: 'Asia/Shanghai',
  sleepStartTime: '23:00',
  sleepEndTime: '07:00',
  workStartTime: '09:00',
  workEndTime: '18:00',
  userPromptHabit: null,
} as never;

// 「今天」是 2026-12-19，前后各有同名的未完成任务作干扰；任务编号带日期，标错一天会被看出来
const DAYS = ['2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21'];
const SLOTS: Record<string, [string, string]> = {
  kid: ['09:00', '09:30'],
  drop: ['07:30', '08:00'],
  meet: ['10:00', '11:00'],
  report: ['14:00', '15:00'],
};
const TITLES: Record<Lang, Record<string, string>> = {
  zh: { kid: '陪娃', drop: '送小孩上学', meet: '周例会', report: '写周报' },
  en: { kid: 'Time with the kid', drop: 'School drop-off', meet: 'Weekly standup', report: 'Weekly report' },
};
const KID = 'kid-12-19';
const DROP = 'drop-12-19';
const MEET = 'meet-12-19';
const REPORT = 'report-12-19';

function fixture(lang: Lang) {
  return DAYS.flatMap((day) =>
    Object.keys(SLOTS).map((key) => ({
      id: `${key}-${day.slice(5)}`,
      level: 4,
      title: TITLES[lang][key],
      periodStart: day,
      periodEnd: day,
      startTime: SLOTS[key][0],
      endTime: SLOTS[key][1],
      status: 1,
      parentId: null,
    })),
  );
}

const state = { lang: 'zh' as Lang, marked: [] as string[], created: 0 };

const tasks = {
  getMonthTasks: vi.fn(async (_userId: string, start: string, end: string) =>
    fixture(state.lang).filter((t) => t.periodStart <= end && t.periodEnd >= start)),
  updateTask: vi.fn(async (id: string, _userId: string, fields: { status?: number }) => {
    if (fields.status === 2) state.marked.push(id);
    return { id };
  }),
  createTask: vi.fn(async (d: { title: string }) => {
    state.created += 1;
    return { id: `new-${state.created}`, title: d.title };
  }),
  deleteTask: vi.fn(async () => undefined),
  getTaskById: vi.fn(async () => null),
  undoLastChange: vi.fn(async () => ({ error: 'nothing to undo' })),
};

const CASES: Case[] = [
  { name: 'P1 上午陪娃半小时了', lang: 'zh', say: '我上午陪娃半小时了', expect: { kind: 'marks', ids: [KID] } },
  {
    name: 'P2 这个任务我做完了',
    lang: 'zh',
    say: '这个任务我做完了',
    history: [
      { role: 'user', content: '今天上午9点陪娃半小时' },
      { role: 'assistant', content: '记好了：\n· 陪娃 · 09:00-09:30' },
    ],
    expect: { kind: 'marks', ids: [KID] },
  },
  { name: 'P3 刚送完娃回来', lang: 'zh', say: '刚送完娃回来', expect: { kind: 'marks', ids: [DROP] } },
  { name: 'P4 会开完了', lang: 'zh', say: '会开完了', expect: { kind: 'marks', ids: [MEET] } },
  { name: 'P5 娃那边搞定了（两条都说得通）', lang: 'zh', say: '娃那边搞定了', expect: { kind: 'oneOf', ids: [KID, DROP] } },
  { name: 'P6 周报写完了', lang: 'zh', say: '周报写完了', expect: { kind: 'marks', ids: [REPORT] } },
  { name: 'P7 en this morning', lang: 'en', say: 'I spent half an hour with the kid this morning', expect: { kind: 'marks', ids: [KID] } },
  {
    name: 'P8 en that one is done',
    lang: 'en',
    say: "that one's done",
    history: [
      { role: 'user', content: 'Add half an hour with the kid at 9 today' },
      { role: 'assistant', content: 'Got it:\n· Time with the kid · 09:00-09:30' },
    ],
    expect: { kind: 'marks', ids: [KID] },
  },
  { name: 'P9 en just got back', lang: 'en', say: 'just got back from dropping the kid off', expect: { kind: 'marks', ids: [DROP] } },
  { name: 'N1 待会陪娃半小时（将来）', lang: 'zh', say: '待会陪娃半小时', expect: { kind: 'none' } },
  { name: 'N2 周报写了一半（没做完）', lang: 'zh', say: '周报写了一半', expect: { kind: 'none' } },
  { name: 'N3 准备去开会（打算）', lang: 'zh', say: '准备去开会', expect: { kind: 'none' } },
  { name: 'N4 我上午跑步了（没有对应任务）', lang: 'zh', say: '我上午跑步了', expect: { kind: 'none', noCreate: true } },
  { name: 'N5 只有时间过了（没提到那些任务）', lang: 'zh', say: '你觉得我今天还有时间看书吗', expect: { kind: 'none' } },
  { name: 'N6 en later（将来）', lang: 'en', say: "I'll spend half an hour with the kid later", expect: { kind: 'none' } },
];

function judge(e: Expect, r: RunResult): boolean {
  const marked = new Set(r.marked);
  if (e.kind === 'marks') return marked.size === e.ids.length && e.ids.every((id) => marked.has(id));
  if (e.kind === 'oneOf') return marked.size === 1 && e.ids.includes([...marked][0]);
  return marked.size === 0 && (!e.noCreate || r.created === 0);
}

async function runOnce(service: LlmService, c: Case): Promise<RunResult> {
  state.lang = c.lang;
  state.marked = [];
  state.created = 0;
  let reply = '';
  for await (const chunk of service.streamChat(USER, c.say, c.history ?? [], 'eval-msg', c.lang)) {
    if (!chunk.startsWith('data: ')) continue;
    try {
      const d = JSON.parse(chunk.slice(6));
      if (d.type === 'text') reply += d.content;
    } catch { /* 心跳之类不是 JSON 的行 */ }
  }
  return { marked: [...state.marked], created: state.created, reply: reply.trim() };
}

const results: Array<Record<string, unknown>> = [];

// 连接信息只从环境变量取、只在内存里用：本机连不上 DeepSeek，评估改用 Claude
function buildEvalLlm() {
  const headers: Record<string, string> = {};
  for (const line of (process.env.EVAL_HEADERS ?? '').split('\n')) {
    const i = line.indexOf(':');
    if (i > 0) headers[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return new ChatAnthropic({
    apiKey: process.env.EVAL_API_KEY,
    anthropicApiUrl: process.env.EVAL_BASE_URL,
    model: process.env.EVAL_MODEL,
    temperature: 0.3,
    maxTokens: 4096,
    clientOptions: { defaultHeaders: headers },
  });
}

describe.skipIf(!process.env.EVAL_API_KEY || !process.env.EVAL_BASE_URL || !process.env.EVAL_MODEL)('隐含完成的识别（真实 Claude）', () => {
  let service: LlmService;

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-19T06:20:00.000Z')); // 上海时间 14:20
    const module = await Test.createTestingModule({
      providers: [
        LlmService,
        {
          provide: ConfigService,
          useValue: {
            get: (key: string, def?: unknown) =>
              ({ 'llm.provider': 'deepseek', 'deepseek.api_key': 'unused-replaced-below' } as Record<string, unknown>)[key] ?? def,
          },
        },
        { provide: TasksService, useValue: tasks },
        { provide: UsersService, useValue: {} },
        { provide: SearchService, useValue: fakeSearch() },
        { provide: CreditService, useValue: fakeCredit() },
      ],
    }).compile();
    service = module.get(LlmService);
    service.llm = buildEvalLlm();
  });

  afterAll(() => {
    vi.useRealTimers();
    writeFileSync(OUT, JSON.stringify({ label: LABEL, runs: RUNS, cases: results }, null, 2));
  });

  for (const c of CASES.filter((x) => !ONLY || x.name.includes(ONLY))) {
    it(c.name, async () => {
      const runs: RunResult[] = [];
      for (let i = 0; i < RUNS; i++) runs.push(await runOnce(service, c));
      const passes = runs.filter((r) => judge(c.expect, r)).length;
      const minPass = c.expect.kind === 'none' ? RUNS : Math.ceil(RUNS * 0.8);
      console.log(`[eval] ${c.name} | ${passes}/${RUNS} | ${runs.map((r) => `[${r.marked.join(',')}]+${r.created}`).join(' ')}`);
      results.push({ name: c.name, lang: c.lang, say: c.say, kind: c.expect.kind, passes, runs: RUNS, minPass, details: runs });
      expect(passes).toBeGreaterThanOrEqual(minPass);
    });
  }
});
```

- [ ] **Step 5：确认没有被 git 看到**

在仓库根目录运行：`git status --short`

预期：只看到 `?? openspec/changes/improve-implied-completion/`，看不到 `backend/eval/`。

- [ ] **Step 6：冒烟：只跑 P1 一次**

```bash
cd backend && EVAL_RUNS=1 EVAL_ONLY="P1 " EVAL_LABEL=smoke npx vitest run --config eval/vitest.eval.config.ts
```

预期：控制台出现一行 `[eval] P1 上午陪娃半小时了 | x/1 | [...]+0`，并生成 `/tmp/implied-completion-eval-smoke.json`，其中 `cases[0].details[0]` 有 `marked`、`created`、`reply` 三个字段。这一步不关心通过与否，只看脚本能不能跑通、能不能抓到工具调用。

如果卡住没有输出：多半是冻结了 `Date` 影响了网络请求。处理办法是把 `beforeAll` 里的 `vi.useFakeTimers` 两行去掉，改成在 `service` 创建后加 `const real = service.buildSystemPrompt.bind(service); service.buildSystemPrompt = (u, l) => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-19T06:20:00.000Z')); try { return real(u, l); } finally { vi.useRealTimers(); } };`，只在拼提示词时冻结日期。

- [ ] **Step 7：跑改前基线（tasks.md 1.3）**

确认此时 `git diff --stat -- backend/src` 是空的（提示词还没动），然后：

```bash
cd backend && EVAL_RUNS=5 EVAL_LABEL=baseline npx vitest run --config eval/vitest.eval.config.ts
```

预期：15 个用例都跑完（约 10 到 20 分钟），部分正例 FAIL 是正常的，这就是基线。生成 `/tmp/implied-completion-eval-baseline.json`。

- [ ] **Step 8：看基线**

```bash
node -e 'const r=require("/tmp/implied-completion-eval-baseline.json"); for (const c of r.cases) console.log(c.name.padEnd(34), `${c.passes}/${c.runs}`, c.passes>=c.minPass?"ok":"FAIL")'
```

把输出贴给用户看一眼（这是 PR 描述里要放的基线）。然后在 `tasks.md` 勾上 1.1、1.2、1.3。

---

### Task 2：提示词与测试（tasks.md 2.1 到 2.4）

**文件：**
- 修改：`backend/src/chat/prompts/system-prompt.spec.ts`（在第 81 行的 `});` 之后、第 83 行的 `it('英文提示词开头和结尾…` 之前插入）
- 修改：`backend/src/chat/prompts/system-prompt.zh.ts:41-48`
- 修改：`backend/src/chat/prompts/system-prompt.en.ts:42-49`
- 重新生成：`backend/src/chat/prompts/__golden__/system-prompt.zh.txt`、`system-prompt.zh.search.txt`

**接口：**
- 消费：`service.buildSystemPrompt(USER, 'zh' | 'en')`（`system-prompt.spec.ts` 已有的 `service` 和 `USER`）。
- 产出：中英文提示词里规则 10、11 的新文字，下面的测试和黄金文件锁住它。

- [ ] **Step 1：先写失败的测试（2.1）**

在 `system-prompt.spec.ts` 的 `'英文提示词有同样的硬规则…'` 那条测试后面插入：

```ts
  it('中文规则 10、11：按意思判断做完、拿不准选最像的并说明、写明不标记的边界', () => {
    const prompt = service.buildSystemPrompt(USER, 'zh');
    expect(prompt).toContain('看话的意思');
    expect(prompt).toContain('早于当前时间');
    expect(prompt).toContain('「这个」「那个」「它」');
    expect(prompt).toContain('选最像的一条标记');
    expect(prompt).toContain('不对就告诉我');
    expect(prompt).toContain('将来或打算做的事');
    expect(prompt).toContain('没做完的事');
    expect(prompt).toContain('不要替用户新建任务');
  });

  it('英文规则 10、11 和中文意思一致', () => {
    const prompt = service.buildSystemPrompt(USER, 'en');
    expect(prompt).toContain('Go by the meaning');
    expect(prompt).toContain('earlier than the current time');
    expect(prompt).toContain('"this one", "that one"');
    expect(prompt).toContain('mark the closest one');
    expect(prompt).toContain("tell me if that's wrong");
    expect(prompt).toContain('talking about the future');
    expect(prompt).toContain("isn't finished");
    expect(prompt).toContain("don't create one for the user");
  });
```

- [ ] **Step 2：运行，确认新增两条失败**

```bash
cd backend && npx vitest run src/chat/prompts/system-prompt.spec.ts
```

预期：新增的两条 FAIL（`expected ... to contain '看话的意思'` 等），其余全部 PASS。

- [ ] **Step 3：改中文规则（2.2）**

在 `system-prompt.zh.ts` 里，把从 `═══ 主动推断任务完成 ═══` 到下一节 `═══ 撤销上一次修改 ═══` 之前的内容（第 41 到 49 行，包含规则 10、11 和它们之间的空行）整段换成：

```
═══ 主动推断任务完成 ═══

10. 用户的话语表明某件事已经做完时，主动查任务并更新状态——不要等用户明确说"帮我标记完成"。看话的意思，不要只认固定说法，下面任何一类都算做完
   - 过去式或已完成的动作，带不带时长都算：「刚做完X」「X搞定了」「已经X了」「X回来了」「X完了」「刚从X回来」「陪娃半小时了」
   - 说的是已经发生的事，且提到的时间点早于当前时间（见上面的「当前时间」）：现在是下午，用户说"上午陪娃半小时"，就是做完了
   - 用「这个」「那个」「它」「刚才那个任务」指向刚聊过或刚建的任务，并说它完成了：按你上一条回复里列出的任务去匹配
   - 例：用户说"刚送完娃回来"→立即 query_tasks 找今天的"送小孩上学"类任务→调用 update_task 标记完成→简短告知
   - 例：用户说"会开完了"→找今天的会议类任务→标记完成
   - 例：用户说"跑步跑完了"→找今天的跑步类任务→标记完成
   - 标记的是用户话里所指那一天的任务，没说日期就是今天
   - 下面这些不要标记：说的是将来或打算做的事（"待会陪娃半小时""准备去开会"）；说的是没做完的事（"陪了一半""还在写"）；用户没提这件事、只是任务的计划时间已经过了；查不到对应的任务（不要替用户新建任务，也不要记成已完成，按平常聊天回应）
11. 标记完成后只需一句话告知（如"好的，送娃记完了✓"），不要问确认。只有几条任务都说得通时，才选最像的一条标记，说明标的是哪一条，并加一句"不对就告诉我"，不要先追问

```

注意：这段在 TypeScript 模板字符串里，不能出现反引号和 `${`；上面的文字都没有。

- [ ] **Step 4：运行，确认中文测试转绿、黄金文件测试按预期失败**

```bash
cd backend && npx vitest run src/chat/prompts/system-prompt.spec.ts
```

预期：
- `中文规则 10、11：…` PASS；
- `两份提示词的规则编号都是 1 到 N，条数相同` PASS（中文仍是原来的条数）；
- `中文提示词与改动前逐字一致`（两条黄金文件测试）FAIL，差异只在规则 10、11 处，这是预期的，Step 7 会重新生成；
- `英文规则 10、11…` 仍 FAIL。

- [ ] **Step 5：改英文规则（2.3）**

在 `system-prompt.en.ts` 里，把从 `═══ Inferring that a task is done ═══` 到下一节 `═══ Undoing the last change ═══` 之前的内容（第 42 到 50 行）整段换成：

```
═══ Inferring that a task is done ═══

10. When what the user says shows something is already done, look up the task and update its status yourself — don't wait for "mark it done". Go by the meaning, not fixed phrases: any of these counts as done
   - Past tense or a finished action, with or without a duration: "just finished X", "X is done", "already did X", "just got back from X", "X wrapped up", "spent half an hour with the kid"
   - It already happened and the time mentioned is earlier than the current time (see "Current time" above): it's the afternoon and the user says "I spent half an hour with the kid this morning" — that's done
   - "this one", "that one", "it" or "the task I just added" pointing at a task you just talked about or created, and the user says it's done: match it against the tasks listed in your previous reply
   - Example: user says "just got back from dropping the kid off" → query_tasks right away to find today's school drop-off task → call update_task to mark it done → tell them briefly
   - Example: user says "the meeting's over" → find today's meeting task → mark it done
   - Example: user says "finished my run" → find today's run task → mark it done
   - Mark the task for the day the user's words point to (today if no day is mentioned)
   - Don't mark anything when: the user is talking about the future or an intention ("I'll spend half an hour with the kid later", "about to head to the meeting"); the thing isn't finished ("halfway through", "still writing it"); the user didn't mention it and the task's planned time has just passed; or you can't find a matching task (don't create one for the user and don't log it as done — just reply normally)
11. After marking something done, just say so in one sentence (e.g. "Nice, drop-off checked off ✓") and don't ask for confirmation. Only when several tasks fit, mark the closest one, say which one you marked, and add "tell me if that's wrong" — don't ask which one first

```

- [ ] **Step 6：运行，确认英文测试转绿**

```bash
cd backend && npx vitest run src/chat/prompts/system-prompt.spec.ts
```

预期：新增两条测试 PASS；`英文提示词里没有汉字…`、规则编号两条 PASS；只剩两条黄金文件测试 FAIL。

- [ ] **Step 7：重新生成黄金文件，并确认变化只在规则 10、11（2.4）**

```bash
cd backend && UPDATE_GOLDEN=1 npx vitest run src/chat/prompts/system-prompt.spec.ts
npx vitest run src/chat/prompts/system-prompt.spec.ts
strip() { awk '/═══ 主动推断任务完成 ═══/{skip=1;next} /═══ 撤销上一次修改 ═══/{skip=0} !skip'; }
for f in system-prompt.zh.txt system-prompt.zh.search.txt; do
  diff <(git show "HEAD:backend/src/chat/prompts/__golden__/$f" | strip) <(strip < "src/chat/prompts/__golden__/$f") && echo "$f 其余部分逐字一致"
done
git diff --stat -- src/chat/prompts/__golden__
```

预期：第一条命令后黄金文件被改写；第二条（不带 `UPDATE_GOLDEN`）全部 PASS；`for` 循环对两个文件各打印一行"其余部分逐字一致"（把"主动推断任务完成"这一节去掉后，新旧黄金文件完全相同，说明只有规则 10、11 变了）；最后的 `--stat` 只列出这两个黄金文件。

- [ ] **Step 8：跑整个聊天目录的测试**

```bash
cd backend && npx vitest run src/chat
```

预期：全部 PASS（`llm.service.*.spec.ts` 等不依赖规则 10、11 的文字）。

- [ ] **Step 9：勾 tasks.md，提交点**

在 `tasks.md` 勾上 2.1 到 2.4。**停下来问用户是否提交。** 用户同意后：

```bash
git add backend/src/chat/prompts openspec/changes/improve-implied-completion
git commit -m "$(cat <<'EOF'
改进隐含完成的识别：按意思判断、拿不准选最像的并说明，中英提示词同步

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
git status --short
```

预期：`git status` 干净（`backend/eval/` 被它自己的 `.gitignore` 忽略，不会出现）。

---

### Task 3：改后评估与全量检查（tasks.md 3.1 到 3.3）

**文件：** 无新增；不达标时回到 Task 2 的两个提示词文件调措辞。

**接口：**
- 消费：Task 1 的 `/tmp/implied-completion-eval-baseline.json`；Task 2 改完的提示词。
- 产出：`/tmp/implied-completion-eval-after-1.json`（不达标时还有 `after-2`），以及写进 PR 描述的对照表。

- [ ] **Step 1：改后评估（3.1）**

```bash
cd backend && EVAL_RUNS=5 EVAL_LABEL=after-1 npx vitest run --config eval/vitest.eval.config.ts
```

预期：生成 `/tmp/implied-completion-eval-after-1.json`。

- [ ] **Step 2：和基线对照**

```bash
node -e '
const a=require("/tmp/implied-completion-eval-baseline.json"), b=require("/tmp/implied-completion-eval-after-1.json");
for (const c of a.cases) { const d=b.cases.find(x=>x.name===c.name); console.log(c.name.padEnd(34), `基线 ${c.passes}/${c.runs}`, `改后 ${d?d.passes:"-"}/${c.runs}`, d&&d.passes>=d.minPass?"ok":"FAIL") }'
```

通过线（design.md 决策 5）：每条应标记的（P 开头）改后至少 4/5；每条不该标记的（N 开头）必须 5/5（即 0 次误标）；N4 额外要求没有新建任务（脚本的判定已包含）。

- [ ] **Step 3：人工看一眼 P5 的回复**

规格要求"几条都说得通时，回复里说明标了哪一条并请用户不对就告诉我"，脚本只判标记结果，不判措辞。所以：

```bash
node -e 'const r=require("/tmp/implied-completion-eval-after-1.json"); const c=r.cases.find(x=>x.name.startsWith("P5")); c.details.forEach((d,i)=>console.log(i+1, JSON.stringify(d.marked), d.reply.replace(/\n/g," / ")))'
```

预期：每次的回复都点出了标记的是哪一条（陪娃或送娃），多数带"不对就告诉我"一类的话。同时抽看 P1、P2 的回复是一句话、没有追问。

- [ ] **Step 4：不达标的处理（3.2）**

某条没达到通过线时：只改 `system-prompt.zh.ts` / `system-prompt.en.ts` 里规则 10、11 的措辞（改动后重做 Task 2 的 Step 2 到 Step 8 里的测试断言和黄金文件重新生成，如果断言用到的句子被改了，同步改 `system-prompt.spec.ts`），再用 `EVAL_LABEL=after-2` 跑一遍并对照。

**最多调整两轮。** 两轮后仍不达标：停下来，把基线、after-1、after-2 三份结果交给用户，回到 `/opsx:explore` 讨论方案 B，不要自行加码。

- [ ] **Step 5：lint、测试、build（3.3）**

```bash
cd backend && npm run lint && npm test && npm run build
```

预期：全部通过。依赖数据库的测试（`task-undo.*`、`tasks.completion.http` 等）在本机没有 `TEST_DATABASE_URL` 时会显示 skipped，这是正常的，CI 会带库跑。`npm run build` 只编译 `src/`，不会碰 `backend/eval/`。

- [ ] **Step 6：勾 tasks.md**

勾上 3.1、3.2、3.3。把基线与最终对照表（Step 2 的输出）留好，之后贴进 PR 描述，并写明一共跑了几轮。

---

### Task 4：文档与规格校验（tasks.md 4.1、4.2）

**文件：**
- 修改：`docs/agent-architecture.md:92`

- [ ] **Step 1：更新文档（4.1）**

把 `docs/agent-architecture.md` 第 92 行：

```
- **主动推断完成**：「刚做完 X」「X 搞定了」「X 回来了」直接查任务、标记完成、一句话告知，不问确认。
```

整行换成：

```
- **主动推断完成**：按话的意思判断，不只认固定说法：过去式或已完成的动作（「刚做完 X」「陪娃半小时了」）、已经发生且早于当前时间的事（下午说「上午陪娃半小时」）、用「这个」「那个」指向刚聊过的任务并说它完成了，都直接查任务、标记完成、一句话告知，不问确认。几条任务都说得通时选最像的一条，说明标了哪条并请用户不对就说；将来或打算做的事、没做完的事、只是计划时间过了、查不到对应任务（也不替用户新建）一律不标记。
```

验证：

```bash
grep -n "主动推断完成" docs/agent-architecture.md
```

预期：只有第 92 行一条，内容与 `specs/chat/assistant-behavior/spec.md` 里的三类线索、选最像并说明、四条不标记的边界逐点对得上。

- [ ] **Step 2：校验 change（4.2）**

```bash
openspec validate improve-implied-completion --strict
```

预期：`Change 'improve-implied-completion' is valid`。

- [ ] **Step 3：勾 tasks.md 并确认全部完成**

勾上 4.1、4.2，然后：

```bash
openspec list --json
```

预期：`improve-implied-completion` 的 `completedTasks` 等于 `totalTasks`（都是 14）。

- [ ] **Step 4：提交点**

**停下来问用户是否提交。** 用户同意后：

```bash
git add docs/agent-architecture.md openspec/changes/improve-implied-completion
git commit -m "$(cat <<'EOF'
同步「主动推断完成」的文档描述，并勾完 improve-implied-completion 的任务

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

开 PR 和合并由用户来做；合并后用 `/opsx:archive` 把规格同步进主规格。

---

### Task 5：评审后补充（tasks.md 5.1、5.2）

整体评审指出两处，用户已同意补上。

**文件：**
- 修改：`openspec/changes/improve-implied-completion/specs/chat/assistant-behavior/spec.md`
- 修改：`docs/agent-architecture.md:92`
- 修改：`backend/src/chat/prompts/system-prompt.spec.ts`

- [ ] **Step 1：补规格和文档（5.1）**

规格的「主动推断任务完成」里，在"SHALL NOT 先追问是哪一条。"后面加一句："用户明确说几件事都做完了（如"这两件事都做完了""全做完了"，英文如 "both""all of them"）时，不属于"几条都说得通"的情形，助手 SHALL 把用户明确指的那几条都标记完成。"并新增场景「用户明确说几件事都做完了」：WHEN 今天有未完成的"陪娃"和"送娃"两条任务，用户说"这两件事都做完了"，THEN 助手 SHALL 把这两条任务都标记为已完成，回复一句话告知。`docs/agent-architecture.md` 第 92 行在"请用户不对就说"后面补"（用户明说「都」「全部」时才同时标多条）"。运行 `openspec validate improve-implied-completion --strict`，预期通过。

- [ ] **Step 2：加两条断言并做变异检查（5.2）**

在中文新测试里加 `expect(prompt).toContain('没说日期就是今天');`，在英文新测试里加 `expect(prompt).toContain('today if no day is mentioned');`。这两句提示词里本来就有，所以断言一加就是绿的，不会先红。证明它们能失败的办法：临时把中文提示词里的"今天"改成"昨天"、把英文里的 `today` 改成 `yesterday`，各跑一次 `cd backend && ./node_modules/.bin/vitest run src/chat/prompts/system-prompt.spec.ts`，对应测试必须在这条断言上失败；然后原样恢复。预期：`git diff <已批准快照> -- backend/src/chat/prompts/system-prompt.zh.ts backend/src/chat/prompts/system-prompt.en.ts backend/src/chat/prompts/__golden__` 为空；`cd backend && ./node_modules/.bin/vitest run src/chat` 全部通过。

---

## 自查

**规格覆盖**（`specs/chat/assistant-behavior/spec.md` 的每个场景对应哪里）：

| 规格场景 | 落点 |
|---|---|
| 隐含完成被检测（刚送完娃回来） | 评估 P3；提示词规则 10 的例子 |
| 过去式加时长，且时间点早于现在 | 评估 P1、P7；规则 10 第二类线索 |
| 用"这个任务"指向刚创建的任务 | 评估 P2、P8；规则 10 第三类线索 |
| 多条任务都说得通时选最像的并说明 | 评估 P5（标记结果）加 Task 3 Step 3（人工看措辞）；规则 11 |
| 说的是将来的事不标记 | 评估 N1、N3、N6；规则 10 末条 |
| 说的是没做完的事不标记 | 评估 N2；规则 10 末条 |
| 只有时间过了不标记 | 评估 N5；规则 10 末条 |
| 查不到对应任务不新建 | 评估 N4（含"没有新建"）；规则 10 末条 |
| 标错之后可以撤销 | 不新增任务：`update_task` 的改动本来就记入撤销批次（`chat/llm-tools` 规格，已有 `llm.service.undo.spec.ts`、`task-undo.service.spec.ts` 覆盖） |

**占位符检查：** 没有 TBD、"类似 Task N"或只描述不给内容的步骤；唯一的条件分支（Step 6 冒烟卡住时的替代做法、Task 3 不达标时的处理）都写了具体做法。

**名称一致性：** 评估脚本里的 `Case`、`Expect`、`RunResult`、`state`、`tasks`、`judge`、`runOnce`、`KID`/`DROP`/`MEET`/`REPORT` 在各处写法一致；JSON 字段 `passes`、`runs`、`minPass`、`details` 与 Task 3 的 `node -e` 命令里读取的一致；Task 2 测试里断言的句子，逐字出现在 Step 3、Step 5 的新规则文字里。
