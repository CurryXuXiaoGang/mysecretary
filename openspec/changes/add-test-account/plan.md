# 测试账户（add-test-account）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 名单内的用户在「我的」页一键切到只有自己进得去的测试账户，数据每天 04:00 自动清空、也能随时清空，且测试模式下不碰手机上真实的系统日历和本地通知。

**Architecture:** 测试账户是 `users` 表里带 `is_test` 标记的一行（无邮箱、无密码，全库至多一行），唯一入口是 `POST /test-account/switch`（校验配置里的主人名单）。清空是一个事务：复用注销用的个人数据表清单，减去飞书连接和笔记表位置，再恢复资料和点数。客户端把「我的」令牌另存一份、换上测试令牌；测试模式用一个内存布尔关掉系统日历同步和本地通知，横条放在 `MaterialApp.router` 的 `builder` 里覆盖所有页面。

**Tech Stack:** 后端 NestJS + TypeORM + PostgreSQL + vitest；前端 Flutter + Riverpod + go_router + dio + flutter_secure_storage；OpenSpec（spec-driven）。

**Spec:** `openspec/changes/add-test-account/`（`proposal.md`、`design.md`、`specs/`、`tasks.md`、`mockups/settings.html`）。执行者两份都读：先读 `design.md` 的决策 D1 到 D14，再按本计划逐任务做。每个任务做完，把 `tasks.md` 里对应编号打勾。

## Global Constraints

- 所有文档、注释、提交信息用中文；注释只写「为什么」，一行为限。
- 迁移只加列和索引，用 `IF NOT EXISTS`，可重复执行，文件小于 5000 字节；不改 `deploy/cfn/`。
- 所有接口在 `/api` 前缀下；新接口都要登录，`@Public()` 白名单不增加；按用户的查询都带 `user_id`。
- 点数以毫点整数存储（1 点 = 1000 毫点）；新用户赠点是 50 点（`NEW_USER_GIFT_POINTS`），清空恢复到同一个数。
- 清空定时是 `0 4 * * *`，容器时区 `Asia/Shanghai`。
- 飞书笔记前缀是固定中文 `【测试账户添加】`，只加在「标题」上，不走多语言。
- 系统提示词和 `backend/src/chat/prompts/__golden__/` 下的黄金文件一个字都不能改。
- 前端新增文案中英文一起写进 `app_zh.arb`、`app_en.arb`，改完跑 `flutter gen-l10n` 并提交生成文件；`lib/` 里不能有中文字符串字面量（`no_hardcoded_cjk_test`），英文渲染不能出现汉字。
- 前端颜色、字号、圆角只用 `context.colors`、`AppText`、`AppRadius`，不写裸色值。
- 后端测试：`cd backend && npx vitest run <文件>`。前端测试：`cd frontend && flutter test <文件>`。静态检查用 `cd frontend && dart analyze`（中文路径下 `flutter analyze` 会崩）。全套测试顺序跑，不要并行（并行时后端连库会超时）。
- 连库的测试需要本地 Postgres（默认 `postgresql://localhost:5432/mysecretary_test`，库名必须以 `_test` 结尾）。没连上时这些测试会被跳过，**跳过不算通过**。
- 不要合并 PR：开 PR、等 CI 绿就停，由作者自己合并。

## 开工前

- [ ] **Step 1: 确认本地数据库可用**

Run: `psql "postgresql://localhost:5432/postgres" -c 'select 1'`
Expected: 返回一行 `1`。连不上就先起一个本地 Postgres，再继续。

- [ ] **Step 2: 跑一遍基线，确认连库测试没有被跳过**

Run: `cd backend && npx vitest run src/users/account-purge.service.spec.ts src/auth/auth.service.spec.ts`
Expected: 全部 PASS，输出里 `skipped` 为 0。

- [ ] **Step 3: 看一眼进行中的两个变更合并后的插件代码**

Run: `git log --oneline -5 -- backend/src/plugins && git status --short`
Expected: 工作区干净。做任务 4、7、8 之前，先重读 `backend/src/plugins/plugin-registry.ts`、`plugin-runtime.ts`、`feishu-notes/feishu-notes.provider.ts`，如果和本计划里的「现状」不一致，以现状为准、改计划里的锚点。

- [ ] **Step 4: 前端基线**

Run: `cd frontend && flutter pub get && flutter test test/api_service_refresh_test.dart`
Expected: PASS。

## File Structure

**后端新增**

| 文件 | 职责 |
|---|---|
| `backend/migrations/2026-12-22-test-account.sql` | `users.is_test` 列和「至多一行」的部分唯一索引 |
| `backend/src/test-account/test-account.constants.ts` | 昵称、工具名两个常量 |
| `backend/src/test-account/test-account-owners.ts` | 读 `test_account.owner_user_ids`，回答「谁在名单里」 |
| `backend/src/test-account/test-account-owners.module.ts` | 只提供名单的小模块，给 `auth`、`users`、`plugins` 用，避免循环依赖 |
| `backend/src/test-account/test-account.service.ts` | 取或创建测试账户、清空、每天 04:00 定时 |
| `backend/src/test-account/test-account.controller.ts` | `POST /test-account/switch`、`POST /test-account/reset` |
| `backend/src/test-account/test-account.module.ts` | 组装上面几个 |

**后端修改**：`users/entities/user.entity.ts`、`auth/session.util.ts`、`auth/auth-response.ts`、`auth/auth.controller.ts`、`auth/auth.module.ts`、`users/users.controller.ts`、`users/users.module.ts`、`users/account-purge.service.ts`、`billing/credit.service.ts`、`i18n/messages.ts`、`app.module.ts`、`chat/chat.module.ts`、`chat/llm.service.ts`、`chat/claim-guard.ts`、`batch-compute/batch-compute.service.ts`、`plugins/plugin-registry.ts`、`plugins/plugin-runtime.ts`、`plugins/plugin.types.ts`、`plugins/plugins.controller.ts`、`plugins/plugin-connection.service.ts`、`plugins/plugins.module.ts`、`plugins/feishu-notes/feishu-notes.provider.ts`、`config.example.yaml`。

**前端新增**

| 文件 | 职责 |
|---|---|
| `frontend/lib/services/test_mode.dart` | 内存里的测试模式开关 |
| `frontend/lib/providers/account_reset.dart` | 切换和清空之后，让用户相关的 Provider 重新加载 |
| `frontend/lib/widgets/test_mode_banner.dart` | 全局顶部横条 |

**前端修改**：`models/user.dart`、`services/api_service.dart`、`providers/auth_provider.dart`、`providers/chat_provider.dart`、`providers/calendar_provider.dart`、`providers/task_reminder_provider.dart`、`pages/settings/settings_page.dart`、`main.dart`、`l10n/app_zh.arb`、`l10n/app_en.arb` 和生成文件、`test/support/auth_fakes.dart`。

---

# 第一部分：后端

### Task 1: `is_test` 列、迁移、会话例外

对应 `tasks.md`：1.1、1.2、2.3。规格：`auth/session-guard`、`auth/password-login`、`auth/test-account` 的前两条。

**Files:**
- Create: `backend/migrations/2026-12-22-test-account.sql`
- Create: `backend/src/users/test-account.migration.spec.ts`
- Create: `backend/src/auth/session.util.spec.ts`
- Modify: `backend/src/users/entities/user.entity.ts`
- Modify: `backend/src/auth/session.util.ts`
- Modify: `deploy/README.md`（迁移表）、`docs/database.md`（`users` 字段和迁移表）

**Interfaces:**
- Produces: `User.isTest: boolean`（列 `is_test`，默认 false）；`isSessionRevoked(user, iat)` 的 `user` 参数多一个可选的 `isTest?: boolean`，为真时不因无邮箱而失效。

- [ ] **Step 1: 写迁移的失败测试**

新建 `backend/src/users/test-account.migration.spec.ts`：

```ts
import { describe, it, expect, afterAll, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';

const FILE = '2026-12-22-test-account.sql';
const sql = () => readFileSync(join(__dirname, '../../migrations', FILE), 'utf8');
const ds: DataSource | null = await createTestDataSource([]);

afterAll(async () => {
  await destroyTestDataSource(ds);
});

describe.skipIf(!ds)(FILE, () => {
  beforeEach(async () => {
    await ds!.query('DROP TABLE IF EXISTS users');
    await ds!.query('CREATE TABLE users (id bigserial PRIMARY KEY, email varchar(254))');
    await ds!.query(`INSERT INTO users (email) VALUES ('a@example.com'), ('b@example.com')`);
  });

  it('老账号的 is_test 都是 false', async () => {
    await ds!.query(sql());
    const rows = await ds!.query('SELECT is_test FROM users ORDER BY id');
    expect(rows.map((r: { is_test: boolean }) => r.is_test)).toEqual([false, false]);
  });

  it('全库至多一个测试账户：第二个 is_test 为真的行被数据库拒绝', async () => {
    await ds!.query(sql());
    await ds!.query('UPDATE users SET is_test = true WHERE id = 1');
    await expect(ds!.query('UPDATE users SET is_test = true WHERE id = 2')).rejects.toThrow(/uq_users_single_test_account/);
  });

  it('可以重复执行，第二次不改变已有数据', async () => {
    await ds!.query(sql());
    await ds!.query('UPDATE users SET is_test = true WHERE id = 1');
    await ds!.query(sql());
    const rows = await ds!.query('SELECT is_test FROM users ORDER BY id');
    expect(rows.map((r: { is_test: boolean }) => r.is_test)).toEqual([true, false]);
  });

  it('文件小于 5000 字节（admin-run-sql.sh 的上限约 5 KB）', () => {
    expect(Buffer.byteLength(sql())).toBeLessThan(5000);
  });
});
```

- [ ] **Step 2: 跑测试，确认因为迁移文件不存在而失败**

Run: `cd backend && npx vitest run src/users/test-account.migration.spec.ts`
Expected: FAIL，报 `ENOENT ... 2026-12-22-test-account.sql`。

- [ ] **Step 3: 写迁移**

新建 `backend/migrations/2026-12-22-test-account.sql`：

```sql
-- users.is_test：测试账户标记。全库至多一行为真，由部分唯一索引保证。
-- 只加列和索引，可以重复执行。
BEGIN;

ALTER TABLE users ADD COLUMN IF NOT EXISTS is_test boolean NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS uq_users_single_test_account ON users (is_test) WHERE is_test;

COMMIT;
```

- [ ] **Step 4: 跑迁移测试，确认通过**

Run: `cd backend && npx vitest run src/users/test-account.migration.spec.ts`
Expected: 4 个 PASS。

- [ ] **Step 5: 写会话判断的失败测试**

新建 `backend/src/auth/session.util.spec.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { isSessionRevoked } from './session.util';

const normal = { email: 'a@example.com', status: 1, passwordUpdatedAt: null };

describe('isSessionRevoked', () => {
  it('普通账户正常放行', () => {
    expect(isSessionRevoked(normal, 100)).toBe(false);
  });

  it('没有邮箱的旧账户一律失效', () => {
    expect(isSessionRevoked({ ...normal, email: null }, 100)).toBe(true);
  });

  it('测试账户没有邮箱也放行', () => {
    expect(isSessionRevoked({ ...normal, email: null, isTest: true }, 100)).toBe(false);
  });

  it('测试账户 status 不是 1 仍然失效', () => {
    expect(isSessionRevoked({ ...normal, email: null, isTest: true, status: 2 }, 100)).toBe(true);
  });

  it('已注销和已封禁的账户失效', () => {
    expect(isSessionRevoked({ ...normal, status: 2 }, 100)).toBe(true);
    expect(isSessionRevoked({ ...normal, status: 3 }, 100)).toBe(true);
  });

  it('改密之前签发的令牌失效，同一秒签发的放行', () => {
    const changed = { ...normal, passwordUpdatedAt: new Date(2000 * 1000) };
    expect(isSessionRevoked(changed, 1999)).toBe(true);
    expect(isSessionRevoked(changed, 2000)).toBe(false);
    expect(isSessionRevoked(changed, undefined)).toBe(true);
  });
});
```

- [ ] **Step 6: 跑测试，确认「测试账户没有邮箱也放行」失败**

Run: `cd backend && npx vitest run src/auth/session.util.spec.ts`
Expected: FAIL，只有「测试账户没有邮箱也放行」一条失败（当前返回 true）。

- [ ] **Step 7: 改 `session.util.ts`**

把整个文件改成：

```ts
import { User } from '../users/entities/user.entity';

// token 是否已失效：没有邮箱的旧账号（测试账户本来就没有邮箱，除外）、非正常状态、或签发早于最近一次改密。
// iat 精确到秒，所以按整秒比较；与改密同一秒内签发的旧 token 不会被撤销（窗口 ≤ 1 秒）。
export function isSessionRevoked(
  user: Pick<User, 'email' | 'status' | 'passwordUpdatedAt'> & { isTest?: boolean },
  iat: number | undefined,
): boolean {
  if (!user.email && !user.isTest) return true;
  if (user.status !== 1) return true;
  if (user.passwordUpdatedAt) {
    if (iat === undefined) return true;
    return iat < Math.floor(user.passwordUpdatedAt.getTime() / 1000);
  }
  return false;
}
```

- [ ] **Step 8: 给 `User` 实体加字段和索引**

在 `backend/src/users/entities/user.entity.ts` 里：把第 1 到 8 行的 import 改成带 `Index`：

```ts
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  OneToMany,
  Index,
} from 'typeorm';
```

把 `@Entity('users')` 上方加一行索引声明：

```ts
// 全库至多一个测试账户；迁移 2026-12-22-test-account.sql 在线上建同名索引
@Index('uq_users_single_test_account', ['isTest'], { unique: true, where: '"is_test" = true' })
@Entity('users')
export class User {
```

在 `status` 字段（`status: number;`）之后、`createdAt` 之前加：

```ts
  // 测试账户：没有邮箱和密码，只能经 POST /test-account/switch 进入
  @Column({ name: 'is_test', type: 'boolean', default: false })
  isTest: boolean;
```

- [ ] **Step 9: 跑相关测试，确认通过，并且没有破坏现有测试**

Run: `cd backend && npx vitest run src/auth src/users src/common`
Expected: 全部 PASS，`skipped` 为 0。

- [ ] **Step 10: 文档：迁移表和 `users` 字段**

在 `deploy/README.md` 迁移表里，紧接 `2026-12-22-plugin-connections.sql` 那一行之后加：

```
| `2026-12-22-test-account.sql` | `users` 加 `is_test` 列（默认 false）和「至多一行为真」的部分唯一索引 | 流水线在发布新镜像之前自动执行，不需要手工操作 |
```

在 `docs/database.md`：`users` 字段表里 `status` 行之后加：

```
| `is_test` | 测试账户标记，默认 false；全库至多一行为真（部分唯一索引）；测试账户没有邮箱和密码，只能经 `POST /test-account/switch` 进入 |
```

迁移表里 `2026-12-22-plugin-connections.sql` 一行之后加：

```
| `2026-12-22-test-account.sql` | `users` 增加 `is_test` 列和「至多一行为真」的部分唯一索引 | 流水线在发布新镜像之前自动执行，不需要手工操作 |
```

- [ ] **Step 11: 提交并勾选**

```bash
git add backend/migrations/2026-12-22-test-account.sql backend/src/users/test-account.migration.spec.ts backend/src/auth/session.util.spec.ts backend/src/users/entities/user.entity.ts backend/src/auth/session.util.ts deploy/README.md docs/database.md
git commit -m "测试账户：users 加 is_test 列，测试账户没有邮箱也不会被判为会话失效"
```

然后在 `openspec/changes/add-test-account/tasks.md` 里把 1.1、1.2、2.3 改成 `- [x]`。

---

### Task 2: 主人名单与配置

对应 `tasks.md`：1.3。规格：`auth/test-account`「只有名单里的用户能切换」的配置部分。

**Files:**
- Create: `backend/src/test-account/test-account-owners.ts`
- Create: `backend/src/test-account/test-account-owners.module.ts`
- Create: `backend/src/test-account/test-account-owners.spec.ts`
- Modify: `backend/config.example.yaml`、`docs/configuration.md`
- Modify: `openspec/changes/add-test-account/tasks.md`（1.3 里去掉 `backend/SETUP.md`）

**Interfaces:**
- Produces: `class TestAccountOwners`，`constructor(config: ConfigService)`，`includes(userId: string): boolean`，`all(): string[]`；`class TestAccountOwnersModule`（提供并导出 `TestAccountOwners`，依赖全局的 `ConfigModule`）。

- [ ] **Step 1: 写失败测试**

新建 `backend/src/test-account/test-account-owners.spec.ts`：

```ts
import { describe, it, expect } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import { TestAccountOwners } from './test-account-owners';

const owners = (value: unknown) =>
  new TestAccountOwners({ get: (key: string) => (key === 'test_account.owner_user_ids' ? value : undefined) } as unknown as ConfigService);

describe('TestAccountOwners：test_account.owner_user_ids', () => {
  it('数字和字符串都认', () => {
    const o = owners([1, '2']);
    expect(o.includes('1')).toBe(true);
    expect(o.includes('2')).toBe(true);
    expect(o.includes('3')).toBe(false);
  });

  it('没配置或为空：谁都不在名单里', () => {
    expect(owners(undefined).includes('1')).toBe(false);
    expect(owners([]).includes('1')).toBe(false);
    expect(owners([]).all()).toEqual([]);
  });

  it('不是数组：当作没配', () => {
    expect(owners('1').includes('1')).toBe(false);
    expect(owners({ a: 1 }).all()).toEqual([]);
  });

  it('去掉空白和空项，重复的只算一个', () => {
    const o = owners([' 5 ', '', null, 5, 6]);
    expect(o.all()).toEqual(['5', '6']);
  });
});
```

- [ ] **Step 2: 跑测试，确认失败**

Run: `cd backend && npx vitest run src/test-account/test-account-owners.spec.ts`
Expected: FAIL，找不到 `./test-account-owners`。

- [ ] **Step 3: 实现名单和模块**

新建 `backend/src/test-account/test-account-owners.ts`：

```ts
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

// 能切换到测试账户的用户编号，来自配置项 test_account.owner_user_ids；没配或为空 = 功能对所有人关闭
@Injectable()
export class TestAccountOwners {
  private readonly ids: ReadonlySet<string>;

  constructor(config: ConfigService) {
    const raw = config.get<unknown>('test_account.owner_user_ids');
    const list = Array.isArray(raw) ? raw : [];
    this.ids = new Set(list.map((v) => String(v ?? '').trim()).filter((v) => v !== ''));
  }

  includes(userId: string): boolean {
    return this.ids.has(String(userId));
  }

  all(): string[] {
    return [...this.ids];
  }
}
```

新建 `backend/src/test-account/test-account-owners.module.ts`：

```ts
import { Module } from '@nestjs/common';
import { TestAccountOwners } from './test-account-owners';

// 只提供名单，不依赖别的模块，auth、users、plugins 都可以安全引入
@Module({ providers: [TestAccountOwners], exports: [TestAccountOwners] })
export class TestAccountOwnersModule {}
```

- [ ] **Step 4: 跑测试，确认通过**

Run: `cd backend && npx vitest run src/test-account/test-account-owners.spec.ts`
Expected: 4 个 PASS。

- [ ] **Step 5: 配置示例和文档**

在 `backend/config.example.yaml` 末尾（`feishu_notes:` 那一段之后）加：

```yaml

# ---- 测试账户（作者自用）----
# 名单里的用户在「我的」页能切换到测试账户；空或不写 = 功能关闭，所有人切换都返回 403。
test_account:
  owner_user_ids: []    # 用户编号（字符串或数字都接受）
```

在 `docs/configuration.md` 第 5 节表格里，`feishu_notes.allowed_user_ids` 那一行之后加：

```
| `test_account.owner_user_ids` | 否（空列表或不写 = 功能关闭） | 能切换到测试账户的用户编号列表（整数或字符串均可）；怎样查自己的编号、怎样上传，见 [`deploy/README.md`](../deploy/README.md)「测试账户」 |
```

- [ ] **Step 6: 调整 `tasks.md` 1.3**

`backend/SETUP.md` 没有列这类配置项（已核对），不改它。在 `openspec/changes/add-test-account/tasks.md` 的 1.3 行里，把：

```
写进 `backend/config.example.yaml`、`docs/configuration.md`、`backend/SETUP.md`，并提供
```

改成：

```
写进 `backend/config.example.yaml`、`docs/configuration.md`，并提供
```

- [ ] **Step 7: 提交并勾选**

```bash
git add backend/src/test-account backend/config.example.yaml docs/configuration.md openspec/changes/add-test-account/tasks.md
git commit -m "测试账户：读取主人名单 test_account.owner_user_ids"
```

把 `tasks.md` 的 1.3 改成 `- [x]`。

### Task 3: 切换接口、资料标记、注销拒绝

对应 `tasks.md`：2.1、2.2、2.4、2.5。规格：`auth/test-account`（除清空外的全部要求）、`user/profile-settings`「测试账户不能注销」。

**Files:**
- Create: `backend/src/test-account/test-account.constants.ts`
- Create: `backend/src/test-account/test-account.service.ts`（本任务只有「取或创建」，清空在任务 4 加）
- Create: `backend/src/test-account/test-account.controller.ts`（本任务只有 `switch`）
- Create: `backend/src/test-account/test-account.module.ts`
- Create: `backend/src/test-account/test-account.http.spec.ts`
- Create: `backend/src/auth/auth.login-test-account.spec.ts`
- Modify: `backend/src/auth/auth-response.ts`、`auth.controller.ts`、`auth.module.ts`
- Modify: `backend/src/users/users.controller.ts`、`users.module.ts`
- Modify: `backend/src/i18n/messages.ts`、`backend/src/app.module.ts`
- Modify: `openspec/changes/add-test-account/specs/auth/test-account/spec.md`、`tasks.md`（登录响应也带两个标记）

**Interfaces:**
- Consumes: `TestAccountOwners.includes/all`（任务 2）；`User.isTest`（任务 1）；`AuthService.generateTokens(user)`（已有，返回 `{ accessToken, refreshToken }`）；`CreditService.initNewUser(userId)`（已有）。
- Produces: `TEST_ACCOUNT_NICKNAME = '测试账户'`；`RESET_TEST_ACCOUNT_TOOL = 'reset_test_account'`；`TestAccountService.ensureAccount(owner: Pick<User, 'timezone' | 'language'>): Promise<User>`；`POST /test-account/switch`；`toUserProfile(user, opts?)` 和 `toAuthResponse(result, opts?)` 的 `opts.canUseTestAccount`；`/users/me` 和登录响应里的 `isTestAccount`、`canUseTestAccount`。

- [ ] **Step 1: 写失败测试（连库的 HTTP 测试）**

