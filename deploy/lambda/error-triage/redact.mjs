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

// ---------------------------------------------------------------- 词表（规则表和闸门共用）

// 组1：结尾匹配键（14 个），规则表按后缀匹配，闸门按单词或归一化结尾匹配
const SUFFIX_KEYS = ['password', 'passwd', 'passcode', 'secret', 'token', 'api_key', 'apikey', 'access_key', 'secret_key', 'private_key', 'credential', 'credentials', 'signature', 'authorization'];

// 组2：精确匹配键（19 个），规则表要求键名恰好等于此词，闸门按归一化整串等值匹配
const EXACT_KEYS = ['pass', 'pwd', 'pin', 'otp', 'sid', 'sign', 'session', 'session_id', 'aws_access_key_id', 'aws_secret_access_key', 'aws_session_token', 'app_private_key', 'alipay_public_key', 'app_auth_token', 'seller_id', 'buyer_id', 'buyer_logon_id', 'trade_no', 'app_id'];

// 组3：自然语言凭证词（消息正文里明文出现时用于匹配，规则表和闸门各自独立构造正则）
const NL_CRED_WORDS = ['api key', 'access key', 'secret key', 'private key', 'auth key', 'password', 'passwd', 'passcode', 'pwd', 'secret', 'token', 'credential', 'credentials', 'cookie', 'signature', 'session id'];

// 组4：闸门比规则表多认的词（auth、cookie、private 不在规则表的 33 个键里）
const GATE_EXTRA = new Set(['auth', 'cookie', 'private']);

// ---------------------------------------------------------------- 从词表构造规则表正则片段

// 组1：去掉 _ - 后相同的合并（api_key 和 apikey 归一），含 _ - 的转为 [_-]? 形式
const _sfxAlt = (() => {
  const norm = (k) => k.replace(/[_-]/g, '').toLowerCase();
  const seen = new Set();
  const parts = [];
  for (const k of SUFFIX_KEYS) {
    const n = norm(k);
    if (seen.has(n)) continue;
    seen.add(n);
    parts.push(/[_-]/.test(k) ? k.replace(/[_-]/g, '[_-]?') : k);
  }
  return parts.join('|');
})();

// 组2：session_id 特殊处理为 session[_-]?id（原始行为），其余保持字面量
const _exAlt = EXACT_KEYS.map((k) => (k === 'session_id' ? 'session[_-]?id' : k)).join('|');

const SENSITIVE_KEY = `(?<!${KEY_CHAR})${KEY_CHAR}*(?:${_sfxAlt})`;
const EXACT_KEY = `(?<!${KEY_CHAR})(?:${_exAlt})`;

// 组3：自然语言凭证规则 —— 凭证词大小写均可，填充词仅限小写（不用 i 标志，避免 [a-z] 匹配大写）
// 每个字母转为 [xX] 形式实现大小写无关，空格转为 [\s_-]? 允许 apikey/api_key/api-key/api key 四种写法
const _nlCIAlt = [...NL_CRED_WORDS]
  .sort((a, b) => b.length - a.length)
  .map((w) =>
    w
      .split('')
      .map((c) => (/[a-z]/.test(c) ? `[${c}${c.toUpperCase()}]` : c === ' ' ? '[\\s_-]?' : c))
      .join('')
  )
  .join('|');
// UUID 格式排除（大小写均排）：8-4-4-4-12 十六进制
const _nlUUID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
const _nlSep = `[\\s"'=:()]+`; // 凭证词、填充词、凭证串之间的分隔
const _nlFiller = '[a-z]{1,10}'; // 填充词：纯小写，最多 10 个字母（provided=8 通过，authentication=14 被拦）
// 凭证串：8+ 位字母数字和 + / _ -，同时有字母和数字，不是 UUID，不是 ISO 时间戳，前后不紧挨着同类字符；
// (?<!…) 确保只从串的开头匹配，保证线性耗时；ISO 排除用固定长度 lookahead，不引入新的无上限量词
const _nlToken = `(?<![A-Za-z0-9+/_-])(?!${_nlUUID})(?!\\d{4}-\\d{2}-\\d{2}[T ]\\d{2})(?!\\d{8}T\\d{6})(?=[A-Za-z0-9+/_-]*[A-Za-z])(?=[A-Za-z0-9+/_-]*[0-9])[A-Za-z0-9+/_-]{8,}(?![A-Za-z0-9+/_-])`;
// 整条规则：凭证词 + 分隔 + 0 到 2 个小写填充词（各自后跟分隔）+ 凭证串；只替换凭证串
const NL_CRED_RULE = new RegExp(
  `(?<![A-Za-z0-9_-])` +
  `((?:${_nlCIAlt})(?![A-Za-z0-9_-])${_nlSep}(?:${_nlFiller}${_nlSep}){0,2})` +
  _nlToken,
  'g'
);

