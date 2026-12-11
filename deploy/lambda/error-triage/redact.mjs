import { stripAnsi } from './parse.mjs';

export const MAX_MESSAGE_CHARS = 2000;
export const MAX_STACK_LINES = 40;

const SENSITIVE_KEY = '[A-Za-z0-9_-]*(?:password|passwd|secret|token|api[_-]?key|private[_-]?key|authorization)';

// 顺序有意义：先去掉最大块、最确定的内容（私钥、查询参数、令牌），再处理键值对，最后才是按形状猜的长串和数字。
const RULES = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '<private-key>'],
  [/PARAMETERS:\s*\[[^\]]*\]/g, 'PARAMETERS: <redacted>'],
  [/\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g, '<jwt>'],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer <token>'],
  [/\$2[aby]?\$\d{2}\$[./A-Za-z0-9]{53}/g, '<hash>'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g, '<email>'],
  [new RegExp(`(${SENSITIVE_KEY})(["']?\\s*[:=]\\s*)(?!Bearer\\s)("[^"]*"|'[^']*'|[^\\s,;&}"']+)`, 'gi'), '$1$2<redacted>'],
  [/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '<ip>'],
  [
    /(?<![\w:])(?:(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}|(?:[0-9a-f]{1,4}:){1,6}:[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,5}|(?:[0-9a-f]{1,4}:){1,7}:|::[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,6})(?![\w:])/gi,
    '<ip>',
  ],
  [/\b(?=[A-Za-z0-9_]*\d)(?=[A-Za-z0-9_]*[A-Za-z])[A-Za-z0-9_]{24,}\b/g, '<secret>'],
  [/\b\d{11,}\b/g, '<num>'],
];

export function redact(text) {
  let out = stripAnsi(text ?? '');
  for (const [pattern, replacement] of RULES) out = out.replace(pattern, replacement);
  return out;
}

// 脱敏之后再截断，所以截断不会把一半的敏感串留在输出里。
export function redactRecord({ context, message, stack }) {
  let truncated = false;

  let msg = redact(message);
  if (msg.length > MAX_MESSAGE_CHARS) {
    msg = `${msg.slice(0, MAX_MESSAGE_CHARS)}…`;
    truncated = true;
  }

  let stk = redact(stack);
  const lines = stk.split('\n');
  if (lines.length > MAX_STACK_LINES) {
    stk = lines.slice(0, MAX_STACK_LINES).join('\n');
    truncated = true;
  }

  return { context: redact(context), message: msg, stack: stk, truncated };
}