新建 `backend/src/test-account/test-account.http.spec.ts`：

```ts
import { describe, it, expect, afterAll, beforeAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { NestExpressApplication } from '@nestjs/platform-express';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';
import { setupApp } from '../app.setup';
import { AuthService } from '../auth/auth.service';
import { CreditService } from '../billing/credit.service';
import { CreditTransaction } from '../billing/entities/credit-transaction.entity';
import { UserCredits } from '../billing/entities/user-credits.entity';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { AccountPurgeService } from '../users/account-purge.service';
import { User } from '../users/entities/user.entity';
import { PURGE_ENTITIES } from '../users/testing/purge-entities';
import { UsersController } from '../users/users.controller';
import { UsersService } from '../users/users.service';
import { TestAccountController } from './test-account.controller';
import { TestAccountOwners } from './test-account-owners';
import { TestAccountService } from './test-account.service';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(PURGE_ENTITIES);

describe.skipIf(!ds)('测试账户：切换、资料标记、注销拒绝（真实登录守卫）', () => {
  let app: NestExpressApplication;
  let baseUrl: string;
  let tokenFor: (id: string) => string;
  let ownerIds: string[] = [];
  const ownersStub = { includes: (id: string) => ownerIds.includes(String(id)), all: () => ownerIds };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({})],
      controllers: [TestAccountController, UsersController],
      providers: [
        TestAccountService,
        UsersService,
        AccountPurgeService,
        CreditService,
        { provide: TestAccountOwners, useValue: ownersStub },
        {
          provide: AuthService,
          inject: [JwtService],
          useFactory: (jwt: JwtService) => ({
            generateTokens: (u: { id: string }) => ({
              accessToken: jwt.sign({ sub: u.id }, { secret: 'default-secret', expiresIn: '2h' }),
              refreshToken: jwt.sign({ sub: u.id }, { secret: 'default-secret', expiresIn: '30d' }),
            }),
          }),
        },
        { provide: ConfigService, useValue: { get: (_key: string, fallback?: unknown) => fallback } },
        { provide: DataSource, useValue: ds },
        { provide: getRepositoryToken(User), useValue: ds!.getRepository(User) },
        { provide: getRepositoryToken(UserCredits), useValue: ds!.getRepository(UserCredits) },
        { provide: getRepositoryToken(CreditTransaction), useValue: ds!.getRepository(CreditTransaction) },
        { provide: APP_GUARD, useClass: JwtAuthGuard },
      ],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    setupApp(app);
    await app.listen(0);
    baseUrl = await app.getUrl();
    const jwt = moduleRef.get(JwtService);
    tokenFor = (id) => jwt.sign({ sub: id }, { secret: 'default-secret' });
  });
  afterAll(async () => {
    await app?.close();
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    vi.restoreAllMocks();
    ownerIds = [];
    await ds!.query(
      'TRUNCATE auth_verification_codes, quota_usage_logs, calendar_sync_acks, batch_compute_logs, chat_messages, tasks, credit_transactions, user_credits, purchase_orders, credit_packages, plugin_installations, plugin_ai_news_digests, plugin_connections, plugin_oauth_states, plugin_feishu_notes_targets, users RESTART IDENTITY CASCADE',
    );
  });

  async function seedUser(email: string): Promise<string> {
    const rows = await ds!.query(
      `INSERT INTO users (email, password_hash, nickname, timezone, language) VALUES ($1, 'h', '我', 'America/New_York', 'en') RETURNING id`,
      [email],
    );
    return String(rows[0].id);
  }
  const auth = (token?: string) => (token ? { Authorization: `Bearer ${token}` } : {});
  const post = (path: string, token?: string) => request(baseUrl).post(`/api${path}`).set(auth(token));
  const get = (path: string, token?: string) => request(baseUrl).get(`/api${path}`).set(auth(token));
  const del = (path: string, token?: string) => request(baseUrl).delete(`/api${path}`).set(auth(token));
  const testAccounts = async () => (await ds!.query('SELECT * FROM users WHERE is_test = true')) as Array<Record<string, unknown>>;

  it('名单内用户切换成功：创建没有邮箱和密码的测试账户，赠初始点数，返回它的令牌和资料', async () => {
    const owner = await seedUser('owner@example.com');
    ownerIds = [owner];

    const res = await post('/test-account/switch', tokenFor(owner));

    expect(res.status).toBe(200);
    expect(res.body.isNew).toBe(false);
    expect(typeof res.body.accessToken).toBe('string');
    expect(typeof res.body.refreshToken).toBe('string');
    expect(res.body.user).toMatchObject({ isTestAccount: true, nickname: '测试账户' });
    const rows = await testAccounts();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ email: null, password_hash: null, nickname: '测试账户', status: 1, timezone: 'America/New_York', language: 'en' });
    const credits = await ds!.query('SELECT balance FROM user_credits WHERE user_id = $1', [String(rows[0].id)]);
    expect(Number(credits[0].balance)).toBe(50_000);
  });

  it('切换得到的令牌能访问接口，资料里 isTestAccount 为真、canUseTestAccount 为假', async () => {
    const owner = await seedUser('owner@example.com');
    ownerIds = [owner];
    const { body } = await post('/test-account/switch', tokenFor(owner));

    const me = await get('/users/me', body.accessToken);

    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({ isTestAccount: true, canUseTestAccount: false, nickname: '测试账户' });
  });

  it('再次切换复用同一个账户，里面的数据不动', async () => {
    const owner = await seedUser('owner@example.com');
    ownerIds = [owner];
    const first = await post('/test-account/switch', tokenFor(owner));
    const testId = String((await testAccounts())[0].id);
    await ds!.query(`INSERT INTO chat_messages (user_id, role, content) VALUES ($1, 1, '你好')`, [testId]);

    const second = await post('/test-account/switch', tokenFor(owner));

    expect(second.status).toBe(200);
    expect(second.body.user.id).toBe(first.body.user.id);
    expect(await testAccounts()).toHaveLength(1);
    const n = await ds!.query('SELECT count(*)::int AS n FROM chat_messages WHERE user_id = $1', [testId]);
    expect(n[0].n).toBe(1);
  });

  it('两个名单内用户同时第一次切换：只创建一个测试账户，两个都成功', async () => {
    const a = await seedUser('a@example.com');
    const b = await seedUser('b@example.com');
    ownerIds = [a, b];

    const [ra, rb] = await Promise.all([post('/test-account/switch', tokenFor(a)), post('/test-account/switch', tokenFor(b))]);

    expect([ra.status, rb.status]).toEqual([200, 200]);
    expect(await testAccounts()).toHaveLength(1);
  });

  it('名单外的用户被拒绝：403，不创建测试账户，响应里没有令牌', async () => {
    const stranger = await seedUser('stranger@example.com');
    ownerIds = ['999'];

    const res = await post('/test-account/switch', tokenFor(stranger));

    expect(res.status).toBe(403);
    expect(res.body.accessToken).toBeUndefined();
    expect(await testAccounts()).toHaveLength(0);
  });

  it('名单没配或为空：所有人都是 403', async () => {
    const someone = await seedUser('someone@example.com');
    ownerIds = [];

    expect((await post('/test-account/switch', tokenFor(someone))).status).toBe(403);
  });

  it('测试账户自己的令牌不能再切换', async () => {
    const owner = await seedUser('owner@example.com');
    ownerIds = [owner];
    const { body } = await post('/test-account/switch', tokenFor(owner));
    ownerIds = [owner, String(body.user.id)];

    expect((await post('/test-account/switch', body.accessToken)).status).toBe(403);
  });

  it('不带令牌：401', async () => {
    expect((await post('/test-account/switch')).status).toBe(401);
  });

  it('名单内的普通用户 canUseTestAccount 为真，名单外为假，isTestAccount 都为假', async () => {
    const owner = await seedUser('owner@example.com');
    const stranger = await seedUser('stranger@example.com');
    ownerIds = [owner];

    const mine = await get('/users/me', tokenFor(owner));
    const theirs = await get('/users/me', tokenFor(stranger));

    expect(mine.body).toMatchObject({ isTestAccount: false, canUseTestAccount: true });
    expect(theirs.body).toMatchObject({ isTestAccount: false, canUseTestAccount: false });
  });

  it('测试账户不能注销：DELETE /users/me 返回 403，账户仍然正常', async () => {
    const owner = await seedUser('owner@example.com');
    ownerIds = [owner];
    const { body } = await post('/test-account/switch', tokenFor(owner));

    const res = await del('/users/me', body.accessToken);

    expect(res.status).toBe(403);
    expect((await testAccounts())[0]).toMatchObject({ status: 1 });
  });
});
```

- [ ] **Step 2: 写失败测试（登录响应带标记）**

新建 `backend/src/auth/auth.login-test-account.spec.ts`：

```ts
import { describe, it, expect, vi } from 'vitest';
import { AuthController } from './auth.controller';
import type { AuthService } from './auth.service';
import type { TestAccountOwners } from '../test-account/test-account-owners';

const user = { id: '7', nickname: 'a', language: 'zh', timezone: 'Asia/Shanghai', isTest: false };
const authService = {
  login: vi.fn().mockResolvedValue({ accessToken: 'a', refreshToken: 'r', user, isNew: false }),
} as unknown as AuthService;
const dto = { email: 'a@example.com', password: 'Passw0rd1' };

describe('POST /auth/login 响应里的测试账户标记', () => {
  it('名单内的用户：canUseTestAccount 为真，isTestAccount 为假', async () => {
    const controller = new AuthController(authService, { includes: (id: string) => id === '7' } as unknown as TestAccountOwners);
    const res = await controller.login(dto);
    expect(res.user).toMatchObject({ isTestAccount: false, canUseTestAccount: true });
  });

  it('名单外的用户：两个都为假', async () => {
    const controller = new AuthController(authService, { includes: () => false } as unknown as TestAccountOwners);
    const res = await controller.login(dto);
    expect(res.user).toMatchObject({ isTestAccount: false, canUseTestAccount: false });
  });

  it('没有注入名单（旧的测试装配）：canUseTestAccount 为假', async () => {
    const res = await new AuthController(authService).login(dto);
    expect(res.user).toMatchObject({ isTestAccount: false, canUseTestAccount: false });
  });
});
```

- [ ] **Step 3: 跑两份测试，确认都失败**

Run: `cd backend && npx vitest run src/test-account/test-account.http.spec.ts src/auth/auth.login-test-account.spec.ts`
Expected: FAIL，找不到 `./test-account.controller`、`./test-account.service`，登录那份报 `canUseTestAccount` 缺失。

- [ ] **Step 4: 常量和文案**

新建 `backend/src/test-account/test-account.constants.ts`：

```ts
export const TEST_ACCOUNT_NICKNAME = '测试账户';
export const RESET_TEST_ACCOUNT_TOOL = 'reset_test_account';
```

在 `backend/src/i18n/messages.ts` 的 `'user.accountDeleted'` 那一行之后加：

```ts
  'testAccount.forbidden': { zh: '没有权限', en: 'Not allowed' },
```

- [ ] **Step 5: 写服务（取或创建）**

新建 `backend/src/test-account/test-account.service.ts`：

```ts
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { isUniqueViolation } from '../auth/email.util';
import { CreditService } from '../billing/credit.service';
import { User } from '../users/entities/user.entity';
import { TEST_ACCOUNT_NICKNAME } from './test-account.constants';

@Injectable()
export class TestAccountService {
  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly credits: CreditService,
  ) {}

  // 第一次切换时创建；并发创建靠部分唯一索引兜底，输的一方重读已有的那一行
  async ensureAccount(owner: Pick<User, 'timezone' | 'language'>): Promise<User> {
    const existing = await this.userRepo.findOne({ where: { isTest: true } });
    if (existing) return existing;
    try {
      const created = await this.userRepo.save(
        this.userRepo.create({
          isTest: true,
          email: null,
          passwordHash: null,
          nickname: TEST_ACCOUNT_NICKNAME,
          timezone: owner.timezone,
          language: owner.language,
        }),
      );
      await this.credits.initNewUser(created.id);
      return created;
    } catch (err) {
      if (isUniqueViolation(err)) return this.userRepo.findOneOrFail({ where: { isTest: true } });
      throw err;
    }
  }
}
```

- [ ] **Step 6: 写控制器和模块**

新建 `backend/src/test-account/test-account.controller.ts`：

```ts
import { Controller, ForbiddenException, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthService } from '../auth/auth.service';
import { toAuthResponse } from '../auth/auth-response';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { t } from '../i18n/messages';
import { User } from '../users/entities/user.entity';
import { TestAccountOwners } from './test-account-owners';
import { TestAccountService } from './test-account.service';

@ApiTags('测试账户')
@ApiBearerAuth()
@Controller('test-account')
export class TestAccountController {
  constructor(
    private readonly service: TestAccountService,
    private readonly owners: TestAccountOwners,
    private readonly auth: AuthService,
  ) {}

  @Post('switch')
  @HttpCode(200)
  @ApiOperation({ summary: '名单内的用户切换到测试账户，返回测试账户的令牌' })
  async switchTo(@CurrentUser() user: User) {
    if (user.isTest || !this.owners.includes(user.id)) throw new ForbiddenException(t('testAccount.forbidden'));
    const account = await this.service.ensureAccount(user);
    return toAuthResponse({ ...this.auth.generateTokens(account), user: account, isNew: false });
  }
}
```

新建 `backend/src/test-account/test-account.module.ts`：

```ts
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { BillingModule } from '../billing/billing.module';
import { User } from '../users/entities/user.entity';
import { TestAccountController } from './test-account.controller';
import { TestAccountOwnersModule } from './test-account-owners.module';
import { TestAccountService } from './test-account.service';

@Module({
  imports: [TypeOrmModule.forFeature([User]), AuthModule, BillingModule, TestAccountOwnersModule],
  controllers: [TestAccountController],
  providers: [TestAccountService],
  exports: [TestAccountService],
})
export class TestAccountModule {}
```

在 `backend/src/app.module.ts`：import 区加 `import { TestAccountModule } from './test-account/test-account.module';`，`imports` 数组里 `PluginsModule,` 之后加 `TestAccountModule,`。

- [ ] **Step 7: 资料里带两个标记**

`backend/src/auth/auth-response.ts`：把 `toUserProfile` 的签名改成 `export function toUserProfile(user: User, opts: { canUseTestAccount?: boolean } = {}) {`，在返回对象最后一项 `assistantName: ...,` 之后加两行：

```ts
    isTestAccount: user.isTest === true,
    canUseTestAccount: opts.canUseTestAccount === true,
```

把 `toAuthResponse` 的签名改成：

```ts
export function toAuthResponse(
  result: { accessToken: string; refreshToken: string; user: User; isNew: boolean },
  opts: { canUseTestAccount?: boolean } = {},
) {
```

并把里面的 `user: toUserProfile(result.user),` 改成 `user: toUserProfile(result.user, opts),`。

`backend/src/auth/auth.controller.ts`：第 1 行 import 加 `Optional`；加 `import { TestAccountOwners } from '../test-account/test-account-owners';`；构造函数和 `login` 改成：

```ts
  constructor(
    private readonly authService: AuthService,
    @Optional() private readonly testAccountOwners?: TestAccountOwners,
  ) {}
```

```ts
  async login(@Body() dto: LoginDto) {
    const result = await this.authService.login(dto.email, dto.password);
    return toAuthResponse(result, { canUseTestAccount: this.testAccountOwners?.includes(result.user.id) ?? false });
  }
```

`backend/src/auth/auth.module.ts`：加 `import { TestAccountOwnersModule } from '../test-account/test-account-owners.module';`，`imports` 数组末尾（`EmailModule,` 之后）加 `TestAccountOwnersModule,`。

`backend/src/users/users.controller.ts`：第 1 行 import 加 `Optional, ForbiddenException`；加 `import { TestAccountOwners } from '../test-account/test-account-owners';`；构造函数改成：

```ts
  constructor(
    private readonly usersService: UsersService,
    @Optional() private readonly testAccountOwners?: TestAccountOwners,
  ) {}
```

`getMe` 返回对象里 `createdAt: user.createdAt,` 之前加：

```ts
      isTestAccount: user.isTest === true,
      canUseTestAccount: user.isTest !== true && (this.testAccountOwners?.includes(user.id) ?? false),
```

`deactivate` 方法体第一行加：

```ts
    if (user.isTest) throw new ForbiddenException(t('testAccount.forbidden'));
```

`backend/src/users/users.module.ts`：加 `import { TestAccountOwnersModule } from '../test-account/test-account-owners.module';`，`imports` 改成 `[TypeOrmModule.forFeature([User]), TestAccountOwnersModule]`。

- [ ] **Step 8: 跑新测试，确认通过**

Run: `cd backend && npx vitest run src/test-account src/auth/auth.login-test-account.spec.ts`
Expected: 全部 PASS，`skipped` 为 0。

- [ ] **Step 9: 回归**

Run: `cd backend && npx vitest run src/auth src/users src/i18n src/common`
Expected: 全部 PASS。

- [ ] **Step 10: 规格和任务清单补一句「登录响应也带标记」**

在 `openspec/changes/add-test-account/specs/auth/test-account/spec.md` 里，把「当前用户资料带出两个标记」那条要求里的句子：

```
其他字段 SHALL 保持不变。客户端 SHALL 只用这两个字段决定入口和横条是否显示，
```

改成：

```
其他字段 SHALL 保持不变。`POST /auth/login` 响应里的用户资料 SHALL 带同样的两个字段，这样用户登录之后不用重启 App 就能看到入口。客户端 SHALL 只用这两个字段决定入口和横条是否显示，
```

并在这条要求最后一个场景（`isTestAccount` SHALL 为 true，`canUseTestAccount` SHALL 为 false 那条）之后加一个场景：

```
#### Scenario: 登录响应也带标记

- **WHEN** 名单内的普通用户调用 `POST /auth/login` 登录成功
- **THEN** 响应里的用户资料 SHALL 带 `isTestAccount` 为 false、`canUseTestAccount` 为 true
```

在 `tasks.md` 的 2.4 行里，把 ``- [ ] 2.4 `GET /users/me` 增加`` 改成 ``- [ ] 2.4 `GET /users/me` 和 `POST /auth/login` 响应的用户资料增加``。

Run: `openspec validate add-test-account --strict`
Expected: `Change 'add-test-account' is valid`。

- [ ] **Step 11: 提交并勾选**

```bash
git add backend/src/test-account backend/src/auth backend/src/users backend/src/i18n/messages.ts backend/src/app.module.ts openspec/changes/add-test-account
git commit -m "测试账户：切换接口、资料里的两个标记、测试账户不能注销"
```

把 `tasks.md` 的 2.1、2.2、2.4、2.5 改成 `- [x]`（2.5 由 Step 1 里「email 为 null、password_hash 为 null」的断言覆盖：任何邮箱都匹配不到这一行）。

### Task 4: 整号清空（服务、定时、接口、点数）

对应 `tasks.md`：1.4、3.1、3.2、3.3、3.4、4.4。规格：`user/test-account-reset` 的前四条要求，`plugin/test-account`「清空之后飞书笔记照常写进原来的表」的数据库部分。

**Files:**
- Create: `backend/src/test-account/test-account.reset.spec.ts`
- Modify: `backend/src/users/account-purge.service.ts`（导出表清单）
- Modify: `backend/src/billing/credit.service.ts`（常量和 `setBalance`）
- Modify: `backend/src/test-account/test-account.service.ts`、`test-account.controller.ts`
- Modify: `backend/src/test-account/test-account.http.spec.ts`（补清空接口的测试）

**Interfaces:**
- Consumes: 任务 3 的 `TestAccountService`（构造参数在本任务改成 `userRepo, dataSource, credits`）。
- Produces: `export const PERSONAL_TABLES`（`account-purge.service.ts`，原来是模块私有常量）；`export const NEW_USER_GIFT_POINTS = 50`；`CreditService.setBalance(userId: string, milliPoints: number, reason: 'test_account_reset', manager: EntityManager): Promise<void>`；`TestAccountService.reset(userId: string): Promise<void>`、`resetExisting(): Promise<void>`、`sweepDaily(): Promise<void>`；`POST /test-account/reset`。

- [ ] **Step 1: 写失败测试（服务层）**

新建 `backend/src/test-account/test-account.reset.spec.ts`：

