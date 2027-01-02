// 新建、编辑插件里每一步的界面：照手机 plugin_builder_page_test.dart 的分组和用例
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { builderJson, planScenes, pushupPlan, scenesJson } from './builder/fixtures';
import { browserBack, button, choice, click, field, flush, goTo, json, next, open, path, sent, server, setUp, start, tearDown, text, title, type, plugin } from './builder/testPage';
import { setLang } from './i18n';
import { inTest } from './testSession';

beforeEach(setUp);
afterEach(tearDown);

const LOG = /^记东西/, DAILY = /^每天给我一条/, WRITE = /^帮我写东西/, INBOX = /^先存着/, REMIND = /^到点叫我/, PRACTICE = /^按周练习/;
const head = () => document.querySelector('.page header')!.textContent!; // 第几步写在这里
const query = (name: string | RegExp) => screen.queryByRole('button', { name });
const radio = (name: string) => screen.queryByRole('radio', { name });
const box = (name: string, i = 0) => screen.getAllByRole('textbox', { name })[i] as HTMLTextAreaElement;
const select = (name: string | RegExp, i = 0) => screen.getAllByRole('combobox', { name })[i] as HTMLSelectElement;
const does = (i: number) => select('秘书会做什么', i);
const tick = (name: string) => screen.getByRole('checkbox', { name }) as HTMLInputElement;
const toggle = () => screen.getByRole('switch') as HTMLInputElement;
const removes = () => screen.getAllByRole('button', { name: '删除' });
const nextOn = () => !button('下一步').disabled;
const pick = async (el: Element, value: string) => { await act(async () => { fireEvent.change(el, { target: { value } }); }); await flush(); };
const preview = () => sent('POST', '/api/plugins/mine/preview').at(-1);
const push = () => document.querySelector('.push'); // 通知的样子没有别的认法
const glyph = () => document.querySelector('.builder .picon')!.textContent;
const times = () => Array.from(document.querySelectorAll<HTMLInputElement>('input[type="time"]'), (x) => x.value);
const setTime = async (i: number, value: string) => {
  const el = document.querySelectorAll('input[type="time"]')[i];
  await type(el, value);
  await act(async () => { fireEvent.blur(el); });
};
const nexts = async (n: number) => { for (let i = 0; i < n; i++) await next(); };
const toResult = async () => { while (query('下一步')) await next(); };
const inOrder = (...parts: string[]) => {
  let at = 0;
  for (const part of parts) {
    const found = text().indexOf(part, at);
    expect(found, part).toBeGreaterThanOrEqual(0);
    at = found + part.length;
  }
};
const count = (part: string) => text().split(part).length - 1;
// 先不回，等用例说回什么
const held = () => {
  let done!: (r: Response) => void;
  return { reply: new Promise<Response>((r) => { done = r; }), done: async (r: Response) => { await act(async () => done(r)); await flush(); } };
};
const answerAt = (at: string, reply: () => Response | Promise<Response>) => { server.answer = (_, url) => (url === at ? reply() : undefined); };
const full = () => Array.from({ length: 20 }, (_, i) => plugin(`u-${i}`));
const FULL = '最多建 20 个插件，先删掉一个再来';
const TRY = '/api/plugins/mine/try', SAVE = '/api/plugins/mine', PREVIEW = '/api/plugins/mine/preview', DRAFT = '/api/plugins/mine/plan-draft';
const PHONE = /到点手机上的 App 会响。保存以后，手机下次打开 App 就排上/;
const CAUTION = '有些手机的省电设置会拦掉提醒，漏了会出事的别靠它，比如吃药';

describe('第一步选用途', () => {
  it('问"你想让它帮你做什么？"，每类一张卡，写明名字和用起来的样子，没有"下一步"', async () => {
    await open('/plugins/new');
    expect(text()).toContain('你想让它帮你做什么？');
    expect(head()).toContain('第 1 步');
    for (const p of builderJson.zh.purposes as { title: string; description: string }[]) {
      expect(screen.getByRole('button', { name: new RegExp(`^${p.title}`) }).textContent).toBe(p.title + p.description);
    }
    expect(query('下一步')).toBeNull();
  });
  it('Scenario 只问这一类需要的：点"帮我写东西"直接进第 2 步，一共 4 步', async () => {
    await start(WRITE);
    expect([title(), head().includes('2/4')]).toEqual(['帮我写东西', true]);
    for (const progress of ['3/4', '4/4']) {
      await next();
      expect(head()).toContain(progress);
    }
    expect(title()).toBe('建好以后是这样');
  });
  it('每一类的步数对得上：记东西 6 步，每天给我一条 4 步，先存着 3 步，到点叫我 4 步', async () => {
    await open('/plugins/new');
    for (const [name, progress] of [[LOG, '2/6'], [DAILY, '2/4'], [INBOX, '2/3'], [REMIND, '2/4']] as const) {
      await click(button(name));
      expect(head()).toContain(progress);
      await click(button('上一步'));
    }
  });
  it('Scenario App 不认识的用途：只显示认识的，不报错', async () => {
    answerAt('/api/plugins/builder', () => json({ ...builderJson.zh, purposes: [{ id: 'someday', title: '以后才有的' }, ...(builderJson.zh.purposes as object[])] }));
    await open('/plugins/new');
    expect(text()).not.toContain('以后才有的');
    expect(button(LOG)).toBeTruthy();
  });
  it('换了界面语言：还没选用途时几张卡跟着换，建出来的也是新语言的；新的还没取回来就点了，仍是原来语言的', async () => {
    await open('/plugins/new');
    await act(async () => setLang('en', true));
    await flush();
    await click(button(/^Save now, plan later/));
    await click(button('Next'));
    expect(preview()).toMatchObject({ language: 'en', name: 'Inbox' });
    cleanup();
    sessionStorage.clear();
    setLang('zh', true);
    await open('/plugins/new');
    answerAt('/api/plugins/builder', () => held().reply);
    await act(async () => setLang('en', true));
    await click(button(INBOX));
    await click(button('Next'));
    expect(preview()).toMatchObject({ language: 'zh', name: '收集箱' });
  });
  it('换了界面语言：已经在填的不动', async () => {
    await start(LOG);
    await type(field('名字'), 'My water');
    await act(async () => setLang('en', true));
    await flush();
    expect([title(), field('Name').value]).toEqual(['记东西，回头看', 'My water']);
  });
  it('刚换完语言就进来：等新的取回来再画，不拿旧语言的例子', async () => {
    await open('/plugins', '/plugins/new');
    await browserBack();
    await act(async () => setLang('en', true));
    const wait = held();
    answerAt('/api/plugins/builder', () => wait.reply);
    await goTo('/plugins/new');
    expect(text()).toContain('Loading');
    expect(text()).not.toContain('记东西');
    await wait.done(json(builderJson.en));
    expect(button(/^Keep a log/)).toBeTruthy();
  });
  it('进来时插件列表还没加载好、之后才知道满了：还没选用途就改口', async () => {
    const wait = held();
    answerAt('/api/plugins', () => wait.reply);
    await open('/plugins/new');
    expect(button(LOG)).toBeTruthy();
    await wait.done(json(full()));
    expect(text()).toContain(FULL);
    expect(query(LOG)).toBeNull();
  });
  it('进来时插件列表还没加载好、已经在填了才知道满了：不打断', async () => {
    const wait = held();
    answerAt('/api/plugins', () => wait.reply);
    await open('/plugins/new');
    await click(button(LOG));
    await wait.done(json(full()));
    expect(query('下一步')).not.toBeNull();
  });
  it('英文界面用英文', async () => {
    setLang('en', true);
    await open('/plugins/new');
    expect(text()).toContain('What should it do for you?');
    await click(button(/^Keep a log/));
    expect(head()).toContain('2/6');
  });
});

it('底栏有多高，用键盘移到的框就让开多少：字很大、还差好几样时也不会被它盖住', async () => {
  const room = () => document.documentElement.style.getPropertyValue('--foot');
  const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(73);
  await start(DAILY);
  expect(room()).toBe('73px');
  height.mockReturnValue(256); // 多了一行「还差」
  await next();
  expect(room()).toBe('256px');
  height.mockRestore();
  for (let i = 0; i < 3; i++) await browserBack();
  expect([path(), room()], '离开以后不留着，别的页面没有底栏').toEqual(['/plugins', '']);
});

it('底栏高度没变就不重写：打字、换步时整页不用重算样式；没有底栏了才清掉', async () => {
  const { style } = document.documentElement, write = vi.spyOn(style, 'setProperty'), clear = vi.spyOn(style, 'removeProperty');
  const times = () => [write, clear].map((x) => x.mock.calls.filter(([name]) => name === '--foot').length);
  await start(LOG);
  expect(times()).toEqual([1, 0]);
  await type(field('名字'), '多喝水');
  await type(field('名字'), '多喝水，少熬夜');
  await next();
  expect(times()).toEqual([1, 0]);
  await click(button('上一步'));
  await click(button('上一步')); // 第一步没有底栏
  expect(times()).toEqual([1, 1]);
  write.mockRestore();
  clear.mockRestore();
});

describe('每一步当场检查', () => {
  it('没填好时"下一步"点不了，按钮上方写还差什么', async () => {
    await start(DAILY);
    expect(nextOn()).toBe(true);
    expect(text()).not.toContain('还差');
    await next();
    expect(head()).toContain('3/4');
    expect(nextOn()).toBe(false);
    expect(screen.getByText('还差：至少写一条内容')).toBeTruthy();
  });
});

describe('图标上的字，正在打的时候', () => {
  const compose = async (el: Element, value: string) => {
    fireEvent.compositionStart(el);
    await type(el, value);
  };
  const commit = async (el: Element) => { await act(async () => { fireEvent.compositionEnd(el); }); };

  it('英文插件：带联想的键盘打的字母马上算数，不会卡在"还差"；这个词打完了框里才换成大写，不打断键盘', async () => {
    setLang('en', true);
    await start(/^Keep a log/);
    await click(button('Edit'));
    const input = field('Letters on the icon');
    await type(input, '');
    expect(button('Next').disabled).toBe(true);
    await compose(input, 'd');
    expect([input.value, glyph()]).toEqual(['d', 'D']);
    expect(button('Next').disabled).toBe(false);
    await commit(input);
    expect(input.value).toBe('D');
  });
  it('中文插件也收字母和数字：小写变大写，最多两个', async () => {
    await start(LOG);
    await click(button('改'));
    const input = field('图标上的字');
    await type(input, 'e');
    expect([input.value, glyph(), text().includes('还差')]).toEqual(['E', 'E', false]);
    await type(input, 'ex1');
    expect(input.value).toBe('EX');
    await type(input, 'E1');
    expect(input.value).toBe('E1');
  });
  it('中文插件：拼音选好字才整理；没有汉字、字母、数字的算没填', async () => {
    await start(LOG);
    await click(button('改'));
    const input = field('图标上的字');
    await compose(input, 'wo');
    expect(input.value).toBe('wo'); // 拼音还没选字，不能动它
    expect(text().includes('还差')).toBe(false); // 也不能当成没填
    await type(input, '我');
    await commit(input);
    expect([input.value, glyph()]).toEqual(['我', '我']);
    await compose(input, '！');
    await commit(input);
    expect(input.value).toBe('');
    expect(screen.getByText('还差：图标上的字')).toBeTruthy();
  });
});

describe('返回第一步', () => {
  it('再选同一类，填过的还在；选另一类再选回来，从头开始', async () => {
    await start(LOG);
    await type(field('名字'), '多喝水');
    await click(button('上一步'));
    await click(button(LOG));
    expect(field('名字').value).toBe('多喝水');
    await click(button('上一步'));
    await click(button(INBOX));
    await click(button('上一步'));
    await click(button(LOG));
    expect(field('名字').value).toBe('喝水记录');
  });
});

