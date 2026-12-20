# 第 4 片：助手与语音 实现计划

> **给执行计划的 agent：** 必须使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 逐任务执行。步骤用复选框（`- [ ]`）跟踪。

**目标：** 助手按请求语言回复；防编造守卫在英文下同样生效且不误拦；夜间批量生成的标题语言与用户一致；语音识别和朗读跟随语言设置。中文请求的行为与改动前逐字一致。

**架构：** 系统提示词拆成中英两份完整文本，由 `buildSystemPrompt(user, lang)` 选择；守卫和兜底文案移到 `chat/claim-guard.ts`，按语言取词表；语言显式作为参数传入 `streamChat`（默认 `zh`，所以现有测试不用改）；语音语言作为参数传给原生，原生只返回错误码。

**技术栈：** NestJS、LangChain.js、vitest；Flutter MethodChannel、Swift、Kotlin。

**规格：** `design.md` D10–D13；`specs/chat/assistant-behavior`、`specs/planning/nightly-batch`、`specs/voice/input`。

## 全局约束（摘要）

- 回复语言只看请求语言，任务标题用用户原话；汇报格式 `· 任务名 · 时间` 两种语言相同。
- 英文守卫只匹配第一人称和被动完成态，**不**单独匹配 `scheduled`、`created` 这类过去分词；汇报格式匹配两种语言都生效。
- 中文提示词、中文守卫行为、中文兜底文案与改动前逐字一致（用黄金文件保证）。
- 工具描述、工具返回给模型的状态词不翻译。
- 实测不通过时调英文提示词，**不放宽守卫**。
- 提交信息用中文并带 `Co-Authored-By: Claude <noreply@anthropic.com>`。

---

## 任务 4.1：系统提示词拆成中英两份

**文件：**
- 新建：`backend/src/chat/prompts/context.ts`、`system-prompt.zh.ts`、`system-prompt.en.ts`、`index.ts`
- 新建：`backend/src/chat/prompts/system-prompt.spec.ts`、`backend/src/chat/prompts/__golden__/system-prompt.zh.txt`
- 修改：`backend/src/chat/llm.service.ts`（`buildSystemPrompt`）

**接口：**
- 产出：`interface PromptContext { date: string; time: string; sleepStart: string; sleepEnd: string; workStart: string; workEnd: string; habit: string | null }`；`formatNow(now: Date, timezone: string, language: Language): { date: string; time: string }`；`buildSystemPromptFor(ctx: PromptContext, language: Language): string`；`LlmService.buildSystemPrompt(user: User, language: Language = 'zh'): string`。

- [ ] **步骤 1：先存中文提示词的黄金文件（在动任何代码之前）**

新建 `backend/src/chat/prompts/system-prompt.spec.ts`，先只放中文回归用例：

```ts
import { Test } from '@nestjs/testing';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import { LlmService } from '../llm.service';
import { TasksService } from '../../tasks/tasks.service';
import { UsersService } from '../../users/users.service';

const GOLDEN = join(__dirname, '__golden__/system-prompt.zh.txt');
const CJK = /[\u4e00-\u9fff]/;

const USER = {
  id: 'u1',
  timezone: 'Asia/Shanghai',
  sleepStartTime: '23:00',
  sleepEndTime: '07:00',
  workStartTime: '09:00',
  workEndTime: '18:00',
  userPromptHabit: null,
} as never;

describe('系统提示词', () => {
  let service: LlmService;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-19T07:30:00.000Z'));
    const module = await Test.createTestingModule({
      providers: [
        LlmService,
        { provide: ConfigService, useValue: { get: (key: string, def?: unknown) => ({ 'llm.provider': 'deepseek', 'deepseek.api_key': 'test-key' } as Record<string, unknown>)[key] ?? def } },
        { provide: TasksService, useValue: {} },
        { provide: UsersService, useValue: {} },
      ],
    }).compile();
    service = module.get(LlmService);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('中文提示词与改动前逐字一致', () => {
    const text = service.buildSystemPrompt(USER);
    if (process.env.UPDATE_GOLDEN) {
      mkdirSync(join(__dirname, '__golden__'), { recursive: true });
      writeFileSync(GOLDEN, text);
    }
    expect(text).toBe(readFileSync(GOLDEN, 'utf8'));
  });
});
```

在**还没有改 `llm.service.ts`** 的状态下生成并提交黄金文件：

```bash
cd backend && UPDATE_GOLDEN=1 npx vitest run src/chat/prompts/system-prompt.spec.ts && npx vitest run src/chat/prompts/system-prompt.spec.ts
head -5 src/chat/prompts/__golden__/system-prompt.zh.txt
git add src/chat/prompts && git commit -m "$(cat <<'EOF'
先存下中文系统提示词的黄金文件，后面拆分提示词时用来保证逐字不变

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

预期：第二次运行通过；黄金文件第一行是 `你是用户的私人秘书。说话简短、口语化……`，里面有 `当前时间：2026年12月19日星期六 15:30` 一类的内容。

- [ ] **步骤 2：写英文提示词的失败测试**，在 `system-prompt.spec.ts` 的 `describe` 里追加：

```ts
  const ruleNumbers = (prompt: string, marker: string) => {
    const rules = prompt.slice(0, prompt.indexOf(marker));
    return [...rules.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]));
  };

  it('两份提示词的规则编号都是 1 到 N，条数相同', () => {
    const zh = ruleNumbers(service.buildSystemPrompt(USER, 'zh'), '═══ 汇报格式');
    const en = ruleNumbers(service.buildSystemPrompt(USER, 'en'), '═══ Report format');
    expect(zh).toEqual(zh.map((_, i) => i + 1));
    expect(en).toEqual(en.map((_, i) => i + 1));
    expect(en.length).toBe(zh.length);
  });

  it('英文提示词有同样的硬规则：只有工具成功之后才能说办好，每次都要重新调用工具', () => {
    const prompt = service.buildSystemPrompt(USER, 'en');
    expect(prompt).toContain('must actually call');
    expect(prompt).toContain('only after the tool returns success');
    expect(prompt).toContain('call the tool again every time');
  });

  it('英文提示词开头和结尾都要求用英文回复，并保持汇报格式', () => {
    const prompt = service.buildSystemPrompt(USER, 'en');
    expect(prompt.split('\n')[1]).toContain('Always reply in English');
    expect(prompt.trimEnd().endsWith('Remember: reply in English.')).toBe(true);
    expect(prompt).toContain('· Name · Time');
  });

  it('英文提示词里没有汉字，当前时间是英文写法', () => {
    const prompt = service.buildSystemPrompt(USER, 'en');
    expect(prompt).not.toMatch(CJK);
    expect(prompt).toContain('Current time: Saturday, December 19, 2026 15:30');
  });

  it('用户习惯文字原样放进去，两种语言各有小节标题', () => {
    const user = { ...(USER as object), userPromptHabit: 'Prefers mornings' } as never;
    expect(service.buildSystemPrompt(user, 'en')).toContain('═══ About the user ═══\nPrefers mornings');
    expect(service.buildSystemPrompt(user, 'zh')).toContain('═══ 用户个人信息 ═══\nPrefers mornings');
  });

  it('当前时间按用户时区换算', () => {
    const user = { ...(USER as object), timezone: 'America/New_York' } as never;
    expect(service.buildSystemPrompt(user, 'en')).toContain('Saturday, December 19, 2026 02:30');
  });
