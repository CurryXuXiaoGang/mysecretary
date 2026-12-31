// backend/src/plugins/recipes/recipe-purposes.ts
// 新建插件第一步的六类用途和现成的例子，内容见规格 plugin/builder「每一类问什么」。
// 每一类有哪几步写在 App 里（按 id 认），所以改例子和文字不用发版，加一类用途才要
import type { Language } from '../../i18n/language';
import { RECIPE_LIMITS, type RecipeAbility, type RecipeField, type RecipePackage } from './recipe-package';
import { isPlanOnly } from './recipe-plan';

/** 和插件包同构的草稿：字段编号、"什么时候用"保存时由后端补上；留给用户填的是空串 */
export type RecipeDraft = Omit<RecipePackage, 'version' | 'language' | 'record' | 'abilities'> & {
  record?: { fields: Array<Omit<RecipeField, 'key'>> };
  abilities: Array<Omit<RecipeAbility, 'when'>>;
};

export interface RecipeExample {
  id: string;
  label: string;
  draft: RecipeDraft;
  /** 试写时预填的内容，最后一步也用它拼出用户说的话；按周练习的是预填的那句"想练什么"；用不到的是空串 */
  sample: string;
  /** 记东西：打开到点提醒时先填好的一句问话；没有的由 App 按要记的第一项写 */
  ask?: string;
}

export interface RecipePurpose {
  id: 'log' | 'daily' | 'write' | 'inbox' | 'remind' | 'practice';
  title: string;
  description: string;
  /** 名字里取不出字时图标上用的字 */
  glyph: string;
  color: string;
  examples: RecipeExample[];
}

/**
 * 按结构认出是哪类用途；混着搭的认不出，返回 null。
 * 和 App 的 purposeOf（frontend/lib/pages/plugins/widgets/builder/builder_flow.dart）是同一套规则，两边要一起改
 */
export function purposeOf(pkg: RecipePackage): RecipePurpose['id'] | null {
  if (pkg.plan) return isPlanOnly(pkg) ? 'practice' : null;
  const does = pkg.abilities.map(a => a.action).join();
  const { record, daily, page, remind } = pkg;
  const showsRecords = !!record && page?.show === 'records';

  if (showsRecords && does === 'add_record,show_recent' && (!daily || daily.source === 'records_summary')) return 'log';
  if (remind) return !record && does === '' && !daily && !page ? 'remind' : null;
  if (
    showsRecords && does === 'add_record,suggest_tasks' && pkg.abilities[1].recentDays > 0 &&
    record.fields.length === 1 && record.fields[0].type === 'text' && !daily
  ) return 'inbox';
  if (record) return null;
  if (does === 'ask_model' && !daily && !page) return 'write';
  const ownLines = daily?.source === 'pool' && page?.show === 'pool';
  const aiLines = daily?.source === 'model' && !page;
  return does === '' && (ownLines || aiLines) ? 'daily' : null;
}

