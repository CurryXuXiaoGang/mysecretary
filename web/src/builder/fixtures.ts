// 测试用：和手机读同一份样例，都是后端的真实返回。
// 用 glob、不用 import：构建镜像时没有 frontend 目录，那时类型检查也要过
import { copyDraft, Draft, PurposeKind, readInfo } from './draft';

const files = import.meta.glob<Record<string, unknown>>('../../../frontend/test/fixtures/plugin_*.json', { eager: true, import: 'default' });
const read = (name: string) => files[`../../../frontend/test/fixtures/${name}.json`];
export const builderJson = { zh: read('plugin_builder_zh'), en: read('plugin_builder_en') };
export const scenesJson = read('plugin_scenes_zh') as Record<'log' | 'afterWork' | 'daily' | 'write' | 'inbox' | 'remind', object[]>;

export const infoOf = (lang: 'zh' | 'en' = 'zh') => readInfo(builderJson[lang], lang);
export const exampleOf = (kind: PurposeKind, id: string, lang: 'zh' | 'en' = 'zh') =>
  infoOf(lang).purposes.find((p) => p.kind === kind)!.examples.find((e) => e.id === id)!;
export const draftOf = (kind: PurposeKind, id: string, change: Partial<Draft> = {}, lang: 'zh' | 'en' = 'zh'): Draft =>
  ({ ...copyDraft(exampleOf(kind, id, lang).draft), ...change });
// 三段的俯卧撑计划，插件包里就这么写；起草写回来的是它再加一个名字
export const pushupPlan = {
  start: '开始练俯卧撑',
  stages: [
    { name: '打基础', weeks: 4, outcome: '一次能做 15 个跪姿的', practices: [{ title: '跪姿俯卧撑', timesPerWeek: 3, minutes: 20, howTo: '膝盖着地，胸口贴近地面再撑起来' }] },
    { name: '上强度', weeks: 4, outcome: '一次能做 12 个', practices: [{ title: '标准俯卧撑', timesPerWeek: 3, minutes: 20 }] },
    { name: '冲目标', weeks: 4, outcome: '一次能做 25 个', practices: [{ title: '递增组', timesPerWeek: 3, minutes: 20 }] },
  ],
};
// 它最后一步的样子，照三端共用的接口写：怎么开始，和点开看到的每一段
export const planScenes = [
  {
    type: 'plan', say: '开始练俯卧撑', reply: '从"打基础"开始：跪姿俯卧撑，周一、周三、周五 19:30，每次 20 分钟。先排 30 天，共 13 次。这样排可以吗？',
    card: { title: '俯卧撑', blocks: ['周一、周三、周五 19:30，每次 20 分钟', '从第 1 段"打基础"开始', '先排 30 天：13 次，第一次是今天', '一共 12 周，到 2027年3月23日'].map((text) => ({ type: 'text', text })) },
    agree: '行', done: '排好了，第一次是今晚 19:30。', task: { title: '跪姿俯卧撑', time: '19:30-19:50' },
  },
  {
    type: 'page', blocks: [{
      type: 'card_list', items: [
        { title: '第 1–4 周 · 打基础', body: '跪姿俯卧撑，每周 3 次，每次 20 分钟\n练到：一次能做 15 个跪姿的' },
        { title: '第 5–8 周 · 上强度', body: '标准俯卧撑，每周 3 次，每次 20 分钟\n练到：一次能做 12 个' },
        { title: '第 9–12 周 · 冲目标', body: '递增组，每周 3 次，每次 20 分钟\n练到：一次能做 25 个' },
      ],
    }],
  },
];