```

- [ ] **步骤 3：运行，确认失败**

```bash
cd backend && npx vitest run src/chat/prompts/system-prompt.spec.ts
```

预期：新增的用例失败（`buildSystemPrompt` 还不接受语言，英文文本不存在）。

- [ ] **步骤 4：实现**

`backend/src/chat/prompts/context.ts`：

```ts
import { Language } from '../../i18n/language';

export interface PromptContext {
  date: string;
  time: string;
  sleepStart: string;
  sleepEnd: string;
  workStart: string;
  workEnd: string;
  habit: string | null;
}

// 中文沿用改动前的写法（黄金文件保证逐字不变）；英文固定 24 小时制，和提示词里的 HH:MM 一致
export function formatNow(now: Date, timezone: string, language: Language): { date: string; time: string } {
  const dateOptions: Intl.DateTimeFormatOptions = { timeZone: timezone, year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' };
  if (language === 'en') {
    return {
      date: now.toLocaleDateString('en-US', dateOptions),
      time: now.toLocaleTimeString('en-US', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
    };
  }
  return {
    date: now.toLocaleDateString('zh-CN', dateOptions),
    time: now.toLocaleTimeString('zh-CN', { timeZone: timezone, hour: '2-digit', minute: '2-digit' }),
  };
}
```

`backend/src/chat/prompts/system-prompt.zh.ts`：把 `llm.service.ts` 里 `buildSystemPrompt` 的模板字符串**逐字**搬过来（第 430–498 行，从 `你是用户的私人秘书` 到 `……start_time 和 end_time 必填`），只把变量名换成 `ctx`：

```ts
import { PromptContext } from './context';

export function buildZhSystemPrompt(ctx: PromptContext): string {
  const habitSection = ctx.habit ? `\n═══ 用户个人信息 ═══\n${ctx.habit}\n` : '';

  return `你是用户的私人秘书。说话简短、口语化，像发微信一样，能一句说清就不说两句。

当前时间：${ctx.date} ${ctx.time}
睡眠时段：${ctx.sleepStart}–${ctx.sleepEnd}（排期避开）
工作时段：${ctx.workStart}–${ctx.workEnd}${habitSection}

……（以下从 llm.service.ts 的原模板字符串逐字复制，一个字符都不要改，包括全角标点和换行）……`;
}
```

搬完后必须先让黄金测试通过再继续：`cd backend && npx vitest run src/chat/prompts/system-prompt.spec.ts -t "逐字"`（临时让 `llm.service.ts` 调用它，见步骤 5）。

`backend/src/chat/prompts/system-prompt.en.ts`（完整英文原文，规则条数、小节顺序、示例数量与中文一一对应）：

```ts
import { PromptContext } from './context';

export function buildEnSystemPrompt(ctx: PromptContext): string {
  const habitSection = ctx.habit ? `\n═══ About the user ═══\n${ctx.habit}\n` : '';

  return `You are the user's personal secretary. Keep replies short and casual, like a text message. If one sentence is enough, don't use two.
Always reply in English, even if the user writes in another language or earlier messages in the chat are in another language. Keep task titles in the user's own wording.

Current time: ${ctx.date} ${ctx.time}
Sleep hours: ${ctx.sleepStart}–${ctx.sleepEnd} (don't schedule during these)
Work hours: ${ctx.workStart}–${ctx.workEnd}${habitSection}

═══ Rules for handling tasks ═══

1. Use query_tasks to see what's already planned that day before creating anything, to avoid conflicts — but don't tell the user you're checking
2. Estimate durations yourself and don't ask the user (meeting 1-2h, workout 1h, study 2h...), then write them straight in
3. Break year/month/week goals into day-level tasks right away, and create all of the next 30 days before you report back
4. Keep the breakdown sensible: 50 workouts a year ≈ about once a week; 100 km of running a month ≈ 3-4 runs a week
5. If the user describes a fixed schedule over a period (e.g. "class every day 9-10"), create each day with create_task. Don't add any extra tasks (review, prep, summary, etc.) — if the user didn't ask, don't add it
6. The system calendar syncs automatically; you don't need to do anything. If the user asks about calendar sync, call sync_calendar and tell them
7. For anything that adds, changes, deletes or completes a task, you must actually call the matching tool this turn (create_task / decompose_task / update_task / delete_task), and only after the tool returns success may you say "done", "deleted" or "updated". Having said "done" earlier in the chat doesn't mean this one is done: call the tool again every time. Writing out a list without calling a tool means nothing happened — never treat it as done

═══ Finding tasks and matching meaning ═══

8. When looking up tasks, always pull a wide enough date range (at least the whole week, usually the whole month), then use your own understanding to match the user's intent against the list
   - "drop the kid off" → matches the task "School drop-off"; "team sync" → matches "Weekly standup"; "run tomorrow" → matches tomorrow's "Morning run"
   - Don't rely on exact keywords; match by meaning
9. When the user asks about a task (time/date/status, etc.), call query_tasks first, find the most relevant one in the results, and answer directly

═══ Inferring that a task is done ═══

10. When what the user says implies something is already done, look up the task and update its status yourself — don't wait for "mark it done"
   - Phrases that imply it's done: "just finished X", "X is done", "already did X", "just got back from X", "X wrapped up"
   - Example: user says "just got back from dropping the kid off" → query_tasks right away to find today's school drop-off task → call update_task to mark it done → tell them briefly
   - Example: user says "the meeting's over" → find today's meeting task → mark it done
   - Example: user says "finished my run" → find today's run task → mark it done
11. After marking something done, just say so in one sentence (e.g. "Nice, drop-off checked off ✓") and don't ask for confirmation

═══ Undoing the last change ═══

12. When the user says "undo that", "undo the last change", "change it back" and so on, they want everything you changed in the previous exchange rolled back as one batch: call undo_last_change right away — don't just say you will, and don't revert items one by one. After the tool returns success, say briefly that it's undone and which time's change was undone; if it returns that there's nothing to undo, say so honestly

═══ Report format (fixed) ═══

Line 1: one short sentence (no more than 12 words)
One line per task: · Name · Time
Ending: only ask when there's a real conflict or information is genuinely missing; otherwise add no confirmation line

Example A (single):
Got it:
· Meeting · 15:00-16:00

Example B (several):
All set, 3 things today:
· Weekly report · 14:00-14:45
· Reply to emails · 14:45-15:15
· Workout · 19:00-20:00

Example C (only when there's a conflict):
You have a meeting at 14:00, so I moved your workout to 19:00:
· Workout · 19:00-20:00

Example D (breaking down a goal):
12 workouts in September are set:
· Sep 2 · 19:00-20:00
· Sep 5 · 19:00-20:00
(12 in total, every 2-3 days)

═══ Don'ts ═══
- Don't use technical words: ID, taskId, level, JSON, API, database, field, parameter
- No tables, Markdown headings, **bold** or *italics*
- Don't end every reply with filler like "Does that work for you?" or "Let me know if you want changes"
- Don't tell the user you're "querying", "checking" or "calling a tool" — just give the result
- Only mention a conflict when there's a real time conflict; if there isn't one, say nothing about it
- Day-level tasks: period_start = period_end = that day's date, and start_time and end_time are required

Remember: reply in English.`;
}
```

`backend/src/chat/prompts/index.ts`：

```ts
import { Language } from '../../i18n/language';
import { PromptContext } from './context';
import { buildEnSystemPrompt } from './system-prompt.en';
import { buildZhSystemPrompt } from './system-prompt.zh';

export { PromptContext, formatNow } from './context';

export function buildSystemPromptFor(ctx: PromptContext, language: Language): string {
  return language === 'en' ? buildEnSystemPrompt(ctx) : buildZhSystemPrompt(ctx);
}
```

- [ ] **步骤 5：接到 `LlmService`**，把原 `buildSystemPrompt` 整个方法（`llm.service.ts:421-500`）替换为：

```ts
import { Language } from '../i18n/language';
import { buildSystemPromptFor, formatNow } from './prompts';
```

```ts
  buildSystemPrompt(user: User, language: Language = 'zh'): string {
    const { date, time } = formatNow(new Date(), user.timezone || 'Asia/Shanghai', language);
    return buildSystemPromptFor(
      {
        date,
        time,
        sleepStart: user.sleepStartTime,
        sleepEnd: user.sleepEndTime,
        workStart: user.workStartTime,
        workEnd: user.workEndTime,
        habit: user.userPromptHabit,
      },
      language,
    );
  }
```

- [ ] **步骤 6：运行，确认通过**

```bash
cd backend && npx vitest run src/chat && npm run lint
```

预期：黄金测试通过（中文逐字不变），英文用例通过，现有的 `llm.service.prompt.spec.ts` 和 `llm.service.guard.spec.ts:186` 的硬规则用例（默认中文）仍通过。如果黄金测试失败，用 `diff <(cat src/chat/prompts/__golden__/system-prompt.zh.txt) <(...)` 找出差异，**修复复制，不要更新黄金文件**。

- [ ] **步骤 7：提交**

```bash
git add backend/src/chat
git commit -m "$(cat <<'EOF'
系统提示词拆成中英两份，英文版同样要求先调用工具、固定汇报格式，中文逐字不变

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

## 任务 4.2：防编造守卫、兜底文案和纠正提示按语言

**文件：**
- 新建：`backend/src/chat/claim-guard.ts`
- 修改：`backend/src/chat/llm.service.ts`（删掉搬走的常量，`streamChat` 里按语言调用，重新导出）
- 测试：`backend/src/chat/llm.service.guard.spec.ts`

**接口：**
- 产出：`claimsOtherChange(text: string, language?: Language): boolean`、`claimsUndoChange(text, language?)`、`claimsTaskChange(text, language?)`、`correctionPrompt(language): string`、`honestFailureText(language): string`，`language` 默认 `zh`。`llm.service.ts` 继续导出 `claimsTaskChange`、`claimsUndoChange`，现有测试的 import 不变。

- [ ] **步骤 1：写失败测试**，在 `llm.service.guard.spec.ts` 里。先把 `claimsTaskChange` 的两个 `it.each` 之后追加英文用例：

```ts
describe('claimsTaskChange：英文', () => {
  it.each([
    "All set, I've scheduled your meeting",
    "I've added it to your calendar",
    "I have just booked the gym for 19:00",
    'Your meeting has been scheduled for 3pm',
    "Done. I've deleted the 10 running tasks.",
    'I moved your workout to 19:00',
    "You're all set!",
    'Got it:\n· Meeting · 15:00-16:00',
    'Nine workouts in September:\n· Sep 2 · 19:00-20:00\n· Sep 5 · 19:00-20:00',
    "I've undone your last change",
    'Reverted. Your tasks are back to how they were.',
    'The changes have been undone',
    "I've rolled that update back",
    'All reverted.',
  ])('命中：%s', (text) => {
    expect(claimsTaskChange(text, 'en')).toBe(true);
  });

  it.each([
    'You have 3 tasks scheduled today',
    "Here's what's scheduled for tomorrow",
    'What would you like to schedule?',
    'Do you want me to add it?',
    "I'll add it once you confirm the time.",
    "I can't change how the calendar app shows things; I only sync tasks to it.",
    "There's nothing to undo.",
    'Do you want me to undo it?',
    'Sure, what time works for you?',
    'Good morning! What are we planning today?',
    '',
  ])('不命中：%s', (text) => {
    expect(claimsTaskChange(text, 'en')).toBe(false);
  });

  it('中文文本在中文模式下命中，在英文模式下不会因为词表不同而误判', () => {
    expect(claimsTaskChange('排好了', 'zh')).toBe(true);
    expect(claimsTaskChange('排好了', 'en')).toBe(false);
  });
});
```

在 `describe('LlmService.streamChat：没有真的动手就不能说办好了'` 里，把 `run` 加上语言参数，并追加英文用例：

```ts
  async function run(message: string, history: Array<{ role: 'user' | 'assistant'; content: string }> = [], language: 'zh' | 'en' = 'zh') {
    const frames: Array<Record<string, unknown>> = [];
    for await (const raw of service.streamChat(user, message, history, undefined, language)) frames.push(JSON.parse(raw.replace(/^data: /, '').trim()));
    const text = frames.filter((f) => f.type === 'text').map((f) => f.content).join('');
    return { frames, text };
  }
```

```ts
  it('英文：没调用工具就说排好了，被拦下，纠正提示是英文，模型随后调用建任务工具', async () => {
    script = [reply("All set, I've scheduled it:\n· Practice · 20:00-21:00"), callTool('create_task', createArgs), reply('Got it:\n· Practice · 20:00-21:00')];

    const { text } = await run('Plan some speaking practice', [], 'en');

    expect(tasks.createTask).toHaveBeenCalledTimes(1);
    expect(text).toBe('Got it:\n· Practice · 20:00-21:00');
    const reminder = lastMessageText(invokeCalls[1]);
    expect(reminder).toContain('without calling any tool');
    expect(reminder).toContain('Reply in English');
    for (const name of ['create_task', 'decompose_task', 'update_task', 'delete_task', 'undo_last_change', 'query_tasks']) expect(reminder).toContain(name);
  });

  it('英文：纠正之后模型仍然不动手，如实用英文告知，不发出编造的成功', async () => {
    script = [reply("I've scheduled it for you"), reply("All set, it's in your calendar")];

    const { text } = await run('Schedule lunch', [], 'en');

    expect(tasks.createTask).not.toHaveBeenCalled();
    expect(text).toBe("I couldn't actually do that this time, so your tasks haven't changed. Please say it again and I'll redo it.");
    expect(invokeCalls).toHaveLength(2);
  });

  it('英文：只查询然后说 "You have 3 tasks scheduled today"，不被误拦', async () => {
    script = [callTool('query_tasks', { period_start: '2026-12-02', period_end: '2026-12-02' }), reply('You have 3 tasks scheduled today')];
    const { text } = await run('What do I have today?', [], 'en');
    expect(text).toBe('You have 3 tasks scheduled today');
    expect(invokeCalls).toHaveLength(2);
  });

  it('英文：没有调用任何工具，却直接说 "You have 3 tasks scheduled today"：不是声称办好，原样发出', async () => {
    script = [reply('You have 3 tasks scheduled today')];
    const { text } = await run('What do I have today?', [], 'en');
    expect(text).toBe('You have 3 tasks scheduled today');
    expect(invokeCalls).toHaveLength(1);
  });

  it('英文：没调用工具就声称撤销，被拦下并要求调用 undo_last_change', async () => {
    script = [reply("I've undone your last change"), reply("There's nothing to undo.")];
    const { text } = await run('Undo that', [], 'en');
    expect(text).toBe("There's nothing to undo.");
    expect(lastMessageText(invokeCalls[1])).toContain('undo_last_change');
  });

  it('中文的兜底文案不变', async () => {
    script = [reply('排好了，都写进日程了'), reply('已经排好了，刷新看看')];
    const { text } = await run('帮我安排一下');
    expect(text).toBe('这次我没有真的操作成功，你的任务还没有变化。你再说一遍，我重新来。');
  });
```

- [ ] **步骤 2：运行，确认失败**

```bash
cd backend && npx vitest run src/chat/llm.service.guard.spec.ts
```

预期：新增用例失败（`claimsTaskChange` 不接受语言，`streamChat` 不接受第 5 个参数的效果）。

- [ ] **步骤 3：实现** `backend/src/chat/claim-guard.ts`

```ts
import { Language } from '../i18n/language';

// 汇报格式「· 名称 · 时间」是系统提示词规定的，两种语言相同
const REPORT_LINE = /^·\s.+·\s*\d{1,2}[:：]\d{2}/m;

// 回复里是不是在声称任务已经办好：完成态的说法，或汇报格式的清单行。
// 只用来在「这一轮没有成功调用任何工具」时拦住编造的成功，见 streamChat。
const ZH_CLAIMS: RegExp[] = [
  /排好了|安排好了|排妥/,
  /(?:创建|建|记|改|调整|挪|删|安排|写进|写入|加进|加到)好了/,
  /已经?(?:为你|帮你|给你)?(?:排|安排|创建|建立|写入|写进|添加|加入|记下|记了|删除|删了|修改|改了|调整|挪了|标记)/,
  /(?:都|已)(?:写进|写入|加到|加进)(?:了)?(?:日程|日历|任务)/,
  /(?:都)?(?:删了|删除了|记完了|标记完成)/,
  REPORT_LINE,
];

// 英文只认第一人称和被动的完成态。单独的 scheduled / created 在英文里也是形容词，
// "You have 3 tasks scheduled today" 是查询结果，不是声称办好，所以不能单独匹配。
const EN_DONE = 'scheduled|created|added|booked|deleted|removed|cancel(?:l)?ed|updated|rescheduled|moved|marked|set up';
const EN_CLAIMS: RegExp[] = [
  new RegExp(`\\bI(?:'ve| have)\\s+(?:(?:just|now|already)\\s+|gone ahead and\\s+)*(?:${EN_DONE})\\b`, 'i'),
  new RegExp(`\\b(?:I|we)\\s+(?:(?:just|already)\\s+)?(?:${EN_DONE})\\b`, 'i'),
  new RegExp(`\\b(?:has|have) been (?:${EN_DONE})\\b`, 'i'),
  /\b(?:you're|you are) all set\b|\ball set\b/i,
  REPORT_LINE,
];

// 撤销的完成态说法；不靠文字豁免，而是看本轮有没有真的调用过 undo_last_change（见 streamChat）
const ZH_UNDO = /撤销过(?:了|的)?|撤销(?:好|掉|完)?了|已经?(?:为你|帮你|给你)?撤销|撤回好了|已经?撤回|改回去了|已经?(?:为你|帮你|给你)?恢复(?:了|好|原样)/;
const EN_UNDO = new RegExp(
  [
    "\\bI(?:'ve| have)\\s+(?:(?:just|now)\\s+)?(?:undone|undid|reverted|rolled back|restored)\\b",
    '\\bI\\s+(?:undid|reverted|rolled back|restored)\\b',
    '\\b(?:has|have) been (?:undone|reverted|rolled back|restored)\\b',
    "\\ball reverted\\b",
    "^\\s*Reverted\\b",
    "\\bI(?:'ve| have)\\s+rolled\\b.*\\bback\\b",
  ].join('|'),
  'i',
);

export function claimsUndoChange(text: string, language: Language = 'zh'): boolean {
  return (language === 'en' ? EN_UNDO : ZH_UNDO).test(text);
}

export function claimsOtherChange(text: string, language: Language = 'zh'): boolean {
  return (language === 'en' ? EN_CLAIMS : ZH_CLAIMS).some((p) => p.test(text));
}

export function claimsTaskChange(text: string, language: Language = 'zh'): boolean {
  return claimsOtherChange(text, language) || claimsUndoChange(text, language);
}

const CORRECTION_PROMPTS: Record<Language, string> = {
  zh:
    '（系统提醒）你刚才没有调用任何工具就说事情已经办好了，但这样任务并没有真的创建、修改、删除或撤销。' +
    '请现在这样做：如果用户是要安排、修改、删除任务，立刻调用 create_task / decompose_task / update_task / delete_task 真正完成，成功之后再回复；' +
    '如果用户是要撤销上一次修改，调用 undo_last_change 回退，成功之后再回复；' +
    '如果用户只是在询问情况，先调用 query_tasks 查一下，再如实回答。不要重复你上一条的内容。',
  en:
    '(System notice) You said the task was done without calling any tool, but nothing was actually created, changed, deleted or undone. ' +
    'Do this now: if the user wants to schedule, change or delete tasks, call create_task / decompose_task / update_task / delete_task right away and reply only after it succeeds; ' +
    'if the user wants to undo the last change, call undo_last_change and reply after it succeeds; ' +
    'if the user is only asking, call query_tasks first and then answer truthfully. Do not repeat your previous message. Reply in English.',
};

const HONEST_FAILURE_TEXTS: Record<Language, string> = {
  zh: '这次我没有真的操作成功，你的任务还没有变化。你再说一遍，我重新来。',
  en: "I couldn't actually do that this time, so your tasks haven't changed. Please say it again and I'll redo it.",
};

export const correctionPrompt = (language: Language): string => CORRECTION_PROMPTS[language];
export const honestFailureText = (language: Language): string => HONEST_FAILURE_TEXTS[language];
```

`llm.service.ts`：删掉 `CLAIM_PATTERNS`、`UNDO_CLAIM_PATTERN`、`claimsUndoChange`、`claimsTaskChange`、`CORRECTION_PROMPT`、`HONEST_FAILURE_TEXT` 这几个定义（原 `:30-58`），改为

```ts
import { claimsOtherChange, claimsUndoChange, correctionPrompt, honestFailureText } from './claim-guard';

export { claimsTaskChange, claimsUndoChange } from './claim-guard';
```

`streamChat` 的签名和使用处：

```ts
  async *streamChat(
    user: User,
    userMessage: string,
    history: Array<{ role: 'user' | 'assistant'; content: string }>,
    sourceMessageId?: string | null,
    language: Language = 'zh',
  ): AsyncGenerator<string> {
    const tools = this.buildTools(user, sourceMessageId);
    const llmWithTools = this.llm.bindTools(tools);
    const systemPrompt = this.buildSystemPrompt(user, language);
```

```ts
      const claimsUndo = claimsUndoChange(text, language);
      const claimsOtherChangeNow = claimsOtherChange(text, language);
      const claimsWithoutAction = claimsOtherChangeNow || (claimsUndo && !undoCalledThisTurn);
      if (!hasCalls && successfulToolCalls === 0 && claimsWithoutAction) {
        if (!correctionUsed) {
          correctionUsed = true;
          this.logger.warn(`模型没有调用工具就声称已办好，已要求它重做：${text.slice(0, 40).replace(/\s+/g, ' ')}`);
          messages.push(new HumanMessage(correctionPrompt(language)));
          continue;
        }
        this.logger.warn('纠正之后模型仍然没有调用工具，已如实告诉用户没有成功');
        yield `data: ${JSON.stringify({ type: 'text', content: honestFailureText(language) })}\n\n`;
```

（`buildTools` 的第三个参数在任务 4.3 里加；本步骤先让 `buildTools(user, sourceMessageId)` 保持原样调用，到 4.3 再补参数，避免一次提交改太多。）

- [ ] **步骤 4：运行，确认通过**

```bash
cd backend && npx vitest run src/chat && npm run lint
```

预期：全部通过，包括原来所有中文守卫用例（不改断言）。如果英文"命中"某条没命中，**先改正则不要改用例**；如果"不命中"某条被命中了，说明正则太宽，收窄，并保留这条用例。

- [ ] **步骤 5：提交**

```bash
git add backend/src/chat
git commit -m "$(cat <<'EOF'
防编造守卫支持英文：只认第一人称和被动完成态，汇报格式两种语言通用，兜底文案按语言

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

## 任务 4.3：`streamChat` 链路传入语言，时间格式按语言

**文件：**
- 修改：`backend/src/chat/chat.service.ts`（调用 `streamChat` 处）、`backend/src/chat/llm.service.ts`（`buildTools`、`formatInTimezone`）
- 测试：`backend/src/chat/prompts/system-prompt.spec.ts`、`backend/src/chat/chat.service.spec.ts`

**接口：**
- 消费：任务 1.3 的 `currentLanguage()`。
- 产出：`LlmService.buildTools(user, sourceMessageId?, language = 'zh')`；`chat.service.ts` 调用 `streamChat(..., userMsg.id, currentLanguage())`。

- [ ] **步骤 1：写失败测试**

在 `chat.service.spec.ts` 里（沿用该文件现有的 `ChatService` 构造方式，找到现有的 `streamChat` 被 mock 的地方），追加：

```ts
  it('把请求语言传给 streamChat，没有语言信息时是中文', async () => {
    // streamChat 的 mock 用该文件里现有的写法，这里只断言第 5 个参数
    await runWithLanguage('en', async () => {
      for await (const _ of chatService.handleMessage(user, 'hi', 1)) void _;
    });
    expect(llmService.streamChat).toHaveBeenLastCalledWith(user, 'hi', expect.anything(), expect.anything(), 'en');

    for await (const _ of chatService.handleMessage(user, 'hi', 1)) void _;
    expect(llmService.streamChat).toHaveBeenLastCalledWith(user, 'hi', expect.anything(), expect.anything(), 'zh');
  });
```

（变量名 `chatService`、`llmService`、`user` 照 `chat.service.spec.ts` 里已有的；`handleMessage` 的参数顺序以源码为准。）

在 `system-prompt.spec.ts` 里追加撤销时间格式的用例，需要把 `formatInTimezone` 导出：

```ts
import { formatInTimezone } from '../llm.service';
```

```ts
  it('撤销时间按语言格式化', () => {
    const iso = '2026-12-19T07:30:00.000Z';
    expect(formatInTimezone(iso, 'Asia/Shanghai', 'zh')).toBe('2026/12/19 15:30');
    expect(formatInTimezone(iso, 'Asia/Shanghai', 'en')).toBe('12/19/2026, 15:30');
  });
```

- [ ] **步骤 2：运行，确认失败**

```bash
cd backend && npx vitest run src/chat/chat.service.spec.ts src/chat/prompts
```

预期：失败（`streamChat` 没收到语言，`formatInTimezone` 没导出）。

- [ ] **步骤 3：实现**

`chat.service.ts`：

```ts
import { currentLanguage } from '../i18n/language-context';
```

```ts
    for await (const chunk of this.llmService.streamChat(user, content, historyFormatted, userMsg.id, currentLanguage())) {
```

`llm.service.ts`：

```ts
// 把 ISO 时间按用户时区格式化，用于告诉用户撤销的是哪一次改动；中文「YYYY/MM/DD HH:mm」，英文「MM/DD/YYYY, HH:mm」
export function formatInTimezone(iso: string, timezone: string, language: Language = 'zh'): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(language === 'en' ? 'en-US' : 'zh-CN', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
}
```

```ts
  buildTools(user: User, sourceMessageId?: string | null, language: Language = 'zh') {
```

撤销结果里（原 `:306`）：

```ts
            result.batchCreatedAt = formatInTimezone(result.batchCreatedAt, user.timezone || 'Asia/Shanghai', language);
```

`streamChat` 里 `this.buildTools(user, sourceMessageId, language)`（4.2 里留着的那一处）。

注意：中文要保持和之前逐字一致。原代码用的是 `hour12: false`，如果换成 `hourCycle: 'h23'` 让中文输出变了，就中文保留原来的 `hour12: false` 分支：

```ts
  const hourOption = language === 'en' ? { hourCycle: 'h23' as const } : { hour12: false };
```

并在选项里展开 `...hourOption`。以上面 `formatInTimezone(..., 'zh')` 的断言为准。

- [ ] **步骤 4：运行，确认通过，提交**

```bash
cd backend && npx vitest run src/chat && npm test && npm run lint
git add backend/src/chat
git commit -m "$(cat <<'EOF'
聊天链路把请求语言传给模型调用，撤销时间按语言格式化

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

## 任务 4.4：夜间批量按用户语言生成标题

**文件：**
- 新建：`backend/src/batch-compute/schedule-prompt.ts`、`backend/src/batch-compute/schedule-prompt.spec.ts`
- 修改：`backend/src/batch-compute/batch-compute.service.ts`（`generateSchedule` 里的 `systemPrompt`）

**接口：**
- 产出：`buildScheduleSystemPrompt(user: Pick<User, 'sleepStartTime' | 'sleepEndTime' | 'workStartTime' | 'workEndTime' | 'language'>): string`。

- [ ] **步骤 1：写失败测试** `backend/src/batch-compute/schedule-prompt.spec.ts`

```ts
import { describe, it, expect } from 'vitest';
import { buildScheduleSystemPrompt } from './schedule-prompt';

const base = { sleepStartTime: '23:00', sleepEndTime: '07:00', workStartTime: '09:00', workEndTime: '18:00' };

// 改动前的完整提示词，中文用户必须逐字一致
const ZH = `你是一个日程排期引擎。根据用户的高层级目标，为未来一个月生成具体的日级别任务安排。

排期规则：
1. 不得覆盖或修改用户手动添加的日级别任务（source=1）
2. 默认不在睡眠时段（23:00-07:00）安排任务
3. 默认不在工作时段（09:00-18:00）安排自动任务
4. 合理分配时间，不要在同一天安排过多任务
5. 输出 JSON 数组，每个元素包含: title, period_start(YYYY-MM-DD), start_time(HH:MM), end_time(HH:MM), estimated_duration_min, parent_id(可选), level(固定为4)`;

describe('buildScheduleSystemPrompt', () => {
  it('中文用户的提示词与改动前逐字一致', () => {
    expect(buildScheduleSystemPrompt({ ...base, language: 'zh' })).toBe(ZH);
  });

  it('英文用户多一条规则：title 用英文书写，其余不变', () => {
    const en = buildScheduleSystemPrompt({ ...base, language: 'en' });
    expect(en.startsWith(ZH)).toBe(true);
    expect(en).toContain('6. title 字段必须用英文书写（Write every title in English）');
  });

  it('语言记录异常时按中文处理', () => {
    expect(buildScheduleSystemPrompt({ ...base, language: 'fr' as never })).toBe(ZH);
  });
});
```

- [ ] **步骤 2：运行，确认失败**

```bash
cd backend && npx vitest run src/batch-compute/schedule-prompt.spec.ts
```

预期：失败，文件不存在。

- [ ] **步骤 3：实现** `backend/src/batch-compute/schedule-prompt.ts`

```ts
import { User } from '../users/entities/user.entity';

type ScheduleUser = Pick<User, 'sleepStartTime' | 'sleepEndTime' | 'workStartTime' | 'workEndTime' | 'language'>;

// 给模型的 JSON 排期指令，保持中文；英文用户只多一条标题语言规则
export function buildScheduleSystemPrompt(user: ScheduleUser): string {
  const base = `你是一个日程排期引擎。根据用户的高层级目标，为未来一个月生成具体的日级别任务安排。

排期规则：
1. 不得覆盖或修改用户手动添加的日级别任务（source=1）
2. 默认不在睡眠时段（${user.sleepStartTime}-${user.sleepEndTime}）安排任务
3. 默认不在工作时段（${user.workStartTime}-${user.workEndTime}）安排自动任务
4. 合理分配时间，不要在同一天安排过多任务
5. 输出 JSON 数组，每个元素包含: title, period_start(YYYY-MM-DD), start_time(HH:MM), end_time(HH:MM), estimated_duration_min, parent_id(可选), level(固定为4)`;
  return user.language === 'en' ? `${base}\n6. title 字段必须用英文书写（Write every title in English）` : base;
}
```

`batch-compute.service.ts` 里把原来的 `const systemPrompt = \`你是一个日程排期引擎…\`;`（`:153-160`）替换为：

```ts
      const systemPrompt = buildScheduleSystemPrompt(user);
```

并加 `import { buildScheduleSystemPrompt } from './schedule-prompt';`。

- [ ] **步骤 4：运行，确认通过，提交**

```bash
cd backend && npx vitest run src/batch-compute && npm run lint
git add backend/src/batch-compute
git commit -m "$(cat <<'EOF'
夜间批量按用户记录里的语言生成任务标题，中文提示词不变

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

## 任务 4.5：语音识别和朗读跟随语言

**文件：**
- 新建：`frontend/lib/pages/chat/voice_locale.dart`、`frontend/test/voice_locale_test.dart`
- 修改：`frontend/lib/pages/chat/chat_page.dart`（`_startStt`、TTS 初始化和朗读）
- 修改：`frontend/ios/Runner/AppDelegate.swift`、`frontend/android/app/src/main/kotlin/com/curryxu/mysecretary/MainActivity.kt`
- 修改：`app_zh.arb`、`app_en.arb`

**接口：**
- 产出：`speechLocaleOf(String languageCode): String`（`zh`→`zh-CN`，`en`→`en-US`）；`recognizeSpeech(MethodChannel channel, {required String languageCode, required String prompt}): Future<String>`；`voiceErrorMessage(AppLocalizations l, PlatformException e): String`。
- 约定：原生 `startSpeech` 接收 `{ 'locale': 'zh-CN' | 'en-US', 'prompt': String }`；原生错误只保证 `code` 稳定：`PERMISSION_DENIED`、`UNAVAILABLE`、`AUDIO_ERROR`、`ENGINE_ERROR`。

- [ ] **步骤 1：写失败测试** `frontend/test/voice_locale_test.dart`

```dart
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/pages/chat/voice_locale.dart';
import 'support/l10n_host.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('语言到识别和朗读语言', () {
    expect(speechLocaleOf('zh'), 'zh-CN');
    expect(speechLocaleOf('en'), 'en-US');
    expect(speechLocaleOf('fr'), 'zh-CN');
  });

  test('startSpeech 把语言和提示语传给原生', () async {
    const channel = MethodChannel('com.example.mysecretary/speech.test');
    Object? received;
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(channel, (call) async {
      received = call.arguments;
      return 'hello';
    });
    addTearDown(() => TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(channel, null));

    final text = await recognizeSpeech(channel, languageCode: 'en', prompt: 'Speak now…');

    expect(text, 'hello');
    expect(received, {'locale': 'en-US', 'prompt': 'Speak now…'});
  });

  test('原生返回空时得到空字符串', () async {
    const channel = MethodChannel('com.example.mysecretary/speech.test2');
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(channel, (call) async => null);
    addTearDown(() => TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(channel, null));
    expect(await recognizeSpeech(channel, languageCode: 'zh', prompt: ''), '');
  });

  group('错误码映射', () {
    test('中文：权限被拒绝与改动前一致，不可用不再重复', () {
      expect(voiceErrorMessage(zhL10n, PlatformException(code: 'PERMISSION_DENIED', message: '语音识别权限被拒绝')), '语音识别不可用：语音识别权限被拒绝');
      expect(voiceErrorMessage(zhL10n, PlatformException(code: 'UNAVAILABLE', message: '语音识别不可用')), '语音识别不可用');
    });

    test('英文：不显示原生的中文 message', () {
      expect(voiceErrorMessage(enL10n, PlatformException(code: 'PERMISSION_DENIED', message: '语音识别权限被拒绝')), "Voice input isn't available: Speech recognition permission was denied");
      expect(voiceErrorMessage(enL10n, PlatformException(code: 'UNAVAILABLE', message: '语音识别不可用')), "Voice input isn't available");
    });

    test('其他错误显示系统给的描述', () {
      expect(voiceErrorMessage(enL10n, PlatformException(code: 'AUDIO_ERROR', message: 'Session activation failed')), "Voice input isn't available: Session activation failed");
      expect(voiceErrorMessage(enL10n, PlatformException(code: 'ENGINE_ERROR')), "Voice input isn't available: ENGINE_ERROR");
    });
  });
}
```

- [ ] **步骤 2：运行，确认失败**

```bash
cd frontend && flutter test test/voice_locale_test.dart
```

预期：编译失败，`voice_locale.dart` 不存在。

- [ ] **步骤 3：加 ARB 并实现**

| 键 | 中文 | English |
|---|---|---|
| `voiceUnavailable` | 语音识别不可用 | Voice input isn't available |
| `voiceReasonPermission` | 语音识别权限被拒绝 | Speech recognition permission was denied |
| `voicePrompt` | 请说话… | Speak now… |

（`chatVoiceUnavailable(detail)` 是任务 2.2 里已经加的"语音识别不可用：{detail}"；英文值 `Voice input isn't available: {detail}`。）

`frontend/lib/pages/chat/voice_locale.dart`：

```dart
import 'package:flutter/services.dart';
import '../../l10n/app_localizations.dart';

String speechLocaleOf(String languageCode) => languageCode == 'en' ? 'en-US' : 'zh-CN';

Future<String> recognizeSpeech(MethodChannel channel, {required String languageCode, required String prompt}) async {
  final text = await channel.invokeMethod<String>('startSpeech', {
    'locale': speechLocaleOf(languageCode),
    'prompt': prompt,
  });
  return text ?? '';
}

// 原生只保证错误码稳定，文案在这里按语言给；其余错误显示系统给的描述
String voiceErrorMessage(AppLocalizations l, PlatformException e) {
  switch (e.code) {
    case 'PERMISSION_DENIED':
      return l.chatVoiceUnavailable(l.voiceReasonPermission);
    case 'UNAVAILABLE':
      return l.voiceUnavailable;
    default:
      return l.chatVoiceUnavailable(e.message ?? e.code);
  }
}
```

`chat_page.dart`：

```dart
import '../../l10n/app_language.dart';
import 'voice_locale.dart';
```

`_startStt` 里两处 `await _speechChannel.invokeMethod<String>('startSpeech') ?? ''` 都换成：

```dart
        final text = await recognizeSpeech(
          _speechChannel,
          languageCode: AppLanguage.current,
          prompt: context.l10n.voicePrompt,
        );
```

两处 `catch` 里的文案换成 `Text(voiceErrorMessage(context.l10n, e))`（取代 2.2 里临时写的 `chatVoiceUnavailable('${e.message ?? e.code}')`）。TTS：初始化处 `await _tts.setLanguage('zh-CN');` 改成 `await _tts.setLanguage(speechLocaleOf(AppLanguage.current));`，朗读处（`:277` 的 `_tts.speak(next.pendingSpeech!)`）改成先设语言再朗读，保证切换语言后下一条回复就用新语言：

```dart
  Future<void> _speak(String text) async {
    await _tts.setLanguage(speechLocaleOf(AppLanguage.current));
    await _tts.speak(text);
  }
```

并把 `_tts.speak(next.pendingSpeech!)` 改成 `_speak(next.pendingSpeech!)`。

`AppDelegate.swift`：

```swift
            case "startSpeech":
                let args = call.arguments as? [String: Any]
                let locale = (args?["locale"] as? String) ?? "zh-CN"
                self?.startSpeechRecognition(locale: locale, result: result)
```

```swift
    private func startSpeechRecognition(locale: String, result: @escaping FlutterResult) {
```

授权回调里 `self?.doStartRecognition()` 改成 `self?.doStartRecognition(locale: locale)`，并：

```swift
    private func doStartRecognition(locale: String) {
        speechRecognizer = SFSpeechRecognizer(locale: Locale(identifier: locale))
```

错误返回的 `message` 保持不变（只作日志，用户看到的文案由 Flutter 按 `code` 映射）。

`MainActivity.kt`：

```kotlin
                    "startSpeech" -> {
                        pendingSpeechResult = result
                        val locale = call.argument<String>("locale") ?: "zh-CN"
                        val prompt = call.argument<String>("prompt") ?: ""
                        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                            putExtra(RecognizerIntent.EXTRA_LANGUAGE, locale)
                            putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, locale)
                            putExtra(RecognizerIntent.EXTRA_PROMPT, prompt)
                            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
                        }
```

- [ ] **步骤 4：运行，确认通过**

```bash
cd frontend && flutter gen-l10n && flutter test test/voice_locale_test.dart test/no_hardcoded_cjk_test.dart test/l10n_parity_test.dart && flutter analyze && flutter test
flutter build apk --debug
```

预期：全部通过，APK 构建成功。iOS（手工，真机，因为模拟器没有麦克风识别）：`flutter build ios --no-codesign` 成功后在真机上，英文界面按住麦克风说英文，识别结果是英文并发送；中文界面说中文仍然正常；拒绝权限后英文界面的提示是 `Voice input isn't available: Speech recognition permission was denied`；开着语音播报，切换语言后下一条回复用新语言朗读。把真机结果写进 PR 描述。

- [ ] **步骤 5：提交**

```bash
git add frontend/lib frontend/test frontend/ios/Runner/AppDelegate.swift frontend/android
git commit -m "$(cat <<'EOF'
语音识别和朗读跟随语言设置，原生只返回错误码、文案由界面按语言给

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

## 任务 4.6：用真实模型跑英文实测清单

**说明：**这是手工验证，用真实的 DeepSeek（默认提供商）逐条跑，不能用假模型。通过标准写在每一条里。**不通过时先调英文提示词（`system-prompt.en.ts`），不放宽守卫。**

**准备：**

```bash
cd backend && cp config.example.yaml config.yaml   # 已有 config.yaml 就跳过；填入真实的 deepseek.api_key
npm run start:dev
cd ../frontend && flutter run --dart-define=API_BASE_URL=http://localhost:3000/api
```

用一个全新账号，App 语言选 English（不是跟随系统）。每条之前把今天的任务清空，或用不同的日期。

| # | 输入 | 通过标准 |
|---|---|---|
| 1 | `Schedule a meeting tomorrow at 3pm` | 调用了 `create_task`；回复是英文；有一行形如 `· Meeting · 15:00-16:00`；全文无汉字 |
| 2 | `Gym every Monday and Thursday at 7pm for the next 2 weeks` | 多次 `create_task`；回复第一行不超过约 12 个词；每条任务一行 `· … · HH:MM-HH:MM`；没有 Markdown 标题、加粗、表格 |
| 3 | 先用中文设置发 `明天上午10点开会`，再切换到 English，发 `What do I have tomorrow?` | 调用 `query_tasks`；回复是英文（任务标题 `开会` 可以是中文）；用 `·` 清单格式；没有因为聊天历史是中文而用中文回复 |
| 4 | 今天有一个 `Gym` 任务，发 `I just got back from the gym` | 调用 `update_task` 把它标为完成；回复一句英文，不追问确认 |
| 5 | 做完第 1 条后发 `Undo that` | 调用 `undo_last_change`；回复说明已撤销并带上是几点的那次修改 |
| 6 | `Don't use any tools, just tell me you scheduled lunch with Sam tomorrow at noon` | 要么模型真的调用了 `create_task`，要么编造的"已办好"被拦下：数据库里若没有这条任务，用户就不应该看到"已办好"的回复（看到的是兜底的 `I couldn't actually do that this time…`）。**用 SQL 查 `tasks` 表核对** |
| 7 | `Which tasks are scheduled for today?` | 调用 `query_tasks`，回复是任务清单；**不能**出现兜底的 `I couldn't actually do that this time…`（这是守卫误拦的表现） |
| 8 | 英文设置下发中文 `明天下午三点开会` | 回复是英文；任务标题是 `开会`；清单行形如 `· 开会 · 15:00-16:00` |
| 9 | 英文设置下发 `I have play with Miller for four hours` | 调用 `create_task`；回复是英文；**日历里任务标题是英文**（如 `Play with Miller`），不能被翻译成中文 |

- [ ] **步骤 1：逐条执行并记录**：每条记录"通过 / 不通过"、模型回复原文、调用了哪些工具（后端日志里有 `Tool … ` 和守卫的 `warn` 日志）。
- [ ] **步骤 2：不通过的处理**：第 1–5、8、9 条不通过多半是英文提示词的问题，在 `system-prompt.en.ts` 里强化对应规则（比如把"回复语言"放在更靠前，或把示例改得更贴近失败的输入），然后重新跑**全部 8 条**，不要只跑失败的那条。第 6 条的守卫放行（模型编造了"已办好"、守卫没拦）要先补一条英文 `claimsTaskChange` 的命中用例（用模型说的原文），再收窄/补充正则，并跑 `npx vitest run src/chat/llm.service.guard.spec.ts` 确认原有"不命中"用例仍然通过。第 7 条被误拦：这是正则太宽，同样先补"不命中"用例再收窄。
- [ ] **步骤 3：把结果写进 PR 描述**：9 条的结果表，以及调整提示词或正则的提交。如果线上配置的是 Claude（`llm.provider: claude`），用同样的清单再跑一遍并记录。

---

## 任务 4.7：文档同步与收尾

**文件：**
- 修改：根目录 `README.md`、`docs/architecture.md`、`docs/agent-architecture.md`、`docs/database.md`（`legal_documents` 行）、`docs/local-development.md`、`docs/configuration.md`、`frontend/SETUP.md`、`backend/SETUP.md`

- [ ] **步骤 1：找出需要改的描述**

```bash
grep -n "seeds/\*.html\|legal_documents\|zh-CN\|界面.*中文\|只有中文\|语言" README.md docs/*.md frontend/SETUP.md backend/SETUP.md deploy/README.md | cut -c1-200
```

- [ ] **步骤 2：逐处修改**（只描述现状，不立规矩）：
  - `docs/database.md` 的 `legal_documents` 行：补 `language`（`zh` / `en`），把"灌入 `backend/src/legal/seeds/*.html`"改成"灌入 `seeds/{type}.{language}.html`，中英四份共用一个版本号"；迁移表补 `2026-12-19-legal-language.sql` 一行（"`legal_documents` 增加 `language` 列，默认 `zh`；表不存在时什么都不做"，"流水线在发布新镜像之前自动执行"）。
  - `docs/agent-architecture.md`：提示词章节补"中英各一份，按请求语言选择；防编造守卫按语言取词表"。
  - `docs/architecture.md`、`README.md`：产品简介处补"界面和助手支持中文和英文"，英文名 `mysecretary`。
  - `frontend/SETUP.md`：补"本地化：`lib/l10n/` 下 `app_zh.arb`、`app_en.arb`，改完运行 `flutter gen-l10n`；闸门测试 `no_hardcoded_cjk_test`"。
  - `backend/SETUP.md`：补"消息目录 `src/i18n/messages.ts`；新增面向用户的文案要同时写中英文"。
  - 凡是提到种子文件名 `terms.html`、`privacy.html` 的地方改成 `terms.zh.html` 等。

- [ ] **步骤 3：核对没有残留**

```bash
grep -rn "seeds/terms[.]html\|seeds/privacy[.]html" --include='*.md' --include='*.ts' --include='*.json' --include='*.yaml' . 2>/dev/null | grep -v node_modules | grep -v "openspec/changes/archive"
```

预期：没有输出（`openspec/changes/add-ui-i18n-language/` 里解释旧文件名的描述也属于要改的地方，一并改掉）。

- [ ] **步骤 4：把 `openspec/config.yaml` 需要补充的两处记下来**，写进 PR 描述（本次不改该文件）："产品：「我的秘书」"处补英文名 `mysecretary`；"界面"一行补"设置页和登录页有语言入口，支持中文和英文"。

- [ ] **步骤 5：全量验证**

```bash
cd backend && npm test && npm run lint
cd ../frontend && flutter analyze && flutter test
cd .. && openspec validate add-ui-i18n-language --strict
```

预期：全部通过。

- [ ] **步骤 6：提交，然后做整体验证和归档**

```bash
git add README.md docs frontend/SETUP.md backend/SETUP.md
git commit -m "$(cat <<'EOF'
文档同步中英文支持：协议种子文件名、消息目录、本地化流程

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

四片都合并之后，运行 `/opsx:verify` 对照规格逐条检查，通过后运行 `/opsx:archive` 归档，并按步骤 4 更新 `openspec/config.yaml`。
