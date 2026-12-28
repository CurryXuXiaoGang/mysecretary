// 新建、编辑插件里每一步的界面：照手机 plugin_builder_page_test.dart 的分组和用例
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { builderJson, scenesJson } from './builder/fixtures';
import { browserBack, button, choice, click, field, flush, goTo, json, next, open, path, sent, server, setUp, start, tearDown, text, title, type, plugin } from './builder/testPage';
import { setLang } from './i18n';
import { inTest } from './testSession';

beforeEach(setUp);
afterEach(tearDown);

const LOG = /^记东西/, DAILY = /^每天给我一条/, WRITE = /^帮我写东西/, INBOX = /^先存着/, REMIND = /^到点叫我/;
const head = () => document.querySelector('header')!.textContent!; // 第几步写在这里
const query = (name: string | RegExp) => screen.queryByRole('button', { name });
const box = (name: string, i = 0) => screen.getAllByRole('textbox', { name })[i] as HTMLTextAreaElement;
const select = (name: string | RegExp, i = 0) => screen.getAllByRole('combobox', { name })[i] as HTMLSelectElement;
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
// 先不回，等用例说回什么
const held = () => {
  let done!: (r: Response) => void;
  return { reply: new Promise<Response>((r) => { done = r; }), done: async (r: Response) => { await act(async () => done(r)); await flush(); } };
};
const answerAt = (at: string, reply: () => Response | Promise<Response>) => { server.answer = (_, url) => (url === at ? reply() : undefined); };
const full = () => Array.from({ length: 20 }, (_, i) => plugin(`u-${i}`));
const FULL = '最多建 20 个插件，先删掉一个再来';
const TRY = '/api/plugins/mine/try', SAVE = '/api/plugins/mine', PREVIEW = '/api/plugins/mine/preview';
const PHONE = '到点是手机上的 App 响，网页不响。保存以后，手机下次打开 App 就排上';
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
  it('中文插件：拼音选好字才整理；没选字、直接留下字母的算没填', async () => {
    await start(LOG);
    await click(button('改'));
    const input = field('图标上的字');
    await compose(input, 'wo');
    expect(input.value).toBe('wo'); // 拼音还没选字，不能动它
    expect([glyph(), text().includes('还差')]).toEqual(['水', false]); // 也不能当成没填
    await type(input, '我');
    await commit(input);
    expect([input.value, glyph()]).toEqual(['我', '我']);
    await compose(input, 'ab');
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
    expect(select('杯数').value).toBe('sum');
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
  it('只剩一项时不能删；数字能改成只看最近一次', async () => {
    await from();
    await click(button(/杯数/));
    expect(query('删除')).toBeNull();
    await pick(select('杯数', 1), 'latest');
    expect(select('杯数', 1).value).toBe('latest');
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
  it('Scenario 给体重开提醒：每天 21:00 和问话都填好，下面画出通知，写明网页不响', async () => {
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
  it('例子自带提醒的打开时就开着：下班三问 17:30，写明网页不响', async () => {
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
    expect(text()).not.toContain(PHONE);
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
  it('选时间那一步写明网页不响，照样能保存', async () => {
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
    expect(text()).not.toContain(PHONE);
  });
});
