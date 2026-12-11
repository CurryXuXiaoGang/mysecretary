import { stripAnsi } from './parse.mjs';

export const MAX_MESSAGE_CHARS = 2000;
export const MAX_STACK_LINES = 40;

// 脱敏之前先限制输入大小：日志里偶尔会有几十 KB 的序列化内容，正则耗时随输入变长。
// 取最终保留量的几倍，并且丢掉被截断位置上那个不完整的词，避免把半截密钥留在输出里。
const MAX_RAW_MESSAGE_CHARS = 8000;
const MAX_RAW_STACK_LINES = 100;
const MAX_RAW_STACK_CHARS = 8000;

// 正则里凡是"一串字符后面跟着某个标记"的写法，都用 (?<!…) 限定只从这串字符的开头匹配，
// 否则在一长串字母上，每个位置都会向后扫到末尾再失败，耗时是长度的平方。
const KEY_CHAR = '[A-Za-z0-9_-]';
const SENSITIVE_KEY = `(?<!${KEY_CHAR})${KEY_CHAR}*(?:password|passwd|secret|token|api[_-]?key|private[_-]?key|authorization)`;
const LOCAL = '[\\p{L}\\p{N}._%+-]';

// 顺序有意义：先去掉最大块、最确定的内容（私钥、查询参数、令牌），再处理键值对，最后才是按形状猜的长串和数字。
const RULES = [
  // 没有结束标记（日志被截断、格式不对）时一直替换到末尾：宁可多删，也不能让整段私钥或参数原样留下；同时保证线性耗时
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, '<private-key>'],
  [/PARAMETERS:[ \t]*\[[^\n]*/g, 'PARAMETERS: <redacted>'],
  [/\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g, '<jwt>'],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer <token>'],
  [/\$2[aby]?\$\d{2}\$[./A-Za-z0-9]{53}/g, '<hash>'],
  [/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, '<aws-key>'],
  [/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g, '<github-token>'],
  [/\bsk-[A-Za-z0-9_-]{16,}/g, 'sk-<secret>'],
  [new RegExp(`(?<!${LOCAL})${LOCAL}+@[\\p{L}\\p{N}-]+(?:\\.[\\p{L}\\p{N}-]+)*\\.\\p{L}{2,}`, 'gu'), '<email>'],
  // Authorization 头：值前面可能带一个认证方案（Basic、Digest…），方案和凭证一起替换
  [/(authorization)(\\*["']?\s*[:=]\s*)(?:[A-Za-z]+\s+)?[^\s,;&}"'\\]+/gi, '$1$2<redacted>'],
  // 其他敏感键：值可以是带引号的（含被转义过的 \"…\"），也可以是不带引号的一个词
  [
    new RegExp(`(${SENSITIVE_KEY})(\\\\*["']?\\s*[:=]\\s*)(\\\\*"[^"\\\\]*\\\\*"|\\\\*'[^'\\\\]*\\\\*'|[^\\s,;&}"'\\\\]+)`, 'gi'),
    '$1$2<redacted>',
  ],
  [/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '<ip>'],
  [
    /(?<![\w:])(?:(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}|(?:[0-9a-f]{1,4}:){1,6}:[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,5}|(?:[0-9a-f]{1,4}:){1,7}:|::[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,6})(?![\w:])/gi,
    '<ip>',
  ],
  [/\b(?=[A-Za-z0-9_]*\d)(?=[A-Za-z0-9_]*[A-Za-z])[A-Za-z0-9_]{24,}\b/g, '<secret>'],
  // 带分隔符的 16 位编号（2021 1200 5500 0000、2021-1200-5500-0000）和手机号（138-0013-8000、+86 138 0013 8000）
  [/(?<!\d)\d{4}[- ]\d{4}[- ]\d{4}[- ]\d{4}(?!\d)/g, '<num>'],
  [/(?<!\d)(?:\+?86[- ]?)?1[3-9]\d[- ]\d{4}[- ]\d{4}(?!\d)/g, '<num>'],
  [/\b\d{11,}\b/g, '<num>'],
];

export function redact(text) {
  let out = stripAnsi(text ?? '');
  for (const [pattern, replacement] of RULES) out = out.replace(pattern, replacement);
  return out;
}

// 超过上限就截断，并且去掉末尾那个被切断的词（不完整的密钥比没有更糟）
function cutRaw(text, max) {
  if (text.length <= max) return { text, cut: false };
  return { text: text.slice(0, max).replace(/\S*$/, ''), cut: true };
}

// 先限制输入大小、再脱敏、最后按最终保留量截断：脱敏之后才截断，所以截断不会把一半的敏感串留在输出里。
export function redactRecord({ context, message, stack }) {
  const rawMessage = cutRaw(String(message ?? ''), MAX_RAW_MESSAGE_CHARS);
  const stackLines = String(stack ?? '').split('\n');
  const rawStack = cutRaw(stackLines.slice(0, MAX_RAW_STACK_LINES).join('\n'), MAX_RAW_STACK_CHARS);
  let truncated = rawMessage.cut || rawStack.cut || stackLines.length > MAX_RAW_STACK_LINES;

  let msg = redact(rawMessage.text);
  if (rawMessage.cut && msg.trim() === '') msg = '<内容过长，已丢弃>';
  if (msg.length > MAX_MESSAGE_CHARS) {
    msg = `${msg.slice(0, MAX_MESSAGE_CHARS)}…`;
    truncated = true;
  }

  let stk = redact(rawStack.text);
  const lines = stk.split('\n');
  if (lines.length > MAX_STACK_LINES) {
    stk = lines.slice(0, MAX_STACK_LINES).join('\n');
    truncated = true;
  }

  return { context: redact(context), message: msg, stack: stk, truncated };
}
