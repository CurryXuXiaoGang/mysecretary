import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { setLang } from './i18n';
import { Blocks } from './plugins/Blocks';

beforeEach(() => { setLang('zh', true); });
afterEach(cleanup);

describe('服务端标了不带复制、收成两行的', () => {
  it('没有「复制」；说明点一下展开', () => {
    render(<Blocks onAction={() => {}} blocks={[
      { type: 'notice', tone: 'info', text: '已接上', copyable: false },
      { type: 'text', text: '发给谁', copyable: false },
      { type: 'card_list', items: [{ title: 't', body: '很长的说明', clamp: true, copyable: false }] },
    ]} />);
    expect(screen.queryByRole('button', { name: '复制' })).toBeNull();
    const about = screen.getByRole('button', { name: '很长的说明' });
    expect(about.className).toBe('clamp');
    fireEvent.click(about);
    expect(about.className).toBe('clamp open');
  });
  it('没标的照旧有「复制」', () => {
    render(<Blocks blocks={[{ type: 'notice', tone: 'info', text: 'a' }, { type: 'card_list', items: [{ body: 'b' }] }]} />);
    expect(screen.getAllByRole('button', { name: '复制' })).toHaveLength(2);
  });
});
