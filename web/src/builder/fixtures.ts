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
