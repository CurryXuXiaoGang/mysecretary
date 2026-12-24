import type { Language } from '../../i18n/language';
import type { RecipePackage, RecipeAction, RecipeFieldType } from './recipe-package';
import { RECIPE_COLORS } from './recipe-package';

export type RecipeTemplateId = 'checkin' | 'log' | 'daily_line' | 'qa' | 'inbox' | 'blank';

/** draft 和插件包同构，但 name/intro/icon.glyph、留给用户填的 when/prompt/pool/text 可以是空串；字段已带 key */
export interface RecipeTemplate {
  id: RecipeTemplateId;
  title: string;
  description: string;
  draft: Omit<RecipePackage, 'version' | 'language'>;
}

const BASE_ICON = { glyph: '', color: RECIPE_COLORS[0] } as const;

export function recipeTemplates(language: Language): RecipeTemplate[] {
  if (language === 'zh') {
    return [
      {
        id: 'checkin',
        title: '打卡本',
        description: '每天打个卡，看连续几天',
        draft: {
          name: '', intro: '', icon: { ...BASE_ICON },
          record: {
            fields: [
              { key: 'f1', label: '完成', type: 'boolean' as RecipeFieldType },
              { key: 'f2', label: '备注', type: 'text' as RecipeFieldType },
            ],
          },
          abilities: [
            { action: 'add_record' as RecipeAction, when: '用户说完成了、要打卡时', example: '今天的打卡完成了' },
            { action: 'show_recent' as RecipeAction, when: '用户问最近打卡情况时', example: '最近打卡怎么样' },
          ],
          daily: { source: 'records_summary' as const },
          page: { show: 'records' as const },
        },
      },
      {
        id: 'log',
        title: '记录本',
        description: '记一笔，按天看',
        draft: {
          name: '', intro: '', icon: { ...BASE_ICON },
          record: {
            fields: [
              { key: 'f1', label: '内容', type: 'text' as RecipeFieldType },
              { key: 'f2', label: '数值', type: 'number' as RecipeFieldType },
            ],
          },
          abilities: [
            { action: 'add_record' as RecipeAction, when: '用户说要记一笔时', example: '记一笔：读了 30 页书' },
            { action: 'show_recent' as RecipeAction, when: '用户问最近记了什么时', example: '最近记了什么' },
          ],
          daily: undefined,
          page: { show: 'records' as const },
        },
      },
      {
        id: 'daily_line',
        title: '每日一句',
        description: '每天出一张卡片',
        draft: {
          name: '', intro: '', icon: { ...BASE_ICON },
          record: undefined,
          abilities: [],
          daily: { source: 'pool' as const, pool: [], order: 'sequential' as const },
          page: { show: 'pool' as const },
        },
      },
      {
        id: 'qa',
        title: '问答助手',
        description: '按你写的提示词回答',
        draft: {
          name: '', intro: '', icon: { ...BASE_ICON },
          record: undefined,
          abilities: [
            { action: 'ask_model' as RecipeAction, when: '', prompt: '' },
          ],
          daily: undefined,
          page: { show: 'text' as const, text: '' },
        },
      },
      {
        id: 'inbox',
        title: '收集箱',
        description: '先记下，再变成建议任务',
        draft: {
          name: '', intro: '', icon: { ...BASE_ICON },
          record: {
            fields: [
              { key: 'f1', label: '内容', type: 'text' as RecipeFieldType },
            ],
          },
          abilities: [
            { action: 'add_record' as RecipeAction, when: '用户说先记下来、收集一下时', example: '先记下来：周五前交报销单' },
            {
              action: 'suggest_tasks' as RecipeAction,
              when: '用户说整理收集箱、把收集的事排进日程时',
              example: '把收集箱整理一下',
              recentDays: 31,
              prompt: '把这些零散的事整理成可以执行的任务，每条一个简短的标题',
            },
          ],
          daily: undefined,
          page: { show: 'records' as const },
        },
      },
      {
        id: 'blank',
        title: '空白',
        description: '自己一块块拼',
        draft: {
          name: '', intro: '', icon: { ...BASE_ICON },
          record: undefined,
          abilities: [],
          daily: undefined,
          page: undefined,
        },
      },
    ];
  }

  // language === 'en'
  return [
    {
      id: 'checkin',
      title: 'Check-in book',
      description: 'Check in each day and see your streak',
      draft: {
        name: '', intro: '', icon: { ...BASE_ICON },
        record: {
          fields: [
            { key: 'f1', label: 'Done', type: 'boolean' as RecipeFieldType },
            { key: 'f2', label: 'Note', type: 'text' as RecipeFieldType },
          ],
        },
        abilities: [
          { action: 'add_record' as RecipeAction, when: 'When the user says they did it or wants to check in', example: 'Done for today' },
          { action: 'show_recent' as RecipeAction, when: 'When the user asks how their check-ins are going', example: 'How are my check-ins going?' },
        ],
        daily: { source: 'records_summary' as const },
        page: { show: 'records' as const },
      },
    },
    {
      id: 'log',
      title: 'Record book',
      description: 'Log entries and see them by day',
      draft: {
        name: '', intro: '', icon: { ...BASE_ICON },
        record: {
          fields: [
            { key: 'f1', label: 'Content', type: 'text' as RecipeFieldType },
            { key: 'f2', label: 'Value', type: 'number' as RecipeFieldType },
          ],
        },
        abilities: [
          { action: 'add_record' as RecipeAction, when: 'When the user wants to log something', example: 'Log: read 30 pages' },
          { action: 'show_recent' as RecipeAction, when: 'When the user asks what they logged recently', example: 'What did I log lately?' },
        ],
        daily: undefined,
        page: { show: 'records' as const },
      },
    },
    {
      id: 'daily_line',
      title: 'Daily line',
      description: 'A card every day',
      draft: {
        name: '', intro: '', icon: { ...BASE_ICON },
        record: undefined,
        abilities: [],
        daily: { source: 'pool' as const, pool: [], order: 'sequential' as const },
        page: { show: 'pool' as const },
      },
    },
    {
      id: 'qa',
      title: 'Q&A helper',
      description: 'Answers from your prompt',
      draft: {
        name: '', intro: '', icon: { ...BASE_ICON },
        record: undefined,
        abilities: [
          { action: 'ask_model' as RecipeAction, when: '', prompt: '' },
        ],
        daily: undefined,
        page: { show: 'text' as const, text: '' },
      },
    },
    {
      id: 'inbox',
      title: 'Inbox',
      description: 'Jot things down, then turn them into suggested tasks',
      draft: {
        name: '', intro: '', icon: { ...BASE_ICON },
        record: {
          fields: [
            { key: 'f1', label: 'Content', type: 'text' as RecipeFieldType },
          ],
        },
        abilities: [
          { action: 'add_record' as RecipeAction, when: 'When the user says to jot something down for later', example: 'Jot down: expenses by Friday' },
          {
            action: 'suggest_tasks' as RecipeAction,
            when: 'When the user asks to sort the inbox or schedule items',
            example: 'Sort out my inbox',
            recentDays: 31,
            prompt: 'Turn these scattered notes into doable tasks, each with a short title',
          },
        ],
        daily: undefined,
        page: { show: 'records' as const },
      },
    },
    {
      id: 'blank',
      title: 'Blank',
      description: 'Build it piece by piece',
      draft: {
        name: '', intro: '', icon: { ...BASE_ICON },
        record: undefined,
        abilities: [],
        daily: undefined,
        page: undefined,
      },
    },
  ];
}
