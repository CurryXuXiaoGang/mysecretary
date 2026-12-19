# 博客服务器受信访客 IP 通道 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 带有效服务密钥的博客服务器请求，在登录、注册、发验证码、重置密码接口上按访客 IP 限流；没带有效密钥的请求和今天完全一样。

**Architecture:** 新增一个只依赖 Node 内置模块和 `@nestjs/throttler` 的小模块（解析配置、校验密钥、解析访客 IP）；`AuthModule` 的限流选项从静态常量改成按配置构造的函数，里面有两个命名限流器：`default`（每访客或每连接 IP 10 次/分钟）和 `service`（带有效密钥的请求合计 60 次/分钟，没带有效密钥时跳过）。不动 `trust proxy`、`req.ip`、CloudFormation、IAM 和容器入口脚本。

**Tech Stack:** NestJS 12、`@nestjs/throttler` 6.8、vitest 4 + supertest、Node 内置 `crypto` / `net` / `http`。

**Spec:** `openspec/changes/blog-trusted-client-ip/specs/auth/trusted-client-ip/spec.md`（要满足的行为）、`design.md`（决策和原因）、`proposal.md`（范围和不做什么）。执行前三份都要读。

## Global Constraints

- 请求头名：`X-Service-Key`（密钥）、`X-Trusted-Client-IP`（访客 IP，单个 IPv4 或 IPv6）。
- 配置键：`auth.trusted_client_ip_keys`，字符串列表，每个至少 32 个字符；不写或空列表 = 功能关闭；写错（不是列表、某项不是字符串、太短）后端启动失败。
- 限额：窗口 60 秒（`ttl: 60_000`）；每个访客 IP 或连接来源 IP 10 次；所有带有效密钥的请求合计 60 次；四个接口（登录、注册、发验证码、重置密码）共用一份额度；`refresh`、`logout` 不限流也不计入总上限。
- 限流器名 `default` 和 `service`（`default` 排在前面）；计数键 `auth:<限流器名>:<tracker>`；访客的 tracker 带 `visitor:` 前缀；`service` 的 tracker 固定为 `service`。
- IPv6 按 /64 归并，IPv4 映射地址按 IPv4 算（用 `@nestjs/throttler` 导出的 `normalizeIp`，它不校验输入，合法性要先用 `net.isIP` 判断）。
- 密钥比较：双方先取 SHA-256，再对每个配置的密钥都做 `timingSafeEqual`，不提前退出。
- 报错和日志里不出现服务密钥内容，也不出现访客 IP；启动时只记一行「受信访客 IP 通道：已开启，N 个密钥」或「受信访客 IP 通道：未开启」。
- 密钥缺失、错误或 `X-Service-Key` 重复：忽略两个头，不返回 401。密钥有效但访客 IP 缺失、不合法、含多个地址或头重复：回退到连接来源 IP，不返回 400，仍计入总上限。
- 不新增 npm 依赖；不改 `trust proxy`、`deploy/cfn/`、`deploy/docker/entrypoint.js`、数据库、前端。
- 测试里的假密钥用有含义的字符串（如 `test-service-key-0123456789abcdefXYZ`），不用 64 位十六进制，不写任何真实密钥；示例配置里的占位符短于 32 个字符。
- 所有文档和提交信息用中文；测试用例标题用英文（与现有测试一致）。
- 后端命令都在 `backend/` 下执行，Node 24。

---

## 与 tasks.md 的对应

计划里的任务编号和 `tasks.md` 完全一致；每完成一个任务，在 `tasks.md` 里把对应的 `- [ ]` 改成 `- [x]`。

| tasks.md | 本计划 | 对应的规格要求 |
|---|---|---|
| 1.1 | Task 1.1 配置解析 | 服务密钥由配置提供（关闭、格式错误、太短） |
| 1.2 | Task 1.2 解析器 | 服务密钥由配置提供（轮换）；密钥有效时按访客 IP 限流（IP 归并）；回退 |
| 2.1 | Task 2.1 限流选项改成函数 | 不改变任何行为 |
| 2.2 | Task 2.2 按访客 IP 限流 | 按访客 IP 限流；没带有效密钥时和今天一样；回退；访客额度与直连额度互不影响 |
| 2.3 | Task 2.3 总上限 | 总上限；不限流的接口保持不限流 |
| 2.4 | Task 2.4 启动检查和不外泄 | 配置写错时启动失败；密钥和访客 IP 不外泄 |
| 3.1–3.4 | Task 3.1–3.4 | 配置模板、文档、入口脚本透传 |
| 4.1–4.3 | Task 4.1–4.3 | 整体验证 |

## 准备（一次性，不在 tasks.md 里）

这个工作区没有 `node_modules`。

- [ ] **装依赖并确认基线是绿的**

```bash
cd backend && npm ci --legacy-peer-deps
npx vitest run src/auth/auth.controller.spec.ts
```

Expected: 安装成功（`npm ci` 失败就改用 `npm install --legacy-peer-deps`）；`auth.controller.spec.ts` 全部通过。基线不绿就先停下来报告，不要往下做。

## File Structure

| 文件 | 动作 | 职责 |
|---|---|---|
| `backend/src/auth/trusted-client-ip.ts` | 新建 | 配置解析 `parseTrustedClientIpKeys`；`TrustedClientIpResolver`（`hasValidKey`、`visitorTracker`）。纯逻辑，不依赖 Nest |
| `backend/src/auth/trusted-client-ip.spec.ts` | 新建 | 上述两者的单元测试 |
| `backend/src/auth/auth.throttle.ts` | 改 | `buildAuthThrottleOptions(resolver)`（两个限流器）、`createAuthThrottleOptions(configService)`（读配置、记启动日志） |
| `backend/src/auth/auth.throttle.spec.ts` | 新建 | 限流选项的形状、启动检查、启动日志 |
| `backend/src/auth/auth.module.ts` | 改 | `ThrottlerModule.forRootAsync` |
| `backend/src/auth/auth.controller.ts` | 改 | `refresh`、`logout` 两个限流器都跳过 |
| `backend/src/auth/auth.controller.spec.ts` | 改 | 原有用例改用新函数；新增带密钥的 HTTP 集成测试 |
| `backend/src/app.setup.ts` | 改 | 只改 `trust proxy` 上方的注释 |
| `backend/config.example.yaml`、`deploy/secrets.example.yaml` | 改 | 注释掉的配置示例 |
| `docs/configuration.md`、`docs/architecture.md`、`deploy/README.md`、`openspec/config.yaml` | 改 | 文档 |
| `deploy/docker/entrypoint.test.js` | 改 | 确认入口脚本原样带过这个配置键 |

---

### Task 1.1: 配置解析

**Files:**
- Create: `backend/src/auth/trusted-client-ip.ts`
- Test: `backend/src/auth/trusted-client-ip.spec.ts`

**Interfaces:**
- Produces:
  - `export const TRUSTED_CLIENT_IP_KEYS_CONFIG = 'auth.trusted_client_ip_keys'`
  - `export function parseTrustedClientIpKeys(raw: unknown): string[]`：`undefined` / `null` / `[]` 返回 `[]`；不是数组、某项不是字符串、某项短于 32 个字符时抛 `Error`，信息只含配置键、第几项（从 1 数）、原因和值的类型名，不含值。

- [ ] **Step 1: 写失败的测试**

新建 `backend/src/auth/trusted-client-ip.spec.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { parseTrustedClientIpKeys } from './trusted-client-ip';

const KEY_A = 'test-service-key-0123456789abcdefXYZ';

const errorMessage = (raw: unknown): string => {
  try {
    parseTrustedClientIpKeys(raw);
  } catch (err) {
    return (err as Error).message;
  }
  throw new Error('expected parseTrustedClientIpKeys to throw');
};

describe('parseTrustedClientIpKeys', () => {
  it.each([[undefined], [null], [[]]])('treats %j as "feature off" and returns no keys', (raw) => {
    expect(parseTrustedClientIpKeys(raw)).toEqual([]);
  });

  it('returns the configured keys in order', () => {
    expect(parseTrustedClientIpKeys([KEY_A, `${KEY_A}-next`])).toEqual([KEY_A, `${KEY_A}-next`]);
  });

  it.each([
    ['a single string', KEY_A, '字符串'],
    ['a number', 1234567890123456789012345678901234, '数字'],
    ['a boolean', true, '布尔值'],
    ['a mapping', { key: KEY_A }, '键值对'],
  ])('rejects %s instead of a list, naming the setting and the type but not the value', (_label, raw, typeName) => {
    const message = errorMessage(raw);
    expect(message).toContain('auth.trusted_client_ip_keys');
    expect(message).toContain('必须是字符串列表');
    expect(message).toContain(typeName);
    expect(message).not.toContain(KEY_A);
    expect(message).not.toContain('1234567890');
  });

  it('names the position and the problem of a bad item without echoing it', () => {
    const tooShort = errorMessage([KEY_A, 'too-short-secret']);
    expect(tooShort).toContain('auth.trusted_client_ip_keys 第 2 项太短');
    expect(tooShort).toContain('至少 32 个字符');
    expect(tooShort).not.toContain('too-short-secret');
    expect(tooShort).not.toContain(KEY_A);

    expect(errorMessage([''])).toContain('第 1 项太短');

    const notString = errorMessage([KEY_A, 987654321]);
    expect(notString).toContain('第 2 项不是字符串，而是数字');
    expect(notString).not.toContain('987654321');

    expect(errorMessage([KEY_A, null])).toContain('第 2 项不是字符串，而是空值');
  });
});
```