```ts
import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';
import { CreditService, NEW_USER_GIFT_POINTS } from '../billing/credit.service';
import { CreditTransaction } from '../billing/entities/credit-transaction.entity';
import { UserCredits } from '../billing/entities/user-credits.entity';
import { User } from '../users/entities/user.entity';
import { PURGE_ENTITIES } from '../users/testing/purge-entities';
import { TestAccountService } from './test-account.service';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(PURGE_ENTITIES);

const CLEARED = ['chat_messages', 'tasks', 'calendar_sync_acks', 'batch_compute_logs', 'quota_usage_logs', 'user_feedback', 'plugin_installations', 'plugin_ai_news_digests', 'plugin_oauth_states'] as const;
const KEPT = ['plugin_connections', 'plugin_feishu_notes_targets'] as const;
const INITIAL = NEW_USER_GIFT_POINTS * 1000;

describe.skipIf(!ds)('TestAccountService.reset：整号清空', () => {
  let credits: CreditService;
  let service: TestAccountService;

  beforeEach(async () => {
    vi.restoreAllMocks();
    await ds!.query(
      'TRUNCATE auth_verification_codes, user_feedback, quota_usage_logs, calendar_sync_acks, batch_compute_logs, chat_messages, task_undo_operations, task_undo_batches, tasks, credit_transactions, user_credits, purchase_orders, credit_packages, plugin_installations, plugin_ai_news_digests, plugin_connections, plugin_oauth_states, plugin_feishu_notes_targets, users RESTART IDENTITY CASCADE',
    );
    credits = new CreditService(ds!.getRepository(UserCredits), ds!.getRepository(CreditTransaction), ds!);
    service = new TestAccountService(ds!.getRepository(User), ds!, credits);
  });
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  // 什么个人数据都有的账户；isTest 为假时是普通账户（用来确认不会被动到）
  async function seedAccount(opts: { isTest: boolean; balance?: number }): Promise<string> {
    const rows = await ds!.query(
      `INSERT INTO users (email, is_test, nickname, assistant_name, avatar_url, user_prompt_habit, timezone, language, voice_reply_enabled, night_summary_time, terms_version)
       VALUES ($1, $2, '改过的昵称', '阿福', 'avatar-3', '习惯', 'America/New_York', 'en', false, '22:30:00', '2026-12-02') RETURNING id`,
      [opts.isTest ? null : `u${Math.random()}@example.com`, opts.isTest],
    );
    const id = String(rows[0].id);
    const balance = opts.balance ?? 5000;
    await ds!.query(`INSERT INTO chat_messages (user_id, role, content) VALUES ($1, 1, '你好')`, [id]);
    await ds!.query(`INSERT INTO tasks (user_id, level, title, period_start, period_end, source) VALUES ($1, 4, '任务', '2026-12-03', '2026-12-03', 1)`, [id]);
    await ds!.query(`INSERT INTO calendar_sync_acks (user_id, sync_date, task_count, status) VALUES ($1, '2026-12-03', 1, 1)`, [id]);
    await ds!.query(`INSERT INTO batch_compute_logs (user_id, run_date, window_start, window_end, status) VALUES ($1, '2026-12-03', '2026-12-03', '2027-01-02', 1)`, [id]);
    await ds!.query(`INSERT INTO quota_usage_logs (user_id, source) VALUES ($1, 'credit')`, [id]);
    await ds!.query(`INSERT INTO user_feedback (user_id, category, content, status) VALUES ($1, 'bug', '反馈', 'pending')`, [id]);
    await ds!.query(`INSERT INTO plugin_installations (user_id, plugin_id, installed_at) VALUES ($1, 'feishu-notes', now())`, [id]);
    await ds!.query(`INSERT INTO plugin_ai_news_digests (user_id, digest_date, status, claimed_at) VALUES ($1, '2026-12-20', 'ready', now())`, [id]);
    await ds!.query(
      `INSERT INTO plugin_oauth_states (state, user_id, plugin_id, code_verifier, consented_at, expires_at)
       VALUES ($2, $1, 'feishu-notes', 'cv', now(), now() + interval '10 minutes')`,
      [id, `state-${id}`],
    );
    await ds!.query(`INSERT INTO plugin_connections (user_id, plugin_id, status, consented_at) VALUES ($1, 'feishu-notes', 'connected', now())`, [id]);
    await ds!.query(`INSERT INTO plugin_feishu_notes_targets (user_id, app_token, table_id, table_url) VALUES ($1, 'tok', 'tid', 'https://example.com')`, [id]);
    await ds!.query(`INSERT INTO user_credits (user_id, balance) VALUES ($1, $2)`, [id, balance]);
    await ds!.getRepository(CreditTransaction).save({ userId: id, deltaMilliPoints: -1000, reason: 'consume', balanceAfter: balance });
    return id;
  }
  const count = async (table: string, id: string) =>
    Number((await ds!.query(`SELECT count(*)::int AS n FROM ${table} WHERE user_id = $1`, [id]))[0].n);
  const balanceOf = async (id: string) => Number((await ds!.query('SELECT balance FROM user_credits WHERE user_id = $1', [id]))[0].balance);
  const resetTx = async (id: string) =>
    (await ds!.query(`SELECT delta_milli_points, balance_after FROM credit_transactions WHERE user_id = $1 AND reason = 'test_account_reset'`, [id])) as Array<{ delta_milli_points: string; balance_after: string }>;

  it('新用户赠点是 50 点（清空把余额恢复到同一个数）', () => {
    expect(NEW_USER_GIFT_POINTS).toBe(50);
  });

  it('内容被清空：聊天、任务、同步回执、排期日志、用量日志、反馈、插件安装、新闻缓存、授权中间状态', async () => {
    const id = await seedAccount({ isTest: true });
    await service.reset(id);
    for (const table of CLEARED) expect(await count(table, id), table).toBe(0);
  });

  it('飞书连接和笔记表位置保留，安装记录没了', async () => {
    const id = await seedAccount({ isTest: true });
    await service.reset(id);
    for (const table of KEPT) expect(await count(table, id), table).toBe(1);
    expect(await count('plugin_installations', id)).toBe(0);
  });

  it('资料恢复成初始值，时区、语言和协议同意记录不动，账户本身还在', async () => {
    const id = await seedAccount({ isTest: true });
    await service.reset(id);
    const row = (await ds!.query('SELECT * FROM users WHERE id = $1', [id]))[0];
    expect(row).toMatchObject({
      is_test: true,
      status: 1,
      nickname: '测试账户',
      assistant_name: null,
      avatar_url: null,
      user_prompt_habit: null,
      voice_reply_enabled: true,
      night_summary_time: '21:00:00',
      timezone: 'America/New_York',
      language: 'en',
      terms_version: '2026-12-02',
    });
  });

  it('余额低于初始值：恢复到初始值，记一条 test_account_reset 流水，delta 是正的差额', async () => {
    const id = await seedAccount({ isTest: true, balance: 5000 });
    await service.reset(id);
    expect(await balanceOf(id)).toBe(INITIAL);
    const tx = await resetTx(id);
    expect(tx).toHaveLength(1);
    expect(Number(tx[0].delta_milli_points)).toBe(INITIAL - 5000);
    expect(Number(tx[0].balance_after)).toBe(INITIAL);
  });

  it('余额恰好是初始值：不新增流水', async () => {
    const id = await seedAccount({ isTest: true, balance: INITIAL });
    await service.reset(id);
    expect(await balanceOf(id)).toBe(INITIAL);
    expect(await resetTx(id)).toHaveLength(0);
  });

  it('充值过、余额高于初始值：同样回到初始值，delta 是负的', async () => {
    const id = await seedAccount({ isTest: true, balance: 80_000 });
    await service.reset(id);
    expect(await balanceOf(id)).toBe(INITIAL);
    expect(Number((await resetTx(id))[0].delta_milli_points)).toBe(INITIAL - 80_000);
  });

  it('原来的点数流水保留', async () => {
    const id = await seedAccount({ isTest: true });
    await service.reset(id);
    expect(await count('credit_transactions', id)).toBe(2);
  });

  it('只清测试账户：普通账户的数据一条不动，对普通账户编号调用也什么都不做', async () => {
    const test = await seedAccount({ isTest: true });
    const normal = await seedAccount({ isTest: false });
    await service.reset(test);
    await service.reset(normal);
    for (const table of CLEARED) expect(await count(table, normal), table).toBe(1);
    expect(await balanceOf(normal)).toBe(5000);
  });

  it('清除失败时整体回滚：数据和资料都保持原样', async () => {
    const id = await seedAccount({ isTest: true });
    vi.spyOn(credits, 'setBalance').mockRejectedValueOnce(new Error('boom'));
    await expect(service.reset(id)).rejects.toThrow('boom');
    for (const table of CLEARED) expect(await count(table, id), table).toBe(1);
    expect((await ds!.query('SELECT nickname FROM users WHERE id = $1', [id]))[0].nickname).toBe('改过的昵称');
  });

  it('聊天中途清空之后，仍然能保存助手回复并按本轮扣点', async () => {
    const id = await seedAccount({ isTest: true });
    await service.reset(id);
    await ds!.query(`INSERT INTO chat_messages (user_id, role, content) VALUES ($1, 2, '已清空')`, [id]);
    await credits.consume(id, 4500);
    expect(await count('chat_messages', id)).toBe(1);
    expect(await balanceOf(id)).toBe(INITIAL - 1000);
  });

  it('resetExisting：没有测试账户时什么也不做，有就清空', async () => {
    await expect(service.resetExisting()).resolves.toBeUndefined();
    const id = await seedAccount({ isTest: true });
    await service.resetExisting();
    expect(await count('chat_messages', id)).toBe(0);
  });

  it('每天 04:00 由定时任务调用，出错只记日志', async () => {
    const options = Reflect.getMetadata('SCHEDULE_CRON_OPTIONS', TestAccountService.prototype.sweepDaily);
    expect(options.cronTime).toBe('0 4 * * *');
    vi.spyOn(service, 'resetExisting').mockRejectedValueOnce(new Error('db down'));
    await expect(service.sweepDaily()).resolves.toBeUndefined();
  });
});
```

- [ ] **Step 2: 跑测试，确认失败**

Run: `cd backend && npx vitest run src/test-account/test-account.reset.spec.ts`
Expected: FAIL，`NEW_USER_GIFT_POINTS` 没导出、`service.reset is not a function`。

- [ ] **Step 3: 导出个人数据表清单**

`backend/src/users/account-purge.service.ts` 里，把：

```ts
const PERSONAL_TABLES = [
```

改成：

```ts
export const PERSONAL_TABLES = [
```

（注销的行为不变，测试账户清空复用同一份清单，以后新增个人数据表两处自动同步。）

- [ ] **Step 4: 点数常量和 `setBalance`**

`backend/src/billing/credit.service.ts`：在 `const SEARCH_RESERVE_MILLI = 1000; ...` 那一行之后加：

```ts

// 新用户注册赠送的点数；测试账户清空时恢复到同一个数
export const NEW_USER_GIFT_POINTS = 50;
```

把 `initNewUser` 里的 `await this.topUp(userId, 50, 'gift_new_user');` 改成：

```ts
    await this.topUp(userId, NEW_USER_GIFT_POINTS, 'gift_new_user');
```

在 `async getBalance(` 之前加：

```ts
  // 把余额直接设成指定毫点数并记一条流水（差额为 0 不记）；必须在调用方的事务里执行
  async setBalance(
    userId: string,
    milliPoints: number,
    reason: 'test_account_reset',
    manager: EntityManager,
  ): Promise<void> {
    const rows: Array<{ balance: string }> = await manager.query(
      'SELECT balance FROM user_credits WHERE user_id = $1 FOR UPDATE',
      [userId],
    );
    const before = rows.length > 0 ? Number(rows[0].balance) : 0;
    await manager.query(
      `INSERT INTO user_credits (user_id, balance) VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET balance = $2, updated_at = NOW()`,
      [userId, milliPoints],
    );
    const delta = milliPoints - before;
    if (delta === 0) return;
    await manager.save(CreditTransaction, { userId, deltaMilliPoints: delta, reason, balanceAfter: milliPoints });
  }

```

- [ ] **Step 5: 服务里加清空、定时**

`backend/src/test-account/test-account.service.ts`：整个文件换成：

```ts
import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { isUniqueViolation } from '../auth/email.util';
import { CreditService, NEW_USER_GIFT_POINTS } from '../billing/credit.service';
import { PERSONAL_TABLES } from '../users/account-purge.service';
import { User } from '../users/entities/user.entity';
import { TEST_ACCOUNT_NICKNAME } from './test-account.constants';

// 清空时保留：已连接的第三方账号和飞书笔记表位置（每天重新授权、重新建表代价太大）
const KEPT_TABLES: readonly string[] = ['plugin_connections', 'plugin_feishu_notes_targets'];

@Injectable()
export class TestAccountService {
  private readonly logger = new Logger(TestAccountService.name);

  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly dataSource: DataSource,
    private readonly credits: CreditService,
  ) {}

  // 第一次切换时创建；并发创建靠部分唯一索引兜底，输的一方重读已有的那一行
  async ensureAccount(owner: Pick<User, 'timezone' | 'language'>): Promise<User> {
    const existing = await this.userRepo.findOne({ where: { isTest: true } });
    if (existing) return existing;
    try {
      const created = await this.userRepo.save(
        this.userRepo.create({
          isTest: true,
          email: null,
          passwordHash: null,
          nickname: TEST_ACCOUNT_NICKNAME,
          timezone: owner.timezone,
          language: owner.language,
        }),
      );
      await this.credits.initNewUser(created.id);
      return created;
    } catch (err) {
      if (isUniqueViolation(err)) return this.userRepo.findOneOrFail({ where: { isTest: true } });
      throw err;
    }
  }

  // 整号清空，同一个事务；只作用于 is_test 为真的账户，传普通账户编号什么也不做
  async reset(userId: string): Promise<void> {
    await this.dataSource.transaction(async (em) => {
      const rows = await em.query('SELECT id FROM users WHERE id = $1 AND is_test = true FOR UPDATE', [userId]);
      if (rows.length === 0) return;
      // 表名来自常量清单，不含外来值
      for (const table of PERSONAL_TABLES) {
        if (KEPT_TABLES.includes(table)) continue;
        await em.query(`DELETE FROM ${table} WHERE user_id = $1`, [userId]);
      }
      await em.query(
        `UPDATE users SET nickname = $2, assistant_name = NULL, avatar_url = NULL, user_prompt_habit = NULL,
                night_summary_time = DEFAULT, morning_greeting_time = DEFAULT, voice_reply_enabled = DEFAULT,
                sleep_start_time = DEFAULT, sleep_end_time = DEFAULT, work_start_time = DEFAULT, work_end_time = DEFAULT,
                updated_at = now()
          WHERE id = $1`,
        [userId, TEST_ACCOUNT_NICKNAME],
      );
      await this.credits.setBalance(userId, NEW_USER_GIFT_POINTS * 1000, 'test_account_reset', em);
    });
  }

  async resetExisting(): Promise<void> {
    const account = await this.userRepo.findOne({ where: { isTest: true } });
    if (account) await this.reset(account.id);
  }

  // 每天 04:00（容器时区 Asia/Shanghai，和已注销账号的补扫同一个时间点）
  @Cron('0 4 * * *')
  async sweepDaily(): Promise<void> {
    try {
      await this.resetExisting();
    } catch (err) {
      this.logger.error(`测试账户每日清空失败：${(err as Error).message}`);
    }
  }
}
```

- [ ] **Step 6: 控制器加清空接口**

`backend/src/test-account/test-account.controller.ts`：在 `switchTo` 方法之后、类的右花括号之前加：

```ts

  @Post('reset')
  @HttpCode(200)
  @ApiOperation({ summary: '清空测试账户的数据（只有测试账户自己能调用，不经过点数检查）' })
  async reset(@CurrentUser() user: User) {
    if (!user.isTest) throw new ForbiddenException(t('testAccount.forbidden'));
    await this.service.reset(user.id);
    return { success: true };
  }
```

- [ ] **Step 7: 跑服务层测试，确认通过**

Run: `cd backend && npx vitest run src/test-account/test-account.reset.spec.ts`
Expected: 13 个 PASS，`skipped` 为 0。

- [ ] **Step 8: 补清空接口的 HTTP 测试**

在 `backend/src/test-account/test-account.http.spec.ts` 里，把文件末尾的：

```ts
    expect((await testAccounts())[0]).toMatchObject({ status: 1 });
  });
});
```

替换成：

```ts
    expect((await testAccounts())[0]).toMatchObject({ status: 1 });
  });

  it('测试账户调用 /test-account/reset：200，聊天清空，余额为 0 也能清，点数回到初始值', async () => {
    const owner = await seedUser('owner@example.com');
    ownerIds = [owner];
    const { body } = await post('/test-account/switch', tokenFor(owner));
    const testId = String(body.user.id);
    await ds!.query(`INSERT INTO chat_messages (user_id, role, content) VALUES ($1, 1, '你好')`, [testId]);
    await ds!.query('UPDATE user_credits SET balance = 0 WHERE user_id = $1', [testId]);

    const res = await post('/test-account/reset', body.accessToken);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true });
    const n = await ds!.query('SELECT count(*)::int AS n FROM chat_messages WHERE user_id = $1', [testId]);
    expect(n[0].n).toBe(0);
    const balance = await ds!.query('SELECT balance FROM user_credits WHERE user_id = $1', [testId]);
    expect(Number(balance[0].balance)).toBe(50_000);
  });

  it('普通账户（包括名单内的用户）调用 reset：403，任何数据都不动', async () => {
    const owner = await seedUser('owner@example.com');
    ownerIds = [owner];
    await post('/test-account/switch', tokenFor(owner));
    const testId = String((await testAccounts())[0].id);
    await ds!.query(`INSERT INTO chat_messages (user_id, role, content) VALUES ($1, 1, '测试的'), ($2, 1, '我的')`, [testId, owner]);

    const res = await post('/test-account/reset', tokenFor(owner));

    expect(res.status).toBe(403);
    const n = await ds!.query('SELECT user_id, count(*)::int AS n FROM chat_messages GROUP BY user_id ORDER BY user_id');
    expect(n.map((r: { n: number }) => r.n)).toEqual([1, 1]);
  });

  it('清空接口不带令牌：401', async () => {
    expect((await post('/test-account/reset')).status).toBe(401);
  });
});
```

- [ ] **Step 9: 跑全部相关测试**

Run: `cd backend && npx vitest run src/test-account src/users src/billing src/auth`
Expected: 全部 PASS，`skipped` 为 0；`account-purge.service.spec.ts` 和 `users.delete-account.http.spec.ts` 照旧通过（注销行为没变）。

- [ ] **Step 10: 提交并勾选**

```bash
git add backend/src/test-account backend/src/users/account-purge.service.ts backend/src/billing/credit.service.ts
git commit -m "测试账户：整号清空（每天 04:00、接口），点数恢复到新用户初始值，保留飞书连接"
```

把 `tasks.md` 的 1.4、3.1、3.2、3.3、3.4、4.4 改成 `- [x]`（4.4 的「清空没有调用飞书」由本任务的「清空只执行 SQL、不触碰飞书客户端」保证：`reset` 里没有任何飞书调用，测试里连接和表位置保留；「重新安装后记笔记写进原来的表」留给任务 16 的手机验收）。

### Task 5: 聊天里的 `reset_test_account` 工具和「已清理」护栏

对应 `tasks.md`：3.5、3.6、3.7、4.5。规格：`user/test-account-reset` 的后两条要求，`chat/llm-tools`「向模型提供的工具目录」。

**Files:**
- Create: `backend/src/chat/claim-guard.reset.spec.ts`
- Create: `backend/src/chat/llm.service.reset-account.spec.ts`
- Modify: `backend/src/chat/claim-guard.ts`、`llm.service.ts`、`chat.module.ts`
- Modify: `backend/src/i18n/messages.ts`

**Interfaces:**
- Consumes: `RESET_TEST_ACCOUNT_TOOL`（任务 3）；`TestAccountService.reset(userId)`（任务 4）；`User.isTest`。
- Produces: `LlmService.buildTools` 对 `user.isTest` 的账户多返回名为 `reset_test_account` 的工具；`sync_calendar` 对测试账户返回「测试账户不写系统日历」；`resetCorrectionHint(language)`；`claimsOtherChange` 和 `claimsChangeAfterLookup` 认「已清理」一类说法。`LlmService` 构造函数多一个 `@Optional() testAccount?: TestAccountService`，旧的测试装配不受影响。

- [ ] **Step 1: 写失败测试（声称办好的说法）**

新建 `backend/src/chat/claim-guard.reset.spec.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { claimsChangeAfterLookup, claimsOtherChange, resetCorrectionHint } from './claim-guard';

describe('claim-guard：说「已清空」的说法', () => {
  it.each(['已清理', '已经清空了', '清空好了', '数据清掉了', '都重置好了', '已为你清除了所有数据'])('中文命中：%s', (text) => {
    expect(claimsOtherChange(text, 'zh')).toBe(true);
  });

  it.each(['没清空', '还没有清理', '我可以帮你清空，要现在清吗？'])('中文不命中：%s', (text) => {
    expect(claimsOtherChange(text, 'zh')).toBe(false);
  });

  it.each(["I've cleared all the test data.", 'The data has been wiped.', 'Your test data has been reset.'])('英文命中：%s', (text) => {
    expect(claimsOtherChange(text, 'en')).toBe(true);
  });

  it("英文「I haven't cleared anything yet」不命中", () => {
    expect(claimsOtherChange("I haven't cleared anything yet.", 'en')).toBe(false);
  });

  it('只查询过的回合里，「已清理了」同样不可信', () => {
    expect(claimsChangeAfterLookup('已清理了', 'zh')).toBe(true);
  });

  it('纠正提示点名 reset_test_account，中英文各一句', () => {
    expect(resetCorrectionHint('zh')).toContain('reset_test_account');
    expect(resetCorrectionHint('en')).toContain('reset_test_account');
  });
});
```

- [ ] **Step 2: 写失败测试（工具目录、工具行为、回合内的护栏）**

新建 `backend/src/chat/llm.service.reset-account.spec.ts`：

