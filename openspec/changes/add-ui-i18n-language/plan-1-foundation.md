# 第 1 片：语言偏好与基础设施 实现计划

> **给执行计划的 agent：** 必须使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 逐任务执行。步骤用复选框（`- [ ]`）跟踪。

**目标：** 用户能在"我的"页和登录页切换中文/英文；选择经 `Accept-Language` 到达服务端并写入 `users.language`；Flutter 有本地化基础设施和防回归闸门。第 1 片结束时界面文案仍是中文为主，只有底部标签和语言入口已本地化。

**架构：** 后端：`users.language` 列 + `parseLanguage` + `AsyncLocalStorage` 请求上下文 + 注册时写入。前端：`flutter_localizations` + ARB；`LanguageNotifier` 决定当前语言并同步到静态的 `AppLanguage.current`，Dio 拦截器读它加请求头。

**技术栈：** NestJS、TypeORM、vitest、class-validator；Flutter、Riverpod `StateNotifierProvider`、`shared_preferences`、`gen-l10n`。

**规格：** `proposal.md`、`design.md`（D1–D8、D15）、`specs/user/language`、`specs/user/profile-settings`。总览和全局约束见 `plan.md`，这里复述最关键的几条：

## 全局约束（摘要，完整版见 `plan.md`）

- 语言值只有 `zh`、`en`；服务端一次请求的语言 = 请求头 ?? 用户记录 ?? `zh`；客户端当前语言 = 本机明确选择 ?? 服务端记录 ?? 系统语言（`languageCode == 'zh'` 用 `zh`，其余 `en`）。
- `users.language varchar(5) NOT NULL DEFAULT 'zh'`，`CHECK (language IN ('zh','en'))`；迁移可重复执行、小于 5000 字节。
- 没有请求上下文时 `currentLanguage()` 返回 `zh`，这样现有断言中文的后端测试不用改。
- Flutter 样式只用 `context.colors`、`AppText`、`AppRadius`。
- 提交信息用中文并带 `Co-Authored-By: Claude <noreply@anthropic.com>`。

---

## 任务 1.1：升级 `intl`、接入 `flutter_localizations`、生成本地化类

**文件：**
- 修改：`frontend/pubspec.yaml`、`frontend/pubspec.lock`
- 新建：`frontend/l10n.yaml`、`frontend/lib/l10n/app_zh.arb`、`frontend/lib/l10n/app_en.arb`
- 生成并提交：`frontend/lib/l10n/app_localizations.dart`、`app_localizations_zh.dart`、`app_localizations_en.dart`

**接口：**
- 产出：`AppLocalizations`（含 `supportedLocales`、`localizationsDelegates`、`of(context)`、`lookupAppLocalizations(Locale)`），键 `appName`、`tabChat`、`tabCalendar`、`tabMine`、`settingsLanguage`、`languageSheetTitle`。

- [ ] **步骤 1：记下改动前的基线**

```bash
cd frontend
flutter analyze 2>&1 | tail -5 | tee /tmp/analyze-before.txt
flutter test 2>&1 | tail -3 | tee /tmp/test-before.txt
```

预期：`test-before.txt` 末行是 `All tests passed!`；`analyze-before.txt` 里的告警数就是基线，之后不能增加。

- [ ] **步骤 2：改 `pubspec.yaml`**

在 `dependencies:` 里 `flutter:` 的下面加 `flutter_localizations`，把 `intl` 改成 `^0.20.3`；在文件末尾 `flutter:` 段加 `generate: true`：

```yaml
dependencies:
  flutter:
    sdk: flutter
  flutter_localizations:
    sdk: flutter
```

```yaml
  # 工具
  intl: ^0.20.3
  http: ^1.2.1
```

```yaml
flutter:
  uses-material-design: true
  generate: true
  assets:
    - assets/images/
    - assets/icons/
```

- [ ] **步骤 3：新建 `frontend/l10n.yaml`**

```yaml
arb-dir: lib/l10n
template-arb-file: app_zh.arb
output-localization-file: app_localizations.dart
output-class: AppLocalizations
nullable-getter: false
```

- [ ] **步骤 4：新建两份 ARB**

`frontend/lib/l10n/app_zh.arb`：

```json
{
  "@@locale": "zh",
  "appName": "我的秘书",
  "tabChat": "聊天",
  "tabCalendar": "日历",
  "tabMine": "我的",
  "settingsLanguage": "语言",
  "languageSheetTitle": "选择语言"
}
```

`frontend/lib/l10n/app_en.arb`：

```json
{
  "@@locale": "en",
  "appName": "mysecretary",
  "tabChat": "Chat",
  "tabCalendar": "Calendar",
  "tabMine": "Me",
  "settingsLanguage": "Language",
  "languageSheetTitle": "Choose language"
}
```

- [ ] **步骤 5：解析依赖并生成**

```bash
cd frontend
flutter pub get
flutter gen-l10n
git check-ignore lib/l10n/app_localizations.dart || echo "not ignored"
```

预期：`flutter pub get` 成功（`intl` 解析到 0.20.x，`pubspec.lock` 变化）；`lib/l10n/` 下出现三个生成文件；最后一行输出 `not ignored`。如果文件被忽略，删掉 `frontend/.gitignore` 里对应的行再提交。

- [ ] **步骤 6：回归**

```bash
cd frontend
flutter analyze 2>&1 | tail -5
flutter test 2>&1 | tail -3
```

预期：告警数不高于 `/tmp/analyze-before.txt`，测试末行 `All tests passed!`。如果 `table_calendar` 或 `DateFormat` 因 `intl` 升级出现编译错误，只做让它编译通过的最小修改，并在提交信息里写明。

- [ ] **步骤 7：提交**

```bash
git add frontend/pubspec.yaml frontend/pubspec.lock frontend/l10n.yaml frontend/lib/l10n
git commit -m "$(cat <<'EOF'
接入 flutter_localizations 并把 intl 升到 0.20.3，生成中英两份本地化资源

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

## 任务 1.2：后端 `users.language`

**文件：**
- 新建：`backend/migrations/2026-12-19-user-language.sql`
- 新建：`backend/src/users/user-language.migration.spec.ts`
- 新建：`backend/src/users/users.language.spec.ts`
- 修改：`backend/src/users/entities/user.entity.ts`（`timezone` 列之后）
- 修改：`backend/src/users/users.service.ts`（`UpdateSettingsDto`、`updateSettings`）
- 修改：`backend/src/users/users.controller.ts`（`getMe`）
- 修改：`backend/src/auth/auth-response.ts`（`toUserProfile`）
- 新建：`backend/src/auth/auth-response.spec.ts`

**接口：**
- 产出：`User.language: 'zh' | 'en'`；`UpdateSettingsDto.language?: 'zh' | 'en'`；`GET /users/me`、登录和注册响应里的 `user` 都多一个 `language`。

**为什么要改 `toUserProfile`：**登录和注册响应里的用户资料由它生成，如果不带 `language`，客户端会把缺失当成默认的 `zh`——英文手机上的新用户注册成功后，界面会立刻跳成中文。

- [ ] **步骤 1：写迁移的失败测试** `backend/src/users/user-language.migration.spec.ts`

```ts
import { describe, it, expect, afterAll, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';

const SQL = readFileSync(join(__dirname, '../../migrations/2026-12-19-user-language.sql'), 'utf8');
const ds: DataSource | null = await createTestDataSource([]);

describe.skipIf(!ds)('2026-12-19-user-language.sql', () => {
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    await ds!.query('DROP TABLE IF EXISTS users');
    await ds!.query('CREATE TABLE users (id bigserial PRIMARY KEY, email varchar(254))');
    await ds!.query(`INSERT INTO users (email) VALUES ('old@example.com')`);
  });

  const languages = async () =>
    ((await ds!.query('SELECT language FROM users ORDER BY id')) as { language: string }[]).map((r) => r.language);

  it('老账号落在默认值 zh', async () => {
    await ds!.query(SQL);
    expect(await languages()).toEqual(['zh']);
  });

  it('可以重复执行：第二次不改变已有数据', async () => {
    await ds!.query(SQL);
    await ds!.query(`UPDATE users SET language = 'en'`);
    await ds!.query(SQL);
    expect(await languages()).toEqual(['en']);
  });

  it('只接受 zh 和 en', async () => {
    await ds!.query(SQL);
    await expect(ds!.query(`UPDATE users SET language = 'fr'`)).rejects.toThrow(/chk_users_language/);
  });

  it('文件小于 5000 字节（admin-run-sql.sh 的上限约 5 KB）', () => {
    expect(Buffer.byteLength(SQL)).toBeLessThan(5000);
  });
});
```

- [ ] **步骤 2：写用户语言的失败测试** `backend/src/users/users.language.spec.ts`

```ts
import { describe, it, expect, afterAll, beforeEach } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { DataSource } from 'typeorm';
import { User } from './entities/user.entity';
import { UpdateSettingsDto, UsersService } from './users.service';
import { UsersController } from './users.controller';
import { AccountPurgeService } from './account-purge.service';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';