export function recipePurposes(language: Language): RecipePurpose[] {
  // 中英文挨着写，结构只有一份，两种语言不会对不上
  const tr = (zh: string, en: string) => (language === 'zh' ? zh : en);
  const BLUE = '#2563EB', AMBER = '#D97706', GREEN = '#059669', PURPLE = '#7C3AED', TEAL = '#0891B2', PINK = '#DB2777';
  const WORKDAYS = [1, 2, 3, 4, 5], EVERY_DAY = [...WORKDAYS, 6, 7];

  const log = (
    name: string, glyph: string, intro: string, fields: NonNullable<RecipeDraft['record']>['fields'],
    add: string, recent: string, dailySummary = true,
  ): RecipeDraft => ({
    name, intro, icon: { glyph, color: BLUE },
    record: { fields },
    abilities: [{ action: 'add_record', example: add }, { action: 'show_recent', example: recent }],
    ...(dailySummary ? { daily: { source: 'records_summary' } } : {}),
    page: { show: 'records' },
  });
  const write = (name: string, glyph: string, intro: string, prompt: string, example: string): RecipeDraft => ({
    name, intro, icon: { glyph, color: GREEN }, abilities: [{ action: 'ask_model', example, prompt }],
  });
  const callMe = (name: string, glyph: string, times: string[], days: number[], text: string): RecipeDraft => ({
    name, intro: name && tr('到点叫你一声', 'A nudge at the time you pick'), icon: { glyph, color: TEAL },
    abilities: [], remind: { times, days, text },
  });
  // 名字、简介和计划等起草好、或者自己写了才有
  const practice = (id: string, label: string, sample: string): RecipeExample => ({
    id, label, sample, draft: { name: '', intro: '', icon: { glyph: tr('练', 'P'), color: PINK }, abilities: [] },
  });
  const note = { label: tr('备注', 'Note'), type: 'text' } as const;
  const readyToUse = tr('按你的要求写，写好直接用', 'Writes it your way, ready to use');

  return [
    {
      id: 'log', glyph: tr('记', 'L'), color: BLUE,
      title: tr('记东西，回头看', 'Keep a log'),
      description: tr(
        '你说"刚喝了两杯水"，它记下来；想看时告诉你这周一共喝了多少',
        'Say "Just had two cups of water" and it saves it; ask later and it tells you how much you had this week',
      ),
      examples: [
        {
          id: 'water', label: tr('喝水', 'Water'), sample: '', ask: tr('今天喝了几杯水？', 'How many cups of water today?'),
          draft: log(
            tr('喝水记录', 'Water log'), tr('水', 'W'), tr('喝水，说一句就记下', 'Say it and your water is saved'),
            [{ label: tr('杯数', 'Water'), type: 'number', unit: tr('杯', 'cups'), agg: 'sum' }],
            tr('刚喝了两杯水', 'Just had two cups of water'), tr('这周喝了多少水', 'How much water this week?'),
          ),
        },
        {
          id: 'weight', label: tr('体重', 'Weight'), sample: '', ask: tr('今天体重多少？', "What's your weight today?"),
          draft: log(
            tr('体重记录', 'Weight log'), tr('重', 'W'), tr('体重，说一句就记下', 'Say it and your weight is saved'),
            [{ label: tr('体重', 'Weight'), type: 'number', unit: tr('公斤', 'kg'), agg: 'latest' }],
            tr('今天早上 62.5 公斤', '62.5 kg this morning'), tr('最近体重怎么样', "How's my weight lately?"), false,
          ),
        },
        {
          id: 'spending', label: tr('记账', 'Spending'), sample: '', ask: tr('今天花了多少钱？', 'How much did you spend today?'),
          draft: log(
            tr('记账本', 'Spending log'), tr('账', 'S'), tr('花了多少，说一句就记下', 'Say it and your spending is saved'),
            [
              { label: tr('金额', 'Amount'), type: 'number', unit: tr('元', 'USD'), agg: 'sum' },
              {
                label: tr('花在哪', 'Spent on'), type: 'choice',
                options: [tr('吃饭', 'Food'), tr('交通', 'Travel'), tr('购物', 'Shopping'), tr('其他', 'Other')],
              },
              note,
            ],
            tr('午饭花了 35 块', 'Lunch was 35 dollars'), tr('这周花了多少钱', 'What did I spend this week?'),
          ),
        },
        {
          id: 'checkin', label: tr('打卡', 'Check-in'), sample: '', ask: tr('今天打卡了吗？', 'Did you check in today?'),
          draft: log(
            tr('打卡本', 'Check-ins'), tr('卡', 'C'), tr('打卡，说一句就记下', 'Say it and your check-in is saved'),
            [{ label: tr('完成', 'Done'), type: 'boolean' }, note],
            tr('今天的打卡完成了', 'Done for today'), tr('最近打卡怎么样', 'How are my check-ins going?'),
          ),
        },
        {
          id: 'after-work', label: tr('下班三问', 'After work'), sample: '',
          draft: {
            ...log(
              tr('下班三问', 'After work'), tr('下', 'A'), tr('一天三句，说一次就记下', 'Three lines a day, saved in one go'),
              [tr('满意的事', 'Win'), tr('卡住的地方', 'Stuck on'), tr('明天先做', 'Tomorrow')].map(label => ({ label, type: 'text' as const })),
              tr('登录页上线了；测试环境老是挂；明天先写周报', 'Shipped it; CI broke; report'),
              tr('最近下班三问写了什么', 'How did my days go?'), false,
            ),
            remind: {
              times: ['17:30'], days: WORKDAYS,
              text: tr('今天最满意的一件事？\n卡在哪了？\n明天先做什么？', 'Best thing today?\nWhere did you get stuck?\nWhat comes first tomorrow?'),
            },
          },
        },
        {
          id: 'custom', label: tr('自己定', 'My own'), sample: '',
          draft: log('', tr('记', 'L'), '', [{ label: '', type: 'text' }], '', ''),
        },
      ],
    },
    {
      id: 'daily', glyph: tr('句', 'D'), color: AMBER,
      title: tr('每天给我一条', 'One line a day'),
      description: tr('每天打开聊天，先看到一句你喜欢的话', 'Open the chat each day and start with a line you like'),
      examples: [{
        id: 'line', label: tr('每日一句', 'Daily line'), sample: '',
        draft: {
          name: tr('每日一句', 'Daily line'), intro: tr('每天给你一条', 'One for you every day'),
          icon: { glyph: tr('句', 'D'), color: AMBER },
          abilities: [], daily: { source: 'pool', pool: [], order: 'sequential' }, page: { show: 'pool' },
        },
      }],
    },
    {
      id: 'write', glyph: tr('写', 'W'), color: GREEN,
      title: tr('帮我写东西', 'Write for me'),
      description: tr(
        '你说这周干了什么，它按你定的格式写成周报',
        'Tell it what you did this week and it writes the report in the format you set',
      ),
      examples: [
        {
          id: 'report', label: tr('周报', 'Weekly report'),
          sample: tr('改了登录页，修了两个 bug，和产品对了下周需求', "Redid the login page, fixed two bugs, agreed next week's requirements with product"),
          draft: write(
            tr('周报助手', 'Week report'), tr('周', 'W'), readyToUse,
            tr(
              '写成三段：本周完成、遇到的问题、下周计划。语气正式，300 字以内。',
              'Write three parts: done this week, problems, plans for next week. Formal tone, under 200 words.',
            ),
            tr('帮我把这周写成周报', 'Turn my week into a report'),
          ),
        },
        {
          id: 'email', label: tr('回邮件', 'Email reply'),
          sample: tr('告诉客户周三的会我去不了，问能不能改到周四下午', "Tell the client I can't make Wednesday's meeting and ask about Thursday afternoon"),
          draft: write(
            tr('邮件助手', 'Email helper'), tr('邮', 'E'), readyToUse,
            tr(
              '按我说的意思写一封回信，语气礼貌、简短，开头称呼对方，结尾不用署名。',
              'Write a reply that says what I mean, polite and short. Greet them at the start and leave out the signature.',
            ),
            tr('帮我回一封邮件', 'Help me reply to an email'),
          ),
        },
        {
          id: 'translate', label: tr('翻译', 'Translate'),
          sample: tr('这个周末一起吃饭吗？我请客', '¿Cenamos juntos este fin de semana? Yo invito'),
          draft: write(
            tr('翻译助手', 'Translator'), tr('译', 'T'), readyToUse,
            tr(
              '把我给的内容翻译成英文，自然、口语化，只给译文。',
              'Translate what I give you into English, natural and conversational. Give only the translation.',
            ),
            tr('帮我翻译成英文', 'Translate this to English'),
          ),
        },
        { id: 'own', label: tr('自己写', 'My own'), sample: '', draft: write('', tr('写', 'W'), '', '', '') },
      ],
    },
    {
      id: 'inbox', glyph: tr('收', 'I'), color: PURPLE,
      title: tr('先存着，回头再安排', 'Save now, plan later'),
      description: tr(
        '想到一件事，说一句先存着；有空了让秘书一起排进日程',
        'Say what crosses your mind and it is kept; when you have time, your secretary schedules it all together',
      ),
      examples: [{
        id: 'inbox', label: tr('收集箱', 'Inbox'), sample: '',
        draft: {
          name: tr('收集箱', 'Inbox'), intro: tr('先存着，有空再安排', 'Save it now, plan it later'),
          icon: { glyph: tr('收', 'I'), color: PURPLE },
          record: { fields: [{ label: tr('内容', 'Content'), type: 'text' }] },
          abilities: [
            { action: 'add_record', example: tr('先记下来：周五前交报销单', 'Save this: expenses by Friday') },
            {
              action: 'suggest_tasks', example: tr('把收集箱整理一下', 'Sort out my inbox'),
              prompt: tr(
                '把这些零散的事整理成可以执行的任务，每条一个简短的标题',
                'Turn these scattered notes into doable tasks, each with a short title',
              ),
              recentDays: RECIPE_LIMITS.recentDays,
            },
          ],
          page: { show: 'records' },
        },
      }],
    },
    {
      id: 'remind', glyph: tr('叫', 'N'), color: TEAL,
      title: tr('到点叫我', 'Nudge me'),
      description: tr('到了时间手机响一声"起来走走"，只叫一声，不用回', 'Your phone says "Get up and walk" when it\'s time. Just a nudge, no reply needed'),
      examples: [
        {
          id: 'walk', label: tr('起来走走', 'Get up'), sample: '',
          draft: callMe(tr('起来走走', 'Get up'), tr('起', 'G'), ['10:00', '15:00'], WORKDAYS, tr('坐了好久，起来走走', "You've been sitting a while. Get up and walk")),
        },
        {
          id: 'drink', label: tr('喝口水', 'Drink water'), sample: '',
          draft: callMe(
            tr('喝口水', 'Drink water'), tr('喝', 'D'), ['09:00', '11:00', '14:00', '16:00', '20:00'], EVERY_DAY,
            tr('喝口水，歇一下眼睛', 'Have some water and rest your eyes'),
          ),
        },
        { id: 'own', label: tr('自己写', 'My own'), sample: '', draft: callMe('', tr('叫', 'N'), ['09:00'], EVERY_DAY, '') },
      ],
    },
    {
      id: 'practice', glyph: tr('练', 'P'), color: PINK,
      title: tr('按周练习', 'Weekly practice'),
      description: tr(
        '说一句想练什么，AI 起草几个星期的计划，你改好以后排进日程',
        "Say what you want to practice, AI drafts a plan for a few weeks, and it goes into your schedule once you're happy with it",
      ),
      examples: [
        practice('pushups', tr('俯卧撑', 'Push-ups'), tr(
          '12 周练好俯卧撑。现在一次只能做 5 个，每周能练 3 次，每次 20 分钟',
          'Get good at push-ups in 12 weeks. I can do 5 in a row now and can train 3 times a week, 20 minutes each',
        )),
        practice('running', tr('跑步', 'Running'), tr(
          '8 周能连续跑 5 公里。现在跑 1 公里就喘，每周能跑 3 次，每次 40 分钟',
          "Run 5 km without stopping in 8 weeks. I'm out of breath after 1 km now and can run 3 times a week, 40 minutes each",
        )),
        practice('words', tr('背单词', 'Vocabulary'), tr(
          '10 周背完四级词汇。现在认识一半左右，每周能背 5 次，每次 30 分钟',
          'Learn the 1,000 most common Spanish words in 10 weeks. I know about half already and can study 5 times a week, 30 minutes each',
        )),
        practice('own', tr('自己写', 'My own'), ''),
      ],
    },
  ];
}
