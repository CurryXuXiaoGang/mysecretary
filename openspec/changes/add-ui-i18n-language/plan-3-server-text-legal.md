# 第 3 片：服务端文案、邮件、协议 实现计划

> **给执行计划的 agent：** 必须使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 逐任务执行。步骤用复选框（`- [ ]`）跟踪。

**目标：** 后端面向用户的报错、验证码邮件按请求语言返回；用户协议和隐私政策有英文版，中英共用版本号，补发英文版不触发重新确认。

**架构：** 带类型的消息目录 `t(key, params)`，语言取自第 1 片的 `currentLanguage()`；`legal_documents` 增加 `language` 列，`LegalSeed` 按（类型, 语言）分别发布；读取时请求语言没有文档就回退中文。

**技术栈：** NestJS、TypeORM、vitest、PostgreSQL；英文协议由最强的模型起草。

**规格：** `design.md` D3、D4、D8、D9；`specs/auth/verification-code`、`specs/legal/consent`、`specs/user/language`（"面向用户文案的总原则"）。

## 全局约束（摘要）

- 没有请求上下文时 `t()` 返回中文，所以现有断言中文的后端测试不用改。
- 不碰支付：`billing/alipay/*`、`order-refund`、`billing.service.ts`（`未知商品`、`订单已处理`、`Apple IAP 验证失败`）里的文案不改。
- 工具返回给模型的状态词和 `{ error: '…' }`（`llm.service.ts:258/300/320`、`task-undo.service.ts:220`）是给模型看的，不翻译。
- 后端日志、反馈同步内容保持中文。
- 协议：补发英文版 MUST NOT 升 `LEGAL_CURRENT_VERSION`；请求语言没有文档时回退中文；迁移只加列、可重复执行、小于 5000 字节，`legal_documents` 在迁移目录里没有建表 SQL，所以迁移要"表存在才改"。
- 提交信息用中文并带 `Co-Authored-By: Claude <noreply@anthropic.com>`。

---

## 任务 3.1：消息目录

**文件：**
- 新建：`backend/src/i18n/messages.ts`、`backend/src/i18n/messages.spec.ts`

**接口：**
- 产出：`MESSAGES`、`type MessageKey`、`t(key: MessageKey, params?: Record<string, string | number>, language?: Language): string`。后面任务 3.2、3.3、4.2、4.3 都用它。

- [ ] **步骤 1：写失败测试** `backend/src/i18n/messages.spec.ts`

```ts
import { describe, it, expect } from 'vitest';
import { MESSAGES, MessageKey, t } from './messages';
import { runWithLanguage } from './language-context';

const CJK = /[\u4e00-\u9fff]/;
const params = (s: string) => new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]));
const keys = Object.keys(MESSAGES) as MessageKey[];

describe('消息目录', () => {
  it('每个 key 两种语言都写了，且都不是空的', () => {
    for (const key of keys) {
      expect(MESSAGES[key].zh.trim(), key).not.toBe('');
      expect(MESSAGES[key].en.trim(), key).not.toBe('');
    }
  });

  it('英文里没有汉字', () => {
    for (const key of keys) expect(CJK.test(MESSAGES[key].en), key).toBe(false);
  });

  it('两种语言的占位符一致', () => {
    for (const key of keys) expect(params(MESSAGES[key].en), key).toEqual(params(MESSAGES[key].zh));
  });
});

describe('t()', () => {
  it('没有请求上下文时是中文', () => {
    expect(t('task.notFound')).toBe('任务不存在');
  });

  it('跟随请求语言', () => {
    expect(runWithLanguage('en', () => t('task.notFound'))).toBe('Task not found');
  });

  it('显式传语言优先', () => {
    expect(runWithLanguage('en', () => t('task.notFound', undefined, 'zh'))).toBe('任务不存在');
  });

  it('替换占位符，数字也行', () => {
    expect(t('auth.codeTooFrequent', { seconds: 40 })).toBe('发送太频繁，请 40 秒后再试');
    expect(t('auth.codeTooFrequent', { seconds: 40 }, 'en')).toBe("You're requesting codes too fast. Try again in 40 seconds.");
  });

  it('没有提供的占位符原样保留，方便发现漏传', () => {
    expect(t('auth.codeTooFrequent', {})).toBe('发送太频繁，请 {seconds} 秒后再试');
  });
});
```

- [ ] **步骤 2：运行，确认失败**

```bash
cd backend && npx vitest run src/i18n/messages.spec.ts
```

预期：失败，`./messages` 不存在。

- [ ] **步骤 3：实现** `backend/src/i18n/messages.ts`

