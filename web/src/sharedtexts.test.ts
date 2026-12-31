import { expect, it } from 'vitest';
import en from '../../frontend/lib/l10n/app_en.arb?raw';
import zh from '../../frontend/lib/l10n/app_zh.arb?raw';
import { builderZh } from './builder/texts';
import { dict } from './i18n';

// 同一个键，网页和手机的文字要一字不差。手机改了一句，这里会指出是哪一句
const phone = { zh: JSON.parse(zh) as Record<string, string>, en: JSON.parse(en) as Record<string, string> };
const shared = Object.keys(dict.zh).filter((k) => k in phone.zh) as (keyof typeof dict.zh)[];
// 有意不一样的
// 这三句网页先改了，手机的复盘页改完 ARB 以后从这里删掉
const different: string[] = ['reviewTitle', 'settingsReviewHint', 'reviewGoalsUnconfirmed'];

it('复盘、新建插件、充值的文字都在比', () => {
  expect(Object.keys(builderZh).filter((k) => !(k in phone.zh)), '手机上改了名字或删掉的').toEqual([]);
  const missing = Object.keys(phone.zh).filter((k) => /^pluginBuilder/.test(k) && !(k in dict.zh));
  expect(missing).toEqual(['pluginBuilderScenePageNote']); // 怎么打开插件：网页的入口不一样，用自己的一句
  expect(shared.filter((k) => k.startsWith('review')).length).toBeGreaterThan(35);
  // 目标、建议和聊天框的提示，手机有的网页都有
  expect(Object.keys(phone.zh).filter((k) => /^(review(Goal|Advice)|inlineChatHintReview)/.test(k) && !(k in dict.zh))).toEqual([]);
  expect(shared.filter((k) => /^(billing|refundRule)/.test(k)).length).toBeGreaterThan(40);
});
it.each(['zh', 'en'] as const)('%s：和手机一字不差', (lang) => {
  const wrong = shared.filter((k) => !different.includes(k) && dict[lang][k] !== phone[lang][k]).map((k) => `${k}\n  网页：${dict[lang][k]}\n  手机：${phone[lang][k]}`);
  expect(wrong).toEqual([]);
});
it('新建、编辑插件的文字用大白话：不出现内部用词', () => {
  for (const [k, text] of Object.entries(dict.zh)) if (/^pluginBuilder/.test(k)) expect(text, k).not.toMatch(/内容池|提示词|记录本|插件页|模型/);
  for (const [k, text] of Object.entries(dict.en)) if (/^pluginBuilder/.test(k)) expect(text, k).not.toMatch(/\b(pool|prompt|record book|plugin page|model)s?\b/i);
});