describe('记东西：第 2 步', () => {
  const from = async (example?: string) => {
    await start(LOG);
    if (example) await click(choice(example));
  };

  it('Scenario 点一个现成的例子：名字、要记的、第 3 步的两句话都填好', async () => {
    await from('体重');
    await click(choice('喝水'));
    expect(field('名字').value).toBe('喝水记录');
    expect(button(/杯数/).textContent).toBe('杯数数字 · 杯');
    expect(select('杯数 加起来 / 只看最近一次').value).toBe('sum');
    await next();
    expect([field('记的时候').value, field('问的时候').value]).toEqual(['刚喝了两杯水', '这周喝了多少水']);
  });
  it('在例子之间切换，各自改过的都还在', async () => {
    await from();
    await type(field('名字'), '多喝水');
    await click(choice('记账'));
    expect(field('名字').value).toBe('记账本');
    expect(text()).toContain('数字 · 元');
    expect(text()).toContain('选项 · 吃饭、交通、购物、其他');
    await click(choice('喝水'));
    expect(field('名字').value).toBe('多喝水');
  });
  it('换个例子：展开过的收起来；例子那一排不重画，只用键盘的人光标不丢', async () => {
    await from();
    await click(button('改'));
    const other = choice('体重');
    other.focus();
    await click(other);
    expect(document.activeElement).toBe(other);
    expect(screen.queryByRole('radiogroup', { name: '颜色' })).toBeNull();
  });
  it('图标、颜色、简介收成一行"已经配好"，点"改"才展开', async () => {
    await from();
    expect(text()).toContain('喝水，说一句就记下');
    expect(text()).toContain('图标、颜色、简介已经配好');
    expect(screen.queryByRole('radiogroup', { name: '颜色' })).toBeNull();
    await click(button('改'));
    expect(screen.getByRole('radiogroup', { name: '颜色' })).toBeTruthy();
    expect([field('一句话简介').value, field('图标上的字').value]).toEqual(['喝水，说一句就记下', '水']);
    await click(button('收起'));
    expect(screen.queryByRole('radiogroup', { name: '颜色' })).toBeNull();
  });
  it('换个颜色：选中的跟着换，存的是这个颜色', async () => {
    await from();
    await click(button('改'));
    await click(choice('第 3 种颜色'));
    expect([choice('第 3 种颜色').checked, choice('第 2 种颜色').checked]).toEqual([true, false]);
    await toResult();
    expect(preview().icon.color).toBe('#0891B2');
  });
  it('"自己定"：提示跟着类型换，照着填不会对不上', async () => {
    await from('自己定');
    expect(screen.getByPlaceholderText('比如：想法')).toBeTruthy();
    await pick(select('每次记什么'), 'number');
    expect(screen.getByPlaceholderText('比如：个数')).toBeTruthy();
    await pick(select('每次记什么'), 'boolean');
    expect(screen.getByPlaceholderText('比如：早起')).toBeTruthy();
  });
  it('清空了简介：那一行开着不收起，按钮上方写还差什么', async () => {
    await from();
    await click(button('改'));
    await type(field('一句话简介'), '');
    expect(screen.getByText('还差：写一句简介')).toBeTruthy();
    expect(field('一句话简介').value).toBe('');
    expect(button('收起').disabled).toBe(true);
  });
  it('Scenario 输入时提示超长：第 13 个字当场标红，下一步点不了', async () => {
    await from();
    await type(field('名字'), '一二三四五六七八九十一二三');
    expect(screen.getByText('最多 12 个字')).toBeTruthy();
    expect(screen.getByText('13/12')).toBeTruthy();
    expect(field('名字').getAttribute('aria-invalid')).toBe('true');
    expect(nextOn()).toBe(false);
    expect(text()).not.toContain('还差');
  });
  it('Scenario 只写了名字和一项：图标是"俯"，别的都写好了，能一路点到最后一步', async () => {
    await from('自己定');
    expect(screen.getByText('还差：写一下名字、写一下每次记什么')).toBeTruthy();
    await type(field('名字'), '俯卧撑');
    await type(box('每次记什么'), '个数');
    await pick(select('个数'), 'number');
    await type(field('单位，可以不写'), '个');
    expect(glyph()).toBe('俯');
    expect(text()).toContain('说一句，就记下个数');
    for (const progress of ['3/6', '4/6', '5/6', '6/6']) {
      await next();
      expect(head()).toContain(progress);
    }
  });
  it('一直没填的只在按钮上方说，不标红；填过又清空的当场标红', async () => {
    await from('自己定');
    const red = () => document.querySelectorAll('[aria-invalid=true]').length;
    expect(screen.getByText('还差：写一下名字、写一下每次记什么')).toBeTruthy();
    expect(red()).toBe(0);
    await type(field('名字'), '跑');
    await type(field('名字'), '');
    expect(red()).toBe(1);
  });
  it('加一项、删一项；到 6 项就不能再加；两项重名当场标红', async () => {
    await from();
    const add = '＋ 再记一项（最多 6 项）';
    await click(button(add));
    await type(box('每次记什么'), '杯数');
    expect(screen.getByText('和别的重名了')).toBeTruthy();
    expect(nextOn()).toBe(false);
    await type(box('每次记什么'), '备注');
    expect(nextOn()).toBe(true);
    for (let i = 2; i < 6; i++) await click(button(add));
    expect(query(add)).toBeNull();
    await click(removes().at(-1)!);
    expect(button(add)).toBeTruthy();
  });
  it('只用键盘：加一项、展开一项，光标进到那一项的框里；去掉一项，光标到「再记一项」上；用鼠标的不动光标', async () => {
    await from('记账');
    const press = async (el: HTMLElement) => { el.focus(); await click(el); }; // 键盘点的没有次数，和 fireEvent.click 一样
    const focused = () => document.activeElement;
    await press(button(/备注/));
    expect((focused() as HTMLInputElement).value).toBe('备注');
    await press(button('＋ 再记一项（最多 6 项）'));
    expect([focused()?.tagName, (focused() as HTMLInputElement).value]).toEqual(['INPUT', '']);
    await press(removes().at(-1)!);
    expect(focused()).toBe(button('＋ 再记一项（最多 6 项）'));
    await act(async () => { fireEvent.click(removes()[0], { detail: 1 }); });
    expect(focused()).toBe(button('＋ 再记一项（最多 6 项）'));
  });
  it('收起的一行点了展开，展开的能删', async () => {
    await from('记账');
    expect(query('删除')).toBeNull();
    await click(button(/备注/));
    expect(box('每次记什么').value).toBe('备注');
    expect(removes()).toHaveLength(1);
  });
  it('因为有错自己展开的，改好了也不收起：正打着字，输入框不会没了', async () => {
    await from('记账');
    await click(button(/花在哪/));
    await type(field('选项，用逗号分开'), '吃饭');
    await click(choice('喝水'));
    await click(choice('记账'));
    expect(screen.getByText('至少写两个选项')).toBeTruthy(); // 换回来时有错，自己展开
    const options = field('选项，用逗号分开');
    await type(options, '吃饭，交');
    expect(options.isConnected).toBe(true);

    await click(button('改'));
    await type(field('一句话简介'), '');
    expect(button('收起').disabled).toBe(true);
    const intro = field('一句话简介');
    await type(intro, '记');
    expect(intro.isConnected).toBe(true);
    await click(button('收起'));
    expect(screen.queryByRole('textbox', { name: '一句话简介' })).toBeNull();
  });
  it('删掉中间一项：后面那项的字和标红都跟着它走', async () => {
    await from('记账');
    await click(button(/花在哪/));
    await click(button(/备注/));
    await type(box('每次记什么', 1), '一二三四五六七八九');
    await click(removes()[0]);
    expect(screen.getAllByRole('textbox', { name: '每次记什么' }).map((x) => (x as HTMLInputElement).value)).toEqual(['一二三四五六七八九']);
    expect(screen.getByText('最多 8 个字')).toBeTruthy();
  });
  it('同一项的两个下拉框，读屏念得出是哪个：什么类型、怎么算', async () => {
    await from('体重');
    await click(button(/^体重/));
    expect(screen.getAllByRole('combobox').map((x) => x.getAttribute('aria-label'))).toEqual(['体重', '体重 加起来 / 只看最近一次']);
  });
  it('只剩一项时不能删；数字能改成只看最近一次', async () => {
    await from();
    await click(button(/杯数/));
    expect(query('删除')).toBeNull();
    await pick(select('杯数 加起来 / 只看最近一次'), 'latest');
    expect(select('杯数 加起来 / 只看最近一次').value).toBe('latest');
    await toResult();
    expect(preview().record.fields[0].agg).toBe('latest');
  });
  it('选项用逗号分开写；太少、重复当场说', async () => {
    await from('记账');
    await click(button(/花在哪/));
    const options = field('选项，用逗号分开');
    expect(options.value).toBe('吃饭，交通，购物，其他');
    await type(options, '吃饭');
    expect(screen.getByText('至少写两个选项')).toBeTruthy();
    await type(options, '吃饭，吃饭');
    expect(screen.getByText('有两个选项一样')).toBeTruthy();
    await type(options, '吃饭、交通,打车');
    expect(nextOn()).toBe(true);
    await toResult();
    expect(preview().record.fields[1].options).toEqual(['吃饭', '交通', '打车']);
  });
});

describe('记东西：第 3、4 步', () => {
  it('两句话清空了：写还差什么；改名字、改要记的，没碰过的那句跟着变', async () => {
    await start(LOG);
    await click(choice('自己定'));
    await type(field('名字'), '跑步');
    await type(box('每次记什么'), '公里数');
    await next();
    expect([field('记的时候').value, field('问的时候').value]).toEqual(['记一下公里数', '最近跑步怎么样']);
    expect(text()).toContain('替你写好了，改成你平时的说法就行。说类似的话它也听得懂');
    await type(field('问的时候'), '');
    expect(screen.getByText('还差：写一句你会怎么说')).toBeTruthy();
    expect(nextOn()).toBe(false);
    await click(button('上一步'));
    await type(field('名字'), '夜跑');
    await next();
    expect([field('问的时候').value, field('记的时候').value]).toEqual(['', '记一下公里数']); // 清空过的不再自动写
  });
  it('每天看一眼：画的是后端按草稿算出来的样子；关掉就不画了', async () => {
    server.scenes = [{ type: 'daily', ai: false, card: { title: '喝水记录', blocks: [{ type: 'text', text: '昨天 6 杯，这周一共 12 杯' }] } }];
    await start(LOG);
    await nexts(2);
    expect(text()).toContain('每天要不要看一眼？');
    expect(text()).toContain('昨天 6 杯，这周一共 12 杯');
    await click(toggle());
    expect(text()).not.toContain('昨天 6 杯，这周一共 12 杯');
    expect(nextOn()).toBe(true);
  });
  it('每天看一眼：样子取不到就不画，不挡着往下走', async () => {
    answerAt(PREVIEW, () => json({ message: '服务器开小差了' }, 500));
    await start(LOG);
    await nexts(2);
    expect(text()).toContain('每天要不要看一眼？');
    expect(text()).not.toContain('服务器开小差了');
    expect(nextOn()).toBe(true);
  });
});