- [ ] **Step 2: 跑测试，确认失败**

Run: `cd backend && npx vitest run src/auth/trusted-client-ip.spec.ts`
Expected: FAIL，原因是 `./trusted-client-ip` 不存在（Failed to resolve import）。

- [ ] **Step 3: 写最小实现**

新建 `backend/src/auth/trusted-client-ip.ts`：

```ts
export const TRUSTED_CLIENT_IP_KEYS_CONFIG = 'auth.trusted_client_ip_keys';
const MIN_KEY_LENGTH = 32;

function describeType(value: unknown): string {
  if (Array.isArray(value)) return '列表';
  if (typeof value === 'string') return '字符串';
  if (typeof value === 'number') return '数字';
  if (typeof value === 'boolean') return '布尔值';
  if (value !== null && typeof value === 'object') return '键值对';
  return '空值';
}

// 报错只写位置和原因，不写值：错误日志会被分诊 Lambda 开成公开仓库里的 Issue
export function parseTrustedClientIpKeys(raw: unknown): string[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    throw new Error(`${TRUSTED_CLIENT_IP_KEYS_CONFIG} 必须是字符串列表，现在是${describeType(raw)}`);
  }
  raw.forEach((item, index) => {
    const position = `${TRUSTED_CLIENT_IP_KEYS_CONFIG} 第 ${index + 1} 项`;
    if (typeof item !== 'string') throw new Error(`${position}不是字符串，而是${describeType(item)}`);
    if (item.length < MIN_KEY_LENGTH) throw new Error(`${position}太短，至少 ${MIN_KEY_LENGTH} 个字符`);
  });
  return raw;
}
```

- [ ] **Step 4: 跑测试，确认通过**

Run: `cd backend && npx vitest run src/auth/trusted-client-ip.spec.ts`
Expected: PASS（全部用例）。

- [ ] **Step 5: 提交**

```bash
git add backend/src/auth/trusted-client-ip.ts backend/src/auth/trusted-client-ip.spec.ts
git commit -m "受信访客 IP：解析服务密钥配置，写错时报错但不带密钥内容"
```

在 `tasks.md` 把 1.1 标为 `[x]`（和下一个任务的改动一起提交即可）。

---

### Task 1.2: 密钥校验和访客 IP 解析器

**Files:**
- Modify: `backend/src/auth/trusted-client-ip.ts`（整个文件替换为下面的内容）
- Modify: `backend/src/auth/trusted-client-ip.spec.ts`（改文件头，末尾追加两个 describe）

**Interfaces:**
- Consumes: Task 1.1 的 `TRUSTED_CLIENT_IP_KEYS_CONFIG`、`parseTrustedClientIpKeys`。
- Produces:
  - `class TrustedClientIpResolver`，`constructor(keys: string[])`
  - `hasValidKey(req: { headers: IncomingHttpHeaders }): boolean`
  - `visitorTracker(req: { headers: IncomingHttpHeaders }): string | null`：密钥有效且 `x-trusted-client-ip` 是单个合法 IP 时返回 `visitor:<归并后的 IP>`，否则 `null`。

- [ ] **Step 1: 写失败的测试**

把 `trusted-client-ip.spec.ts` 开头的两行 import 替换为下面这段（`vi.mock` 会被提升到文件最前面，对整个文件生效）：

```ts
import { describe, it, expect, vi } from 'vitest';
import { timingSafeEqual } from 'crypto';
import { parseTrustedClientIpKeys, TrustedClientIpResolver } from './trusted-client-ip';

// 包一层只为了数调用次数，比较本身仍是真的 timingSafeEqual
vi.mock('crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('crypto')>();
  return { ...actual, timingSafeEqual: vi.fn(actual.timingSafeEqual) };
});
```

在 `const KEY_A = ...` 下面加一行：

```ts
const KEY_B = 'other-service-key-0123456789abcdefXYZ';
const requestWith = (headers: Record<string, string | string[]>) => ({ headers });
```

文件末尾追加：

```ts
describe('TrustedClientIpResolver.hasValidKey', () => {
  const resolver = new TrustedClientIpResolver([KEY_A]);

  it('accepts the configured key', () => {
    expect(resolver.hasValidKey(requestWith({ 'x-service-key': KEY_A }))).toBe(true);
  });

  it.each([
    ['missing', {}],
    ['wrong', { 'x-service-key': 'not-the-service-key-0123456789abcdef' }],
    ['empty', { 'x-service-key': '' }],
    ['a prefix of the key', { 'x-service-key': KEY_A.slice(0, 20) }],
    ['repeated as two header lines', { 'x-service-key': [KEY_A, KEY_A] }],
    ['repeated and joined by a comma', { 'x-service-key': `${KEY_A}, ${KEY_A}` }],
  ])('rejects a key that is %s', (_label, headers) => {
    expect(resolver.hasValidKey(requestWith(headers))).toBe(false);
  });

  it('is always false when no key is configured', () => {
    expect(new TrustedClientIpResolver([]).hasValidKey(requestWith({ 'x-service-key': KEY_A }))).toBe(false);
  });

  it('accepts either key during a rotation, and the old key stops working once it is removed', () => {
    const rotating = new TrustedClientIpResolver([KEY_A, KEY_B]);
    expect(rotating.hasValidKey(requestWith({ 'x-service-key': KEY_A }))).toBe(true);
    expect(rotating.hasValidKey(requestWith({ 'x-service-key': KEY_B }))).toBe(true);

    const afterRotation = new TrustedClientIpResolver([KEY_B]);
    expect(afterRotation.hasValidKey(requestWith({ 'x-service-key': KEY_A }))).toBe(false);
  });

  it('compares against every configured key even when the first one matches', () => {
    vi.mocked(timingSafeEqual).mockClear();
    const both = new TrustedClientIpResolver([KEY_A, KEY_B]);
    expect(both.hasValidKey(requestWith({ 'x-service-key': KEY_A }))).toBe(true);
    expect(timingSafeEqual).toHaveBeenCalledTimes(2);
  });
});

describe('TrustedClientIpResolver.visitorTracker', () => {
  const resolver = new TrustedClientIpResolver([KEY_A]);
  const withVisitor = (visitor: string | string[] | undefined, key: string | null = KEY_A) =>
    requestWith({
      ...(key ? { 'x-service-key': key } : {}),
      ...(visitor === undefined ? {} : { 'x-trusted-client-ip': visitor }),
    });

  it.each([
    ['203.0.113.7', 'visitor:203.0.113.7'],
    ['::ffff:203.0.113.7', 'visitor:203.0.113.7'],
    ['2001:db8:1:2::1', 'visitor:2001:db8:1:2::/64'],
    ['2001:DB8:1:2:aaaa:bbbb:cccc:dddd', 'visitor:2001:db8:1:2::/64'],
  ])('uses %s as the visitor and groups it as %s', (ip, expected) => {
    expect(resolver.visitorTracker(withVisitor(ip))).toBe(expected);
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['not an address', 'unknown'],
    ['a list of addresses', '203.0.113.7, 10.0.0.1'],
    ['sent as two header lines', ['203.0.113.7', '203.0.113.7']],
  ])('returns null when the visitor IP is %s, so the caller falls back to the connection IP', (_label, visitor) => {
    expect(resolver.visitorTracker(withVisitor(visitor))).toBeNull();
  });

  it('ignores a valid-looking visitor IP when the key is missing or wrong', () => {
    expect(resolver.visitorTracker(withVisitor('203.0.113.7', null))).toBeNull();
    expect(resolver.visitorTracker(withVisitor('203.0.113.7', 'not-the-service-key-0123456789abcdef'))).toBeNull();
  });
});
```

- [ ] **Step 2: 跑测试，确认失败**

Run: `cd backend && npx vitest run src/auth/trusted-client-ip.spec.ts`
Expected: 1.1 的用例仍通过；新增的两个 describe 全部 FAIL，原因是 `TrustedClientIpResolver is not a constructor`。

- [ ] **Step 3: 写实现**

把 `backend/src/auth/trusted-client-ip.ts` 整个替换为：