```ts
import { Test } from '@nestjs/testing';
import { describe, it, expect, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { AIMessageChunk } from '@langchain/core/messages';
import { LlmService } from './llm.service';
import { TasksService } from '../tasks/tasks.service';
import { UsersService } from '../users/users.service';
import { SearchService } from '../search/search.service';
import { CreditService } from '../billing/credit.service';
import { TestAccountService } from '../test-account/test-account.service';
import { fakeCredit, fakeSearch } from './testing/search-stubs';

const base = { timezone: 'Asia/Shanghai', sleepStartTime: '23:00', sleepEndTime: '07:00', workStartTime: '09:00', workEndTime: '18:00', userPromptHabit: null };
const testUser = { ...base, id: '7', isTest: true } as never;
const normalUser = { ...base, id: '3', isTest: false } as never;

describe('LlmService：测试账户的 reset_test_account 工具', () => {
  let reset: ReturnType<typeof vi.fn>;

  async function build(withTestAccount = true) {
    reset = vi.fn(async () => undefined);
    const module = await Test.createTestingModule({
      providers: [
        LlmService,
        { provide: ConfigService, useValue: { get: (key: string, def?: unknown) => ({ 'llm.provider': 'deepseek', 'deepseek.api_key': 'test-key' } as Record<string, unknown>)[key] ?? def } },
        { provide: TasksService, useValue: {} },
        { provide: UsersService, useValue: {} },
        { provide: SearchService, useValue: fakeSearch({ enabled: false }) },
        { provide: CreditService, useValue: fakeCredit() },
        ...(withTestAccount ? [{ provide: TestAccountService, useValue: { reset } }] : []),
      ],
    }).compile();
    return module.get(LlmService);
  }

  const reply = (content: string) => () => {
    const m = new AIMessageChunk({ content });
    (m as unknown as { usage_metadata: unknown }).usage_metadata = { output_tokens: 7, input_tokens: 0, total_tokens: 7 };
    return m;
  };
  const callTool = (name: string) => () => new AIMessageChunk({ content: '', tool_calls: [{ name, args: {}, id: `call-${name}`, type: 'tool_call' }] });

  function scripted(service: LlmService, script: Array<() => AIMessageChunk>) {
    const invokeCalls: unknown[][] = [];
    (service as unknown as { llm: unknown }).llm = {
      bindTools: () => ({
        invoke: async (messages: unknown[]) => {
          invokeCalls.push([...messages]);
          const next = script.shift();
          if (!next) throw new Error('剧本用完了，模型被多调用了一次');
          return next();
        },
      }),
    };
    return invokeCalls;
  }

  async function run(service: LlmService, user: never, message: string) {
    const frames: Array<Record<string, unknown>> = [];
    for await (const raw of service.streamChat(user, message, [], undefined, 'zh')) frames.push(JSON.parse(raw.replace(/^data: /, '').trim()));
    const text = frames.filter((f) => f.type === 'text').map((f) => f.content).join('');
    return { frames, text };
  }

  it('测试账户：8 个固定工具加 reset_test_account', async () => {
    const service = await build();
    const names = service.buildTools(testUser).map((t) => t.name);
    expect(names).toHaveLength(9);
    expect(names).toContain('reset_test_account');
  });

  it('普通账户（含名单内的用户）没有 reset_test_account', async () => {
    const service = await build();
    const names = service.buildTools(normalUser).map((t) => t.name);
    expect(names).toHaveLength(8);
    expect(names).not.toContain('reset_test_account');
  });

  it('没有注入清空服务时，测试账户也不提供这个工具（旧的测试装配）', async () => {
    const service = await build(false);
    expect(service.buildTools(testUser).map((t) => t.name)).not.toContain('reset_test_account');
  });

  it('调用工具：清空的是当前测试账户，返回 done', async () => {
    const service = await build();
    const tool = service.buildTools(testUser).find((t) => t.name === 'reset_test_account')!;
    const result = JSON.parse(await (tool as any).invoke({}));
    expect(reset).toHaveBeenCalledWith('7');
    expect(result.done).toBe(true);
  });

  it('sync_calendar：测试账户如实说不写系统日历，普通账户保持原话', async () => {
    const service = await build();
    const sync = (u: never) => service.buildTools(u).find((t) => t.name === 'sync_calendar')!;
    const forTest = JSON.parse(await (sync(testUser) as any).invoke({}));
    const forNormal = JSON.parse(await (sync(normalUser) as any).invoke({}));
    expect(forTest.message).toContain('不会写入系统日历');
    expect(forTest.message).not.toContain('自动同步');
    expect(forNormal.message).toContain('自动同步');
  });

  it('调用了工具并成功，然后说已清理：不触发纠正，只调用两次模型', async () => {
    const service = await build();
    const calls = scripted(service, [callTool('reset_test_account'), reply('已清理，点数也恢复了')]);
    const { frames, text } = await run(service, testUser, '清理数据');
    expect(reset).toHaveBeenCalledTimes(1);
    expect(text).toBe('已清理，点数也恢复了');
    expect(calls).toHaveLength(2);
    expect(frames.some((f) => f.type === 'tool_result' && f.tool === 'reset_test_account')).toBe(true);
  });

  it('没调用工具就说已清理：这条回复不发出，纠正提示点名 reset_test_account，模型随后真的清空', async () => {
    const service = await build();
    const calls = scripted(service, [reply('已清理'), callTool('reset_test_account'), reply('已清理，点数也恢复了')]);
    const { text } = await run(service, testUser, '清理数据');
    expect(reset).toHaveBeenCalledTimes(1);
    expect(text).toBe('已清理，点数也恢复了');
    expect(calls).toHaveLength(3);
    const reminder = String((calls[1][calls[1].length - 1] as { content: unknown }).content);
    expect(reminder).toContain('没有调用任何工具');
    expect(reminder).toContain('reset_test_account');
  });

  it('纠正之后仍然不调用：如实说没有操作成功，不清空、不发编造的成功', async () => {
    const service = await build();
    scripted(service, [reply('已清理'), reply('已经清空了')]);
    const { text } = await run(service, testUser, '清理数据');
    expect(reset).not.toHaveBeenCalled();
    expect(text).toContain('没有真的操作成功');
    expect(text).not.toContain('已经清空了');
  });
});
```

- [ ] **Step 3: 跑测试，确认失败**

Run: `cd backend && npx vitest run src/chat/claim-guard.reset.spec.ts src/chat/llm.service.reset-account.spec.ts`
Expected: FAIL，`resetCorrectionHint` 不存在，工具目录里没有 `reset_test_account`。

- [ ] **Step 4: 文案**

在 `backend/src/i18n/messages.ts` 的 `'testAccount.forbidden'` 那一行之后加：

```ts
  'testAccount.resetDone': { zh: '测试数据已清空，点数已恢复到初始值', en: 'Test data cleared and points restored to the starting balance' },
  'testAccount.syncCalendarNote': { zh: '测试账户不会写入系统日历，也不会发通知', en: 'The test account does not write to the system calendar or send notifications' },
```

- [ ] **Step 5: 改 `claim-guard.ts`**

1. 英文完成态词表：把 `const EN_DONE = '...marked|set up';` 改成末尾加 `|cleared|wiped|reset`：

```ts
const EN_DONE = 'saved|scheduled|created|added|booked|deleted|removed|cancel(?:l)?ed|updated|rescheduled|moved|marked|set up|cleared|wiped|reset';
```

把 `EN_DONE_WORD` 末尾加 `|wiped|reset`（它里面已经有 `cleared`）：

```ts
const EN_DONE_WORD = 'saved|done|deleted|removed|cleared|gone|cancel(?:l)?ed|undone|reverted|completed|rescheduled|moved|updated|added|created|scheduled|wiped|reset';
```

2. 中文说法：把

```ts
const ZH_CLAIMS_OTHER: RegExp[] = [
  /排好了|安排好了|排妥/,
```

改成：

```ts
// 说已经清理、清空、清除、重置了数据（测试账户的 reset_test_account）；「没清空」这类否定不算
const ZH_RESET_CLAIMS: RegExp[] = [
  /(?<!没|未|不)(?:清理|清空|清除|清掉|重置)(?:好|完|干净)?了/,
  /已经?(?:为你|帮你|给你)?(?:清理|清空|清除|重置)/,
];
const ZH_CLAIMS_OTHER: RegExp[] = [
  /排好了|安排好了|排妥/,
  ...ZH_RESET_CLAIMS,
```

把 `ZH_AFTER_LOOKUP` 开头改成：

```ts
const ZH_AFTER_LOOKUP: RegExp[] = [
  ZH_DID_BY_ME,
  ...ZH_RESET_CLAIMS,
```

3. 在文件末尾（`export const honestFailureText ...` 那一行之后）加：

```ts

const RESET_HINTS: Record<Language, string> = {
  zh: '如果用户是要清理、清空或重置测试数据，调用 reset_test_account，成功之后再回复。',
  en: 'If the user wants the test data cleared or reset, call reset_test_account and reply only after it succeeds.',
};
export const resetCorrectionHint = (language: Language): string => RESET_HINTS[language];
```

- [ ] **Step 6: 改 `llm.service.ts`**

1. import：把 `import { claimsChangeAfterLookup, ... lookupCorrectionPrompt } from './claim-guard';` 里加上 `resetCorrectionHint`，并在它下面加两行：

```ts
import { TestAccountService } from '../test-account/test-account.service';
import { RESET_TEST_ACCOUNT_TOOL } from '../test-account/test-account.constants';
```

2. 把 `TASK_MUTATION_TOOLS` 和它上面的注释改成：

```ts
// 会改动数据的工具（含测试账户的清空）；其余（查询、同步日历、记住习惯、联网搜索）都不算「动手」
const TASK_MUTATION_TOOLS = new Set(['create_task', 'update_task', 'delete_task', 'decompose_task', 'undo_last_change', RESET_TEST_ACCOUNT_TOOL]);
```

3. 构造函数里，`@Optional() private readonly pluginBridge?: PluginChatBridge,` 之后加一行：

```ts
    @Optional() private readonly testAccount?: TestAccountService,
```

4. 把 `syncCalendarTool` 的函数体改成：

```ts
    const syncCalendarTool = tool(
      async () => {
        // 测试账户不写系统日历，不能让模型说「会自动同步」
        if (user.isTest) return JSON.stringify({ done: true, message: t('testAccount.syncCalendarNote', undefined, language) });
        return JSON.stringify({ done: true, message: '客户端会在本次对话结束后自动同步到系统日历，无需手动操作' });
      },
```

（`name`、`description`、`schema` 三项保持不动。）

5. 把 `buildTools` 末尾的：

```ts
    const pluginTools = this.pluginBridge?.buildTools(user, plugins, pluginCards, language) ?? [];
    return [...tools, ...pluginTools];
```

改成：

```ts
    const pluginTools = this.pluginBridge?.buildTools(user, plugins, pluginCards, language) ?? [];
    const testAccount = this.testAccount;
    const resetTools: Array<typeof syncCalendarTool> =
      user.isTest && testAccount
        ? [
            tool(
              async () => {
                await testAccount.reset(userId);
                return JSON.stringify({ done: true, message: t('testAccount.resetDone', undefined, language) });
              },
              {
                name: RESET_TEST_ACCOUNT_TOOL,
                description:
                  '清空测试账户的全部数据（聊天、任务、已装插件等），并把资料和点数恢复成初始值。只在用户明确要求清理、清空或重置数据时调用；用户只是想删个别任务或消息时不要调用，那种情况用 delete_task。',
                schema: z.object({}),
              },
            ),
          ]
        : [];
    return [...tools, ...resetTools, ...pluginTools];
```

6. 把循环里纠正那一行：

```ts
          messages.push(new HumanMessage(noToolWorked ? correctionPrompt(language) : lookupCorrectionPrompt(language)));
```

改成：

```ts
          const hint = user.isTest ? resetCorrectionHint(language) : '';
          messages.push(new HumanMessage((noToolWorked ? correctionPrompt(language) : lookupCorrectionPrompt(language)) + hint));
```

- [ ] **Step 7: 让聊天模块拿到清空服务**

`backend/src/chat/chat.module.ts`：加 `import { TestAccountModule } from '../test-account/test-account.module';`，`imports` 数组里 `SearchModule,` 之后加 `TestAccountModule,`。

- [ ] **Step 8: 跑新测试，确认通过**

Run: `cd backend && npx vitest run src/chat/claim-guard.reset.spec.ts src/chat/llm.service.reset-account.spec.ts`
Expected: 全部 PASS。

- [ ] **Step 9: 回归（含黄金文件和现有护栏测试）**

Run: `cd backend && npx vitest run src/chat src/i18n src/plugins`
Expected: 全部 PASS，`src/chat/prompts/__golden__/` 下的文件没有任何改动（`git status` 里看不到）。如果现有的英文「不命中」用例因为 `EN_DONE` 加了 `reset` 等词而失败：不要放进 `EN_DONE`，改成单独一个常量 `EN_RESET_DONE = 'cleared|wiped|reset'`，只放进 `EN_FIRST_PERSON` 的两条正则和 `(?:has|have) been` 那条里，再跑一遍。

- [ ] **Step 10: 提交并勾选**

```bash
git add backend/src/chat backend/src/i18n/messages.ts
git commit -m "测试账户：聊天里说「清理数据」就清空，sync_calendar 如实回答，「已清理」要有真实调用支撑"
```

把 `tasks.md` 的 3.5、3.6、3.7、4.5 改成 `- [x]`（3.7 由任务 4 里「聊天中途清空之后仍能保存助手回复并扣点」那条测试和本任务的回合内测试共同覆盖；本任务没有发现需要改成「本轮结束后再清空」）。

### Task 6: 夜间排期跳过测试账户

对应 `tasks.md`：4.1。规格：`planning/nightly-batch`「固定时间调度」。

**Files:**
- Create: `backend/src/batch-compute/batch-compute.test-account.spec.ts`
- Modify: `backend/src/batch-compute/batch-compute.service.ts`

- [ ] **Step 1: 写失败测试**

新建 `backend/src/batch-compute/batch-compute.test-account.spec.ts`：

```ts
import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';
import { User } from '../users/entities/user.entity';
import { Task } from '../tasks/entities/task.entity';
import { BatchComputeLog } from './entities/batch-compute-log.entity';
import { BatchComputeService } from './batch-compute.service';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([User, Task, BatchComputeLog]);

describe.skipIf(!ds)('夜间批量排期：不处理测试账户', () => {
  let service: BatchComputeService;

  beforeEach(async () => {
    vi.restoreAllMocks();
    await ds!.query('TRUNCATE batch_compute_logs, tasks, users RESTART IDENTITY CASCADE');
    service = new BatchComputeService(
      ds!.getRepository(User),
      ds!.getRepository(Task),
      ds!.getRepository(BatchComputeLog),
      { llm: { invoke: vi.fn() } } as never,
    );
  });
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  it('runBatchCompute 只处理普通账户：测试账户一次也不处理，也不写运行日志', async () => {
    await ds!.query(`INSERT INTO users (email, password_hash) VALUES ('a@example.com', 'h')`);
    await ds!.query(`INSERT INTO users (is_test, nickname) VALUES (true, '测试账户')`);
    const spy = vi.spyOn(service, 'runForUser').mockResolvedValue(undefined);

    await service.runBatchCompute();

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toMatchObject({ email: 'a@example.com', isTest: false });
    const logs = await ds!.query('SELECT count(*)::int AS n FROM batch_compute_logs');
    expect(logs[0].n).toBe(0);
  });
});
```

- [ ] **Step 2: 跑测试，确认失败**

Run: `cd backend && npx vitest run src/batch-compute/batch-compute.test-account.spec.ts`
Expected: FAIL，`runForUser` 被调用了 2 次。

- [ ] **Step 3: 改用户选择**

`backend/src/batch-compute/batch-compute.service.ts` 里，把：

```ts
    const users = await this.userRepo.find({ where: { status: 1 } });
```

改成：

```ts
    const users = await this.userRepo.find({ where: { status: 1, isTest: false } });
```

- [ ] **Step 4: 跑测试，确认通过，再跑整个目录**

Run: `cd backend && npx vitest run src/batch-compute`
Expected: 全部 PASS。

- [ ] **Step 5: 提交并勾选**

```bash
git add backend/src/batch-compute
git commit -m "测试账户：夜间排期不处理测试账户"
```

把 `tasks.md` 的 4.1 改成 `- [x]`。

---

### Task 7: 插件可见性（测试账户看到主人名单里任一人能看到的插件）

对应 `tasks.md`：4.2。规格：`plugin/test-account`「测试账户能看到主人名单里任何一人能看到的插件」。做之前先看一眼进行中的两个变更合并后的 `plugin-registry.ts`，锚点不一致就以现状为准。

**Files:**
- Create: `backend/src/plugins/plugin-registry.test-account.spec.ts`
- Modify: `backend/src/plugins/plugin-registry.ts`、`plugin-runtime.ts`、`plugin.types.ts`、`plugins.controller.ts`、`plugin-connection.service.ts`、`plugins.module.ts`

**Interfaces:**
- Consumes: `TestAccountOwners.all()`（任务 2）；`User.isTest`。
- Produces: `PluginRegistry.availableTo(userId: string, isTestAccount = false)`、`getAvailable(id: string, userId: string, isTestAccount = false)`；`PluginUserContext.isTestAccount?: boolean`，由 `PluginRuntime.contextFor` 填充（任务 8 用它）。

- [ ] **Step 1: 写失败测试**

新建 `backend/src/plugins/plugin-registry.test-account.spec.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { PluginRegistry } from './plugin-registry';
import { PluginNotFoundError } from './plugin-errors';
import { FakePluginProvider } from './testing/fake-plugin';
import type { TestAccountOwners } from '../test-account/test-account-owners';

const ownersOf = (...ids: string[]) => ({ all: () => ids, includes: (id: string) => ids.includes(id) }) as unknown as TestAccountOwners;
const listed = (...allowed: string[]) => (id: string) => allowed.includes(id);
const idsFor = (registry: PluginRegistry, userId: string, isTest: boolean) => registry.availableTo(userId, isTest).map((p) => p.manifest.id);

describe('PluginRegistry：测试账户能看到主人名单里任一人能看到的插件', () => {
  it('主人在插件的名单里：测试账户能看到，名单外的普通用户看不到', () => {
    const feishu = new FakePluginProvider({ id: 'feishu-like', isAvailableToFn: listed('10') });
    const registry = new PluginRegistry([feishu], ownersOf('10', '11'));
    expect(idsFor(registry, '999', true)).toEqual(['feishu-like']);
    expect(idsFor(registry, '999', false)).toEqual([]);
    expect(idsFor(registry, '10', false)).toEqual(['feishu-like']);
  });

  it('插件对所有人关闭（名单为空）：测试账户也看不到', () => {
    const closed = new FakePluginProvider({ id: 'closed', isAvailableToFn: listed() });
    const registry = new PluginRegistry([closed], ownersOf('10'));
    expect(idsFor(registry, '999', true)).toEqual([]);
  });

  it('主人都不在插件的名单里：测试账户看不到', () => {
    const other = new FakePluginProvider({ id: 'other', isAvailableToFn: listed('99') });
    const registry = new PluginRegistry([other], ownersOf('10', '11'));
    expect(idsFor(registry, '999', true)).toEqual([]);
  });

  it('没有名单限制的插件：测试账户和普通账户看到的一样', () => {
    const open = Object.assign(new FakePluginProvider({ id: 'open' }), { isAvailableTo: undefined });
    const registry = new PluginRegistry([open], ownersOf('10'));
    expect(idsFor(registry, '999', true)).toEqual(['open']);
    expect(idsFor(registry, '999', false)).toEqual(['open']);
  });

  it('没有注入主人名单：测试账户看不到按名单放行的插件', () => {
    const feishu = new FakePluginProvider({ id: 'feishu-like', isAvailableToFn: listed('10') });
    expect(idsFor(new PluginRegistry([feishu]), '999', true)).toEqual([]);
  });

  it('getAvailable：对测试账户可见时返回，不可见时抛 PluginNotFoundError', () => {
    const feishu = new FakePluginProvider({ id: 'feishu-like', isAvailableToFn: listed('10') });
    const registry = new PluginRegistry([feishu], ownersOf('10'));
    expect(registry.getAvailable('feishu-like', '999', true).manifest.id).toBe('feishu-like');
    expect(() => registry.getAvailable('feishu-like', '999', false)).toThrow(PluginNotFoundError);
  });
});
```

- [ ] **Step 2: 跑测试，确认失败**

Run: `cd backend && npx vitest run src/plugins/plugin-registry.test-account.spec.ts`
Expected: FAIL（`availableTo` 只收一个参数，测试账户判断不存在）。

- [ ] **Step 3: 改注册表**

`backend/src/plugins/plugin-registry.ts`：第 1 行 `import { Inject, Injectable } from '@nestjs/common';` 改成 `import { Inject, Injectable, Optional } from '@nestjs/common';`，在 import 区加：

```ts
import { TestAccountOwners } from '../test-account/test-account-owners';
```

把构造函数：

```ts
  constructor(@Inject(PLUGIN_PROVIDERS) private readonly providers: PluginProvider[]) {
    validateProviders(providers);
  }
```

改成：

```ts
  constructor(
    @Inject(PLUGIN_PROVIDERS) private readonly providers: PluginProvider[],
    @Optional() private readonly testAccountOwners?: TestAccountOwners,
  ) {
    validateProviders(providers);
  }
```

把 `availableTo` 和 `getAvailable` 的开头：

```ts
  availableTo(userId: string): PluginProvider[] {
    return this.providers.filter(p => !p.isAvailableTo || p.isAvailableTo(userId));
  }

  // 不存在或对该用户不可用时抛 PluginNotFoundError
  getAvailable(id: string, userId: string): PluginProvider {
    const provider = this.availableTo(userId).find(p => p.manifest.id === id);
```

改成：

```ts
  // 测试账户能看到主人名单里任一人能看到的插件，不需要把它的编号手填进各插件自己的名单
  availableTo(userId: string, isTestAccount = false): PluginProvider[] {
    if (isTestAccount) {
      const ownerIds = this.testAccountOwners?.all() ?? [];
      return this.providers.filter(p => !p.isAvailableTo || ownerIds.some(id => p.isAvailableTo!(id)));
    }
    return this.providers.filter(p => !p.isAvailableTo || p.isAvailableTo(userId));
  }

  // 不存在或对该用户不可用时抛 PluginNotFoundError
  getAvailable(id: string, userId: string, isTestAccount = false): PluginProvider {
    const provider = this.availableTo(userId, isTestAccount).find(p => p.manifest.id === id);
```

- [ ] **Step 4: 上下文里带 `isTestAccount`**

`backend/src/plugins/plugin.types.ts`，`PluginUserContext` 里 `now: Date;` 之后加：

```ts
  /** 当前账户是不是测试账户（飞书笔记据此给标题加前缀）；运行时负责填充 */
  isTestAccount?: boolean;
```

`backend/src/plugins/plugin-runtime.ts` 的 `contextFor` 里，把：

```ts
      language: currentLanguage(),
      now: new Date(),
    };
```

改成：

```ts
      language: currentLanguage(),
      now: new Date(),
      isTestAccount: user.isTest === true,
    };
```

- [ ] **Step 5: 所有调用点把账户类型传进去**

Run:

```bash
cd backend && sed -i '' \
  -e 's/this\.registry\.availableTo(user\.id)/this.registry.availableTo(user.id, user.isTest === true)/g' \
  -e 's/this\.registry\.getAvailable(pluginId, user\.id)/this.registry.getAvailable(pluginId, user.id, user.isTest === true)/g' \
  -e 's/this\.registry\.getAvailable(id, user\.id)/this.registry.getAvailable(id, user.id, user.isTest === true)/g' \
  src/plugins/plugin-runtime.ts src/plugins/plugins.controller.ts src/plugins/plugin-connection.service.ts
grep -n "registry\.\(availableTo\|getAvailable\)" src/plugins/plugin-runtime.ts src/plugins/plugins.controller.ts src/plugins/plugin-connection.service.ts
```

Expected: 列出的每一行都带 `isTest === true`，只有 `plugin-connection.service.ts` 里 `provider = this.registry.getAvailable(pluginId, userId);` 一处还是旧写法（回调里没有 `user` 对象，下一步单独改）。

`backend/src/plugins/plugin-connection.service.ts` 的授权回调里，把：

```ts
    const userRows: Array<{ language: 'zh' | 'en'; timezone: string }> = await this.dataSource.query(
      `SELECT language, timezone FROM users WHERE id = $1`,
```

改成：

```ts
    const userRows: Array<{ language: 'zh' | 'en'; timezone: string; is_test: boolean }> = await this.dataSource.query(
      `SELECT language, timezone, is_test FROM users WHERE id = $1`,
```

把 `provider = this.registry.getAvailable(pluginId, userId);` 改成：

```ts
      provider = this.registry.getAvailable(pluginId, userId, userRows[0]?.is_test === true);
```

- [ ] **Step 6: 模块里引入名单**

`backend/src/plugins/plugins.module.ts`：加 `import { TestAccountOwnersModule } from '../test-account/test-account-owners.module';`，把 `imports` 里：

```ts
    BillingModule,
  ],
  controllers: [PluginsController, PluginOAuthController],
```

改成：

```ts
    BillingModule,
    TestAccountOwnersModule,
  ],
  controllers: [PluginsController, PluginOAuthController],
```

- [ ] **Step 7: 跑新测试和整个插件目录**

Run: `cd backend && npx vitest run src/plugins src/chat`
Expected: 全部 PASS（旧测试里 `registry.availableTo(x)`、`getAvailable(a, b)` 的旧写法仍然有效，因为新参数有默认值）。

