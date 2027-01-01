import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { button, click, flush, json, open, path, sent, server, setUp, tearDown, text, type } from './builder/testPage';

beforeEach(setUp);
afterEach(tearDown);

const tools = [
  { name: 'search_notes', description: '按关键词找笔记', readOnly: true },
  { name: 'create_note', description: '新建一条笔记', readOnly: false },
  ...[1, 2, 3, 4].map((i) => ({ name: `extra_${i}`, description: '', readOnly: true })),
];
let builder = { canCreate: true, canRemote: true };

beforeEach(() => {
  builder = { canCreate: true, canRemote: true };
  server.answer = (method, url) => {
    if (url === '/api/plugins/builder') return json({ ...builder, purposes: [], colors: ['#2563EB', '#DC2626'], limits: {} });
    if (url === '/api/plugins/remote/tools') return json({ tools });
    if (url === '/api/plugins/remote/try') return json({ card: { title: '我的笔记', blocks: [{ type: 'text', text: '找到周会纪要' }] } });
    if (url === '/api/plugins/remote' && method === 'POST') return json({ id: 'r-abc' }, 201);
    return undefined;
  };
});

const box = (name: string) => screen.getByRole('checkbox', { name: new RegExp(name) }) as HTMLInputElement;
const fill = async () => {
  await type(screen.getByLabelText('服务地址'), 'https://notes.example.com/mcp');
  await click(screen.getByRole('radio', { name: 'Bearer 密钥' }));
  await type(screen.getByLabelText('密钥'), 'sk-1');
  await click(button('列出功能'));
};

describe('接一个外部服务', () => {
  it('列功能、勾选、起名、试一次、保存', async () => {
    await open('/plugins/new?remote=1');
    await fill();
    expect(sent('POST', '/api/plugins/remote/tools')).toEqual([{ url: 'https://notes.example.com/mcp', auth: { type: 'bearer' }, key: 'sk-1' }]);
    expect(text()).toContain('按关键词找笔记');
    expect(text()).toContain('会改对方数据');
    expect(button('保存').disabled).toBe(true);
    await click(box('search_notes'));
    await type(screen.getByLabelText('名字'), '我的笔记');
    await type(screen.getByLabelText('图标上的字'), '记');
    await type(screen.getByLabelText('试一次'), '找周会纪要');
    await click(button('试一次'));
    const draft = { name: '我的笔记', glyph: '记', color: '#2563EB', url: 'https://notes.example.com/mcp', auth: { type: 'bearer' }, tools: ['search_notes'] };
    expect(sent('POST', '/api/plugins/remote/try')).toEqual([{ draft, key: 'sk-1', message: '找周会纪要' }]);
    expect(text()).toContain('找到周会纪要');
    await click(button('保存'));
    expect(sent('POST', '/api/plugins/remote')).toEqual([{ draft, key: 'sk-1' }]);
    expect(path()).toBe('/plugins/r-abc');
  });

  it('网址里的密钥：问号提示，参数名一起发；没标只读的能标成只是查', async () => {
    server.answer = (_, url) => (url === '/api/plugins/builder' ? json({ ...builder, purposes: [], colors: ['#2563EB'], limits: {} })
      : url === '/api/plugins/remote/tools' ? json({ tools: [{ name: 'open_note', description: '打开', readOnly: false, canMark: true }] })
      : url === '/api/plugins/remote' ? json({ id: 'r-abc' }, 201) : undefined);
    await open('/plugins/new/remote'.replace('/remote', '?remote=1'));
    await type(screen.getByLabelText('服务地址'), 'https://mcp.amap.com/mcp?key=abc');
    expect(text()).toContain('问号后面');
    await type(screen.getByLabelText('服务地址'), 'https://mcp.amap.com/mcp');
    await click(screen.getByRole('radio', { name: '写在网址里' }));
    await type(screen.getByLabelText(/参数名/), 'key');
    await type(screen.getByLabelText('密钥'), 'sk-1');
    await click(button('列出功能'));
    await click(box('open_note'));
    await click(screen.getByRole('checkbox', { name: /只是查东西/ }));
    await type(screen.getByLabelText('名字'), '地图');
    await type(screen.getByLabelText('图标上的字'), '图');
    await click(button('保存'));
    expect(sent('POST', '/api/plugins/remote')).toEqual([{ key: 'sk-1', draft: {
      name: '地图', glyph: '图', color: '#2563EB', url: 'https://mcp.amap.com/mcp', auth: { type: 'query', param: 'key' },
      tools: ['open_note'], readOnlyTools: ['open_note'],
    } }]);
  });

  it.each([['e', 'E'], ['E1', 'E1'], ['搜', '搜'], ['ex1', 'EX'], ['我的', '的']])('中文界面图标字打 %s，发出去的是 %s', async (typed, glyph) => {
    await open('/plugins/new?remote=1');
    await fill();
    await click(box('search_notes'));
    await type(screen.getByLabelText('名字'), 'Exa');
    await type(screen.getByLabelText('图标上的字'), typed);
    await click(button('保存'));
    expect((sent('POST', '/api/plugins/remote')[0] as { draft: { glyph: string } }).draft.glyph).toBe(glyph);
  });

  it('功能说明收成两行，点一下看全、再点收起，不会顺带勾上；图标框下面写着规则', async () => {
    await open('/plugins/new?remote=1');
    await fill();
    const about = screen.getByRole('button', { name: '按关键词找笔记' });
    expect(about.className).toBe('clamp');
    await click(about);
    expect(about.className).toBe('clamp open');
    expect(box('search_notes').checked).toBe(false);
    await click(about);
    expect(about.className).toBe('clamp');
    expect(text()).toContain('一个汉字，或一到两个字母');
  });

  it('最多选 5 个', async () => {
    await open('/plugins/new?remote=1');
    await fill();
    for (const name of ['search_notes', 'create_note', 'extra_1', 'extra_2', 'extra_3']) await click(box(name));
    expect(box('extra_4').disabled).toBe(true);
    expect(box('extra_3').disabled).toBe(false);
  });

  it('改了地址，列出来的功能就作废', async () => {
    await open('/plugins/new?remote=1');
    await fill();
    await type(screen.getByLabelText('服务地址'), 'https://other.example.com/mcp');
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('对方不认密钥：原样显示服务端说的话', async () => {
    await open('/plugins/new?remote=1');
    server.answer = (_, url) => (url === '/api/plugins/remote/tools' ? json({ message: '对方不认这个密钥', code: 'REMOTE_KEY' }, 400)
      : url === '/api/plugins/builder' ? json({ ...builder, purposes: [], colors: ['#2563EB'], limits: {} }) : undefined);
    await fill();
    await flush();
    expect(text()).toContain('对方不认这个密钥');
  });

  it('不在名单：说明还不能用', async () => {
    builder = { canCreate: true, canRemote: false };
    await open('/plugins/new?remote=1');
    expect(text()).toContain('你还不能接外部服务');
    expect(screen.queryByLabelText('服务地址')).toBeNull();
  });

  it('入口：能接外部服务才有', async () => {
    await open('/plugins/new');
    expect(screen.getByRole('link', { name: /接一个外部服务/ }).getAttribute('href')).toBe('/plugins/new?remote=1');
    tearDown();
    setUp();
    server.answer = (_, url) => (url === '/api/plugins/builder' ? json({ canCreate: false, canRemote: true, purposes: [], colors: [], limits: {} }) : undefined);
    await open('/plugins');
    expect(screen.getByRole('link', { name: /接一个外部服务/ })).toBeTruthy();
    fireEvent.click(document.body);
  });
});