```ts
import { createHash, timingSafeEqual } from 'crypto';
import type { IncomingHttpHeaders } from 'http';
import { isIP } from 'net';
import { normalizeIp } from '@nestjs/throttler';

export const TRUSTED_CLIENT_IP_KEYS_CONFIG = 'auth.trusted_client_ip_keys';
const MIN_KEY_LENGTH = 32;
const KEY_HEADER = 'x-service-key';
const CLIENT_IP_HEADER = 'x-trusted-client-ip';

type HeaderCarrier = { headers: IncomingHttpHeaders };

function describeType(value: unknown): string {
  if (Array.isArray(value)) return '列表';
  if (typeof value === 'string') return '字符串';
  if (typeof value === 'number') return '数字';
  if (typeof value === 'boolean') return '布尔值';
  if (value !== null && typeof value === 'object') return '键值对';
  return '空值';
}

// 报错只写位置和原因，不写值：错误日志会被分诊 Lambda 开成公开仓库里的 Issue
export function parseTrustedClientIpKeys(raw: unknown): string[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    throw new Error(`${TRUSTED_CLIENT_IP_KEYS_CONFIG} 必须是字符串列表，现在是${describeType(raw)}`);
  }
  raw.forEach((item, index) => {
    const position = `${TRUSTED_CLIENT_IP_KEYS_CONFIG} 第 ${index + 1} 项`;
    if (typeof item !== 'string') throw new Error(`${position}不是字符串，而是${describeType(item)}`);
    if (item.length < MIN_KEY_LENGTH) throw new Error(`${position}太短，至少 ${MIN_KEY_LENGTH} 个字符`);
  });
  return raw;
}

const sha256 = (value: string): Buffer => createHash('sha256').update(value).digest();

export class TrustedClientIpResolver {
  private readonly keyDigests: Buffer[];

  constructor(keys: string[]) {
    this.keyDigests = keys.map(sha256);
  }

  // 先取摘要再比：两边长度固定，耗时不随密钥内容或长度变化；每个密钥都比，不提前退出
  hasValidKey(req: HeaderCarrier): boolean {
    const provided = req.headers[KEY_HEADER];
    if (this.keyDigests.length === 0 || typeof provided !== 'string') return false;
    const digest = sha256(provided);
    let matched = false;
    for (const known of this.keyDigests) {
      if (timingSafeEqual(digest, known)) matched = true;
    }
    return matched;
  }

  // 返回 null 表示这个请求不走访客通道，调用方回退到连接来源 IP
  visitorTracker(req: HeaderCarrier): string | null {
    if (!this.hasValidKey(req)) return null;
    const ip = req.headers[CLIENT_IP_HEADER];
    if (typeof ip !== 'string' || isIP(ip) === 0) return null;
    return `visitor:${normalizeIp(ip)}`;
  }
}
```

- [ ] **Step 4: 跑测试，确认通过**

Run: `cd backend && npx vitest run src/auth/trusted-client-ip.spec.ts`
Expected: PASS（全部用例）。

- [ ] **Step 5: 提交**

```bash
git add backend/src/auth/trusted-client-ip.ts backend/src/auth/trusted-client-ip.spec.ts openspec/changes/blog-trusted-client-ip/tasks.md
git commit -m "受信访客 IP：校验服务密钥（常量时间比较）并解析访客 IP"
```

---

### Task 2.1: 限流选项改成函数（不改变行为）

**Files:**
- Modify: `backend/src/auth/auth.throttle.ts`
- Modify: `backend/src/auth/auth.module.ts`
- Modify: `backend/src/auth/auth.controller.spec.ts:5-9,37`

**Interfaces:**
- Produces: `export function buildAuthThrottleOptions(): ThrottlerModuleOptions`（本任务无参数，Task 2.2 加参数）。`AUTH_THROTTLE_OPTIONS` 被删除。

- [ ] **Step 1: 先改测试**

`backend/src/auth/auth.controller.spec.ts`：

```ts
// 第 9 行
import { buildAuthThrottleOptions } from './auth.throttle';
```

```ts
// 第 37 行
      imports: [ThrottlerModule.forRoot(buildAuthThrottleOptions())],
```

- [ ] **Step 2: 跑测试，确认失败**

Run: `cd backend && npx vitest run src/auth/auth.controller.spec.ts`
Expected: FAIL（`buildAuthThrottleOptions is not a function`）。

- [ ] **Step 3: 改实现**

`backend/src/auth/auth.throttle.ts` 整个替换为：

```ts
import { ThrottlerModuleOptions } from '@nestjs/throttler';

// 每个 IP 每分钟 10 次（ttl 毫秒），登录 / 注册 / 发码 / 重置密码共用同一个额度，
// 而不是默认的"每个接口各算各的"。
export function buildAuthThrottleOptions(): ThrottlerModuleOptions {
  return {
    throttlers: [{ ttl: 60_000, limit: 10 }],
    generateKey: (_context, tracker, throttlerName) => `auth:${throttlerName}:${tracker}`,
  };
}
```

`backend/src/auth/auth.module.ts`：把

```ts
import { AUTH_THROTTLE_OPTIONS } from './auth.throttle';
```

换成

```ts
import { buildAuthThrottleOptions } from './auth.throttle';
```

把

```ts
    ThrottlerModule.forRoot(AUTH_THROTTLE_OPTIONS),
```

换成

```ts
    ThrottlerModule.forRootAsync({ useFactory: () => buildAuthThrottleOptions() }),
```

- [ ] **Step 4: 跑测试，确认通过**

Run: `cd backend && npx vitest run src/auth/auth.controller.spec.ts`
Expected: PASS，原有用例（限流、`X-Forwarded-For`、`refresh` / `logout` 不限流、其他控制器不限流）一个不少。

Run: `grep -rn AUTH_THROTTLE_OPTIONS backend/src backend/test`
Expected: 没有输出（退出码 1）。

- [ ] **Step 5: 提交**

```bash
git add backend/src/auth/auth.throttle.ts backend/src/auth/auth.module.ts backend/src/auth/auth.controller.spec.ts openspec/changes/blog-trusted-client-ip/tasks.md
git commit -m "限流选项改成函数，为按配置接入服务密钥做准备（行为不变）"
```

---

### Task 2.2: 带有效密钥时按访客 IP 限流

**Files:**
- Modify: `backend/src/auth/auth.throttle.ts`
- Modify: `backend/src/auth/auth.module.ts`
- Modify: `backend/src/auth/auth.controller.spec.ts`

**Interfaces:**
- Consumes: Task 1.2 的 `TrustedClientIpResolver`（`visitorTracker`）、Task 1.1 的 `parseTrustedClientIpKeys`、`TRUSTED_CLIENT_IP_KEYS_CONFIG`。
- Produces:
  - `buildAuthThrottleOptions(resolver: TrustedClientIpResolver): ThrottlerModuleOptions`
  - 测试文件里的共享辅助（Task 2.3、2.4 继续用）：`SERVICE_KEY`、`credentials`、`asVisitor(ip, connection?)`、`postLogin(baseUrl, headers)`、`rawLogin(baseUrl, headers)`、`startApp(keys, logger?)`（返回 `{ app, baseUrl }`，每次新建应用，计数从零开始）。

- [ ] **Step 1: 写失败的测试**

改 `backend/src/auth/auth.controller.spec.ts`。

文件头 import 改成：

```ts
import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from 'vitest';
import http from 'http';
import { Controller, Get } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { setupApp } from '../app.setup';
import { AuthController } from './auth.controller';
import { buildAuthThrottleOptions } from './auth.throttle';
import { AuthService } from './auth.service';
import { TrustedClientIpResolver } from './trusted-client-ip';
```

把原来写在第一个 `describe` 里面的 `fakeUser` 和 `authService` 剪出来，放到 `vi.setConfig(...)` 之后、`PingController` 之前（让后面新的 describe 共用）：

```ts
const fakeUser = { id: '7', nickname: 'alice', passwordHash: 'SECRET-HASH', email: 'alice@example.com' };
const authService = {
  sendCode: vi.fn().mockResolvedValue({ resendAfterSeconds: 60 }),
  register: vi.fn().mockResolvedValue({ accessToken: 'a', refreshToken: 'r', user: fakeUser, isNew: true }),
  login: vi.fn().mockResolvedValue({ accessToken: 'a', refreshToken: 'r', user: fakeUser, isNew: false }),
  resetPassword: vi.fn().mockResolvedValue(undefined),
  refreshTokens: vi.fn().mockResolvedValue({ accessToken: 'a2', refreshToken: 'r2' }),
};
```

第一个 `describe` 里 `ThrottlerModule.forRoot(buildAuthThrottleOptions())` 改成：

```ts
      imports: [ThrottlerModule.forRoot(buildAuthThrottleOptions(new TrustedClientIpResolver([])))],
```

文件末尾追加共享辅助和新的 describe：