```ts
import { currentLanguage } from './language-context';
import { Language } from './language';

type Entry = { zh: string; en: string };

export const MESSAGES = {
  'auth.invalidEmail': { zh: '邮箱格式不正确', en: 'Invalid email address' },
  'auth.loginFailed': { zh: '邮箱或密码错误', en: 'Incorrect email or password' },
  'auth.emailTaken': { zh: '该邮箱已注册', en: 'This email is already registered' },
  'auth.locked': {
    zh: '登录失败次数过多，账号已临时锁定，请 {minutes} 分钟后再试',
    en: 'Too many failed attempts. Your account is temporarily locked. Try again in {minutes} minutes.',
  },
  'auth.refreshExpired': { zh: 'refresh token 已过期，请重新登录', en: 'Your session has expired. Please log in again.' },
  'auth.codeInvalid': { zh: '验证码错误或已过期', en: 'The verification code is incorrect or has expired.' },
  'auth.codeTooFrequent': {
    zh: '发送太频繁，请 {seconds} 秒后再试',
    en: "You're requesting codes too fast. Try again in {seconds} seconds.",
  },
  'auth.codeTooMany': {
    zh: '该邮箱发送验证码次数过多，请稍后再试',
    en: 'Too many codes have been sent to this email. Please try again later.',
  },
  'auth.mailFailed': { zh: '邮件发送失败，请稍后重试', en: "Couldn't send the email. Please try again later." },
  'auth.passwordTooShort': { zh: '密码至少需要 {min} 位', en: 'Password must be at least {min} characters' },
  'auth.passwordTooLong': { zh: '密码最多 {max} 位', en: 'Password can be at most {max} characters' },
  'auth.passwordNeedsBoth': { zh: '密码需要同时包含字母和数字', en: 'Password needs both letters and numbers' },
  'auth.missingAuthHeader': { zh: '缺少 Authorization header', en: 'Missing Authorization header' },
  'auth.tokenInvalid': { zh: 'token 无效或已过期', en: 'Invalid or expired token' },
  'task.notFound': { zh: '任务不存在', en: 'Task not found' },
  'task.onlyDayCheckable': { zh: '只有日级任务可以勾选完成', en: 'Only day-level tasks can be checked off' },
  'task.cancelledNotCheckable': { zh: '已取消的任务不能勾选完成', en: "Cancelled tasks can't be checked off" },
  'chat.tooLong': {
    zh: '内容太长，请精简或分成几条说',
    en: "That's too long. Shorten it or split it into a few messages.",
  },
  'chat.llmFailed': { zh: 'LLM 服务调用失败，请稍后重试', en: 'The assistant is unavailable right now. Please try again later.' },
  'chat.planningInProgress': {
    zh: '系统正在为你计算今日安排，请稍后再试',
    en: "We're working out today's schedule for you. Please try again shortly.",
  },
  'user.accountDeleted': { zh: '账户已注销，个人数据已清除', en: 'Account deleted. Your personal data has been erased.' },
  'feedback.dailyLimit': {
    zh: '今天提交次数已达上限，请明天再试',
    en: "You've reached today's submission limit. Please try again tomorrow.",
  },
  'email.purpose.register': { zh: '注册「我的秘书」账号', en: 'signing up for a mysecretary account' },
  'email.purpose.reset_password': { zh: '重置「我的秘书」账号密码', en: 'resetting your mysecretary password' },
  'email.verification.subject': { zh: '【我的秘书】验证码', en: '[mysecretary] Verification code' },
  'email.verification.body': {
    zh: '您正在{purpose}，验证码是 {code}，10 分钟内有效。\n如非本人操作，请忽略这封邮件。',
    en: "You're {purpose}. Your verification code is {code}, valid for 10 minutes.\nIf this wasn't you, please ignore this email.",
  },
} as const satisfies Record<string, Entry>;

export type MessageKey = keyof typeof MESSAGES;

export function t(
  key: MessageKey,
  params?: Record<string, string | number>,
  language: Language = currentLanguage(),
): string {
  const template: string = MESSAGES[key][language];
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    name in params ? String(params[name]) : placeholder,
  );
}
```

- [ ] **步骤 4：运行，确认通过，提交**

```bash
cd backend && npx vitest run src/i18n && npm run lint
git add backend/src/i18n
git commit -m "$(cat <<'EOF'
后端新增带类型的中英消息目录，没有请求上下文时默认中文

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

## 任务 3.2：面向用户的报错文案改用 `t()`

**文件：**
- 修改：`backend/src/auth/email.util.ts`、`auth/password-rules.ts`、`auth/auth.service.ts`、`auth/verification-code.service.ts`
- 修改：`backend/src/tasks/tasks.controller.ts`、`tasks/tasks.service.ts`
- 修改：`backend/src/chat/quota.service.ts`、`chat/chat.controller.ts`
- 修改：`backend/src/common/guards/jwt-auth.guard.ts`
- 修改：`backend/src/users/users.controller.ts`、`backend/src/feedback/feedback.constants.ts`
- 新建：`backend/src/auth/auth.language.http.spec.ts`
- 测试：`backend/src/common/guards/jwt-auth.guard.spec.ts`、`backend/src/auth/auth.service.spec.ts`、`backend/src/auth/verification-code.service.spec.ts`（追加英文用例）

**接口：**
- 消费：任务 3.1 的 `t()`；任务 1.3 的 `runWithLanguage()`。
- 保持：`INVALID_CODE_MESSAGE`（`verification-code.service.ts` 导出，现有测试在用）和 `DAILY_LIMIT_MESSAGE`（`feedback.constants.ts`）继续导出，值取自目录里的中文，现有测试不用改。

- [ ] **步骤 1：写失败测试**

新建 `backend/src/auth/auth.language.http.spec.ts`，覆盖规格里"未登录的接口按请求头返回对应语言"和"英文请求收到英文邮件"：

```ts
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { setupApp } from '../app.setup';
import { AuthController } from './auth.controller';
import { AUTH_THROTTLE_OPTIONS } from './auth.throttle';
import { AuthService } from './auth.service';
import { VerificationCode } from './entities/verification-code.entity';
import { VerificationCodeService } from './verification-code.service';
import { createTestDataSource, destroyTestDataSource } from './testing/test-db';
import { FakeEmailSender } from './testing/fake-email-sender';

vi.setConfig({ testTimeout: 20_000 });

const ds: DataSource | null = await createTestDataSource([VerificationCode]);

