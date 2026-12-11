const ANSI = /\x1b\[[0-9;]*m/g;

export const stripAnsi = (s) => String(s).replace(ANSI, '');

const FRAME = /^\s+at\s/m;

// 把一条日志事件解析成 { context, message, stack }。只有合法 JSON 且 level 为 "error" 的才返回，其余返回 null。
// 堆栈可能在 stack 字段里，也可能像异常处理器那样直接写在 message 里，这里统一拆成"消息"和"堆栈"。
export function parseErrorEvent(raw) {
  const text = stripAnsi(raw).trim();
  if (!text.startsWith('{')) return null;
  let rec;
  try {
    rec = JSON.parse(text);
  } catch {
    return null;
  }
  if (!rec || typeof rec !== 'object' || rec.level !== 'error') return null;

  let message = typeof rec.message === 'string' ? rec.message : JSON.stringify(rec.message ?? '');
  let stack = typeof rec.stack === 'string' ? rec.stack : '';
  if (!stack) {
    const m = FRAME.exec(message);
    if (m) {
      stack = message.slice(m.index);
      message = message.slice(0, m.index).trimEnd();
    }
  }
  return { context: typeof rec.context === 'string' ? rec.context : '', message, stack };
}