```ts
const SERVICE_KEY = 'test-service-key-0123456789abcdefXYZ';
const credentials = { email: 'a@example.com', password: 'Passw0rd1' };

const asVisitor = (ip: string, connection = '10.9.9.9') => ({
  'X-Forwarded-For': connection,
  'X-Service-Key': SERVICE_KEY,
  'X-Trusted-Client-IP': ip,
});

const postLogin = (baseUrl: string, headers: Record<string, string>) =>
  request(baseUrl).post('/api/auth/login').set(headers).send(credentials);

// supertest 合并不了同名头；要测「同一个头发两行」只能用原生 http
function rawLogin(baseUrl: string, headers: http.OutgoingHttpHeaders): Promise<number> {
  const body = JSON.stringify(credentials);
  const { hostname, port } = new URL(baseUrl);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: hostname.replace(/^\[|\]$/g, ''),
        port,
        path: '/api/auth/login',
        method: 'POST',
        headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), ...headers },
      },
      (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

// 每次新建应用：限流计数在模块实例里，不新建的话用例之间会互相占额度
async function startApp(keys: string[]) {
  const moduleRef = await Test.createTestingModule({
    imports: [ThrottlerModule.forRoot(buildAuthThrottleOptions(new TrustedClientIpResolver(keys)))],
    controllers: [AuthController, PingController],
    providers: [{ provide: AuthService, useValue: authService }],
  }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();
  setupApp(app);
  await app.listen(0);
  return { app, baseUrl: await app.getUrl() };
}

describe('AuthController (HTTP) with a trusted service key', () => {
  let app: NestExpressApplication;
  let baseUrl: string;

  beforeEach(async () => {
    ({ app, baseUrl } = await startApp([SERVICE_KEY]));
  });
  afterEach(async () => {
    await app.close();
  });

  const direct = (ip: string) => postLogin(baseUrl, { 'X-Forwarded-For': ip });

  it('limits each visitor IP to 10 requests a minute and leaves other visitors alone', async () => {
    for (let i = 0; i < 10; i++) expect((await postLogin(baseUrl, asVisitor('203.0.113.7'))).status).toBe(200);
    expect((await postLogin(baseUrl, asVisitor('203.0.113.7'))).status).toBe(429);
    expect((await postLogin(baseUrl, asVisitor('203.0.113.8'))).status).toBe(200);
  });

  it('shares one quota across login, register, send-code and password reset for the same visitor', async () => {
    const send = (path: string, body: object) => request(baseUrl).post(path).set(asVisitor('203.0.113.9')).send(body);
    const calls = [
      ...Array(4).fill(() => send('/api/auth/login', credentials)),
      ...Array(2).fill(() => send('/api/auth/register', { email: 'a@example.com', code: '123456', password: 'Passw0rd1' })),
      ...Array(2).fill(() => send('/api/auth/email/send-code', { email: 'a@example.com', purpose: 'register' })),
      ...Array(2).fill(() => send('/api/auth/password/reset', { email: 'a@example.com', code: '123456', newPassword: 'NewPassw0rd2' })),
    ];
    for (const call of calls) expect((await call()).status).toBeLessThan(300);
    expect((await send('/api/auth/login', credentials)).status).toBe(429);
  });

  it('counts IPv6 addresses in the same /64 as one visitor', async () => {
    const sameNetwork = ['2001:db8:1:2::1', '2001:db8:1:2:aaaa:bbbb:cccc:dddd'];
    for (let i = 0; i < 10; i++) expect((await postLogin(baseUrl, asVisitor(sameNetwork[i % 2]))).status).toBe(200);
    expect((await postLogin(baseUrl, asVisitor('2001:db8:1:2::ffff'))).status).toBe(429);
    expect((await postLogin(baseUrl, asVisitor('2001:db8:1:3::1'))).status).toBe(200);
  });

  it('counts an IPv4-mapped IPv6 address as the IPv4 address', async () => {
    for (let i = 0; i < 10; i++) {
      const ip = i % 2 ? '::ffff:203.0.113.7' : '203.0.113.7';
      expect((await postLogin(baseUrl, asVisitor(ip))).status).toBe(200);
    }
    expect((await postLogin(baseUrl, asVisitor('203.0.113.7'))).status).toBe(429);
  });

  it('ignores X-Trusted-Client-IP without a key: changing it does not reset the quota, and the answer is the usual one', async () => {
    const withHeader = (visitor: string) => postLogin(baseUrl, { 'X-Forwarded-For': '10.4.4.4', 'X-Trusted-Client-IP': visitor });
    for (let i = 0; i < 10; i++) expect((await withHeader(`203.0.113.${i}`)).status).toBe(200);
    const limited = await withHeader('203.0.113.200');
    expect(limited.status).toBe(429);

    for (let i = 0; i < 10; i++) await direct('10.4.4.5');
    const plainLimited = await direct('10.4.4.5');
    expect(limited.body).toEqual(plainLimited.body);
  });

  it('treats a wrong key like no key: 200 rather than 401, counted by the connection IP', async () => {
    const wrongKey = (visitor: string) =>
      postLogin(baseUrl, {
        'X-Forwarded-For': '10.4.4.6',
        'X-Service-Key': 'not-the-service-key-0123456789abcdef',
        'X-Trusted-Client-IP': visitor,
      });
    for (let i = 0; i < 10; i++) expect((await wrongKey(`203.0.113.${i}`)).status).toBe(200);
    expect((await wrongKey('203.0.113.200')).status).toBe(429);
  });

  it('does not let a client change its IP by writing X-Forwarded-For (only the last hop counts)', async () => {
    const forged = (fake: string) => postLogin(baseUrl, { 'X-Forwarded-For': `${fake}, 10.5.5.5` });
    for (let i = 0; i < 10; i++) expect((await forged(`198.51.100.${i}`)).status).toBe(200);
    expect((await forged('198.51.100.200')).status).toBe(429);
  });

  it('treats a repeated X-Service-Key header as no valid key', async () => {
    const repeated = (visitor: string) =>
      rawLogin(baseUrl, { 'x-forwarded-for': '10.6.6.6', 'x-service-key': [SERVICE_KEY, SERVICE_KEY], 'x-trusted-client-ip': visitor });
    for (let i = 0; i < 10; i++) expect(await repeated(`203.0.113.${i}`)).toBe(200);
    expect(await repeated('203.0.113.200')).toBe(429);
  });

  it('falls back to the connection IP when the visitor IP is missing or not a single valid address', async () => {
    const variants: Array<string | undefined> = [undefined, '', 'unknown', '203.0.113.7, 10.0.0.1'];
    const keyedFromConnection = (variant: string | undefined) => {
      const headers: Record<string, string> = { 'X-Forwarded-For': '10.7.7.7', 'X-Service-Key': SERVICE_KEY };
      if (variant !== undefined) headers['X-Trusted-Client-IP'] = variant;
      return postLogin(baseUrl, headers);
    };
    for (let i = 0; i < 10; i++) expect((await keyedFromConnection(variants[i % variants.length])).status).toBe(200);
    expect((await keyedFromConnection(undefined)).status).toBe(429);
  });

  it('falls back to the connection IP when X-Trusted-Client-IP is sent twice', async () => {
    const twice = (visitor: string) =>
      rawLogin(baseUrl, { 'x-forwarded-for': '10.7.7.8', 'x-service-key': SERVICE_KEY, 'x-trusted-client-ip': [visitor, visitor] });
    for (let i = 0; i < 10; i++) expect(await twice(`203.0.113.${i}`)).toBe(200);
    expect(await twice('203.0.113.200')).toBe(429);
  });

  it('keeps a visitor quota used up through the blog apart from the same IP calling directly', async () => {
    for (let i = 0; i < 10; i++) expect((await postLogin(baseUrl, asVisitor('203.0.113.7'))).status).toBe(200);
    expect((await postLogin(baseUrl, asVisitor('203.0.113.7'))).status).toBe(429);
    expect((await direct('203.0.113.7')).status).toBe(200);
  });

  it('keeps a direct quota used up apart from the same IP as a blog visitor', async () => {
    for (let i = 0; i < 10; i++) expect((await direct('203.0.113.9')).status).toBe(200);
    expect((await direct('203.0.113.9')).status).toBe(429);
    expect((await postLogin(baseUrl, asVisitor('203.0.113.9'))).status).toBe(200);
  });
});
```

- [ ] **Step 2: 跑测试，确认失败**

Run: `cd backend && npx vitest run src/auth/auth.controller.spec.ts`
Expected: 原有用例通过；新 describe 里这些用例 FAIL（访客 A、B 和直连共用同一个连接 IP 的桶）：`limits each visitor IP…`、`shares one quota…`、`counts IPv6…`、`counts an IPv4-mapped…`、`keeps a visitor quota…`、`keeps a direct quota…`。其余几个（没带密钥、密钥错误、伪造 `X-Forwarded-For`、重复头、回退）是今天行为的回归保护，现在就应该通过。