describe('记东西：第 5 步，要不要到点提醒', () => {
  const at5 = async (example = '体重') => {
    await start(LOG);
    await click(choice(example));
    await nexts(3);
    expect(head()).toContain('5/6');
  };
  const turnedOn = async () => { await at5(); await click(toggle()); };
  const ADD = '＋ 再加一个时间';

  it('默认关着，不挡着往下走', async () => {
    await at5();
    expect(text()).toContain('要不要到点提醒你？');
    expect(text()).toContain('不想要就关着，建好以后也能再加');
    expect(text()).not.toContain('几点');
    await next();
    expect(preview().remind).toBeUndefined();
  });
  it('Scenario 给体重开提醒：每天 21:00 和问话都填好，下面画出通知，写明手机响', async () => {
    await turnedOn();
    expect(times()).toEqual(['21:00']);
    expect(field('到时候说').value).toBe('今天体重多少？');
    expect(screen.getByText('7/100')).toBeTruthy();
    for (const part of ['21:00', '体重记录', '今天体重多少？', '现在']) expect(push()!.textContent).toContain(part);
    expect(screen.getByText(PHONE)).toBeTruthy();
    expect(screen.getByText(CAUTION)).toBeTruthy();
    await next();
    expect(preview().remind).toEqual({ times: ['21:00'], days: [1, 2, 3, 4, 5, 6, 7], text: '今天体重多少？' });
  });
  it('Scenario 不申请通知权限：在网页上打开提醒，浏览器不弹窗', async () => {
    const ask = vi.fn();
    vi.stubGlobal('Notification', { permission: 'default', requestPermission: ask });
    await turnedOn();
    await next();
    await click(button('保存'));
    expect(sent('POST', SAVE)).toHaveLength(1);
    expect(ask).not.toHaveBeenCalled();
  });
  it('例子自带提醒的打开时就开着：下班三问 17:30，写明手机响', async () => {
    await at5('下班三问');
    expect(toggle().checked).toBe(true);
    expect(times()).toEqual(['17:30']);
    expect(push()!.textContent).toContain('17:30');
    expect(screen.getByText(PHONE)).toBeTruthy();
  });
  it('提醒没填完就退回上一步：每天看一眼的样子照样画，不带没填完的提醒', async () => {
    await at5('喝水'); // 体重的例子没开「每天看一眼」
    await click(toggle());
    await type(field('到时候说'), '');
    expect(screen.getByText('还差：写一句到时候说什么')).toBeTruthy();
    await click(button('上一步'));
    expect(text()).toContain('昨天 6 杯，这周一共 18 杯');
    expect(preview().remind).toBeUndefined();
  });
  it('加时间、改时间、去掉时间：离开框才按先后排，一样的不重复，最多 6 个；一个都没有时还差一个时间', async () => {
    await turnedOn();
    await click(button(ADD));
    expect(times()).toEqual(['09:00', '21:00']); // 从 09:00 往后找没用过的整点
    const last = document.querySelectorAll('input[type="time"]')[1];
    await type(last, '08:05');
    expect(times()).toEqual(['09:00', '08:05']);
    await act(async () => { fireEvent.blur(last); });
    expect(times()).toEqual(['08:05', '09:00']);
    expect(push()!.textContent).toMatch(/^08:05/); // 通知上的钟是最早的那个
    await setTime(1, '08:05');
    expect(times()).toEqual(['08:05']);
    for (let i = 0; i < 5; i++) await click(button(ADD));
    expect(times()).toEqual(['08:05', '09:00', '10:00', '11:00', '12:00', '13:00']);
    expect(query(ADD)).toBeNull();
    while (times().length) await click(removes()[0]);
    expect(screen.getByText('还差：加一个时间')).toBeTruthy();
    expect(nextOn()).toBe(false);
    expect(push()).toBeNull();
  });
  it('改完时间，光标到了这一行的 ×：先不排，那个 × 还是原来的那个，点它去掉的就是刚改的；光标离开这一行才排', async () => {
    await turnedOn();
    await click(button(ADD));
    const box = document.querySelectorAll<HTMLInputElement>('input[type="time"]')[0], cross = box.parentElement!.querySelector('button')!;
    box.focus();
    await type(box, '23:30');
    await act(async () => cross.focus()); // 键盘按 Tab，或者鼠标按下去
    expect([times(), cross.isConnected, document.activeElement === cross]).toEqual([['23:30', '21:00'], true, true]);
    await act(async () => cross.blur());
    expect(times()).toEqual(['21:00', '23:30']);
    const first = document.querySelectorAll<HTMLInputElement>('input[type="time"]')[0];
    first.focus();
    await type(first, '23:45');
    expect(fireEvent.mouseDown(removes()[0])).toBe(false); // 鼠标按下去，光标还在框里：这时还没排，按着的还是它
    await act(async () => { fireEvent.click(removes()[0], { detail: 1 }); });
    expect(times()).toEqual(['23:30']); // 框里也不再是刚才打的
    await click(button(ADD));
    await act(async () => { fireEvent.click(removes()[0], { detail: 1 }); });
    await act(async () => { fireEvent.click(removes()[0], { detail: 2 }); });
    expect(times()).toEqual(['23:30']); // 双击只去掉一个
  });
  it('光标还在时间框里就换步、刷新：改的时间也算数，通知上的钟当场跟着变', async () => {
    await turnedOn();
    await type(document.querySelectorAll('input[type="time"]')[0], '07:15'); // 没有离开这个框
    expect(push()!.textContent).toMatch(/^07:15/);
    await next();
    expect(preview().remind.times).toEqual(['07:15']);
    await click(button('上一步'));
    await setTime(0, '');
    expect(times()).toEqual(['07:15']); // 清空了没填的，还是原来的
  });
  it('关掉提醒再打开：改过的时间、哪几天、问话都还在', async () => {
    await turnedOn();
    await setTime(0, '07:15');
    await click(choice('工作日'));
    await type(field('到时候说'), '称了吗');
    await click(toggle());
    expect(text()).not.toContain('几点');
    await click(toggle());
    expect([times(), (choice('工作日') as HTMLInputElement).checked, field('到时候说').value]).toEqual([['07:15'], true, '称了吗']);
  });
  it('哪几天：每天、工作日，或者自己选；一天都没选时还差哪几天', async () => {
    await turnedOn();
    expect(screen.queryByRole('checkbox', { name: '一' })).toBeNull();
    await click(choice('工作日'));
    await click(choice('自己选'));
    expect(screen.getAllByRole('checkbox')).toHaveLength(7);
    await click(tick('六'));
    await next();
    expect(preview().remind.days).toEqual([1, 2, 3, 4, 5, 6]);
    await click(button('上一步'));
    expect(screen.getAllByRole('checkbox')).toHaveLength(7); // 不是每天也不是工作日，回来还是自己选
    for (const day of ['一', '二', '三', '四', '五', '六']) await click(tick(day));
    expect(screen.getByText('还差：选一下哪几天')).toBeTruthy();
    expect(nextOn()).toBe(false);
  });
  it('关掉早就在响的提醒：写明手机下次打开 App 才停；新建的、本来就没有的不写', async () => {
    const stops = '手机下次打开 App 以后才不再响';
    await turnedOn();
    await click(toggle());
    expect(text()).not.toContain(stops);
    cleanup();
    const weightExample = (builderJson.zh.purposes as { examples: { id: string; draft: Record<string, unknown> }[] }[])[0].examples.find((e) => e.id === 'weight')!;
    server.stored['u-1'] = { package: { version: 1, language: 'zh', ...weightExample.draft, remind: { times: ['21:00'], days: [1], text: '称了吗' } } };
    await open('/plugins/u-1/edit');
    await nexts(3);
    expect(text()).not.toContain(stops);
    await click(toggle());
    expect(text()).toContain(stops);
    await next();
    await click(button('更多设置'));
    expect(text()).toContain(stops);
  });
  it('通知的样子跟着写的话变，几行都画出来；太长当场说', async () => {
    await turnedOn();
    await type(field('到时候说'), '称了吗？\n多少？');
    expect(push()!.textContent).toContain('称了吗？\n多少？');
    await type(field('到时候说'), '字'.repeat(101));
    expect(screen.getByText('最多 100 个字')).toBeTruthy();
    await type(field('到时候说'), '');
    expect(screen.getByText('还差：写一句到时候说什么')).toBeTruthy();
  });
  it('测试账户里：写明不发通知', async () => {
    inTest();
    await turnedOn();
    expect(screen.getByText('测试账户不发通知')).toBeTruthy();
    expect(text()).not.toMatch(PHONE);
  });
  it('编辑早就建好的体重插件：打开提醒，问话也填好', async () => {
    const weightExample = (builderJson.zh.purposes as { examples: { id: string; draft: Record<string, unknown> }[] }[])[0].examples.find((e) => e.id === 'weight')!;
    server.stored['u-1'] = { package: { version: 1, language: 'zh', ...weightExample.draft }, hasRecords: true };
    await open('/plugins/u-1/edit');
    await nexts(3);
    await click(toggle());
    expect(field('到时候说').value).toBe('今天体重多少？');
    await next();
    expect(preview().remind.times).toEqual(['21:00']);
  });
});

describe('每天给我一条', () => {
  const OWN = /^我自己写好一批/, AI = /^让 AI 每天现写/;
  const lines = () => field('把内容写进来');
  const request = () => field('你想让它写什么？');

  it('第 2 步：名字、内容从哪来二选一，写明扣不扣点；只有一个例子，不显示例子那一排', async () => {
    await start(DAILY);
    expect(field('名字').value).toBe('每日一句');
    expect(text()).toContain('每天出一条，出完从头再来。不扣点');
    expect(text()).toContain('你说清楚要什么，它每天写一条新的。每天约 1 点');
    expect(text()).not.toContain('点一个现成的，改改就行');
  });
  it('自己写好一批：一行一条，写了几条就说够几天；空行不算；能选打乱', async () => {
    await start(DAILY);
    await next();
    expect(text()).toContain('把内容写进来');
    await type(lines(), '先完成，再完美\n\n  今天也要记得喝水  \n难的事，拆小一点就不难了\n');
    expect(screen.getByText('一行一条。写了 3 条，够 3 天')).toBeTruthy();
    expect(nextOn()).toBe(true);
    await click(choice('打乱'));
    await next();
    expect(head()).toContain('4/4');
    await click(button('上一步'));
    expect(choice('打乱').checked).toBe(true);
    expect(lines().value).toContain('今天也要记得喝水');
  });
  it('两种来源来回切：两边写过的都还在，发给后端的只有现在这一种', async () => {
    await start(DAILY);
    await next();
    await type(lines(), '先完成，再完美');
    await click(button('上一步'));
    await click(choice(AI));
    await next();
    await type(request(), '写一句打气的话');
    await next();
    expect([preview().daily, preview().page]).toEqual([{ source: 'model', prompt: '写一句打气的话' }, undefined]);
    await click(button('上一步'));
    await click(button('上一步'));
    await click(choice(OWN));
    await next();
    expect(lines().value).toBe('先完成，再完美');
    await next();
    expect([preview().daily, preview().page]).toEqual([{ source: 'pool', pool: ['先完成，再完美'], order: 'sequential' }, { show: 'pool' }]);
  });
  it('某一条太长当场说是第几条', async () => {
    await start(DAILY);
    await next();
    await type(lines(), `第一条\n${'长'.repeat(201)}`);
    expect(screen.getByText('第 2 条太长了，最多 200 个字')).toBeTruthy();
    expect(nextOn()).toBe(false);
  });
  it('Scenario 没填就点不了下一步：让 AI 每天现写，没写要求时写着还差一句要求', async () => {
    await start(DAILY);
    await click(choice(AI));
    expect(text()).toContain('每天由 AI 写一条'); // 简介跟着换
    await next();
    expect(text()).toContain('你想让它写什么？');
    expect(screen.getByText('还差：写一句要求')).toBeTruthy();
    expect(nextOn()).toBe(false);
    await type(request(), '写一句打气的话');
    expect(screen.getByText('7/500，每天按这个写，不和前几天重复')).toBeTruthy();
    expect(nextOn()).toBe(true);
  });
});

describe('帮我写东西', () => {
  const REPORT = '写成三段：本周完成、遇到的问题、下周计划。语气正式，300 字以内。';

  it('例子填好名字和要求；字数写在下面', async () => {
    await start(WRITE);
    expect([field('名字').value, field('你的要求').value]).toEqual(['周报助手', REPORT]);
    expect(screen.getByText('34/500，以后每次都按这个写')).toBeTruthy();
  });
  it('Scenario 切换例子不丢内容', async () => {
    await start(WRITE);
    await type(field('你的要求'), '写成两段');
    await click(choice('翻译'));
    expect(field('你的要求').value).toMatch(/^把我给的内容翻译成英文/);
    await click(choice('周报'));
    expect(field('你的要求').value).toBe('写成两段');
  });
  it('自己写：名字和要求都空着，写了才能下一步', async () => {
    await start(WRITE);
    await click(choice('自己写'));
    expect(screen.getByText('还差：写一下名字、写一句要求')).toBeTruthy();
    await type(field('名字'), '起标题');
    await type(field('你的要求'), '起三个标题');
    await next();
    expect(screen.getByText('还差：写一句你会怎么说')).toBeTruthy();
  });
});

