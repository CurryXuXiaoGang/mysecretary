// backend/src/plugins/recipes/recipe-purposes.ts
// 新建插件第一步的四类用途和现成的例子，内容见规格 plugin/builder「每一类问什么」。
// 每一类有哪几步写在 App 里（按 id 认），所以改例子和文字不用发版，加一类用途才要
import type { Language } from '../../i18n/language';
import { RECIPE_LIMITS, type RecipeAbility, type RecipeField, type RecipePackage } from './recipe-package';

/** 和插件包同构的草稿：字段编号、"什么时候用"保存时由后端补上；留给用户填的是空串 */
export type RecipeDraft = Omit<RecipePackage, 'version' | 'language' | 'record' | 'abilities'> & {
  record?: { fields: Array<Omit<RecipeField, 'key'>> };
  abilities: Array<Omit<RecipeAbility, 'when'>>;
};

export interface RecipeExample {
  id: string;
  label: string;
  draft: RecipeDraft;
  /** 试写时预填的内容，最后一步也用它拼出用户说的话；不用试写的是空串 */
  sample: string;
}

export interface RecipePurpose {
  id: 'log' | 'daily' | 'write' | 'inbox';
  title: string;
  description: string;
  /** 名字里取不出字时图标上用的字 */
  glyph: string;
  color: string;
  examples: RecipeExample[];
}

export function recipePurposes(language: Language): RecipePurpose[] {
  // 中英文挨着写，结构只有一份，两种语言不会对不上
  const tr = (zh: string, en: string) => (language === 'zh' ? zh : en);
  const BLUE = '#2563EB', AMBER = '#D97706', GREEN = '#059669', PURPLE = '#7C3AED';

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
          id: 'water', label: tr('喝水', 'Water'), sample: '',
          draft: log(
            tr('喝水记录', 'Water log'), tr('水', 'W'), tr('喝水，说一句就记下', 'Say it and your water is saved'),
            [{ label: tr('杯数', 'Water'), type: 'number', unit: tr('杯', 'cups'), agg: 'sum' }],
            tr('刚喝了两杯水', 'Just had two cups of water'), tr('这周喝了多少水', 'How much water this week?'),
          ),
        },
        {
          id: 'weight', label: tr('体重', 'Weight'), sample: '',
          draft: log(
            tr('体重记录', 'Weight log'), tr('重', 'W'), tr('体重，说一句就记下', 'Say it and your weight is saved'),
            [{ label: tr('体重', 'Weight'), type: 'number', unit: tr('公斤', 'kg'), agg: 'latest' }],
            tr('今天早上 62.5 公斤', '62.5 kg this morning'), tr('最近体重怎么样', "How's my weight lately?"), false,
          ),
        },
        {
          id: 'spending', label: tr('记账', 'Spending'), sample: '',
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
          id: 'checkin', label: tr('打卡', 'Check-in'), sample: '',
          draft: log(
            tr('打卡本', 'Check-ins'), tr('卡', 'C'), tr('打卡，说一句就记下', 'Say it and your check-in is saved'),
            [{ label: tr('完成', 'Done'), type: 'boolean' }, note],
            tr('今天的打卡完成了', 'Done for today'), tr('最近打卡怎么样', 'How are my check-ins going?'),
          ),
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
  ];
}