- [ ] **Step 3: 写实现**

`backend/src/auth/auth.throttle.ts` 整个替换为：

```ts
import { ThrottlerModuleOptions, normalizeIp } from '@nestjs/throttler';
import { TrustedClientIpResolver } from './trusted-client-ip';

// 每个 IP 每分钟 10 次（ttl 毫秒），登录 / 注册 / 发码 / 重置密码共用同一个额度，
// 而不是默认的"每个接口各算各的"。
export function buildAuthThrottleOptions(resolver: TrustedClientIpResolver): ThrottlerModuleOptions {
  return {
    throttlers: [
      {
        ttl: 60_000,
        limit: 10,
        // 带有效服务密钥的博客服务器按访客 IP 计数；其余请求和库的默认实现一致，按连接来源 IP
        getTracker: (req) => resolver.visitorTracker(req) ?? normalizeIp(req.ip),
      },
    ],
    generateKey: (_context, tracker, throttlerName) => `auth:${throttlerName}:${tracker}`,
  };
}
```

`backend/src/auth/auth.module.ts`：加 import（和已有的 import 放一起）：

```ts
import { TRUSTED_CLIENT_IP_KEYS_CONFIG, TrustedClientIpResolver, parseTrustedClientIpKeys } from './trusted-client-ip';
```

把

```ts
    ThrottlerModule.forRootAsync({ useFactory: () => buildAuthThrottleOptions() }),
```

换成

```ts
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        buildAuthThrottleOptions(new TrustedClientIpResolver(parseTrustedClientIpKeys(config.get(TRUSTED_CLIENT_IP_KEYS_CONFIG)))),
    }),
```

- [ ] **Step 4: 跑测试，确认通过**

Run: `cd backend && npx vitest run src/auth/auth.controller.spec.ts src/auth/trusted-client-ip.spec.ts`
Expected: PASS（全部）。

- [ ] **Step 5: 提交**

```bash
git add backend/src/auth/auth.throttle.ts backend/src/auth/auth.module.ts backend/src/auth/auth.controller.spec.ts openspec/changes/blog-trusted-client-ip/tasks.md
git commit -m "登录等四个接口：带有效服务密钥时按访客 IP 限流，没带有效密钥时行为不变"
```

---

### Task 2.3: 带有效密钥的请求合计每分钟 60 次

**Files:**
- Modify: `backend/src/auth/auth.throttle.ts`
- Modify: `backend/src/auth/auth.controller.ts`
- Modify: `backend/src/auth/auth.controller.spec.ts`
- Create: `backend/src/auth/auth.throttle.spec.ts`

**Interfaces:**
- Consumes: Task 2.2 的 `buildAuthThrottleOptions(resolver)`、`TrustedClientIpResolver.hasValidKey`；测试辅助 `startApp`、`asVisitor`、`postLogin`。
- Produces: `buildAuthThrottleOptions` 返回两个限流器：`default`（10 次/分钟）和 `service`（60 次/分钟）。

- [ ] **Step 1: 写失败的测试**

新建 `backend/src/auth/auth.throttle.spec.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { ThrottlerOptions } from '@nestjs/throttler';
import { buildAuthThrottleOptions } from './auth.throttle';
import { TrustedClientIpResolver } from './trusted-client-ip';

describe('buildAuthThrottleOptions', () => {
  const { throttlers } = buildAuthThrottleOptions(new TrustedClientIpResolver([])) as { throttlers: ThrottlerOptions[] };

  it('has a per-IP limiter of 10 a minute, then a shared service limiter of 60 a minute', () => {
    expect(throttlers.map((t) => [t.name, t.ttl, t.limit])).toEqual([
      ['default', 60_000, 10],
      ['service', 60_000, 60],
    ]);
  });
});
```

`auth.controller.spec.ts` 末尾追加：

```ts
describe('AuthController (HTTP): total cap for requests with a service key', () => {
  let app: NestExpressApplication;
  let baseUrl: string;

  beforeEach(async () => {
    ({ app, baseUrl } = await startApp([SERVICE_KEY]));
  });
  afterEach(async () => {
    await app.close();
  });

  const loginAsVisitor = (n: number) => postLogin(baseUrl, asVisitor(`198.51.100.${n}`));

  it('lets 60 keyed requests through a minute across all visitors, then answers 429', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 100; i++) statuses.push((await loginAsVisitor(i)).status);
    expect(statuses.slice(0, 60).every((s) => s === 200)).toBe(true);
    expect(statuses.slice(60).every((s) => s === 429)).toBe(true);
  });

  it('does not slow down clients without a valid key once the cap is used up', async () => {
    for (let i = 0; i < 60; i++) await loginAsVisitor(i);
    expect((await loginAsVisitor(200)).status).toBe(429);
    expect((await postLogin(baseUrl, { 'X-Forwarded-For': '10.8.8.8' })).status).toBe(200);
  });

  it('does not count a visitor request that is already over the visitor limit against the cap', async () => {
    for (let i = 0; i < 15; i++) await postLogin(baseUrl, asVisitor('203.0.113.7'));
    for (let i = 0; i < 50; i++) expect((await loginAsVisitor(i)).status).toBe(200);
    expect((await loginAsVisitor(200)).status).toBe(429);
  });

  it('never limits refresh and logout, and they do not count against the cap', async () => {
    const refresh = () => request(baseUrl).post('/api/auth/refresh').set(asVisitor('198.51.100.1')).send({ refreshToken: 't' });
    const logout = () => request(baseUrl).post('/api/auth/logout').set(asVisitor('198.51.100.1'));
    for (let i = 0; i < 70; i++) {
      expect((await refresh()).status).toBe(201);
      expect((await logout()).status).toBe(200);
    }
    for (let i = 0; i < 60; i++) expect((await loginAsVisitor(i)).status).toBe(200);
    expect((await loginAsVisitor(200)).status).toBe(429);
    expect((await refresh()).status).toBe(201);
    expect((await logout()).status).toBe(200);
  });
});
```

- [ ] **Step 2: 跑测试，确认失败**

Run: `cd backend && npx vitest run src/auth/auth.throttle.spec.ts src/auth/auth.controller.spec.ts`
Expected: `auth.throttle.spec.ts` FAIL（只有一个限流器）；新 describe 里 `lets 60 keyed requests…`、`does not slow down clients…`、`does not count a visitor request…`、`never limits refresh…` 全部 FAIL（没有总上限，第 61 个请求仍是 200）。

- [ ] **Step 3: 写实现**

`backend/src/auth/auth.throttle.ts` 里把 `buildAuthThrottleOptions` 的 `throttlers` 换成两个限流器（其余不变）：

```ts
    throttlers: [
      {
        name: 'default',
        ttl: 60_000,
        limit: 10,
        // 带有效服务密钥的博客服务器按访客 IP 计数；其余请求和库的默认实现一致，按连接来源 IP
        getTracker: (req) => resolver.visitorTracker(req) ?? normalizeIp(req.ip),
      },
      {
        // 排在 default 后面：访客自己超额时直接 429，不消耗这个共享的总上限
        name: 'service',
        ttl: 60_000,
        limit: 60,
        getTracker: () => 'service',
        skipIf: (context) => !resolver.hasValidKey(context.switchToHttp().getRequest()),
      },
    ],
```

`backend/src/auth/auth.controller.ts`：

把类上方的注释

```ts
// 每个 IP 每分钟 10 次的限流在 AuthModule 里配置；refresh 和 logout 会被客户端并发调用，不限流
```

换成

```ts
// 限流在 auth.throttle.ts 里配置（带服务密钥的请求另有总上限）；refresh 和 logout 会被客户端并发调用，两个限流器都跳过
```

`refresh` 和 `logout` 上的两处 `@SkipThrottle()` 都换成：

```ts
  @SkipThrottle({ default: true, service: true })
```

- [ ] **Step 4: 跑测试，确认通过**

Run: `cd backend && npx vitest run src/auth/`
Expected: PASS（`src/auth/` 下全部）。

- [ ] **Step 5: 提交**

```bash
git add backend/src/auth/auth.throttle.ts backend/src/auth/auth.controller.ts backend/src/auth/auth.controller.spec.ts backend/src/auth/auth.throttle.spec.ts openspec/changes/blog-trusted-client-ip/tasks.md
git commit -m "带有效服务密钥的请求合计每分钟最多 60 次，refresh 和 logout 仍不限流"
```

---

### Task 2.4: 启动检查和不外泄

**Files:**
- Modify: `backend/src/auth/auth.throttle.ts`
- Modify: `backend/src/auth/auth.module.ts`
- Modify: `backend/src/auth/auth.throttle.spec.ts`
- Modify: `backend/src/auth/auth.controller.spec.ts`

