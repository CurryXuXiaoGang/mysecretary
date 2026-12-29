import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setLang } from '../i18n';
import { canRead, hush, isOn, read, stop, turnOff, turnOn, warmUp } from './aloud';
import { fakeSpeaker, noSpeaker, speaker } from './testVoice';

beforeEach(() => { localStorage.clear(); setLang('zh', false); fakeSpeaker(); });
afterEach(() => { hush(false); vi.useRealTimers(); noSpeaker(); });
const on = async () => { expect(await turnOn()).toBe(true); speaker.said = []; };

it('Scenario 默认不出声；打开以后读出全文；开关只记在这个浏览器里', async () => {
  await read('明天有两件事。');
  expect([isOn(), speaker.said]).toEqual([false, []]);
  await on();
  await read('明天有两件事。');
  expect([isOn(), speaker.said, localStorage.getItem('readAloud')]).toEqual([true, ['明天有两件事。'], '1']);
  turnOff();
  expect([isOn(), speaker.stopped]).toEqual([false, 2]); // 正在读的也停
  await read('再来一条');
  expect(speaker.said).toEqual(['明天有两件事。']);
});
it('长的一条一句一句交给浏览器，一个字不少', async () => {
  await on();
  await read('明天有两件事：\n· 部门周会 · 10:00\n\n· 牙医 · 15:00\n要不要提醒？好的！Done. Version 2.5 is out');
  expect(speaker.said.map((x) => x.trim())).toEqual(['明天有两件事：', '· 部门周会 · 10:00', '· 牙医 · 15:00', '要不要提醒？', '好的！', 'Done.', 'Version 2.5 is out']);
  // 编号、缩写、小数、网址里的标点不算一句完了，切开会停得很怪
  speaker.said = [];
  await read('1. Buy milk\n看 https://a.com/x?q=1。Meet at 9 a.m. in the lobby. OK?');
  expect(speaker.said.map((x) => x.trim())).toEqual(['1. Buy milk', '看 https://a.com/x?q=1。', 'Meet at 9 a.m. in the lobby.', 'OK?']);
});
it('新的一条打断还没读完的', async () => {
  await on();
  await read('第一条');
  const before = speaker.stopped;
  await read('第二条');
  expect(speaker.stopped).toBe(before + 1);
});
it('Scenario 录音时回复到了：不读；开始录音时正在读的停下，录完也不接着读', async () => {
  await on();
  const before = speaker.stopped;
  hush(true);
  expect(speaker.stopped).toBe(before + 1);
  await read('刚到的回复');
  hush(false);
  expect(speaker.said).toEqual([]);
  await read('下一条');
  expect(speaker.said).toEqual(['下一条']);
});

it('Scenario 只有联网的声音、没有这种语言的声音：打不开，也不记', async () => {
  for (const voices of [[{ name: 'Google 普通话', lang: 'zh-CN', localService: false }], [{ name: 'Samantha', lang: 'en-US', localService: true }]]) {
    speaker.voices = voices;
    expect([await turnOn(), isOn()]).toEqual([false, false]);
  }
});
it('声音列表过一会儿才有（新开的 Chrome 第一次要一秒多）：等它；一直没有，五秒后算没有', async () => {
  vi.useFakeTimers();
  const { voices } = speaker;
  speaker.voices = [];
  let result = turnOn();
  await vi.advanceTimersByTimeAsync(1700);
  speaker.voices = voices;
  speaker.loaded();
  expect(await result).toBe(true);
  turnOff();
  speaker.voices = [];
  result = turnOn();
  await vi.advanceTimersByTimeAsync(5100);
  expect(await result).toBe(false);
  expect(speaker.listeners).toBe(0); // 等过了就不再听
});
it('等声音列表的时候关掉了、开始录音了：等到了也不读', async () => {
  await on();
  const { voices } = speaker;
  speaker.voices = [];
  const reading = read('晚了');
  stop();
  speaker.voices = voices;
  speaker.loaded();
  await reading;
  expect(speaker.said).toEqual([]);
});
it('先用浏览器默认的；没有就用这种语言平时用的那个，不用排在前面搞怪的', async () => {
  const mac = [['Eddy', 'zh-CN'], ['Meijia', 'zh-TW'], ['Tingting', 'zh-CN'], ['Albert', 'en-US'], ['Daniel', 'en-GB'], ['Samantha', 'en-US']].map(([name, lang]) => ({ name, lang, localService: true }));
  const used = async (voices: typeof speaker.voices, lang: 'zh' | 'en') => {
    setLang(lang, false);
    speaker.voices = voices;
    await on();
    await read('一');
    return speaker.voice;
  };
  expect([await used(mac, 'zh'), await used(mac, 'en')]).toEqual(['Tingting', 'Samantha']);
  expect(await used(mac.map((v) => ({ ...v, default: v.name === 'Meijia' })), 'zh')).toBe('Meijia');
  expect(await used([{ name: 'Huihui', lang: 'zh_CN', localService: true }], 'zh')).toBe('Huihui'); // 安卓的写法带下划线
  speaker.voices = [{ name: 'Sinji', lang: 'zh-HK', localService: true }, { name: 'Sinji2', lang: 'yue-HK', localService: true }];
  setLang('zh', false);
  expect(await turnOn()).toBe(false); // 只有粤语的，读普通话听不懂
  expect(await used([{ name: 'Hong Kong English', lang: 'en-HK', localService: true }], 'en')).toBe('Hong Kong English'); // 香港的英文照样能用
});
it('点「发送」时先空读一下（iPhone 要在点击里出过声）；没打开就不用', async () => {
  warmUp();
  expect(speaker.said).toEqual([]);
  await on();
  warmUp();
  expect(speaker.said).toEqual(['']);
});
it('浏览器不能朗读：什么都不做，不出错', async () => {
  localStorage.setItem('readAloud', '1');
  noSpeaker();
  expect([canRead(), isOn()]).toEqual([false, false]);
  await read('一');
  warmUp();
  hush(true);
});
