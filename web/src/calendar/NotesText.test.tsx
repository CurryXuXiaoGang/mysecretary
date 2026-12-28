import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { NotesText } from './NotesText';

afterEach(cleanup);
// 和手机 task_detail_notes_link_test.dart 一样的规则
it.each([
  ['先做腹式呼吸。https://www.ted.com/talks/example\n来源：表达力 12 周', ['https://www.ted.com/talks/example']],
  ['两个：https://a.com/x、https://b.com/y?q=1&z=2#t。', ['https://a.com/x', 'https://b.com/y?q=1&z=2#t']],
  ['（https://a.com/x）', ['https://a.com/x']],
  ['http://a.com javascript:alert(1) ftp://b', []],
  ['没有链接', []],
])('%s', (text, links) => {
  const { container } = render(<NotesText text={text} />);
  expect(screen.queryAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(links);
  expect(container.textContent).toBe(text);
});