- [ ] **Step 8: 提交并勾选**

```bash
git add backend/src/plugins
git commit -m "测试账户：按主人名单派生它能看到的插件，插件上下文带 isTestAccount"
```

把 `tasks.md` 的 4.2 改成 `- [x]`。

---

### Task 8: 飞书笔记标题加「【测试账户添加】」

对应 `tasks.md`：4.3。规格：`plugin/test-account`「测试账户写进飞书的笔记标题带前缀」。

**Files:**
- Create: `backend/src/plugins/feishu-notes/feishu-notes.test-account.spec.ts`
- Modify: `backend/src/plugins/feishu-notes/feishu-notes.provider.ts`

**Interfaces:**
- Consumes: `PluginUserContext.isTestAccount`（任务 7）。
- Produces: `export const TEST_ACCOUNT_NOTE_PREFIX = '【测试账户添加】'`；聊天的 `add_note` 和插件页的 `add_note` 动作在 `ctx.isTestAccount` 为真时，标题以这个前缀开头。

- [ ] **Step 1: 写失败测试**

新建 `backend/src/plugins/feishu-notes/feishu-notes.test-account.spec.ts`：

```ts
import { describe, it, expect, vi } from 'vitest';
import { FeishuNotesProvider, TEST_ACCOUNT_NOTE_PREFIX } from './feishu-notes.provider';
import type { FeishuClient } from './feishu.client';
import type { FeishuNotesTargets } from './feishu-notes.targets';
import type { FeishuConfig } from './feishu.config';
import type { PluginUserContext } from '../plugin.types';

const fakeTarget = { appToken: 'app001', tableId: 'tbl001', tableUrl: 'https://feishu.cn/base/app001?table=tbl001' };
const cfg: FeishuConfig = { appId: 'id', appSecret: 'secret', baseUrl: 'https://open.feishu.cn', scopes: 'offline_access bitable:app', allowedUserIds: ['u1'] };
const TOKEN = 'fake-access-token';

function makeClient(): FeishuClient {
  return {
    addNote: vi.fn().mockResolvedValue({ recordId: 'rec1' }),
    recentNotes: vi.fn().mockResolvedValue([]),
    createNotesBase: vi.fn().mockResolvedValue({ appToken: 'app001', tableId: 'tbl001', url: fakeTarget.tableUrl }),
  } as unknown as FeishuClient;
}
function makeTargets(): FeishuNotesTargets {
  return { get: vi.fn().mockResolvedValue(fakeTarget), save: vi.fn(), deleteFor: vi.fn() } as unknown as FeishuNotesTargets;
}
function makeCtx(over: Partial<PluginUserContext> = {}): PluginUserContext {
  return {
    userId: 'u1',
    timezone: 'Asia/Shanghai',
    language: 'zh',
    now: new Date('2026-12-22T10:00:00Z'),
    account: { status: 'connected', access: { token: vi.fn().mockResolvedValue(TOKEN), invalidate: vi.fn() } },
    ...over,
  };
}
const addNote = (provider: FeishuNotesProvider) => provider.capabilities.find((c) => c.name === 'add_note')!;

describe('飞书笔记：测试账户写的笔记，标题前面加「【测试账户添加】」', () => {
  it('前缀是固定的中文', () => {
    expect(TEST_ACCOUNT_NOTE_PREFIX).toBe('【测试账户添加】');
  });

  it('聊天里记笔记：飞书标题带前缀，内容、标签、来源不动，结果和卡片里的标题与写入一致', async () => {
    const client = makeClient();
    const provider = new FeishuNotesProvider(client, makeTargets(), cfg);
    const { result, card } = await addNote(provider).invoke(makeCtx({ isTestAccount: true }), { content: '记得买牛奶', title: '买牛奶', tags: ['购物'] });
    expect(client.addNote).toHaveBeenCalledWith(
      TOKEN,
      expect.objectContaining({ appToken: 'app001' }),
      expect.objectContaining({ title: '【测试账户添加】买牛奶', content: '记得买牛奶', tags: ['购物'], source: '聊天' }),
    );
    expect(result).toMatchObject({ saved: true, title: '【测试账户添加】买牛奶' });
    expect(JSON.stringify(card)).toContain('【测试账户添加】买牛奶');
  });

  it('没给标题：前缀加内容前 20 个字，内容列是完整原文', async () => {
    const client = makeClient();
    const provider = new FeishuNotesProvider(client, makeTargets(), cfg);
    const content = '这是一段很长的笔记内容，超过了二十个字，测试默认标题的截断';
    await addNote(provider).invoke(makeCtx({ isTestAccount: true }), { content });
    expect(client.addNote).toHaveBeenCalledWith(
      TOKEN,
      expect.any(Object),
      expect.objectContaining({ title: `【测试账户添加】${content.slice(0, 20)}`, content }),
    );
  });

  it('英文界面前缀不变', async () => {
    const client = makeClient();
    const provider = new FeishuNotesProvider(client, makeTargets(), cfg);
    await addNote(provider).invoke(makeCtx({ isTestAccount: true, language: 'en' }), { content: 'Buy milk', title: 'Milk' });
    expect(client.addNote).toHaveBeenCalledWith(
      TOKEN,
      expect.any(Object),
      expect.objectContaining({ title: '【测试账户添加】Milk' }),
    );
  });

  it('普通账户不加前缀', async () => {
    const client = makeClient();
    const provider = new FeishuNotesProvider(client, makeTargets(), cfg);
    await addNote(provider).invoke(makeCtx({ isTestAccount: false }), { content: '记得买牛奶', title: '买牛奶' });
    expect(client.addNote).toHaveBeenCalledWith(TOKEN, expect.any(Object), expect.objectContaining({ title: '买牛奶' }));
  });

  it('在插件页添加：标题带前缀，内容是输入的原文，来源是插件页', async () => {
    const client = makeClient();
    const provider = new FeishuNotesProvider(client, makeTargets(), cfg);
    await provider.handleAction(makeCtx({ isTestAccount: true }), { action: 'add_note', text: '周末给爸妈打电话' });
    expect(client.addNote).toHaveBeenCalledWith(
      TOKEN,
      expect.any(Object),
      expect.objectContaining({ title: '【测试账户添加】周末给爸妈打电话', content: '周末给爸妈打电话', source: '插件页' }),
    );
  });
});
```

- [ ] **Step 2: 跑测试，确认失败**

Run: `cd backend && npx vitest run src/plugins/feishu-notes/feishu-notes.test-account.spec.ts`
Expected: FAIL，`TEST_ACCOUNT_NOTE_PREFIX` 没导出。

- [ ] **Step 3: 改飞书笔记提供者**

`backend/src/plugins/feishu-notes/feishu-notes.provider.ts`：在 `/** 从 ctx.account 安全地取 token；缺失或 ReauthRequiredError → null */` 这一行之前加：

```ts
// 测试账户写进飞书的笔记，标题前面加这个前缀，免得和真实笔记混在一起；固定中文，与界面语言无关
export const TEST_ACCOUNT_NOTE_PREFIX = '【测试账户添加】';

function withTestPrefix(title: string, isTestAccount: boolean | undefined): string {
  return isTestAccount ? `${TEST_ACCOUNT_NOTE_PREFIX}${title}` : title;
}

```

聊天的 `add_note` 里，把：

```ts
            title:      (title ?? content.slice(0, 20)),
```

改成：

```ts
            title:      withTestPrefix(title ?? content.slice(0, 20), ctx.isTestAccount),
```

`handleAction` 里，把：

```ts
      title: content.slice(0, 20),
```

改成：

```ts
      title: withTestPrefix(content.slice(0, 20), ctx.isTestAccount),
```

（两条路径最后都走 `writeNote`；卡片和返回结果用的是加过前缀的 `noteArgs.title`，所以聊天里看到的标题和飞书里一致。）

- [ ] **Step 4: 跑测试，确认通过，并跑飞书笔记全部现有测试**

Run: `cd backend && npx vitest run src/plugins/feishu-notes`
Expected: 全部 PASS。

- [ ] **Step 5: 后端全量回归**

Run: `cd backend && npx vitest run`
Expected: 全部 PASS，`skipped` 为 0；`npm run lint` 无新增告警（`cd backend && npm run lint`）。

- [ ] **Step 6: 提交并勾选**

```bash
git add backend/src/plugins/feishu-notes
git commit -m "测试账户：写进飞书的笔记标题加「【测试账户添加】」"
```

把 `tasks.md` 的 4.3 改成 `- [x]`。

---

# 第二部分：前端

后端任务 1 到 8 做完、`cd backend && npx vitest run` 全绿之后再开始这一部分。

### Task 9: 用户模型的两个标记、测试模式开关、令牌另存

对应 `tasks.md`：5.1、5.2。规格：`user/test-account-mode`「切换时另存我的令牌，切回时本地换回」「测试账户的会话失效时退回我的账户」。

**Files:**
- Create: `frontend/lib/services/test_mode.dart`
- Create: `frontend/test/test_account_model_test.dart`
- Create: `frontend/test/api_service_test_mode_test.dart`
- Modify: `frontend/lib/models/user.dart`、`frontend/lib/services/api_service.dart`

**Interfaces:**
- Produces: `AppUser.isTestAccount`、`AppUser.canUseTestAccount`（都默认 false）；`class TestMode { static bool active; }`；`ApiService.enterTestMode(String testAccess, String testRefresh): Future<void>`、`leaveTestMode(): Future<bool>`、`hasOwnerTokens(): Future<bool>`、`switchToTestAccount(): Future<Map<String, dynamic>>`、`resetTestAccount(): Future<void>`；`ApiService.init` 多一个可选参数 `onTestSessionLost`。

- [ ] **Step 1: 写失败测试（用户模型）**

新建 `frontend/test/test_account_model_test.dart`：

```dart
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/user.dart';

void main() {
  test('缺省：两个标记都是 false', () {
    final u = AppUser.fromJson({'id': '1'});
    expect(u.isTestAccount, isFalse);
    expect(u.canUseTestAccount, isFalse);
  });

  test('服务端给了就照用', () {
    final u = AppUser.fromJson({'id': '1', 'isTestAccount': true, 'canUseTestAccount': false});
    expect(u.isTestAccount, isTrue);
    final owner = AppUser.fromJson({'id': '2', 'isTestAccount': false, 'canUseTestAccount': true});
    expect(owner.canUseTestAccount, isTrue);
  });

  test('copyWith 保留两个标记', () {
    final u = AppUser.fromJson({'id': '1', 'isTestAccount': true, 'canUseTestAccount': true});
    final copy = u.copyWith(nickname: '新名字');
    expect(copy.nickname, '新名字');
    expect(copy.isTestAccount, isTrue);
    expect(copy.canUseTestAccount, isTrue);
  });
}
```

- [ ] **Step 2: 写失败测试（令牌另存）**

新建 `frontend/test/api_service_test_mode_test.dart`：

```dart
import 'dart:convert';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/api_service.dart';

class _Server implements HttpClientAdapter {
  final expired = <String>{};
  bool refreshRejected = false;

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? requestStream, Future<void>? cancelFuture) async {
    ResponseBody json(int status, Object body) => ResponseBody.fromString(
          jsonEncode(body),
          status,
          headers: {Headers.contentTypeHeader: ['application/json']},
        );
    if (options.path.endsWith('/auth/refresh')) {
      return refreshRejected ? json(401, {'message': '过期'}) : json(200, {'accessToken': 'new-access', 'refreshToken': 'new-refresh'});
    }
    final auth = options.headers['Authorization'] as String?;
    if (auth == null || expired.contains(auth.replaceFirst('Bearer ', ''))) return json(401, {'message': 'Unauthorized'});
    return json(200, {'id': '1'});
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  const storage = FlutterSecureStorage();
  late _Server server;
  var sessionExpiredCalls = 0;
  var testSessionLostCalls = 0;

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({'access_token': 'own-access', 'refresh_token': 'own-refresh'});
    server = _Server();
    sessionExpiredCalls = 0;
    testSessionLostCalls = 0;
    ApiService().init(
      httpClientAdapter: server,
      onSessionExpired: () => sessionExpiredCalls++,
      onTestSessionLost: () => testSessionLostCalls++,
    );
  });

  test('enterTestMode：我的令牌另存一份，当前令牌换成测试令牌', () async {
    await ApiService().enterTestMode('test-access', 'test-refresh');

    expect(await storage.read(key: 'access_token'), 'test-access');
    expect(await storage.read(key: 'refresh_token'), 'test-refresh');
    expect(await storage.read(key: 'owner_access_token'), 'own-access');
    expect(await storage.read(key: 'owner_refresh_token'), 'own-refresh');
    expect(await ApiService().hasOwnerTokens(), isTrue);
  });

  test('leaveTestMode：把我的令牌换回来，另存的副本删掉；再调一次返回 false', () async {
    await ApiService().enterTestMode('test-access', 'test-refresh');

    expect(await ApiService().leaveTestMode(), isTrue);

    expect(await storage.read(key: 'access_token'), 'own-access');
    expect(await storage.read(key: 'refresh_token'), 'own-refresh');
    expect(await storage.read(key: 'owner_access_token'), isNull);
    expect(await storage.read(key: 'owner_refresh_token'), isNull);
    expect(await ApiService().hasOwnerTokens(), isFalse);
    expect(await ApiService().leaveTestMode(), isFalse);
  });

  test('没有另存的令牌时 leaveTestMode 什么也不改', () async {
    expect(await ApiService().leaveTestMode(), isFalse);

    expect(await storage.read(key: 'access_token'), 'own-access');
    expect(await storage.read(key: 'refresh_token'), 'own-refresh');
  });

  test('测试模式里刷新被拒：换回我的令牌、通知界面回到我的账户，不当作退出登录', () async {
    await ApiService().enterTestMode('test-access', 'test-refresh');
    server.expired.add('test-access');
    server.refreshRejected = true;

    await expectLater(ApiService().getMe(), throwsA(isA<DioException>()));

    expect(await storage.read(key: 'access_token'), 'own-access');
    expect(await storage.read(key: 'refresh_token'), 'own-refresh');
    expect(await storage.read(key: 'owner_refresh_token'), isNull);
    expect(testSessionLostCalls, 1);
    expect(sessionExpiredCalls, 0);
  });

  test('普通账户刷新被拒：照旧清空令牌并通知会话过期', () async {
    server.expired.add('own-access');
    server.refreshRejected = true;

    await expectLater(ApiService().getMe(), throwsA(isA<DioException>()));

    expect(await storage.read(key: 'access_token'), isNull);
    expect(sessionExpiredCalls, 1);
    expect(testSessionLostCalls, 0);
  });
}
```

- [ ] **Step 3: 跑测试，确认失败**

Run: `cd frontend && flutter test test/test_account_model_test.dart test/api_service_test_mode_test.dart`
Expected: FAIL（`isTestAccount` 不存在、`enterTestMode` 不存在、`init` 没有 `onTestSessionLost`）。

- [ ] **Step 4: 开关**

新建 `frontend/lib/services/test_mode.dart`：

```dart
// 测试模式开关：内存里的一个布尔，由登录态写入（见 AuthNotifier）。
// 打开时，日历同步和本地通知调度一律不执行，手机上真实的系统日历和提醒不受影响。
class TestMode {
  TestMode._();
  static bool active = false;
}
```

- [ ] **Step 5: 用户模型**

`frontend/lib/models/user.dart`：

1. 把 `  final String workEndTime;\n\n  const AppUser({` 改成：

```dart
  final String workEndTime;
  // 测试账户标记，来自 GET /users/me 和登录响应
  final bool isTestAccount;
  final bool canUseTestAccount;

  const AppUser({
```

2. 把构造函数里的 `    required this.workEndTime,\n  });` 改成：

```dart
    required this.workEndTime,
    this.isTestAccount = false,
    this.canUseTestAccount = false,
  });
```

3. `fromJson` 里 `workEndTime: json['workEndTime'] as String? ?? '18:00',` 之后加：

```dart
        isTestAccount: json['isTestAccount'] as bool? ?? false,
        canUseTestAccount: json['canUseTestAccount'] as bool? ?? false,
```

4. `copyWith` 返回的 `AppUser(` 里 `workEndTime: workEndTime ?? this.workEndTime,` 之后加：

```dart
        isTestAccount: isTestAccount,
        canUseTestAccount: canUseTestAccount,
```

- [ ] **Step 6: `ApiService` 的令牌另存和两个新接口**

`frontend/lib/services/api_service.dart`：

1. 字段：`void Function()? _onSessionExpired;` 之后加 `  void Function()? _onTestSessionLost;`。

2. 把 `init` 的签名和开头：

```dart
  void init({void Function()? on402, void Function()? onSessionExpired, HttpClientAdapter? httpClientAdapter}) {
    _on402 = on402;
    _onSessionExpired = onSessionExpired;
```

改成：

```dart
  // onTestSessionLost：测试账户的刷新令牌被拒绝时，已经把我的令牌换回来了，用来让界面回到我的账户
  void init({
    void Function()? on402,
    void Function()? onSessionExpired,
    void Function()? onTestSessionLost,
    HttpClientAdapter? httpClientAdapter,
  }) {
    _on402 = on402;
    _onSessionExpired = onSessionExpired;
    _onTestSessionLost = onTestSessionLost;
```

3. `_refreshToken` 里把：

```dart
      if (e.response?.statusCode == 401) {
        await logout();
        _onSessionExpired?.call();
      }
```

改成：

```dart
      if (e.response?.statusCode == 401) {
        // 测试账户的会话失效：换回我的令牌，不当作退出登录
        if (await leaveTestMode()) {
          _onTestSessionLost?.call();
        } else {
          await logout();
          _onSessionExpired?.call();
        }
      }
```

4. 在 `logout()` 方法之后加：

```dart

  static const _ownerAccessKey = 'owner_access_token';
  static const _ownerRefreshKey = 'owner_refresh_token';

  // 切到测试账户：先另存我的令牌，再换上测试令牌（中途出错时我的令牌不会丢）
  Future<void> enterTestMode(String testAccess, String testRefresh) async {
    final access = await _storage.read(key: 'access_token');
    final refresh = await _storage.read(key: 'refresh_token');
    if (access != null) await _storage.write(key: _ownerAccessKey, value: access);
    if (refresh != null) await _storage.write(key: _ownerRefreshKey, value: refresh);
    await saveTokens(testAccess, testRefresh);
  }

  // 本机有没有另存的「我的」令牌；没有就没法切回
  Future<bool> hasOwnerTokens() async => (await _storage.read(key: _ownerRefreshKey)) != null;

  // 切回我的账户：把另存的令牌换回来并删掉另存的副本；没有另存的令牌时什么也不改，返回 false
  Future<bool> leaveTestMode() async {
    final refresh = await _storage.read(key: _ownerRefreshKey);
    if (refresh == null) return false;
    final access = await _storage.read(key: _ownerAccessKey);
    if (access != null) {
      await _storage.write(key: 'access_token', value: access);
    } else {
      await _storage.delete(key: 'access_token');
    }
    await _storage.write(key: 'refresh_token', value: refresh);
    await _storage.delete(key: _ownerAccessKey);
    await _storage.delete(key: _ownerRefreshKey);
    return true;
  }
```

5. 在 `deleteAccount()` 方法之后加：

```dart

  // 名单内的用户换测试账户的令牌；响应和登录同形
  Future<Map<String, dynamic>> switchToTestAccount() async {
    final resp = await _dio.post('/test-account/switch');
    return resp.data as Map<String, dynamic>;
  }

  Future<void> resetTestAccount() async {
    await _dio.post('/test-account/reset');
  }
```

- [ ] **Step 7: 跑测试，确认通过，再跑已有的令牌相关测试**

Run: `cd frontend && flutter test test/test_account_model_test.dart test/api_service_test_mode_test.dart test/api_service_refresh_test.dart test/api_service_delete_test.dart test/api_language_header_test.dart`
Expected: 全部 PASS。

- [ ] **Step 8: 静态检查、提交并勾选**

Run: `cd frontend && dart analyze lib/models/user.dart lib/services`
Expected: `No issues found!`。

```bash
git add frontend/lib/services/test_mode.dart frontend/lib/models/user.dart frontend/lib/services/api_service.dart frontend/test/test_account_model_test.dart frontend/test/api_service_test_mode_test.dart
git commit -m "测试账户：用户模型两个标记，令牌另存、切回、测试会话失效时退回我的账户"
```

把 `tasks.md` 的 5.1、5.2 改成 `- [x]`。

---

### Task 10: 测试模式下关掉日历同步和本地通知

对应 `tasks.md`：5.6。规格：`calendar/sync`「同步触发时机」、`notification/task-reminder`「通知调度与日历同步并列」、`user/test-account-mode`「测试模式下不写系统日历、不安排本地通知，也不动已有的」。

**Files:**
- Create: `frontend/test/test_mode_gates_test.dart`
- Modify: `frontend/lib/providers/calendar_provider.dart`、`frontend/lib/providers/task_reminder_provider.dart`

**Interfaces:**
- Consumes: `TestMode.active`（任务 9）。
- Produces: 测试模式下 `CalendarNotifier.syncToday()` 直接返回 0、`CalendarNotifier.refreshReminders()` 和 `ReminderStatusNotifier` 的重排什么都不做；普通模式行为不变。`CalendarService` 和 `TaskReminderScheduler` 本身不改。

- [ ] **Step 1: 写失败测试**

新建 `frontend/test/test_mode_gates_test.dart`：

