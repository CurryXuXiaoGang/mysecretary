import { beforeEach, expect, it, vi } from 'vitest';
import { infoOf } from './fixtures';
import { reduce, startNew } from './state';
import { dropDraft, dropDrafts, keepDraft, keptDraft } from './tabDraft';

const info = infoOf();
const state = reduce(startNew('zh'), { type: 'choose', purpose: info.purposes[0] }, info);
beforeEach(() => sessionStorage.clear());

it('存了什么样，取出来还是什么样；按账号和插件分开', () => {
  keepDraft('u1', state);
  keepDraft('u1', { ...state, pluginId: 'u-7' }, '原来的内容');
  expect(keptDraft('u1', null)).toEqual(state);
  expect(keptDraft('u1', 'u-7', '原来的内容')).toMatchObject({ pluginId: 'u-7' });
  expect([keptDraft('u2', null), keptDraft('u1', 'u-8')]).toEqual([null, null]);
});
it('编辑的插件后来在别处改过、存的格式是旧的、存坏了：都当没有', () => {
  keepDraft('u1', { ...state, pluginId: 'u-7' }, '原来的内容');
  expect(keptDraft('u1', 'u-7', '手机上改过的内容')).toBeNull();
  const key = Object.keys(sessionStorage)[0], kept = JSON.parse(sessionStorage.getItem(key)!);
  for (const bad of [JSON.stringify({ ...kept, format: 0 }), '{', 'null']) {
    sessionStorage.setItem(key, bad);
    expect(keptDraft('u1', 'u-7', '原来的内容'), bad).toBeNull();
  }
});
it('存不下时不出错，照样能接着填', () => {
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('满了', 'QuotaExceededError'); });
  expect(() => keepDraft('u1', state)).not.toThrow();
  full.mockRestore();
});
it('只删一个、只删一个账号的、全删；别的东西不动', () => {
  const put = () => { for (const user of ['u1', 'u10']) { keepDraft(user, state); keepDraft(user, { ...state, pluginId: 'u-7' }); } };
  sessionStorage.setItem('别的', '1');
  put();
  dropDraft('u1', null);
  expect([keptDraft('u1', null), keptDraft('u1', 'u-7')?.pluginId]).toEqual([null, 'u-7']);
  put();
  dropDrafts('u1'); // u10 的开头也是 u1，不能一起删
  expect([keptDraft('u1', 'u-7'), keptDraft('u10', 'u-7')?.pluginId]).toEqual([null, 'u-7']);
  dropDrafts();
  expect(Object.keys(sessionStorage)).toEqual(['别的']);
});