const ds: DataSource | null = await createTestDataSource([User]);

describe('UpdateSettingsDto.language', () => {
  it.each(['zh', 'en'])('接受 %s', async (language) => {
    expect(await validate(plainToInstance(UpdateSettingsDto, { language }))).toHaveLength(0);
  });

  it.each(['fr', 'zh-CN', '', 1])('拒绝 %j', async (language) => {
    const errors = await validate(plainToInstance(UpdateSettingsDto, { language }));
    expect(errors.map((e) => e.property)).toEqual(['language']);
  });

  it('不传 language 也合法', async () => {
    expect(await validate(plainToInstance(UpdateSettingsDto, {}))).toHaveLength(0);
  });
});

describe.skipIf(!ds)('用户语言', () => {
  let service: UsersService;

  afterAll(async () => {
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    await ds!.query('TRUNCATE users RESTART IDENTITY CASCADE');
    service = new UsersService(ds!.getRepository(User), {} as AccountPurgeService);
  });

  const createUser = () => ds!.getRepository(User).save(ds!.getRepository(User).create({ email: 'a@example.com' }));

  it('新用户的语言默认是 zh', async () => {
    const user = await createUser();
    expect((await service.findById(user.id))!.language).toBe('zh');
  });

  it('更新语言只改语言，其余设置不变', async () => {
    const user = await createUser();
    const updated = await service.updateSettings(user.id, { language: 'en' });
    expect(updated.language).toBe('en');
    expect(updated.timezone).toBe(user.timezone);
    expect(updated.voiceReplyEnabled).toBe(user.voiceReplyEnabled);
  });

  it('不传 language 时不改语言', async () => {
    const user = await createUser();
    await service.updateSettings(user.id, { language: 'en' });
    const updated = await service.updateSettings(user.id, { voiceReplyEnabled: false });
    expect(updated.language).toBe('en');
  });

  it('GET /users/me 返回 language', async () => {
    const user = await createUser();
    const updated = await service.updateSettings(user.id, { language: 'en' });
    const me = new UsersController(service).getMe(updated);
    expect(me.language).toBe('en');
    expect(me).not.toHaveProperty('email');
  });
});
```

- [ ] **步骤 2b：写登录响应的失败测试** `backend/src/auth/auth-response.spec.ts`

```ts
import { describe, it, expect } from 'vitest';
import { User } from '../users/entities/user.entity';
import { toAuthResponse, toUserProfile } from './auth-response';

const user = {
  id: '7',
  nickname: 'a',
  avatarUrl: null,
  voiceReplyEnabled: true,
  nightSummaryTime: '21:00:00',
  morningGreetingTime: '07:00:00',
  sleepStartTime: '23:00',
  sleepEndTime: '07:00',
  workStartTime: '09:00',
  workEndTime: '18:00',
  timezone: 'Asia/Shanghai',
  language: 'en',
  passwordHash: 'SECRET-HASH',
} as unknown as User;

describe('toUserProfile', () => {
  it('包含 language：客户端没有本机选择时据此显示，缺失会被当成 zh', () => {
    expect(toUserProfile(user).language).toBe('en');
    expect(toAuthResponse({ accessToken: 'a', refreshToken: 'r', user, isNew: true }).user.language).toBe('en');
  });

  it('仍然不包含凭证', () => {
    const body = JSON.stringify(toAuthResponse({ accessToken: 'a', refreshToken: 'r', user, isNew: false }));
    expect(body).not.toContain('SECRET-HASH');
    expect(body).not.toContain('passwordHash');
  });
});
```

- [ ] **步骤 3：运行，确认失败**

```bash
cd backend && npx vitest run src/users/user-language.migration.spec.ts src/users/users.language.spec.ts src/auth/auth-response.spec.ts
```

预期：失败。迁移文件不存在（`ENOENT`）；`User` 上没有 `language`，DTO 校验用例和登录响应用例也失败。

- [ ] **步骤 4：写迁移** `backend/migrations/2026-12-19-user-language.sql`

```sql
-- users.language：界面、助手和邮件使用的语言（zh / en）。老账号落在默认值 zh。
-- 只加列，带默认值；可以重复执行。
BEGIN;

ALTER TABLE users ADD COLUMN IF NOT EXISTS language varchar(5) NOT NULL DEFAULT 'zh';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_users_language') THEN
    ALTER TABLE users ADD CONSTRAINT chk_users_language CHECK (language IN ('zh', 'en'));
  END IF;
END $$;

COMMIT;
```

- [ ] **步骤 5：实体、DTO、服务、控制器**

`backend/src/users/entities/user.entity.ts`，在 `timezone` 列后面加：

```ts
  @Column({ type: 'varchar', length: 5, default: 'zh' })
  language: 'zh' | 'en';
```

`backend/src/users/users.service.ts`：顶部 import 加 `IsIn`，DTO 加字段，`updateSettings` 加一行：

```ts
import { IsBoolean, IsIn, IsOptional, IsString } from 'class-validator';
```

（保留文件里已有的其他 import；`IsIn` 只是加进已有的 `class-validator` import 里。）

```ts
  @IsOptional() @IsString() timezone?: string;
  @IsOptional() @IsIn(['zh', 'en']) language?: 'zh' | 'en';
}
```

```ts
      ...(dto.timezone !== undefined && { timezone: dto.timezone }),
      ...(dto.language !== undefined && { language: dto.language }),
    });
```

`backend/src/users/users.controller.ts` 的 `getMe`，在 `timezone` 之后加：

```ts
      timezone: user.timezone,
      language: user.language,
```

`backend/src/auth/auth-response.ts` 的 `toUserProfile`，在 `timezone` 之后加：

```ts
    timezone: user.timezone,
    language: user.language,
```

- [ ] **步骤 6：运行，确认通过**

```bash
cd backend && npx vitest run src/users/user-language.migration.spec.ts src/users/users.language.spec.ts src/auth/auth-response.spec.ts src/auth && npm run lint
```

预期：全部通过，lint 无新增告警。若输出 `依赖数据库的测试将被跳过`，说明本机 PostgreSQL 没跑，先启动再重跑，否则迁移和服务用例没有真正执行。

- [ ] **步骤 7：提交**

```bash
git add backend/migrations/2026-12-19-user-language.sql backend/src/users backend/src/auth/auth-response.ts backend/src/auth/auth-response.spec.ts
git commit -m "$(cat <<'EOF'
用户记录增加语言字段：老账号默认中文，设置接口只接受 zh 和 en

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

## 任务 1.3：后端请求语言