describe.skipIf(!ds)('公开认证接口按请求语言返回提示', () => {
  let app: NestExpressApplication;
  let baseUrl: string;
  let email: FakeEmailSender;
  let ipCounter = 0;

  const sendCode = (headers: Record<string, string> = {}) =>
    request(baseUrl)
      .post('/api/auth/email/send-code')
      .set('X-Forwarded-For', `10.9.0.${++ipCounter}`)
      .set(headers)
      .send({ email: 'alice@example.com', purpose: 'register' });

  beforeAll(async () => {
    email = new FakeEmailSender();
    const codes = new VerificationCodeService(
      ds!.getRepository(VerificationCode),
      email,
      new ConfigService({ jwt: { secret: 'test-secret' } }),
    );
    const moduleRef = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot(AUTH_THROTTLE_OPTIONS)],
      controllers: [AuthController],
      providers: [{ provide: AuthService, useValue: { sendCode: (_email: string, purpose: 'register') => codes.issue('alice@example.com', purpose) } }],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    setupApp(app);
    await app.listen(0);
    baseUrl = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
    await destroyTestDataSource(ds);
  });

  beforeEach(async () => {
    await ds!.query('TRUNCATE auth_verification_codes RESTART IDENTITY');
    email.sent = [];
  });

  it('英文请求：邮件是英文，冷却期内再请求得到英文的 429，剩余秒数是数字', async () => {
    const first = await sendCode({ 'Accept-Language': 'en' });
    expect(first.status).toBe(200);
    expect(email.sent[0].subject).toBe('[mysecretary] Verification code');
    expect(email.sent[0].text).toContain('signing up for a mysecretary account');
    expect(email.sent[0].text).toContain('valid for 10 minutes');

    const second = await sendCode({ 'Accept-Language': 'en' });
    expect(second.status).toBe(429);
    expect(second.body.message).toMatch(/^You're requesting codes too fast\. Try again in \d+ seconds\.$/);
    expect(typeof second.body.retryAfterSeconds).toBe('number');
    expect(email.sent).toHaveLength(1);
  });

  it('没有语言信息：中文邮件和中文提示，与之前一致', async () => {
    await sendCode();
    expect(email.sent[0].subject).toBe('【我的秘书】验证码');
    expect(email.sent[0].text).toContain('注册「我的秘书」账号');

    const second = await sendCode();
    expect(second.status).toBe(429);
    expect(second.body.message).toMatch(/^发送太频繁，请 \d+ 秒后再试$/);
  });

  it('不支持的语言按中文处理，不报错', async () => {
    const res = await sendCode({ 'Accept-Language': 'fr-FR' });
    expect(res.status).toBe(200);
    expect(email.sent[0].subject).toBe('【我的秘书】验证码');
  });
});
```

在 `jwt-auth.guard.spec.ts` 的 `describe` 里追加：

```ts
  it('缺少 Authorization header：英文请求得到英文提示', async () => {
    const { context } = contextWith({});
    await runWithRequest('en', async () => {
      await expect(guard.canActivate(context)).rejects.toThrow('Missing Authorization header');
    });
  });

  it('token 无效：英文请求得到英文提示，中文请求不变', async () => {
    const { context } = contextWith(bearer('garbage'));
    await runWithRequest('en', async () => {
      await expect(guard.canActivate(context)).rejects.toThrow('Invalid or expired token');
    });
    await expect(guard.canActivate(context)).rejects.toThrow('token 无效或已过期');
  });
