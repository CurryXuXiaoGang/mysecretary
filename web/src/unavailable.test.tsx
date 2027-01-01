import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import { button, click, json, open, path, plugin, sent, server, setUp, tearDown, text } from './builder/testPage';
import { setLang } from './i18n';

// 移出名单以后：列表里照样有一行，详情只剩断开和卸载（自己接入的是删除）
const off = (id: string, extra = {}) => plugin(id, {
  name: '有道笔记', intro: '暂时不能用', description: '这个插件现在不能用', dataLocation: '', willDo: [], cannotDo: [],
  unavailable: true, mine: false, kind: 'plugin', needsAccount: true, serviceName: '有道云笔记', connection: 'connected', keyGuide: null, ...extra,
});

beforeEach(setUp);
afterEach(tearDown);

describe('用不了的插件', () => {
  it('列表里有一行，点进去是详情', async () => {
    server.shelf = [off('youdao-notes'), off('r-abc', { name: '我的笔记', installed: false, mine: true })];
    await open('/plugins');
    expect(screen.getByRole('link', { name: /有道笔记.*暂时不能用/ }).getAttribute('href')).toBe('/plugins/youdao-notes');
    expect(screen.getByRole('link', { name: /我的笔记.*暂时不能用/ }).getAttribute('href')).toBe('/plugins/r-abc');
    expect(screen.queryByRole('region', { name: '可安装' })).toBeNull();
  });

  it('详情只有断开连接和卸载', async () => {
    server.shelf = [off('youdao-notes')];
    server.answer = (method) => (method === 'DELETE' ? json({}) : undefined);
    await open('/plugins/youdao-notes');
    const names = [...document.querySelectorAll('.ops button, .ops a')].map((e) => e.textContent);
    expect(names).toEqual(['断开连接', '卸载']);
    expect(text()).not.toContain('它会');
    await click(button('断开连接'));
    await click(within(screen.getByRole('dialog')).getByRole('button', { name: '断开连接' }));
    expect(sent('DELETE', '/api/plugins/youdao-notes/connection')).toHaveLength(1);
  });

  it('自己接入的、卸载过的：只有删除；英文界面', async () => {
    setLang('en', true);
    server.shelf = [off('r-abc', { installed: false, mine: true, connection: 'none', intro: 'Unavailable for now' })];
    await open('/plugins/r-abc');
    expect([...document.querySelectorAll('.ops button, .ops a')].map((e) => e.textContent)).toEqual(['Delete']);
    expect(text()).toContain('Unavailable for now');
  });

  it('卸掉以后这一行就没有了：回插件列表，不停在「插件不存在」', async () => {
    server.shelf = [off('youdao-notes', { connection: 'none' })];
    server.answer = (method, url) => {
      if (method !== 'DELETE' || url !== '/api/plugins/youdao-notes/installation') return undefined;
      server.shelf = [];
      return json({});
    };
    await open('/plugins/youdao-notes');
    await click(button('卸载'));
    await click(within(screen.getByRole('dialog')).getByRole('button', { name: '卸载' }));
    expect(path()).toBe('/plugins');
    expect(text()).not.toContain('插件不存在');
  });
});
