// 新建、编辑插件里每一步的界面：照手机 plugin_builder_page_test.dart 的分组和用例
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { builderJson } from './builder/fixtures';
import { browserBack, button, choice, click, field, flush, goTo, json, next, open, sent, server, setUp, start, tearDown, text, title, type, plugin } from './builder/testPage';
import { setLang } from './i18n';
beforeEach(setUp);
afterEach(tearDown);

const LOG = /^记东西/, DAILY = /^每天给我一条/, WRITE = /^帮我写东西/, INBOX = /^先存着/, REMIND = /^到点叫我/;
const head = () => document.querySelector('header')!.textContent!; // 第几步写在这里
const query = (name: string | RegExp) => screen.queryByRole('button', { name });
const box = (name: string, i = 0) => screen.getAllByRole('textbox', { name })[i] as HTMLTextAreaElement;
const select = (name: string | RegExp, i = 0) => screen.getAllByRole('combobox', { name })[i] as HTMLSelectElement;
const removes = () => screen.getAllByRole('button', { name: '删除' });
const nextOn = () => !button('下一步').disabled;
const pick = async (el: Element, value: string) => { await act(async () => { fireEvent.change(el, { target: { value } }); }); await flush(); };
const preview = () => sent('POST', '/api/plugins/mine/preview').at(-1);
const glyph = () => document.querySelector('.builder .picon')!.textContent;
const toResult = async () => { while (query('下一步')) await next(); };
// 先不回，等用例说回什么
const held = () => {
  let done!: (r: Response) => void;
  return { reply: new Promise<Response>((r) => { done = r; }), done: async (r: Response) => { await act(async () => done(r)); await flush(); } };
};
const answerAt = (at: string, reply: () => Response | Promise<Response>) => { server.answer = (_, url) => (url === at ? reply() : undefined); };
const full = () => Array.from({ length: 20 }, (_, i) => plugin(`u-${i}`));
const FULL = '最多建 20 个插件，先删掉一个再来';describe('第一步选用途', () => {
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
    expect(select('杯数 加起来').value).toBe('sum');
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
    await pick(select(/文字$/), 'number');
    expect(screen.getByPlaceholderText('比如：个数')).toBeTruthy();
    await pick(select(/数字$/), 'boolean');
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
    await pick(select(/文字$/), 'number');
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
    await pick(select('杯数 加起来'), 'latest');
    expect(select('杯数 加起来').value).toBe('latest');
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