```

在 `verification-code.service.spec.ts` 的 `describe('issue'` 同级追加一个新 `describe`：

```ts
  describe('按请求语言', () => {
    it('英文请求发英文邮件，验证码照样是 6 位数字', async () => {
      await runWithLanguage('en', () => service.issue(EMAIL, 'reset_password'));
      expect(email.sent[0].subject).toBe('[mysecretary] Verification code');
      expect(email.sent[0].text).toContain('resetting your mysecretary password');
      expect(email.lastCode()).toMatch(/^\d{6}$/);
    });

    it('验证码错误的提示按请求语言，中文常量不变', async () => {
      await service.issue(EMAIL, 'register');
      await expect(runWithLanguage('en', () => service.verify(EMAIL, 'register', '000000'))).rejects.toThrow(
        'The verification code is incorrect or has expired.',
      );
      await expect(service.verify(EMAIL, 'register', '000000')).rejects.toThrow(INVALID_CODE_MESSAGE);
    });
  });
```

文件顶部加 `import { runWithLanguage } from '../i18n/language-context';`。

在 `auth.service.spec.ts` 的 `describe('login'` 里追加：

```ts
    it('邮箱或密码错误：英文请求得到英文提示', async () => {
      await registerUser();
      await expect(runWithLanguage('en', () => service.login(EMAIL, 'wrong-Pass1'))).rejects.toThrow(
        'Incorrect email or password',
      );
    });
```

- [ ] **步骤 2：运行，确认失败**

```bash
cd backend && npx vitest run src/auth src/common/guards
```

预期：新增用例失败（得到中文）。

- [ ] **步骤 3：改源码**

`auth/email.util.ts`：

```ts
import { t } from '../i18n/messages';
```

```ts
    throw new BadRequestException(t('auth.invalidEmail'));
```

`auth/password-rules.ts`：

```ts
import { t } from '../i18n/messages';
```

```ts
  if (password.length < PASSWORD_MIN_LENGTH) return t('auth.passwordTooShort', { min: PASSWORD_MIN_LENGTH });
  if (password.length > PASSWORD_MAX_LENGTH) return t('auth.passwordTooLong', { max: PASSWORD_MAX_LENGTH });
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return t('auth.passwordNeedsBoth');
```

`auth/auth.service.ts`：加 `import { t } from '../i18n/messages';`；删除 `const LOGIN_FAILED_MESSAGE = '邮箱或密码错误';`，其使用处改 `t('auth.loginFailed')`（`grep -n LOGIN_FAILED_MESSAGE` 找全）；两处 `ConflictException('该邮箱已注册')` → `ConflictException(t('auth.emailTaken'))`；锁定消息 `message: t('auth.locked', { minutes: Math.ceil(seconds / 60) })`；`UnauthorizedException('refresh token 已过期，请重新登录')` → `UnauthorizedException(t('auth.refreshExpired'))`。

`auth/verification-code.service.ts`：

```ts
import { MESSAGES, t } from '../i18n/messages';
import { currentLanguage } from '../i18n/language-context';

export const INVALID_CODE_MESSAGE = MESSAGES['auth.codeInvalid'].zh;
```

删除 `PURPOSE_TEXT`；`issue` 里：

```ts
        throw this.tooManyRequests(t('auth.codeTooFrequent', { seconds }), seconds);
```

```ts
        throw this.tooManyRequests(t('auth.codeTooMany'), Math.ceil(waitMs / 1000));
```

```ts
        await this.emailSender.send({
          to: email,
          subject: t('email.verification.subject'),
          text: t('email.verification.body', { purpose: t(`email.purpose.${purpose}`), code }),
        });
```

```ts
        throw new ServiceUnavailableException(t('auth.mailFailed'));
```

```ts
  private invalid(): BadRequestException {
    return new BadRequestException(t('auth.codeInvalid'));
  }
```

（日志 `this.logger.error('验证码邮件发送失败 …')` 保持中文。`currentLanguage` 这行 import 若没用到就不要加。）

`tasks/tasks.service.ts`：`NotFoundException(t('task.notFound'))`；`BadRequestException(task.level !== 4 ? t('task.onlyDayCheckable') : t('task.cancelledNotCheckable'))`。`tasks/tasks.controller.ts`：`return { error: t('task.notFound') };`、`throw new NotFoundException(t('task.notFound'));`。`chat/quota.service.ts`：`ForbiddenException(t('chat.planningInProgress'))`。

`chat/chat.controller.ts`：

```ts
  @MaxLength(500, { message: () => t('chat.tooLong') })
```

```ts
        res.write(`data: ${JSON.stringify({ type: 'error', message: t('chat.llmFailed') })}\n\n`);
```

`common/guards/jwt-auth.guard.ts`：`UnauthorizedException(t('auth.missingAuthHeader'))`、`UnauthorizedException(t('auth.tokenInvalid'))`。`users/users.controller.ts`：`message: t('user.accountDeleted')`。`feedback/feedback.constants.ts`：`export const DAILY_LIMIT_MESSAGE = MESSAGES['feedback.dailyLimit'].zh;`，使用它的地方（`grep -rn DAILY_LIMIT_MESSAGE src`）改成 `t('feedback.dailyLimit')`，测试里仍用常量。每个文件都加 `import { t } from '<相对路径>/i18n/messages';`。

- [ ] **步骤 4：运行，确认通过，并确认没有遗漏**

```bash
cd backend && npm test && npm run lint
grep -rnP "(Exception|HttpException)\(.*[\x{4e00}-\x{9fff}]" src --include='*.ts' --exclude='*.spec.ts' --exclude-dir=testing | grep -vE "billing/|feedback-sync|robot/|arm/|camera/"
```

预期：测试全部通过；最后一条 `grep` 没有输出（支付、反馈同步、机器人这些不在范围内的路径已被排除）。

- [ ] **步骤 5：提交**

```bash
git add backend/src
git commit -m "$(cat <<'EOF'
面向用户的后端报错按请求语言返回，验证码邮件同步支持英文

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

## 任务 3.3：验证码邮件按语言

邮件主题和正文的实现与测试已经在任务 3.2 里一起完成（`email.verification.*` 和 `email.purpose.*` 在消息目录里，`verification-code.service.ts` 用 `t()` 组装，`auth.language.http.spec.ts` 和 `verification-code.service.spec.ts` 覆盖了英文、中文和不支持语言三种情况）。这个任务只做收尾核对。

**文件：**
- 测试：`backend/src/email/email.spec.ts`

- [ ] **步骤 1：核对 SES 发送器不依赖中文**

```bash
cd backend && grep -n "Charset\|UTF" src/email/ses-email-sender.ts
```

预期：主题和正文都按 `UTF-8` 编码（中文邮件在用，英文同样适用）。如果主题或正文没有指定 `Charset: 'UTF-8'`，补上并在 `email.spec.ts` 里加一个用例，断言英文主题 `[mysecretary] Verification code` 被原样传给 SES 客户端。

- [ ] **步骤 2：验证两种语言的邮件文本完整**

```bash
cd backend && npx vitest run src/auth/verification-code.service.spec.ts src/auth/auth.language.http.spec.ts src/email
```

预期：全部通过。手工看一眼两份正文（`MESSAGES['email.verification.body']`）：中文含"10 分钟内有效"和"如非本人操作，请忽略这封邮件"，英文含 `valid for 10 minutes` 和 `If this wasn't you, please ignore this email.`。

- [ ] **步骤 3：如果步骤 1 有改动就提交**

```bash
git add backend/src/email
git commit -m "$(cat <<'EOF'
确认邮件主题和正文以 UTF-8 发送，补英文主题的测试

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

没有改动就不提交。

---

## 任务 3.4：`legal_documents.language`

**文件：**
- 新建：`backend/migrations/2026-12-19-legal-language.sql`、`backend/src/legal/legal-language.migration.spec.ts`、`backend/src/legal/legal.service.spec.ts`
- 修改：`backend/src/legal/entities/legal-document.entity.ts`、`legal.service.ts`、`legal.controller.ts`、`legal.seed.ts`、`legal.seed.spec.ts`

**接口：**
- 产出：`LegalDocument.language`；`LegalService.getDocument(type, language?)` 返回 `{ version, html, language }`；`LegalSeed` 对（类型 × 语言）分别发布。

- [ ] **步骤 1：写迁移测试** `backend/src/legal/legal-language.migration.spec.ts`

```ts
import { describe, it, expect, afterAll, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';

const SQL = readFileSync(join(__dirname, '../../migrations/2026-12-19-legal-language.sql'), 'utf8');
const ds: DataSource | null = await createTestDataSource([]);

describe.skipIf(!ds)('2026-12-19-legal-language.sql', () => {
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    await ds!.query('DROP TABLE IF EXISTS legal_documents');
  });

  const createTable = async () => {
    await ds!.query('CREATE TABLE legal_documents (id serial PRIMARY KEY, type varchar(10), version varchar(20), is_active boolean)');
    await ds!.query(`INSERT INTO legal_documents (type, version, is_active) VALUES ('terms', '2026-12-03', true)`);
  };
  const languages = async () =>
    ((await ds!.query('SELECT language FROM legal_documents ORDER BY id')) as { language: string }[]).map((r) => r.language);

  it('已有文档都落在 zh', async () => {
    await createTable();
    await ds!.query(SQL);
    expect(await languages()).toEqual(['zh']);
  });

  it('可以重复执行：不改变已有数据', async () => {
    await createTable();
    await ds!.query(SQL);
    await ds!.query(`UPDATE legal_documents SET language = 'en'`);
    await ds!.query(SQL);
    expect(await languages()).toEqual(['en']);
  });

  it('表不存在时什么都不做，不报错（迁移目录里没有这张表的建表 SQL）', async () => {
    await expect(ds!.query(SQL)).resolves.toBeDefined();
  });

  it('只接受 zh 和 en', async () => {
    await createTable();
    await ds!.query(SQL);
    await expect(ds!.query(`UPDATE legal_documents SET language = 'fr'`)).rejects.toThrow(/chk_legal_documents_language/);
  });

  it('文件小于 5000 字节', () => {
    expect(Buffer.byteLength(SQL)).toBeLessThan(5000);
  });
});
```

- [ ] **步骤 2：写服务测试** `backend/src/legal/legal.service.spec.ts`

```ts
import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { LegalDocument } from './entities/legal-document.entity';
import { LegalService } from './legal.service';
import { UsersService } from '../users/users.service';
import { runWithLanguage } from '../i18n/language-context';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';

vi.setConfig({ testTimeout: 20_000 });

const ds: DataSource | null = await createTestDataSource([LegalDocument]);

describe.skipIf(!ds)('LegalService 按语言读取', () => {
  const docs = () => ds!.getRepository(LegalDocument);
  const recordTermsConsent = vi.fn();
  let service: LegalService;

  const doc = (type: 'terms' | 'privacy', language: 'zh' | 'en', html: string, isActive = true) =>
    docs().create({ type, language, version: '2026-12-19', htmlContent: html, isActive });

  afterAll(async () => {
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    await ds!.query('TRUNCATE legal_documents RESTART IDENTITY');
    recordTermsConsent.mockReset();
    service = new LegalService(docs(), { recordTermsConsent } as unknown as UsersService);
  });

  it('按请求语言返回对应文档，并带上 language', async () => {
    await docs().save([doc('terms', 'zh', '中文协议'), doc('terms', 'en', 'English terms')]);
    expect(await runWithLanguage('en', () => service.getDocument('terms'))).toEqual({
      version: '2026-12-19',
      html: 'English terms',
      language: 'en',
    });
    expect(await service.getDocument('terms')).toMatchObject({ html: '中文协议', language: 'zh' });
  });

  it('请求的语言没有有效文档时回退中文，不返回 404', async () => {
    await docs().save([doc('terms', 'zh', '中文协议'), doc('terms', 'en', 'old English', false)]);
    const result = await runWithLanguage('en', () => service.getDocument('terms'));
    expect(result).toMatchObject({ html: '中文协议', language: 'zh' });
  });

  it('任何语言都没有有效文档时是 404', async () => {
    await expect(service.getDocument('privacy')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('版本接口与语言无关，只看中文文档', async () => {
    await docs().save([
      doc('terms', 'zh', 'a'),
      doc('privacy', 'zh', 'b'),
      docs().create({ type: 'terms', language: 'en', version: '2099-01-01', htmlContent: 'c', isActive: true }),
    ]);
    expect(await runWithLanguage('en', () => service.getVersion())).toEqual({
      termsVersion: '2026-12-19',
      privacyVersion: '2026-12-19',
    });
  });

  it('同意版本与语言无关：英文界面同意当前版本成功', async () => {
    await docs().save([doc('terms', 'zh', 'a'), doc('terms', 'en', 'b')]);
    await expect(runWithLanguage('en', () => service.agreeToTerms('7', '2026-12-19'))).resolves.toEqual({ success: true });
    expect(recordTermsConsent).toHaveBeenCalledWith('7', '2026-12-19');
  });

  it('版本号不对仍然是 400', async () => {
    await docs().save([doc('terms', 'zh', 'a')]);
    await expect(service.agreeToTerms('7', 'old')).rejects.toThrow('Invalid or outdated version');
  });
});
```

- [ ] **步骤 3：改 `legal.seed.spec.ts` 里依赖旧结构的地方**

- `seedFile` 辅助改成 `const seedFile = (type: string, language = 'zh') => fs.readFileSync(path.join(__dirname, 'seeds', \`${type}.${language}.html\`), 'utf8');`；`activeOf` 加语言参数 `activeOf(type, language = 'zh')`，查询里加 `language`。
- "seeds both documents at the current version when the table is empty"：期望总行数改成 `4`，并对 `zh`、`en` 各检查两种类型的 `version` 和 `htmlContent`。
- "upgrades an existing database"：旧记录没有 `language`，`create` 时显式写 `language: 'zh'`；期望总行数从 4 改成 `6`（旧 2 条 + 新中文 2 条 + 新英文 2 条）。
- "does not write anything when the current version is already active"：期望行数 `4`。
- "upgrades only the type whose active version is out of date"：两条已有记录加 `language: 'zh'`，期望总行数从 3 改成 `5`，且英文两份被补发。
- 文件末尾 `describe('legal seed content'` 里所有 `read('terms.html')`、`read('privacy.html')`、`['terms.html', 'privacy.html']` 改成 `terms.zh.html`、`privacy.zh.html`。
- 新增：

```ts
  it('只补发缺少的英文版：版本号不变，不动中文记录', async () => {
    await docs().save([
      docs().create({ type: 'terms', language: 'zh', version: LEGAL_CURRENT_VERSION, htmlContent: 'KEEP ZH TERMS', isActive: true }),
      docs().create({ type: 'privacy', language: 'zh', version: LEGAL_CURRENT_VERSION, htmlContent: 'KEEP ZH PRIVACY', isActive: true }),
    ]);

    await run();

    expect((await activeOf('terms'))[0].htmlContent).toBe('KEEP ZH TERMS');
    expect((await activeOf('privacy'))[0].htmlContent).toBe('KEEP ZH PRIVACY');
    for (const type of ['terms', 'privacy'] as const) {
      const en = await activeOf(type, 'en');
      expect(en).toHaveLength(1);
      expect(en[0].version).toBe(LEGAL_CURRENT_VERSION);
    }
    expect(await docs().count()).toBe(4);
  });
```

- [ ] **步骤 4：运行，确认失败**

```bash
cd backend && npx vitest run src/legal
```

预期：编译或运行失败（`language` 属性、`*.zh.html` 种子文件、迁移文件都还不存在）。

- [ ] **步骤 5：实现**

`backend/migrations/2026-12-19-legal-language.sql`：

```sql
-- legal_documents.language：协议文档的语言（zh / en），已有文档都是中文。
-- 这张表在迁移目录里没有建表 SQL，所以只在表存在时才改；可以重复执行。
BEGIN;

DO $$
BEGIN
  IF to_regclass('public.legal_documents') IS NOT NULL THEN
    ALTER TABLE legal_documents ADD COLUMN IF NOT EXISTS language varchar(5) NOT NULL DEFAULT 'zh';
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_legal_documents_language') THEN
      ALTER TABLE legal_documents ADD CONSTRAINT chk_legal_documents_language CHECK (language IN ('zh', 'en'));
    END IF;
  END IF;
END $$;

COMMIT;
```

`legal-document.entity.ts` 里 `type` 列之后加：

```ts
  @Column({ type: 'varchar', length: 5, default: 'zh' })
  language: 'zh' | 'en';
```

`legal.service.ts`：

```ts
import { currentLanguage } from '../i18n/language-context';
import { Language } from '../i18n/language';
```

```ts
  // 请求的语言还没有有效文档时回退中文：用户永远能看到一份协议
  private async findActive(type: LegalDocumentType, language: Language) {
    const wanted = await this.docRepo.findOne({ where: { type, language, isActive: true } });
    if (wanted || language === 'zh') return wanted;
    return this.docRepo.findOne({ where: { type, language: 'zh', isActive: true } });
  }

  async getDocument(type: LegalDocumentType, language: Language = currentLanguage()) {
    const doc = await this.findActive(type, language);
    if (!doc) throw new NotFoundException(`No active ${type} document found`);
    return { version: doc.version, html: doc.htmlContent, language: doc.language };
  }

  // 中英文档版本号恒相同，版本和同意都只看中文那份
  async getVersion() {
    const [terms, privacy] = await Promise.all([this.findActive('terms', 'zh'), this.findActive('privacy', 'zh')]);
    return {
      termsVersion: terms?.version ?? null,
      privacyVersion: privacy?.version ?? null,
    };
  }

  async agreeToTerms(userId: string, version: string) {
    const doc = await this.findActive('terms', 'zh');
    if (!doc || doc.version !== version) {
      throw new BadRequestException('Invalid or outdated version');
    }
    await this.usersService.recordTermsConsent(userId, version);
    return { success: true };
  }
```

`legal.controller.ts` 不用改（`getDocument` 默认取 `currentLanguage()`）。

`legal.seed.ts`：

```ts
import { Language } from '../i18n/language';
```

```ts
// 改任何一份协议（中文或英文）的内容时，必须同时改另一种语言并升这个版本号：
// 四份文档共用它，已有数据库只有在某份文档的生效版本与它不一致时才会发布新版本，
// 并触发客户端的"重新确认协议"流程。只补发缺少的语言版本不需要升版本号。
export const LEGAL_CURRENT_VERSION = '2026-12-03';

const TYPES: LegalDocumentType[] = ['terms', 'privacy'];
const LANGUAGES: Language[] = ['zh', 'en'];
```

```ts
  async onModuleInit() {
    for (const language of LANGUAGES) {
      for (const type of TYPES) {
        const active = await this.repo.findOne({ where: { type, language, isActive: true } });
        if (active?.version === LEGAL_CURRENT_VERSION) continue;

        const htmlContent = fs.readFileSync(path.join(__dirname, 'seeds', `${type}.${language}.html`), 'utf8');
        await this.repo.manager.transaction(async (manager) => {
          await manager.update(LegalDocument, { type, language, isActive: true }, { isActive: false });
          await manager.insert(LegalDocument, { type, language, version: LEGAL_CURRENT_VERSION, htmlContent, isActive: true });
        });
      }
    }
  }
```

种子文件改名（保留 git 历史）：

```bash
cd backend/src/legal/seeds && git mv terms.html terms.zh.html && git mv privacy.html privacy.zh.html
```

`LegalSeed` 现在启动时会读 `*.en.html`，而真正的英文译文要到任务 3.5 才有。为了让 3.4 的提交自身完整、测试能跑，**这一步先把中文文件复制成占位的英文文件并一起提交**：

```bash
cd backend/src/legal/seeds && cp terms.zh.html terms.en.html && cp privacy.zh.html privacy.en.html
```

这两个占位文件里是中文，**只允许存在于 3.4 和 3.5 这两次相邻的提交之间**，3.5 会整体替换它们；3.5 的"英文版没有汉字"测试保证占位文件不可能被合并。3.4 的提交信息要写明"英文文件是占位，下一个提交替换"。两个任务必须在同一个 PR 里合并，不要单独发布 3.4。

- [ ] **步骤 6：运行，确认通过**

```bash
cd backend && npx vitest run src/legal && npm run lint
```

预期：通过。

- [ ] **步骤 7：提交**

```bash
git add backend/migrations/2026-12-19-legal-language.sql backend/src/legal
git commit -m "$(cat <<'EOF'
协议文档增加语言维度：按请求语言读取、缺英文时回退中文，补发英文版不升版本号

英文种子文件暂时是中文占位，下一个提交用译文替换。

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

## 任务 3.5：起草英文协议

**文件：**
- 新建：`backend/src/legal/seeds/terms.en.html`、`privacy.en.html`
- 新建：`openspec/changes/add-ui-i18n-language/legal-review.md`（需要律师确认的条款清单）
- 修改：`backend/src/legal/legal.seed.spec.ts`（英文内容测试）

**说明：**中文版有 14 条用户协议（约 15 KB）和 9 节隐私政策（约 12.7 KB）。英文版只做**忠实译本**：条款数量、顺序、表格、列表、加粗都和中文版一一对应，不增删条款。这不是法律意见。

- [ ] **步骤 1：用最强的模型起草**。派一个子 agent，`model: 'fable'`（不可用时用 `opus`），给它下面这份完整的任务说明，让它写文件并返回审阅清单：

```
你要为「我的秘书」（英文名 mysecretary）起草两份英文法律文本，作为已有中文文本的忠实译本。

输入（只读）：
- backend/src/legal/seeds/terms.zh.html（用户协议，14 条）
- backend/src/legal/seeds/privacy.zh.html（隐私政策，9 节）

输出：
1. 写入 backend/src/legal/seeds/terms.en.html 和 privacy.en.html。
2. 写入 openspec/changes/add-ui-i18n-language/legal-review.md：列出你认为需要律师确认的条款，每条写"条款位置、为什么需要确认、你采用的译法"。

硬性规则：
- HTML 骨架与中文文件完全相同：标签、属性、<style>、表格结构、列表层级、加粗位置一一对应；只翻译文本节点和 title 之类的属性值。不要增加、删除或合并任何条款、列表项、表格行。
- 条款编号用英文习惯："Article 1"、"Section 1"；中文的"第一条"译为 "Article 1"，"（五）"译为 "(5)"。
- 保留所有专有名称：Amazon Web Services（新加坡区域）、DeepSeek、Amazon SES、Alipay、Apple；"支付宝"一律 Alipay。
- 中国法律法规用英文通用译名并在首次出现时括注原文，例如 Personal Information Protection Law of the People's Republic of China（《中华人民共和国个人信息保护法》）。
- "点数"译 points，"毫点"不出现在协议里就不用管；"我们"译 we/us，"您"译 you。
- 数字、金额、期限、联系方式一字不改（如"两个月"译 two months，"10 分钟"译 10 minutes）。
- 语气：正式、清楚、不夸大；不要为了顺口而改变义务或权利的强弱（"应当/必须"译 shall/must，"可以"译 may）。
- 英文文件里不能出现任何汉字（括注的中国法律名称除外时也要用拼音或英文，不要留汉字）。
- 用户协议第五条（五）的退款规则必须逐句对应，因为 App 界面里有四条同样内容的退款规则（见 frontend/lib/l10n/app_en.arb 的 refundRule1 到 refundRule4），两处措辞要一致；如果你认为 ARB 里的措辞需要调整，在 legal-review.md 里说明建议的统一写法。

完成后返回：两个文件的路径、各自的 <h1>/<h2>/<h3>/<p>/<li>/<table>/<tr> 数量（与中文版对比）、legal-review.md 的路径。
```

- [ ] **步骤 2：写英文内容测试**，在 `legal.seed.spec.ts` 末尾的 `describe('legal seed content'` 之后追加：

```ts
describe('English legal documents', () => {
  const read = (name: string) => fs.readFileSync(path.join(__dirname, 'seeds', name), 'utf8');
  const count = (html: string, tag: string) => (html.match(new RegExp(`<${tag}[\\s>]`, 'gi')) ?? []).length;
  const TAGS = ['h1', 'h2', 'h3', 'p', 'li', 'ul', 'ol', 'table', 'tr', 'td', 'th', 'strong'];

  it.each(['terms', 'privacy'])('%s：结构与中文版一一对应', (type) => {
    const zh = read(`${type}.zh.html`);
    const en = read(`${type}.en.html`);
    for (const tag of TAGS) expect(count(en, tag), `${type} <${tag}>`).toBe(count(zh, tag));
  });

  it.each(['terms', 'privacy'])('%s：英文版没有汉字', (type) => {
    expect(read(`${type}.en.html`)).not.toMatch(/[\u4e00-\u9fff]/);
  });

  it('如实说明数据存放在新加坡、位于中国大陆以外，不再提阿里云或微信', () => {
    for (const name of ['privacy.en.html', 'terms.en.html']) {
      const html = read(name);
      expect(html).toContain('Singapore');
      expect(html).toMatch(/outside (of )?(mainland )?China/i);
      expect(html).not.toMatch(/Alibaba|Aliyun|WeChat|Tenpay/i);
    }
  });

  it('列出每一个处理个人信息的第三方，并提到支付宝', () => {
    const privacy = read('privacy.en.html');
    for (const party of ['Amazon Web Services', 'DeepSeek', 'Amazon SES', 'Alipay', 'Apple']) {
      expect(privacy, party).toContain(party);
    }
    expect(read('terms.en.html')).toContain('Alipay');
  });

  it('描述邮箱注册和密码的加盐哈希', () => {
    expect(read('terms.en.html')).toMatch(/email/i);
    expect(read('privacy.en.html')).toMatch(/salted hash/i);
  });
});
```

- [ ] **步骤 3：运行，确认通过**

```bash
cd backend && npx vitest run src/legal
```

预期：通过。如果结构测试失败，把失败的标签数量发给起草的 agent（用 `SendMessage` 继续同一个 agent）让它对齐，不要自己改译文。

- [ ] **步骤 4：对账 App 里的退款规则**

```bash
grep -n "refundRule[1-4]" frontend/lib/l10n/app_en.arb
grep -n -i "refund" backend/src/legal/seeds/terms.en.html | head -20
```

逐句比对用户协议第五条（五）的英文和 `app_en.arb` 的四条规则；措辞不同时按 `legal-review.md` 里的建议统一（改 ARB，不改协议译文），改完 `cd frontend && flutter gen-l10n && flutter test test/billing_page_test.dart`。

- [ ] **步骤 5：启动后确认四份文档版本号相同**

```bash
cd backend && npm run start:dev
# 另一个终端
curl -s -H 'Accept-Language: en' localhost:3000/api/legal/terms | jq '{version, language, head: (.html | .[0:60])}'
curl -s localhost:3000/api/legal/terms | jq '{version, language}'
curl -s localhost:3000/api/legal/version
```

预期：英文请求返回 `language: "en"`，不带头返回 `language: "zh"`，两个 `version` 相同，且等于 `/legal/version` 里的 `termsVersion`。

- [ ] **步骤 6：提交，并把 `legal-review.md` 的位置告诉用户**

```bash
git add backend/src/legal openspec/changes/add-ui-i18n-language/legal-review.md frontend/lib/l10n
git commit -m "$(cat <<'EOF'
新增英文版用户协议和隐私政策（忠实译本），列出需要律师确认的条款

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

## 任务 3.6：客户端协议页端到端

**文件：**
- 测试：`frontend/test/legal_language_test.dart`（新建）

- [ ] **步骤 1：写测试**

```dart
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/legal_service.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/fake_http.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late FakeHttp http;

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
    http = FakeHttp()..body = {'version': '2026-12-03', 'html': '<p>x</p>', 'language': 'en'};
    ApiService().init(httpClientAdapter: http);
  });
  tearDown(() => AppLanguage.current = 'zh');

  test('英文界面读取协议时带 Accept-Language: en', () async {
    AppLanguage.current = 'en';
    final terms = await LegalService().fetchTerms();
    await LegalService().fetchPrivacy();
    expect(terms['language'], 'en');
    expect(http.requests.map((r) => r.headers['Accept-Language']), ['en', 'en']);
    expect(http.requests.map((r) => r.path), ['/legal/terms', '/legal/privacy']);
  });

  test('已确认的版本不记语言：切换语言后仍是已确认', () async {
    final service = LegalService();
    await service.setLatestKnownTermsVersion('2026-12-03');
    AppLanguage.current = 'en';
    await service.agreeToTerms('2026-12-03');
    AppLanguage.current = 'zh';

    expect(await service.getLocalAgreedVersion(), '2026-12-03');
    expect(await service.getLocalAgreedVersion(), await service.getLatestKnownTermsVersion());
  });

  test('同意接口的请求体只有版本号，没有语言', () async {
    AppLanguage.current = 'en';
    await LegalService().agreeToTerms('2026-12-03');
    final post = http.requests.singleWhere((r) => r.path == '/legal/agree');
    expect(post.data, {'version': '2026-12-03'});
  });
}
```

- [ ] **步骤 2：运行并提交**

```bash
cd frontend && flutter test test/legal_language_test.dart && flutter analyze && flutter test
git add frontend/test/legal_language_test.dart
git commit -m "$(cat <<'EOF'
补协议页的语言测试：英文读英文版，切换语言不触发重新确认

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

预期：通过。如果 `FakeHttp` 对 `/legal/agree` 的 POST 返回的 body 不满足 `legalAgree`（它不读返回值，应无影响），按报错调整 `http.body`。

- [ ] **步骤 3：第 3 片收尾**

```bash
cd backend && npm test && npm run lint
cd ../frontend && flutter analyze && flutter test
```

预期：全部通过。手工再确认一次：英文界面下注册页点用户协议，页面显示英文版；在英文界面同意后切换为中文，不会弹出"协议更新"页。把结果写进 PR 描述。第 3 片完成，可以开 PR。