**Interfaces:**
- Consumes: Task 2.3 的 `buildAuthThrottleOptions`；Task 1.1 的 `parseTrustedClientIpKeys`、`TRUSTED_CLIENT_IP_KEYS_CONFIG`；Task 2.2 的测试辅助。
- Produces: `export function createAuthThrottleOptions(config: ConfigService): ThrottlerModuleOptions`：解析配置（写错就抛错）、记一行启动日志、返回 `buildAuthThrottleOptions(...)`。

- [ ] **Step 1: 写失败的测试**

`backend/src/auth/auth.throttle.spec.ts`：

文件头 import 改成：

```ts
import { describe, it, expect, vi, afterEach } from 'vitest';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerOptions } from '@nestjs/throttler';
import { buildAuthThrottleOptions, createAuthThrottleOptions } from './auth.throttle';
import { TrustedClientIpResolver } from './trusted-client-ip';
```

文件末尾追加：

```ts
describe('createAuthThrottleOptions', () => {
  const KEY_A = 'test-service-key-0123456789abcdefXYZ';
  const KEY_B = 'other-service-key-0123456789abcdefXYZ';
  const configWith = (value: unknown) => ({ get: vi.fn().mockReturnValue(value) }) as unknown as ConfigService;

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reads auth.trusted_client_ip_keys from the config', () => {
    const config = configWith(undefined);
    createAuthThrottleOptions(config);
    expect(config.get).toHaveBeenCalledWith('auth.trusted_client_ip_keys');
  });

  it('logs only whether the channel is on and how many keys it has, never the keys', () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    createAuthThrottleOptions(configWith([KEY_A, KEY_B]));
    createAuthThrottleOptions(configWith(undefined));
    expect(log.mock.calls.map(([message]) => message)).toEqual([
      '受信访客 IP 通道：已开启，2 个密钥',
      '受信访客 IP 通道：未开启',
    ]);
  });

  it('refuses to build the options for a bad config, without echoing it', () => {
    const attempt = () => createAuthThrottleOptions(configWith([KEY_A, 'too-short-secret']));
    expect(attempt).toThrow('auth.trusted_client_ip_keys 第 2 项太短');
    try {
      attempt();
    } catch (err) {
      expect((err as Error).message).not.toContain('too-short-secret');
      expect((err as Error).message).not.toContain(KEY_A);
    }
  });
});
```

`backend/src/auth/auth.controller.spec.ts`：

`@nestjs/common` 的 import 改成：

```ts
import { Controller, Get, LoggerService, UnauthorizedException } from '@nestjs/common';
```

`startApp` 改成可选地接收一个 logger（整个函数替换）：

```ts
async function startApp(keys: string[], logger?: LoggerService) {
  const builder = Test.createTestingModule({
    imports: [ThrottlerModule.forRoot(buildAuthThrottleOptions(new TrustedClientIpResolver(keys)))],
    controllers: [AuthController, PingController],
    providers: [{ provide: AuthService, useValue: authService }],
  });
  if (logger) builder.setLogger(logger);
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();
  setupApp(app);
  await app.listen(0);
  return { app, baseUrl: await app.getUrl() };
}
```

文件末尾追加：

```ts
class RecordingLogger implements LoggerService {
  readonly messages: string[] = [];
  log(message: unknown) {
    this.messages.push(String(message));
  }
  error(message: unknown) {
    this.messages.push(String(message));
  }
  warn(message: unknown) {
    this.messages.push(String(message));
  }
  debug(message: unknown) {
    this.messages.push(String(message));
  }
  verbose(message: unknown) {
    this.messages.push(String(message));
  }
}

describe('AuthController (HTTP): the service key and the visitor IP stay out of logs and responses', () => {
  const VISITOR_IP = '203.0.113.77';
  const logger = new RecordingLogger();
  let app: NestExpressApplication;
  let baseUrl: string;

  beforeEach(async () => {
    logger.messages.length = 0;
    ({ app, baseUrl } = await startApp([SERVICE_KEY], logger));
  });
  afterEach(async () => {
    await app.close();
  });

  it('writes neither of them anywhere while logging in, failing to log in and being throttled', async () => {
    const consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => undefined),
    );
    try {
      const success = await postLogin(baseUrl, asVisitor(VISITOR_IP));
      authService.login.mockRejectedValueOnce(new UnauthorizedException('邮箱或密码错误'));
      const failure = await postLogin(baseUrl, asVisitor(VISITOR_IP));
      let throttled = failure;
      for (let i = 0; i < 10; i++) throttled = await postLogin(baseUrl, asVisitor(VISITOR_IP));
      expect([success.status, failure.status, throttled.status]).toEqual([200, 401, 429]);

      const everything = JSON.stringify([
        logger.messages,
        consoleSpies.map((spy) => spy.mock.calls),
        success.body,
        failure.body,
        throttled.body,
        throttled.headers,
      ]);
      expect(everything).not.toContain(SERVICE_KEY);
      expect(everything).not.toContain(VISITOR_IP);
    } finally {
      consoleSpies.forEach((spy) => spy.mockRestore());
    }
  });
});
```

- [ ] **Step 2: 跑测试，确认失败**

Run: `cd backend && npx vitest run src/auth/auth.throttle.spec.ts src/auth/auth.controller.spec.ts`
Expected: `createAuthThrottleOptions` 那组 FAIL（`createAuthThrottleOptions is not a function`）。`auth.controller.spec.ts` 的不外泄用例现在应该已经通过（今天没有任何地方记录这两个值），它是防止以后有人加日志时泄露的回归保护。

- [ ] **Step 3: 写实现**

`backend/src/auth/auth.throttle.ts` 文件头改成：

```ts
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerModuleOptions, normalizeIp } from '@nestjs/throttler';
import { TRUSTED_CLIENT_IP_KEYS_CONFIG, TrustedClientIpResolver, parseTrustedClientIpKeys } from './trusted-client-ip';
```

文件末尾追加：

```ts
// 配置写错就抛错，让后端启动失败；日志只写开启状态和个数，方便运维重启后确认配置生效
export function createAuthThrottleOptions(config: ConfigService): ThrottlerModuleOptions {
  const keys = parseTrustedClientIpKeys(config.get(TRUSTED_CLIENT_IP_KEYS_CONFIG));
  new Logger('AuthThrottle').log(keys.length > 0 ? `受信访客 IP 通道：已开启，${keys.length} 个密钥` : '受信访客 IP 通道：未开启');
  return buildAuthThrottleOptions(new TrustedClientIpResolver(keys));
}
```

`backend/src/auth/auth.module.ts`：import 换成

```ts
import { createAuthThrottleOptions } from './auth.throttle';
```

（删掉 Task 2.2 加的 `trusted-client-ip` 那行 import 和原来的 `buildAuthThrottleOptions` import。）

`ThrottlerModule.forRootAsync(...)` 整段换成：

```ts
    ThrottlerModule.forRootAsync({ inject: [ConfigService], useFactory: createAuthThrottleOptions }),
```

- [ ] **Step 4: 跑测试，确认通过**

Run: `cd backend && npx vitest run src/auth/`
Expected: PASS（`src/auth/` 下全部）。

- [ ] **Step 5: 提交**

```bash
git add backend/src/auth/auth.throttle.ts backend/src/auth/auth.module.ts backend/src/auth/auth.throttle.spec.ts backend/src/auth/auth.controller.spec.ts openspec/changes/blog-trusted-client-ip/tasks.md
git commit -m "服务密钥配置写错时后端拒绝启动，启动日志只写开启状态和个数"
```

---

### Task 3.1: 配置模板

**Files:**
- Modify: `backend/config.example.yaml`
- Modify: `deploy/secrets.example.yaml`

- [ ] **Step 1: 改 `backend/config.example.yaml`**

用 Edit 把

```
# ---- 数据库（阿里云 RDS PostgreSQL）----
```

替换为（新增的一段在它前面）：

```
# ---- 博客服务器的访客 IP 通道（可选）----
# 博客服务器代访客调用登录 / 注册 / 发验证码 / 重置密码接口时，带上 X-Service-Key（下面任一密钥）和
# X-Trusted-Client-IP（访客 IP），限流就按访客 IP 计数，而不是把所有访客算成博客服务器一个 IP。
# 不写或写成空列表 = 功能关闭。每个密钥至少 32 个字符，生成命令: openssl rand -hex 32
# 轮换时先把新密钥加进列表，博客换完再删旧的。不要提交真实密钥；云端写在 deploy/secrets.local.yaml。
# 下面的 YOUR_KEY 故意短于 32 个字符：不改就取消注释，后端会拒绝启动。
# auth:
#   trusted_client_ip_keys:
#     - "YOUR_KEY"

# ---- 数据库（阿里云 RDS PostgreSQL）----
```

- [ ] **Step 2: 改 `deploy/secrets.example.yaml`**

用 Edit 把

```
# 其余可以按需覆盖的开发期设置，例如：
```

替换为：