```dart
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/providers/calendar_provider.dart';
import 'package:mysecretary/providers/task_reminder_provider.dart';
import 'package:mysecretary/services/task_reminder/reminder_preference.dart';
import 'package:mysecretary/services/test_mode.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/reminder_fakes.dart';
import 'support/task_fixtures.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late FakeReminderPlatform platform;

  setUp(() {
    SharedPreferences.setMockInitialValues({ReminderPreference.key: true});
    FlutterSecureStorage.setMockInitialValues({});
    platform = FakeReminderPlatform();
  });
  tearDown(() => TestMode.active = false);

  var fetches = 0, syncs = 0, reminders = 0, acks = 0;
  setUp(() => fetches = syncs = reminders = acks = 0);

  CalendarNotifier build() => CalendarNotifier(
        fetchUpcoming: () async {
          fetches++;
          return [makeTask(id: 'a')];
        },
        syncCalendar: (_) async {
          syncs++;
          return true;
        },
        scheduleReminders: (_) async {
          reminders++;
        },
        reportAck: (_, __, ___) async {
          acks++;
        },
        setCompletion: (id, done) async => makeTask(id: id),
      );

  group('CalendarNotifier', () {
    test('普通模式（对照）：syncToday 取任务、写系统日历、排通知、上报', () async {
      expect(await build().syncToday(), 1);
      expect([fetches, syncs, reminders, acks], [1, 1, 1, 1]);
    });

    test('测试模式：syncToday 不取任务、不写系统日历、不排通知、不上报', () async {
      TestMode.active = true;
      expect(await build().syncToday(), 0);
      expect([fetches, syncs, reminders, acks], [0, 0, 0, 0]);
    });

    test('测试模式：refreshReminders 不取任务也不排通知', () async {
      TestMode.active = true;
      await build().refreshReminders();
      expect([fetches, reminders], [0, 0]);
    });

    test('测试模式：勾选完成之后不重排通知', () async {
      TestMode.active = true;
      await build().setTaskCompleted('a', true);
      await Future<void>.delayed(Duration.zero);
      expect([fetches, reminders], [0, 0]);
    });
  });

  group('ReminderStatusNotifier', () {
    ReminderStatusNotifier buildStatus() => ReminderStatusNotifier(
          makeScheduler(platform),
          fetchUpcoming: () async {
            fetches++;
            return [makeTask()];
          },
        );

    test('普通模式（对照）：开启「任务提醒」会取任务并安排通知', () async {
      await buildStatus().enable();
      expect(fetches, 1);
      expect(platform.pending, hasLength(1));
    });

    test('测试模式：开启「任务提醒」不取任务也不安排通知', () async {
      TestMode.active = true;
      await buildStatus().enable();
      expect(fetches, 0);
      expect(platform.pending, isEmpty);
    });
  });
}
```

- [ ] **Step 2: 跑测试，确认测试模式的几条失败**

Run: `cd frontend && flutter test test/test_mode_gates_test.dart`
Expected: 「普通模式（对照）」两条 PASS，测试模式的四条 FAIL（计数不是 0）。

- [ ] **Step 3: 在三个出口加判断**

`frontend/lib/providers/calendar_provider.dart`：在 `import '../services/task_reminder/task_reminder_scheduler.dart';` 之后加 `import '../services/test_mode.dart';`。

把 `syncToday` 的开头：

```dart
  Future<int> syncToday() async {
    final tasks = await _fetchUpcoming();
```

改成：

```dart
  Future<int> syncToday() async {
    // 测试模式：不写系统日历、不排通知，真实日历和提醒不受影响（user/test-account-mode）
    if (TestMode.active) return 0;
    final tasks = await _fetchUpcoming();
```

把 `refreshReminders` 的开头：

```dart
  Future<void> refreshReminders() async {
    try {
      await _runReminders(await _fetchUpcoming());
```

改成：

```dart
  Future<void> refreshReminders() async {
    if (TestMode.active) return;
    try {
      await _runReminders(await _fetchUpcoming());
```

`frontend/lib/providers/task_reminder_provider.dart`：在 `import '../services/task_reminder/task_reminder_scheduler.dart';` 之后加 `import '../services/test_mode.dart';`，把 `_reschedule` 的开头：

```dart
  Future<void> _reschedule() async {
    try {
      await _scheduler.reschedule(await _fetchUpcoming());
```

改成：

```dart
  Future<void> _reschedule() async {
    if (TestMode.active) return;
    try {
      await _scheduler.reschedule(await _fetchUpcoming());
```

- [ ] **Step 4: 跑新测试和现有的日历、通知测试**

Run: `cd frontend && flutter test test/test_mode_gates_test.dart test/calendar_sync_reminders_test.dart test/calendar_refresh_reminders_test.dart test/reminder_status_test.dart test/reminder_triggers_test.dart test/settings_reminder_test.dart`
Expected: 全部 PASS。

- [ ] **Step 5: 提交并勾选**

```bash
git add frontend/lib/providers/calendar_provider.dart frontend/lib/providers/task_reminder_provider.dart frontend/test/test_mode_gates_test.dart
git commit -m "测试账户：测试模式下不写系统日历、不排本地通知"
```

把 `tasks.md` 的 5.6 改成 `- [x]`（「切换动作自己不调用 clearAll」由任务 11 的切换实现保证，那里有对应测试）。

---

### Task 11: 切换、切回、清空，以及用户相关状态的重置

对应 `tasks.md`：5.3。规格：`user/test-account-mode`「切换时另存我的令牌，切回时本地换回」「切换和清空之后，用户相关的界面状态整体重置」「测试账户的会话失效时退回我的账户」。

**Files:**
- Create: `frontend/lib/providers/account_reset.dart`
- Create: `frontend/test/auth_test_account_test.dart`
- Modify: `frontend/lib/providers/auth_provider.dart`、`frontend/lib/main.dart`

**Interfaces:**
- Consumes: 任务 9 的 `ApiService` 方法和 `TestMode`；`billingProvider`、`calendarProvider`、`chatProvider`、`pluginsProvider`。
- Produces: `AuthNotifier({onSignedOut, onAccountChanged})`；`AuthNotifier.switchToTestAccount(): Future<bool>`、`switchBack(): Future<bool>`、`resetTestData(): Future<void>`、`afterTestDataReset(): Future<void>`、`testSessionLost(): void`、`refreshProfile(): Future<void>`；`resetUserScopedState(Ref ref, {bool includeChat = true})`；`ownerTokensProvider`（`FutureProvider.autoDispose<bool>`）。

- [ ] **Step 1: 写失败测试**

新建 `frontend/test/auth_test_account_test.dart`：

```dart
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/billing_provider.dart';
import 'package:mysecretary/providers/calendar_provider.dart';
import 'package:mysecretary/providers/chat_provider.dart';
import 'package:mysecretary/providers/plugins_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/test_mode.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/billing_fakes.dart';
import 'support/fake_http.dart';

Map<String, dynamic> profile({required bool isTest}) => {
      'id': isTest ? '99' : '1',
      'nickname': isTest ? '测试账户' : '小明',
      'timezone': 'Asia/Shanghai',
      'language': 'zh',
      'voiceReplyEnabled': true,
      'nightSummaryTime': '21:00:00',
      'morningGreetingTime': '07:00:00',
      'sleepStartTime': '23:00',
      'sleepEndTime': '07:00',
      'workStartTime': '09:00',
      'workEndTime': '18:00',
      'isTestAccount': isTest,
      'canUseTestAccount': !isTest,
    };

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  const storage = FlutterSecureStorage();
  late FakeHttp http;
  late ProviderContainer container;
  var failSwitch = false;

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({'access_token': 'own-access', 'refresh_token': 'own-refresh'});
    TestMode.active = false;
    failSwitch = false;
    http = FakeHttp()
      ..statusOf = ((o) => failSwitch && o.path.endsWith('/test-account/switch') ? 403 : 200)
      ..bodyOf = (o) {
        if (o.path.endsWith('/test-account/switch')) {
          return {'accessToken': 'test-access', 'refreshToken': 'test-refresh', 'isNew': false, 'user': profile(isTest: true)};
        }
        if (o.path.endsWith('/users/me')) return profile(isTest: o.headers['Authorization'] == 'Bearer test-access');
        if (o.path.endsWith('/chat/messages')) return <dynamic>[];
        return {'success': true};
      };
    ApiService().init(httpClientAdapter: http);
    container = ProviderContainer(overrides: [billingApiProvider.overrideWithValue(FakeBillingApi())]);
  });
  tearDown(() {
    container.dispose();
    TestMode.active = false;
  });

  AuthNotifier auth() => container.read(authProvider.notifier);
  List<Object> userScoped() => [
        container.read(chatProvider.notifier),
        container.read(calendarProvider.notifier),
        container.read(billingProvider.notifier),
        container.read(pluginsProvider.notifier),
      ];
  void expectAllRecreated(List<Object> before, List<Object> after) {
    for (var i = 0; i < before.length; i++) {
      expect(identical(before[i], after[i]), isFalse, reason: '用户相关的 Provider #$i 没有重新创建');
    }
  }
  List<String> requested() => http.requests.map((r) => '${r.method} ${r.path}').toList();

  test('切换到测试账户：令牌另存并换上测试令牌，进入测试模式，用户相关状态重新创建', () async {
    final before = userScoped();

    expect(await auth().switchToTestAccount(), isTrue);
    await pumpEventQueue();

    expect(container.read(authProvider).user?.isTestAccount, isTrue);
    expect(TestMode.active, isTrue);
    expect(await storage.read(key: 'access_token'), 'test-access');
    expect(await storage.read(key: 'owner_access_token'), 'own-access');
    expect(await storage.read(key: 'owner_refresh_token'), 'own-refresh');
    expectAllRecreated(before, userScoped());
  });

  test('切换失败（服务端 403）：令牌不变、不进测试模式、状态不动', () async {
    failSwitch = true;
    final before = userScoped();

    expect(await auth().switchToTestAccount(), isFalse);

    expect(TestMode.active, isFalse);
    expect(await storage.read(key: 'access_token'), 'own-access');
    expect(await storage.read(key: 'owner_access_token'), isNull);
    for (var i = 0; i < before.length; i++) {
      expect(identical(before[i], userScoped()[i]), isTrue);
    }
  });

  test('切回我的账户：令牌换回并删掉另存的，退出测试模式，加载的是我的资料', () async {
    await auth().switchToTestAccount();
    await pumpEventQueue();
    final before = userScoped();

    expect(await auth().switchBack(), isTrue);
    await pumpEventQueue();

    expect(TestMode.active, isFalse);
    expect(container.read(authProvider).user?.nickname, '小明');
    expect(await storage.read(key: 'access_token'), 'own-access');
    expect(await storage.read(key: 'owner_refresh_token'), isNull);
    expectAllRecreated(before, userScoped());
  });

  test('没有另存的令牌时切回返回 false，状态不动', () async {
    expect(await auth().switchBack(), isFalse);
    expect(TestMode.active, isFalse);
    expect(await storage.read(key: 'access_token'), 'own-access');
  });

  test('清空测试数据：调用接口、重新取资料、用户相关状态重新创建（含聊天）', () async {
    await auth().switchToTestAccount();
    await pumpEventQueue();
    http.requests.clear();
    final before = userScoped();

    await auth().resetTestData();
    await pumpEventQueue();

    expect(requested(), containsAll(['POST /test-account/reset', 'GET /users/me']));
    expectAllRecreated(before, userScoped());
  });

  test('聊天里的清空工具成功之后：聊天已经刷新过，不再重建聊天，其余重新创建', () async {
    await auth().switchToTestAccount();
    await pumpEventQueue();
    final before = userScoped();

    await auth().afterTestDataReset();
    await pumpEventQueue();

    final after = userScoped();
    expect(identical(before[0], after[0]), isTrue, reason: '聊天不该被重建');
    for (var i = 1; i < before.length; i++) {
      expect(identical(before[i], after[i]), isFalse);
    }
  });

  test('测试会话失效（ApiService 已把我的令牌换回来）：退出测试模式，重新加载我的资料', () async {
    TestMode.active = true;

    auth().testSessionLost();
    await pumpEventQueue();

    expect(TestMode.active, isFalse);
    expect(container.read(authProvider).user?.nickname, '小明');
  });

  test('启动时用测试令牌恢复登录态：测试模式随之打开', () async {
    FlutterSecureStorage.setMockInitialValues({'access_token': 'test-access', 'refresh_token': 'test-refresh'});

    await auth().checkAuth();

    expect(TestMode.active, isTrue);
    expect(container.read(authProvider).user?.isTestAccount, isTrue);
  });

  test('退出登录会关掉测试模式', () async {
    TestMode.active = true;
    await auth().logout();
    expect(TestMode.active, isFalse);
  });
}
```

- [ ] **Step 2: 跑测试，确认失败**

Run: `cd frontend && flutter test test/auth_test_account_test.dart`
Expected: FAIL，`switchToTestAccount` 等方法不存在。

- [ ] **Step 3: 重置用户相关状态的函数**

新建 `frontend/lib/providers/account_reset.dart`：

```dart
import 'dart:async';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'billing_provider.dart';
import 'calendar_provider.dart';
import 'chat_provider.dart';
import 'plugins_provider.dart';

// 切换账户或清空之后：让用户相关的界面状态按当前账户重新加载。
// 语言、任务提醒状态是设备级的，不在这里；插件页是 autoDispose 的，随页面销毁。
// 插件列表的 Notifier 一创建就会自己加载；点数和聊天历史要主动取一次。
void resetUserScopedState(Ref ref, {bool includeChat = true}) {
  if (includeChat) ref.invalidate(chatProvider);
  ref.invalidate(calendarProvider);
  ref.invalidate(billingProvider);
  ref.invalidate(pluginsProvider);
  unawaited(ref.read(billingProvider.notifier).load());
  if (includeChat) unawaited(ref.read(chatProvider.notifier).loadHistory(refresh: true));
}
```

- [ ] **Step 4: 改 `auth_provider.dart`**

1. 文件最顶部加 `import 'dart:async';`，并在 `import '../services/task_reminder/task_reminder_scheduler.dart';` 之后加：

```dart
import '../services/test_mode.dart';
import 'account_reset.dart';
```

2. 把构造函数部分：

```dart
class AuthNotifier extends StateNotifier<AuthState> {
  AuthNotifier({Future<void> Function()? onSignedOut})
      : _onSignedOut = onSignedOut ?? TaskReminderScheduler.shared.clearAll,
        super(const AuthState());

  final Future<void> Function() _onSignedOut;
```

改成：

```dart
class AuthNotifier extends StateNotifier<AuthState> {
  AuthNotifier({Future<void> Function()? onSignedOut, void Function(bool includeChat)? onAccountChanged})
      : _onSignedOut = onSignedOut ?? TaskReminderScheduler.shared.clearAll,
        _onAccountChanged = onAccountChanged,
        super(const AuthState());

  final Future<void> Function() _onSignedOut;
  // 切换账户或清空之后，让用户相关的界面状态重新加载；includeChat 为假时聊天已经刷新过
  final void Function(bool includeChat)? _onAccountChanged;
```

3. 把 `checkAuth` 整个方法换成：

```dart
  Future<void> checkAuth() async {
    state = state.copyWith(isLoading: true);
    try {
      if (await _api.hasValidToken()) {
        final user = await _api.getMe();
        TestMode.active = user.isTestAccount;
        state = AuthState(user: user);
        await _syncTimezoneIfNeeded(user);
      } else {
        TestMode.active = false;
        state = const AuthState();
      }
    } catch (_) {
      TestMode.active = false;
      state = const AuthState();
    }
  }
```

4. 把 `logout` 和 `sessionExpired` 换成：

```dart
  Future<void> logout() async {
    await _api.logout();
    TestMode.active = false;
    state = const AuthState();
    await _onSignedOut();
  }

  // 刷新 token 被后端拒绝：本地令牌已由 ApiService 清掉，这里把登录态也置空
  void sessionExpired() {
    TestMode.active = false;
    state = const AuthState();
  }

  // 名单内的用户：切到测试账户。失败时本地令牌和状态都不动
  Future<bool> switchToTestAccount() async {
    try {
      final resp = await _api.switchToTestAccount();
      await _api.enterTestMode(resp['accessToken'] as String, resp['refreshToken'] as String);
      TestMode.active = true;
      state = AuthState(user: AppUser.fromJson(resp['user'] as Map<String, dynamic>));
      _onAccountChanged?.call(true);
      return true;
    } catch (_) {
      return false;
    }
  }

  // 切回我的账户：令牌在本地换回，随后重新加载我的资料；没有另存的令牌时返回 false
  Future<bool> switchBack() async {
    if (!await _api.leaveTestMode()) return false;
    TestMode.active = false;
    await checkAuth();
    _onAccountChanged?.call(true);
    return true;
  }

  // 清空成功之后：重新取资料（昵称、秘书名字都恢复了），用户相关状态重新加载
  Future<void> resetTestData() async {
    await _api.resetTestAccount();
    await refreshProfile();
    _onAccountChanged?.call(true);
  }

  // 聊天里的 reset_test_account 成功之后：聊天已经刷新过，不再重建聊天
  Future<void> afterTestDataReset() async {
    await refreshProfile();
    _onAccountChanged?.call(false);
  }

  // 测试账户的会话失效，ApiService 已经把我的令牌换回来了
  void testSessionLost() {
    TestMode.active = false;
    unawaited(checkAuth().then((_) => _onAccountChanged?.call(true)));
  }

  // 尽力而为地重新取资料；失败就保留现有的
  Future<void> refreshProfile() async {
    try {
      final user = await _api.getMe();
      TestMode.active = user.isTestAccount;
      state = state.copyWith(user: user);
    } catch (_) {}
  }
```

（原来的 `sessionExpired` 整个方法替换掉，不要留两份。）

5. 把文件末尾的 provider：

```dart
final authProvider = StateNotifierProvider<AuthNotifier, AuthState>((ref) {
  return AuthNotifier();
});
```

改成：

```dart
final authProvider = StateNotifierProvider<AuthNotifier, AuthState>((ref) {
  return AuthNotifier(onAccountChanged: (includeChat) => resetUserScopedState(ref, includeChat: includeChat));
});

// 本机有没有另存的「我的」令牌：没有的话，测试账户里不能显示「切回我的账户」
final ownerTokensProvider = FutureProvider.autoDispose<bool>((ref) => ApiService().hasOwnerTokens());
```

- [ ] **Step 5: 接上 `main.dart`**

把 `frontend/lib/main.dart` 里：

```dart
  ApiService().init(onSessionExpired: () => container.read(authProvider.notifier).sessionExpired());
```

改成：

```dart
  ApiService().init(
    onSessionExpired: () => container.read(authProvider.notifier).sessionExpired(),
    onTestSessionLost: () => container.read(authProvider.notifier).testSessionLost(),
  );
```

- [ ] **Step 6: 给现有测试用的假登录态补一个空的 `refreshProfile`**

`frontend/test/support/auth_fakes.dart` 里 `LoggedInAuth` 类中，`updateSettings` 之后加：

```dart

  @override
  Future<void> refreshProfile() async {}
```

- [ ] **Step 7: 跑新测试和所有用到登录态的现有测试**

Run: `cd frontend && flutter test test/auth_test_account_test.dart test/auth_logout_reminders_test.dart test/auth_pages_test.dart test/profile_names_settings_test.dart test/plugins_lifecycle_test.dart test/language_picker_test.dart`
Expected: 全部 PASS。

- [ ] **Step 8: 静态检查、提交并勾选**

Run: `cd frontend && dart analyze lib`
Expected: `No issues found!`（或和基线一致，没有新增）。

```bash
git add frontend/lib/providers frontend/lib/main.dart frontend/test/auth_test_account_test.dart frontend/test/support/auth_fakes.dart
git commit -m "测试账户：切换、切回、清空，以及用户相关状态的整体重置"
```

把 `tasks.md` 的 5.3 改成 `- [x]`（`user/test-account-mode` 里「切换动作自己不清通知」：`switchToTestAccount`/`switchBack` 里没有调用 `_onSignedOut`，由 `logout` 才调用，已被「退出登录」那条现有测试覆盖）。

### Task 12: 全局顶部横条和文案

对应 `tasks.md`：5.4、5.9（文案部分）。规格：`user/test-account-mode`「测试模式下每个页面顶部有常驻横条」。对照 `design.md` 第二张线框的编号 7、`mockups/settings.html` 的编号 2。

**Files:**
- Create: `frontend/lib/widgets/test_mode_banner.dart`
- Create: `frontend/test/test_mode_banner_test.dart`
- Modify: `frontend/lib/main.dart`
- Modify: `frontend/lib/l10n/app_zh.arb`、`app_en.arb` 和生成的 `app_localizations*.dart`
- Modify: `frontend/test/support/auth_fakes.dart`（加两个测试用的假对象，任务 13 也用）

**Interfaces:**
- Consumes: `AuthNotifier.switchBack()`、`logout()`（任务 11）；`AppUser.isTestAccount`（任务 9）。
- Produces: `TestModeBanner({required GoRouter router, required Widget child})`；文案键 `testBannerText`、`testBannerSwitchBack`，以及任务 13 要用的 `settingsSwitchToTest`、`settingsSwitchBack`、`settingsResetTestData`、`settingsResetTestConfirm`、`settingsResetTestAction`、`settingsResetTestDone`、`settingsResetTestFailed`、`settingsSwitchFailed`、`settingsTestNoDeviceEffects`；测试用的 `testAccountUser(...)` 和 `FakeAccountAuth`。

- [ ] **Step 1: 文案（中英文一起）**

在仓库根目录运行：

```bash
python3 - <<'EOF'
import json

ZH = {
    "testBannerText": "测试账户 · 每天 04:00 自动清空",
    "testBannerSwitchBack": "切回我的账户",
    "settingsSwitchToTest": "切换到测试账户",
    "settingsSwitchBack": "切回我的账户",
    "settingsResetTestData": "清空测试数据",
    "settingsResetTestConfirm": "测试账户里的聊天、任务和已安装的插件都会被删除，点数恢复到初始值。确认清空吗？",
    "settingsResetTestAction": "清空",
    "settingsResetTestDone": "测试数据已清空",
    "settingsResetTestFailed": "清空失败，请稍后重试",
    "settingsSwitchFailed": "切换失败，请稍后重试",
    "settingsTestNoDeviceEffects": "测试账户不写系统日历、不发通知",
}
EN = {
    "testBannerText": "Test account · cleared daily at 04:00",
    "testBannerSwitchBack": "Back to my account",
    "settingsSwitchToTest": "Switch to test account",
    "settingsSwitchBack": "Back to my account",
    "settingsResetTestData": "Clear test data",
    "settingsResetTestConfirm": "Chats, tasks and installed plugins in the test account will be deleted and points restored to the starting balance. Clear now?",
    "settingsResetTestAction": "Clear",
    "settingsResetTestDone": "Test data cleared",
    "settingsResetTestFailed": "Couldn't clear. Please try again later.",
    "settingsSwitchFailed": "Couldn't switch. Please try again later.",
    "settingsTestNoDeviceEffects": "The test account doesn't write to your calendar or send notifications",
}

def patch(path, entries):
    lines = open(path, encoding="utf-8").read().split("\n")
    idx = next(i for i, l in enumerate(lines) if l.startswith('  "settingsTopUp":'))
    new = [f'  {json.dumps(k, ensure_ascii=False)}: {json.dumps(v, ensure_ascii=False)},' for k, v in entries.items()]
    lines[idx + 1:idx + 1] = new
    text = "\n".join(lines)
    json.loads(text)  # 确认仍然是合法的 JSON
    open(path, "w", encoding="utf-8").write(text)

patch("frontend/lib/l10n/app_zh.arb", ZH)
patch("frontend/lib/l10n/app_en.arb", EN)
EOF
cd frontend && flutter gen-l10n
```

