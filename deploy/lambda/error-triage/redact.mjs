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
const SENSITIVE_KEY = `(?<!${KEY_CHAR})${KEY_CHAR}*(?:password|passwd|passcode|secret|token|api[_-]?key|access[_-]?key|secret[_-]?key|private[_-]?key|credentials?|signature|authorization)`;

// 键和值之间的分隔（允许键后面带引号、被转义过的引号），以及值本身（带引号的整体，或不带引号的一个词）
const KEY_SEP = String.raw`(\\*["']?\s*[:=]\s*)`;
const VALUE = String.raw`(\\*"[^"\\]*\\*"|\\*'[^'\\]*\\*'|[^\s,;&}"'\\]+)`;

// 精确匹配的键名：键名恰好是这些词，前面不能再连着字母数字下划线连字符。
// 否则 bypass 会被当成 pass、sign_type 会被当成 sign、本项目自己的 out_trade_no 会被当成 trade_no。
const EXACT_KEY = `(?<!${KEY_CHAR})(?:pass|pwd|pin|otp|sid|sign|session|session[_-]?id|aws_access_key_id|aws_secret_access_key|aws_session_token|app_private_key|alipay_public_key|app_auth_token|seller_id|buyer_id|buyer_logon_id|trade_no|app_id)`;

// 40 位（AWS 秘密访问密钥）或 64 位以上（会话令牌、支付宝 RSA2 签名、没有头尾的 PEM 正文）的 base64 串，同时有大写、小写和数字才算
const looksRandom = (m) => /[A-Z]/.test(m) && /[a-z]/.test(m) && /\d/.test(m);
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
  [/\b(?:(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{8,}|AIza[0-9A-Za-z_-]{20,}|xox[abprs]-[A-Za-z0-9-]{10,}|glpat-[A-Za-z0-9_-]{16,}|npm_[A-Za-z0-9]{30,})/g, '<api-key>'],
  // 必须排在下面"24 位以上长串"之前：那条的字符集不含 / 和 +，会把密钥切成几段，只抹够长的那段，尾巴漏出来
  [/(?<![A-Za-z0-9/+=])[A-Za-z0-9/+=]{64,}/g, (m) => (looksRandom(m) ? '<base64>' : m)],
  [/(?<![A-Za-z0-9/+=])[A-Za-z0-9/+=]{40}(?![A-Za-z0-9/+=])/g, (m) => (looksRandom(m) ? '<aws-secret>' : m)],
  // 必须排在邮箱规则之前：否则"密码@db.internal"会先被当成邮箱。只替换"用户:密码"，保留协议、主机、端口和库名
  [/\b([a-z][a-z0-9+.-]*:\/\/)[^/\s@:]*:[^/\s]*@/gi, '$1<redacted>@'],
  // Cookie、Set-Cookie 和支付宝的 biz_content：值是带引号的整体，或一直到行尾
  [/(?<![A-Za-z0-9_-])(set-cookie|cookie|biz_content)(\\*["']?\s*[:=]\s*)("(?:[^"\\]|\\.)*"|[^\r\n]*)/gi, '$1$2<redacted>'],
  [new RegExp(`(?<!${LOCAL})${LOCAL}+@[\\p{L}\\p{N}-]+(?:\\.[\\p{L}\\p{N}-]+)*\\.\\p{L}{2,}`, 'gu'), '<email>'],
  // Authorization 头：值前面可能带一个认证方案（Basic、Digest…），方案和凭证一起替换
  [/(authorization)(\\*["']?\s*[:=]\s*)(?:[A-Za-z]+\s+)?[^\s,;&}"'\\]+/gi, '$1$2<redacted>'],
  // 其他敏感键：值可以是带引号的（含被转义过的 \"…\"），也可以是不带引号的一个词
  [new RegExp(`(${SENSITIVE_KEY})${KEY_SEP}${VALUE}`, 'gi'), '$1$2<redacted>'],
  [new RegExp(`(${EXACT_KEY})${KEY_SEP}${VALUE}`, 'gi'), '$1$2<redacted>'],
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

// ---------------------------------------------------------------- 兜底闸门
// 规则表认识什么才抹什么；闸门是独立的第二步：规则抹完之后再看一遍，仍有可疑残留就整份记录扣留，不尝试局部修补。
// 它用自己的、更保守的检查，规则表出错时由它兜住。

export const WITHHELD_MESSAGE = '已扣留：疑似含敏感信息';

const FRAME_LINE = /^\s+at\s/;

// 闸门自己的键名词表（比规则表更宽）：键名按 _ - 和驼峰拆成词，任何一个词在表里就算敏感键
const GATE_KEY_WORDS = new Set([
  'pass', 'passwd', 'password', 'passcode', 'pwd', 'pin', 'otp', 'secret', 'token', 'apikey', 'auth', 'authorization',
  'credential', 'credentials', 'cookie', 'session', 'sid', 'sign', 'signature', 'private',
]);

const hasUrlCredentials = (text) => /\b[a-z][a-z0-9+.-]*:\/\/[^/\s@:]*:[^/\s]*@/i.test(text);

// 24 位以上、字符取自字母数字和 + / = _ -，且同时有大写、小写和数字的长串（已被规则替换成占位的不会再出现）
const hasLongRandomRun = (text) => [...text.matchAll(/[A-Za-z0-9+/=_-]{24,}/g)].some(([m]) => looksRandom(m));

// 键名是敏感词、值又没有被替换成占位：值至少 6 位，且含数字或长度 16 位以上（避免把 key: id 这种普通说明扣掉）
function hasSensitiveKeyResidue(text) {
  const pairs = text.matchAll(/(?<![A-Za-z0-9_-])([A-Za-z0-9_-]+)\\*["']?\s*[:=]\s*("[^"]*"|'[^']*'|[^\s,;&}"']+)/g);
  for (const [, key, raw] of pairs) {
    const value = raw.replace(/^["']|["']$/g, '');
    if (value.startsWith('<') || value.length < 6 || !(/\d/.test(value) || value.length >= 16)) continue;
    const words = key.split(/[_-]|(?<=[a-z0-9])(?=[A-Z])/).map((w) => w.toLowerCase());
    if (words.some((w) => GATE_KEY_WORDS.has(w))) return true;
  }
  return false;
}

// 代码帧（"    at 函数 (文件:行:列)"）里常有 / 和数字，不参与长串和键名检查；但仍要过 URL 账号密码和私钥头
function checksFor(text, { frames }) {
  const found = [];
  if (hasUrlCredentials(text)) found.push('url-credentials');
  if (text.includes('-----BEGIN')) found.push('private-key-header');
  if (!frames) {
    if (hasLongRandomRun(text)) found.push('long-random-string');
    if (hasSensitiveKeyResidue(text)) found.push('sensitive-key-residue');
  }
  return found;
}

// 返回触发的检查类别（空数组表示没有可疑残留）。只含类别名，不含任何原文。
export function suspiciousChecks({ context, message, stack }) {
  const lines = String(stack ?? '').split('\n');
  const rest = lines.filter((l) => !FRAME_LINE.test(l)).join('\n');
  const frames = lines.filter((l) => FRAME_LINE.test(l)).join('\n');
  return [...new Set([...checksFor([context, message, rest].join('\n'), { frames: false }), ...checksFor(frames, { frames: true })])];
}

// 有可疑残留：错误消息换成固定占位，堆栈只保留自己没问题的代码帧，上下文去掉；没有就原样返回。
export function withholdIfSuspicious(rec) {
  const checks = suspiciousChecks(rec);
  if (checks.length === 0) return { ...rec, withheld: false, checks };
  const frames = String(rec.stack ?? '')
    .split('\n')
    .filter((l) => FRAME_LINE.test(l) && checksFor(l, { frames: true }).length === 0);
  return { context: '', message: WITHHELD_MESSAGE, stack: frames.join('\n'), truncated: rec.truncated, withheld: true, checks };
}