```
# 博客服务器的访客 IP 通道（可选；不写 = 关闭）。博客服务器代访客调用登录 / 注册 / 发验证码 / 重置密码接口时，
# 带上 X-Service-Key（下面任一密钥）和 X-Trusted-Client-IP（访客 IP），限流就按访客 IP 计数。
# 每个密钥至少 32 个字符，用 openssl rand -hex 32 生成；轮换时先加新的，博客换完再删旧的。
# 写错（不是字符串列表、太短）后端会拒绝启动，报错里只有第几项，不含密钥。
# 详见 deploy/README.md 的「博客服务器的访客 IP 通道」。下面的 YOUR_KEY 故意短于 32 个字符，不改就取消注释会启动失败。
# auth:
#   trusted_client_ip_keys:
#     - "YOUR_KEY"

# 其余可以按需覆盖的开发期设置，例如：
```

- [ ] **Step 3: 验证**

Run: `cd backend && node -e "require('js-yaml').load(require('fs').readFileSync('config.example.yaml','utf8')); console.log('ok')"`
Expected: 输出 `ok`。

Run: `grep -n trusted_client_ip_keys backend/config.example.yaml deploy/secrets.example.yaml`
Expected: 两个文件各有匹配行。

- [ ] **Step 4: 提交**

```bash
git add backend/config.example.yaml deploy/secrets.example.yaml openspec/changes/blog-trusted-client-ip/tasks.md
git commit -m "配置模板：补上博客服务器访客 IP 通道的密钥示例（注释掉，占位符故意太短）"
```

---

### Task 3.2: 概览文档、代码注释和项目背景

**Files:**
- Modify: `docs/configuration.md`（两处）
- Modify: `docs/architecture.md:77`
- Modify: `backend/src/app.setup.ts:13`
- Modify: `openspec/config.yaml`

- [ ] **Step 1: `docs/configuration.md` 第 2 节表格加一行**

用 Edit，把

```
| `jwt.refresh_token_expires_in` | `30d` | `30d` | 刷新令牌有效期 |
```

替换为

```
| `jwt.refresh_token_expires_in` | `30d` | `30d` | 刷新令牌有效期 |
| `auth.trusted_client_ip_keys` | 不写（关闭） | 来自 `secrets.local.yaml`，不写 = 关闭 | 字符串列表，每个至少 32 个字符（`openssl rand -hex 32`）。博客服务器带其中任一个作为 `X-Service-Key`，登录、注册、发验证码、重置密码的限流就按它传来的 `X-Trusted-Client-IP` 计数；所有带有效密钥的请求合计每分钟最多 60 次。写错（不是列表、太短）后端拒绝启动。步骤见 [`deploy/README.md`](../deploy/README.md)「博客服务器的访客 IP 通道」 |
```

- [ ] **Step 2: `docs/configuration.md` 第 5 节表格加一行**

用 Edit，把

```
| `jwt.*` 等 | 否 | 可以覆盖开发期设置；`jwt.secret` 由部署注入，写了也被覆盖 |
```

替换为

```
| `jwt.*` 等 | 否 | 可以覆盖开发期设置；`jwt.secret` 由部署注入，写了也被覆盖 |
| `auth.trusted_client_ip_keys` | 否 | 博客服务器的访客 IP 通道的密钥，字符串列表，不写 = 关闭；改完要 `deploy/restart.sh` 才生效，写法见 [`deploy/README.md`](../deploy/README.md)「博客服务器的访客 IP 通道」 |
```

- [ ] **Step 3: `docs/architecture.md` 认证接口那一行**

用 Edit，把

```
（均公开，每 IP 每分钟 10 次限流，`refresh` 与 `logout` 除外）
```

替换为

```
（均公开，每 IP 每分钟 10 次限流，`refresh` 与 `logout` 除外；博客服务器带服务密钥时按它转交的访客 IP 计数，见 [`deploy/README.md`](../deploy/README.md)「博客服务器的访客 IP 通道」）
```

- [ ] **Step 4: `backend/src/app.setup.ts` 的注释**

用 Edit，把

```ts
  // 经过 ngrok / Nginx 一跳，按 X-Forwarded-For 取真实客户端 IP（登录限流依赖）
```

替换为

```ts
  // 线上只有 ALB 一跳（本地是 ngrok / Nginx）：取 X-Forwarded-For 最右边那个当客户端 IP，客户端自己写的改不了它（登录限流依赖）
```

- [ ] **Step 5: `openspec/config.yaml` 约定里补一句**

用 Edit，把

```
    - 默认全部接口要登录；只有登录注册相关、协议文本、健康检查、支付宝通知这几处用 @Public() 豁免。
```

替换为

```
    - 默认全部接口要登录；只有登录注册相关、协议文本、健康检查、支付宝通知这几处用 @Public() 豁免。
    - 登录、注册、发验证码、重置密码按客户端 IP 限流（每分钟 10 次）；博客服务器带服务密钥时按它转交的访客 IP 计数（见 auth/trusted-client-ip）。
```

- [ ] **Step 6: 验证**

Run: `grep -c trusted_client_ip_keys docs/configuration.md`
Expected: `2`。

Run: `python3 -c "import yaml; yaml.safe_load(open('openspec/config.yaml')); print('ok')"`
Expected: `ok`。

Run: `git diff backend/src/app.setup.ts`
Expected: 只有注释那一行的变化。

- [ ] **Step 7: 提交**

```bash
git add docs/configuration.md docs/architecture.md backend/src/app.setup.ts openspec/config.yaml openspec/changes/blog-trusted-client-ip/tasks.md
git commit -m "文档：补上博客服务器访客 IP 通道的配置项，并把 trust proxy 的注释改成 ALB"
```

---

### Task 3.3: 运维手册

**Files:**
- Modify: `deploy/README.md`（在 `## 重要的细节` 前面加一节）

- [ ] **Step 1: 加一节**

用 Edit，把

```
## 重要的细节
```

替换为下面这整段加上 `## 重要的细节`（新一节在前）：

````markdown
## 博客服务器的访客 IP 通道

curryxu 博客的站点服务器（只在服务端调用）代访客调用登录、注册、发验证码和重置密码接口。这些接口按客户端 IP 限流（每个 IP 每分钟 10 次），而博客服务器的请求从 ALB 看过去都是同一个 IP，整个博客每分钟一共只能登录 10 次。这条通道让博客服务器把访客的真实 IP 带过来，只用于限流。默认关闭，配置了服务密钥才开启；没带有效密钥的请求和以前完全一样。行为的规定见 `auth/trusted-client-ip` 规格。

### 开启

1. 在本机生成密钥（输出别贴进聊天、日志或仓库）：

   ```bash
   openssl rand -hex 32
   ```

2. 写进 `deploy/secrets.local.yaml`（已被 `.gitignore` 忽略），要加引号：

   ```yaml
   auth:
     trusted_client_ip_keys:
       - "刚才生成的那一串"
   ```

3. 上传并滚动重启，然后确认配置生效：

   ```bash
   deploy/deploy.sh secrets && deploy/restart.sh
   aws logs tail /ecs/mysecretary --since 5m | grep 访客
   ```

   日志里应该有「受信访客 IP 通道：已开启，1 个密钥」。显示「未开启」说明键名写错了或没缩进对；新任务起不来（日志里有 `auth.trusted_client_ip_keys 第 N 项…`）说明配置写错了，`restart.sh` 会自动回滚，旧任务继续服务，改好再来。

4. 把同一个密钥放进博客服务器的运行时环境变量。只给服务端用，不要用 `NEXT_PUBLIC_` 之类会被打进浏览器的前缀。

### 博客侧要做的（博客代码不在本仓库）

- 每次调用这几个接口都带两个请求头：`X-Service-Key: <密钥>`、`X-Trusted-Client-IP: <访客 IP>`（单个 IPv4 或 IPv6，不要逗号分隔的列表）。
- 访客 IP 必须取自博客自己最外层的可信代理或托管平台写入的值，不能直接转发访客自己发来的 `X-Forwarded-For`，否则访客可以随便换 IP 绕过限流。具体怎么取取决于博客托管在哪里。
- 取不到访客 IP 时不带第二个头：后端会回退到按博客服务器自己的 IP 计数，不会报错。

### 行为

| 请求 | 限流按谁计数 |
|---|---|
| 密钥有效，访客 IP 合法 | 访客 IP，每个每分钟 10 次，四个接口共用；IPv6 按 /64 归并 |
| 密钥有效，访客 IP 缺失、不合法、有多个或头重复 | 博客服务器自己的 IP（和以前一样），仍计入下面的总上限 |
| 没带密钥、密钥错误或密钥头重复 | 忽略两个头，行为和以前完全一样，不返回 401 |
| 所有带有效密钥的请求合计 | 每分钟最多 60 次，超过返回 429 |

`refresh` 和 `logout` 不限流，也不计入总上限。