**文件：**
- 新建：`backend/src/i18n/language.ts`、`language.spec.ts`、`language-context.ts`、`language-context.spec.ts`、`language.http.spec.ts`
- 修改：`backend/src/app.setup.ts`
- 修改：`backend/src/common/guards/jwt-auth.guard.ts`、`jwt-auth.guard.spec.ts`

**接口：**
- 产出：`type Language = 'zh' | 'en'`、`DEFAULT_LANGUAGE`、`parseLanguage(header: unknown): Language | null`；`languageMiddleware(req, res, next)`、`currentLanguage(): Language`、`setUserLanguage(value: unknown): void`、`runWithRequest<T>(header: Language | null, fn: () => T): T`、`runWithLanguage<T>(language: Language, fn: () => T): T`。后面所有后端任务都用 `currentLanguage()` 和 `runWithLanguage()`。

- [ ] **步骤 1：写失败测试** `backend/src/i18n/language.spec.ts`

```ts
import { describe, it, expect } from 'vitest';
import { parseLanguage } from './language';

describe('parseLanguage', () => {
  it.each([
    ['zh', 'zh'],
    ['en', 'en'],
    ['zh-CN', 'zh'],
    ['en-US', 'en'],
    ['EN', 'en'],
    [' en ', 'en'],
    ['en-US,en;q=0.9', 'en'],
    ['zh-Hans-CN;q=0.8', 'zh'],
  ])('%j 解析为 %s', (header, expected) => {
    expect(parseLanguage(header)).toBe(expected);
  });

  it.each(['fr', 'fr-FR,en;q=0.5', '', '*', 'english'])('不支持的 %j 解析为 null', (header) => {
    expect(parseLanguage(header)).toBeNull();
  });

  it.each([undefined, null, 5, ['en']])('非字符串 %j 解析为 null', (header) => {
    expect(parseLanguage(header)).toBeNull();
  });
});
```

`backend/src/i18n/language-context.spec.ts`

```ts
import { describe, it, expect } from 'vitest';
import {
  currentLanguage,
  languageMiddleware,
  runWithLanguage,
  runWithRequest,
  setUserLanguage,
} from './language-context';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('currentLanguage', () => {
  it('没有请求上下文时是 zh', () => {
    expect(currentLanguage()).toBe('zh');
  });

  it('runWithLanguage 设定请求头语言', () => {
    expect(runWithLanguage('en', () => currentLanguage())).toBe('en');
  });

  it('没有请求头时用用户记录', () => {
    runWithRequest(null, () => {
      setUserLanguage('en');
      expect(currentLanguage()).toBe('en');
    });
  });

  it('请求头优先于用户记录', () => {
    runWithRequest('zh', () => {
      setUserLanguage('en');
      expect(currentLanguage()).toBe('zh');
    });
  });

  it('用户记录不是 zh 或 en 时忽略', () => {
    runWithRequest(null, () => {
      setUserLanguage('fr');
      expect(currentLanguage()).toBe('zh');
    });
  });

  it('异步调用链里保持不变', async () => {
    await runWithLanguage('en', async () => {
      await sleep(2);
      expect(currentLanguage()).toBe('en');
    });
  });

  it('并发请求互不影响', async () => {
    const [a, b] = await Promise.all([
      runWithLanguage('en', async () => {
        await sleep(8);
        return currentLanguage();
      }),
      runWithLanguage('zh', async () => {
        await sleep(1);
        return currentLanguage();
      }),
    ]);
    expect([a, b]).toEqual(['en', 'zh']);
  });
});

describe('languageMiddleware', () => {
  it('把 Accept-Language 放进上下文再继续下一步', () => {
    let seen: string | undefined;
    languageMiddleware({ headers: { 'accept-language': 'en-US' } } as never, {} as never, () => {
      seen = currentLanguage();
    });
    expect(seen).toBe('en');
  });

  it('请求头缺失时下一步里是 zh', () => {
    let seen: string | undefined;
    languageMiddleware({ headers: {} } as never, {} as never, () => {
      seen = currentLanguage();
    });
    expect(seen).toBe('zh');
  });
});
```

`backend/src/i18n/language.http.spec.ts`

```ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Controller, Get } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { setupApp } from '../app.setup';
import { currentLanguage } from './language-context';

@Controller('lang')
class LangController {
  @Get()
  get() {
    return { language: currentLanguage() };
  }
}

describe('经过 setupApp 的请求语言', () => {
  let app: NestExpressApplication;
  let baseUrl: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ controllers: [LangController] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    setupApp(app);
    await app.listen(0);
    baseUrl = await app.getUrl();
  });
  afterAll(async () => {
    await app.close();
  });

  it.each([
    [{ 'Accept-Language': 'en' }, 'en'],
    [{ 'Accept-Language': 'en-US,en;q=0.9' }, 'en'],
    [{ 'Accept-Language': 'zh-CN' }, 'zh'],
    [{ 'Accept-Language': 'fr' }, 'zh'],
    [{}, 'zh'],
  ])('请求头 %j → %s', async (headers, expected) => {
    const res = await request(baseUrl).get('/api/lang').set(headers as Record<string, string>);
    expect(res.body).toEqual({ language: expected });
  });
});
```

在 `backend/src/common/guards/jwt-auth.guard.spec.ts` 里，顶部加 import，并在 `describe` 内（`lets public routes through without a token` 之前）加两条：

```ts
import { currentLanguage, runWithRequest } from '../../i18n/language-context';
```

```ts
  it('没有 Accept-Language 时，认证后请求语言取用户记录', async () => {
    const user = await users().save(users().create({ email: 'a@example.com', language: 'en' }));
    const { context } = contextWith(bearer(tokenFor(user.id)));
    await runWithRequest(null, async () => {
      await guard.canActivate(context);
      expect(currentLanguage()).toBe('en');
    });
  });

  it('有 Accept-Language 时，请求头优先于用户记录', async () => {
    const user = await users().save(users().create({ email: 'a@example.com', language: 'en' }));
    const { context } = contextWith(bearer(tokenFor(user.id)));
    await runWithRequest('zh', async () => {
      await guard.canActivate(context);
      expect(currentLanguage()).toBe('zh');
    });
  });
```

- [ ] **步骤 2：运行，确认失败**

```bash
cd backend && npx vitest run src/i18n src/common/guards/jwt-auth.guard.spec.ts
```

预期：失败，`./language`、`./language-context` 找不到。

- [ ] **步骤 3：实现** `backend/src/i18n/language.ts`

```ts
export type Language = 'zh' | 'en';

export const DEFAULT_LANGUAGE: Language = 'zh';

// 只取第一项的主语言：'en-US,en;q=0.9' → 'en'；不是 zh/en 视为没有
export function parseLanguage(header: unknown): Language | null {
  if (typeof header !== 'string') return null;
  const first = header.split(',')[0] ?? '';
  const primary = first.split(';')[0].trim().toLowerCase().split('-')[0];
  return primary === 'zh' || primary === 'en' ? primary : null;
}
```

`backend/src/i18n/language-context.ts`

```ts
import { AsyncLocalStorage } from 'async_hooks';
import type { NextFunction, Request, Response } from 'express';
import { DEFAULT_LANGUAGE, Language, parseLanguage } from './language';

interface LanguageStore {
  header: Language | null;
  user: Language | null;
}

const storage = new AsyncLocalStorage<LanguageStore>();

export function runWithRequest<T>(header: Language | null, fn: () => T): T {
  return storage.run({ header, user: null }, fn);
}

export function runWithLanguage<T>(language: Language, fn: () => T): T {
  return runWithRequest(language, fn);
}

export function languageMiddleware(req: Request, _res: Response, next: NextFunction): void {
  runWithRequest(parseLanguage(req.headers['accept-language']), next);
}

// JwtAuthGuard 认证成功后调用：请求头没有语言时，用这个用户记录里的语言
export function setUserLanguage(value: unknown): void {
  const store = storage.getStore();
  if (store) store.user = value === 'zh' || value === 'en' ? value : null;
}

export function currentLanguage(): Language {
  const store = storage.getStore();
  return store?.header ?? store?.user ?? DEFAULT_LANGUAGE;
}
```