describe('试写一次', () => {
  const REPORT = '本周完成：登录页改版，修复 2 个缺陷。';
  const TRY_BUTTON = '试写一次（约 1 点）';
  const FAILED = '这次没写出来，没有扣点。稍后再试';
  const NO_CREDIT = '点数不够，充值后才能让 AI 写';
  const material = () => field('先试一次？（可以跳过）');
  const atTry = async (reply = () => json({ text: REPORT }) as Response | Promise<Response>) => {
    answerAt(TRY, reply);
    await start(WRITE);
    await next();
  };
  const tryIt = () => click(button(TRY_BUTTON));
  const changeRequest = async (value: string) => {
    await click(button('上一步'));
    await type(field('你的要求'), value);
    await next();
  };

  it('Scenario 试写成功：要求和给的内容都带上，结果显示在下面，不满意可以回去改', async () => {
    await atTry();
    expect(text()).toContain('先试一次？（可以跳过）');
    expect(material().value).toMatch(/^改了登录页/);
    await tryIt();
    expect(sent('POST', TRY)).toEqual([{ mode: 'write', prompt: '写成三段：本周完成、遇到的问题、下周计划。语气正式，300 字以内。',
      material: '改了登录页，修了两个 bug，和产品对了下周需求', language: 'zh' }]);
    expect(text()).toContain(REPORT);
    expect(text()).toContain('不满意就回上一步改要求，再试一次');
  });
  it('写的时候按钮不能点；写好了又能点', async () => {
    const wait = held();
    await atTry(() => wait.reply);
    await tryIt();
    expect(button('正在写…').disabled).toBe(true);
    await wait.done(json({ text: REPORT }));
    expect(button(TRY_BUTTON).disabled).toBe(false);
  });
  it('要求改了之后，旧的结果不再显示；改回来又有', async () => {
    await atTry();
    await tryIt();
    await changeRequest('写成两段');
    expect(text()).not.toContain(REPORT);
    await changeRequest('写成三段：本周完成、遇到的问题、下周计划。语气正式，300 字以内。');
    expect(text()).toContain(REPORT);
  });
  it('Scenario 试写时点数不够：说明点数不够，还能继续下一步', async () => {
    await atTry(() => json({ message: NO_CREDIT, code: 'INSUFFICIENT_CREDITS' }, 402));
    await tryIt();
    expect(screen.getByRole('alert').textContent).toBe(NO_CREDIT);
    expect(nextOn()).toBe(true);
  });
  it('Scenario 试写失败不扣点：说明这次没写出来、没有扣点', async () => {
    await atTry(() => json({ message: FAILED }, 502));
    await tryIt();
    expect(screen.getByRole('alert').textContent).toBe(FAILED);
  });
  it('连着点两下只写一次；写的时候换到别的例子，没写出来的原因还在原来那个例子下面，再试就没了', async () => {
    const wait = held();
    await atTry(() => wait.reply);
    const go = button(TRY_BUTTON);
    fireEvent.click(go, { detail: 1 });
    fireEvent.click(go, { detail: 2 });
    await flush();
    await click(button('上一步'));
    await click(choice('翻译'));
    await next();
    expect(button(TRY_BUTTON).disabled).toBe(false); // 这个例子没在写
    await wait.done(json({ message: FAILED }, 502));
    expect(sent('POST', TRY)).toHaveLength(1);
    expect(text()).not.toContain(FAILED);
    await click(button('上一步'));
    await click(choice('周报'));
    await next();
    expect(text()).toContain(FAILED);
    answerAt(TRY, () => json({ text: REPORT }));
    await tryIt();
    expect(text()).not.toContain(FAILED);
    expect(text()).toContain(REPORT);
  });
  it('断网：说清楚是网络的事，再点能写出来', async () => {
    let down = true;
    await atTry(() => { if (down) throw new TypeError('Failed to fetch'); return json({ text: REPORT }); });
    await tryIt();
    expect(text()).toContain('网络连接失败，请检查网络后重试');
    down = false;
    await tryIt();
    expect(text()).toContain(REPORT);
    expect(text()).not.toContain('网络连接失败');
  });
  it('没写出来之后改了要求：上次的原因不再显示', async () => {
    await atTry(() => json({ message: NO_CREDIT, code: 'INSUFFICIENT_CREDITS' }, 402));
    await tryIt();
    await changeRequest('写成两段');
    expect(text()).not.toContain(NO_CREDIT);
  });
  it('还在写就离开这一页：结果回来不出错，也不把人拉回来', async () => {
    const errors = vi.spyOn(console, 'error');
    const wait = held();
    await atTry(() => wait.reply);
    await tryIt();
    for (let i = 0; i < 3; i++) await browserBack();
    expect(path()).toBe('/plugins');
    await wait.done(json({ text: REPORT }));
    expect(path()).toBe('/plugins');
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });
  it('每天现写的也能试：不带材料', async () => {
    answerAt(TRY, () => json({ text: '先挑最小的那件。' }));
    await start(DAILY);
    await click(choice(/^让 AI 每天现写/));
    await next();
    expect(button(TRY_BUTTON).disabled).toBe(true); // 还没写要求
    await type(field('你想让它写什么？'), '写一句打气的话');
    await tryIt();
    expect(sent('POST', TRY)).toEqual([{ mode: 'daily', prompt: '写一句打气的话', language: 'zh' }]);
    expect(text()).toContain('先挑最小的那件。');
    expect(screen.queryByRole('textbox', { name: '先试一次？（可以跳过）' })).toBeNull();
  });
});

describe('先存着，回头再安排', () => {
  const said = () => [field('想到一件事时，说').value, field('想安排时，说').value];

  it('第 2 步：名字、想到一件事时怎么说、想安排时怎么说，都写好了', async () => {
    await start(INBOX);
    expect(field('名字').value).toBe('收集箱');
    expect(said()).toEqual(['先记下来：周五前交报销单', '把收集箱整理一下']);
    expect(text()).toContain('都替你写好了，不想改就直接下一步');
    expect(text()).toContain('先存着，有空再安排');
    await next();
    expect(head()).toContain('3/3');
  });
  it('清空一句：当场说还差什么；改成自己的说法就能往下走', async () => {
    await start(INBOX);
    await type(field('想安排时，说'), '');
    expect(screen.getByText('还差：写一句你会怎么说')).toBeTruthy();
    expect(nextOn()).toBe(false);
    await type(field('想安排时，说'), '帮我理一理');
    expect(nextOn()).toBe(true);
    expect(said()[0]).toBe('先记下来：周五前交报销单');
  });
});

describe('到点叫我', () => {
  beforeEach(() => { server.scenes = scenesJson.remind; });

  it('Scenario 只叫一声：点"起来走走"一路点到保存，工作日 10:00 和 15:00 响，没有别的能力', async () => {
    await start(REMIND);
    expect([field('名字').value, field('到时候说').value]).toEqual(['起来走走', '坐了好久，起来走走']);
    await next();
    expect(text()).toContain('什么时候叫你？');
    expect(times()).toEqual(['10:00', '15:00']);
    expect(push()!.textContent).toContain('坐了好久，起来走走');
    await next();
    expect(head()).toContain('4/4');
    await click(button('保存'));
    const saved = sent('POST', SAVE).at(-1);
    expect(saved.remind).toEqual({ times: ['10:00', '15:00'], days: [1, 2, 3, 4, 5], text: '坐了好久，起来走走' });
    expect([saved.abilities, saved.record, saved.daily, saved.page]).toEqual([[], undefined, undefined, undefined]);
  });
  it('自己写：名字和说的话都空着，写了才能下一步；切换例子，各自改过的都还在', async () => {
    await start(REMIND);
    await type(field('到时候说'), '该动一动了');
    await click(choice('自己写'));
    expect(screen.getByText('还差：写一下名字、写一句到时候说什么')).toBeTruthy();
    expect(nextOn()).toBe(false);
    await type(field('名字'), '关电脑');
    await type(field('到时候说'), '该睡了');
    expect(nextOn()).toBe(true);
    await click(choice('起来走走'));
    expect(field('到时候说').value).toBe('该动一动了');
  });
  it('选时间那一步写明手机响，照样能保存', async () => {
    await start(REMIND);
    await next();
    expect(screen.getByText(PHONE)).toBeTruthy();
    await next();
    expect(button('保存').disabled).toBe(false);
  });
  it('测试账户里：选时间那一步写明不发通知', async () => {
    inTest();
    await start(REMIND);
    await next();
    expect(screen.getByText('测试账户不发通知')).toBeTruthy();
    expect(text()).not.toMatch(PHONE);
  });
});

// 按周练习
const GO = '让 AI 起草计划（约 1 点）', AGAIN = '重新起草（约 1 点），会换掉现在这份', OWN = '也可以自己一项一项写';
const drafted = (change = {}) => json({ name: '俯卧撑', ...pushupPlan, ...change });
// 让 AI 起草好一份，到第 3 步
const toStages = async (reply = drafted) => { answerAt(DRAFT, () => reply()); await start(PRACTICE); await click(button(GO)); };
const practiceLines = () => screen.queryAllByText(/^.+，每周 \d 次，每次 \d+ 分钟$/).map((x) => x.textContent);

describe('按周练习：第 2 步，想练什么', () => {
  const PUSHUPS = '12 周练好俯卧撑。现在一次只能做 5 个，每周能练 3 次，每次 20 分钟';
  const LOST = '这次没起草出来，没有扣点。可以再试一次，或者自己写';
  const wish = () => field('你想练什么？');
  const says = () => document.querySelector('.builderpage [role=status]')?.textContent; // 只念给读屏听的

  it('Scenario 一句话起草：例子的话已经填好；写好了自动进第 3 步，名字、每一段和说法都填好，什么都没存', async () => {
    answerAt(DRAFT, () => drafted());
    await start(PRACTICE);
    expect([title(), head().includes('2/4'), wish().value, nextOn()]).toEqual(['按周练习', true, PUSHUPS, false]);
    expect(text()).toContain('想练什么、现在什么水平、一周能练几次');
    expect(screen.getByText('还差：让 AI 起草，或者自己写')).toBeTruthy();
    await click(button(GO));
    expect(sent('POST', DRAFT)).toEqual([{ wish: PUSHUPS, language: 'zh' }]);
    expect([title(), head().includes('3/4'), field('名字').value, field('想开始时，说').value]).toEqual(['看看这份计划', true, '俯卧撑', '开始练俯卧撑']);
    inOrder('一共 12 周，每周 3 次', '第 1–4 周 · 打基础', '跪姿俯卧撑，每周 3 次，每次 20 分钟', '练到：一次能做 15 个跪姿的', '第 5–8 周 · 上强度', '第 9–12 周 · 冲目标',
      '＋ 再加一段（最多 6 段）', '这是 AI 写的草稿，改成适合你的。量力而行，有伤病先问医生', '想开始时，说');
    expect(sent('POST', SAVE)).toEqual([]);
  });
  it('正在起草：写明要等一会儿，按钮和"自己写"都点不了，不说还差什么；连点两下只写一次', async () => {
    const wait = held();
    answerAt(DRAFT, () => wait.reply);
    await start(PRACTICE);
    const go = button(GO);
    fireEvent.click(go, { detail: 1 });
    fireEvent.click(go, { detail: 2 });
    await flush();
    expect([button('正在起草，要等一会儿…').disabled, button(OWN).disabled, nextOn()]).toEqual([true, true, false]);
    expect(text()).not.toContain('还差');
    await wait.done(drafted());
    expect([title(), sent('POST', DRAFT).length]).toEqual(['看看这份计划', 1]);
  });
  it.each([['点数不够', 402, '点数不够，充值后才能让 AI 写'], ['没起草出来', 502, LOST]])('Scenario %s：说明原因，写的话还在；再试时上次的原因不再显示；仍能自己写', async (_, status, message) => {
    answerAt(DRAFT, () => json({ message }, status));
    await start(PRACTICE);
    await type(wish(), '练琴，每周 3 次');
    await click(button(GO));
    expect([screen.getByRole('alert').textContent, wish().value, head().includes('2/4')]).toEqual([message, '练琴，每周 3 次', true]);
    const wait = held();
    answerAt(DRAFT, () => wait.reply);
    await click(button(GO));
    expect(screen.queryByRole('alert')).toBeNull();
    await type(wish(), '练琴，每周 4 次'); // 等的时候改了那段话，没起草出来照样要说
    await wait.done(json({ message }, status));
    expect(screen.getByRole('alert').textContent).toBe(message);
    await click(button(OWN));
    expect([title(), field('名字').value]).toEqual(['看看这份计划', '']);
  });
  it('断网：说清楚是网络的事，再点能写出来', async () => {
    let down = true;
    answerAt(DRAFT, () => { if (down) throw new TypeError('Failed to fetch'); return drafted(); });
    await start(PRACTICE);
    await click(button(GO));
    expect((await screen.findByRole('alert', undefined, { timeout: 5000 })).textContent).toBe('网络连接失败，请检查网络后重试');
    down = false;
    await click(button(GO));
    expect(title()).toBe('看看这份计划');
  });
  it('写好了自己换到第 3 步：读屏念得到，光标放在标题上，不掉到页面开头；再往下走就不念了', async () => {
    const wait = held();
    answerAt(DRAFT, () => wait.reply);
    await start(PRACTICE);
    expect(says()).toBe('');
    button(GO).focus();
    await click(button(GO));
    expect(says()).toBe('正在起草，要等一会儿…');
    await wait.done(drafted());
    expect([says(), document.activeElement]).toEqual(['看看这份计划', document.querySelector('.page h2')]);
    await next();
    expect(says()).toBe('');
  });
  it('等的时候光标在别处还在的东西上：写好了不去动它；自己点着换步的不念', async () => {
    const wait = held();
    answerAt(DRAFT, () => wait.reply);
    await start(PRACTICE);
    await click(button(GO));
    button('返回').focus();
    await wait.done(drafted());
    expect([says(), document.activeElement]).toEqual(['看看这份计划', button('返回')]);
    await click(button('上一步'));
    await next();
    expect(says()).toBe('');
  });
  it('重新起草没等写完就点了"下一步"：看的还是原来那份，不念"看看这份计划"，光标也不动', async () => {
    await toStages();
    await click(button('上一步'));
    answerAt(DRAFT, () => held().reply);
    await click(button(AGAIN));
    (document.activeElement as HTMLElement).blur(); // 第一次写好时，光标放到了标题上
    await next();
    expect([title(), says(), document.activeElement]).toEqual(['看看这份计划', '', document.body]);
  });
  it('空着不能起草，能自己写；超过 300 个字当场标红，也不能起草；前后的空格不算', async () => {
    await start(PRACTICE);
    await click(choice('自己写'));
    expect([wish().value, button(GO).disabled, button(OWN).disabled]).toEqual(['', true, false]);
    await type(wish(), '练'.repeat(301));
    expect(screen.getByText('最多 300 个字')).toBeTruthy();
    expect([wish().getAttribute('aria-invalid'), button(GO).disabled]).toEqual(['true', true]);
    await type(wish(), ` ${'练'.repeat(300)} `);
    expect([text().includes('最多 300 个字'), button(GO).disabled]).toEqual([false, false]);
  });
  it('等的时候去看别的例子：写好的放在原来那个例子上，不把人带走；各个例子改过的话和计划都留着', async () => {
    const wait = held();
    answerAt(DRAFT, () => wait.reply);
    await start(PRACTICE);
    await type(wish(), '练俯卧撑');
    await click(button(GO));
    await click(choice('跑步'));
    expect([wish().value.startsWith('8 周能连续跑 5 公里'), button(GO).disabled]).toEqual([true, false]); // 这个例子没在写
    await type(wish(), '跑 10 公里');
    await wait.done(drafted());
    expect([head().includes('2/4'), choice('跑步').checked, nextOn()]).toEqual([true, true, false]);
    await click(choice('俯卧撑'));
    expect([wish().value, button(AGAIN).disabled, nextOn()]).toEqual(['练俯卧撑', false, true]);
    await click(choice('跑步'));
    expect(wish().value).toBe('跑 10 公里');
  });
  it('Scenario 已经有一份再起草：写明会换掉现在这份，没有"自己写"，不起草也能往下走；没起草出来时原来那份还在，写好了才换掉', async () => {
    await toStages();
    await type(field('名字'), '俯卧撑计划');
    await click(button('上一步'));
    expect([query(GO), query(OWN), nextOn()]).toEqual([null, null, true]);
    await type(wish(), '跑步');
    answerAt(DRAFT, () => json({ message: LOST }, 502));
    await click(button(AGAIN));
    expect(screen.getByRole('alert').textContent).toBe(LOST);
    await next();
    expect([field('名字').value, text().includes('第 9–12 周 · 冲目标')]).toEqual(['俯卧撑计划', true]);
    await click(button('上一步'));
    answerAt(DRAFT, () => drafted({ name: '跑步', start: '开始跑步', stages: [{ name: '热身', weeks: 2, outcome: '不喘', practices: [{ title: '慢跑', timesPerWeek: 2, minutes: 30 }] }] }));
    await click(button(AGAIN));
    expect([field('名字').value, field('想开始时，说').value, practiceLines()]).toEqual(['跑步', '开始跑步', ['慢跑，每周 2 次，每次 30 分钟']]);
    expect(text()).toContain('第 1–2 周 · 热身');
  });
  it('英文界面用英文，一个汉字都没有；一次、一周用单数', async () => {
    setLang('en', true);
    server.scenes = [];
    answerAt(DRAFT, () => drafted({ name: 'Push-ups', start: 'Start push-ups', stages: [
      { name: 'Basics', weeks: 1, outcome: '15 in a row', practices: [{ title: 'Knee push-ups', timesPerWeek: 3, minutes: 20 }] },
      { name: 'Build up', weeks: 4, outcome: '25 in a row', practices: [{ title: 'Push-ups', timesPerWeek: 4, minutes: 25 }] },
    ] }));
    await start(/^Weekly practice/);
    const pages = [text()];
    expect(pages[0]).toContain('What do you want to practice?');
    await click(button('Draft a plan with AI (about 1 point)'));
    pages.push(text());
    inOrder('Look over the plan', '5 weeks, 3–4× a week', 'Week 1 · Basics', 'Knee push-ups, 3× a week, 20 min', 'Goal: 15 in a row', 'Weeks 2–5 · Build up');
    await click(button(/^Week 1 · Basics/));
    expect(Array.from(select('How many weeks').options, (o) => o.text).slice(0, 2)).toEqual(['1 week', '2 weeks']);
    pages.push(text());
    for (const page of pages) expect(page).not.toMatch(/[\u4e00-\u9fff]/);
  });
});

