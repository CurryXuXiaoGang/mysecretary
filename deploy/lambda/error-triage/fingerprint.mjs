import { createHash } from 'node:crypto';

const FRAME = /^\s*at\s+(?:async\s+)?(?:(.*?)\s+\()?([^()\s]+?):\d+:\d+\)?\s*$/;

// 堆栈里第一个应用代码的帧：只取"文件名#函数名"，不含行列号（改一行代码不该让指纹变掉）。
function topAppFrame(stack) {
  for (const line of String(stack || '').split('\n')) {
    const m = FRAME.exec(line);
    if (!m) continue;
    const [, fn = '', path] = m;
    if (path.includes('node_modules') || path.startsWith('node:')) continue;
    return `${path.slice(path.lastIndexOf('/') + 1)}#${fn}`;
  }
  return '';
}

// 消息首行里会变的东西（UUID、十六进制串、数字）换成占位符，剩下的才代表"是哪一种错误"。
function normalizeHead(message) {
  return String(message || '')
    .split('\n')[0]
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<uuid>')
    .replace(/\b[0-9a-f]{8,}\b/gi, '<hex>')
    .replace(/\d+/g, '<n>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
}

// 入参必须是已经脱敏的内容：脱敏先于一切，指纹也不例外。
export function fingerprint({ project, context, message, stack }) {
  const input = [project, context || '', normalizeHead(message), topAppFrame(stack)].join('|');
  return createHash('sha256').update(input).digest('hex').slice(0, 12);
}