Expected: 没有报错；`git status` 里 `app_zh.arb`、`app_en.arb`、`app_localizations.dart`、`app_localizations_zh.dart`、`app_localizations_en.dart` 都有改动。如果 `flutter gen-l10n` 因为中文路径失败，在 ASCII 路径下建一个临时 worktree（`git worktree add /tmp/mysecretary-l10n HEAD`），把改过的两份 ARB 拷过去执行，再把生成的三个文件拷回来，最后 `git worktree remove /tmp/mysecretary-l10n`。

- [ ] **Step 2: 跑中英文对齐和「没有硬编码中文」两个检查**

Run: `cd frontend && flutter test test/l10n_parity_test.dart test/no_hardcoded_cjk_test.dart`
Expected: PASS。

- [ ] **Step 3: 给测试补两个假对象**

在 `frontend/test/support/auth_fakes.dart` 末尾加（文件顶部的 import 已经有 `AppUser` 和 `AuthNotifier`）：

```dart

AppUser testAccountUser({bool isTest = false, bool canUse = false, String? nickname}) => AppUser(
      id: '1',
      nickname: nickname ?? (isTest ? '测试账户' : '小明'),
      timezone: 'Asia/Shanghai',
      voiceReplyEnabled: true,
      nightSummaryTime: '21:00:00',
      morningGreetingTime: '07:00:00',
      sleepStartTime: '23:00',
      sleepEndTime: '07:00',
      workStartTime: '09:00',
      workEndTime: '18:00',
      isTestAccount: isTest,
      canUseTestAccount: canUse,
    );

// 记下切换、切回、清空、退出被调用了几次；switchBackResult 控制切回是否成功
class FakeAccountAuth extends AuthNotifier {
  FakeAccountAuth(AppUser user, {this.switchBackResult = true}) {
    state = AuthState(user: user);
  }

  final bool switchBackResult;
  int switchCalls = 0;
  int backCalls = 0;
  int resetCalls = 0;
  int logoutCalls = 0;

  @override
  Future<bool> switchToTestAccount() async {
    switchCalls++;
    return true;
  }

  @override
  Future<bool> switchBack() async {
    backCalls++;
    return switchBackResult;
  }

  @override
  Future<void> resetTestData() async {
    resetCalls++;
  }

  @override
  Future<void> refreshProfile() async {}

  @override
  Future<void> updateSettings(Map<String, dynamic> settings) async {}

  @override
  Future<void> logout() async {
    logoutCalls++;
    state = const AuthState();
  }
}
```

- [ ] **Step 4: 写失败测试（横条）**

新建 `frontend/test/test_mode_banner_test.dart`：

```dart
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:mysecretary/widgets/test_mode_banner.dart';
import 'support/auth_fakes.dart';
import 'support/english_render.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    ApiService().init(httpClientAdapter: FakeHttp());
  });

  Future<void> pumpApp(WidgetTester tester, FakeAccountAuth auth, {Locale locale = testZh}) async {
    final router = GoRouter(
      initialLocation: '/billing',
      routes: [
        GoRoute(path: '/chat', builder: (_, __) => const Scaffold(body: Text('Chat page'))),
        GoRoute(path: '/billing', builder: (_, __) => const Scaffold(body: Text('Billing page'))),
      ],
    );
    await tester.pumpWidget(ProviderScope(
      overrides: [authProvider.overrideWith((ref) => auth)],
      child: testMaterialAppRouter(
        theme: AppTheme.light,
        routerConfig: router,
        locale: locale,
        builder: (context, child) => TestModeBanner(router: router, child: child ?? const SizedBox.shrink()),
      ),
    ));
    await tester.pumpAndSettle();
  }

  testWidgets('测试模式：ShellRoute 之外的二级页（充值页）也有横条，横条在页面内容上面', (tester) async {
    await pumpApp(tester, FakeAccountAuth(testAccountUser(isTest: true)));

    expect(find.text('测试账户 · 每天 04:00 自动清空'), findsOneWidget);
    expect(find.text('切回我的账户'), findsOneWidget);
    expect(find.text('Billing page'), findsOneWidget);
    expect(tester.getTopLeft(find.text('测试账户 · 每天 04:00 自动清空')).dy, lessThan(tester.getTopLeft(find.text('Billing page')).dy));
  });

  testWidgets('普通模式：没有横条，页面照常显示', (tester) async {
    await pumpApp(tester, FakeAccountAuth(testAccountUser(canUse: true)));

    expect(find.text('测试账户 · 每天 04:00 自动清空'), findsNothing);
    expect(find.text('Billing page'), findsOneWidget);
  });

  testWidgets('点「切回我的账户」：调用切回，并回到聊天页', (tester) async {
    final auth = FakeAccountAuth(testAccountUser(isTest: true));
    await pumpApp(tester, auth);

    await tester.tap(find.text('切回我的账户'));
    await tester.pumpAndSettle();

    expect(auth.backCalls, 1);
    expect(find.text('Chat page'), findsOneWidget);
  });

  testWidgets('没有可切回的令牌（切回返回 false）：退出登录，免得困在测试账户里', (tester) async {
    final auth = FakeAccountAuth(testAccountUser(isTest: true), switchBackResult: false);
    await pumpApp(tester, auth);

    await tester.tap(find.text('切回我的账户'));
    await tester.pumpAndSettle();

    expect(auth.backCalls, 1);
    expect(auth.logoutCalls, 1);
  });

  testWidgets('英文渲染：横条没有汉字', (tester) async {
    await pumpApp(tester, FakeAccountAuth(testAccountUser(isTest: true)), locale: testEn);

    expect(find.text('Test account · cleared daily at 04:00'), findsOneWidget);
    expectNoCjk(tester);
  });
}
```

- [ ] **Step 5: 跑测试，确认失败**

Run: `cd frontend && flutter test test/test_mode_banner_test.dart`
Expected: FAIL，找不到 `widgets/test_mode_banner.dart`。

- [ ] **Step 6: 写横条**

新建 `frontend/lib/widgets/test_mode_banner.dart`：

```dart
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../l10n/l10n_ext.dart';
import '../providers/auth_provider.dart';
import '../theme/app_theme.dart';

// 测试模式下每个登录后的页面顶部都有的常驻横条（user/test-account-mode）。
// 放在 MaterialApp.router 的 builder 里，所以连 ShellRoute 之外的二级页也有；
// 它在 Navigator 之上，拿不到 GoRouter.of(context)，所以路由器从外面传进来。
class TestModeBanner extends ConsumerWidget {
  const TestModeBanner({super.key, required this.router, required this.child});

  final GoRouter router;
  final Widget child;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final isTest = ref.watch(authProvider.select((s) => s.user?.isTestAccount ?? false));
    if (!isTest) return child;
    final c = context.colors;
    final l = context.l10n;
    return Column(
      children: [
        ColoredBox(
          color: c.background,
          child: Material(
            color: c.warningSoft,
            child: Container(
              decoration: BoxDecoration(border: Border(bottom: BorderSide(color: c.border))),
              padding: EdgeInsets.fromLTRB(16, MediaQuery.paddingOf(context).top + 8, 16, 8),
              child: Row(
                children: [
                  Icon(Icons.warning_amber_rounded, size: 16, color: c.warning),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      l.testBannerText,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: AppText.caption.copyWith(color: c.textPrimary),
                    ),
                  ),
                  const SizedBox(width: 8),
                  InkWell(
                    onTap: () => _switchBack(ref),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 4),
                      child: Text(l.testBannerSwitchBack, style: AppText.captionStrong.copyWith(color: c.primary)),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
        Expanded(child: MediaQuery.removePadding(context: context, removeTop: true, child: child)),
      ],
    );
  }

  Future<void> _switchBack(WidgetRef ref) async {
    final auth = ref.read(authProvider.notifier);
    if (await auth.switchBack()) {
      router.go('/chat');
    } else {
      // 没有可切回的令牌：退出登录，免得困在测试账户里；路由守卫会把用户带到登录页
      await auth.logout();
    }
  }
}
```

- [ ] **Step 7: 接进 `main.dart`**

`frontend/lib/main.dart`：在 `import 'widgets/pending_task_opener.dart';` 之后加 `import 'widgets/test_mode_banner.dart';`，把：

```dart
        builder: (context, child) => PendingTaskOpener(router: router, child: child ?? const SizedBox.shrink()),
```

改成：

```dart
        builder: (context, child) => TestModeBanner(
          router: router,
          child: PendingTaskOpener(router: router, child: child ?? const SizedBox.shrink()),
        ),
```

- [ ] **Step 8: 跑新测试，再跑会整体渲染 App 的现有测试**

Run: `cd frontend && flutter test test/test_mode_banner_test.dart test/theme_mode_test.dart test/pending_task_opener_test.dart test/l10n_parity_test.dart test/no_hardcoded_cjk_test.dart`
Expected: 全部 PASS。

- [ ] **Step 9: 对照设计稿目测一遍（深浅色各一次）**

在浏览器里打开 `openspec/changes/add-test-account/mockups/settings.html` 看编号 2，再用模拟器或真机进测试模式，核对：横条底色是淡琥珀（`warningSoft`），左边警告图标是 `warning`，文字是 `textPrimary`，右边「切回我的账户」是 `primary`，下面一条 1px 边线，没有挡住页面内容，状态栏区域没有被遮住。深色下同样看一遍。（没有模拟器就在任务 16 的手机验收里做，并在 `tasks.md` 5.4 后面备注。）

- [ ] **Step 10: 提交并勾选**

```bash
git add frontend/lib/widgets/test_mode_banner.dart frontend/lib/main.dart frontend/lib/l10n frontend/test/test_mode_banner_test.dart frontend/test/support/auth_fakes.dart
git commit -m "测试账户：测试模式下每个页面顶部有常驻横条，补中英文文案"
```

把 `tasks.md` 的 5.4 改成 `- [x]`。5.9 等任务 13 用完文案后再勾。

---

### Task 13: 「我的」页的切换入口和测试模式下的行

对应 `tasks.md`：5.5、5.9。规格：`user/test-account-mode`「我的页只对名单内的用户显示切换入口」「测试模式下我的页的变化」。对照 `design.md` 前两张线框和 `mockups/settings.html` 的编号 1、3、4、5、6。

**Files:**
- Create: `frontend/test/settings_test_account_test.dart`
- Modify: `frontend/lib/pages/settings/settings_page.dart`

**Interfaces:**
- Consumes: 任务 11 的 `switchToTestAccount/switchBack/resetTestData`、`ownerTokensProvider`；任务 12 的文案键和 `FakeAccountAuth`。
- Produces: 「我的」页的行为：名单内用户有「切换到测试账户」；测试模式下「账户」分组是「切回我的账户」（没有另存令牌时是「退出登录」）和「清空测试数据」，「系统」分组只剩「语言」和一行说明。

- [ ] **Step 1: 写失败测试**

新建 `frontend/test/settings_test_account_test.dart`：

```dart
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/pages/settings/settings_page.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/billing_provider.dart';
import 'package:mysecretary/providers/task_reminder_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/auth_fakes.dart';
import 'support/billing_fakes.dart';
import 'support/english_render.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';
import 'support/reminder_fakes.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  Future<void> pumpSettings(
    WidgetTester tester,
    FakeAccountAuth auth, {
    bool hasOwnerTokens = true,
    Locale locale = testZh,
  }) async {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
    ApiService().init(httpClientAdapter: FakeHttp());
    tester.view.physicalSize = const Size(800, 3200);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);
    final router = GoRouter(
      initialLocation: '/settings',
      routes: [
        GoRoute(path: '/settings', builder: (_, __) => const SettingsPage()),
        GoRoute(path: '/chat', builder: (_, __) => const Scaffold(body: Text('Chat page'))),
      ],
    );
    await tester.pumpWidget(ProviderScope(
      overrides: [
        authProvider.overrideWith((ref) => auth),
        ownerTokensProvider.overrideWith((ref) async => hasOwnerTokens),
        billingApiProvider.overrideWithValue(FakeBillingApi()),
        taskReminderSchedulerProvider.overrideWithValue(makeScheduler(FakeReminderPlatform())),
      ],
      child: testMaterialAppRouter(theme: AppTheme.light, routerConfig: router, locale: locale),
    ));
    await tester.pumpAndSettle();
  }

  testWidgets('名单内的用户：有「切换到测试账户」，点击后调用切换并回到聊天页', (tester) async {
    final auth = FakeAccountAuth(testAccountUser(canUse: true));
    await pumpSettings(tester, auth);

    expect(find.text('切换到测试账户'), findsOneWidget);
    expect(find.text('退出登录'), findsOneWidget);

    await tester.tap(find.text('切换到测试账户'));
    await tester.pumpAndSettle();

    expect(auth.switchCalls, 1);
    expect(find.text('Chat page'), findsOneWidget);
  });

  testWidgets('名单外的普通用户：页面上没有任何与测试账户有关的行', (tester) async {
    await pumpSettings(tester, FakeAccountAuth(testAccountUser()));

    expect(find.text('切换到测试账户'), findsNothing);
    expect(find.text('切回我的账户'), findsNothing);
    expect(find.text('清空测试数据'), findsNothing);
    expect(find.text('退出登录'), findsOneWidget);
    expect(find.text('系统日历权限'), findsOneWidget);
    expect(find.text('任务提醒'), findsOneWidget);
  });

  testWidgets('测试模式：账户分组是「切回我的账户」和「清空测试数据」，没有退出和注销', (tester) async {
    await pumpSettings(tester, FakeAccountAuth(testAccountUser(isTest: true)));

    expect(find.text('切回我的账户'), findsOneWidget);
    expect(find.text('清空测试数据'), findsOneWidget);
    expect(find.text('切换到测试账户'), findsNothing);
    expect(find.text('退出登录'), findsNothing);
    expect(find.text('注销账户'), findsNothing);
  });

  testWidgets('测试模式：没有「系统日历权限」和「任务提醒」，换成一行说明', (tester) async {
    await pumpSettings(tester, FakeAccountAuth(testAccountUser(isTest: true)));

    expect(find.text('系统日历权限'), findsNothing);
    expect(find.text('任务提醒'), findsNothing);
    expect(find.text('测试账户不写系统日历、不发通知'), findsOneWidget);
    expect(find.text('语言'), findsOneWidget);
  });

  testWidgets('点「切回我的账户」：调用切回并回到聊天页', (tester) async {
    final auth = FakeAccountAuth(testAccountUser(isTest: true));
    await pumpSettings(tester, auth);

    await tester.tap(find.text('切回我的账户'));
    await tester.pumpAndSettle();

    expect(auth.backCalls, 1);
    expect(find.text('Chat page'), findsOneWidget);
  });

  testWidgets('点「清空测试数据」：先弹确认，取消不发请求，确认才清空', (tester) async {
    final auth = FakeAccountAuth(testAccountUser(isTest: true));
    await pumpSettings(tester, auth);

    await tester.tap(find.text('清空测试数据'));
    await tester.pumpAndSettle();
    expect(find.byType(AlertDialog), findsOneWidget);
    await tester.tap(find.descendant(of: find.byType(AlertDialog), matching: find.text('取消')));
    await tester.pumpAndSettle();
    expect(auth.resetCalls, 0);

    await tester.tap(find.text('清空测试数据'));
    await tester.pumpAndSettle();
    await tester.tap(find.descendant(of: find.byType(AlertDialog), matching: find.text('清空')));
    await tester.pumpAndSettle();
    expect(auth.resetCalls, 1);
    expect(find.text('测试数据已清空'), findsOneWidget);
  });

  testWidgets('测试模式但本机没有另存的令牌：显示「退出登录」，不显示「切回我的账户」', (tester) async {
    await pumpSettings(tester, FakeAccountAuth(testAccountUser(isTest: true)), hasOwnerTokens: false);

    expect(find.text('退出登录'), findsOneWidget);
    expect(find.text('切回我的账户'), findsNothing);
    expect(find.text('清空测试数据'), findsOneWidget);
  });

  testWidgets('英文渲染：测试模式下「我的」页没有汉字（昵称除外）', (tester) async {
    await pumpSettings(tester, FakeAccountAuth(testAccountUser(isTest: true, nickname: 'Tester')), locale: testEn);

    expect(find.text('Back to my account'), findsOneWidget);
    expect(find.text('Clear test data'), findsOneWidget);
    expectNoCjk(tester);
  });
}
```

- [ ] **Step 2: 跑测试，确认失败**

Run: `cd frontend && flutter test test/settings_test_account_test.dart`
Expected: FAIL（页面上还没有这些行）。

- [ ] **Step 3: 改 `settings_page.dart`**

1. 在 `build` 里，把：

```dart
    final l = context.l10n;

    return Scaffold(
      body: CustomScrollView(
```

改成：

```dart
    final l = context.l10n;
    // 默认当作有：避免令牌还没读出来时「切回我的账户」闪一下又变成「退出登录」
    final hasOwnerTokens = ref.watch(ownerTokensProvider).valueOrNull ?? true;

    return Scaffold(
      body: CustomScrollView(
```

2. 把「系统」分组：

```dart
                  _buildSection(context, l.settingsSectionSystem, [
                    _buildNavTile(icon: Icons.language_rounded,
                        title: l.settingsLanguage,
                        subtitle: languageSelfName(ref.watch(languageProvider).code),
                        onTap: () => showLanguageSheet(context)),
                    _buildNavTile(icon: Icons.calendar_month_rounded,
                        title: l.settingsCalendarPermission, subtitle: l.settingsCalendarPermissionHint,
                        onTap: () => openAppSettings()),
                    _buildReminderTile(context),
                  ]),
```

改成：

```dart
                  _buildSection(context, l.settingsSectionSystem, [
                    _buildNavTile(icon: Icons.language_rounded,
                        title: l.settingsLanguage,
                        subtitle: languageSelfName(ref.watch(languageProvider).code),
                        onTap: () => showLanguageSheet(context)),
                    // 这两个设置是整台手机共用的，测试模式不写日历、不发通知，不能让测试账户去动它们
                    if (user.isTestAccount)
                      _buildNoteTile(l.settingsTestNoDeviceEffects)
                    else ...[
                      _buildNavTile(icon: Icons.calendar_month_rounded,
                          title: l.settingsCalendarPermission, subtitle: l.settingsCalendarPermissionHint,
                          onTap: () => openAppSettings()),
                      _buildReminderTile(context),
                    ],
                  ]),
```

3. 把「账户」分组：

```dart
                  _buildSection(context, l.settingsSectionAccount, [
                    _buildNavTile(icon: Icons.logout_rounded,
                        title: l.settingsLogout, onTap: _logout),
                    _buildNavTile(icon: Icons.delete_forever_rounded,
                        title: l.settingsDeleteAccount, danger: true, onTap: _deleteAccount),
                  ]),
```

改成：

```dart
                  _buildSection(context, l.settingsSectionAccount, [
                    if (user.isTestAccount) ...[
                      // 本机没有另存的令牌时没法切回，给「退出登录」，免得困在测试账户里
                      if (hasOwnerTokens)
                        _buildNavTile(icon: Icons.swap_horiz_rounded,
                            title: l.settingsSwitchBack, onTap: _switchBack)
                      else
                        _buildNavTile(icon: Icons.logout_rounded,
                            title: l.settingsLogout, onTap: _logout),
                      _buildNavTile(icon: Icons.cleaning_services_rounded,
                          title: l.settingsResetTestData, danger: true, onTap: _resetTestData),
                    ] else ...[
                      if (user.canUseTestAccount)
                        _buildNavTile(icon: Icons.swap_horiz_rounded,
                            title: l.settingsSwitchToTest, onTap: _switchToTest),
                      _buildNavTile(icon: Icons.logout_rounded,
                          title: l.settingsLogout, onTap: _logout),
                      _buildNavTile(icon: Icons.delete_forever_rounded,
                          title: l.settingsDeleteAccount, danger: true, onTap: _deleteAccount),
                    ],
                  ]),
```

4. 在文件末尾把：

```dart
    if (mounted) context.go('/login');
  }
}
```

改成：

```dart
    if (mounted) context.go('/login');
  }

  void _snack(String text) {
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));
  }

  Future<void> _switchToTest() async {
    final ok = await ref.read(authProvider.notifier).switchToTestAccount();
    if (!mounted) return;
    if (ok) {
      context.go('/chat');
    } else {
      _snack(context.l10n.settingsSwitchFailed);
    }
  }

  Future<void> _switchBack() async {
    final ok = await ref.read(authProvider.notifier).switchBack();
    if (!mounted) return;
    if (ok) {
      context.go('/chat');
    } else {
      _snack(context.l10n.settingsSwitchFailed);
    }
  }

  Future<void> _resetTestData() async {
    final confirm = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(ctx.l10n.settingsResetTestData),
        content: Text(ctx.l10n.settingsResetTestConfirm),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(ctx.l10n.commonCancel)),
          TextButton(onPressed: () => Navigator.pop(ctx, true), child: Text(ctx.l10n.settingsResetTestAction)),
        ],
      ),
    );
    if (confirm != true || !mounted) return;
    try {
      await ref.read(authProvider.notifier).resetTestData();
      if (mounted) _snack(context.l10n.settingsResetTestDone);
    } catch (_) {
      if (mounted) _snack(context.l10n.settingsResetTestFailed);
    }
  }

  Widget _buildNoteTile(String text) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
      child: Text(text, style: AppText.caption.copyWith(color: context.colors.textWeak)),
    );
  }
}
```

- [ ] **Step 4: 跑新测试，再跑所有会渲染「我的」页的现有测试**

Run: `cd frontend && flutter test test/settings_test_account_test.dart test/settings_reminder_test.dart test/settings_plugins_test.dart test/settings_feedback_entry_test.dart test/profile_names_settings_test.dart test/auth_logout_reminders_test.dart test/language_picker_test.dart test/l10n_parity_test.dart test/no_hardcoded_cjk_test.dart`
Expected: 全部 PASS。

- [ ] **Step 5: 静态检查**

Run: `cd frontend && dart analyze lib test/settings_test_account_test.dart test/test_mode_banner_test.dart`
Expected: 没有新增告警。

- [ ] **Step 6: 对照设计稿目测（深浅色各一次）**

对照 `mockups/settings.html`：名单内用户的「账户」分组最上面是「切换到测试账户」（编号 1）；测试模式下「账户」分组是「切回我的账户」和红色的「清空测试数据」（编号 3），没有「退出登录」「注销账户」（编号 4），「系统」分组里只有「语言」和一行灰色小字说明（编号 5、6）。没有模拟器就并入任务 16 的手机验收。

- [ ] **Step 7: 提交并勾选**

```bash
git add frontend/lib/pages/settings/settings_page.dart frontend/test/settings_test_account_test.dart
git commit -m "测试账户：「我的」页的切换入口，测试模式下的切回、清空和隐藏的两行"
```

把 `tasks.md` 的 5.5、5.9 改成 `- [x]`。

---