describe('按周练习：第 3 步，一段一段地改计划', () => {
  const ADD_STAGE = '＋ 再加一段（最多 6 段）', ADD_PRACTICE = '＋ 再加一项练习（最多 3 项）', REMOVE_STAGE = '删掉这一段';
  const own = async () => { await start(PRACTICE); await click(button(OWN)); };
  const fill = async (i: number, name: string, what: string, outcome: string) => {
    await type(box('这一段叫什么', i), name);
    await type(box('练什么', i), what);
    await type(box('练到什么程度', i), outcome);
  };
  const plan = () => preview().plan as typeof pushupPlan;

  it('Scenario 点哪段改哪段：在原处展开，改成每周 4 次，别的段不变，简介跟着变', async () => {
    await toStages();
    await click(button(/^第 5–8 周 · 上强度/));
    expect([field('这一段叫什么').value, select('练几周').value, field('练什么').value, field('练到什么程度').value]).toEqual(['上强度', '4', '标准俯卧撑', '一次能做 12 个']);
    for (const written of ['5/20', '9/60']) expect(screen.getByText(written)).toBeTruthy();
    await pick(select('标准俯卧撑'), '4');
    await click(button('收起'));
    expect(practiceLines()).toEqual(['跪姿俯卧撑，每周 3 次，每次 20 分钟', '标准俯卧撑，每周 4 次，每次 20 分钟', '递增组，每周 3 次，每次 20 分钟']);
    expect(text()).toContain('一共 12 周，每周 3–4 次');
    await next();
    expect(plan().stages.map((s) => s.practices[0].timesPerWeek)).toEqual([3, 4, 3]);
  });
  it('Scenario 改短一段：后面几张卡的第几周和简介都跟着变；只有一周的写"第 1 周"', async () => {
    await toStages();
    await click(button(/^第 1–4 周/));
    await pick(select('练几周'), '2');
    inOrder('一共 10 周，每周 3 次', '第 1–2 周', '第 3–6 周 · 上强度', '第 7–10 周 · 冲目标');
    await pick(select('练几周'), '1');
    inOrder('一共 9 周，每周 3 次', '第 1 周', '第 2–5 周 · 上强度', '第 6–9 周 · 冲目标');
  });
  it('Scenario 一周排不下：在这张卡上说明一周最多练 7 次，下一步点不了；改少了就好', async () => {
    await toStages();
    await click(button(/^第 1–4 周/));
    await click(button(ADD_PRACTICE));
    await type(box('练什么', 1), '平板支撑');
    await pick(select('跪姿俯卧撑'), '5');
    const wrong = screen.getByText('一周最多练 7 次');
    expect(wrong.closest('.card')).toBe(field('这一段叫什么').closest('.card'));
    expect([count('一周最多练 7 次'), nextOn()]).toEqual([1, false]);
    const heard = (el: HTMLElement) => [el.getAttribute('aria-invalid'), document.getElementById(el.getAttribute('aria-describedby') ?? '')?.textContent];
    for (const what of ['跪姿俯卧撑', '平板支撑']) {
      expect(heard(select(what)), `${what}的次数，读屏念得出哪里不对`).toEqual(['true', '一周最多练 7 次']);
      expect(heard(select(what, 1)), `${what}的分钟没有不对`).toEqual([null, undefined]);
    }
    await pick(select('平板支撑'), '2');
    expect([count('一周最多练 7 次'), nextOn(), heard(select('平板支撑'))]).toEqual([0, true, [null, undefined]]);
  });
  it('Scenario 自己写：里面只有空的一段，写了名字说法就好了，一路点到保存，不调 AI', async () => {
    await own();
    expect(head()).toContain('3/4');
    expect(screen.getByText('还差：写一下名字、写一下这一段叫什么、写一下练什么、写一下练到什么程度、写一句你会怎么说')).toBeTruthy();
    expect([text().includes('量力而行，有伤病先问医生'), text().includes('AI 写的草稿')]).toEqual([true, false]);
    await type(field('名字'), '练字');
    expect(field('想开始时，说').value).toBe('开始练字');
    await fill(0, '基本笔画', '临帖一页', '横平竖直');
    await next();
    await click(button('保存'));
    expect(sent('POST', SAVE)).toEqual([{ language: 'zh', name: '练字', icon: { glyph: '练', color: '#DB2777' }, intro: '一共 4 周，每周 3 次', abilities: [],
      plan: { start: '开始练字', stages: [{ name: '基本笔画', weeks: 4, outcome: '横平竖直', practices: [{ title: '临帖一页', timesPerWeek: 3, minutes: 20 }] }] } }]);
    expect(sent('POST', DRAFT)).toEqual([]);
  });
  it('加一段、删一段：只剩一段时不能删，到 6 段不能再加；删掉中间一段，后面的往前挪', async () => {
    await own();
    await type(field('名字'), '练字');
    expect(query(REMOVE_STAGE)).toBeNull();
    await fill(0, '一', '甲', '子');
    for (let i = 1; i < 6; i++) { await click(button(ADD_STAGE)); await fill(i, `${i + 1}段`, '甲', '子'); }
    expect([query(ADD_STAGE), nextOn(), text().includes('第 21–24 周')]).toEqual([null, true, true]);
    await click(screen.getAllByRole('button', { name: REMOVE_STAGE })[1]);
    expect([button(ADD_STAGE).disabled, screen.getAllByRole('textbox', { name: '这一段叫什么' }).map((x) => (x as HTMLInputElement).value)]).toEqual([false, ['一', '3段', '4段', '5段', '6段']]);
    expect(text()).not.toContain('第 21–24 周');
  });
  it('一段里加练习、删练习：只剩一项时没有"删除"，到 3 项不能再加；怎么练写了才存', async () => {
    await toStages();
    await click(button(/^第 5–8 周/));
    expect([query('删除'), box('怎么练（可以不写）').value]).toEqual([null, '']);
    await click(button(ADD_PRACTICE));
    await type(box('练什么', 1), '平板支撑');
    await type(box('怎么练（可以不写）', 1), '身体一条直线');
    await pick(select('平板支撑', 1), '10');
    await click(button(ADD_PRACTICE));
    expect([query(ADD_PRACTICE), removes().length]).toEqual([null, 3]);
    await click(removes()[2]);
    await pick(select('平板支撑'), '2');
    await click(removes()[0]);
    expect([query('删除'), field('练什么').value]).toEqual([null, '平板支撑']);
    await next();
    expect(plan().stages[1].practices).toEqual([{ title: '平板支撑', timesPerWeek: 2, minutes: 10, howTo: '身体一条直线' }]);
  });
  it('几周、几次、几分钟都从现成的里选；存着的不在里面也列出来，不悄悄换掉', async () => {
    const odd = structuredClone(pushupPlan.stages);
    odd[0].practices[0].minutes = 23;
    await toStages(() => drafted({ stages: odd }));
    await click(button(/^第 1–4 周/));
    const all = (el: HTMLSelectElement) => Array.from(el.options, (o) => o.text);
    expect(all(select('练几周'))).toEqual(Array.from({ length: 12 }, (_, i) => `${i + 1} 周`));
    expect(all(select('跪姿俯卧撑'))).toEqual(Array.from({ length: 7 }, (_, i) => `每周 ${i + 1} 次`));
    const minutes = select('跪姿俯卧撑', 1);
    expect([minutes.value, all(minutes).slice(0, 6), all(minutes).at(-1), all(minutes).length]).toEqual(['23', ['每次 5 分钟', '每次 10 分钟', '每次 15 分钟', '每次 20 分钟', '每次 23 分钟', '每次 25 分钟'], '每次 120 分钟', 25]);
    await pick(minutes, '45');
    expect([minutes.value, all(minutes).length]).toEqual(['45', 24]);
  });
  it('太长的当场标红；加起来超过 52 周写在按钮上方；填得不对的那张自己展开，改好了也不收起', async () => {
    await toStages(() => drafted({ stages: Array.from({ length: 5 }, (_, i) => ({ ...pushupPlan.stages[1], name: `${i}段`, weeks: 12 })) }));
    expect([document.querySelector('.stepfoot')!.textContent!.includes('一共最多 52 周'), nextOn()]).toEqual([true, false]);
    await click(button(/^第 1–12 周/));
    await pick(select('练几周'), '4');
    expect([text().includes('一共最多 52 周'), nextOn()]).toEqual([false, true]);
    await type(field('这一段叫什么'), '一二三四五六七八九');
    expect([text().includes('最多 8 个字'), nextOn(), button('收起').disabled]).toEqual([true, false, true]);
    await type(field('这一段叫什么'), '一二三');
    await type(field('怎么练（可以不写）'), '字'.repeat(151));
    expect(screen.getByText('最多 150 个字')).toBeTruthy();
    await type(field('怎么练（可以不写）'), '慢慢来');
    expect([button('收起').disabled, nextOn()]).toEqual([false, true]);
  });
  it('存着的有一处不对：打开时那一张就展开着，别的收着', async () => {
    const stages = structuredClone(pushupPlan.stages);
    stages[1].outcome = '';
    await toStages(() => drafted({ stages }));
    expect(screen.getAllByRole('textbox', { name: '这一段叫什么' }).map((x) => (x as HTMLInputElement).value)).toEqual(['上强度']);
    expect(screen.getByText('还差：写一下练到什么程度')).toBeTruthy();
  });
  it('只用键盘：展开、收起光标都跟着这张卡；加一段、加一项光标进新的那个；删掉的，光标到这一层的「再加」上，用鼠标的不动光标', async () => {
    await toStages();
    const press = async (el: HTMLElement) => { el.focus(); await click(el); }; // 键盘点的没有次数，和 fireEvent.click 一样
    const focused = () => document.activeElement as HTMLInputElement;
    await press(button(/^第 5–8 周 · 上强度/));
    expect([focused(), focused().value]).toEqual([field('这一段叫什么'), '上强度']);
    await press(button('收起'));
    expect(focused()).toBe(button(/^第 5–8 周 · 上强度/));
    await press(button(/^第 1–4 周 · 打基础/));
    await press(button(ADD_PRACTICE));
    expect(focused()).toBe(box('练什么', 1));
    await press(removes()[1]);
    expect(focused()).toBe(button(ADD_PRACTICE));
    await press(button(ADD_STAGE));
    expect(focused()).toBe(box('这一段叫什么', 1));
    await press(screen.getAllByRole('button', { name: REMOVE_STAGE })[1]);
    expect(focused()).toBe(button(ADD_STAGE)); // 上面那张卡里也有一个「再加」，不能跑到那里去
    const here = button(ADD_PRACTICE);
    here.focus();
    await act(async () => { fireEvent.click(button(/^第 5–8 周/), { detail: 1 }); });
    expect([focused(), box('这一段叫什么', 1).value]).toEqual([here, '上强度']);
  });
});

