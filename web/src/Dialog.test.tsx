import { it, expect, afterEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Confirm } from './Confirm';
import { Dialog } from './Dialog';

afterEach(cleanup);

it('关闭时还在页面里：不在了的话，浏览器不会把焦点还给打开它的按钮', () => {
  const view = render(<Dialog title="卸载" onClose={() => {}}>确认吗</Dialog>);
  const seen: boolean[] = [];
  view.container.querySelector('dialog')!.close = function () { seen.push(this.isConnected); };
  view.unmount();
  expect(seen).toEqual([true]);
});

// 浏览器给的 detail 是同一处连点的第几下；用键盘按的是 0
it('双击打开确认框，第二下正好落在「确认」上：不算确认；单独点、用键盘按都算', () => {
  const onConfirm = vi.fn();
  render(<Confirm title="卸载" body="确认吗" action="确认" onClose={() => {}} onConfirm={onConfirm} />);
  const yes = screen.getByRole('button', { name: '确认' });
  fireEvent.click(yes, { detail: 2 });
  expect(onConfirm).not.toHaveBeenCalled();
  fireEvent.click(yes, { detail: 1 });
  fireEvent.click(yes, { detail: 0 });
  expect(onConfirm).toHaveBeenCalledTimes(2);
});

it('双击「保存」只提交一次', () => {
  const onSubmit = vi.fn((e: Event) => e.preventDefault());
  render(<Dialog title="名字" onClose={() => {}}><form onSubmit={(e) => onSubmit(e.nativeEvent)}><button>保存</button></form></Dialog>);
  const save = screen.getByRole('button', { name: '保存' });
  fireEvent.click(save, { detail: 1 });
  fireEvent.click(save, { detail: 2 });
  expect(onSubmit).toHaveBeenCalledTimes(1);
});