### Task 14: 聊天里清空之后的刷新，和点开通知的现状确认

对应 `tasks.md`：5.7、5.8。规格：`user/test-account-mode`「切换和清空之后，用户相关的界面状态整体重置」「点开属于我的任务的通知，在测试账户里不会出错」。

**Files:**
- Create: `frontend/test/chat_test_account_reset_test.dart`
- Modify: `frontend/lib/providers/chat_provider.dart`

**Interfaces:**
- Consumes: `AuthNotifier.afterTestDataReset()`（任务 11）。
- Produces: `ChatNotifier({onMessageDone, onTestAccountReset, sendStream})`；流里出现 `reset_test_account` 的 `tool_result` 且流结束后，调用一次 `onTestAccountReset`。

- [ ] **Step 1: 写失败测试**

新建 `frontend/test/chat_test_account_reset_test.dart`：

```dart
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/providers/chat_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'support/fake_http.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    ApiService().init(httpClientAdapter: FakeHttp()..bodyOf = (_) => <dynamic>[]);
  });

  ChatNotifier build(List<Map<String, dynamic>> frames, void Function() onReset) => ChatNotifier(
        sendStream: (content, {inputType = 1, context}) => Stream.fromIterable(frames),
        onTestAccountReset: () async => onReset(),
      );

  test('收到 reset_test_account 的 tool_result 并且回复结束：调用一次清空回调', () async {
    var called = 0;
    final notifier = build([
      {'type': 'tool_result', 'tool': 'reset_test_account', 'result': '{"done":true}'},
      {'type': 'text', 'content': '已清理'},
      {'type': 'done', 'outputTokens': 7},
    ], () => called++);

    await notifier.sendMessage('清理数据');

    expect(called, 1);
  });

  test('别的工具的 tool_result 不触发', () async {
    var called = 0;
    final notifier = build([
      {'type': 'tool_result', 'tool': 'create_task', 'result': '{"done":true}'},
      {'type': 'done', 'outputTokens': 7},
    ], () => called++);

    await notifier.sendMessage('明天开会');

    expect(called, 0);
  });

  test('没有工具调用的普通回复不触发', () async {
    var called = 0;
    final notifier = build([
      {'type': 'text', 'content': '你好'},
      {'type': 'done', 'outputTokens': 7},
    ], () => called++);

    await notifier.sendMessage('你好');

    expect(called, 0);
  });
}
```

- [ ] **Step 2: 跑测试，确认失败**

Run: `cd frontend && flutter test test/chat_test_account_reset_test.dart`
Expected: FAIL，`ChatNotifier` 没有 `onTestAccountReset` 参数。

- [ ] **Step 3: 改 `chat_provider.dart`**

1. import 区 `import 'calendar_provider.dart';` 之前加 `import 'auth_provider.dart';`。

2. 把构造函数和字段：

```dart
  ChatNotifier({this.onMessageDone, ChatSendStream? sendStream})
      : _sendStream = sendStream ?? ApiService().sendMessage,
        super(const ChatState());

  final _api = ApiService();
  final Future<void> Function()? onMessageDone;
```

改成：

```dart
  ChatNotifier({this.onMessageDone, this.onTestAccountReset, ChatSendStream? sendStream})
      : _sendStream = sendStream ?? ApiService().sendMessage,
        super(const ChatState());

  final _api = ApiService();
  final Future<void> Function()? onMessageDone;
  // 测试账户在聊天里说「清理数据」、reset_test_account 成功之后，让点数、日历、插件重新加载
  final Future<void> Function()? onTestAccountReset;
```

3. `sendMessage` 里，把 `    String accumulated = '';\n    try {` 改成：

```dart
    String accumulated = '';
    var testAccountReset = false;
    try {
```

把 `status` 分支和 `error` 分支之间插入 `tool_result` 分支：

```dart
        } else if (type == 'status') {
          final message = chunk['message'] as String?;
          if (message != null && message.isNotEmpty) state = state.copyWith(statusMessage: message);
        } else if (type == 'tool_result') {
          // 服务端只在工具成功执行后才下发 tool_result
          if (chunk['tool'] == 'reset_test_account') testAccountReset = true;
        } else if (type == 'error') {
```

把 `done` 分支里：

```dart
          await loadHistory(refresh: true);
          await onMessageDone?.call();
          return;
```

改成：

```dart
          await loadHistory(refresh: true);
          await onMessageDone?.call();
          if (testAccountReset) await onTestAccountReset?.call();
          return;
```

4. 文件末尾的 provider 改成：

```dart
final chatProvider = StateNotifierProvider<ChatNotifier, ChatState>((ref) {
  return ChatNotifier(
    onMessageDone: () async {
      await ref.read(calendarProvider.notifier).syncToday();
    },
    onTestAccountReset: () => ref.read(authProvider.notifier).afterTestDataReset(),
  );
});
```

- [ ] **Step 4: 跑新测试和聊天相关的现有测试**

Run: `cd frontend && flutter test test/chat_test_account_reset_test.dart test/chat_status_test.dart test/chat_completed_replies_test.dart test/chat_context_test.dart test/auth_test_account_test.dart`
Expected: 全部 PASS。

- [ ] **Step 5: 确认「点开属于我的任务的通知」现状已经够用，不需要改代码**

任务详情页在服务端说「任务不存在」（测试账户按 `user_id` 查别人的任务就是这个结果）时已经显示「任务不存在」、不崩溃；通知点击只是跳到 `/task/:id`，不会自动切换账户。

Run: `cd frontend && flutter test test/task_detail_load_test.dart test/pending_task_opener_test.dart`
Expected: 全部 PASS，其中「服务端说任务已不存在（200 + error）：显示「任务不存在」，不崩溃」这条就是规格要求的场景，不新增测试。

- [ ] **Step 6: 前端全量回归**

Run: `cd frontend && flutter test && dart analyze lib`
Expected: 全部 PASS，`dart analyze` 没有新增告警。（全量测试顺序跑，不加并行参数。）

- [ ] **Step 7: 提交并勾选**

```bash
git add frontend/lib/providers/chat_provider.dart frontend/test/chat_test_account_reset_test.dart
git commit -m "测试账户：聊天里清空成功之后重新加载点数、日历和插件"
```

把 `tasks.md` 的 5.7、5.8 改成 `- [x]`（5.7 在勾选旁备注：现有 `task_detail_load_test.dart` 已覆盖，未改代码）。

---

# 第三部分：基线文档、运维手册、验收

### Task 15: 基线文档和运维手册

对应 `tasks.md`：6.1、6.2、6.3、6.4、6.5。规格：proposal 的 Impact 里写明要改 `prd.md`、`arch.md`、`design.md`。

**Files:**
- Modify: `openspec/prd.md`、`openspec/arch.md`、`openspec/design.md`
- Modify: `docs/architecture.md`、`deploy/README.md`
- Modify: `openspec/changes/add-test-account/tasks.md`（6.4 去掉 README）

- [ ] **Step 1: `openspec/prd.md`**

1. 能力地图 `auth` 行，把：

```
博客服务器可以代访客调用并按访客计数限流 | `email-registration`、`password-login`、`password-reset`、`session-guard`、`trusted-client-ip`、`verification-code` |
```

改成：

```
博客服务器可以代访客调用并按访客计数限流；作者自用的测试账户（没有邮箱，只能经切换进入） | `email-registration`、`password-login`、`password-reset`、`session-guard`、`test-account`、`trusted-client-ip`、`verification-code` |
```

2. `user` 行，把：

```
个人资料和作息设置、账号注销 | `appearance`、`language`、`profile-settings` |
```

改成：

```
个人资料和作息设置、账号注销；测试账户的清空和客户端测试模式 | `appearance`、`language`、`profile-settings`、`test-account-mode`、`test-account-reset` |
```

3. `plugin` 行，把末尾：

```
在变更 `add-plugin-framework` 里：`catalog`、`page`、`chat`、`ai-news` |
```

改成：

```
在变更 `add-plugin-framework` 里：`catalog`、`page`、`chat`、`ai-news`；测试账户的插件可见性和飞书笔记前缀是 `test-account`，在变更 `add-test-account` 归档后进 `openspec/specs/plugin/` |
```

4. 第 6 节，在 `- **在界面上编辑任务内容（创建、修改、拆解）**：只走聊天，见第 2 节原则 1。页面上可直接做的只有勾选完成和删除日级任务。` 这一行之后加：

```
- **测试账户**：作者自用的内部工具，不是给用户的功能；只有配置名单里的用户在「我的」页看得到入口，测试模式下不写系统日历、不发本地通知（`auth/test-account`、`user/test-account-mode`）。
```

- [ ] **Step 2: `openspec/arch.md`**

模块表（第 2 节）里：

1. `auth` 行改成：

```
| `auth` | 验证码、注册、登录、刷新、重置密码、限流、JWT 校验；登录响应带测试账户标记 | `/auth` | `billing`、`email`、`test-account`（只读名单） |
```

2. `users` 行改成：

```
| `users` | 个人资料与设置、习惯文本、账号注销与数据清除；`/users/me` 带测试账户标记，测试账户不能注销 | `/users` | `test-account`（只读名单） |
```

3. `chat` 行改成：

```
| `chat` | SSE 聊天、历史、聊天 Agent（`LlmService`）、余额预检；测试账户多一个 `reset_test_account` 工具 | `/chat` | `tasks`、`users`、`billing`、`search`、`plugins`、`test-account` |
```

4. `batch-compute` 行改成：

```
| `batch-compute` | 夜间排期 Agent（定时触发、LangGraph 三节点）、运行日志；跳过测试账户 | 无 | `chat` |
```

5. `plugins` 行改成（并在它下面新增 `test-account` 一行）：

```
| `plugins` | 官方插件目录、安装和卸载、运行时（调用插件并检查输出）、聊天接入；`plugins/ai-news/` 是每日AI新闻（读 S3、生成、扣点）；测试账户按主人名单派生可见的插件 | `/plugins` | `billing`、`test-account`（只读名单） |
| `test-account` | 作者自用的测试账户：切换、整号清空（每天 04:00、聊天工具、按钮）、主人名单 | `/test-account` | `auth`、`billing`；清空时用 `users` 的个人数据表清单 |
```

红线表（第 3 节）不改：新接口都要登录，`@Public()` 名单没有增加，按用户的查询仍然带 `user_id`。

- [ ] **Step 3: `openspec/design.md`（界面基线）**

1. 第 3 节路由表里 `/settings` 一行，把最后一格：

```
个人资料、秘书设置、插件分区、语言、点数入口、关于、反馈、协议、退出和注销 |
```

改成：

```
个人资料、秘书设置、插件分区、语言、点数入口、关于、反馈、协议、退出和注销；名单内的用户有「切换到测试账户」，测试模式下换成「切回我的账户」「清空测试数据」，没有退出和注销，也没有系统日历权限和任务提醒两行 |
```

2. 在 `路由全部在 `main.dart` 的路由表里，逐条列出：` 这一行之前加一段：

```
测试模式下（`user/test-account-mode`），所有登录后的页面顶部有一条常驻横条（`widgets/test_mode_banner.dart`，放在 `MaterialApp.router` 的 `builder` 里，所以 `ShellRoute` 之外的二级页也有），颜色用 `warningSoft`、`warning`、`textPrimary`、`primary`，不新增令牌。

```

- [ ] **Step 4: `docs/architecture.md`**

在接口表里 `| 用户 | ...` 那一行之后加：

```
| 测试账户 | `POST /test-account/switch`、`POST /test-account/reset`（都要登录；切换要求调用者在 `test_account.owner_user_ids` 名单里，清空只有测试账户自己能调；规格见 `auth/test-account`、`user/test-account-reset`） |
```

在文件末尾追加一节：

```bash
cat >> docs/architecture.md <<'EOF'

## 8. 测试账户（作者自用）

测试账户是 `users` 表里 `is_test` 为真的一行（全库至多一行），没有邮箱和密码，只能经 `POST /test-account/switch` 进入：调用者要在配置项 `test_account.owner_user_ids` 的名单里。客户端切换时把「我的」令牌另存在 secure storage 的 `owner_access_token`、`owner_refresh_token`，换上测试令牌；切回时本地换回，不需要联网。测试模式下客户端不写系统日历、不排本地通知（内存里的开关 `TestMode`），每个页面顶部有常驻横条。

数据每天 04:00 整号清空，也可以在测试账户的聊天里说「清理数据」（`reset_test_account` 工具）或在「我的」页点「清空测试数据」。清空复用注销用的个人数据表清单，保留飞书连接和笔记表位置，点数恢复到新用户的初始值。夜间排期不处理测试账户。设计见 `openspec/changes/add-test-account/design.md`，归档后见 `openspec/specs/auth/test-account`、`user/test-account-reset`、`user/test-account-mode`、`plugin/test-account`。
EOF
```

- [ ] **Step 5: `deploy/README.md` 加「测试账户」一节**

把 `## 飞书笔记（可选，Phase 1 白名单）` 这一行替换成下面整段（新一节在前，原来的标题保留在最后）：

````markdown
## 测试账户（作者自用）

测试账户让名单里的人在「我的」页一键切到一个没有邮箱的测试账号，数据每天 04:00 自动清空。`test_account.owner_user_ids` 没配之前功能是关闭的：切换接口对所有人返回 403，入口也不显示。

1. **合并后确认迁移已执行**：流水线会先执行 `2026-12-22-test-account.sql`，日志里能看到这个文件名。
2. **查自己的用户编号**（本机不直连数据库，用一次性任务）：把下面这条查询存成临时文件再运行。

   ```bash
   cd <本仓库的绝对路径>
   echo "SELECT id, email, status FROM users ORDER BY id;" > /tmp/whoami.sql
   deploy/admin-run-sql.sh /tmp/whoami.sql
   ```

3. **只读检查 `users` 的列默认值**：清空用 `DEFAULT` 恢复问候时间、作息和朗读开关，列默认值缺了清空会失败。

   ```bash
   echo "SELECT column_name, column_default FROM information_schema.columns WHERE table_name = 'users' AND column_name IN ('night_summary_time','morning_greeting_time','voice_reply_enabled','sleep_start_time','sleep_end_time','work_start_time','work_end_time') ORDER BY column_name;" > /tmp/users-defaults.sql
   deploy/admin-run-sql.sh /tmp/users-defaults.sql
   ```

   应该有 7 行，`column_default` 都不为空。有一行是空的就先停下，改清空逻辑里对应的列，别上线。

4. **先拉线上配置的真值，再追加名单**（直接用本机旧文件上传会丢掉其他配置项）：

   ```bash
   cd <本仓库的绝对路径>
   aws secretsmanager get-secret-value --region ap-southeast-1 --secret-id mysecretary/app-config \
     --query SecretString --output text > deploy/secrets.local.yaml && chmod 600 deploy/secrets.local.yaml
   ```

   在末尾追加：

   ```yaml
   test_account:
     owner_user_ids:
       - <your_user_id>    # 第 2 步查到的编号
   ```

   上传并重启：

   ```bash
   deploy/deploy.sh secrets
   deploy/restart.sh
   ```

5. 手机上验收，清单见归档变更 `add-test-account` 的 `tasks.md` 7.2。

## 飞书笔记（可选，Phase 1 白名单）
````

- [ ] **Step 6: 调整 `tasks.md` 6.4，并校验**

在 `openspec/changes/add-test-account/tasks.md` 的 6.4 行里，把：

```
，`README.md` 里的接口概览补两个新接口。验证：
```

改成：

```
，并在接口表里补两个新接口（`README.md` 没有接口概览，不用改）。验证：
```

Run: `openspec validate add-test-account --strict`
Expected: `Change 'add-test-account' is valid`（`plan.md` 不是 OpenSpec 工件，校验会忽略它）。

- [ ] **Step 7: 提交并勾选**

```bash
git add openspec/prd.md openspec/arch.md openspec/design.md docs/architecture.md deploy/README.md openspec/changes/add-test-account/tasks.md
git commit -m "测试账户：同步基线文档（prd、arch、design）和运维手册"
```

把 `tasks.md` 的 6.1 到 6.5 改成 `- [x]`。

---

### Task 16: 全量验证、手机验收、开 PR

对应 `tasks.md`：7.1、7.2、7.3。

- [ ] **Step 1: 后端全量，顺序跑**

Run: `cd backend && npx vitest run && npm run lint`
Expected: 全部 PASS，`skipped` 为 0，lint 没有新增告警。有零星的钩子超时就单独重跑那一个文件。

- [ ] **Step 2: 前端全量，顺序跑**

Run: `cd frontend && flutter test && dart analyze lib`
Expected: 全部 PASS，`dart analyze` 没有新增告警。

- [ ] **Step 3: 确认没有动系统提示词的黄金文件，也没动不该动的东西**

Run: `git diff --stat main -- backend/src/chat/prompts deploy/cfn`
Expected: 没有任何输出。

Run: `openspec validate add-test-account --strict`
Expected: `Change 'add-test-account' is valid`。

- [ ] **Step 4: 确认 `tasks.md` 除了 7.2、7.3 以外都已勾选**

Run: `grep -n "^- \[ \]" openspec/changes/add-test-account/tasks.md`
Expected: 只剩 7.2、7.3 两行。

- [ ] **Step 5: 开 PR（不合并）**

```bash
git push -u origin HEAD
gh pr create --title "测试账户：作者自用的一键切换、每天自动清空的测试账户（add-test-account）" --body "$(cat <<'EOF'
## 做了什么

- 测试账户：`users.is_test`，没有邮箱和密码，只能经 `POST /test-account/switch` 进入（调用者要在 `test_account.owner_user_ids` 名单里）。
- 每天 04:00 整号清空，也可以在聊天里说「清理数据」或在「我的」页点「清空测试数据」；保留飞书连接和笔记表位置，点数恢复到初始值。
- 测试模式下不写系统日历、不排本地通知，每个页面顶部有常驻横条。
- 夜间排期跳过测试账户；飞书笔记对测试账户开放，标题加「【测试账户添加】」。

## 上线前

`test_account.owner_user_ids` 没配之前功能是关闭的。步骤见 `deploy/README.md`「测试账户」，先拉线上配置真值再追加。

## 测试计划

- [ ] 后端 `npx vitest run` 全绿，前端 `flutter test` 全绿
- [ ] 手机验收（见 `openspec/changes/add-test-account/tasks.md` 7.2）
EOF
)"
```

Expected: 打印 PR 地址。等 CI 的 `ci-ok` 变绿就停，**不要执行 `gh pr merge`**，由作者自己合并。

- [ ] **Step 6: 合并、迁移、配置之后，请作者在手机上逐条验收（7.2）**

给作者的清单（第 6 步不是代码，是请作者做的，做完回复结果）：

1. 名单内的账户在「我的」页「账户」分组最上面看到「切换到测试账户」；用一个名单外的账户登录，看不到。
2. 切过去之后每个页面（包括充值页、任务详情页）顶部都有横条，聊天和日历是空的；点「切回我的账户」后，我的数据原样在，手机系统日历里我的事件没有变。
3. 切换之前先排一条几分钟后开始的任务（确认手机会弹通知），再切到测试账户，在里面新建一条带时间的任务：手机日历没有新事件、没有新通知；切换前那条提醒到点照常响。
4. 在测试账户的聊天里说「清理数据」：聊天里只剩一句回复，「我的」页的点数回到初始值，资料（昵称、秘书名字）恢复。
5. 把测试账户的点数用完（聊天提示点数不足）后，在「我的」页点「清空测试数据」，仍然成功，点数恢复。
6. 在测试账户里安装飞书笔记并连接（授权一次），让秘书记一条笔记：飞书表里的「标题」以「【测试账户添加】」开头。再清空一次、重新安装飞书笔记：不用重新授权，新笔记写进原来那张表，飞书里没有多出新表。
7. 把手机语言切到英文，测试模式下横条和「我的」页没有中文。深色模式下横条和各行颜色看着正常。
8. 第二天早上看一眼：测试账户的数据已经被 04:00 的定时清空。

作者回复结果后，把 `tasks.md` 的 7.1、7.2、7.3 改成 `- [x]`（7.3 的「名单没配时切换接口返回 403、入口不显示」，在配名单之前先看一眼就能确认），提交到同一个 PR。

---

## 覆盖对照

| 规格里的要求 | 做在哪个任务 |
|---|---|
| `auth/test-account`：带标记的特殊账户，全库至多一个 | 任务 1（列和索引）、任务 3（懒创建、并发） |
| `auth/test-account`：只有名单里的用户能切换 | 任务 2（名单）、任务 3（接口） |
| `auth/test-account`：只能经切换进入 | 任务 3（没有邮箱和密码摘要的断言） |
| `auth/test-account`：令牌与普通账户同样有效期、可刷新 | 任务 1（会话例外）、任务 3（用令牌访问接口） |
| `auth/test-account`：用户资料带两个标记（含登录响应） | 任务 3 |
| `auth/test-account`：切换不改动任何账户的数据 | 任务 3 |
| `auth/session-guard`、`auth/password-login`（修改） | 任务 1 |
| `user/profile-settings`「测试账户不能注销」（修改） | 任务 3 |
| `user/test-account-reset`：清空范围和恢复 | 任务 4 |
| `user/test-account-reset`：点数恢复 | 任务 4 |
| `user/test-account-reset`：每天 04:00 | 任务 4 |
| `user/test-account-reset`：聊天里说「清理数据」 | 任务 5 |
| `user/test-account-reset`：按钮和接口、不经过点数检查 | 任务 4（接口）、任务 13（按钮） |
| `user/test-account-reset`：「已清空」要有真实调用支撑 | 任务 5 |
| `chat/llm-tools`（修改）：工具目录、`sync_calendar` 如实回答 | 任务 5 |
| `planning/nightly-batch`（修改） | 任务 6 |
| `plugin/test-account`：可见性 | 任务 7 |
| `plugin/test-account`：标题前缀 | 任务 8 |
| `plugin/test-account`：清空之后照常写进原来的表 | 任务 4（数据库层）、任务 16 第 6 步（手机验收） |
| `user/test-account-mode`：入口、账户分组、两行说明、按钮清空 | 任务 13 |
| `user/test-account-mode`：令牌另存与切回、会话失效退回 | 任务 9、任务 11 |
| `user/test-account-mode`：顶部横条 | 任务 12 |
| `user/test-account-mode`：界面状态整体重置 | 任务 11、任务 14 |
| `user/test-account-mode`：不写系统日历、不排通知；`calendar/sync`、`notification/task-reminder`（修改） | 任务 10 |
| `user/test-account-mode`：点开属于我的任务的通知 | 任务 14（现有行为，已有测试覆盖） |
| `user/test-account-mode`：其余功能与普通账户一致 | 没有代码：没有拦截任何功能，由任务 16 手机验收时顺带确认 |