it('双击只算一次：点开的卡不会又收起来，"不要这份计划"也不会又加回来', async () => {
  const twice = async (first: HTMLElement, second: () => HTMLElement) => {
    await act(async () => { fireEvent.click(first, { detail: 1 }); });
    await act(async () => { fireEvent.click(second(), { detail: 2 }); }); // 第一下以后，同一处换成了别的按钮
  };
  await toStages();
  await twice(button(/^第 5–8 周/), () => button('收起'));
  expect(field('这一段叫什么').value).toBe('上强度');
  await next();
  await click(button('更多设置'));
  await twice(button('不要这份计划'), () => button('＋ 加一份练习计划'));
  expect(query('不要这份计划')).toBeNull();
});

describe('最后一步：建好以后是这样', () => {
  const LINES = '先完成，再完美\n今天也要记得喝水\n难的事，拆小一点就不难了';
  // 除了「每天给我一条」要写内容，别的什么都不改
  const atResult = async (purpose: RegExp, scenes: object[]) => {
    server.scenes = scenes;
    await start(purpose);
    await next();
    if (purpose === DAILY) await type(field('把内容写进来'), LINES);
    await toResult();
  };
  const PLACEHOLDER = '（AI 会按你的要求写在这里）';
  const tryThenNext = async (before = async () => {}) => {
    answerAt(TRY, () => json({ text: '本周完成：登录页改版' }));
    await click(button('上一步'));
    await click(button('试写一次（约 1 点）'));
    await before();
    await next();
  };
  const rejected = (at: string, issues: [string, string][]) => answerAt(at, () => json({ message: issues[0][1], issues: issues.map(([p, reason]) => ({ path: p, reason })) }, 400));

  it('记东西：三个场合按顺序；Scenario 示例和说的话对得上', async () => {
    await atResult(LOG, scenesJson.log);
    expect([title(), head().includes('6/6')]).toEqual(['建好以后是这样', true]);
    inOrder('平时聊天时', '刚喝了两杯水', '记好了', '已记下：杯数 2杯', '也可以问"这周喝了多少水"',
      '每天第一次打开聊天时', '昨天 6 杯，这周一共 18 杯', '今天没看到的话，从明天开始',
      '想翻以前的记录时', '最近 14 天一共 64 杯，记了 12 天', '杯数 2杯', '点上面导航栏的"插件"，再点"喝水记录"');
    expect(screen.getAllByText('12-24')).toHaveLength(2); // 图的最后一天，和今天那条记录；日期只写月和日
  });
  it('Scenario 最后一步也有图：先是图，下面只列 3 条记录，都在同一块里', async () => {
    await atResult(LOG, scenesJson.log);
    const chart = screen.getByRole('img');
    const rows = screen.getAllByText(/^杯数 \d+杯$/);
    expect(rows.map((x) => x.textContent)).toEqual(['杯数 2杯', '杯数 6杯', '杯数 4杯']);
    expect(chart.compareDocumentPosition(rows[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(rows[2].closest('.card')!.contains(chart)).toBe(true);
  });
  it('只是给看样子：图和文字旁边都没有「复制」；试写出来的那段才有', async () => {
    await atResult(LOG, scenesJson.log);
    expect(document.querySelector('.builder svg')).toBeTruthy();
    expect(query('复制')).toBeNull();
  });
  it('Scenario 下班三问：平时说的那句分给三项；到点提醒那块画出通知和一问一答，放在翻记录前面', async () => {
    server.scenes = scenesJson.afterWork;
    await start(LOG);
    await click(choice('下班三问'));
    await toResult();
    inOrder('平时聊天时', '到点提醒你时', '工作日 17:30', '点开，回一句就行', '想翻以前的记录时');
    expect(count('今天最满意的一件事？\n卡在哪了？\n明天先做什么？')).toBe(2); // 通知上一次，点开以后秘书问一次
    expect(screen.getAllByText('登录页上线了；测试环境老是挂；明天先写周报')).toHaveLength(2);
    expect(screen.getAllByText('已记下：满意的事 登录页上线了，卡住的地方 测试环境老是挂，明天先做 明天先写周报')).toHaveLength(2);
    expect(push()!.textContent).toContain('17:30');
  });
  it('每天给我一条：卡片，和想看全部内容时', async () => {
    await atResult(DAILY, scenesJson.daily);
    inOrder('每天第一次打开聊天时', '先完成，再完美', '想看全部内容时', '今天也要记得喝水', '难的事，拆小一点就不难了');
    expect(text()).not.toContain('平时聊天时'); // 没有的场合不显示
    expect(screen.queryByRole('img')).toBeNull();
  });
  it('先存着：存一件事、看还有什么、安排到从这里拿走为止', async () => {
    await atResult(INBOX, scenesJson.inbox);
    inOrder('想到一件事时', '先记下来：周五前交报销单', '存好了，先不排进日程', '想看还有什么没安排时', '给妈妈买生日礼物',
      '想安排时', '把收集箱整理一下', '都建，礼物改到周日', '建好了，这两条已经从收集箱拿走', '已拿走：\n周五前交报销单\n给妈妈买生日礼物');
    expect(text()).toContain('1. 交报销单，周五');
  });
  it('Scenario 最后一步看得到怎么开始：说一句、给看怎么排、说行、排好了；再是点开看到的每一段', async () => {
    server.scenes = planScenes;
    await toStages();
    await next();
    expect([title(), head().includes('4/4')]).toEqual(['建好以后是这样', true]);
    inOrder('想开始的时候', '开始练俯卧撑', '从"打基础"开始：跪姿俯卧撑', '这样排可以吗？', '俯卧撑', '周一、周三、周五 19:30，每次 20 分钟', '一共 12 周，到 2027年3月23日',
      '行', '排好了，第一次是今晚 19:30。', '跪姿俯卧撑', '19:30-19:50', '说行之前不会建任务，后面几周夜里接着排',
      '点开插件时', '第 1–4 周 · 打基础', '跪姿俯卧撑，每周 3 次，每次 20 分钟', '练到：一次能做 15 个跪姿的', '第 9–12 周 · 冲目标', '练到：一次能做 25 个', '点上面导航栏的"插件"，再点"俯卧撑"');
    expect(document.querySelector('.bubble > .taskline')!.textContent).toBe('跪姿俯卧撑19:30-19:50'); // 和聊天里排好的那一行一样
  });
  it('Scenario 按周练习一共四步：起草好什么都不改，一路点到保存，打开它的详情页；那段话不跟着存', async () => {
    server.scenes = planScenes;
    await toStages();
    await next();
    await click(button('保存'));
    expect(sent('POST', SAVE)).toEqual([{ language: 'zh', name: '俯卧撑', icon: { glyph: '俯', color: '#DB2777' }, intro: '一共 12 周，每周 3 次', abilities: [], plan: pushupPlan }]);
    expect(path()).toBe('/plugins/u-new');
  });
  it('到点叫我：写明哪几天几点，画出通知；只叫一声，没有「点开，回一句就行」', async () => {
    await atResult(REMIND, scenesJson.remind);
    inOrder('到点提醒你时', '工作日 10:00、15:00', '坐了好久，起来走走');
    expect(text()).not.toContain('点开，回一句就行');
  });
  it('帮我写东西：没试过就是占位文字；用户说的话带上那段内容', async () => {
    await atResult(WRITE, scenesJson.write);
    expect(screen.getByText('帮我把这周写成周报：改了登录页，修了两个 bug，和产品对了下周需求')).toBeTruthy();
    expect(screen.getByText(PLACEHOLDER)).toBeTruthy();
    expect(query('复制')).toBeNull(); // 占位文字不用复制
  });
  it('试写之后换了给它的内容、没再试：最后一步说的话和写出来的是同一次的', async () => {
    await atResult(WRITE, scenesJson.write);
    await tryThenNext(() => type(field('先试一次？（可以跳过）'), '写了三篇文档'));
    expect(text()).toContain('本周完成：登录页改版');
    expect(text()).toContain('改了登录页，修了两个 bug');
    expect(text()).not.toContain('写了三篇文档');
  });
  it('试写过、没改过要求：最后一步显示试写的结果，能复制；改了要求又变回占位文字', async () => {
    await atResult(WRITE, scenesJson.write);
    await tryThenNext();
    expect(screen.getByText('本周完成：登录页改版')).toBeTruthy();
    expect(button('复制')).toBeTruthy();
    await click(button('上一步'));
    await click(button('上一步'));
    await type(field('你的要求'), '写成两段');
    await nexts(2);
    expect(screen.getByText(PLACEHOLDER)).toBeTruthy();
  });
  it('Scenario 全部用预填的内容：先存着一个字不改，保存成功，打开这个插件的详情页', async () => {
    await atResult(INBOX, scenesJson.inbox);
    await click(button('保存'));
    const saved = sent('POST', SAVE).at(-1);
    expect(saved.name).toBe('收集箱');
    expect(saved.abilities.map((a: { example: string }) => a.example)).toEqual(['先记下来：周五前交报销单', '把收集箱整理一下']);
    expect(saved.abilities.some((a: object) => 'when' in a)).toBe(false); // 由后端按例句生成
    expect(path()).toBe('/plugins/u-new');
  });
  it('Scenario 后端发现的问题能直接去改：名字不合格，"去改"回到填名字的那一步，内容都还在', async () => {
    await atResult(LOG, scenesJson.log);
    rejected(SAVE, [['name', '名字最多 12 个字符'], ['abilities.0.example', '跟秘书说的那句话最多 30 个字符']]);
    await click(button('保存'));
    expect(text()).toContain('名字最多 12 个字符');
    expect(text()).toContain('跟秘书说的那句话最多 30 个字符');
    expect(screen.getAllByRole('button', { name: '去改' })).toHaveLength(2);
    await click(screen.getAllByRole('button', { name: '去改' })[0]);
    expect([head().includes('2/6'), field('名字').value]).toEqual([true, '喝水记录']);
    await nexts(4);
    expect(text()).not.toContain('名字最多 12 个字符'); // 重新走到最后一步，旧的原因不再显示
    await click(button('保存'));
    await click(screen.getAllByRole('button', { name: '去改' })[1]);
    expect(head()).toContain('3/6');
  });
  it('到 20 个上限：显示原因，没有"去改"', async () => {
    await atResult(LOG, scenesJson.log);
    rejected(SAVE, [['plugins', '最多建 20 个插件']]);
    await click(button('保存'));
    expect(screen.getByRole('alert').textContent).toBe('最多建 20 个插件');
    expect(query('去改')).toBeNull();
  });
  it('生成样子时后端就说不合格：原因和"去改"照样显示，保存点不了', async () => {
    rejected(PREVIEW, [['record.fields.0.label', '每一项的名字最多 8 个字符']]);
    await start(LOG);
    await toResult();
    expect(text()).toContain('每一项的名字最多 8 个字符');
    expect(button('保存').disabled).toBe(true);
    await click(button('去改'));
    expect(head()).toContain('2/6');
  });
  it('连不上网：说明原因，能重试；保存失败也说明原因，内容还在', async () => {
    let broken = true;
    server.answer = (_, url) => (broken && url.startsWith(SAVE) ? json({ message: '服务器开小差了' }, 500) : undefined);
    await start(LOG);
    await toResult();
    expect(text()).toContain('服务器开小差了');
    expect(button('保存').disabled).toBe(true);
    broken = false;
    await click(button('重试'));
    expect(text()).toContain('平时聊天时');
    broken = true;
    await click(button('保存'));
    expect(text()).toContain('服务器开小差了');
    expect(text()).toContain('平时聊天时');
    expect(button('保存').disabled).toBe(false);
    expect(sent('POST', SAVE)).toHaveLength(1);
  });
  it('说法本来就以冒号结尾：后面接内容时不会有两个冒号', async () => {
    await atResult(WRITE, [{ type: 'chat', say: '帮我翻译：', reply: '写好了', ai: true,
      card: { title: '翻译助手', blocks: [{ type: 'text', text: PLACEHOLDER, copyable: true }] } }]);
    expect(screen.getByText('帮我翻译：改了登录页，修了两个 bug，和产品对了下周需求')).toBeTruthy();
  });
  it('点保存没成：自己滚回上面，看得到原因', async () => {
    await atResult(INBOX, scenesJson.inbox);
    rejected(SAVE, [['plugins', '最多建 20 个插件']]);
    const scroll = vi.mocked(Element.prototype.scrollIntoView).mockClear();
    await click(button('保存'));
    // 滚的是最上面的页眉，导航两行一起露出来：测试账户里 .shell 自己是滚动的那一层，让它自己滚进来不会动里面的内容
    expect(scroll.mock.contexts).toEqual([document.querySelector('.shell > header')]);
  });
  it('回去改了再进来，早先取的样子晚到了也不用', async () => {
    const waits: ReturnType<typeof held>[] = [];
    answerAt(PREVIEW, () => { waits.push(held()); return waits.at(-1)!.reply; });
    const scene = (name: string) => json({ scenes: [{ type: 'daily', ai: false, card: { title: name, blocks: [{ type: 'text', text: `${name}的样子` }] } }] });
    await start(INBOX);
    await next();
    await click(button('上一步'));
    await type(field('名字'), '杂事');
    await next();
    await waits[1].done(scene('杂事'));
    await waits[0].done(scene('收集箱'));
    expect(text()).toContain('杂事的样子');
    expect(text()).not.toContain('收集箱的样子');
  });
  it('保存的时候按钮不能点，不会存两次', async () => {
    await atResult(INBOX, scenesJson.inbox);
    const wait = held();
    answerAt(SAVE, () => wait.reply);
    const save = button('保存');
    fireEvent.click(save, { detail: 1 });
    fireEvent.click(save, { detail: 2 });
    await flush();
    expect(button('正在保存…').disabled).toBe(true);
    expect(button('上一步').disabled).toBe(true);
    await wait.done(json({ id: 'u-new' }, 201));
    expect(sent('POST', SAVE)).toHaveLength(1);
  });
});

describe('更多设置', () => {
  beforeEach(() => { server.scenes = []; });
  // 走到这一类的最后一步，点进「更多设置」
  const more = async (purpose = LOG, fill?: () => Promise<void>) => {
    await start(purpose);
    if (fill) await fill();
    await toResult();
    await click(button('更多设置'));
  };
  const done = () => click(button('改好了'));
  const doneOn = () => !button('改好了').disabled;
  const say = (i: number) => box('你会怎么说', i);
  const ADD = '＋ 再加一项（最多 3 项）';
  const save = async () => { await done(); await click(button('保存')); return sent('POST', SAVE).at(-1); };
  const noProgress = () => expect(head()).not.toMatch(/\d\/\d/);

  it('一页列出全部选项，没有步数；"改好了"回到最后一步，重新生成样子', async () => {
    await more();
    for (const name of ['名字和图标', '要记的', '每次记什么', '秘书会做什么', '每天给我一张', '点开插件看到什么', '到点提醒', '练习计划']) {
      expect(screen.getByText(name)).toBeTruthy();
    }
    noProgress();
    expect(query('上一步')).toBeNull();
    const before = sent('POST', PREVIEW).length;
    await done();
    expect(head()).toContain('6/6');
    expect(sent('POST', PREVIEW)).toHaveLength(before + 1);
  });
  it('从这里返回也回到最后一步', async () => {
    await more();
    await browserBack();
    expect([path(), head().includes('6/6')]).toEqual(['/plugins/new', true]);
  });
  it('Scenario 混着搭：喝水记录的卡片改成让 AI 每天现写，保存后两样都有；最后一步的上一步也回到更多设置', async () => {
    await more();
    await click(choice('AI 每天现写'));
    expect(screen.getByText('还差：写一句要求')).toBeTruthy();
    expect(doneOn()).toBe(false);
    await type(field('你想让它写什么？'), '写一句提醒喝水的话');
    await done();
    expect(title()).toBe('建好以后是这样');
    noProgress();
    await click(button('上一步'));
    expect(title()).toBe('更多设置');
    const saved = await save();
    expect(saved.daily).toEqual({ source: 'model', prompt: '写一句提醒喝水的话' });
    expect(saved.abilities.map((a: { action: string }) => a.action)).toEqual(['add_record', 'show_recent']);
    expect(saved.record).toBeTruthy();
  });
  it('混着搭之后又改回来：又认得出是记东西', async () => {
    await more();
    await click(choice('不给'));
    await done();
    expect(head()).toContain('6/6');
  });
  it('秘书会做什么：加一项、换做法、删一项，最多 3 项', async () => {
    await more();
    await click(button(ADD));
    expect(query(ADD)).toBeNull();
    await pick(does(2), 'ask_model');
    expect(text()).toContain('还差');
    await type(say(2), '帮我写一句喝水的提醒');
    await type(field('你的要求'), '写短一点');
    expect(doneOn()).toBe(true);
    await click(does(1).parentElement!.querySelector('button')!);
    expect(button(ADD)).toBeTruthy();
    expect(say(1).value).toBe('帮我写一句喝水的提醒');
  });
  it('自己定的插件也能在这里删掉一项', async () => {
    await more(LOG, async () => {
      await click(choice('自己定'));
      await type(field('名字'), '俯卧撑');
      await type(box('每次记什么'), '个数');
    });
    await click(does(0).parentElement!.querySelector('button')!);
    expect(say(0).value).toBe('最近俯卧撑怎么样');
    expect(doneOn()).toBe(true);
  });
  it('带上记过的内容：让 AI 写时可以带最近几天的', async () => {
    await more();
    await pick(does(1), 'ask_model');
    await type(field('你的要求'), '写成一段');
    await click(tick('带上最近 7 天记过的'));
    expect((await save()).abilities[1]).toEqual({ action: 'ask_model', example: '这周喝了多少水', prompt: '写成一段', recentDays: 7 });
  });
  it('不记东西了：要用到记录的几样当场说还差什么', async () => {
    await more();
    await click(choice('不记东西'));
    expect(screen.getByText('还差：选上"要记东西"，或者去掉要用到它的几项')).toBeTruthy();
    expect(doneOn()).toBe(false);
    await click(choice('要记东西'));
    expect(text()).toContain('杯数');
    expect(doneOn()).toBe(true);
  });
  it('收集箱改成不记东西：看不见的"带上还存着的"不会挡着"改好了"', async () => {
    await more(INBOX);
    await click(choice('不记东西'));
    await click(does(0).parentElement!.querySelector('button')!);
    await click(choice('只有简介'));
    expect(text()).not.toContain('还差');
    expect(doneOn()).toBe(true);
  });
  it('收集箱点了"不记东西"又点回来：还带着存着的内容，不会悄悄没了', async () => {
    await more(INBOX);
    await click(choice('不记东西'));
    await click(choice('要记东西'));
    await done();
    expect(preview().abilities[1].recentDays).toBe(31);
    expect(head()).toContain('3/3');
  });
  it('选"整理成任务"：默认带上存着的内容，不然整理不出什么', async () => {
    await more();
    await click(button(ADD));
    await pick(does(2), 'suggest_tasks');
    expect(tick('带上存着的全部内容').checked).toBe(true);
  });
  it('不记东西时，要用到记录的那几项旁边都标出来', async () => {
    await more();
    expect(text()).not.toContain('这一项要用到记下的东西');
    await click(choice('不记东西'));
    expect(screen.getAllByText('这一项要用到记下的东西')).toHaveLength(4); // 记一条、告诉我最近的、昨天和这周的数、记过的内容
  });
  it('换了做法又换回原来的：还认得出是哪一类', async () => {
    await more(INBOX);
    await pick(does(1), 'ask_model');
    await pick(does(1), 'suggest_tasks');
    await done();
    expect(head()).toContain('3/3');
  });
  it('每天那张换成 AI 写、又换回自己写好的：点开还是看全部内容', async () => {
    await more(DAILY, async () => {
      await next();
      await type(field('把内容写进来'), '先完成，再完美');
    });
    await click(choice('AI 每天现写'));
    await click(choice('我写好的一批'));
    await done();
    expect(head()).toContain('4/4');
  });
  it('只用键盘去掉一项：光标到「再加一项」上，不掉到页面开头', async () => {
    await more();
    const cross = document.querySelectorAll<HTMLElement>('.part')[2].querySelector<HTMLElement>('.remove')!;
    cross.focus();
    await click(cross);
    expect(document.activeElement).toBe(button(ADD));
  });
  it('不记东西的插件再加一项：先给"按我的要求写"，不会一加就说还差要记的', async () => {
    await more(WRITE);
    await click(button(ADD));
    expect([does(0).value, does(1).value]).toEqual(['ask_model', 'ask_model']);
    expect(text()).not.toContain('要记东西"');
  });
  it('点开插件看到一段说明：没写时还差一段说明', async () => {
    await more();
    await click(choice('一段说明'));
    expect(screen.getByText('还差：写一段说明')).toBeTruthy();
    await type(field('一段说明'), '每天八杯水');
    expect(doneOn()).toBe(true);
    await click(choice('只有简介'));
    expect(screen.queryByRole('textbox', { name: '一段说明' })).toBeNull();
  });
  it('Scenario 每周五问一次周报：从这里加提醒，写了问的话才能"改好了"', async () => {
    await more(WRITE);
    expect(text()).not.toContain(CAUTION);
    await click(toggle());
    expect(text()).toContain(CAUTION);
    expect(screen.getByText('还差：写一句到时候说什么')).toBeTruthy();
    await click(choice('自己选'));
    for (const day of ['一', '二', '三', '四', '六', '日']) await click(tick(day));
    await type(field('到时候说'), '这周干了什么？');
    expect(push()).toBeNull(); // 这一页已经很长，样子在最后一步看
    await done();
    expect(preview().remind).toEqual({ times: ['21:00'], days: [5], text: '这周干了什么？' });
    expect(title()).toBe('建好以后是这样');
    noProgress();
  });
  const ADD_PLAN = '＋ 加一份练习计划', NO_PLAN = '不要这份计划';
  const fillPlan = async () => {
    await type(field('这一段叫什么'), '慢慢来');
    await type(field('练什么'), '快走');
    await type(field('练到什么程度'), '走完不喘');
  };
  const moreOfPlan = async () => { await toStages(); await next(); await click(button('更多设置')); };
  it('Scenario 给记录插件加一份计划：开始时说的话先写好，写完一段就能存，原来记的几样都不变', async () => {
    await more();
    const { plan: none, ...before } = preview();
    await click(button(ADD_PLAN));
    expect([none, field('想开始时，说').value, doneOn(), text().includes('量力而行，有伤病先问医生')]).toEqual([undefined, '开始练喝水记录', false, true]);
    await fillPlan();
    await done();
    noProgress();
    await click(button('保存'));
    expect(sent('POST', SAVE)).toEqual([{ ...before, plan: { start: '开始练喝水记录', stages: [{ name: '慢慢来', weeks: 4, outcome: '走完不喘', practices: [{ title: '快走', timesPerWeek: 3, minutes: 20 }] }] } }]);
  });
  it('Scenario 练习计划再记个数：两样都存上', async () => {
    await moreOfPlan();
    await click(choice('要记东西'));
    await type(box('每次记什么'), '个数');
    await pick(select('个数'), 'number');
    await click(button(ADD));
    await type(say(0), '今天做了 12 个');
    const saved = await save();
    expect([saved.record.fields, saved.abilities, saved.plan]).toEqual([[{ label: '个数', type: 'number' }], [{ action: 'add_record', example: '今天做了 12 个' }], pushupPlan]);
  });
  it('Scenario 点错了不要这份计划：又点"加一份"，每一段和说法都在，仍写着是 AI 写的；离开过这一页再加，是空的一段', async () => {
    await moreOfPlan();
    await type(field('想开始时，说'), '开练');
    await click(button(NO_PLAN));
    expect([practiceLines(), query(NO_PLAN), doneOn()]).toEqual([[], null, false]); // 计划和简介都没了，还差至少一样
    await click(button(ADD_PLAN));
    expect([practiceLines().length, field('想开始时，说').value, text().includes('这是 AI 写的草稿'), doneOn()]).toEqual([3, '开练', true, true]);
    await click(button(NO_PLAN));
    await browserBack();
    await click(button('更多设置'));
    await click(button(ADD_PLAN));
    expect([field('这一段叫什么').value, field('想开始时，说').value, text().includes('AI 写的草稿')]).toEqual(['', '开始练俯卧撑', false]);
  });
  it('只用键盘加计划、去掉计划：光标还在这一块里，不掉到页面开头', async () => {
    await more();
    const press = async (el: HTMLElement) => { el.focus(); await click(el); };
    await press(button(ADD_PLAN));
    expect(document.activeElement).toBe(field('这一段叫什么'));
    await fillPlan();
    await press(button(NO_PLAN));
    expect(document.activeElement).toBe(button(ADD_PLAN));
    await press(button(ADD_PLAN));
    expect(document.activeElement).toBe(button(/^第 1–4 周 · 慢慢来/)); // 放回来的还是刚才那份，填好了，收着
  });
  it('练习计划加一项"按我的要求写"：最后一步用户说的话后面，不接"想练什么"那段话', async () => {
    await moreOfPlan();
    await click(button(ADD));
    await type(say(0), '帮我写个总结');
    await type(field('你的要求'), '写短一点');
    server.scenes = [{ type: 'chat', say: '帮我写个总结', reply: '写好了', ai: true, card: { title: '俯卧撑', blocks: [{ type: 'text', text: '（AI 会按你的要求写在这里）', copyable: true }] } }];
    await done();
    expect(screen.getByText('帮我写个总结')).toBeTruthy();
    expect(text()).not.toContain('12 周练好俯卧撑');
  });
  it('改用我写好的一批：卡片和点开看到的都能选它', async () => {
    await more();
    expect(radio('我写好的内容')).toBeNull();
    await click(choice('我写好的一批'));
    await type(field('把内容写进来'), '先喝一杯\n再喝一杯');
    await click(choice('我写好的内容'));
    expect(doneOn()).toBe(true);
    await click(choice('昨天和这周的数'));
    expect(choice('记过的内容').checked).toBe(true); // 点开看到的自动换回记过的内容
    expect(doneOn()).toBe(true);
  });
});

describe('编辑', () => {
  type Pkg = Record<string, unknown>;
  const draft = (purpose: number, id?: string) => {
    const { examples } = (builderJson.zh.purposes as { examples: { id: string; draft: Pkg }[] }[])[purpose];
    return structuredClone((examples.find((e) => e.id === id) ?? examples[0]).draft);
  };
  const water = (change: Pkg = {}): Pkg => ({ version: 1, language: 'zh', ...draft(0), ...change });
  const edit = async (pkg: Pkg, more: { hasRecords?: boolean; needsFix?: boolean } = {}) => {
    server.stored['u-1'] = { package: pkg, ...more };
    await open('/plugins', '/plugins/u-1/edit');
  };
  const put = () => sent('PUT', '/api/plugins/mine/u-1').at(-1);
  const save = async () => { await toResult(); await click(button('保存')); return put(); };
  const saveFromMore = async () => { await click(button('改好了')); await click(button('保存')); return put(); };
  const summary = (abilities: object[]) => water({ abilities });
  const writing = () => summary([{ action: 'ask_model', example: '帮我写个总结', prompt: '写短一点', recentDays: 14 }]);

  it('以前设过带最近 14 天的：写的就是 14 天', async () => {
    await edit(writing());
    expect(tick('带上最近 14 天记过的').checked).toBe(true);
  });
  it('Scenario 按用途打开：从第 2 步开始，全都填好；不显示例子；在这一步返回就离开', async () => {
    await edit(water());
    expect([head().includes('2/6'), field('名字').value]).toEqual([true, '喝水记录']);
    expect(text()).toContain('杯数');
    expect(text()).not.toContain('点一个现成的，改改就行');
    expect(query('上一步')).toBeNull();
    await next();
    expect([field('记的时候').value, field('问的时候').value]).toEqual(['刚喝了两杯水', '这周喝了多少水']);
    await click(button('上一步'));
    await browserBack();
    expect(path()).toBe('/plugins');
  });
  it('改完保存：发到这个插件，改过名字图标不跟着变，回到来的那一页', async () => {
    await edit(water());
    await type(field('名字'), '多喝水');
    const body = await save();
    expect([body.name, body.icon.glyph]).toEqual(['多喝水', '水']);
    expect(path()).toBe('/plugins');
  });
  const practice = (change: Pkg = {}): Pkg => ({ version: 1, language: 'zh', name: '俯卧撑', icon: { glyph: '俯', color: '#DB2777' }, intro: '一共 12 周，每周 3 次', abilities: [], plan: pushupPlan, ...change });
  const STAYS = '已经排好的练习不变，以后新排的用新的计划。练完的段也留着，删了后面的会提前。想马上都换成新的，对秘书说"重新排一下俯卧撑"';
  it('Scenario 练到一半改计划：从改计划那一步开始，先写明排好的不变；改一段再存，发的是新的计划', async () => {
    await edit(practice());
    expect([title(), head().includes('3/4'), query('上一步')]).toEqual(['看看这份计划', true, null]);
    inOrder(STAYS, '名字', '第 1–4 周 · 打基础', '＋ 再加一段（最多 6 段）', '量力而行，有伤病先问医生', '想开始时，说');
    expect(text()).not.toContain('AI 写的草稿');
    await click(button(/^第 5–8 周/));
    await pick(select('标准俯卧撑'), '4');
    const { version, ...rest } = practice({ intro: '一共 12 周，每周 3–4 次' }), stages = structuredClone(pushupPlan.stages);
    stages[1].practices[0].timesPerWeek = 4;
    expect([version, await save()]).toEqual([1, { ...rest, plan: { ...pushupPlan, stages } }]);
    expect(path()).toBe('/plugins');
  });
  it('混着搭过的计划：更多设置里也写明排好的不变；去掉计划能存上', async () => {
    const remind = { times: ['20:00'], days: [1], text: '该练了' };
    await edit(practice({ remind }));
    expect(title()).toBe('更多设置');
    inOrder('练习计划', STAYS, '第 1–4 周 · 打基础', '量力而行，有伤病先问医生', '想开始时，说');
    await click(button('不要这份计划'));
    expect([text().includes(STAYS), text().includes('还差：写一句简介')]).toEqual([false, true]);
    await type(field('一句话简介'), '到点叫我练');
    expect(await saveFromMore()).toEqual({ language: 'zh', name: '俯卧撑', icon: { glyph: '俯', color: '#DB2777' }, intro: '到点叫我练', abilities: [], remind });
  });
  it('原来没有计划的，在更多设置里加一份：还没排过，不说"已经排好的不变"，只说量力而行', async () => {
    await edit(water());
    await toResult();
    await click(button('更多设置'));
    await click(button('＋ 加一份练习计划'));
    expect([text().includes('已经排好的练习不变'), text().includes('量力而行，有伤病先问医生')]).toEqual([false, true]);
  });
  it('Scenario 混着搭过的插件：直接打开更多设置，内容都在；返回就离开', async () => {
    await edit(water({ daily: { source: 'model', prompt: '写一句提醒喝水的话' } }));
    expect([title(), field('名字').value, field('你想让它写什么？').value]).toEqual(['更多设置', '喝水记录', '写一句提醒喝水的话']);
    expect(box('你会怎么说').value).toBe('刚喝了两杯水');
    await browserBack();
    expect(path()).toBe('/plugins');
  });
  it('以前写过的"秘书什么时候用"：没碰的原样发回去，改了说法的那项不带', async () => {
    await edit(summary([{ action: 'add_record', when: '用户说喝了水时', example: '刚喝了两杯水' }, { action: 'show_recent', when: '用户问最近喝了多少水时' }]));
    await next();
    expect(nextOn()).toBe(true); // 旧插件没有例句也能过
    await type(field('记的时候'), '喝了一杯水');
    expect((await save()).abilities).toEqual([{ action: 'add_record', example: '喝了一杯水' }, { action: 'show_recent', when: '用户问最近喝了多少水时' }]);
  });
  it('Scenario 有记录时不能删字段：已有的项不能删、不能改类型、选项只能加；能改名字、加新的', async () => {
    const spending = draft(0, 'spending') as Pkg & { record: { fields: Pkg[] } };
    spending.record.fields = spending.record.fields.map((f, i) => ({ ...f, key: `f${i + 1}` }));
    await edit({ version: 1, language: 'zh', ...spending }, { hasRecords: true });
    await click(button(/金额/));
    expect(query('删除')).toBeNull();
    expect(select('金额').disabled).toBe(true);
    await click(button(/花在哪/));
    const options = field('选项，用逗号分开');
    await type(options, '吃饭，交通');
    expect(screen.getByText('已经有记录，原来的选项不能删改，只能加')).toBeTruthy();
    expect(nextOn()).toBe(false);
    await type(options, '吃饭，交通，购物，其他，看病');
    await click(button('＋ 再记一项（最多 6 项）'));
    expect(removes()).toHaveLength(1); // 新加的还能删
    await type(box('每次记什么', 2), '和谁');
    const { fields } = (await save()).record;
    expect(fields.map((f: { key?: string }) => f.key)).toEqual(['f1', 'f2', 'f3', undefined]);
    expect(fields[1].options).toHaveLength(5);
  });
  it('有记录时在更多设置里也不能改成不记', async () => {
    await edit(water({ daily: { source: 'model', prompt: '写一句' } }), { hasRecords: true });
    expect(choice('要记东西')).toBeTruthy();
    expect(radio('不记东西')).toBeNull();
  });
  it('存着的内容超过现在的数量上限：按钮上方说清楚是哪里超了，删到够为止', async () => {
    await edit(water({ record: { fields: Array.from({ length: 7 }, (_, i) => ({ label: `第${i + 1}项`, type: 'text' })) } }));
    expect(screen.getByText('每次最多记 6 项')).toBeTruthy();
    expect(nextOn()).toBe(false);
    await click(button(/第7项/));
    await click(button('删除'));
    expect(text()).not.toContain('每次最多记 6 项');
    expect(nextOn()).toBe(true);
  });
  it('存着的提醒时间太多：按钮上方说最多几个，去掉就好', async () => {
    await edit(water({ remind: { times: ['07:00', '08:00', '09:00', '10:00', '11:00', '12:00', '13:00'], days: [1], text: '喝水' } }));
    await nexts(3);
    expect(screen.getByText('最多 6 个时间')).toBeTruthy();
    expect(nextOn()).toBe(false);
    await click(removes()[0]);
    expect(nextOn()).toBe(true);
  });
  it('插件是中文的，界面是英文：上限和图标的规则按插件的语言', async () => {
    setLang('en', true);
    await edit(water());
    await click(button('Edit'));
    expect(screen.getByText('9/30')).toBeTruthy();
    for (let i = 0; i < 4; i++) await click(button('Next'));
    expect(sent('POST', PREVIEW).map((x) => x.language)).toEqual(['zh', 'zh']);
    expect(button('Save').disabled).toBe(false);
  });
  it('以前建的插件，什么都不改就保存：内容和原来一样', async () => {
    const old = {
      language: 'zh', name: '读书会', icon: { glyph: '书', color: '#2563EB' }, intro: '记读了什么，写书评',
      record: { fields: [{ key: 'f1', label: '页数', type: 'number', unit: '页' }, { key: 'f2', label: '哪本', type: 'choice', options: ['小说', '历史'] }] },
      abilities: [{ action: 'add_record', when: '用户说读了多少页时' }, { action: 'ask_model', when: '用户要写书评时', example: '写个书评', prompt: '写两百字', recentDays: 14 }],
      daily: { source: 'pool', pool: ['开卷有益', '每天十页'], order: 'random' },
      page: { show: 'text', text: '每周日整理一次' },
    };
    await edit({ version: 1, ...old }, { hasRecords: true });
    expect(title()).toBe('更多设置');
    expect(await saveFromMore()).toEqual(old);
  });
  it('以前只写了"什么时候用"、没写例句的：打了字又删掉，原来的还在', async () => {
    await edit(summary([{ action: 'add_record', when: '用户说喝了水时' }, { action: 'show_recent', when: '用户问喝了多少时' }]));
    await next();
    expect(text()).toContain('以前设好的还在用。写一句平时的说法，就改成听这句');
    await type(field('记的时候'), '喝');
    await type(field('记的时候'), '');
    expect(nextOn()).toBe(true);
    await type(field('问的时候'), '这周喝了多少');
    expect((await save()).abilities).toEqual([{ action: 'add_record', when: '用户说喝了水时' }, { action: 'show_recent', example: '这周喝了多少' }]);
  });
  it('换了做法又换回来：没碰过的说法和"什么时候用"都还是原来的', async () => {
    await edit(summary([{ action: 'add_record', when: '用户说喝了水时' }]));
    await pick(does(0), 'show_recent');
    expect(button('改好了').disabled).toBe(true); // 换成别的做法，要重新写怎么说
    await pick(does(0), 'add_record');
    expect((await saveFromMore()).abilities).toEqual([{ action: 'add_record', when: '用户说喝了水时' }]);
  });
  it('带着最近 14 天记录的那一项，换了做法又换回来：还是 14 天', async () => {
    await edit(writing());
    await pick(does(0), 'show_recent');
    await pick(does(0), 'ask_model');
    expect(tick('带上最近 14 天记过的').checked).toBe(true);
  });
  it('插件包里的语言认不出来：按界面的语言，存得上', async () => {
    await edit(water({ language: 'fr' }), { needsFix: true });
    expect((await save()).language).toBe('zh');
  });
  it('读不出来的旧插件：后端不锁，这里也不锁，才改得好', async () => {
    await edit(water({ record: { fields: [{ key: 'f1', label: '杯数', type: 'number', unit: '杯' }] } }), { hasRecords: true, needsFix: true });
    await click(button(/杯数/));
    expect(select('杯数').disabled).toBe(false);
  });
});