- [ ] **步骤 4：接进 `setupApp` 和守卫**

`backend/src/app.setup.ts`：加 import，并在 `app.set('trust proxy', 1);` 后面加一行：

```ts
import { languageMiddleware } from './i18n/language-context';
```

```ts
  app.set('trust proxy', 1);

  app.use(languageMiddleware);
```

`backend/src/common/guards/jwt-auth.guard.ts`：加 import，并在 `request.user = user;` 后面加一行：

```ts
import { setUserLanguage } from '../../i18n/language-context';
```

```ts
      request.user = user;
      setUserLanguage(user.language);
      return true;
```

- [ ] **步骤 5：运行，确认通过**

```bash
cd backend && npx vitest run src/i18n src/common/guards src/app.setup.spec.ts && npm run lint
```

预期：全部通过。

- [ ] **步骤 6：提交**

```bash
git add backend/src/i18n backend/src/app.setup.ts backend/src/common/guards
git commit -m "$(cat <<'EOF'
后端按请求头、用户记录、中文的顺序确定每次请求的语言

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

## 任务 1.4：注册时写入请求语言

**文件：**
- 修改：`backend/src/auth/auth.service.ts`（`register`）
- 测试：`backend/src/auth/auth.service.spec.ts`（`describe('register'` 内）

**接口：**
- 消费：任务 1.3 的 `currentLanguage()`、`runWithLanguage()`；任务 1.2 的 `User.language`。

- [ ] **步骤 1：写失败测试**，在 `describe('register', () => {` 里，第一个 `it` 之前加：

```ts
    it('记下注册请求所用的语言', async () => {
      await service.sendCode(EMAIL, 'register');
      const result = await runWithLanguage('en', () => service.register(EMAIL, email.lastCode(), PASSWORD));
      expect(result.user.language).toBe('en');
      expect((await users().findOneByOrFail({ id: result.user.id })).language).toBe('en');
    });

    it('没有语言信息时新账号的语言是 zh', async () => {
      const result = await registerUser();
      expect(result.user.language).toBe('zh');
    });
```

文件顶部加 import：

```ts
import { runWithLanguage } from '../i18n/language-context';
```

- [ ] **步骤 2：运行，确认失败**

```bash
cd backend && npx vitest run src/auth/auth.service.spec.ts -t "语言"
```

预期：第一条失败（得到 `zh`，期望 `en`）。

- [ ] **步骤 3：实现**，`auth.service.ts` 的 `register`：

```ts
import { currentLanguage } from '../i18n/language-context';
```

```ts
      user = await this.userRepo.save(
        this.userRepo.create({
          email,
          passwordHash,
          nickname: email.split('@')[0].slice(0, 64),
          language: currentLanguage(),
        }),
      );
```

- [ ] **步骤 4：运行，确认通过**

```bash
cd backend && npx vitest run src/auth && npm run lint
```

预期：`src/auth` 下全部通过。

- [ ] **步骤 5：提交**

```bash
git add backend/src/auth/auth.service.ts backend/src/auth/auth.service.spec.ts
git commit -m "$(cat <<'EOF'
注册时把请求所用的语言记为新账号的语言

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

## 任务 1.5：Flutter 语言状态

**文件：**
- 新建：`frontend/lib/l10n/app_language.dart`、`frontend/lib/l10n/l10n_ext.dart`、`frontend/lib/providers/language_provider.dart`
- 修改：`frontend/lib/models/user.dart`
- 测试：`frontend/test/language_provider_test.dart`

**接口：**
- 产出：`AppLanguage.current`（静态，只有 `LanguageNotifier` 写）、`systemLanguageCode()`、`currentL10n()`、`context.l10n`；`LanguageState{explicit, server, system, code, locale}`；`LanguageNotifier({String? system, Future<void> Function(String)? syncToServer})` 的 `load()`、`onServerLanguage(String?)`、`choose(String)`、`syncIfNeeded(String?)`；`languageProvider`；`AppUser.language`（默认 `zh`）。

- [ ] **步骤 1：写失败测试** `frontend/test/language_provider_test.dart`

```dart
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'package:mysecretary/models/user.dart';
import 'package:mysecretary/providers/language_provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() => SharedPreferences.setMockInitialValues({}));
  tearDown(() => AppLanguage.current = 'zh');

  test('全新安装：跟随系统语言', () async {
    final en = LanguageNotifier(system: 'en');
    await en.load();
    expect(en.state.code, 'en');
    expect(LanguageNotifier(system: 'zh').state.code, 'zh');
  });

  test('老账号没有本机选择：用服务端记录，不看系统语言', () async {
    final n = LanguageNotifier(system: 'en');
    await n.load();
    n.onServerLanguage('zh');
    expect(n.state.code, 'zh');
  });

  test('本机明确选择优先于服务端记录', () async {
    SharedPreferences.setMockInitialValues({'appLanguage': 'en'});
    final n = LanguageNotifier(system: 'zh');
    await n.load();
    n.onServerLanguage('zh');
    expect(n.state.code, 'en');
  });

  test('退出登录后不再用服务端记录', () async {
    final n = LanguageNotifier(system: 'en');
    await n.load();
    n.onServerLanguage('zh');
    n.onServerLanguage(null);
    expect(n.state.code, 'en');
  });

  test('英文系统上新注册的账号：服务端记录是 en，界面保持英文', () async {
    final n = LanguageNotifier(system: 'en');
    await n.load();
    n.onServerLanguage('en');
    expect(n.state.code, 'en');
  });

  test('选择会持久化，重启后仍在', () async {
    final first = LanguageNotifier(system: 'en');
    await first.choose('zh');
    final second = LanguageNotifier(system: 'en');
    await second.load();
    expect(second.state.explicit, 'zh');
    expect(second.state.code, 'zh');
  });

  test('本机保存的值不是 zh 或 en 时忽略', () async {
    SharedPreferences.setMockInitialValues({'appLanguage': 'fr'});
    final n = LanguageNotifier(system: 'en');
    await n.load();
    expect(n.state.explicit, isNull);
    expect(n.state.code, 'en');
  });

  test('AppLanguage.current 总是跟着状态走', () async {
    final n = LanguageNotifier(system: 'zh');
    expect(AppLanguage.current, 'zh');
    await n.choose('en');
    expect(AppLanguage.current, 'en');
  });

  test('选择之后同步到服务端', () async {
    final synced = <String>[];
    final n = LanguageNotifier(system: 'zh', syncToServer: (code) async => synced.add(code));
    await n.choose('en');
    expect(synced, ['en']);
  });

  test('同步失败不影响本机选择', () async {
    final n = LanguageNotifier(system: 'zh', syncToServer: (_) async => throw Exception('offline'));
    await n.choose('en');
    expect(n.state.code, 'en');
  });

  test('syncIfNeeded：有本机选择且与服务端不同才同步', () async {
    final synced = <String>[];
    final n = LanguageNotifier(system: 'zh', syncToServer: (code) async => synced.add(code));
    await n.syncIfNeeded('zh');
    expect(synced, isEmpty);
    await n.choose('en');
    synced.clear();
    await n.syncIfNeeded('en');
    expect(synced, isEmpty);
    await n.syncIfNeeded('zh');
    expect(synced, ['en']);
  });

  test('AppUser.language 缺失时是 zh', () {
    expect(AppUser.fromJson({'id': '1'}).language, 'zh');
    expect(AppUser.fromJson({'id': '1', 'language': 'en'}).language, 'en');
  });
}
```

- [ ] **步骤 2：运行，确认失败**

```bash
cd frontend && flutter test test/language_provider_test.dart
```

预期：编译失败，`app_language.dart`、`language_provider.dart` 不存在。

- [ ] **步骤 3：实现** `frontend/lib/l10n/app_language.dart`

```dart
import 'dart:ui' as ui;
import 'app_localizations.dart';

// 拦截器、provider 这类拿不到 BuildContext 的代码读它；只有 LanguageNotifier 会写
class AppLanguage {
  AppLanguage._();
  static String current = 'zh';
}

String systemLanguageCode() =>
    ui.PlatformDispatcher.instance.locale.languageCode == 'zh' ? 'zh' : 'en';

AppLocalizations currentL10n() => lookupAppLocalizations(ui.Locale(AppLanguage.current));
```

`frontend/lib/l10n/l10n_ext.dart`

```dart
import 'package:flutter/widgets.dart';
import 'app_localizations.dart';

extension L10nContext on BuildContext {
  AppLocalizations get l10n => AppLocalizations.of(this);
}
```

`frontend/lib/models/user.dart`：加字段、构造参数、`fromJson`、`copyWith`：

```dart
  final String timezone;
  final String language;
```

```dart
    required this.timezone,
    this.language = 'zh',
```

```dart
        timezone: json['timezone'] as String? ?? 'Asia/Shanghai',
        language: json['language'] as String? ?? 'zh',
```

`copyWith` 参数里加 `String? language,`，返回里加 `language: language ?? this.language,`。

`frontend/lib/providers/language_provider.dart`

```dart
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../l10n/app_language.dart';
import 'auth_provider.dart';

const _kLanguageKey = 'appLanguage';

String? _valid(String? code) => code == 'zh' || code == 'en' ? code : null;

class LanguageState {
  final String? explicit;
  final String? server;
  final String system;

  const LanguageState({this.explicit, this.server, required this.system});

  String get code => explicit ?? server ?? system;
  Locale get locale => Locale(code);
}

class LanguageNotifier extends StateNotifier<LanguageState> {
  LanguageNotifier({String? system, this.syncToServer})
      : super(LanguageState(system: system ?? systemLanguageCode())) {
    AppLanguage.current = state.code;
  }

  final Future<void> Function(String code)? syncToServer;

  Future<void> load() async {
    final prefs = await SharedPreferences.getInstance();
    _update(LanguageState(
      explicit: _valid(prefs.getString(_kLanguageKey)),
      server: state.server,
      system: state.system,
    ));
  }

  void onServerLanguage(String? code) {
    _update(LanguageState(explicit: state.explicit, server: _valid(code), system: state.system));
  }

  Future<void> choose(String code) async {
    final valid = _valid(code);
    if (valid == null) return;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_kLanguageKey, valid);
    _update(LanguageState(explicit: valid, server: state.server, system: state.system));
    await _sync(valid);
  }

  Future<void> syncIfNeeded(String? serverLanguage) async {
    final explicit = state.explicit;
    if (explicit != null && explicit != serverLanguage) await _sync(explicit);
  }

  // 离线时失败没关系：本机选择已经生效，下次登录或启动会再同步
  Future<void> _sync(String code) async {
    try {
      await syncToServer?.call(code);
    } catch (_) {}
  }

  void _update(LanguageState next) {
    state = next;
    AppLanguage.current = next.code;
  }
}

final languageProvider = StateNotifierProvider<LanguageNotifier, LanguageState>((ref) {
  final notifier = LanguageNotifier(
    syncToServer: (code) async {
      if (ref.read(authProvider).isLoggedIn) {
        await ref.read(authProvider.notifier).updateSettings({'language': code});
      }
    },
  );
  ref.listen<AuthState>(authProvider, (previous, next) {
    notifier.onServerLanguage(next.user?.language);
    final justLoggedIn = next.isLoggedIn && !(previous?.isLoggedIn ?? false);
    if (justLoggedIn) notifier.syncIfNeeded(next.user!.language);
  }, fireImmediately: true);
  return notifier;
});
```

- [ ] **步骤 4：运行，确认通过**

```bash
cd frontend && flutter test test/language_provider_test.dart && flutter analyze
```

预期：12 个用例通过，分析无新增告警。

- [ ] **步骤 5：提交**

```bash
git add frontend/lib/l10n/app_language.dart frontend/lib/l10n/l10n_ext.dart frontend/lib/providers/language_provider.dart frontend/lib/models/user.dart frontend/test/language_provider_test.dart
git commit -m "$(cat <<'EOF'
Flutter 增加语言状态：本机选择优先，其次服务端记录，最后系统语言

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

## 任务 1.6：请求头、应用接入、测试宿主

**文件：**
- 修改：`frontend/lib/services/api_service.dart`（拦截器）、`frontend/lib/main.dart`
- 新建：`frontend/test/support/l10n_host.dart`、`frontend/test/api_language_header_test.dart`
- 修改：15 个自建 `MaterialApp` 的测试（见步骤 4）、`theme_mode_test.dart`、`auth_pages_test.dart`

**接口：**
- 消费：任务 1.5 的 `AppLanguage`、`languageProvider`、`LanguageNotifier`。
- 产出（测试用）：`testZh`、`testEn`、`testMaterialApp({home, theme, locale})`、`testMaterialAppRouter({routerConfig, theme, locale})`、`testReactiveApp({routerConfig, theme})`（locale 跟随 `languageProvider`）、`testLanguageOverride`。

- [ ] **步骤 1：写失败测试** `frontend/test/api_language_header_test.dart`

```dart
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'package:mysecretary/services/api_service.dart';
import 'support/fake_http.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late FakeHttp http;

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    http = FakeHttp();
    ApiService().init(httpClientAdapter: http);
  });
  tearDown(() => AppLanguage.current = 'zh');

  test('每个请求带当前语言，登录前的接口也一样', () async {
    http.body = {'resendAfterSeconds': 60};
    AppLanguage.current = 'en';
    await ApiService().sendEmailCode('a@example.com', 'register');
    expect(http.requests.single.headers['Accept-Language'], 'en');
  });

  test('语言切换后的下一个请求立刻用新语言', () async {
    http.body = {'resendAfterSeconds': 60};
    AppLanguage.current = 'en';
    await ApiService().sendEmailCode('a@example.com', 'register');
    AppLanguage.current = 'zh';
    await ApiService().sendEmailCode('a@example.com', 'register');
    expect(http.requests.map((r) => r.headers['Accept-Language']), ['en', 'zh']);
  });
}
```

- [ ] **步骤 2：运行，确认失败**

```bash
cd frontend && flutter test test/api_language_header_test.dart
```

预期：失败，`Accept-Language` 为 `null`。

- [ ] **步骤 3：实现**

`frontend/lib/services/api_service.dart`：加 import，在 `onRequest` 开头加一行：

```dart
import '../l10n/app_language.dart';
```

```dart
      onRequest: (options, handler) async {
        options.headers['Accept-Language'] = AppLanguage.current;
        final token = await _storage.read(key: 'access_token');
```

`frontend/lib/main.dart`：

1. 加 import：

```dart
import 'l10n/app_localizations.dart';
import 'providers/language_provider.dart';
```

2. `main()` 里，`ApiService().init(...)` 之后、提醒初始化之前加一行，保证第一帧就是最终语言：

```dart
  await container.read(languageProvider.notifier).load();
```

3. `MySecretaryApp.build` 末尾，把 `return MaterialApp.router(...)` 换成下面这段。**必须用 `Consumer` 只包住 `MaterialApp`**，不能在外层 `build` 里 `ref.watch`，否则每次切换语言都会重建 `GoRouter`，页面会跳回 `/chat`：

```dart
    return Consumer(
      builder: (context, ref, _) => MaterialApp.router(
        onGenerateTitle: (context) => AppLocalizations.of(context).appName,
        debugShowCheckedModeBanner: false,
        theme: AppTheme.light,
        darkTheme: AppTheme.dark,
        themeMode: ThemeMode.system,
        locale: ref.watch(languageProvider).locale,
        supportedLocales: AppLocalizations.supportedLocales,
        localizationsDelegates: AppLocalizations.localizationsDelegates,
        routerConfig: router,
        builder: (context, child) => PendingTaskOpener(router: router, child: child ?? const SizedBox.shrink()),
      ),
    );
```

- [ ] **步骤 4：新建测试宿主** `frontend/test/support/l10n_host.dart`

```dart
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:mysecretary/l10n/app_localizations.dart';
import 'package:mysecretary/providers/language_provider.dart';

const testZh = Locale('zh');
const testEn = Locale('en');

Widget testMaterialApp({required Widget home, ThemeData? theme, Locale locale = testZh}) => MaterialApp(
      theme: theme,
      locale: locale,
      supportedLocales: AppLocalizations.supportedLocales,
      localizationsDelegates: AppLocalizations.localizationsDelegates,
      home: home,
    );

Widget testMaterialAppRouter({
  required RouterConfig<Object> routerConfig,
  ThemeData? theme,
  Locale locale = testZh,
}) =>
    MaterialApp.router(
      theme: theme,
      locale: locale,
      supportedLocales: AppLocalizations.supportedLocales,
      localizationsDelegates: AppLocalizations.localizationsDelegates,
      routerConfig: routerConfig,
    );

// 语言跟着 languageProvider 变，用来测试"切换语言后界面立即变化"
Widget testReactiveApp({required RouterConfig<Object> routerConfig, ThemeData? theme}) => Consumer(
      builder: (context, ref, _) => MaterialApp.router(
        theme: theme,
        locale: ref.watch(languageProvider).locale,
        supportedLocales: AppLocalizations.supportedLocales,
        localizationsDelegates: AppLocalizations.localizationsDelegates,
        routerConfig: routerConfig,
      ),
    );

// 用真实的 MySecretaryApp 的测试用它把语言固定成中文（测试环境的系统语言是 en-US）
final testLanguageOverride = languageProvider.overrideWith((ref) => LanguageNotifier(system: 'zh'));
```

- [ ] **步骤 5：给 15 个自建宿主的测试换成辅助函数**

先看有没有额外参数（有就给辅助函数加上同名参数）：

```bash
cd frontend && grep -n -B1 -A6 "MaterialApp" test/*.dart | grep -v "^test/support" | grep -E "debugShowCheckedModeBanner|builder:|navigatorKey|scaffoldMessengerKey|darkTheme" || echo "没有额外参数"
```

然后逐个文件替换，参数名不变：

| 文件 | 原写法 | 新写法 |
|---|---|---|
| `auth_logout_reminders_test.dart:80`、`calendar_card_completion_test.dart:46`、`calendar_completion_flow_test.dart:53`、`onboarding_reminder_test.dart:46`、`settings_reminder_test.dart:51`、`settings_feedback_entry_test.dart:51` | `MaterialApp.router(theme: AppTheme.light, routerConfig: router)` | `testMaterialAppRouter(theme: AppTheme.light, routerConfig: router)` |
| `auth_pages_test.dart:87` | `MaterialApp.router(routerConfig: router)` | `testMaterialAppRouter(routerConfig: router)` |
| `pending_task_opener_test.dart:15` | `MaterialApp.router(` 多行 | `testMaterialAppRouter(`，保留其余参数 |
| `billing_page_test.dart:32`、`billing_records_test.dart:45` | `const MaterialApp(home: BillingPage())` | `testMaterialApp(home: const BillingPage())` |
| `task_detail_completion_test.dart:32` | `MaterialApp(theme: AppTheme.light, home: TaskDetailPage(taskId: task.id))` | `testMaterialApp(theme: AppTheme.light, home: TaskDetailPage(taskId: task.id))` |
| `task_detail_load_test.dart:19` | `MaterialApp(theme: AppTheme.light, home: const TaskDetailPage(taskId: 't1'))` | `testMaterialApp(theme: AppTheme.light, home: const TaskDetailPage(taskId: 't1'))` |
| `delete_account_dialog_test.dart:10`、`habit_dialog_test.dart:11`、`feedback_page_test.dart:30` | `MaterialApp(` 多行 | `testMaterialApp(`，保留其余参数 |

每个文件顶部加 `import 'support/l10n_host.dart';`，并删除因此不再使用的 `MaterialApp` 相关 import（通常 `material.dart` 仍要保留）。

用真实 `MySecretaryApp` 的两个测试：

```bash
cd frontend && grep -n "overrides:" test/theme_mode_test.dart test/auth_pages_test.dart
```

在它们的 `overrides:` 列表里加 `testLanguageOverride`（`theme_mode_test.dart` 的 `app()` 里已有 `authProvider.overrideWith(...)`，在其后加一项；`auth_pages_test.dart` 同理），并加 `import 'support/l10n_host.dart';`。

- [ ] **步骤 6：运行全部测试**

```bash
cd frontend && flutter analyze && flutter test
```

预期：`All tests passed!`，`api_language_header_test` 两个用例通过。如果有测试因取不到本地化文案而崩溃，说明漏了一个自建宿主，补上即可。

- [ ] **步骤 7：提交**

```bash
git add frontend/lib/services/api_service.dart frontend/lib/main.dart frontend/test
git commit -m "$(cat <<'EOF'
请求带上当前语言，应用接入本地化代理，测试统一用中文宿主

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

## 任务 1.7：语言选择面板、"我的"页和登录页入口、底部标签

**文件：**
- 新建：`frontend/lib/widgets/language_picker.dart`、`frontend/test/language_picker_test.dart`
- 修改：`frontend/lib/pages/settings/settings_page.dart`（"系统"分组）、`frontend/lib/pages/login/login_page.dart`、`frontend/lib/widgets/main_scaffold.dart`

**接口：**
- 消费：任务 1.5 的 `languageProvider`、`context.l10n`；任务 1.6 的 `testReactiveApp`、`testLanguageOverride`。
- 产出：`languageOptions`（`{'zh': '简体中文', 'en': 'English'}`）、`languageSelfName(String code)`、`showLanguageSheet(BuildContext context)`。

- [ ] **步骤 1：写失败测试** `frontend/test/language_picker_test.dart`

```dart
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'package:mysecretary/pages/login/login_page.dart';
import 'package:mysecretary/pages/settings/settings_page.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/billing_provider.dart';
import 'package:mysecretary/providers/language_provider.dart';
import 'package:mysecretary/providers/task_reminder_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:mysecretary/widgets/main_scaffold.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/auth_fakes.dart';
import 'support/billing_fakes.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';
import 'support/reminder_fakes.dart';

class _LoggedOutAuth extends AuthNotifier {}

class _RecordingAuth extends LoggedInAuth {
  final settingsCalls = <Map<String, dynamic>>[];

  @override
  Future<void> updateSettings(Map<String, dynamic> settings) async => settingsCalls.add(settings);
}

GoRouter _router(String path, Widget page) =>
    GoRouter(initialLocation: path, routes: [GoRoute(path: path, builder: (_, __) => page)]);

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
    ApiService().init(httpClientAdapter: FakeHttp());
  });
  tearDown(() => AppLanguage.current = 'zh');

  testWidgets('登录页切换语言：已填的邮箱保留，入口显示当前语言的自称', (tester) async {
    await tester.pumpWidget(ProviderScope(
      overrides: [authProvider.overrideWith((ref) => _LoggedOutAuth()), testLanguageOverride],
      child: testReactiveApp(routerConfig: _router('/login', const LoginPage()), theme: AppTheme.light),
    ));
    await tester.enterText(find.byKey(const Key('login_email')), 'a@example.com');

    await tester.tap(find.byKey(const Key('login_language')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('language_option_en')));
    await tester.pumpAndSettle();

    expect(AppLanguage.current, 'en');
    expect(find.text('a@example.com'), findsOneWidget);
    expect(find.descendant(of: find.byKey(const Key('login_language')), matching: find.text('English')), findsOneWidget);
  });

  testWidgets('选项的自称不随当前语言变化', (tester) async {
    await tester.pumpWidget(ProviderScope(
      overrides: [authProvider.overrideWith((ref) => _LoggedOutAuth()), testLanguageOverride],
      child: testReactiveApp(routerConfig: _router('/login', const LoginPage()), theme: AppTheme.light),
    ));
    await tester.tap(find.byKey(const Key('login_language')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('language_option_en')));
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const Key('login_language')));
    await tester.pumpAndSettle();

    expect(find.text('简体中文'), findsOneWidget);
    expect(find.descendant(of: find.byKey(const Key('language_option_en')), matching: find.text('English')), findsOneWidget);
    expect(find.text('Choose language'), findsOneWidget);
  });

  testWidgets('"我的"页切换语言：同步到服务端', (tester) async {
    final auth = _RecordingAuth();
    tester.view.physicalSize = const Size(800, 3200);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        authProvider.overrideWith((ref) => auth),
        billingApiProvider.overrideWithValue(FakeBillingApi()),
        taskReminderSchedulerProvider.overrideWithValue(makeScheduler(FakeReminderPlatform(), permissions: FakeReminderPermissions(), supported: false)),
      ],
      child: testReactiveApp(routerConfig: _router('/settings', const SettingsPage()), theme: AppTheme.light),
    ));
    await tester.pumpAndSettle();

    await tester.tap(find.text('语言'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('language_option_en')));
    await tester.pumpAndSettle();

    expect(auth.settingsCalls, contains(equals({'language': 'en'})));
    expect(find.text('Language'), findsOneWidget);
  });

  testWidgets('切换语言后底部标签立即变化，页面位置不变', (tester) async {
    final router = GoRouter(initialLocation: '/chat', routes: [
      ShellRoute(
        builder: (_, __, child) => MainScaffold(child: child),
        routes: [GoRoute(path: '/chat', builder: (_, __) => const SizedBox())],
      ),
    ]);
    await tester.pumpWidget(ProviderScope(
      overrides: [testLanguageOverride],
      child: testReactiveApp(routerConfig: router, theme: AppTheme.light),
    ));
    expect(find.text('聊天'), findsOneWidget);
    expect(find.text('日历'), findsOneWidget);
    expect(find.text('我的'), findsOneWidget);

    final container = ProviderScope.containerOf(tester.element(find.byType(MainScaffold)));
    await container.read(languageProvider.notifier).choose('en');
    await tester.pumpAndSettle();

    expect(find.text('Chat'), findsOneWidget);
    expect(find.text('Calendar'), findsOneWidget);
    expect(find.text('Me'), findsOneWidget);
    expect(router.routeInformationProvider.value.uri.path, '/chat');
  });
}
```

- [ ] **步骤 2：运行，确认失败**

```bash
cd frontend && flutter test test/language_picker_test.dart
```

预期：编译失败，`language_picker.dart` 不存在。

- [ ] **步骤 3：实现语言面板** `frontend/lib/widgets/language_picker.dart`

```dart
import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../l10n/l10n_ext.dart';
import '../providers/language_provider.dart';
import '../theme/app_theme.dart';

// 每个选项用它自己的语言书写，不随当前语言变化
const languageOptions = <String, String>{'zh': '简体中文', 'en': 'English'};

String languageSelfName(String code) => languageOptions[code] ?? languageOptions['en']!;

Future<void> showLanguageSheet(BuildContext context) {
  final container = ProviderScope.containerOf(context);
  return showModalBottomSheet<void>(
    context: context,
    showDragHandle: true,
    builder: (sheetContext) => Consumer(
      builder: (context, ref, _) {
        final selected = ref.watch(languageProvider).code;
        final c = context.colors;
        return SafeArea(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
                child: Align(
                  alignment: Alignment.centerLeft,
                  child: Text(context.l10n.languageSheetTitle, style: AppText.heading.copyWith(color: c.textPrimary)),
                ),
              ),
              for (final entry in languageOptions.entries)
                ListTile(
                  key: Key('language_option_${entry.key}'),
                  title: Text(entry.value),
                  trailing: entry.key == selected ? Icon(Icons.check_rounded, color: c.primary) : null,
                  onTap: () {
                    Navigator.pop(sheetContext);
                    unawaited(container.read(languageProvider.notifier).choose(entry.key));
                  },
                ),
            ],
          ),
        );
      },
    ),
  );
}
```

- [ ] **步骤 4：接入三个页面**

`frontend/lib/pages/settings/settings_page.dart`：加 import，并在"系统"分组 `children` 的最前面加语言行：

```dart
import '../../l10n/l10n_ext.dart';
import '../../providers/language_provider.dart';
import '../../widgets/language_picker.dart';
```

```dart
                  _buildSection(context, '系统', [
                    _buildNavTile(icon: Icons.language_rounded,
                        title: context.l10n.settingsLanguage,
                        subtitle: languageSelfName(ref.watch(languageProvider).code),
                        onTap: () => showLanguageSheet(context)),
                    _buildNavTile(icon: Icons.calendar_month_rounded,
```

`frontend/lib/pages/login/login_page.dart`：加 import，在 `AuthScaffold` 的 `children` 最前面加：

```dart
import '../../providers/language_provider.dart';
import '../../widgets/language_picker.dart';
```

```dart
      children: [
        Align(
          alignment: Alignment.centerRight,
          child: TextButton.icon(
            key: const Key('login_language'),
            onPressed: _isLoading ? null : () => showLanguageSheet(context),
            icon: Icon(Icons.language_rounded, size: 18, color: c.textSecondary),
            label: Text(
              languageSelfName(ref.watch(languageProvider).code),
              style: TextStyle(color: c.textSecondary),
            ),
          ),
        ),
        Icon(Icons.assistant, size: 72, color: c.primary),
```

`frontend/lib/widgets/main_scaffold.dart`：加 import，`destinations` 去掉 `const` 并改用本地化文案：

```dart
import '../l10n/l10n_ext.dart';
```

```dart
          destinations: [
            NavigationDestination(
              icon: const Icon(Icons.chat_outlined),
              selectedIcon: const Icon(Icons.chat),
              label: context.l10n.tabChat,
            ),
            NavigationDestination(
              icon: const Icon(Icons.calendar_month_outlined),
              selectedIcon: const Icon(Icons.calendar_month),
              label: context.l10n.tabCalendar,
            ),
            NavigationDestination(
              icon: const Icon(Icons.person_outline),
              selectedIcon: const Icon(Icons.person),
              label: context.l10n.tabMine,
            ),
          ],
```

- [ ] **步骤 5：运行，确认通过**

```bash
cd frontend && flutter test test/language_picker_test.dart && flutter analyze && flutter test
```

预期：新增 4 个用例通过，全部测试通过。

- [ ] **步骤 6：提交**

```bash
git add frontend/lib/widgets frontend/lib/pages/settings/settings_page.dart frontend/lib/pages/login/login_page.dart frontend/test/language_picker_test.dart
git commit -m "$(cat <<'EOF'
我的页和登录页加语言入口，切换立即生效并同步服务端，底部标签改用本地化文案

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

## 任务 1.8：防回归闸门

**文件：**
- 新建：`frontend/test/no_hardcoded_cjk_test.dart`、`frontend/test/l10n_parity_test.dart`

**接口：**
- 产出：`pendingFiles`（按文件列出的待迁移白名单，第 2 片每迁完一个文件就删一个条目，第 2.8 任务结束时只剩 `lib/widgets/language_picker.dart`）。

- [ ] **步骤 1：写闸门测试** `frontend/test/no_hardcoded_cjk_test.dart`

```dart
import 'dart:io';
import 'package:flutter_test/flutter_test.dart';

// 还没迁移到本地化资源的文件。每迁完一个文件就把它从这里删掉；
// 最终只剩语言选择面板——它的两个选项必须用各自的语言书写。
const pendingFiles = <String>{};

final _cjk = RegExp(r'[\u4e00-\u9fff]');
final _literal = RegExp('\'[^\'\n]*\'|"[^"\n]*"');

String stripLineComment(String line) {
  String? quote;
  for (var i = 0; i < line.length; i++) {
    final ch = line[i];
    if (quote != null) {
      if (ch == r'\') {
        i++;
      } else if (ch == quote) {
        quote = null;
      }
    } else if (ch == "'" || ch == '"') {
      quote = ch;
    } else if (ch == '/' && i + 1 < line.length && line[i + 1] == '/') {
      return line.substring(0, i);
    }
  }
  return line;
}

// 返回源码里含汉字的字符串字面量；注释和 debugPrint 日志不算界面文字
List<String> cjkLiterals(String source) {
  final hits = <String>[];
  for (final raw in source.split('\n')) {
    if (raw.contains('debugPrint(')) continue;
    final line = stripLineComment(raw);
    for (final m in _literal.allMatches(line)) {
      final text = m.group(0)!;
      if (_cjk.hasMatch(text)) hits.add(text);
    }
  }
  return hits;
}

void main() {
  test('cjkLiterals 认字符串、不认注释和日志', () {
    expect(cjkLiterals("const a = '你好';"), ["'你好'"]);
    expect(cjkLiterals("const a = 'x'; // 中文注释"), isEmpty);
    expect(cjkLiterals("// 'only comment 中文'"), isEmpty);
    expect(cjkLiterals("debugPrint('任务通知初始化失败: \$e');"), isEmpty);
    expect(cjkLiterals('const a = "it\'s 中";'), ['"it\'s 中"']);
  });

  test('lib 里没有硬编码的中文界面文字（待迁移文件除外）', () {
    final offenders = <String>{};
    for (final entity in Directory('lib').listSync(recursive: true)) {
      if (entity is! File) continue;
      final path = entity.path.replaceAll('\\', '/');
      if (!path.endsWith('.dart') || path.startsWith('lib/l10n/')) continue;
      if (cjkLiterals(entity.readAsStringSync()).isNotEmpty) offenders.add(path);
    }

    final unexpected = (offenders.difference(pendingFiles)).toList()..sort();
    expect(unexpected, isEmpty, reason: '这些文件出现了硬编码中文，请改用 context.l10n：\n${unexpected.join('\n')}');

    final stale = (pendingFiles.difference(offenders)).toList()..sort();
    expect(stale, isEmpty, reason: '这些文件已经没有硬编码中文，请从 pendingFiles 里删掉：\n${stale.join('\n')}');
  });
}
```

- [ ] **步骤 2：运行一次，拿到现有文件清单**

```bash
cd frontend && flutter test test/no_hardcoded_cjk_test.dart 2>&1 | sed -n '/这些文件出现了硬编码中文/,/^$/p'
```

预期：第二个用例失败，原因里列出约 29–31 个文件（`billing_page.dart`、`settings_page.dart`、`avatar_widget.dart`、`onboarding_page.dart`、`about_page.dart`、`chat_page.dart` 等；不含 `lib/l10n/`，也不含只有 `debugPrint` 日志的文件）。如果数量差得很多，先检查正则。

- [ ] **步骤 3：把清单填进 `pendingFiles`**

把上一步列出的路径逐行填进去（路径以 `lib/` 开头），例如：

```dart
const pendingFiles = <String>{
  'lib/config/app_config.dart',
  'lib/main.dart',
  'lib/models/order_record.dart',
  'lib/models/task.dart',
  // ……按上一步输出补全
  'lib/widgets/avatar_widget.dart',
  'lib/widgets/language_picker.dart',
};
```

`lib/widgets/language_picker.dart` 是永久条目（选项自称），其余随第 2 片逐个删除。

- [ ] **步骤 4：写 ARB 一致性测试** `frontend/test/l10n_parity_test.dart`

```dart
import 'dart:convert';
import 'dart:io';
import 'package:flutter_test/flutter_test.dart';

Map<String, dynamic> _load(String path) => jsonDecode(File(path).readAsStringSync()) as Map<String, dynamic>;

Set<String> _keys(Map<String, dynamic> arb) => arb.keys.where((k) => !k.startsWith('@')).toSet();

// {name} 和 {count, plural, ...} 里的参数名；plural 里的 one{...}、other{...} 不算
Set<String> _params(String message) =>
    RegExp(r'\{(\w+)[},]').allMatches(message).map((m) => m.group(1)!).toSet();

void main() {
  final zh = _load('lib/l10n/app_zh.arb');
  final en = _load('lib/l10n/app_en.arb');

  test('中英两份 ARB 的键完全一致', () {
    expect(_keys(en).difference(_keys(zh)), isEmpty, reason: '英文多出的键');
    expect(_keys(zh).difference(_keys(en)), isEmpty, reason: '英文缺少的键');
  });

  test('同一个键在两种语言里参数相同', () {
    for (final key in _keys(zh)) {
      expect(_params(en[key] as String), _params(zh[key] as String), reason: '键 $key 的参数不一致');
    }
  });

  test('英文资源里没有汉字', () {
    final cjk = RegExp(r'[\u4e00-\u9fff]');
    final offenders = _keys(en).where((k) => cjk.hasMatch(en[k] as String)).toList();
    expect(offenders, isEmpty, reason: '英文资源里出现汉字：${offenders.join(', ')}');
  });
}
```

- [ ] **步骤 5：运行，确认通过，并手工验证闸门真的会拦**

```bash
cd frontend && flutter test test/no_hardcoded_cjk_test.dart test/l10n_parity_test.dart
```

预期：全部通过。然后手工验证一次：往 `lib/models/chat_message.dart`（不在白名单里）临时加一行 `const _probe = '测试';`，重跑，预期失败并指名这个文件；撤销这行后再跑，预期通过。

```bash
git checkout frontend/lib/models/chat_message.dart
cd frontend && flutter test test/no_hardcoded_cjk_test.dart
```

- [ ] **步骤 6：提交**

```bash
git add frontend/test/no_hardcoded_cjk_test.dart frontend/test/l10n_parity_test.dart
git commit -m "$(cat <<'EOF'
加两道测试闸门：不允许新增硬编码中文，中英资源键必须一致

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

## 任务 1.9：文档登记

**文件：**
- 修改：`docs/database.md`（`users` 表的列说明、迁移表）

- [ ] **步骤 1：在迁移表里加一行**，放在 `2026-12-15-task-undo.sql` 那一行之后：

```markdown
| `2026-12-19-user-language.sql` | `users` 增加 `language` 列（默认 `zh`，只允许 `zh` / `en`），老账号自然是中文 | 流水线在发布新镜像之前自动执行，不需要手工操作 |
```

- [ ] **步骤 2：在 `users` 表的列说明里**，`timezone` 那一行（`docs/database.md:38`）之后加一行：

```markdown
| `language` | 界面、助手回复和验证码邮件使用的语言，`zh` 或 `en`，默认 `zh`；App 切换语言时同步，夜间排期等没有请求的任务读它 |
```

- [ ] **步骤 3：验证**

```bash
grep -n "2026-12-19-user-language.sql" docs/database.md
grep -n "| \`language\`" docs/database.md
```

预期：两条命令各输出一行。

- [ ] **步骤 4：第 1 片收尾回归，然后提交**

```bash
cd backend && npm test && npm run lint
cd ../frontend && flutter analyze && flutter test
cd .. && git add docs/database.md
git commit -m "$(cat <<'EOF'
数据库文档登记 users.language 和对应迁移

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

预期：后端和前端全部通过。第 1 片完成，可以开 PR。
