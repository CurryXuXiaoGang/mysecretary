import { it, expect, afterEach } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { Dialog } from './Dialog';

afterEach(cleanup);

it('关闭时还在页面里：不在了的话，浏览器不会把焦点还给打开它的按钮', () => {
  const view = render(<Dialog title="卸载" onClose={() => {}}>确认吗</Dialog>);
  const seen: boolean[] = [];
  view.container.querySelector('dialog')!.close = function () { seen.push(this.isConnected); };
  view.unmount();
  expect(seen).toEqual([true]);
});