// ---------------------------------------------------------------- 从词表派生闸门查找集

// 条件 a：组1 单词形式（无 _ -），闸门按词匹配
const _sfxWords = new Set(SUFFIX_KEYS.filter((k) => !/[_-]/.test(k)));
// 条件 b：组1 多词归一化结尾（有 _ -，去掉后），闸门按键名归一化结尾匹配
const _sfxMulti = SUFFIX_KEYS.filter((k) => /[_-]/.test(k)).map((k) => k.replace(/[_-]/g, '').toLowerCase());
// 条件 c：组2 归一化精确匹配集，整串等值（不做子串）
const _exNorm = new Set(EXACT_KEYS.map((k) => k.replace(/[_-]/g, '').toLowerCase()));

// ---- 闸门凭证词短语检查：逐段扫描（procedural scanner）----
// 仅共用 NL_CRED_WORDS 词表。所有逻辑独立于规则表，不引用任何 _nl* 变量或正则片段。

// 分隔字符：这些字符把文本分割成独立的 run（段）
function _scIsSep(c) {
  return c === ' ' || c === '\t' || c === '\n' || c === '\r' ||
         c === '"' || c === "'" || c === '=' || c === ':' ||
         c === '(' || c === ')';
}
// 令牌字符集：字母、数字、+ / _ -
function _scIsTokChar(c) {
  return (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') ||
         (c >= '0' && c <= '9') || c === '+' || c === '/' || c === '_' || c === '-';
}
// 把 run 归一化：转小写、去掉 _ 和 -（使 Api-Key / api_key / apikey / api key 均归一到 apikey）
function _scNorm(s) {
  let r = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '_' || c === '-') continue;
    r += (c >= 'A' && c <= 'Z') ? String.fromCharCode(c.charCodeAt(0) + 32) : c;
  }
  return r;
}
// 把文本按分隔字符切成 run 数组（O(n)，每个字符只访问一次）
function _scRuns(text) {
  const runs = [];
  let i = 0;
  while (i < text.length) {
    if (_scIsSep(text[i])) { i++; continue; }
    let j = i;
    while (j < text.length && !_scIsSep(text[j])) j++;
    runs.push(text.slice(i, j));
    i = j;
  }
  return runs;
}
// 从 run 里提取令牌字符核心（剥去两端的非令牌字符，如句点）
function _scExtract(run) {
  let lo = 0;
  while (lo < run.length && !_scIsTokChar(run[lo])) lo++;
  let hi = run.length;
  while (hi > lo && !_scIsTokChar(run[hi - 1])) hi--;
  return run.slice(lo, hi);
}
// 判断字符串是否是全十六进制（大小写均可）
function _scIsHex(s) {
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (!((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F'))) return false;
  }
  return s.length > 0;
}
// 判断是否是 UUID（8-4-4-4-12 十六进制，大小写均可）
function _scIsUUID(s) {
  if (s.length !== 36) return false;
  const p = s.split('-');
  return p.length === 5 &&
    p[0].length === 8 && p[1].length === 4 && p[2].length === 4 &&
    p[3].length === 4 && p[4].length === 12 &&
    p.every(_scIsHex);
}
// 判断是否以 ISO 8601 日期时间前缀开头（逐字符检查，不用正则）
// 扩展格式：YYYY-MM-DDTHH（至少 13 字符）或 YYYY-MM-DD HH
// 基本格式：YYYYMMDDTHHMMSS（至少 15 字符）
function _scIsISOPrefix(s) {
  const d = (c) => c >= '0' && c <= '9';
  if (s.length >= 13 &&
      d(s[0]) && d(s[1]) && d(s[2]) && d(s[3]) && s[4] === '-' &&
      d(s[5]) && d(s[6]) && s[7] === '-' &&
      d(s[8]) && d(s[9]) && (s[10] === 'T' || s[10] === ' ') &&
      d(s[11]) && d(s[12])) return true;
  if (s.length >= 15 &&
      d(s[0]) && d(s[1]) && d(s[2]) && d(s[3]) &&
      d(s[4]) && d(s[5]) && d(s[6]) && d(s[7]) && s[8] === 'T' &&
      d(s[9]) && d(s[10]) && d(s[11]) && d(s[12]) && d(s[13]) && d(s[14])) return true;
  return false;
}
// 判断一个 run 是否是凭证形状的令牌：8+ 位令牌字符，同时含字母和数字，非 UUID，非 ISO 时间戳
function _scIsCredToken(run) {
  const tok = _scExtract(run);
  if (tok.length < 8) return false;
  // 令牌内部必须全是令牌字符（同时收集字母/数字标志）；含 . 的 URL 路径等直接排除
  let hasL = false, hasD = false;
  for (let i = 0; i < tok.length; i++) {
    const c = tok[i];
    if (!_scIsTokChar(c)) return false;
    if ((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z')) hasL = true;
    else if (c >= '0' && c <= '9') hasD = true;
  }
  if (!hasL || !hasD) return false;
  if (_scIsUUID(tok)) return false;
  if (_scIsISOPrefix(tok)) return false;
  return true;
}
// 判断 run 是否是合法的填充词（纯小写 a–z，1–10 字符）
function _scIsFiller(run) {
  if (run.length < 1 || run.length > 10) return false;
  for (let i = 0; i < run.length; i++) {
    if (run[i] < 'a' || run[i] > 'z') return false;
  }
  return true;
}
// 从 NL_CRED_WORDS 预计算凭证词匹配集（单词和双词各一组）
const _scSingle = new Set();   // 归一化的单词凭证词
const _scTwo = [];              // [[归一n1, 归一n2, 归一n1+n2], ...]
for (const w of NL_CRED_WORDS) {
  if (!w.includes(' ')) {
    _scSingle.add(w);           // 原词已是小写无分隔，归一化后不变
  } else {
    const sp = w.indexOf(' ');
    const n1 = w.slice(0, sp);
    const n2 = w.slice(sp + 1);
    _scTwo.push([n1, n2, n1 + n2]);
  }
}
// 主扫描函数：在 runs 数组里查找"凭证词 → (≤2 填充词) → 凭证令牌"的模式（O(n)）
function hasCredentialPhraseResidue(text) {
  const runs = _scRuns(text);
  for (let i = 0; i < runs.length; i++) {
    const n = _scNorm(runs[i]);
    // 判断 runs[i] 是否是凭证词，记下凭证词消耗的末尾 index
    let credEnd = -1;
    if (_scSingle.has(n)) {
      credEnd = i;
    } else {
      for (const [n1, n2, joined] of _scTwo) {
        if (n === joined) { credEnd = i; break; }                         // api_key、api-key、APIKEY
        if (n === n1 && i + 1 < runs.length && _scNorm(runs[i + 1]) === n2) {
          credEnd = i + 1; break;                                          // "api key"（两个独立 run）
        }
      }
    }
    if (credEnd === -1) continue;
    // 凭证词之后：最多跳过 2 个填充词，遇到凭证令牌就触发
    let fillers = 0;
    let pos = credEnd + 1;
    while (pos < runs.length) {
      if (_scIsCredToken(runs[pos])) return true;
      if (fillers < 2 && _scIsFiller(runs[pos])) { fillers++; pos++; continue; }
      break;
    }
  }
  return false;
}

// 键和值之间的分隔（允许键后面带引号、被转义过的引号），以及值本身（带引号的整体，或不带引号的一个词）
const KEY_SEP = String.raw`(\\*["']?\s*[:=]\s*)`;
const VALUE = String.raw`(\\*"[^"\\]*\\*"|\\*'[^'\\]*\\*'|[^\s,;&}"'\\]+)`;

// 40 位（AWS 秘密访问密钥）或 64 位以上（会话令牌、支付宝 RSA2 签名、没有头尾的 PEM 正文）的 base64 串，同时有大写、小写和数字才算
const looksRandom = (m) => /[A-Z]/.test(m) && /[a-z]/.test(m) && /\d/.test(m);
const LOCAL = '[\\p{L}\\p{N}._%+-]';

// 顺序有意义：先去掉最大块、最确定的内容（私钥、查询参数、令牌），再处理键值对，最后才是按形状猜的长串和数字。
const RULES = [
  // 没有结束标记（日志被截断、格式不对）时一直替换到末尾：宁可多删，也不能让整段私钥或参数原样留下；同时保证线性耗时
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, '<private-key>'],
  [/PARAMETERS:[ \t]*\[[^\n]*/g, 'PARAMETERS: <redacted>'],
  // 打印错误对象得到的参数列表分成几行、键名是小写的。值里可以有任意括号，不配对，一直删到末尾
  [/(?<![A-Za-z])(parameters)(\\*["']?[ \t]*[:=][ \t]*)[\[{][\s\S]*/gi, '$1$2<redacted>'],
  // 数据库原话里引用的值
  [/(invalid input (?:syntax|value) for [^:\n]{1,80}: )"[^\n]*/g, '$1"<redacted>"'],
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
  [NL_CRED_RULE, '$1<redacted>'],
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
  // 用户编号：user=3、用户 3、userId: "3"、user_id = '3'、数据库报错的 (user_id)=(3)。隐私政策写着公开 Issue 不含用户编号。
  // 放在最后，不影响前面的规则；订单、反馈、任务编号不动
  [/(?<![A-Za-z])((?:user(?:[_ ]?id)?\)?|用户(?:编号| ?ID)?)(?:\\*["'])?\s*(?:[:=：]\s*)?(?:\(|\\*["'])?)\d+(?![A-Za-z0-9_-]|\.\d)/gi, '$1<n>'],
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

const hasUrlCredentials = (text) => /\b[a-z][a-z0-9+.-]*:\/\/[^/\s@:]*:[^/\s]*@/i.test(text);

// 24 位以上、字符取自字母数字和 + / = _ -，且同时有大写、小写和数字的长串（已被规则替换成占位的不会再出现）
const hasLongRandomRun = (text) => [...text.matchAll(/[A-Za-z0-9+/=_-]{24,}/g)].some(([m]) => looksRandom(m));

// 键名是敏感词、值又没有被替换成占位：值至少 6 位，且含数字或长度 16 位以上（避免把 key: id 这种普通说明扣掉）
function hasSensitiveKeyResidue(text) {
  const pairs = text.matchAll(/(?<![A-Za-z0-9_-])([A-Za-z0-9_-]+)\\*["']?\s*[:=]\s*("[^"]*"|'[^']*'|[^\s,;&}"']+)/g);
  for (const [, key, raw] of pairs) {
    const value = raw.replace(/^["']|["']$/g, '');
    if (value.startsWith('<') || value.length < 6 || !(/\d/.test(value) || value.length >= 16)) continue;
    const kNorm = key.toLowerCase().replace(/[_-]/g, '');
    const words = key.split(/[_-]|(?<=[a-z0-9])(?=[A-Z])/).map((w) => w.toLowerCase());
    // (a) 单词在组1单词集
    if (words.some((w) => _sfxWords.has(w))) return true;
    // (b) 键名归一化后以组1多词结尾
    if (_sfxMulti.some((s) => kNorm.endsWith(s))) return true;
    // (c) 键名归一化后整串等于组2（整串等值，不做子串）
    if (_exNorm.has(kNorm)) return true;
    // (d) 单词在组4
    if (words.some((w) => GATE_EXTRA.has(w))) return true;
  }
  return false;
}

// 脱敏之后仍像带着数据库参数或驱动错误对象：认不出的写法，整段扣留
const PARAMETER_DUMP = [
  /\bdriverError\b/,
  /(?<![A-Za-z_])param(?:eter)?s?(?![A-Za-z_])[^\n[({<]{0,20}[[({]/i,
  /(?<![A-Za-z_])param(?:eter)?s?\\*["']?[ \t]*[:=][ \t]*\\*["']/i,
];

// 代码帧（"    at 函数 (文件:行:列)"）里常有 / 和数字，不参与长串和键名检查；但仍要过 URL 账号密码和私钥头
function checksFor(text, { frames }) {
  const found = [];
  if (hasUrlCredentials(text)) found.push('url-credentials');
  if (text.includes('-----BEGIN')) found.push('private-key-header');
  if (!frames) {
    if (hasLongRandomRun(text)) found.push('long-random-string');
    if (hasSensitiveKeyResidue(text)) found.push('sensitive-key-residue');
    if (hasCredentialPhraseResidue(text)) found.push('credential-phrase-residue');
    if (PARAMETER_DUMP.some((p) => p.test(text))) found.push('parameter-dump');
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