### 轮换和泄露

1. 生成新密钥，**加进列表**（旧的先不动），`deploy/deploy.sh secrets && deploy/restart.sh`。
2. 博客换成新密钥并发布。
3. 确认博客正常后，从列表里删掉旧密钥，再上传并重启。

怀疑泄露时按同样的顺序尽快做完。泄露期间最坏的情况：别人可以在博客通道里声称任意访客 IP，绕过「每个 IP 每分钟 10 次」，但所有带密钥的请求合计每分钟只有 60 次；他碰不到 App 直连用户的额度；账号锁定（连续 5 次失败锁 15 分钟）不受影响。

### 关闭

从 `secrets.local.yaml` 里删掉这个键（或写成 `trusted_client_ip_keys: []`），上传并重启。

### 上线后验证

用一个不存在的邮箱，同一个访客 IP 连发 11 次登录。密钥通过标准输入交给 curl，不会出现在进程参数里：

```bash
read -rs SERVICE_KEY; export SERVICE_KEY
for i in $(seq 1 11); do
  printf 'X-Service-Key: %s\nX-Trusted-Client-IP: 203.0.113.10\n' "$SERVICE_KEY" |
    curl -s -o /dev/null -w "%{http_code}\n" -X POST https://mysecretary.curryxu.com/api/auth/login \
      -H 'Content-Type: application/json' -H @- \
      -d '{"email":"nobody@example.com","password":"Passw0rd1"}'
done
```

前 10 次应该是 `401`，第 11 次是 `429`；把 `203.0.113.10` 换成 `203.0.113.11` 再发一次，应该又是 `401`。这 11 次请求也会计入总上限，一分钟后恢复。

### 将来在 ALB 前面加代理

现在是 Route 53 直接指向 ALB。如果以后在前面加 CloudFront 之类的代理，要确认它把 `X-Service-Key` 和 `X-Trusted-Client-IP` 原样转发给 ALB，否则这条通道会悄悄退回到按博客服务器自己的 IP 计数（和没开一样，不会报错）。

## 重要的细节
````

- [ ] **Step 2: 验证**

Run: `grep -n "访客 IP 通道" deploy/README.md`
Expected: 至少有 `## 博客服务器的访客 IP 通道` 这一行。

对照读一遍新增的这一节：键名 `auth.trusted_client_ip_keys`、两个头名、10 次 / 60 次、日志文案「受信访客 IP 通道：已开启，N 个密钥」与 Task 2.4 的实现和 `spec.md` 逐项一致。

- [ ] **Step 3: 提交**

```bash
git add deploy/README.md openspec/changes/blog-trusted-client-ip/tasks.md
git commit -m "运维手册：博客服务器访客 IP 通道的开启、轮换、泄露处理和上线后验证"
```

---

### Task 3.4: 确认入口脚本原样带过这个配置键

**Files:**
- Modify: `deploy/docker/entrypoint.test.js`

- [ ] **Step 1: 加用例**

用 Edit，把

```js
test('FEEDBACK_SYNC_FUNCTION 注入后写进 feedback.sync_function，覆盖用户 YAML 里手写的值', () => {
```

替换为（新用例在它前面）：

```js
test('auth.trusted_client_ip_keys 原样带进 config.auth，不产生任何问题', () => {
  const keys = ['test-service-key-0123456789abcdefXYZ', 'other-service-key-0123456789abcdefXYZ'];
  const yaml = `${USER_YAML}auth:\n  trusted_client_ip_keys:\n${keys.map((key) => `    - "${key}"\n`).join('')}`;
  const { config, problems } = buildConfig({ ...goodEnv(), APP_CONFIG_YAML: yaml });
  assert.deepEqual(problems, []);
  assert.deepEqual(config.auth, { trusted_client_ip_keys: keys });
});

test('FEEDBACK_SYNC_FUNCTION 注入后写进 feedback.sync_function，覆盖用户 YAML 里手写的值', () => {
```

- [ ] **Step 2: 跑测试**

Run: `node --test deploy/docker/entrypoint.test.js`（目录形式 `node --test deploy/docker/` 在 Node 24 下会报 MODULE_NOT_FOUND，是已有问题，与本次无关）
Expected: PASS（含新用例）。这是对现有行为的确认，预期一次通过。如果新用例失败，说明入口脚本会丢掉这个键：改 `deploy/docker/entrypoint.js` 让它原样保留，并回头修正 `design.md` 的 D2 和 `proposal.md` 里「不改容器入口脚本」。

- [ ] **Step 3: 提交**

```bash
git add deploy/docker/entrypoint.test.js openspec/changes/blog-trusted-client-ip/tasks.md
git commit -m "入口脚本测试：确认 auth.trusted_client_ip_keys 原样带进 config.yaml"
```

---

### Task 4.1: 后端全量检查

**Files:** 无改动。

- [ ] **Step 1: lint、全量测试、类型检查**

Run: `cd backend && npm run lint`
Expected: 退出码 0，没有新增提示。

Run: `cd backend && TEST_DATABASE_URL=postgresql://localhost:5432/mysecretary_test bash ../deploy/ci/run-backend-tests.sh`
Expected: 全部通过。这是 CI 用的同一个脚本：有些测试要连本机 Postgres（`pg_isready` 应该显示 accepting connections），连不上、数据库测试被跳过也算失败，先把数据库起起来，不要跳过。

Run: `cd backend && npx tsc -p tsconfig.build.json --noEmit`
Expected: 退出码 0。

Run: `cd backend && npm run build`
Expected: 成功。

任何一项失败：定位原因，修好，重跑；不要跳过。

---

### Task 4.2: 仓库里没有真实密钥

**Files:** 无改动。

- [ ] **Step 1: 检查**

Run: `git diff main --stat`
Expected: 只有本计划列出的文件；没有 `secrets.local.yaml`、`config.yaml`、`deploy.local.env` 之类被忽略的文件。

Run: `git diff main | grep -nE '[0-9a-f]{64}'`
Expected: 没有输出（退出码 1）。

Run: `deploy/tests/run.sh`
Expected: 输出「全部通过」。

---

### Task 4.3: OpenSpec 校验

**Files:** 无改动。

- [ ] **Step 1: 校验并收尾**

Run: `openspec validate blog-trusted-client-ip --strict`
Expected: `Change 'blog-trusted-client-ip' is valid`。

确认 `tasks.md` 里 1.1–4.3 全部是 `[x]`；把 4.1–4.3 也标上，提交：

```bash
git add openspec/changes/blog-trusted-client-ip/tasks.md
git commit -m "tasks：全部完成"
```

实现到此结束：后面是开 PR、等 CI 绿、评审意见处理到可以合并（由主人自己合并），以及合并后归档这个 change（`/opsx:archive`，会把规格同步进 `openspec/specs/auth/trusted-client-ip`）。

---

## Self-Review

**规格覆盖**

| 规格要求 | 任务 |
|---|---|
| 服务密钥由配置提供，可以关闭和轮换（不写 / 空、轮换、旧密钥失效、太短、格式不对） | 1.1、1.2、2.4（启动失败）、3.1、3.4 |
| 密钥有效时按访客 IP 限流（互不影响、四接口共用、IPv6 /64、IPv4 映射） | 1.2、2.2 |
| 没带有效密钥时行为和今天完全一样（只带访客 IP、密钥错误、伪造 `X-Forwarded-For`、服务密钥头重复） | 2.2（含原有用例） |
| 密钥有效但访客 IP 缺失或不合法时回退（缺失、不合法、多个、头重复；不是 400） | 1.2、2.2 |
| 带有效密钥的请求有总上限（60 次、不影响普通客户端、每分钟恢复） | 2.3（恢复靠 `ttl` 断言） |
| 访客 IP 的额度与直连的额度互不影响 | 2.2 |
| 不限流的接口保持不限流（`refresh`、`logout`；`/users/me`、`/legal/*` 本来就没有这个守卫） | 2.3、原有用例 |
| 密钥和访客 IP 不外泄、不挪作他用 | 2.4（日志、控制台、响应）；3.3 写明访客 IP 不写日志 |

**占位符扫描：** 计划里没有 TBD、「类似 Task N」、没有代码的代码步骤；每一步的命令都给了预期输出。

**类型一致性：** `parseTrustedClientIpKeys`、`TRUSTED_CLIENT_IP_KEYS_CONFIG`、`TrustedClientIpResolver`（`hasValidKey`、`visitorTracker`）、`buildAuthThrottleOptions(resolver)`、`createAuthThrottleOptions(config)` 在各任务里的名字和签名一致；测试辅助 `SERVICE_KEY`、`credentials`、`asVisitor`、`postLogin`、`rawLogin`、`startApp` 在 2.2 定义，2.3、2.4 沿用；`startApp` 在 2.4 加了可选的第二个参数，不影响 2.2、2.3 的调用。
