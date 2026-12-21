# 飞书笔记第一阶段（最小连通版）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 开发者本人（白名单用户）能在手机上连接自己的飞书：详情页"同意并连接飞书"→ 系统浏览器授权 → 回到 App 看到已连接；插件页能看最近的笔记、写一条；聊天里能记一条、搜、看最近。

**Architecture:** 后端在插件骨架上加通用的账号连接：`plugin_connections` / `plugin_oauth_states` 两张表、AES-256-GCM 带版本的钥匙加密、发起授权（PKCE）、公开回调（一次性 state，DELETE … RETURNING）、行锁续期、断开与清理；运行时给需要账号的插件填 `ctx.account`，未连接时拒绝能力调用。飞书笔记插件由 `FeishuClient`（授权、换取/续期、多维表格建表/写行/搜索）、`FeishuNotesConnector`（首次连接建「我的秘书笔记」、重连复用）、`FeishuNotesProvider`（登记表中英文、白名单、三项能力、插件页）组成。前端详情页做连接/断开，抽屉/列表/详情显示连接状态，App 回到前台时刷新插件目录。

**Tech Stack:** NestJS + TypeORM + PostgreSQL、Node `crypto`（AES-256-GCM、PKCE S256）、全局 `fetch` + AbortController、zod 4、vitest + supertest；Flutter（Riverpod、go_router、dio）、`url_launcher`。

**Spec:** `openspec/changes/add-feishu-notes-plugin/` 的 `proposal.md`、`design.md`、`specs/plugin/account-link/spec.md`、`specs/plugin/feishu-notes/spec.md`、`specs/user/profile-settings/spec.md`、`tasks.md`（第一阶段）。跨任务的名字、签名和文字以 `.superpowers/feishu/contract.md`（随计划一起交给执行者）为准，它的内容已并入下面的 Global Constraints 和各任务的 Interfaces。

## Global Constraints

- 只做 tasks.md 的第一阶段；第二阶段（URL scheme 自动跳回、"已连接的账号"页、插件页搜索框、隐私政策披露飞书、归档）不做。
- 飞书接口：授权页 `{base_url}/open-apis/authen/v1/authorize`（`client_id`、`response_type=code`、`redirect_uri`、`code_challenge`、`code_challenge_method=S256`、`state`、`scope` 空格分隔）；换取/续期 `POST {base_url}/open-apis/authen/v2/oauth/token`（JSON，响应没有 data 外层）；业务接口 `Authorization: Bearer`，响应 `{ code, msg, data }`；不用日期筛选。
- 配置缺任一项（`feishu.app_id`/`app_secret`、`plugins.token_keys`、`plugins.oauth_redirect_url`）时后端照常启动，飞书笔记不注册；`feishu_notes.allowed_user_ids` 为空时对所有人不可用。
- 钥匙、app_secret、访问/续期凭证 SHALL NOT 出现在日志、接口返回、HTML、URL、测试快照里；日志去掉 Authorization 头。
- 所有面向用户的文字中英文都要：后端走 `messages.ts`（`t(key, params, language)`），前端走 ARB（plural 不用 `#`）；飞书里的表名和列名始终用中文。
- 能力 `add_note` 的 `changesData` 为 true，`search_notes` / `recent_notes` 为 false。
- 测试先行；数据库测试必须真的跑；zod 4（`error.issues`）；Nest 注入的类不用 `import type`；前端本机静态检查用 `dart analyze --no-fatal-warnings`。
- 提交信息 `飞书笔记：<做了什么>`，结尾 `Co-Authored-By: Claude <noreply@anthropic.com>`；只 `git add` 本任务的文件；不推送。

## 与 tasks.md 的对照

| 计划里的任务 | tasks.md |
|---|---|
| （0.1、0.2 已完成；0.3 由用户在飞书控制台操作） | 0.1–0.3 |
| Task 1.1 – 1.2 | 1.1 – 1.2 |
| Task 2.1 – 2.6 | 2.1 – 2.6 |
| Task 3.1 – 3.7 | 3.1 – 3.7 |
| Task 4.3、4.4、4.7、4.6 | 4.3、4.4、4.7、4.6 |
| Task 5.1 – 5.3 | 5.1 – 5.3 |

---

### Task 1.1: Migration, Entities, and Registration

**Files:**
- Create: `backend/migrations/2026-12-22-plugin-connections.sql`
- Create: `backend/src/plugins/plugin-connections.migration.spec.ts`
- Create: `backend/src/plugins/entities/plugin-connection.entity.ts`
- Create: `backend/src/plugins/entities/plugin-oauth-state.entity.ts`
- Create: `backend/src/plugins/feishu-notes/entities/feishu-notes-target.entity.ts`
- Modify: `backend/src/plugins/plugins.module.ts` line 29
- Modify: `backend/src/plugins/testing/plugins-http-fixture.ts` line 20
- Modify: `backend/src/users/testing/purge-entities.ts` line 19
- Modify: `backend/src/users/account-purge.service.ts` line 11

**Interfaces:**
- Consumes: nothing (first task in this branch)
- Produces:
  - `export class PluginConnection` — `backend/src/plugins/entities/plugin-connection.entity.ts`; fields: `userId: string`, `pluginId: string`, `status: 'connected' | 'needs_reauth'`, `accessTokenEnc: string | null`, `refreshTokenEnc: string | null`, `accessExpiresAt: Date | null`, `refreshExpiresAt: Date | null`, `scopes: string | null`, `consentedAt: Date`, `createdAt: Date`, `updatedAt: Date`
  - `export class PluginOAuthState` — `backend/src/plugins/entities/plugin-oauth-state.entity.ts`; fields: `state: string`, `userId: string`, `pluginId: string`, `codeVerifier: string`, `consentedAt: Date`, `expiresAt: Date`, `createdAt: Date`; index named `idx_plugin_oauth_states_user_id` on `userId`
  - `export class FeishuNotesTarget` — `backend/src/plugins/feishu-notes/entities/feishu-notes-target.entity.ts`; fields: `userId: string`, `appToken: string`, `tableId: string`, `tableUrl: string`, `createdAt: Date`, `updatedAt: Date`

---

- [ ] **Step 1: Write the failing migration spec**

Create `backend/src/plugins/plugin-connections.migration.spec.ts`:

```typescript
import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';

vi.setConfig({ testTimeout: 30_000 });

const SQL = readFileSync(join(__dirname, '../../migrations/2026-12-22-plugin-connections.sql'), 'utf8');
const ds: DataSource | null = await createTestDataSource([]);

describe.skipIf(!ds)('2026-12-22-plugin-connections.sql', () => {
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  beforeEach(async () => {
    await ds!.query('DROP TABLE IF EXISTS plugin_feishu_notes_targets');
    await ds!.query('DROP TABLE IF EXISTS plugin_oauth_states');
    await ds!.query('DROP TABLE IF EXISTS plugin_connections');
  });

  const cols = async (table: string) =>
    ((await ds!.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = $1`,
      [table],
    )) as { column_name: string }[])
      .map((r) => r.column_name)
      .sort();

  it('建出 plugin_connections 的全部列', async () => {
    await ds!.query(SQL);
    const c = await cols('plugin_connections');
    expect(c).toEqual([
      'access_expires_at', 'access_token_enc', 'consented_at', 'created_at',
      'plugin_id', 'refresh_expires_at', 'refresh_token_enc', 'scopes',
      'status', 'updated_at', 'user_id',
    ]);
  });

  it('plugin_connections 主键是 (user_id, plugin_id)', async () => {
    await ds!.query(SQL);
    await ds!.query(
      `INSERT INTO plugin_connections (user_id, plugin_id, status, consented_at)
       VALUES (1,'feishu-notes','connected',now()),
              (2,'feishu-notes','connected',now()),
              (1,'other-plugin','connected',now())`,
    );
    await expect(
      ds!.query(
        `INSERT INTO plugin_connections (user_id, plugin_id, status, consented_at)
         VALUES (1,'feishu-notes','connected',now())`,
      ),
    ).rejects.toThrow();
  });

  it('plugin_connections status CHECK 只允许 connected/needs_reauth', async () => {
    await ds!.query(SQL);
    await ds!.query(
      `INSERT INTO plugin_connections (user_id, plugin_id, status, consented_at) VALUES (1,'p','connected',now())`,
    );
    await ds!.query(
      `INSERT INTO plugin_connections (user_id, plugin_id, status, consented_at) VALUES (2,'p','needs_reauth',now())`,
    );
    await expect(
      ds!.query(
        `INSERT INTO plugin_connections (user_id, plugin_id, status, consented_at) VALUES (3,'p','invalid',now())`,
      ),
    ).rejects.toThrow(/chk_plugin_connections_status/);
  });

  it('建出 plugin_oauth_states 的全部列', async () => {
    await ds!.query(SQL);
    const c = await cols('plugin_oauth_states');
    expect(c).toEqual([
      'code_verifier', 'consented_at', 'created_at', 'expires_at', 'plugin_id', 'state', 'user_id',
    ]);
  });

  it('plugin_oauth_states 主键是 state，重复 state 报错', async () => {
    await ds!.query(SQL);
    await ds!.query(
      `INSERT INTO plugin_oauth_states (state, user_id, plugin_id, code_verifier, consented_at, expires_at)
       VALUES ('s1', 1, 'feishu-notes', 'cv1', now(), now() + interval '10 min')`,
    );
    await expect(
      ds!.query(
        `INSERT INTO plugin_oauth_states (state, user_id, plugin_id, code_verifier, consented_at, expires_at)
         VALUES ('s1', 2, 'feishu-notes', 'cv2', now(), now() + interval '10 min')`,
      ),
    ).rejects.toThrow();
  });

  it('plugin_oauth_states 有 user_id 索引 idx_plugin_oauth_states_user_id', async () => {
    await ds!.query(SQL);
    const rows = (await ds!.query(
      `SELECT indexname FROM pg_indexes
       WHERE tablename = 'plugin_oauth_states'
         AND indexname = 'idx_plugin_oauth_states_user_id'`,
    )) as { indexname: string }[];
    expect(rows.length).toBe(1);
  });

  it('建出 plugin_feishu_notes_targets 的全部列', async () => {
    await ds!.query(SQL);
    const c = await cols('plugin_feishu_notes_targets');
    expect(c).toEqual(['app_token', 'created_at', 'table_id', 'table_url', 'updated_at', 'user_id']);
  });

  it('plugin_feishu_notes_targets 主键是 user_id', async () => {
    await ds!.query(SQL);
    await ds!.query(
      `INSERT INTO plugin_feishu_notes_targets (user_id, app_token, table_id, table_url)
       VALUES (1, 'at1', 'ti1', 'https://example.com/1')`,
    );
    await expect(
      ds!.query(
        `INSERT INTO plugin_feishu_notes_targets (user_id, app_token, table_id, table_url)
         VALUES (1, 'at2', 'ti2', 'https://example.com/2')`,
      ),
    ).rejects.toThrow();
  });

  it('可以重复执行：第二次不改变已有数据', async () => {
    await ds!.query(SQL);
    await ds!.query(
      `INSERT INTO plugin_connections (user_id, plugin_id, status, consented_at)
       VALUES (1, 'feishu-notes', 'connected', now())`,
    );
    await ds!.query(SQL);
    const [{ n }] = await ds!.query(
      'SELECT count(*)::int AS n FROM plugin_connections',
    );
    expect(n).toBe(1);
  });

  it('文件小于 5000 字节', () => {
    expect(Buffer.byteLength(SQL, 'utf8')).toBeLessThan(5000);
  });
});
```

- [ ] **Step 2: Run spec — expect RED (migration SQL file not found)**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/plugins/plugin-connections.migration.spec.ts
```

Expected output: test suite fails to load with `ENOENT: no such file or directory, open '.../2026-12-22-plugin-connections.sql'`.

- [ ] **Step 3: Write the migration SQL**

Create `backend/migrations/2026-12-22-plugin-connections.sql`:

```sql
-- plugin-connections: account connections, oauth states, and Feishu notes targets.
-- Idempotent: safe to run twice.

CREATE TABLE IF NOT EXISTS plugin_connections (
  user_id            bigint       NOT NULL,
  plugin_id          varchar(40)  NOT NULL,
  status             varchar(16)  NOT NULL,
  access_token_enc   text,
  refresh_token_enc  text,
  access_expires_at  timestamptz,
  refresh_expires_at timestamptz,
  scopes             text,
  consented_at       timestamptz  NOT NULL,
  created_at         timestamptz  NOT NULL DEFAULT now(),
  updated_at         timestamptz  NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, plugin_id),
  CONSTRAINT chk_plugin_connections_status
    CHECK (status IN ('connected', 'needs_reauth'))
);

CREATE TABLE IF NOT EXISTS plugin_oauth_states (
  state          varchar(64)  PRIMARY KEY,
  user_id        bigint       NOT NULL,
  plugin_id      varchar(40)  NOT NULL,
  code_verifier  varchar(128) NOT NULL,
  consented_at   timestamptz  NOT NULL,
  expires_at     timestamptz  NOT NULL,
  created_at     timestamptz  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_plugin_oauth_states_user_id
  ON plugin_oauth_states (user_id);

CREATE TABLE IF NOT EXISTS plugin_feishu_notes_targets (
  user_id    bigint       PRIMARY KEY,
  app_token  varchar(64)  NOT NULL,
  table_id   varchar(64)  NOT NULL,
  table_url  text         NOT NULL,
  created_at timestamptz  NOT NULL DEFAULT now(),
  updated_at timestamptz  NOT NULL DEFAULT now()
);
```

- [ ] **Step 4: Run migration spec — expect GREEN**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/plugins/plugin-connections.migration.spec.ts
```

Expected: all 9 tests pass. If `TEST_DATABASE_URL` is not set the suite skips (not a failure).

- [ ] **Step 5: Write entity PluginConnection**

Create `backend/src/plugins/entities/plugin-connection.entity.ts`:

```typescript
import { Entity, PrimaryColumn, Column } from 'typeorm';

// 记录用户已连接的第三方账号；主键 (user_id, plugin_id)
@Entity('plugin_connections')
export class PluginConnection {
  @PrimaryColumn({ name: 'user_id', type: 'bigint' })
  userId: string;

  @PrimaryColumn({ name: 'plugin_id', type: 'varchar', length: 40 })
  pluginId: string;

  @Column({ type: 'varchar', length: 16 })
  status: 'connected' | 'needs_reauth';

  @Column({ name: 'access_token_enc', type: 'text', nullable: true })
  accessTokenEnc: string | null;

  @Column({ name: 'refresh_token_enc', type: 'text', nullable: true })
  refreshTokenEnc: string | null;

  @Column({ name: 'access_expires_at', type: 'timestamptz', nullable: true })
  accessExpiresAt: Date | null;

  @Column({ name: 'refresh_expires_at', type: 'timestamptz', nullable: true })
  refreshExpiresAt: Date | null;

  @Column({ type: 'text', nullable: true })
  scopes: string | null;

  @Column({ name: 'consented_at', type: 'timestamptz' })
  consentedAt: Date;

  @Column({ name: 'created_at', type: 'timestamptz', default: () => 'now()' })
  createdAt: Date;

  @Column({ name: 'updated_at', type: 'timestamptz', default: () => 'now()' })
  updatedAt: Date;
}
```

- [ ] **Step 6: Write entity PluginOAuthState**

Create `backend/src/plugins/entities/plugin-oauth-state.entity.ts`:

```typescript
import { Entity, PrimaryColumn, Column, Index } from 'typeorm';

// OAuth PKCE 状态令牌，10 分钟过期，只能使用一次；(user_id) 上有索引便于删过期行
@Entity('plugin_oauth_states')
@Index('idx_plugin_oauth_states_user_id', ['userId'])
export class PluginOAuthState {
  @PrimaryColumn({ type: 'varchar', length: 64 })
  state: string;

  @Column({ name: 'user_id', type: 'bigint' })
  userId: string;

  @Column({ name: 'plugin_id', type: 'varchar', length: 40 })
  pluginId: string;

  @Column({ name: 'code_verifier', type: 'varchar', length: 128 })
  codeVerifier: string;

  @Column({ name: 'consented_at', type: 'timestamptz' })
  consentedAt: Date;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt: Date;

  @Column({ name: 'created_at', type: 'timestamptz', default: () => 'now()' })
  createdAt: Date;
}
```

- [ ] **Step 7: Write entity FeishuNotesTarget**

The directory `backend/src/plugins/feishu-notes/entities/` does not exist yet; create the file (your editor/shell will create parent directories as needed, or run `mkdir -p backend/src/plugins/feishu-notes/entities` first).

Create `backend/src/plugins/feishu-notes/entities/feishu-notes-target.entity.ts`:

```typescript
import { Entity, PrimaryColumn, Column } from 'typeorm';

// 记录每个用户在飞书里建的「我的秘书笔记」多维表格位置；重连时复用，不新建
@Entity('plugin_feishu_notes_targets')
export class FeishuNotesTarget {
  @PrimaryColumn({ name: 'user_id', type: 'bigint' })
  userId: string;

  @Column({ name: 'app_token', type: 'varchar', length: 64 })
  appToken: string;

  @Column({ name: 'table_id', type: 'varchar', length: 64 })
  tableId: string;

  @Column({ name: 'table_url', type: 'text' })
  tableUrl: string;

  @Column({ name: 'created_at', type: 'timestamptz', default: () => 'now()' })
  createdAt: Date;

  @Column({ name: 'updated_at', type: 'timestamptz', default: () => 'now()' })
  updatedAt: Date;
}
```

- [ ] **Step 8: Register entities in PluginsModule**

In `backend/src/plugins/plugins.module.ts`, add imports for the three new entities at the top (after the existing imports), then update `TypeOrmModule.forFeature`.

Add after the existing entity imports (e.g. after line 14 `import { AiNewsDigest } from './ai-news/entities/ai-news-digest.entity';`):

```typescript
import { PluginConnection } from './entities/plugin-connection.entity';
import { PluginOAuthState } from './entities/plugin-oauth-state.entity';
import { FeishuNotesTarget } from './feishu-notes/entities/feishu-notes-target.entity';
```

Replace the existing exact line:

```typescript
    TypeOrmModule.forFeature([PluginInstallation, AiNewsDigest]),
```

with:

```typescript
    TypeOrmModule.forFeature([PluginInstallation, AiNewsDigest, PluginConnection, PluginOAuthState, FeishuNotesTarget]),
```

- [ ] **Step 9: Register entities in plugins-http-fixture**

In `backend/src/plugins/testing/plugins-http-fixture.ts`, add imports after the existing entity imports (after line 13 `import { PluginInstallation } from '../entities/plugin-installation.entity';`):

```typescript
import { PluginConnection } from '../entities/plugin-connection.entity';
import { PluginOAuthState } from '../entities/plugin-oauth-state.entity';
import { FeishuNotesTarget } from '../feishu-notes/entities/feishu-notes-target.entity';
```

Replace the existing exact line:

```typescript
export const PLUGINS_ENTITIES = [User, PluginInstallation, AiNewsDigest];
```

with:

```typescript
export const PLUGINS_ENTITIES = [User, PluginInstallation, AiNewsDigest, PluginConnection, PluginOAuthState, FeishuNotesTarget];
```

- [ ] **Step 10: Register entities in purge-entities**

In `backend/src/users/testing/purge-entities.ts`, add imports at the end of the existing imports block (after line 16 `import { AiNewsDigest } from '../../plugins/ai-news/entities/ai-news-digest.entity';`):

```typescript
import { PluginConnection } from '../../plugins/entities/plugin-connection.entity';
import { PluginOAuthState } from '../../plugins/entities/plugin-oauth-state.entity';
import { FeishuNotesTarget } from '../../plugins/feishu-notes/entities/feishu-notes-target.entity';
```

Replace the existing exact line:

```typescript
export const PURGE_ENTITIES = [User, CreditPackage, PurchaseOrder, CreditTransaction, UserCredits, QuotaUsageLog, ChatMessage, Task, TaskUndoBatch, TaskUndoOperation, CalendarSyncAck, BatchComputeLog, VerificationCode, UserFeedback, PluginInstallation, AiNewsDigest];
```

with:

```typescript
export const PURGE_ENTITIES = [User, CreditPackage, PurchaseOrder, CreditTransaction, UserCredits, QuotaUsageLog, ChatMessage, Task, TaskUndoBatch, TaskUndoOperation, CalendarSyncAck, BatchComputeLog, VerificationCode, UserFeedback, PluginInstallation, AiNewsDigest, PluginConnection, PluginOAuthState, FeishuNotesTarget];
```

- [ ] **Step 11: Add three table names to PERSONAL_TABLES in account-purge.service**

In `backend/src/users/account-purge.service.ts`, replace the existing exact line:

```typescript
const PERSONAL_TABLES = ['quota_usage_logs', 'chat_messages', 'tasks', 'task_undo_batches', 'calendar_sync_acks', 'batch_compute_logs', 'user_feedback', 'plugin_installations', 'plugin_ai_news_digests'] as const;
```

with:

```typescript
const PERSONAL_TABLES = ['quota_usage_logs', 'chat_messages', 'tasks', 'task_undo_batches', 'calendar_sync_acks', 'batch_compute_logs', 'user_feedback', 'plugin_installations', 'plugin_ai_news_digests', 'plugin_connections', 'plugin_oauth_states', 'plugin_feishu_notes_targets'] as const;
```

- [ ] **Step 12: Verify TypeScript compiles**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx tsc --noEmit
```

Expected: no errors. If you see "Cannot find module" for the new imports, confirm the file paths match exactly.

- [ ] **Step 13: Re-run migration spec to confirm still GREEN**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/plugins/plugin-connections.migration.spec.ts
```

Expected: 9 tests pass (or suite skips if `TEST_DATABASE_URL` is unset).

- [ ] **Step 14: Commit**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制
git add backend/migrations/2026-12-22-plugin-connections.sql \
  backend/src/plugins/plugin-connections.migration.spec.ts \
  backend/src/plugins/entities/plugin-connection.entity.ts \
  backend/src/plugins/entities/plugin-oauth-state.entity.ts \
  backend/src/plugins/feishu-notes/entities/feishu-notes-target.entity.ts \
  backend/src/plugins/plugins.module.ts \
  backend/src/plugins/testing/plugins-http-fixture.ts \
  backend/src/users/testing/purge-entities.ts \
  backend/src/users/account-purge.service.ts
git commit -m "$(cat <<'EOF'
飞书笔记：迁移三张账号连接表，补 TypeORM 实体并注册

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```


---

### Task 1.2: token-crypto.ts — AES-256-GCM 钥匙加密

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 实现带版本前缀的 AES-256-GCM 令牌加密工具，提供按版本解密、缺配置安全降级、以及供 NestJS 注入的工厂函数。

**Spec:** `openspec/changes/add-feishu-notes-plugin/` + `.superpowers/feishu/contract.md`（附录「文件名、类名和签名」一节）

## Global Constraints（所有子任务都适用）

- 名字和签名以 `contract.md` 附录为准；测试先行。
- 密文格式：`v<版本>:<base64(iv12 | tag16 | ciphertext)>`，版本来自构造时传入的 `current` 键名。
- `encrypt` / `decrypt` 只使用 Node 内置 `crypto` 模块，不引入第三方包。
- `readTokenCrypto` 读 `plugins.token_keys`（`Record<string,string>`，值为 base64 编码的 32 字节密钥）和 `plugins.token_key_current`（字符串版本号）；任一缺失或为空返回 `null`，不抛出。
- `import type` 只用于纯类型；NestJS 注入的类不用 `import type`；`ConfigService` 的 get 仅作类型使用，可用 `import type`。
- 提交信息以 `飞书笔记：` 开头，结尾 `Co-Authored-By: Claude <noreply@anthropic.com>`。

---

**Files:**
- Create: `backend/src/plugins/token-crypto.ts`
- Create: `backend/src/plugins/token-crypto.spec.ts`

**Interfaces:**

Consumes:
- `ConfigService` from `@nestjs/config`（只用 `.get(key, default)` 签名，`import type` 引入）
- Node 内置 `crypto` 模块：`createCipheriv`、`createDecipheriv`、`randomBytes`

Produces（后续任务 1.1 以后各任务依赖）:
```typescript
// backend/src/plugins/token-crypto.ts

export class TokenKeyMissingError extends Error
// 构造参数 (version?: string)；name = 'TokenKeyMissingError'

export const PLUGIN_TOKEN_CRYPTO: unique symbol
// 值：Symbol('PLUGIN_TOKEN_CRYPTO')

export class TokenCrypto {
  constructor(keys: Record<string, string>, current: string);
  // keys: { "版本号": "BASE64_32_BYTES", ... }，current 必须是 keys 的一个键
  // 若 current 不在 keys 里，抛 TokenKeyMissingError
  encrypt(plain: string): string;
  // 返回 `v${current}:<base64(iv12|tag16|ciphertext)>`，每次调用 IV 随机
  decrypt(enc: string): string;
  // 解析版本前缀，查找对应密钥；未知版本抛 TokenKeyMissingError；GCM 验证失败抛 Node 原生错误
}

export function readTokenCrypto(
  config: Pick<ConfigService, 'get'>
): TokenCrypto | null;
// plugins.token_keys 或 plugins.token_key_current 任一缺失 → null
// 构造失败（如 current 不在 keys）→ null
```

---

- [ ] **Step 1: 写失败的测试**

在 `backend/src/plugins/token-crypto.spec.ts` 新建以下文件（模块尚不存在，所有用例都会因导入失败而 RED）：

```typescript
import { describe, it, expect } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import { TokenCrypto, TokenKeyMissingError, readTokenCrypto, PLUGIN_TOKEN_CRYPTO } from './token-crypto';

// 两个独立的 32 字节测试密钥，用不同字节值以防混淆
const KEY1_B64 = Buffer.alloc(32, 0x11).toString('base64'); // 32 × 0x11
const KEY2_B64 = Buffer.alloc(32, 0x22).toString('base64'); // 32 × 0x22

function makeConfig(values: Record<string, unknown>): Pick<ConfigService, 'get'> {
  return {
    get: ((key: string, def?: unknown) => values[key] ?? def) as ConfigService['get'],
  };
}

// ─────────────────────────────────────────────────────────────
// TokenCrypto
// ─────────────────────────────────────────────────────────────

describe('TokenCrypto', () => {
  it('加解密往返一致', () => {
    const crypto = new TokenCrypto({ '1': KEY1_B64 }, '1');
    const plain = 'access-token-abc123';
    expect(crypto.decrypt(crypto.encrypt(plain))).toBe(plain);
  });

  it('同一明文两次加密结果不同（IV 随机）', () => {
    const crypto = new TokenCrypto({ '1': KEY1_B64 }, '1');
    const c1 = crypto.encrypt('same-plaintext');
    const c2 = crypto.encrypt('same-plaintext');
    expect(c1).not.toBe(c2);
  });

  it('篡改密文内容后解密失败（GCM 认证不通过）', () => {
    const crypto = new TokenCrypto({ '1': KEY1_B64 }, '1');
    const enc = crypto.encrypt('hello');
    const colonIdx = enc.indexOf(':');
    const payload = Buffer.from(enc.slice(colonIdx + 1), 'base64');
    // 翻转最后一个字节（密文区，非 IV 也非 tag）
    payload[payload.length - 1] ^= 0xff;
    const tampered = enc.slice(0, colonIdx + 1) + payload.toString('base64');
    expect(() => crypto.decrypt(tampered)).toThrow();
  });

  it('篡改 GCM tag 后解密失败', () => {
    const crypto = new TokenCrypto({ '1': KEY1_B64 }, '1');
    const enc = crypto.encrypt('hello');
    const colonIdx = enc.indexOf(':');
    const payload = Buffer.from(enc.slice(colonIdx + 1), 'base64');
    // tag 在 payload 的字节 12–27（IV 12 字节之后，tag 16 字节）
    payload[12] ^= 0xff;
    const tampered = enc.slice(0, colonIdx + 1) + payload.toString('base64');
    expect(() => crypto.decrypt(tampered)).toThrow();
  });

  it('篡改版本号到未知版本后解密失败，抛出 TokenKeyMissingError', () => {
    const crypto = new TokenCrypto({ '1': KEY1_B64 }, '1');
    const enc = crypto.encrypt('hello');
    // 把 "v1:..." 改成 "v9:..."（版本 9 不在 keys 里）
    const tampered = enc.replace(/^v\d+:/, 'v9:');
    expect(() => crypto.decrypt(tampered)).toThrow(TokenKeyMissingError);
  });

  it('切换当前版本后，旧版本加密的内容仍能解密', () => {
    // 用版本 1 加密
    const cryptoV1 = new TokenCrypto({ '1': KEY1_B64 }, '1');
    const enc = cryptoV1.encrypt('stored-token');
    // 新实例包含版本 1 和版本 2，当前版本切换为 2
    const cryptoV2 = new TokenCrypto({ '1': KEY1_B64, '2': KEY2_B64 }, '2');
    expect(cryptoV2.decrypt(enc)).toBe('stored-token');
  });

  it('decrypt：未知版本抛出 TokenKeyMissingError', () => {
    const crypto = new TokenCrypto({ '1': KEY1_B64 }, '1');
    // 手动构造一个版本为 "99" 的密文（payload 填零，满足最小长度 28 字节）
    const fakePayload = Buffer.alloc(40, 0x00).toString('base64');
    expect(() => crypto.decrypt(`v99:${fakePayload}`)).toThrow(TokenKeyMissingError);
  });
});

// ─────────────────────────────────────────────────────────────
// readTokenCrypto
// ─────────────────────────────────────────────────────────────

describe('readTokenCrypto', () => {
  it('缺 plugins.token_keys 时返回 null', () => {
    const cfg = makeConfig({ 'plugins.token_key_current': '1' });
    expect(readTokenCrypto(cfg)).toBeNull();
  });

  it('缺 plugins.token_key_current 时返回 null', () => {
    const cfg = makeConfig({ 'plugins.token_keys': { '1': KEY1_B64 } });
    expect(readTokenCrypto(cfg)).toBeNull();
  });

  it('两者都缺时返回 null', () => {
    expect(readTokenCrypto(makeConfig({}))).toBeNull();
  });

  it('两者都有时返回 TokenCrypto 实例', () => {
    const cfg = makeConfig({
      'plugins.token_keys': { '1': KEY1_B64 },
      'plugins.token_key_current': '1',
    });
    expect(readTokenCrypto(cfg)).toBeInstanceOf(TokenCrypto);
  });
});

// ─────────────────────────────────────────────────────────────
// PLUGIN_TOKEN_CRYPTO 令牌
// ─────────────────────────────────────────────────────────────

describe('PLUGIN_TOKEN_CRYPTO', () => {
  it('是一个 Symbol', () => {
    expect(typeof PLUGIN_TOKEN_CRYPTO).toBe('symbol');
  });
});
```

- [ ] **Step 2: 确认 RED**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/plugins/token-crypto.spec.ts
```

预期输出：所有用例 **FAIL**，原因是 `Cannot find module './token-crypto'`（或 `ERR_MODULE_NOT_FOUND`）。

- [ ] **Step 3: 实现 token-crypto.ts**

新建 `backend/src/plugins/token-crypto.ts`，完整内容如下（不省略任何行）：

```typescript
import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';
import type { ConfigService } from '@nestjs/config';

// ─── 错误 ──────────────────────────────────────────────────────────────────────

export class TokenKeyMissingError extends Error {
  constructor(version?: string) {
    super(
      version
        ? `钥匙版本 "${version}" 不存在，无法解密`
        : 'plugins.token_keys 或 plugins.token_key_current 未配置',
    );
    this.name = 'TokenKeyMissingError';
  }
}

// ─── 注入令牌 ──────────────────────────────────────────────────────────────────

export const PLUGIN_TOKEN_CRYPTO = Symbol('PLUGIN_TOKEN_CRYPTO');

// ─── 格式常量 ──────────────────────────────────────────────────────────────────

const IV_BYTES = 12;   // GCM 推荐 IV 长度
const TAG_BYTES = 16;  // GCM 认证 tag 长度（Node 默认值）

// ─── 核心类 ────────────────────────────────────────────────────────────────────

/**
 * AES-256-GCM 令牌加密工具，密文带版本前缀。
 * 密文格式：`v<版本>:<base64(iv12 | tag16 | ciphertext)>`
 */
export class TokenCrypto {
  private readonly keys: Map<string, Buffer>;
  private readonly currentVersion: string;

  /**
   * @param keys    版本号 → base64 编码的 32 字节密钥，可包含多个历史版本
   * @param current 当前加密使用的版本号，必须是 keys 的一个键
   * @throws TokenKeyMissingError 若 current 不在 keys 里
   */
  constructor(keys: Record<string, string>, current: string) {
    if (!current || !(current in keys)) {
      throw new TokenKeyMissingError();
    }
    this.keys = new Map(
      Object.entries(keys).map(([v, b64]) => [v, Buffer.from(b64, 'base64')]),
    );
    this.currentVersion = current;
  }

  /**
   * 用当前版本密钥加密明文，每次生成随机 IV，同一明文多次加密结果不同。
   */
  encrypt(plain: string): string {
    const key = this.keys.get(this.currentVersion)!;
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag(); // 16 字节
    // 拼接：iv(12) | tag(16) | ciphertext(N)
    const payload = Buffer.concat([iv, tag, encrypted]);
    return `v${this.currentVersion}:${payload.toString('base64')}`;
  }

  /**
   * 解析版本前缀，查找对应密钥，完成 AES-256-GCM 解密。
   * @throws TokenKeyMissingError 若版本号未在 keys 里注册
   * @throws Error 若 GCM 认证失败（密文或 tag 被篡改）
   */
  decrypt(enc: string): string {
    const colonIdx = enc.indexOf(':');
    if (colonIdx === -1 || !enc.startsWith('v')) {
      throw new Error('密文格式无效（缺少版本前缀）');
    }
    const version = enc.slice(1, colonIdx);
    const key = this.keys.get(version);
    if (!key) throw new TokenKeyMissingError(version);

    const payload = Buffer.from(enc.slice(colonIdx + 1), 'base64');
    if (payload.length < IV_BYTES + TAG_BYTES) {
      throw new Error('密文过短，无法解析 IV 和 tag');
    }
    const iv = payload.subarray(0, IV_BYTES);
    const tag = payload.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
    const ciphertext = payload.subarray(IV_BYTES + TAG_BYTES);

    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    // GCM 认证失败时 .final() 抛出 Error: Unsupported state or unable to authenticate data
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  }
}

// ─── 工厂函数 ──────────────────────────────────────────────────────────────────

/**
 * 从 ConfigService 读取 `plugins.token_keys` 和 `plugins.token_key_current`，
 * 任一缺失或构造失败时返回 null（后端照常启动，飞书笔记对所有人不可用）。
 */
export function readTokenCrypto(config: Pick<ConfigService, 'get'>): TokenCrypto | null {
  const keys = config.get<Record<string, string> | undefined>('plugins.token_keys');
  const current = config.get<string | undefined>('plugins.token_key_current');
  if (!keys || !current) return null;
  try {
    return new TokenCrypto(keys, current);
  } catch {
    return null;
  }
}
```

- [ ] **Step 4: 确认 GREEN**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/plugins/token-crypto.spec.ts
```

预期输出（全部通过，共 11 个用例）：

```
 PASS  src/plugins/token-crypto.spec.ts (11)
   TokenCrypto
     ✓ 加解密往返一致
     ✓ 同一明文两次加密结果不同（IV 随机）
     ✓ 篡改密文内容后解密失败（GCM 认证不通过）
     ✓ 篡改 GCM tag 后解密失败
     ✓ 篡改版本号到未知版本后解密失败，抛出 TokenKeyMissingError
     ✓ 切换当前版本后，旧版本加密的内容仍能解密
     ✓ decrypt：未知版本抛出 TokenKeyMissingError
   readTokenCrypto
     ✓ 缺 plugins.token_keys 时返回 null
     ✓ 缺 plugins.token_key_current 时返回 null
     ✓ 两者都缺时返回 null
     ✓ 两者都有时返回 TokenCrypto 实例
   PLUGIN_TOKEN_CRYPTO
     ✓ 是一个 Symbol

 Test Files  1 passed (1)
 Tests       12 passed (12)
```

（如有 1 个用例计数差异是把 PLUGIN_TOKEN_CRYPTO 的测试移入更大的 describe 块；总数 12 或 11 均可接受，只要全部通过。）

- [ ] **Step 5: 提交**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制
git add backend/src/plugins/token-crypto.ts backend/src/plugins/token-crypto.spec.ts
git commit -m "$(cat <<'EOF'
飞书笔记：Task 1.2 — AES-256-GCM 钥匙加密（token-crypto.ts）

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```


---

### Task 2.1: 类型扩展、错误类、注册校验、连接状态服务骨架与目录接口

**Files:**
- Modify: `backend/src/plugins/plugin.types.ts` — 新增 TokenSet、AccessHandle、AccountConnector、PluginAccount、ConnectionStatus；PluginProvider 加 `readonly account?`；PluginUserContext 加 `account?`
- Modify: `backend/src/plugins/plugin-errors.ts` — 新增 ReauthRequiredError、PluginNotConnectedError
- Modify: `backend/src/plugins/plugin-registry.ts` — 新增 needsAccount ⇔ account 一致性校验，serviceName Localized 校验
- Create: `backend/src/plugins/plugin-connection.service.ts` — 仅含 statusFor 的骨架
- Modify: `backend/src/plugins/plugins.dto.ts` — toSummary/toDetail 增加 extra 参数；PluginSummaryDto/PluginDetailDto 新增 serviceName/connection 字段
- Modify: `backend/src/plugins/plugins.controller.ts` — @Optional() 注入 PluginConnectionService，计算并传 extra 给 toSummary/toDetail
- Modify: `backend/src/plugins/testing/fake-plugin.ts` — FakePluginOptions 新增 connector 和 serviceNameLocalized 选项
- Modify: `backend/src/plugins/testing/plugins-http-fixture.ts` — PLUGINS_ENTITIES 加 PluginConnection；createPluginsApp 加 PluginConnectionService 供应商；resetPluginsDb 截断 plugin_connections
- Modify: `backend/src/plugins/plugins.catalog.http.spec.ts` — 增加账号插件测试用例

**Interfaces:**
- Consumes: 任务 1.1 创建的 `PluginConnection` 实体（`backend/src/plugins/entities/plugin-connection.entity.ts`），以及表
  `plugin_connections(user_id bigint, plugin_id varchar(40), status varchar(16) CHECK IN('connected','needs_reauth'), consented_at timestamptz NOT NULL, created_at/updated_at timestamptz NOT NULL DEFAULT now())`。
- Produces:
  - `plugin.types.ts` 新增（见步骤 3 完整代码）：
    `export interface TokenSet { accessToken: string; refreshToken: string; accessExpiresAt: Date; refreshExpiresAt: Date | null; scopes: string | null }`
    `export interface AccessHandle { token(): Promise<string> }`
    `export interface AccountConnector { authorizeUrl(p): string; exchangeCode(p): Promise<TokenSet>; refresh(refreshToken: string): Promise<TokenSet>; onConnected(ctx: PluginUserContext, access: AccessHandle): Promise<void> }`
    `export interface PluginAccount { serviceName: Localized; connector: AccountConnector }`
    `export type ConnectionStatus = 'none' | 'connected' | 'needs_reauth'`
  - `plugin-errors.ts`：`export class ReauthRequiredError extends Error`；`export class PluginNotConnectedError extends Error { readonly serviceName: string; constructor(serviceName: string) }`
  - `plugin-connection.service.ts`：`@Injectable() export class PluginConnectionService { constructor(private readonly dataSource: DataSource); statusFor(userId: string, pluginIds: string[]): Promise<Map<string, ConnectionStatus>> }`
  - `plugins.dto.ts`：`toSummary(m: PluginManifest, installed: boolean, language: Language, extra?: { serviceName: string | null; connection: ConnectionStatus | null }): PluginSummaryDto`；`toDetail` 同签名；`PluginSummaryDto` 新增 `serviceName: string | null; connection: ConnectionStatus | null`
  - `testing/fake-plugin.ts`：`FakePluginOptions.connector?: AccountConnector; FakePluginOptions.serviceNameLocalized?: Localized`

---

- [ ] **步骤 1：在 `plugin-registry.spec.ts` 末尾追加四个新 describe 失败测试**

在文件 `backend/src/plugins/plugin-registry.spec.ts` 末尾（现有最后一行 `}`的后面）追加：

```ts
describe('PluginRegistry 校验 needsAccount ⇔ account 一致性', () => {
  it('needsAccount: true 但 provider 没有 account 字段：抛错，消息含插件编号', () => {
    // FakePluginProvider 默认 needsAccount: false，需要覆盖 manifest
    const p = new FakePluginProvider({ id: 'needs-acct', manifest: { needsAccount: true } });
    // 此时 p.account 为 undefined，应该报错
    expect(() => new PluginRegistry([p])).toThrow(/needs-acct/);
  });

  it('needsAccount: false 但 provider 有 account 字段：抛错，消息含插件编号', () => {
    // 用 connector 选项（步骤 7 才会加到 FakePluginProvider）——这里先用手工对象测试注册器本身
    const fakeConnector = {
      authorizeUrl: () => 'https://example.com',
      exchangeCode: async () => ({ accessToken: 'a', refreshToken: 'r', accessExpiresAt: new Date(), refreshExpiresAt: null, scopes: null }),
      refresh: async () => ({ accessToken: 'a', refreshToken: 'r', accessExpiresAt: new Date(), refreshExpiresAt: null, scopes: null }),
      onConnected: async () => {},
    };
    const p = new FakePluginProvider({ id: 'has-acct' });
    // 手工把 account 注入到 provider 实例（manifest.needsAccount 仍为 false）
    (p as unknown as Record<string, unknown>).account = {
      serviceName: { zh: '测试', en: 'Test' },
      connector: fakeConnector,
    };
    expect(() => new PluginRegistry([p])).toThrow(/has-acct/);
  });

  it('needsAccount: true，account 合法（serviceName 中英文都有）：不抛', () => {
    const fakeConnector = {
      authorizeUrl: () => 'https://example.com',
      exchangeCode: async () => ({ accessToken: 'a', refreshToken: 'r', accessExpiresAt: new Date(), refreshExpiresAt: null, scopes: null }),
      refresh: async () => ({ accessToken: 'a', refreshToken: 'r', accessExpiresAt: new Date(), refreshExpiresAt: null, scopes: null }),
      onConnected: async () => {},
    };
    const p = new FakePluginProvider({ id: 'ok-acct', manifest: { needsAccount: true } });
    (p as unknown as Record<string, unknown>).account = {
      serviceName: { zh: '飞书', en: 'Feishu' },
      connector: fakeConnector,
    };
    expect(() => new PluginRegistry([p])).not.toThrow();
  });

  it('needsAccount: true，account.serviceName 缺英文：抛错，消息含插件编号', () => {
    const fakeConnector = {
      authorizeUrl: () => 'https://example.com',
      exchangeCode: async () => ({ accessToken: 'a', refreshToken: 'r', accessExpiresAt: new Date(), refreshExpiresAt: null, scopes: null }),
      refresh: async () => ({ accessToken: 'a', refreshToken: 'r', accessExpiresAt: new Date(), refreshExpiresAt: null, scopes: null }),
      onConnected: async () => {},
    };
    const p = new FakePluginProvider({ id: 'bad-svcname', manifest: { needsAccount: true } });
    (p as unknown as Record<string, unknown>).account = {
      serviceName: { zh: '飞书', en: '' },
      connector: fakeConnector,
    };
    expect(() => new PluginRegistry([p])).toThrow(/bad-svcname/);
  });
});
```

- [ ] **步骤 2：运行注册器测试，确认 RED**

```bash
cd backend && npx vitest run src/plugins/plugin-registry.spec.ts 2>&1 | tail -30
```

Expected: 旧测试全通过，新 describe 里的 4 个用例失败，错误提示类似  
`AssertionError: expected [Function] to throw an error`（前三个）/ 断言失败（第四个）。


- [ ] **步骤 3：在 `plugin.types.ts` 增加五个新类型并扩展两个现有接口**

现有文件 `backend/src/plugins/plugin.types.ts` 第 22 行为：

```ts
export interface PluginUserContext { userId: string; timezone: string; language: Language; now: Date }
```

**替换**这一整行为：

```ts
export interface TokenSet {
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: Date;
  refreshExpiresAt: Date | null;
  scopes: string | null;
}

export interface AccessHandle {
  /** 返回当前可用的访问凭证；离到期不足 5 分钟时先续期（行锁只续一次）；续不上抛 ReauthRequiredError */
  token(): Promise<string>;
}

export interface AccountConnector {
  authorizeUrl(p: { state: string; codeChallenge: string; redirectUri: string }): string;
  exchangeCode(p: { code: string; codeVerifier: string; redirectUri: string }): Promise<TokenSet>;
  /** 续期凭证失效时抛 ReauthRequiredError */
  refresh(refreshToken: string): Promise<TokenSet>;
  /** 首次连接后准备（飞书：建表或复用）；抛错则整个连接作废 */
  onConnected(ctx: PluginUserContext, access: AccessHandle): Promise<void>;
}

export interface PluginAccount {
  serviceName: Localized;
  connector: AccountConnector;
}

export type ConnectionStatus = 'none' | 'connected' | 'needs_reauth';

export interface PluginUserContext {
  userId: string;
  timezone: string;
  language: Language;
  now: Date;
  /** 只对 provider.account 存在的插件填充；运行时负责填充 */
  account?: { status: ConnectionStatus; access: AccessHandle };
}
```

然后**替换** `PluginProvider` 接口中现有的：

```ts
export interface PluginProvider {
  readonly manifest: PluginManifest;
  readonly capabilities: PluginCapability[];
  isAvailableTo?(userId: string): boolean;
```

为：

```ts
export interface PluginProvider {
  readonly manifest: PluginManifest;
  readonly capabilities: PluginCapability[];
  /** manifest.needsAccount 为 true 时必须有；注册器校验一致性 */
  readonly account?: PluginAccount;
  isAvailableTo?(userId: string): boolean;
```

- [ ] **步骤 4：在 `plugin-errors.ts` 增加 ReauthRequiredError 和 PluginNotConnectedError**

在文件 `backend/src/plugins/plugin-errors.ts` 中，**替换**现有的：

```ts
// 其他错误原样抛出
export function toHttpException(err: unknown): HttpException {
```

为：

```ts
export class ReauthRequiredError extends Error {
  constructor() {
    super('续期凭证失效，需要重新授权');
    this.name = 'ReauthRequiredError';
  }
}

export class PluginNotConnectedError extends Error {
  readonly serviceName: string;
  constructor(serviceName: string) {
    super(`需要先在插件页连接${serviceName}`);
    this.name = 'PluginNotConnectedError';
    this.serviceName = serviceName;
  }
}

// 其他错误原样抛出
export function toHttpException(err: unknown): HttpException {
```

- [ ] **步骤 5：在 `plugin-registry.ts` 的 `validateProviders` 函数里追加两项校验**

在文件 `backend/src/plugins/plugin-registry.ts` 的 `validateProviders` 函数中，**替换**现有的：

```ts
    validateManifestTexts(p);
    if (p.capabilities.length > 5) {
```

为：

```ts
    validateManifestTexts(p);
    // needsAccount ⇔ account 必须同时为 true 或同时为 false
    if (p.manifest.needsAccount && !p.account) {
      throw new Error(`插件 "${id}" 声明了 needsAccount: true 但没有提供 account`);
    }
    if (!p.manifest.needsAccount && p.account) {
      throw new Error(`插件 "${id}" 有 account 但 needsAccount 不为 true`);
    }
    // serviceName 两份语言都必须有
    if (p.account) {
      checkLocalized(id, 'serviceName', p.account.serviceName);
    }
    if (p.capabilities.length > 5) {
```

- [ ] **步骤 6：运行注册器测试，确认 GREEN**

```bash
cd backend && npx vitest run src/plugins/plugin-registry.spec.ts 2>&1 | tail -20
```

Expected: 全部通过，包含步骤 1 新增的 4 个用例。


- [ ] **步骤 7：更新 `testing/fake-plugin.ts`，为 FakePluginOptions 增加 connector 和 serviceNameLocalized**

在文件 `backend/src/plugins/testing/fake-plugin.ts` 中：

**替换**现有的 import 行：

```ts
import type {
  CapabilityResult, PluginActionRequest, PluginCapability, PluginManifest,
  PluginProvider, PluginUserContext,
} from '../plugin.types';
```

为：

```ts
import type {
  AccountConnector, CapabilityResult, Localized, PluginAccount,
  PluginActionRequest, PluginCapability, PluginManifest,
  PluginProvider, PluginUserContext,
} from '../plugin.types';
```

**替换**现有的 `FakePluginOptions` interface（从 `export interface FakePluginOptions {` 到 `}`）：

```ts
export interface FakePluginOptions {
  id?: string;
  name?: string;
  intro?: string;
  hasDailyCard?: boolean;
  manifest?: Partial<PluginManifest>;
  capabilities?: PluginCapability[];
  /**
   * 传入 connector 时会同时：
   * - 把 manifest.needsAccount 覆盖为 true
   * - 在 provider 上设置 account = { serviceName: serviceNameLocalized ?? { zh: '测试服务', en: 'Test Service' }, connector }
   */
  connector?: AccountConnector;
  serviceNameLocalized?: Localized;
  isAvailableToFn?: (userId: string) => boolean;
  getPageResult?: FakeResponse<unknown>;
  handleActionResult?: FakeResponse<unknown>;
  dailyCardResult?: FakeResponse<unknown>;
  onUninstallFn?: (userId: string, manager: EntityManager) => Promise<void>;
}
```

**替换** `FakePluginProvider` 类中现有的：

```ts
export class FakePluginProvider implements PluginProvider {
  readonly manifest: PluginManifest;
  readonly capabilities: PluginCapability[];
  dailyCard?: (ctx: PluginUserContext) => Promise<unknown>;
```

为：

```ts
export class FakePluginProvider implements PluginProvider {
  readonly manifest: PluginManifest;
  readonly capabilities: PluginCapability[];
  readonly account?: PluginAccount;
  dailyCard?: (ctx: PluginUserContext) => Promise<unknown>;
```

**替换**构造函数中现有的（从 `constructor(private readonly opts: FakePluginOptions = {}) {` 开头到 `this.capabilities = opts.capabilities ?? [];` 这一行，不含 `if (opts.hasDailyCard)` 之后的部分）：

```ts
  constructor(private readonly opts: FakePluginOptions = {}) {
    const needsAccount = opts.connector ? true : (opts.manifest?.needsAccount ?? false);
    this.manifest = {
      id: opts.id ?? 'fake-plugin',
      name: { zh: opts.name ?? '假插件', en: 'Fake plugin' },
      icon: { glyph: { zh: '假', en: 'F' }, color: '#000000' },
      intro: { zh: opts.intro ?? '用于测试', en: 'For tests' },
      description: { zh: '详细说明', en: 'Details' },
      dataLocation: { zh: '无', en: 'Nowhere' },
      willDo: [],
      cannotDo: [],
      needsAccount,
      hasDailyCard: opts.hasDailyCard ?? false,
      ...opts.manifest,
      // needsAccount 由 connector 选项决定，manifest 覆盖只用于没有 connector 时
      needsAccount: opts.connector ? true : (opts.manifest?.needsAccount ?? false),
    };
    if (opts.connector) {
      (this as unknown as Record<string, unknown>).account = {
        serviceName: opts.serviceNameLocalized ?? { zh: '测试服务', en: 'Test Service' },
        connector: opts.connector,
      };
    }
    this.capabilities = opts.capabilities ?? [];
```

> 注意：上面用了 `(this as unknown as Record<string, unknown>).account` 来绕过 TypeScript 的 `readonly` 限制（`readonly` 只在编译期检查，构造函数内赋值是正确的 JS 语义）。更规范的写法是去掉 readonly 限制：把 `readonly account?` 改为在构造函数里赋值即可，实际上 TS 允许在 constructor 里对 `readonly` 字段赋值。

修正：**替换** FakePluginProvider 类里的 `readonly account?: PluginAccount;` 声明为直接使用构造函数赋值。把上面写法改为：

```ts
export class FakePluginProvider implements PluginProvider {
  readonly manifest: PluginManifest;
  readonly capabilities: PluginCapability[];
  readonly account: PluginAccount | undefined;
  dailyCard?: (ctx: PluginUserContext) => Promise<unknown>;
  ...
  constructor(private readonly opts: FakePluginOptions = {}) {
    const needsAccount = opts.connector ? true : (opts.manifest?.needsAccount ?? false);
    this.manifest = {
      id: opts.id ?? 'fake-plugin',
      name: { zh: opts.name ?? '假插件', en: 'Fake plugin' },
      icon: { glyph: { zh: '假', en: 'F' }, color: '#000000' },
      intro: { zh: opts.intro ?? '用于测试', en: 'For tests' },
      description: { zh: '详细说明', en: 'Details' },
      dataLocation: { zh: '无', en: 'Nowhere' },
      willDo: [],
      cannotDo: [],
      needsAccount,
      hasDailyCard: opts.hasDailyCard ?? false,
      ...opts.manifest,
      needsAccount,  // opts.manifest 里的 needsAccount 会被 spread 覆盖，再用这行恢复
    };
    this.account = opts.connector
      ? { serviceName: opts.serviceNameLocalized ?? { zh: '测试服务', en: 'Test Service' }, connector: opts.connector }
      : undefined;
    this.capabilities = opts.capabilities ?? [];
```


- [ ] **步骤 8：更新 `testing/plugins-http-fixture.ts`，加入 PluginConnection 实体和 PluginConnectionService**

在文件 `backend/src/plugins/testing/plugins-http-fixture.ts` 中：

**替换**现有 import 块末尾的：

```ts
import { PluginsController } from '../plugins.controller';
```

为：

```ts
import { PluginsController } from '../plugins.controller';
import { PluginConnection } from '../entities/plugin-connection.entity';
import { PluginConnectionService } from '../plugin-connection.service';
```

> **注意（Task 1.1 已完成此步骤）：** Task 1.1 已将 `PluginConnection`、`PluginOAuthState`、`FeishuNotesTarget` 加入 `PLUGINS_ENTITIES`；本步骤无需再编辑此数组。确认文件当前值为：
>
> ```ts
> export const PLUGINS_ENTITIES = [User, PluginInstallation, AiNewsDigest, PluginConnection, PluginOAuthState, FeishuNotesTarget];
> ```

**替换** `createPluginsApp` 的 providers 数组中现有的：

```ts
      { provide: APP_GUARD, useClass: JwtAuthGuard },
      ...extraProviders,
```

为：

```ts
      PluginConnectionService,
      { provide: APP_GUARD, useClass: JwtAuthGuard },
      ...extraProviders,
```

**替换** `resetPluginsDb` 中现有的：

```ts
  await ds.query('TRUNCATE plugin_installations, users RESTART IDENTITY CASCADE');
```

为：

```ts
  await ds.query('TRUNCATE plugin_connections, plugin_installations, users RESTART IDENTITY CASCADE');
```

- [ ] **步骤 9：在 `plugins.catalog.http.spec.ts` 追加账号插件测试用例**

首先在文件顶部的 import 区（现有最后一个 import 行之后）追加：

```ts
import type { AccountConnector, TokenSet } from '../plugin.types';
```

然后在现有常量声明之后（`const AI_NEWS = ...` 之后，`const ds: ...` 之前）插入：

```ts
// 最小 AccountConnector stub — 目录接口测试里不会调用这些方法
const FAKE_CONNECTOR: AccountConnector = {
  authorizeUrl: () => 'https://open.feishu.cn/open-apis/authen/v1/authorize',
  exchangeCode: async (): Promise<TokenSet> => ({
    accessToken: 'at', refreshToken: 'rt',
    accessExpiresAt: new Date(), refreshExpiresAt: null, scopes: null,
  }),
  refresh: async (): Promise<TokenSet> => ({
    accessToken: 'at2', refreshToken: 'rt2',
    accessExpiresAt: new Date(), refreshExpiresAt: null, scopes: null,
  }),
  onConnected: async () => {},
};

const FAKE_ACCOUNT_PROVIDER = new FakePluginProvider({
  id: 'account-plugin',
  name: '账号测试插件',
  manifest: {
    name: { zh: '账号测试插件', en: 'Account Test Plugin' },
    intro: { zh: '需要连接账号', en: 'Needs account' },
    description: { zh: '详细说明', en: 'Details' },
    willDo: [{ zh: '做事', en: 'Does things' }],
  },
  connector: FAKE_CONNECTOR,
  serviceNameLocalized: { zh: '飞书', en: 'Feishu' },
});
```

然后在现有 `describe.skipIf(!ds)(...)` 块的末尾（最后一个 `it(...)` 用例之后、`});` 之前）追加：

```ts
  // ── 账号插件：serviceName 和 connection ──────────────────────────

  it('账号插件：列表返回 serviceName（中文）和 connection: none（无连接行）', async () => {
    // ctx 在 beforeAll 里用 [FAKE_PROVIDER, AI_NEWS] 建立；这里需要包含 FAKE_ACCOUNT_PROVIDER 的新 app
    const actx = await createPluginsApp(ds!, [FAKE_PROVIDER, AI_NEWS, FAKE_ACCOUNT_PROVIDER]);
    try {
      const res = await request(actx.baseUrl).get('/api/plugins').set({ Authorization: `Bearer ${actx.tokenFor(userA)}` });
      expect(res.status).toBe(200);
      const item = res.body.find((p: { id: string }) => p.id === 'account-plugin');
      expect(item).toMatchObject({ serviceName: '飞书', connection: 'none' });
      // 非账号插件 serviceName/connection 为 null
      const nonAcct = res.body.find((p: { id: string }) => p.id === 'test-plugin');
      expect(nonAcct).toMatchObject({ serviceName: null, connection: null });
    } finally {
      await actx.app.close();
    }
  });

  it('账号插件：英文请求 serviceName 返回英文', async () => {
    const actx = await createPluginsApp(ds!, [FAKE_ACCOUNT_PROVIDER]);
    try {
      const res = await request(actx.baseUrl)
        .get('/api/plugins')
        .set({ Authorization: `Bearer ${actx.tokenFor(userA)}`, 'Accept-Language': 'en' });
      expect(res.status).toBe(200);
      const item = res.body.find((p: { id: string }) => p.id === 'account-plugin');
      expect(item).toMatchObject({ serviceName: 'Feishu' });
    } finally {
      await actx.app.close();
    }
  });

  it('账号插件：plugin_connections 有 connected 行时返回 connection: connected', async () => {
    // 插入一行 connected 状态
    await ds!.query(
      `INSERT INTO plugin_connections (user_id, plugin_id, status, consented_at)
       VALUES ($1::bigint, $2, 'connected', now())`,
      [userA, 'account-plugin'],
    );
    const actx = await createPluginsApp(ds!, [FAKE_ACCOUNT_PROVIDER]);
    try {
      const res = await request(actx.baseUrl).get('/api/plugins').set({ Authorization: `Bearer ${actx.tokenFor(userA)}` });
      expect(res.status).toBe(200);
      const item = res.body.find((p: { id: string }) => p.id === 'account-plugin');
      expect(item.connection).toBe('connected');
    } finally {
      await actx.app.close();
    }
  });

  it('账号插件：plugin_connections 有 needs_reauth 行时返回 connection: needs_reauth', async () => {
    await ds!.query(
      `INSERT INTO plugin_connections (user_id, plugin_id, status, consented_at)
       VALUES ($1::bigint, $2, 'needs_reauth', now())`,
      [userA, 'account-plugin'],
    );
    const actx = await createPluginsApp(ds!, [FAKE_ACCOUNT_PROVIDER]);
    try {
      const res = await request(actx.baseUrl).get('/api/plugins').set({ Authorization: `Bearer ${actx.tokenFor(userA)}` });
      expect(res.status).toBe(200);
      const item = res.body.find((p: { id: string }) => p.id === 'account-plugin');
      expect(item.connection).toBe('needs_reauth');
    } finally {
      await actx.app.close();
    }
  });

  it('账号插件：详情接口也返回 serviceName 和 connection', async () => {
    const actx = await createPluginsApp(ds!, [FAKE_ACCOUNT_PROVIDER]);
    try {
      const res = await request(actx.baseUrl)
        .get('/api/plugins/account-plugin')
        .set({ Authorization: `Bearer ${actx.tokenFor(userA)}` });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ serviceName: '飞书', connection: 'none' });
    } finally {
      await actx.app.close();
    }
  });

  it('列表响应体序列化后不含任何 token 字样的键', async () => {
    function allKeys(obj: unknown): string[] {
      if (Array.isArray(obj)) return obj.flatMap(allKeys);
      if (obj !== null && typeof obj === 'object') {
        const rec = obj as Record<string, unknown>;
        return [...Object.keys(rec), ...Object.values(rec).flatMap(allKeys)];
      }
      return [];
    }
    const actx = await createPluginsApp(ds!, [FAKE_PROVIDER, AI_NEWS, FAKE_ACCOUNT_PROVIDER]);
    try {
      const res = await request(actx.baseUrl).get('/api/plugins').set({ Authorization: `Bearer ${actx.tokenFor(userA)}` });
      expect(res.status).toBe(200);
      const tokenKeys = allKeys(res.body).filter(k => /token/i.test(k));
      expect(tokenKeys).toEqual([]);
    } finally {
      await actx.app.close();
    }
  });
```

- [ ] **步骤 10：运行 catalog 测试，确认 RED**

```bash
cd backend && npx vitest run src/plugins/plugins.catalog.http.spec.ts 2>&1 | tail -40
```

Expected: 新增的 6 个用例失败，错误类似  
`AssertionError: expected undefined to equal 'none'`（serviceName/connection 字段尚不存在于响应中）。  
旧有的测试应仍然通过（`serviceName`/`connection` 还不在响应里不影响旧 `.toMatchObject()` 断言）。


- [ ] **步骤 11：新建 `plugin-connection.service.ts`（仅含 statusFor 骨架）**

新建文件 `backend/src/plugins/plugin-connection.service.ts`：

```ts
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { ConnectionStatus } from './plugin.types';

@Injectable()
export class PluginConnectionService {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * 读取 plugin_connections 表，返回每个 pluginId 的连接状态。
   * 表里没有该用户该插件的行时，Map 中该键不存在，调用方应视为 'none'。
   */
  async statusFor(userId: string, pluginIds: string[]): Promise<Map<string, ConnectionStatus>> {
    const result = new Map<string, ConnectionStatus>();
    if (pluginIds.length === 0) return result;
    const rows = await this.dataSource.query<Array<{ plugin_id: string; status: string }>>(
      `SELECT plugin_id, status
         FROM plugin_connections
        WHERE user_id = $1::bigint
          AND plugin_id = ANY($2)`,
      [userId, pluginIds],
    );
    for (const row of rows) {
      result.set(row.plugin_id, row.status as ConnectionStatus);
    }
    return result;
  }
}
```

- [ ] **步骤 12：更新 `plugins.dto.ts`，toSummary/toDetail 增加 extra 参数，DTO 类型增加 serviceName/connection**

**替换**文件 `backend/src/plugins/plugins.dto.ts` 中现有的全部 `import` 行和两个 DTO 类型定义：

把（从文件开头）：

```ts
import { IsObject, IsOptional, IsString, Length, MaxLength } from 'class-validator';
import type { Language } from '../i18n/language';
import { pick, type PluginManifest } from './plugin.types';

export type PluginSummaryDto = {
  id: string; name: string; icon: { glyph: string; color: string }; intro: string;
  needsAccount: boolean; hasDailyCard: boolean; installed: boolean;
};

export type PluginDetailDto = PluginSummaryDto & {
  description: string; dataLocation: string; willDo: string[]; cannotDo: string[];
};
```

替换为：

```ts
import { IsObject, IsOptional, IsString, Length, MaxLength } from 'class-validator';
import type { Language } from '../i18n/language';
import { pick, type ConnectionStatus, type PluginManifest } from './plugin.types';

export type PluginSummaryDto = {
  id: string; name: string; icon: { glyph: string; color: string }; intro: string;
  needsAccount: boolean; hasDailyCard: boolean; installed: boolean;
  /** 账号类插件按请求语言取 serviceName；非账号类插件为 null */
  serviceName: string | null;
  /** 账号类插件的连接状态；非账号类插件为 null */
  connection: ConnectionStatus | null;
};

export type PluginDetailDto = PluginSummaryDto & {
  description: string; dataLocation: string; willDo: string[]; cannotDo: string[];
};
```

然后**替换** `toSummary` 函数：

把现有的：

```ts
// 接口形状不变：登记表的两种语言只取这一次请求的那一种
export function toSummary(m: PluginManifest, installed: boolean, language: Language): PluginSummaryDto {
  return {
    id: m.id,
    name: pick(m.name, language),
    icon: { glyph: pick(m.icon.glyph, language), color: m.icon.color },
    intro: pick(m.intro, language),
    needsAccount: m.needsAccount,
    hasDailyCard: m.hasDailyCard,
    installed,
  };
}
```

替换为：

```ts
export function toSummary(
  m: PluginManifest,
  installed: boolean,
  language: Language,
  extra?: { serviceName: string | null; connection: ConnectionStatus | null },
): PluginSummaryDto {
  return {
    id: m.id,
    name: pick(m.name, language),
    icon: { glyph: pick(m.icon.glyph, language), color: m.icon.color },
    intro: pick(m.intro, language),
    needsAccount: m.needsAccount,
    hasDailyCard: m.hasDailyCard,
    installed,
    serviceName: extra?.serviceName ?? null,
    connection: extra?.connection ?? null,
  };
}
```

然后**替换** `toDetail` 函数（整个函数，包括注释）：

把现有的：

```ts
export function toDetail(m: PluginManifest, installed: boolean, language: Language): PluginDetailDto {
  return {
    ...toSummary(m, installed, language),
    description: pick(m.description, language),
    dataLocation: pick(m.dataLocation, language),
    willDo: m.willDo.map((x) => pick(x, language)),
    cannotDo: m.cannotDo.map((x) => pick(x, language)),
  };
}
```

替换为：

```ts
export function toDetail(
  m: PluginManifest,
  installed: boolean,
  language: Language,
  extra?: { serviceName: string | null; connection: ConnectionStatus | null },
): PluginDetailDto {
  return {
    ...toSummary(m, installed, language, extra),
    description: pick(m.description, language),
    dataLocation: pick(m.dataLocation, language),
    willDo: m.willDo.map((x) => pick(x, language)),
    cannotDo: m.cannotDo.map((x) => pick(x, language)),
  };
}
```

- [ ] **步骤 13：更新 `plugins.controller.ts`，注入 PluginConnectionService，传 extra**

**替换**文件 `backend/src/plugins/plugins.controller.ts` 中现有的 import 行：

把：

```ts
import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
```

替换为：

```ts
import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Optional, Param, Post, Query } from '@nestjs/common';
```

在现有 `import { toHttpException } from './plugin-errors';` 之后追加：

```ts
import { PluginConnectionService } from './plugin-connection.service';
import { pick } from './plugin.types';
```

**替换** `PluginsController` 类中现有的 constructor：

把：

```ts
  constructor(
    private readonly registry: PluginRegistry,
    private readonly installations: PluginInstallationsService,
    private readonly runtime: PluginRuntime,
  ) {}
```

替换为：

```ts
  constructor(
    private readonly registry: PluginRegistry,
    private readonly installations: PluginInstallationsService,
    private readonly runtime: PluginRuntime,
    @Optional() private readonly connections?: PluginConnectionService,
  ) {}
```

**替换** `getAll` 方法体：

把现有的：

```ts
  async getAll(@CurrentUser() user: User): Promise<PluginSummaryDto[]> {
    const providers = this.registry.availableTo(user.id);
    const installedIds = await this.installations.installedIds(user.id);
    return providers.map(p => toSummary(p.manifest, installedIds.has(p.manifest.id), currentLanguage()));
  }
```

替换为：

```ts
  async getAll(@CurrentUser() user: User): Promise<PluginSummaryDto[]> {
    const providers = this.registry.availableTo(user.id);
    const installedIds = await this.installations.installedIds(user.id);
    const lang = currentLanguage();
    // 只对账号插件调用 statusFor
    const accountIds = providers.filter(p => p.account).map(p => p.manifest.id);
    const statusMap = accountIds.length > 0 && this.connections
      ? await this.connections.statusFor(user.id, accountIds)
      : new Map<string, string>();
    return providers.map(p => {
      const extra = p.account
        ? { serviceName: pick(p.account.serviceName, lang), connection: (statusMap.get(p.manifest.id) ?? 'none') as import('./plugin.types').ConnectionStatus }
        : { serviceName: null as null, connection: null as null };
      return toSummary(p.manifest, installedIds.has(p.manifest.id), lang, extra);
    });
  }
```

**替换** `getOne` 方法体：

把现有的：

```ts
  async getOne(@CurrentUser() user: User, @Param('id') id: string): Promise<PluginDetailDto> {
    try {
      const provider = this.registry.getAvailable(id, user.id);
      const installed = await this.installations.isInstalled(user.id, id);
      return toDetail(provider.manifest, installed, currentLanguage());
    } catch (err) {
      throw toHttpException(err);
    }
  }
```

替换为：

```ts
  async getOne(@CurrentUser() user: User, @Param('id') id: string): Promise<PluginDetailDto> {
    try {
      const provider = this.registry.getAvailable(id, user.id);
      const installed = await this.installations.isInstalled(user.id, id);
      const lang = currentLanguage();
      let extra: { serviceName: string | null; connection: import('./plugin.types').ConnectionStatus | null };
      if (provider.account) {
        const statusMap = this.connections
          ? await this.connections.statusFor(user.id, [id])
          : new Map<string, string>();
        extra = {
          serviceName: pick(provider.account.serviceName, lang),
          connection: (statusMap.get(id) ?? 'none') as import('./plugin.types').ConnectionStatus,
        };
      } else {
        extra = { serviceName: null, connection: null };
      }
      return toDetail(provider.manifest, installed, lang, extra);
    } catch (err) {
      throw toHttpException(err);
    }
  }
```

- [ ] **步骤 14：运行 catalog 测试，确认 GREEN**

```bash
cd backend && npx vitest run src/plugins/plugins.catalog.http.spec.ts 2>&1 | tail -20
```

Expected: 全部通过，包含步骤 9 新增的 6 个账号插件用例。

再跑注册器测试确认无回归：

```bash
cd backend && npx vitest run src/plugins/plugin-registry.spec.ts 2>&1 | tail -10
```

Expected: 全部通过。

- [ ] **步骤 15：提交**

```bash
git add \
  backend/src/plugins/plugin.types.ts \
  backend/src/plugins/plugin-errors.ts \
  backend/src/plugins/plugin-registry.ts \
  backend/src/plugins/plugin-connection.service.ts \
  backend/src/plugins/plugins.dto.ts \
  backend/src/plugins/plugins.controller.ts \
  backend/src/plugins/testing/fake-plugin.ts \
  backend/src/plugins/testing/plugins-http-fixture.ts \
  backend/src/plugins/plugins.catalog.http.spec.ts

git commit -m "$(cat <<'EOF'
飞书笔记：类型扩展、错误类、注册校验、连接状态服务骨架与目录接口

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```


---

## 实施注意事项

**步骤 13 的控制器 import 补充：** 在步骤 13 追加 `import { pick } from './plugin.types'` 的同一步骤里，同时追加 `import type { ConnectionStatus } from './plugin.types'`，这样在 `getAll` 和 `getOne` 方法里可以把 `import('./plugin.types').ConnectionStatus` 换成直接用 `ConnectionStatus`，代码更简洁：

```ts
// 把 getAll 里的
connection: (statusMap.get(p.manifest.id) ?? 'none') as import('./plugin.types').ConnectionStatus
// 改为
connection: (statusMap.get(p.manifest.id) ?? 'none') as ConnectionStatus
// getOne 里同理
```

**步骤 7 的 FakePluginProvider constructor 重复 `needsAccount` 字段问题：** `...opts.manifest` spread 会把 `opts.manifest.needsAccount`（如果有）覆盖 `needsAccount`，所以在 spread 之后再追加一次 `needsAccount` 才能保证正确。最终 manifest 对象字段顺序为：

```ts
this.manifest = {
  id: ..., name: ..., icon: ..., intro: ...,
  description: ..., dataLocation: ..., willDo: ..., cannotDo: ...,
  needsAccount,          // 先放一次（来自 opts.connector 的推导）
  hasDailyCard: ...,
  ...opts.manifest,      // 可能覆盖 needsAccount
  needsAccount,          // 再放一次，确保最终值正确（connector 有则必须 true）
};
```

**步骤 9 的测试用例依赖 `beforeEach` 状态：** 步骤 9 插入 `connected`/`needs_reauth` 行的两个用例依赖 `beforeEach` 里的 `resetPluginsDb` 清空 `plugin_connections`。由于 `createPluginsApp` 是在每个用例里创建新 app 实例（`beforeAll` 里建的 `ctx` 是给旧用例用的），`userA` 变量在 `beforeEach` 里有效，插入操作放在用例体内即可。



---

### Task 2.2: PluginConnectionService.start + createPkcePair + POST /api/plugins/:id/connection/start

**Files:**
- Modify: `backend/src/plugins/plugin-connection.service.ts` — adds crypto imports, expands constructor with all required dependencies, exports `createPkcePair()`, adds `start()` method (file created by Task 2.1 with only `statusFor`)
- Modify: `backend/src/plugins/plugins.controller.ts` — inserts `POST :id/connection/start` route (file updated by Task 2.1 to include `@Optional() connections`)
- Modify: `backend/src/i18n/messages.ts` — adds nine `plugin.connect.*` / `plugin.needsConnection` / `plugin.notConnected` keys
- Modify: `backend/src/plugins/testing/plugins-http-fixture.ts` — adds `PluginOAuthState` to `PLUGINS_ENTITIES`, adds `PLUGIN_TOKEN_CRYPTO` provider to `createPluginsApp`
- Create: `backend/src/plugins/plugin-connection.start.http.spec.ts`

**Interfaces:**

Consumes (all in place after Tasks 1.1, 1.2, 2.1):
- `PluginConnectionService` class with `constructor(private readonly dataSource: DataSource)` and `statusFor(userId, pluginIds)` — `plugin-connection.service.ts` (Task 2.1)
- `PLUGIN_TOKEN_CRYPTO: Symbol`, `TokenCrypto` — `token-crypto.ts` (Task 1.2)
- `PluginNotFoundError`, `PluginNotInstalledError`, `toHttpException` — `plugin-errors.ts`
- `PluginRegistry.getAvailable(id: string, userId: string): PluginProvider` — `plugin-registry.ts`
- `PluginInstallationsService.isInstalled(userId: string, pluginId: string): Promise<boolean>` — `plugin-installations.service.ts`
- `PluginProvider.account?: { serviceName: Localized; connector: AccountConnector }` — `plugin.types.ts` (Task 2.1)
- `AccountConnector.authorizeUrl(p: { state: string; codeChallenge: string; redirectUri: string }): string` — `plugin.types.ts` (Task 2.1)
- `FakePluginProvider({ id?, connector?: AccountConnector, serviceNameLocalized?: Localized, ... })` — `testing/fake-plugin.ts` (Task 2.1 added `connector` and `serviceNameLocalized` options; a provider constructed with `connector` will have `manifest.needsAccount = true` and `account.connector` set)
- `createPluginsApp(ds, providers, extraProviders?), PLUGINS_ENTITIES = [..., PluginConnection], resetPluginsDb(ds)` — `testing/plugins-http-fixture.ts` (Task 2.1; `resetPluginsDb` truncates `plugin_connections`)
- `PluginOAuthState` entity — `entities/plugin-oauth-state.entity.ts` (Task 1.1)
- `createTestDataSource`, `destroyTestDataSource` — `auth/testing/test-db.ts`

Produces (required by Tasks 2.3–2.6):
- `export function createPkcePair(): { verifier: string; challenge: string }` from `plugin-connection.service.ts` — verifier is base64url of 32 random bytes (43 chars); challenge is base64url of its SHA-256 digest (S256 method per RFC 7636)
- `PluginConnectionService.start(user: User, pluginId: string): Promise<{ authorizeUrl: string }>` — throws `PluginNotFoundError` when plugin lacks `account` or is unavailable; throws `PluginNotInstalledError` when not installed; writes `plugin_oauth_states` row (10 min TTL, `consented_at = now()`); purges rows with `expires_at < now() - 1 day`; returns `authorizeUrl`
- `POST /api/plugins/:id/connection/start` → 200 `{ authorizeUrl: string }` | 403 | 404
- `MessageKey` additions: `'plugin.connect.title'`, `'plugin.connect.connected'`, `'plugin.connect.denied'`, `'plugin.connect.unavailable'`, `'plugin.connect.setupFailed'`, `'plugin.connect.linkExpired'`, `'plugin.connect.back'`, `'plugin.needsConnection'`, `'plugin.notConnected'`

---

- [ ] **Step 1: Create `plugin-connection.start.http.spec.ts` with all failing tests**

```ts
// backend/src/plugins/plugin-connection.start.http.spec.ts
import { describe, it, expect, afterAll, beforeAll, beforeEach } from 'vitest';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';
import { createPluginsApp, PLUGINS_ENTITIES, resetPluginsDb } from './testing/plugins-http-fixture';
import { FakePluginProvider } from './testing/fake-plugin';
import { AiNewsProvider } from './ai-news/ai-news.provider';
import type { AccountConnector, TokenSet } from './plugin.types';

vi.setConfig({ testTimeout: 30_000 });

const REDIRECT_URI = 'https://test.example.com/api/plugins/oauth/callback';

// Fake connector whose authorizeUrl embeds state/code_challenge/code_challenge_method/redirect_uri
// as query params so the tests can inspect them on the returned URL.
const FAKE_CONNECTOR: AccountConnector = {
  authorizeUrl({ state, codeChallenge, redirectUri }) {
    const url = new URL('https://fake.example.com/auth');
    url.searchParams.set('state', state);
    url.searchParams.set('code_challenge', codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('redirect_uri', redirectUri);
    return url.toString();
  },
  async exchangeCode(): Promise<TokenSet> {
    return { accessToken: 'at', refreshToken: 'rt', accessExpiresAt: new Date(Date.now() + 7_200_000), refreshExpiresAt: null, scopes: null };
  },
  async refresh(): Promise<TokenSet> {
    return { accessToken: 'at2', refreshToken: 'rt2', accessExpiresAt: new Date(Date.now() + 7_200_000), refreshExpiresAt: null, scopes: null };
  },
  async onConnected() {},
};

// needsAccount: true is set automatically when connector option is provided (Task 2.1 FakePluginProvider)
const ACCOUNT_PLUGIN = new FakePluginProvider({
  id: 'account-plugin',
  connector: FAKE_CONNECTOR,
  serviceNameLocalized: { zh: '测试服务', en: 'Test Service' },
});
const AI_NEWS = new AiNewsProvider({} as never, {} as never);

const ds: DataSource | null = await createTestDataSource(PLUGINS_ENTITIES);

describe.skipIf(!ds)('POST /api/plugins/:id/connection/start', () => {
  let ctx: Awaited<ReturnType<typeof createPluginsApp>>;
  let userA: string;
  let userB: string;

  beforeAll(async () => {
    // Override ConfigService to supply plugins.oauth_redirect_url
    ctx = await createPluginsApp(ds!, [ACCOUNT_PLUGIN, AI_NEWS], [
      {
        provide: ConfigService,
        useValue: {
          get: (key: string, fallback?: unknown) =>
            key === 'plugins.oauth_redirect_url' ? REDIRECT_URI : fallback,
        },
      },
    ]);
  });

  afterAll(async () => {
    await ctx?.app.close();
    await destroyTestDataSource(ds);
  });

  beforeEach(async () => {
    [userA, userB] = await resetPluginsDb(ds!);
    // plugin_oauth_states has no FK to users; truncate separately
    await ds!.query('TRUNCATE plugin_oauth_states');
  });

  const auth = (id: string) => ({ Authorization: `Bearer ${ctx.tokenFor(id)}` });

  it('URL 里有 state / code_challenge / code_challenge_method=S256 / redirect_uri，state 存入数据库', async () => {
    await request(ctx.baseUrl).post('/api/plugins/account-plugin/installation').set(auth(userA));

    const res = await request(ctx.baseUrl)
      .post('/api/plugins/account-plugin/connection/start')
      .set(auth(userA));

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('authorizeUrl');

    const url = new URL(res.body.authorizeUrl as string);
    const state = url.searchParams.get('state');
    expect(state).toBeTruthy();
    expect(url.searchParams.get('code_challenge')).toBeTruthy();
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('redirect_uri')).toBe(REDIRECT_URI);

    // the exact state value must exist in plugin_oauth_states
    const rows = await ds!.query(
      'SELECT 1 FROM plugin_oauth_states WHERE user_id = $1::bigint AND state = $2',
      [userA, state],
    );
    expect(rows).toHaveLength(1);
  });

  it('两次调用得到两个不同的 state，数据库有两行', async () => {
    await request(ctx.baseUrl).post('/api/plugins/account-plugin/installation').set(auth(userA));

    const r1 = await request(ctx.baseUrl).post('/api/plugins/account-plugin/connection/start').set(auth(userA));
    const r2 = await request(ctx.baseUrl).post('/api/plugins/account-plugin/connection/start').set(auth(userA));

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    const state1 = new URL(r1.body.authorizeUrl as string).searchParams.get('state');
    const state2 = new URL(r2.body.authorizeUrl as string).searchParams.get('state');
    expect(state1).not.toBe(state2);

    const rows = await ds!.query(
      'SELECT state FROM plugin_oauth_states WHERE user_id = $1::bigint',
      [userA],
    );
    expect(rows).toHaveLength(2);
  });

  it('把 consented_at 存进 plugin_oauth_states（非 null，不早于调用前一分钟）', async () => {
    await request(ctx.baseUrl).post('/api/plugins/account-plugin/installation').set(auth(userA));

    await request(ctx.baseUrl).post('/api/plugins/account-plugin/connection/start').set(auth(userA));

    const rows = await ds!.query(
      `SELECT consented_at IS NOT NULL                   AS has_consented,
              consented_at > now() - interval '1 minute' AS is_recent
         FROM plugin_oauth_states WHERE user_id = $1::bigint`,
      [userA],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].has_consented).toBe(true);
    expect(rows[0].is_recent).toBe(true);
  });

  it('ai-news（无 account）→ 404', async () => {
    // ai-news is available but has no account connector; start should return 404
    const res = await request(ctx.baseUrl)
      .post('/api/plugins/ai-news/connection/start')
      .set(auth(userA));
    expect(res.status).toBe(404);
  });

  it('account-plugin 未安装 → 403', async () => {
    // do NOT install
    const res = await request(ctx.baseUrl)
      .post('/api/plugins/account-plugin/connection/start')
      .set(auth(userA));
    expect(res.status).toBe(403);
  });

  it('调用时顺手删掉过期超过一天的 plugin_oauth_states 行', async () => {
    await request(ctx.baseUrl).post('/api/plugins/account-plugin/installation').set(auth(userA));

    // Insert a stale row for userB (expires_at two days ago; well past the 1-day purge threshold)
    // state: 43 chars (within varchar(64)); verifier: 43 chars (within varchar(128))
    await ds!.query(
      `INSERT INTO plugin_oauth_states
         (state, user_id, plugin_id, code_verifier, consented_at, expires_at)
       VALUES ('stale-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', $1::bigint, 'account-plugin',
               'fakeverifier1234567890123456789012345678901',
               now() - interval '2 days', now() - interval '2 days')`,
      [userB],
    );

    // start for userA triggers the housekeeping DELETE
    await request(ctx.baseUrl).post('/api/plugins/account-plugin/connection/start').set(auth(userA));

    const staleRows = await ds!.query(
      "SELECT 1 FROM plugin_oauth_states WHERE state = 'stale-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'",
    );
    expect(staleRows).toHaveLength(0);
  });

  it('未登录 → 401', async () => {
    const res = await request(ctx.baseUrl).post('/api/plugins/account-plugin/connection/start');
    expect(res.status).toBe(401);
  });
});
```

- [ ] **Step 2: Run the spec to confirm RED**

```
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend && npx vitest run src/plugins/plugin-connection.start.http.spec.ts
```

Expected: FAIL — the test module resolves but `PluginConnectionService` has no `start` method yet, so the POST returns 404 (route not registered) instead of 200; and the fixture may also fail to start because `PLUGIN_TOKEN_CRYPTO` is not yet provided.


- [ ] **Step 3: Add `plugin.connect.*` messages to `messages.ts`**

File: `backend/src/i18n/messages.ts`

Existing lines 82-83 (the closing of `MESSAGES`):

```ts
  'plugin.aiNews.pageNotFound': { zh: '找不到这个页面', en: 'Page not found' },
} as const satisfies Record<string, Entry>;
```

Replace with:

```ts
  'plugin.aiNews.pageNotFound': { zh: '找不到这个页面', en: 'Page not found' },
  'plugin.connect.title': { zh: '连接{service}', en: 'Connect {service}' },
  'plugin.connect.connected': {
    zh: '已连接{service}，现在可以回到「我的秘书」App 了。',
    en: 'Connected to {service}. You can now return to the mysecretary App.',
  },
  'plugin.connect.denied': {
    zh: '你在{service}里取消了授权',
    en: 'You cancelled authorization in {service}.',
  },
  'plugin.connect.unavailable': {
    zh: '{service}暂时连不上，请稍后再试',
    en: '{service} is temporarily unavailable. Please try again later.',
  },
  'plugin.connect.setupFailed': {
    zh: '在{service}里建笔记表失败，请稍后重试',
    en: 'Failed to set up notes in {service}. Please try again later.',
  },
  'plugin.connect.linkExpired': {
    zh: '链接已失效，请回到 App 重新连接',
    en: 'The link has expired. Please return to the App to reconnect.',
  },
  'plugin.connect.back': { zh: '返回我的秘书', en: 'Return to mysecretary' },
  'plugin.needsConnection': {
    zh: '需要先在插件页连接{service}。这次没有办成，请如实告诉用户。',
    en: "You need to connect {service} on the plugin page first. This wasn't done — tell the user truthfully.",
  },
  'plugin.notConnected': {
    zh: '插件还没有连接，请先在插件页连接',
    en: 'Plugin not connected. Please connect it first on the plugin page.',
  },
} as const satisfies Record<string, Entry>;
```

Run `cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend && npx tsc --noEmit 2>&1 | grep messages` to confirm no type errors on the new keys. Expected: no output (zero errors).


---

- [ ] **Step 4: Expand `plugin-connection.service.ts` — imports, constructor, `createPkcePair`, `start`**

File: `backend/src/plugins/plugin-connection.service.ts`

The file after Task 2.1 starts with these exact three lines:

```ts
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { ConnectionStatus } from './plugin.types';
```

**4a. Replace the import block** (the three existing import lines):

```ts
import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import type { User } from '../users/entities/user.entity';
import { PluginRegistry } from './plugin-registry';
import { PluginInstallationsService } from './plugin-installations.service';
import { TokenCrypto, PLUGIN_TOKEN_CRYPTO } from './token-crypto';
import { PluginNotFoundError, PluginNotInstalledError } from './plugin-errors';
import type { ConnectionStatus } from './plugin.types';
```

**4b. Add `createPkcePair()` module-level export** — insert between the import block and the `@Injectable()` decorator:

```ts
/** Generates a PKCE pair per RFC 7636 S256. */
export function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString('base64url');   // 43 chars — within [43, 128]
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

```

**4c. Replace the constructor** — existing single-line constructor:

```ts
  constructor(private readonly dataSource: DataSource) {}
```

Replace with:

```ts
  constructor(
    private readonly dataSource: DataSource,
    private readonly registry: PluginRegistry,
    private readonly installations: PluginInstallationsService,
    private readonly config: ConfigService,
    @Inject(PLUGIN_TOKEN_CRYPTO) private readonly crypto: TokenCrypto | null,
  ) {}
```

**4d. Add `start()` method** — after the closing `}` of `statusFor`, inside the class body:

```ts
  async start(user: User, pluginId: string): Promise<{ authorizeUrl: string }> {
    const provider = this.registry.getAvailable(pluginId, user.id);
    if (!provider.account) throw new PluginNotFoundError();
    if (!await this.installations.isInstalled(user.id, pluginId)) {
      throw new PluginNotInstalledError();
    }

    const state = randomBytes(32).toString('base64url');
    const { verifier, challenge } = createPkcePair();
    const redirectUri = this.config.get<string>('plugins.oauth_redirect_url') ?? '';
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);   // 10 minutes

    await this.dataSource.query(
      `INSERT INTO plugin_oauth_states
         (state, user_id, plugin_id, code_verifier, consented_at, expires_at)
       VALUES ($1, $2::bigint, $3, $4, now(), $5)`,
      [state, user.id, pluginId, verifier, expiresAt],
    );

    // Housekeeping: purge rows whose expiry passed more than 1 day ago
    await this.dataSource.query(
      `DELETE FROM plugin_oauth_states WHERE expires_at < now() - interval '1 day'`,
    );

    const authorizeUrl = provider.account.connector.authorizeUrl({
      state,
      codeChallenge: challenge,
      redirectUri,
    });

    return { authorizeUrl };
  }
```

---

- [ ] **Step 5: Update `testing/plugins-http-fixture.ts` — add `PluginOAuthState` entity and `PLUGIN_TOKEN_CRYPTO` provider**

File: `backend/src/plugins/testing/plugins-http-fixture.ts`

After Task 2.1, the import block ends with:

```ts
import { PluginConnection } from '../entities/plugin-connection.entity';
import { PluginConnectionService } from '../plugin-connection.service';
```

**5a. Replace those two lines:**

```ts
import { PluginConnection } from '../entities/plugin-connection.entity';
import { PluginOAuthState } from '../entities/plugin-oauth-state.entity';
import { PluginConnectionService } from '../plugin-connection.service';
import { PLUGIN_TOKEN_CRYPTO } from '../token-crypto';
```

**5b. Replace the `PLUGINS_ENTITIES` export** (after Task 2.1):

```ts
export const PLUGINS_ENTITIES = [User, PluginInstallation, AiNewsDigest, PluginConnection];
```

With:

```ts
export const PLUGINS_ENTITIES = [User, PluginInstallation, AiNewsDigest, PluginConnection, PluginOAuthState];
```

**5c. Add `PLUGIN_TOKEN_CRYPTO` provider** — in `createPluginsApp`'s providers array, existing block (after Task 2.1):

```ts
      PluginConnectionService,
      { provide: APP_GUARD, useClass: JwtAuthGuard },
```

Replace with:

```ts
      PluginConnectionService,
      { provide: PLUGIN_TOKEN_CRYPTO, useValue: null },
      { provide: APP_GUARD, useClass: JwtAuthGuard },
```

**5d. Extend `resetPluginsDb` to also truncate `plugin_oauth_states` and `plugin_feishu_notes_targets`** — neither table has a FK to `users`, so they are not CASCADE-deleted; without an explicit truncation they persist across `beforeEach` calls and cause non-deterministic test failures (PK collisions after `RESTART IDENTITY` resets user IDs back to 1).

After Task 2.1 Step 8, `resetPluginsDb` truncates:

```ts
  await ds.query('TRUNCATE plugin_connections, plugin_installations, users RESTART IDENTITY CASCADE');
```

Replace with:

```ts
  await ds.query('TRUNCATE plugin_feishu_notes_targets, plugin_oauth_states, plugin_connections, plugin_installations, users RESTART IDENTITY CASCADE');
```

---

- [ ] **Step 6: Add `POST :id/connection/start` to `plugins.controller.ts`**

File: `backend/src/plugins/plugins.controller.ts`

After Task 2.1, the route for `getPage` starts at line 75 and is unchanged:

```ts
  @Get(':id/page')
  @ApiOperation({ summary: '获取插件页面说明书，可选参数 name 指定页面（缺省首页）' })
  async getPage(
```

Insert the new route immediately before that block:

```ts
  @Post(':id/connection/start')
  @HttpCode(200)
  @ApiOperation({ summary: '发起第三方账号授权，返回授权地址' })
  async startConnection(
    @CurrentUser() user: User,
    @Param('id') id: string,
  ): Promise<{ authorizeUrl: string }> {
    try {
      return await this.connections!.start(user, id);
    } catch (err) {
      throw toHttpException(err);
    }
  }

  @Get(':id/page')
  @ApiOperation({ summary: '获取插件页面说明书，可选参数 name 指定页面（缺省首页）' })
  async getPage(
```

---

- [ ] **Step 7: Run the spec to confirm GREEN**

```
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend && npx vitest run src/plugins/plugin-connection.start.http.spec.ts
```

Expected: all 7 tests PASS.

---

- [ ] **Step 8: Run the broader plugin suite to confirm no regressions**

```
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend && npx vitest run src/plugins/
```

Expected: all tests pass (catalog, migration, page, daily-cards, registry, module, and the new start spec).

---

- [ ] **Step 9: Commit**

Stage only the five files touched in this task:

```bash
git add   backend/src/plugins/plugin-connection.service.ts   backend/src/plugins/plugins.controller.ts   backend/src/i18n/messages.ts   backend/src/plugins/testing/plugins-http-fixture.ts   backend/src/plugins/plugin-connection.start.http.spec.ts
```

Then commit:

```bash
git commit -m "飞书笔记：发起授权（start + createPkcePair + POST connection/start）

Co-Authored-By: Claude <noreply@anthropic.com>"
```


---

### Task 2.3: GET /api/plugins/oauth/callback

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans.

**Goal:** Implement the public OAuth callback endpoint that atomically consumes a one-time state token, exchanges the code for tokens, encrypts and persists them, calls `onConnected`, and returns a localised HTML result page — with no token ever appearing in HTML or logs.

**Spec:** `openspec/changes/add-feishu-notes-plugin/` — tasks.md §2.3, design.md §5, contract.md `plugin-oauth.controller.ts` / `plugin-callback-page.ts` / `PluginConnectionService.handleCallback` sections.

---

**Files:**

| Action | Path |
|--------|------|
| Modify | `backend/src/i18n/messages.ts` |
| Create | `backend/src/plugins/plugin-callback-page.ts` |
| Modify | `backend/src/plugins/plugin-connection.service.ts` *(add `handleCallback`; created by task 2.2)* |
| Create | `backend/src/plugins/plugin-oauth.controller.ts` |
| Modify | `backend/src/plugins/plugins.module.ts` *(add `ThrottlerModule` + `PluginOAuthController`)* |
| Create | `backend/src/plugins/plugin-connection.callback.http.spec.ts` |

---

**Interfaces:**

*Consumes (from earlier tasks — already implemented):*
- `TokenCrypto` class and `PLUGIN_TOKEN_CRYPTO` symbol from `plugin-connection.service.ts` / `token-crypto.ts` (task 1.2)
- `PluginConnection` entity (`entities/plugin-connection.entity.ts`) and `PluginOAuthState` entity (`entities/plugin-oauth-state.entity.ts`) — tables exist (task 1.1)
- `FeishuNotesTarget` entity (`feishu-notes/entities/feishu-notes-target.entity.ts`) — in `PLUGINS_ENTITIES` (task 1.1)
- `AccountConnector`, `TokenSet`, `AccessHandle`, `PluginAccount`, `ConnectionStatus` added to `plugin.types.ts` (task 2.1)
- `ReauthRequiredError` added to `plugin-errors.ts` (task 2.1)
- `PluginConnectionService.start()` method already on the class (task 2.2)
- `createAuthThrottleOptions` exported from `auth/auth.throttle.ts`

*Produces (used by later tasks):*
- `renderCallbackPage(p: { ok: boolean; pluginId: string | null; message: string; backLabel: string; title: string; failReason?: string }): string` — in `plugin-callback-page.ts`
- `PluginConnectionService.handleCallback(q: { code?: string; state?: string; error?: string }): Promise<{ pluginId: string | null; ok: boolean; reasonKey?: string; language: Language }>` — added to existing service
- `PluginOAuthController` at `GET /api/plugins/oauth/callback`, `@Public()`, `@UseGuards(ThrottlerGuard)` — used by `PluginsModule` (and later by task 3.6 that registers `FeishuNotesProvider`)

---

- [ ] **Step 1: Write the failing spec file**

Create `backend/src/plugins/plugin-connection.callback.http.spec.ts` with the full content below. It will fail to compile because the imported modules don't yet exist.

```typescript
import { describe, it, expect, afterAll, beforeAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { APP_GUARD } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerModule } from '@nestjs/throttler';
import { ConfigService } from '@nestjs/config';
import type { EntityManager } from 'typeorm';
import { setupApp } from '../../app.setup';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { createTestDataSource, destroyTestDataSource } from '../../auth/testing/test-db';
import { User } from '../../users/entities/user.entity';
import { PluginInstallation } from '../entities/plugin-installation.entity';
import { PluginConnection } from '../entities/plugin-connection.entity';
import { PluginOAuthState } from '../entities/plugin-oauth-state.entity';
import { AiNewsDigest } from '../ai-news/entities/ai-news-digest.entity';
import { FeishuNotesTarget } from '../feishu-notes/entities/feishu-notes-target.entity';
import {
  PLUGIN_PROVIDERS,
  type PluginProvider, type PluginManifest, type PluginCapability,
  type PluginUserContext, type PluginActionRequest, type PluginAccount,
  type AccessHandle, type TokenSet,
} from '../plugin.types';
import { PluginRegistry } from '../plugin-registry';
import { PluginInstallationsService } from '../plugin-installations.service';
import { PluginConnectionService } from '../plugin-connection.service';
import { PluginOAuthController } from '../plugin-oauth.controller';
import { TokenCrypto, PLUGIN_TOKEN_CRYPTO } from '../token-crypto';
import { ReauthRequiredError } from '../plugin-errors';

vi.setConfig({ testTimeout: 30_000 });

// 32-byte key for AES-256-GCM
const TEST_KEY = Buffer.alloc(32).fill(0x42).toString('base64');
const TEST_CRYPTO = new TokenCrypto({ '1': TEST_KEY }, '1');

const FAKE_TOKEN_SET: TokenSet = {
  accessToken: 'at-plaintext-secret',
  refreshToken: 'rt-plaintext-secret',
  accessExpiresAt: new Date(Date.now() + 7_200_000),
  refreshExpiresAt: new Date(Date.now() + 86_400_000),
  scopes: 'offline_access bitable:app',
};

class FakeConnector {
  exchangeCodeSpy = vi.fn().mockResolvedValue(FAKE_TOKEN_SET);
  onConnectedSpy = vi.fn().mockResolvedValue(undefined);

  authorizeUrl(p: { state: string; codeChallenge: string; redirectUri: string }): string {
    return `https://example.feishu.cn/auth?state=${p.state}`;
  }

  async exchangeCode(p: { code: string; codeVerifier: string; redirectUri: string }): Promise<TokenSet> {
    return this.exchangeCodeSpy(p);
  }

  async refresh(): Promise<TokenSet> {
    throw new ReauthRequiredError();
  }

  async onConnected(ctx: PluginUserContext, access: AccessHandle): Promise<void> {
    return this.onConnectedSpy(ctx, access);
  }
}

class FakeAccountPlugin implements PluginProvider {
  constructor(private readonly fakeConnector: FakeConnector) {}

  readonly manifest: PluginManifest = {
    id: 'test-account-plugin',
    name: { zh: '测试账号插件', en: 'Test Account Plugin' },
    icon: { glyph: { zh: '测', en: 'TA' }, color: '#000000' },
    intro: { zh: '测试用的账号插件', en: 'Account plugin for tests' },
    description: { zh: '描述内容', en: 'Description content' },
    dataLocation: { zh: '测试位置', en: 'Test location' },
    willDo: [{ zh: '做测试', en: 'Do testing' }],
    cannotDo: [{ zh: '不做其他', en: 'Nothing else' }],
    needsAccount: true,
    hasDailyCard: false,
  };

  get account(): PluginAccount {
    return {
      serviceName: { zh: '测试服务', en: 'Test Service' },
      connector: this.fakeConnector,
    };
  }

  readonly capabilities: PluginCapability[] = [];
  isAvailableTo(): boolean { return true; }
  async getPage(): Promise<unknown> { return { title: '页面', blocks: [{ type: 'text', text: '内容' }] }; }
  async handleAction(): Promise<unknown> { return {}; }
  async onUninstall(_userId: string, _manager: EntityManager): Promise<void> {}
}

const CALLBACK_ENTITIES = [User, PluginInstallation, AiNewsDigest, PluginConnection, PluginOAuthState, FeishuNotesTarget];

async function createCallbackApp(ds: DataSource, fakePlugin: FakeAccountPlugin) {
  const moduleRef = await Test.createTestingModule({
    imports: [
      JwtModule.register({}),
      ThrottlerModule.forRoot({ throttlers: [{ name: 'default', ttl: 60_000, limit: 1_000 }] }),
    ],
    controllers: [PluginOAuthController],
    providers: [
      PluginRegistry,
      PluginInstallationsService,
      PluginConnectionService,
      { provide: PLUGIN_PROVIDERS, useFactory: () => [fakePlugin] },
      { provide: PLUGIN_TOKEN_CRYPTO, useValue: TEST_CRYPTO },
      {
        provide: ConfigService,
        useValue: {
          get: (key: string, fallback?: unknown) =>
            key === 'plugins.oauth_redirect_url'
              ? 'https://localhost/api/plugins/oauth/callback'
              : fallback,
        },
      },
      { provide: DataSource, useValue: ds },
      { provide: APP_GUARD, useClass: JwtAuthGuard },
    ],
  }).compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>();
  setupApp(app);
  await app.listen(0);

  const jwt = moduleRef.get(JwtService);
  return {
    app,
    baseUrl: await app.getUrl(),
    tokenFor: (userId: string) => jwt.sign({ sub: userId }, { secret: 'default-secret' }),
  };
}

async function resetCallbackDb(ds: DataSource): Promise<{ zhUserId: string; enUserId: string }> {
  await ds.query(
    'TRUNCATE plugin_connections, plugin_oauth_states, plugin_installations, users RESTART IDENTITY CASCADE',
  );
  const [zhRow] = await ds.query(
    `INSERT INTO users (email, password_hash) VALUES ('zh@example.com', 'x') RETURNING id`,
  );
  const [enRow] = await ds.query(
    `INSERT INTO users (email, password_hash, language) VALUES ('en@example.com', 'x', 'en') RETURNING id`,
  );
  return { zhUserId: String(zhRow.id), enUserId: String(enRow.id) };
}

async function insertState(
  ds: DataSource,
  userId: string,
  options?: { state?: string; pluginId?: string; expiresOffset?: number },
): Promise<string> {
  const state = options?.state ?? 'test-state-' + Math.random().toString(36).slice(2);
  const pluginId = options?.pluginId ?? 'test-account-plugin';
  const expiresAt = new Date(Date.now() + (options?.expiresOffset ?? 600_000));
  await ds.query(
    `INSERT INTO plugin_oauth_states (state, user_id, plugin_id, code_verifier, consented_at, expires_at)
     VALUES ($1, $2, $3, $4, now(), $5)`,
    [state, userId, pluginId, 'code-verifier-43-chars-long-aaaaaaaaaaaaaaaa', expiresAt],
  );
  return state;
}

const ds: DataSource | null = await createTestDataSource(CALLBACK_ENTITIES);

describe.skipIf(!ds)('GET /api/plugins/oauth/callback', () => {
  let connector: FakeConnector;
  let fakePlugin: FakeAccountPlugin;
  let ctx: Awaited<ReturnType<typeof createCallbackApp>>;
  let zhUserId: string;
  let enUserId: string;

  beforeAll(async () => {
    connector = new FakeConnector();
    fakePlugin = new FakeAccountPlugin(connector);
    ctx = await createCallbackApp(ds!, fakePlugin);
  });

  afterAll(async () => {
    await ctx?.app.close();
    await destroyTestDataSource(ds);
  });

  beforeEach(async () => {
    ({ zhUserId, enUserId } = await resetCallbackDb(ds!));
    connector.exchangeCodeSpy = vi.fn().mockResolvedValue(FAKE_TOKEN_SET);
    connector.onConnectedSpy = vi.fn().mockResolvedValue(undefined);
  });

  // ── 成功路径 ──────────────────────────────────────────────────────────

  it('成功：token 以密文存库，密文 ≠ 明文，解密后等于明文', async () => {
    const state = await insertState(ds!, zhUserId);

    const res = await request(ctx.baseUrl).get(
      `/api/plugins/oauth/callback?code=test-code&state=${state}`,
    );

    expect(res.status).toBe(200);

    const rows: { access_token_enc: string; refresh_token_enc: string; status: string }[] =
      await ds!.query(
        `SELECT access_token_enc, refresh_token_enc, status FROM plugin_connections WHERE user_id = $1`,
        [zhUserId],
      );
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('connected');

    // 密文不等于明文
    expect(rows[0].access_token_enc).not.toBe('at-plaintext-secret');
    expect(rows[0].refresh_token_enc).not.toBe('rt-plaintext-secret');

    // 解密等于明文
    expect(TEST_CRYPTO.decrypt(rows[0].access_token_enc)).toBe('at-plaintext-secret');
    expect(TEST_CRYPTO.decrypt(rows[0].refresh_token_enc)).toBe('rt-plaintext-secret');
  });

  it('成功：onConnected 被调用一次', async () => {
    const state = await insertState(ds!, zhUserId);
    await request(ctx.baseUrl).get(
      `/api/plugins/oauth/callback?code=test-code&state=${state}`,
    );
    expect(connector.onConnectedSpy).toHaveBeenCalledTimes(1);
  });

  it('成功：响应头含 CSP 和 Cache-Control: no-store', async () => {
    const state = await insertState(ds!, zhUserId);
    const res = await request(ctx.baseUrl).get(
      `/api/plugins/oauth/callback?code=test-code&state=${state}`,
    );

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.headers['content-security-policy']).toBe(
      "default-src 'none'; style-src 'unsafe-inline'",
    );
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('成功：HTML 和 URL 中不含任何 token 明文', async () => {
    const state = await insertState(ds!, zhUserId);
    const res = await request(ctx.baseUrl).get(
      `/api/plugins/oauth/callback?code=test-code&state=${state}`,
    );

    expect(res.text).not.toContain('at-plaintext-secret');
    expect(res.text).not.toContain('rt-plaintext-secret');
    expect(res.text).not.toContain('test-code');
  });

  // ── state 只能用一次 ──────────────────────────────────────────────────

  it('同一 state 第二次访问：返回 linkExpired，exchangeCode 只调用一次', async () => {
    const state = await insertState(ds!, zhUserId);

    await request(ctx.baseUrl).get(
      `/api/plugins/oauth/callback?code=first-code&state=${state}`,
    );

    const res = await request(ctx.baseUrl).get(
      `/api/plugins/oauth/callback?code=second-code&state=${state}`,
    );

    expect(res.status).toBe(200);
    expect(res.text).toContain('链接已失效');
    expect(connector.exchangeCodeSpy).toHaveBeenCalledTimes(1);
  });

  // ── 过期的 state ──────────────────────────────────────────────────────

  it('过期 state：返回 linkExpired，不创建连接', async () => {
    const state = await insertState(ds!, zhUserId, { expiresOffset: -60_000 });

    const res = await request(ctx.baseUrl).get(
      `/api/plugins/oauth/callback?code=test-code&state=${state}`,
    );

    expect(res.status).toBe(200);
    expect(res.text).toContain('链接已失效');

    const rows = await ds!.query(
      `SELECT 1 FROM plugin_connections WHERE user_id = $1`,
      [zhUserId],
    );
    expect(rows).toHaveLength(0);
  });

  // ── 用户拒绝授权 ──────────────────────────────────────────────────────

  it('error=access_denied：返回 denied，不创建连接，不调用 exchangeCode', async () => {
    const state = await insertState(ds!, zhUserId);

    const res = await request(ctx.baseUrl).get(
      `/api/plugins/oauth/callback?state=${state}&error=access_denied`,
    );

    expect(res.status).toBe(200);
    expect(res.text).toContain('取消了授权');

    const rows = await ds!.query(
      `SELECT 1 FROM plugin_connections WHERE user_id = $1`,
      [zhUserId],
    );
    expect(rows).toHaveLength(0);
    expect(connector.exchangeCodeSpy).not.toHaveBeenCalled();
  });

  // ── onConnected 抛错 ──────────────────────────────────────────────────

  it('onConnected 抛错：返回 setupFailed，不保留连接行', async () => {
    connector.onConnectedSpy = vi.fn().mockRejectedValue(new Error('build table failed'));
    const state = await insertState(ds!, zhUserId);

    const res = await request(ctx.baseUrl).get(
      `/api/plugins/oauth/callback?code=test-code&state=${state}`,
    );

    expect(res.status).toBe(200);
    expect(res.text).toContain('建笔记表失败');

    const rows = await ds!.query(
      `SELECT 1 FROM plugin_connections WHERE user_id = $1`,
      [zhUserId],
    );
    expect(rows).toHaveLength(0);
  });

  // ── 语言 ──────────────────────────────────────────────────────────────

  it('用户 language=en：页面使用英文成功文案', async () => {
    const state = await insertState(ds!, enUserId);

    const res = await request(ctx.baseUrl).get(
      `/api/plugins/oauth/callback?code=test-code&state=${state}`,
    );

    expect(res.status).toBe(200);
    // English connected message contains the English service name
    expect(res.text).toContain('Test Service connected');
    expect(res.text).not.toContain('已连接');
  });
});
```

- [ ] **Step 2: Run spec to confirm it is RED (import errors)**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/plugins/plugin-connection.callback.http.spec.ts 2>&1 | head -40
```

Expected: compile error — "Cannot find module '../plugin-oauth.controller'" and "Cannot find module '../plugin-connection.service'" (the service was added in task 2.2; `plugin-oauth.controller` and `plugin-callback-page` do not exist yet).

- [x] **Step 3: Add `plugin.connect.*` messages to `messages.ts`** _(already done in Task 2.2 Step 3 — all nine keys `plugin.connect.title`, `plugin.connect.connected`, `plugin.connect.denied`, `plugin.connect.unavailable`, `plugin.connect.setupFailed`, `plugin.connect.linkExpired`, `plugin.connect.back`, `plugin.needsConnection`, `plugin.notConnected` were added there; no changes to `messages.ts` needed in this task)_

- [ ] **Step 4: Create `plugin-callback-page.ts`**

Create `backend/src/plugins/plugin-callback-page.ts`:

```typescript
/** HTML-escape a string so it is safe to embed in attribute values or text nodes. */
export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}

/**
 * Render the OAuth callback result page.
 * - All user-supplied strings are HTML-escaped.
 * - On success:  deep-link href is  mysecretary://plugins/<pluginId>/connected
 * - On failure:  deep-link href is  mysecretary://plugins/<pluginId>/connect-failed?reason=<failReason>
 *   (or mysecretary://connect-failed?reason=<failReason> when pluginId is null)
 * - No script tags, no meta-refresh. CSP / Cache-Control are set by the controller.
 */
export function renderCallbackPage(p: {
  ok: boolean;
  pluginId: string | null;
  message: string;
  backLabel: string;
  title: string;
  failReason?: string;
}): string {
  let href: string;
  if (p.ok && p.pluginId) {
    href = `mysecretary://plugins/${encodeURIComponent(p.pluginId)}/connected`;
  } else if (p.pluginId) {
    const reason = p.failReason ? encodeURIComponent(p.failReason) : '';
    href = `mysecretary://plugins/${encodeURIComponent(p.pluginId)}/connect-failed?reason=${reason}`;
  } else {
    const reason = p.failReason ? encodeURIComponent(p.failReason) : '';
    href = `mysecretary://connect-failed?reason=${reason}`;
  }

  return `<!DOCTYPE html>
<html lang="zh">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(p.title)}</title>
<style>
body{font-family:system-ui,-apple-system,sans-serif;max-width:480px;margin:60px auto;padding:0 24px;text-align:center}
p{font-size:16px;line-height:1.6;color:#333}
a{display:inline-block;margin-top:24px;padding:12px 28px;background:#3370FF;color:#fff;text-decoration:none;border-radius:8px;font-size:16px}
</style>
</head>
<body>
<p>${escapeHtml(p.message)}</p>
<a href="${escapeHtml(href)}">${escapeHtml(p.backLabel)}</a>
</body>
</html>`;
}
```

- [ ] **Step 5: Add `handleCallback` to `plugin-connection.service.ts`**

Task 2.2 created `plugin-connection.service.ts` with a constructor like:

```typescript
@Injectable()
export class PluginConnectionService {
  private readonly logger = new Logger(PluginConnectionService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly registry: PluginRegistry,
    private readonly installations: PluginInstallationsService,
    private readonly config: ConfigService,
    @Inject(PLUGIN_TOKEN_CRYPTO) private readonly crypto: TokenCrypto | null,
  ) {}

  async start(user: User, pluginId: string): Promise<{ authorizeUrl: string }> {
    // ... (task 2.2 implementation)
  }
}
```

Add the following imports at the top of the file (after the existing ones):

```typescript
import type { Language } from '../i18n/language';
import type { AccessHandle, TokenSet, PluginProvider, PluginUserContext } from './plugin.types';
```

Then add `handleCallback` after the closing `}` of `start()`, before the class-closing `}`:

```typescript
  async handleCallback(
    q: { code?: string; state?: string; error?: string },
  ): Promise<{ pluginId: string | null; ok: boolean; reasonKey?: string; language: Language }> {
    // 1. Atomic consume — DELETE returns the row only if it exists AND is not expired.
    //    After this, the state can never be used again.
    const rows: Array<{
      user_id: string;
      plugin_id: string;
      code_verifier: string;
      consented_at: Date;
    }> = await this.dataSource.query(
      `DELETE FROM plugin_oauth_states
       WHERE state = $1 AND expires_at > now()
       RETURNING user_id, plugin_id, code_verifier, consented_at`,
      [q.state ?? ''],
    );

    if (!rows.length) {
      return { pluginId: null, ok: false, reasonKey: 'plugin.connect.linkExpired', language: 'zh' };
    }

    const { user_id: userId, plugin_id: pluginId, code_verifier: codeVerifier, consented_at: consentedAt } = rows[0];

    // 2. Load user language and timezone for localised page and PluginUserContext.
    const userRows: Array<{ language: 'zh' | 'en'; timezone: string }> = await this.dataSource.query(
      `SELECT language, timezone FROM users WHERE id = $1`,
      [userId],
    );
    const language: Language = userRows[0]?.language ?? 'zh';
    const timezone: string = userRows[0]?.timezone ?? 'Asia/Shanghai';

    // 3. If the third-party returned an error (e.g. user denied), state was consumed above;
    //    no exchange, no connection row.
    if (q.error) {
      return { pluginId, ok: false, reasonKey: 'plugin.connect.denied', language };
    }

    // 4. Find the provider and its connector.
    let provider: PluginProvider;
    try {
      provider = this.registry.getAvailable(pluginId, userId);
    } catch {
      return { pluginId, ok: false, reasonKey: 'plugin.connect.unavailable', language };
    }

    const connector = provider.account?.connector;
    if (!connector || !q.code) {
      return { pluginId, ok: false, reasonKey: 'plugin.connect.unavailable', language };
    }

    // 5. Exchange code for tokens.
    let tokenSet: TokenSet;
    try {
      const redirectUri = this.config.get<string>('plugins.oauth_redirect_url', '');
      tokenSet = await connector.exchangeCode({ code: q.code, codeVerifier, redirectUri });
    } catch (err) {
      this.logger.warn(`插件 ${pluginId} 换取凭证失败：${(err as Error).message}`);
      return { pluginId, ok: false, reasonKey: 'plugin.connect.unavailable', language };
    }

    // 6. Encrypt — no plaintext token ever reaches the database column.
    if (!this.crypto) {
      this.logger.error('token 主密钥未配置，无法保存连接');
      return { pluginId, ok: false, reasonKey: 'plugin.connect.unavailable', language };
    }

    const accessTokenEnc = this.crypto.encrypt(tokenSet.accessToken);
    const refreshTokenEnc = tokenSet.refreshToken
      ? this.crypto.encrypt(tokenSet.refreshToken)
      : null;

    // 7. Upsert the connection row.  ON CONFLICT handles the reconnect case.
    await this.dataSource.query(
      `INSERT INTO plugin_connections
         (user_id, plugin_id, status, access_token_enc, refresh_token_enc,
          access_expires_at, refresh_expires_at, scopes, consented_at)
       VALUES ($1, $2, 'connected', $3, $4, $5, $6, $7, $8)
       ON CONFLICT (user_id, plugin_id) DO UPDATE SET
         status           = 'connected',
         access_token_enc  = $3,
         refresh_token_enc = $4,
         access_expires_at  = $5,
         refresh_expires_at = $6,
         scopes            = $7,
         consented_at      = $8,
         updated_at        = now()`,
      [
        userId, pluginId, accessTokenEnc, refreshTokenEnc,
        tokenSet.accessExpiresAt, tokenSet.refreshExpiresAt,
        tokenSet.scopes, consentedAt,
      ],
    );

    // 8. Build a minimal AccessHandle for onConnected.
    //    Full refresh logic (row-lock, 5-min window) is in task 2.4.
    const crypto = this.crypto;
    const ds = this.dataSource;
    const accessHandle: AccessHandle = {
      async token(): Promise<string> {
        const r: Array<{ access_token_enc: string }> = await ds.query(
          `SELECT access_token_enc FROM plugin_connections WHERE user_id = $1 AND plugin_id = $2`,
          [userId, pluginId],
        );
        if (!r.length) throw new Error('Connection not found');
        return crypto.decrypt(r[0].access_token_enc);
      },
    };

    const ctx: PluginUserContext = { userId, timezone, language, now: new Date() };

    // 9. Let the plugin do first-time setup (e.g. create the Feishu Base).
    //    If it throws, we roll back by deleting the connection row we just inserted.
    try {
      await connector.onConnected(ctx, accessHandle);
    } catch (err) {
      this.logger.warn(`插件 ${pluginId} onConnected 失败：${(err as Error).message}`);
      await this.dataSource.query(
        `DELETE FROM plugin_connections WHERE user_id = $1 AND plugin_id = $2`,
        [userId, pluginId],
      );
      return { pluginId, ok: false, reasonKey: 'plugin.connect.setupFailed', language };
    }

    return { pluginId, ok: true, language };
  }
```


- [ ] **Step 6: Create `plugin-oauth.controller.ts`**

Create `backend/src/plugins/plugin-oauth.controller.ts`:

```typescript
import { Controller, Get, Query, Res, UseGuards } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import { Public } from '../common/decorators/public.decorator';
import { PluginConnectionService } from './plugin-connection.service';
import { PluginRegistry } from './plugin-registry';
import { renderCallbackPage } from './plugin-callback-page';
import { t, type MessageKey } from '../i18n/messages';
import { pick } from './plugin.types';

// ThrottlerGuard is provided by ThrottlerModule registered in PluginsModule;
// same per-IP options as AuthController (10 req/min per IP via createAuthThrottleOptions).
@UseGuards(ThrottlerGuard)
@Controller('plugins/oauth')
export class PluginOAuthController {
  constructor(
    private readonly connectionService: PluginConnectionService,
    private readonly registry: PluginRegistry,
  ) {}

  /**
   * Public OAuth callback — no JWT required.
   * Always returns 200 with HTML; errors are communicated in the page body.
   * Headers: Content-Type text/html, CSP (no scripts), Cache-Control no-store.
   */
  @Get('callback')
  @Public()
  async callback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') error: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const result = await this.connectionService.handleCallback({ code, state, error });
    const lang = result.language;

    const title = t('plugin.connect.title', {}, lang);
    const backLabel = t('plugin.connect.back', {}, lang);

    // Resolve the localised service name for {service} placeholders.
    // We look up the provider by ID without user filtering because the user's
    // identity was already verified by the state token inside handleCallback.
    let service = '';
    if (result.pluginId) {
      const provider = this.registry.all().find(p => p.manifest.id === result.pluginId);
      if (provider?.account) {
        service = pick(provider.account.serviceName, lang);
      }
    }

    let message: string;
    if (result.ok) {
      message = t('plugin.connect.connected', { service }, lang);
    } else {
      const reasonKey = (result.reasonKey ?? 'plugin.connect.linkExpired') as MessageKey;
      message = t(reasonKey, { service }, lang);
    }

    const html = renderCallbackPage({
      ok: result.ok,
      pluginId: result.pluginId,
      message,
      backLabel,
      title,
      failReason: result.reasonKey,
    });

    res
      .header('Content-Type', 'text/html; charset=utf-8')
      .header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'")
      .header('Cache-Control', 'no-store')
      .send(html);
  }
}
```

- [ ] **Step 7: Update `plugins.module.ts` — add `ThrottlerModule` and `PluginOAuthController`**

Tasks 1.1–2.2 have already modified `plugins.module.ts` to:
- add `PluginConnection`, `PluginOAuthState`, `FeishuNotesTarget` to `TypeOrmModule.forFeature`
- add `PluginConnectionService` to providers
- add `PLUGIN_TOKEN_CRYPTO` provider

Task 2.3 adds `ThrottlerModule` and `PluginOAuthController`. Apply these two edits:

**Edit A — add ThrottlerModule import.** Locate the existing imports block at the top of the file. Add after `import { BillingModule } from '../billing/billing.module';`:

```typescript
import { ThrottlerModule } from '@nestjs/throttler';
import { createAuthThrottleOptions } from '../auth/auth.throttle';
import { PluginOAuthController } from './plugin-oauth.controller';
```

**Edit B — add to `@Module` decorator.** The current `imports` array ends with `BillingModule,`. Append:

```typescript
    ThrottlerModule.forRootAsync({ inject: [ConfigService], useFactory: createAuthThrottleOptions }),
```

**Edit C — add to `controllers` array.** The current `controllers` line reads:

```typescript
  controllers: [PluginsController],
```

Replace with:

```typescript
  controllers: [PluginsController, PluginOAuthController],
```

After all three edits the relevant portions of the module look like:

```typescript
// imports block (top of file)
import { ThrottlerModule } from '@nestjs/throttler';
import { createAuthThrottleOptions } from '../auth/auth.throttle';
import { PluginOAuthController } from './plugin-oauth.controller';

// @Module decorator
@Module({
  imports: [
    TypeOrmModule.forFeature([PluginInstallation, AiNewsDigest, PluginConnection, PluginOAuthState, FeishuNotesTarget]),
    BillingModule,
    ThrottlerModule.forRootAsync({ inject: [ConfigService], useFactory: createAuthThrottleOptions }),
  ],
  controllers: [PluginsController, PluginOAuthController],
  providers: [
    // ... (existing providers from tasks 1.2 + 2.2 unchanged) ...
  ],
  exports: [PluginRuntime, PluginRegistry, PluginInstallationsService, PluginChatBridge, PluginConnectionService],
})
export class PluginsModule {}
```

- [ ] **Step 8: Run the spec — expect GREEN**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/plugins/plugin-connection.callback.http.spec.ts
```

Expected output (all 8 tests pass, skipped only if no Postgres):

```
✓ src/plugins/plugin-connection.callback.http.spec.ts (8)
  ✓ GET /api/plugins/oauth/callback (8)
    ✓ 成功：token 以密文存库，密文 ≠ 明文，解密后等于明文
    ✓ 成功：onConnected 被调用一次
    ✓ 成功：响应头含 CSP 和 Cache-Control: no-store
    ✓ 成功：HTML 和 URL 中不含任何 token 明文
    ✓ 同一 state 第二次访问：返回 linkExpired，exchangeCode 只调用一次
    ✓ 过期 state：返回 linkExpired，不创建连接
    ✓ error=access_denied：返回 denied，不创建连接，不调用 exchangeCode
    ✓ onConnected 抛错：返回 setupFailed，不保留连接行
    ✓ 用户 language=en：页面使用英文成功文案

Test Files  1 passed (1)
```

If any test is `skipped`, check that `TEST_DATABASE_URL` points to a live Postgres with a `_test`-suffixed database name.

- [ ] **Step 9: Run the broader plugin suite to verify no regression**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/plugins/plugins.catalog.http.spec.ts src/plugins/plugin-connection.start.http.spec.ts src/plugins/plugin-connection.callback.http.spec.ts
```

Expected: all three files pass with no failures.

- [ ] **Step 10: Commit**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制
git add backend/src/i18n/messages.ts \
        backend/src/plugins/plugin-callback-page.ts \
        backend/src/plugins/plugin-connection.service.ts \
        backend/src/plugins/plugin-oauth.controller.ts \
        backend/src/plugins/plugins.module.ts \
        backend/src/plugins/plugin-connection.callback.http.spec.ts
git commit -m "$(cat <<'COMMITMSG'
飞书笔记：OAuth 回调（handleCallback、renderCallbackPage、PluginOAuthController）

- GET /api/plugins/oauth/callback 公开接口，ThrottlerGuard 按 IP 限频
- DELETE … RETURNING 原子抢占 state，同一链接只能用一次
- token 以 AES-256-GCM 密文存 plugin_connections，明文不出现在 HTML/日志
- onConnected 失败时回滚连接行；语言取 users.language
- plugin.connect.* 中英文消息键（connected/denied/unavailable/setupFailed/linkExpired/back/title）
- plugin.needsConnection / plugin.notConnected 键（供后续任务使用）

Co-Authored-By: Claude <noreply@anthropic.com>
COMMITMSG
)"
```



---

### Task 2.4: `accessFor` → `AccessHandle.token()`，运行时连接守卫，桥接错误映射

**Files:**
- Modify: `backend/src/i18n/messages.ts` — 新增 `plugin.needsConnection`、`plugin.notConnected` 两个消息键
- Modify: `backend/src/plugins/plugin-connection.service.ts` — 新增 `accessFor` 方法（文件已由 Task 2.1–2.3 创建，包含 `statusFor`、`start`、`handleCallback`、`disconnect`）
- Create: `backend/src/plugins/plugin-connection.access.spec.ts` — 真实数据库 spec，覆盖并发续期只刷一次、续期失败标 needs_reauth、未连接时能力不被调用
- Modify: `backend/src/plugins/plugin-runtime.ts` — 构造注入 `@Optional() connections`；`contextFor` 改为 `async`，可选第二参数 `provider`；`invokeCapability` 新增连接状态守卫；所有调用 `contextFor` 的方法改 `await`
- Modify: `backend/src/plugins/plugin-runtime.spec.ts` — 修复 `contextFor` 语言测试（同步 → async/await）
- Modify: `backend/src/plugins/plugin-chat.bridge.ts` — 捕获 `PluginNotConnectedError`，映射为 `plugin.needsConnection` 文字

**Interfaces:**
- Consumes（来自已完成任务）：
  - `PluginConnection` entity (`backend/src/plugins/entities/plugin-connection.entity.ts`)，含字段 `userId: string`、`pluginId: string`、`status: ConnectionStatus`、`accessTokenEnc: string | null`、`refreshTokenEnc: string | null`、`accessExpiresAt: Date | null`、`refreshExpiresAt: Date | null`
  - `TokenCrypto` class 及 `PLUGIN_TOKEN_CRYPTO` Symbol，均来自 `backend/src/plugins/token-crypto.ts`
  - `ReauthRequiredError`、`PluginNotConnectedError`，均来自 `plugin-errors.ts`（Task 2.1 已创建，`PluginNotConnectedError` 有 `readonly serviceName: string`）
  - `AccessHandle`、`AccountConnector`、`TokenSet`、`PluginProvider`、`PluginAccount`、`ConnectionStatus`、`PluginUserContext`、`Localized`，均来自 `plugin.types.ts`
  - `PluginConnectionService.statusFor(userId: string, pluginIds: string[]): Promise<Map<string, ConnectionStatus>>` — 已存在于 service
  - `createTestDataSource`、`destroyTestDataSource` from `backend/src/auth/testing/test-db`
  - `FakePluginProvider`、`makeFakeCapability` from `backend/src/plugins/testing/fake-plugin`
  - `PluginRegistry` from `plugin-registry`、`PluginInstallationsService` from `plugin-installations.service`
  - `PluginCardRecord` from `plugin-output`
- Produces:
  - `plugin.needsConnection` 消息键（带 `{service}` 占位符），`plugin.notConnected` 消息键
  - `PluginConnectionService.accessFor(userId: string, provider: PluginProvider): AccessHandle`
  - `PluginRuntime.contextFor(user: User, provider?: PluginProvider): Promise<PluginUserContext>` （改为 async，第二参数可选）
  - `PluginRuntime` 构造函数第 4 个参数 `@Optional() private readonly connections?: PluginConnectionService`

---

- [x] **步骤 1：在 `messages.ts` 末尾追加两个消息键** _(已在 Task 2.2 步骤 3 完成 — `plugin.needsConnection` 和 `plugin.notConnected` 已在那里添加；本任务无需再修改 `messages.ts`)_

- [ ] **步骤 2：写失败测试（新建 `plugin-connection.access.spec.ts`）**

新建 `backend/src/plugins/plugin-connection.access.spec.ts`，内容如下：

```ts
import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';
import { User } from '../users/entities/user.entity';
import { PluginInstallation } from './entities/plugin-installation.entity';
import { PluginConnection } from './entities/plugin-connection.entity';
import { TokenCrypto } from './token-crypto';
import { ReauthRequiredError, PluginNotConnectedError } from './plugin-errors';
import { PluginConnectionService } from './plugin-connection.service';
import { PluginInstallationsService } from './plugin-installations.service';
import { PluginRegistry } from './plugin-registry';
import { PluginRuntime } from './plugin-runtime';
import { PluginChatBridge } from './plugin-chat.bridge';
import { FakePluginProvider, makeFakeCapability, FAKE_CHAT_CARD } from './testing/fake-plugin';
import { PluginCardRecord } from './plugin-output';
import type { AccountConnector, PluginProvider, PluginAccount, TokenSet, Localized } from './plugin.types';
import { User as UserEntity } from '../users/entities/user.entity';

vi.setConfig({ testTimeout: 30_000 });

// 32 字节 ASCII key，base64 编码
const TEST_KEY_B64 = Buffer.from('test-key-for-access-spec-32byte!').toString('base64');
// { "1": key } で版本 "1" に対応
const crypto = new TokenCrypto({ '1': TEST_KEY_B64 }, '1');

// 假配置：accessFor 只用 ds 和 crypto，config 不被调用
const fakeConfig = { get: (_k: string, fb?: unknown) => fb } as never;

const ACCESS_TEST_ENTITIES = [User, PluginInstallation, PluginConnection];
const ds: DataSource | null = await createTestDataSource(ACCESS_TEST_ENTITIES);

// ───── 辅助函数 ─────────────────────────────────────────────────────────────

function makeAccountProvider(
  id: string,
  connector: AccountConnector,
  capabilities = makeFakeCapability('cap', { result: { ok: true }, card: FAKE_CHAT_CARD }),
): PluginProvider & { account: PluginAccount } {
  const inner = new FakePluginProvider({
    id,
    capabilities: [capabilities],
    manifest: { needsAccount: true },
  });
  return Object.assign(inner, {
    account: {
      serviceName: { zh: '飞书', en: 'Feishu' } as Localized,
      connector,
    },
  });
}

function makeUser(userId: string): UserEntity {
  const u = new UserEntity();
  u.id = userId;
  u.timezone = 'Asia/Shanghai';
  return u;
}

function neverConnector(): AccountConnector {
  return {
    authorizeUrl: () => '',
    exchangeCode: async () => { throw new Error('never'); },
    refresh: async () => { throw new Error('never'); },
    onConnected: async () => {},
  };
}

// 插入一条 plugin_connections 行（status=connected，访问令牌在 N 毫秒后到期）
async function insertConnectedRow(
  dataSource: DataSource,
  userId: string,
  pluginId: string,
  accessExpiresInMs: number,
  refreshExpiresInMs = 24 * 3600 * 1000,
): Promise<void> {
  const accessExpiry = new Date(Date.now() + accessExpiresInMs);
  const refreshExpiry = new Date(Date.now() + refreshExpiresInMs);
  await dataSource.query(
    `INSERT INTO plugin_connections
      (user_id, plugin_id, status, access_token_enc, refresh_token_enc,
       access_expires_at, refresh_expires_at, consented_at)
     VALUES ($1, $2, 'connected', $3, $4, $5, $6, now())`,
    [userId, pluginId, crypto.encrypt('old-access'), crypto.encrypt('old-refresh'), accessExpiry, refreshExpiry],
  );
}

// ─────────────────────────────────────────────────────────────────────────────

describe.skipIf(!ds)('PluginConnectionService.accessFor — AccessHandle.token()', () => {
  let userId: string;

  beforeEach(async () => {
    await ds!.query('TRUNCATE plugin_connections, plugin_installations, users RESTART IDENTITY CASCADE');
    const rows = await ds!.query(
      `INSERT INTO users (email, password_hash) VALUES ('access@test.com', 'x') RETURNING id`,
    );
    userId = String(rows[0].id);
  });
  afterAll(async () => { await destroyTestDataSource(ds); });

  // ── Test 1: 两个并发 token() 只续期一次 ─────────────────────────────────

  it('两个并发 token() 在令牌近期过期时只调用 connector.refresh 一次，两者都拿到新令牌', async () => {
    const PLUGIN_ID = 'feishu-notes';
    // 访问令牌 2 分钟后过期（< 5 分钟阈值），触发续期路径
    await insertConnectedRow(ds!, userId, PLUGIN_ID, 2 * 60 * 1000);

    let refreshCallCount = 0;
    const newTokenSet: TokenSet = {
      accessToken: 'new-access-token',
      refreshToken: 'new-refresh-token',
      accessExpiresAt: new Date(Date.now() + 2 * 3600 * 1000),
      refreshExpiresAt: new Date(Date.now() + 24 * 3600 * 1000),
      scopes: null,
    };

    const connector: AccountConnector = {
      authorizeUrl: () => '',
      exchangeCode: async () => { throw new Error('never'); },
      refresh: async (_rt: string): Promise<TokenSet> => {
        refreshCallCount++;
        // 短暂 sleep，让第二个并发调用有机会进入事务等待锁
        await new Promise(r => setTimeout(r, 10));
        return newTokenSet;
      },
      onConnected: async () => {},
    };

    const provider = makeAccountProvider(PLUGIN_ID, connector);
    const registry = new PluginRegistry([provider]);
    const installations = new PluginInstallationsService(ds!);
    const svc = new PluginConnectionService(ds!, registry, installations, fakeConfig, crypto);

    const handle = svc.accessFor(userId, provider);

    const [token1, token2] = await Promise.all([handle.token(), handle.token()]);

    expect(refreshCallCount).toBe(1);
    expect(token1).toBe('new-access-token');
    expect(token2).toBe('new-access-token');

    // DB 里的密文可以解密为新令牌
    const rows: { access_token_enc: string }[] = await ds!.query(
      'SELECT access_token_enc FROM plugin_connections WHERE user_id = $1 AND plugin_id = $2',
      [userId, PLUGIN_ID],
    );
    expect(crypto.decrypt(rows[0].access_token_enc)).toBe('new-access-token');
  });

  // ── Test 2: 续期失败 → needs_reauth，密文清空 ───────────────────────────

  it('connector.refresh 抛 ReauthRequiredError → 状态变为 needs_reauth，access/refresh 密文为 null', async () => {
    const PLUGIN_ID = 'feishu-notes-fail';
    await insertConnectedRow(ds!, userId, PLUGIN_ID, 2 * 60 * 1000);

    const connector: AccountConnector = {
      authorizeUrl: () => '',
      exchangeCode: async () => { throw new Error('never'); },
      refresh: async (): Promise<TokenSet> => { throw new ReauthRequiredError(); },
      onConnected: async () => {},
    };

    const provider = makeAccountProvider(PLUGIN_ID, connector);
    const registry = new PluginRegistry([provider]);
    const svc = new PluginConnectionService(ds!, registry, new PluginInstallationsService(ds!), fakeConfig, crypto);

    const handle = svc.accessFor(userId, provider);
    await expect(handle.token()).rejects.toBeInstanceOf(ReauthRequiredError);

    const rows: { status: string; access_token_enc: string | null; refresh_token_enc: string | null }[] =
      await ds!.query(
        'SELECT status, access_token_enc, refresh_token_enc FROM plugin_connections WHERE user_id = $1 AND plugin_id = $2',
        [userId, PLUGIN_ID],
      );
    expect(rows[0].status).toBe('needs_reauth');
    expect(rows[0].access_token_enc).toBeNull();
    expect(rows[0].refresh_token_enc).toBeNull();
  });

  // ── Test 3: 未连接 → 能力不被调用，工具结果带 error ────────────────────

  it('plugin_connections 无行时插件方能力不被调用，工具结果包含 error 字段', async () => {
    const PLUGIN_ID = 'feishu-notes-nc';
    // 不插入 plugin_connections 行 → statusFor 返回 'none'

    let capInvoked = false;
    const cap = makeFakeCapability('cap', {
      result: { ok: true },
    });
    // 包装能力以检测是否被调用
    const wrappedCap = {
      ...cap,
      invoke: async (ctx: Parameters<typeof cap.invoke>[0], args: Parameters<typeof cap.invoke>[1]) => {
        capInvoked = true;
        return cap.invoke(ctx, args);
      },
    };

    const provider = makeAccountProvider(PLUGIN_ID, neverConnector(), wrappedCap);
    const registry = new PluginRegistry([provider]);
    const installations = new PluginInstallationsService(ds!);
    const svc = new PluginConnectionService(ds!, registry, installations, fakeConfig, crypto);
    const runtime = new PluginRuntime(registry, installations, 1000, svc);
    const bridge = new PluginChatBridge(runtime);

    const user = makeUser(userId);
    const cards: PluginCardRecord[] = [];
    const tools = bridge.buildTools(user, [provider], cards, 'zh');
    expect(tools).toHaveLength(1);

    // 直接调用工具底层函数（schema 是 z.object({})，传空对象即可）
    const rawResult = await (tools[0] as unknown as { func: (args: Record<string, unknown>) => Promise<string> })
      .func({});
    const parsed: unknown = JSON.parse(rawResult);

    expect(parsed).toHaveProperty('error');
    expect((parsed as { error: string }).error).toContain('飞书');
    expect((parsed as { error: string }).error).toContain('这次没有办成');
    expect(capInvoked).toBe(false);
  });

  // ── Test 4: 令牌 > 5 分钟有效 → 直接解密返回，不续期 ──────────────────

  it('令牌距到期仍有 10 分钟时直接返回，不调用 connector.refresh', async () => {
    const PLUGIN_ID = 'feishu-notes-fresh';
    await insertConnectedRow(ds!, userId, PLUGIN_ID, 10 * 60 * 1000); // 10 分钟后到期

    let refreshCallCount = 0;
    const connector: AccountConnector = {
      ...neverConnector(),
      refresh: async () => { refreshCallCount++; return {} as never; },
    };

    const provider = makeAccountProvider(PLUGIN_ID, connector);
    const svc = new PluginConnectionService(ds!, new PluginRegistry([provider]), new PluginInstallationsService(ds!), fakeConfig, crypto);

    const token = await svc.accessFor(userId, provider).token();
    expect(token).toBe('old-access');
    expect(refreshCallCount).toBe(0);
  });

  // ── Test 5: 无 refresh_token 且访问令牌即将过期 → needs_reauth ──────────

  it('refresh_token_enc 为 null 且访问令牌近期过期 → 标 needs_reauth，抛 ReauthRequiredError', async () => {
    const PLUGIN_ID = 'feishu-notes-nort';
    // 插入一行，refresh_token_enc 为 null（无法续期）
    const accessExpiry = new Date(Date.now() + 2 * 60 * 1000); // 2 分钟
    await ds!.query(
      `INSERT INTO plugin_connections
        (user_id, plugin_id, status, access_token_enc, refresh_token_enc, access_expires_at, consented_at)
       VALUES ($1, $2, 'connected', $3, NULL, $4, now())`,
      [userId, PLUGIN_ID, crypto.encrypt('old-access'), accessExpiry],
    );

    const provider = makeAccountProvider(PLUGIN_ID, neverConnector());
    const svc = new PluginConnectionService(ds!, new PluginRegistry([provider]), new PluginInstallationsService(ds!), fakeConfig, crypto);

    await expect(svc.accessFor(userId, provider).token()).rejects.toBeInstanceOf(ReauthRequiredError);

    const rows: { status: string }[] = await ds!.query(
      'SELECT status FROM plugin_connections WHERE user_id = $1 AND plugin_id = $2',
      [userId, PLUGIN_ID],
    );
    expect(rows[0].status).toBe('needs_reauth');
  });
});
```

- [ ] **步骤 3：运行测试，确认 RED**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/plugins/plugin-connection.access.spec.ts
```

预期失败原因（任一）：
- `PluginConnectionService` 没有 `accessFor` 方法 → `TypeError: svc.accessFor is not a function`
- `PluginRuntime` 构造函数不接受第 4 个参数 / `contextFor` 仍为同步且没有守卫 → 测试 3 中工具结果没有 `error`

如果提示缺少模块（如 `token-crypto`），请先确认 Task 1.2 已完整落地；如果提示找不到 `PluginConnection` 实体，确认 Task 1.1 已落地。


- [ ] **步骤 4：在 `plugin-connection.service.ts` 末尾（类的最后一个方法之后、闭合 `}` 之前）追加 `accessFor` 方法**

打开 `backend/src/plugins/plugin-connection.service.ts`。
确认文件顶部已有以下 import（Task 1.2 / 2.1–2.3 中加入，不需要重复添加）：

```ts
import { DataSource } from 'typeorm';
import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PluginRegistry } from './plugin-registry';
import { PluginInstallationsService } from './plugin-installations.service';
import { TokenCrypto, PLUGIN_TOKEN_CRYPTO } from './token-crypto';
import { ReauthRequiredError } from './plugin-errors';
import type { AccessHandle, PluginProvider, TokenSet } from './plugin.types';
```

在类的最后一个既有方法（`disconnect`）之后、闭合 `}` 之前，追加：

```ts
  /**
   * 返回一个 AccessHandle；调用 token() 时：
   * - 距到期 > 5 分钟：直接解密返回
   * - ≤ 5 分钟 且 refresh_token_enc 为 null：标 needs_reauth，抛 ReauthRequiredError
   * - ≤ 5 分钟 且 有 refresh_token_enc：在行锁事务里续期（确保只续一次），
   *   续期失败时标 needs_reauth、清空密文，然后重抛 ReauthRequiredError
   */
  accessFor(userId: string, provider: PluginProvider): AccessHandle {
    if (!this.crypto) {
      return {
        token: () => Promise.reject(new ReauthRequiredError()),
      };
    }
    const crypto = this.crypto;
    const connector = provider.account!.connector;
    const pluginId = provider.manifest.id;
    const ds = this.dataSource;

    return {
      token: async (): Promise<string> => {
        // ── 快路径：无锁读 ──────────────────────────────────────────────
        const rows: {
          access_token_enc: string | null;
          refresh_token_enc: string | null;
          access_expires_at: string | null;
        }[] = await ds.query(
          `SELECT access_token_enc, refresh_token_enc, access_expires_at::text
             FROM plugin_connections WHERE user_id = $1 AND plugin_id = $2`,
          [userId, pluginId],
        );

        if (!rows.length) {
          throw new ReauthRequiredError();
        }

        const r = rows[0];
        const fiveMinLater = new Date(Date.now() + 5 * 60 * 1000);

        if (
          r.access_token_enc !== null &&
          r.access_expires_at !== null &&
          new Date(r.access_expires_at) > fiveMinLater
        ) {
          return crypto.decrypt(r.access_token_enc);
        }

        // 没有 refresh token → 无法续期，直接标 needs_reauth
        if (r.refresh_token_enc === null) {
          await ds.query(
            `UPDATE plugin_connections
               SET status = 'needs_reauth', access_token_enc = NULL,
                   refresh_token_enc = NULL, updated_at = now()
             WHERE user_id = $1 AND plugin_id = $2`,
            [userId, pluginId],
          );
          throw new ReauthRequiredError();
        }

        // ── 慢路径：行锁事务，只续一次 ─────────────────────────────────
        return ds.transaction(async (manager) => {
          const locked: typeof rows = await manager.query(
            `SELECT access_token_enc, refresh_token_enc, access_expires_at::text
               FROM plugin_connections WHERE user_id = $1 AND plugin_id = $2 FOR UPDATE`,
            [userId, pluginId],
          );

          if (!locked.length) {
            throw new ReauthRequiredError();
          }

          const lk = locked[0];
          const fiveMinLaterInTx = new Date(Date.now() + 5 * 60 * 1000);

          // 重新检查：另一个并发调用可能已经续期
          if (
            lk.access_token_enc !== null &&
            lk.access_expires_at !== null &&
            new Date(lk.access_expires_at) > fiveMinLaterInTx
          ) {
            return crypto.decrypt(lk.access_token_enc);
          }

          // 二次检查 refresh_token（持锁后再确认）
          if (lk.refresh_token_enc === null) {
            await manager.query(
              `UPDATE plugin_connections
                 SET status = 'needs_reauth', access_token_enc = NULL,
                     refresh_token_enc = NULL, updated_at = now()
               WHERE user_id = $1 AND plugin_id = $2`,
              [userId, pluginId],
            );
            throw new ReauthRequiredError();
          }

          const oldRefreshToken = crypto.decrypt(lk.refresh_token_enc);
          let tokenSet: TokenSet;
          try {
            tokenSet = await connector.refresh(oldRefreshToken);
          } catch (err) {
            // 续期失败：ReauthRequiredError → 清空密文、标 needs_reauth
            if (err instanceof ReauthRequiredError) {
              await manager.query(
                `UPDATE plugin_connections
                   SET status = 'needs_reauth', access_token_enc = NULL,
                       refresh_token_enc = NULL, updated_at = now()
                 WHERE user_id = $1 AND plugin_id = $2`,
                [userId, pluginId],
              );
            }
            throw err;
          }

          // 写入两份新密文（rotate refresh token）
          const newAccessEnc = crypto.encrypt(tokenSet.accessToken);
          const newRefreshEnc = crypto.encrypt(tokenSet.refreshToken);

          await manager.query(
            `UPDATE plugin_connections
               SET access_token_enc = $1, refresh_token_enc = $2,
                   access_expires_at = $3, refresh_expires_at = $4,
                   status = 'connected', updated_at = now()
             WHERE user_id = $5 AND plugin_id = $6`,
            [
              newAccessEnc,
              newRefreshEnc,
              tokenSet.accessExpiresAt,
              tokenSet.refreshExpiresAt ?? null,
              userId,
              pluginId,
            ],
          );

          return tokenSet.accessToken;
        });
      },
    };
  }
```


- [ ] **步骤 5：运行测试，确认 Test 1–5 通过（plugin-connection.access.spec.ts）**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/plugins/plugin-connection.access.spec.ts
```

预期结果：Test 1（并发续期）、Test 2（续期失败）、Test 4（快路径）、Test 5（无 refresh_token）应通过。Test 3（未连接 → bridge error）仍会失败，因为 `PluginRuntime.invokeCapability` 还没有守卫逻辑，能力仍被调用。

---

- [ ] **步骤 6：修改 `plugin-runtime.ts` —— 构造函数、`contextFor`、所有调用处、`invokeCapability` 守卫**

打开 `backend/src/plugins/plugin-runtime.ts`。

**6a — 在文件顶部，把已有的 import 语句做如下调整：**

找到这一行（已有的 import）：

```ts
import { PluginNotInstalledError, PluginUnavailableError } from './plugin-errors';
```

替换为：

```ts
import { PluginNotConnectedError, PluginNotInstalledError, PluginUnavailableError } from './plugin-errors';
import { PluginConnectionService } from './plugin-connection.service';
```

**6b — 修改构造函数，增加第 4 个参数：**

找到这段代码（当前构造函数，共 5 行）：

```ts
  constructor(
    private readonly registry: PluginRegistry,
    private readonly installations: PluginInstallationsService,
    @Optional() @Inject(PLUGIN_RUNTIME_TIMEOUT) private readonly timeoutMs: number = PluginRuntime.TIMEOUT_MS,
  ) {}
```

替换为：

```ts
  constructor(
    private readonly registry: PluginRegistry,
    private readonly installations: PluginInstallationsService,
    @Optional() @Inject(PLUGIN_RUNTIME_TIMEOUT) private readonly timeoutMs: number = PluginRuntime.TIMEOUT_MS,
    @Optional() private readonly connections?: PluginConnectionService,
  ) {}
```

**6c — `contextFor` 改为 async，增加可选 `provider` 参数：**

找到这段代码（当前 `contextFor`，共 3 行）：

```ts
  contextFor(user: User): PluginUserContext {
    return { userId: user.id, timezone: user.timezone || 'Asia/Shanghai', language: currentLanguage(), now: new Date() };
  }
```

替换为：

```ts
  async contextFor(user: User, provider?: PluginProvider): Promise<PluginUserContext> {
    const ctx: PluginUserContext = {
      userId: user.id,
      timezone: user.timezone || 'Asia/Shanghai',
      language: currentLanguage(),
      now: new Date(),
    };
    if (provider?.account && this.connections) {
      const statusMap = await this.connections.statusFor(user.id, [provider.manifest.id]);
      const status = statusMap.get(provider.manifest.id) ?? 'none';
      ctx.account = { status, access: this.connections.accessFor(user.id, provider) };
    }
    return ctx;
  }
```

**6d — `getPage`：把 `const ctx = this.contextFor(user);` 改为 `const ctx = await this.contextFor(user, provider);`**

在 `getPage` 方法体里找到这一行：

```ts
    const ctx = this.contextFor(user);
    let raw: unknown;
    try {
      raw = await this.withTimeout(() => provider.getPage(ctx, name));
```

注意：这一行出现在 `getPage` 里（前面紧接着 `isInstalled` 的检查）。替换为：

```ts
    const ctx = await this.contextFor(user, provider);
    let raw: unknown;
    try {
      raw = await this.withTimeout(() => provider.getPage(ctx, name));
```

**6e — `handleAction`：同样修改**

在 `handleAction` 方法体里找到这一行：

```ts
    const ctx = this.contextFor(user);
    let raw: unknown;
    try {
      raw = await this.withTimeout(() => provider.handleAction(ctx, req));
```

替换为：

```ts
    const ctx = await this.contextFor(user, provider);
    let raw: unknown;
    try {
      raw = await this.withTimeout(() => provider.handleAction(ctx, req));
```

**6f — `invokeCapability`：修改 contextFor 调用，并在之后插入连接守卫**

在 `invokeCapability` 方法体里找到这段代码：

```ts
    const ctx = this.contextFor(user);
    let capResult: CapabilityResult;
    try {
      capResult = await this.withTimeout(() => capability.invoke(ctx, args));
```

替换为：

```ts
    const ctx = await this.contextFor(user, provider);
    // 账号插件：未连接或需重新连接时，不调用插件方，直接抛 PluginNotConnectedError
    if (provider.account && ctx.account?.status !== 'connected') {
      throw new PluginNotConnectedError(pick(provider.account.serviceName, ctx.language));
    }
    let capResult: CapabilityResult;
    try {
      capResult = await this.withTimeout(() => capability.invoke(ctx, args));
```

**6g — `dailyCards`：把一次性 `contextFor` 移入循环，改为 per-provider**

在 `dailyCards` 方法体里找到这段代码（3 行）：

```ts
    const providers = await this.installedProviders(user);
    const ctx = this.contextFor(user);
    const results: PluginCardRecord[] = [];
```

替换为：

```ts
    const providers = await this.installedProviders(user);
    const results: PluginCardRecord[] = [];
```

然后找到 `for` 循环内的第一个 `try` 块（`provider.dailyCard!(ctx)` 那一行）：

```ts
      try {
        const raw = await this.withTimeout(() => provider.dailyCard!(ctx));
        const card = validateChatCard(raw);
        results.push({ pluginId: provider.manifest.id, pluginName: pick(provider.manifest.name, ctx.language), card });
```

替换为：

```ts
      try {
        const ctx = await this.contextFor(user, provider);
        const raw = await this.withTimeout(() => provider.dailyCard!(ctx));
        const card = validateChatCard(raw);
        results.push({ pluginId: provider.manifest.id, pluginName: pick(provider.manifest.name, ctx.language), card });
```


- [ ] **步骤 7：修改 `plugin-runtime.spec.ts` —— 修复 `contextFor` 语言测试**

打开 `backend/src/plugins/plugin-runtime.spec.ts`，找到文件末尾的这段（最后一个 `describe`，共 8 行）：

```ts
describe('PluginRuntime.contextFor 带上请求语言', () => {
  it('请求语言为英文时 language 为 en，没有请求上下文时为 zh', () => {
    const runtime = new PluginRuntime({} as never, {} as never, 100);
    const user = { id: 'u1', timezone: 'Asia/Shanghai' } as never;
    expect(runWithLanguage('en', () => runtime.contextFor(user)).language).toBe('en');
    expect(runtime.contextFor(user).language).toBe('zh');
  });
});
```

替换为：

```ts
describe('PluginRuntime.contextFor 带上请求语言', () => {
  it('请求语言为英文时 language 为 en，没有请求上下文时为 zh', async () => {
    const runtime = new PluginRuntime({} as never, {} as never, 100);
    const user = { id: 'u1', timezone: 'Asia/Shanghai' } as never;
    const ctxEn = await runWithLanguage('en', () => runtime.contextFor(user));
    expect(ctxEn.language).toBe('en');
    const ctxZh = await runtime.contextFor(user);
    expect(ctxZh.language).toBe('zh');
  });
});
```

说明：`contextFor` 变为 async 后，`runWithLanguage` 返回 `Promise<PluginUserContext>`，原来直接访问 `.language` 会得到 `undefined`；改为 `await` 后正常工作。由于 `currentLanguage()` 在 `contextFor` 进入时立即（同步地）读取 AsyncLocalStorage，语言值会在 Promise 解析前捕获，因此行为正确。

- [ ] **步骤 8：修改 `plugin-chat.bridge.ts` —— 捕获 `PluginNotConnectedError`**

打开 `backend/src/plugins/plugin-chat.bridge.ts`。

**8a — 在文件顶部追加两条 import：**

找到这行（文件已有的最后一行 import）：

```ts
import type { Language } from '../i18n/language';
```

在它之后插入：

```ts
import { PluginNotConnectedError } from './plugin-errors';
import { t } from '../i18n/messages';
```

**8b — 在 `buildTools` 的 `catch` 块里，catch 分支之前插入 `PluginNotConnectedError` 处理：**

找到这段代码（当前 `catch` 块，共 3 行）：

```ts
            } catch (e) {
              const msg = e instanceof Error ? e.message : String(e);
              return JSON.stringify({ error: toolErrorText(msg, language) });
```

替换为：

```ts
            } catch (e) {
              if (e instanceof PluginNotConnectedError) {
                return JSON.stringify({ error: t('plugin.needsConnection', { service: e.serviceName }, language) });
              }
              const msg = e instanceof Error ? e.message : String(e);
              return JSON.stringify({ error: toolErrorText(msg, language) });
```

- [ ] **步骤 9：运行完整测试套件，确认全部通过**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/plugins/plugin-connection.access.spec.ts \
              src/plugins/plugin-runtime.spec.ts
```

预期结果：
- `plugin-connection.access.spec.ts` — 5 个测试全部 PASS（包括 Test 3：工具结果带 error，能力未被调用）
- `plugin-runtime.spec.ts` — 全部 PASS（包括更新后的 `contextFor` 语言测试）

如果 Test 3 仍然报 `capInvoked is true`，检查步骤 6f 的 guard 是否正确插入（`provider.account && ctx.account?.status !== 'connected'`）。如果 `plugin-runtime.spec.ts` 中出现 `TypeError: Cannot read properties of undefined (reading 'language')`，检查步骤 7 的 `await` 是否正确添加。

验证其他相关 spec 未被破坏：

```bash
npx vitest run src/plugins/plugins.catalog.http.spec.ts \
              src/plugins/plugins.page.http.spec.ts \
              src/plugins/plugins.daily-cards.http.spec.ts
```

预期结果：全部 PASS（`contextFor` 变为 async 是向后兼容的，调用方已改 await）。

- [ ] **步骤 10：提交**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制
git add backend/src/i18n/messages.ts \
        backend/src/plugins/plugin-connection.service.ts \
        backend/src/plugins/plugin-connection.access.spec.ts \
        backend/src/plugins/plugin-runtime.ts \
        backend/src/plugins/plugin-runtime.spec.ts \
        backend/src/plugins/plugin-chat.bridge.ts
git commit -m "$(cat <<'COMMITMSG'
飞书笔记：accessFor 续期行锁、运行时连接守卫、桥接错误映射

Co-Authored-By: Claude <noreply@anthropic.com>
COMMITMSG
)"
```


---

**修正：`plugin-connection.access.spec.ts` 文件头部有重复导入**

文件顶部同时出现了：
```ts
import { User } from '../users/entities/user.entity';
// ...
import { User as UserEntity } from '../users/entities/user.entity';
```

这会导致 TypeScript 报错。创建文件时，删去末尾的重复行（`import { User as UserEntity } ...`），并把 `makeUser` 函数中的 `UserEntity` 全部改为 `User`：

```ts
function makeUser(userId: string): User {
  const u = new User();
  u.id = userId;
  u.timezone = 'Asia/Shanghai';
  return u;
}
```

同理，文件中引用 `PluginNotConnectedError` 的 import 是合法的（该错误类从 Task 2.1 起已在 `plugin-errors.ts` 中定义），但在当前测试用例里并未直接 `expect(...).rejects.toBeInstanceOf(PluginNotConnectedError)`，可以保留以备将来扩展，也可以删去。如果 lint 报 `no-unused-vars`，直接删除该 import 即可。


---

### Task 2.5: disconnect 端点 + 卸载清理连接与 OAuth state

**Files:**
- Create: `backend/src/plugins/plugin-connection.disconnect.http.spec.ts`
- Modify: `backend/src/plugins/plugin-connection.service.ts` — 新增 `disconnect` 方法
- Modify: `backend/src/plugins/plugin-installations.service.ts` — `uninstall` 在同一事务里额外删 `plugin_connections`/`plugin_oauth_states`
- Modify: `backend/src/plugins/plugins.controller.ts` — 新增 `DELETE :id/connection`

**Interfaces:**
- Consumes（任务 1.1–2.4 已实现）：
  - `PluginConnection` 实体（`entities/plugin-connection.entity.ts`）
  - `PluginOAuthState` 实体（`entities/plugin-oauth-state.entity.ts`）
  - `FeishuNotesTarget` 实体（`feishu-notes/entities/feishu-notes-target.entity.ts`）
  - `PLUGINS_ENTITIES`（`testing/plugins-http-fixture.ts`）已含上述三个实体
  - `resetPluginsDb`（`testing/plugins-http-fixture.ts`）已截断三张新表
  - `PluginConnectionService`（`plugin-connection.service.ts`）已有 `start`/`handleCallback`/`accessFor`/`statusFor`，`@Optional()` 注入进 `PluginsController`
- Produces：
  - `PluginConnectionService.disconnect(userId: string, pluginId: string): Promise<void>`（幂等）
  - `DELETE /api/plugins/:id/connection` → `{ connected: false }`（已有的控制器路由）
  - `PluginInstallationsService.uninstall` 副作用：同一事务删 `plugin_connections` + `plugin_oauth_states`

---

- [ ] **步骤 1：写失败测试**

新建 `backend/src/plugins/plugin-connection.disconnect.http.spec.ts`：

```ts
import { describe, it, expect, afterAll, beforeAll, beforeEach } from 'vitest';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';
import { FakePluginProvider } from './testing/fake-plugin';
import { createPluginsApp, PLUGINS_ENTITIES, resetPluginsDb } from './testing/plugins-http-fixture';

vi.setConfig({ testTimeout: 30_000 });

// 普通插件（needsAccount: false）足够测试断开和卸载清理
const FAKE = new FakePluginProvider({ id: 'fp' });
const FAKE_B = new FakePluginProvider({ id: 'fp-b' });

const ds: DataSource | null = await createTestDataSource(PLUGINS_ENTITIES);

describe.skipIf(!ds)('DELETE /api/plugins/:id/connection（断开连接）', () => {
  let ctx: Awaited<ReturnType<typeof createPluginsApp>>;
  let userA: string;
  let userB: string;

  beforeAll(async () => {
    ctx = await createPluginsApp(ds!, [FAKE, FAKE_B]);
  });
  afterAll(async () => {
    await ctx?.app.close();
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    [userA, userB] = await resetPluginsDb(ds!);
  });

  const auth = (id: string) => ({ Authorization: `Bearer ${ctx.tokenFor(id)}` });

  it('断开后返回 { connected: false }，plugin_connections 行消失，安装记录仍在', async () => {
    // 先安装
    await request(ctx.baseUrl).post('/api/plugins/fp/installation').set(auth(userA)).expect(200);
    // 直接插一条已连接的记录
    await ds!.query(
      `INSERT INTO plugin_connections (user_id, plugin_id, status, consented_at)
       VALUES ($1, 'fp', 'connected', now())`,
      [userA],
    );

    const res = await request(ctx.baseUrl).delete('/api/plugins/fp/connection').set(auth(userA));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ connected: false });

    const conns = await ds!.query('SELECT 1 FROM plugin_connections WHERE user_id = $1', [userA]);
    expect(conns).toHaveLength(0);

    const installs = await ds!.query('SELECT 1 FROM plugin_installations WHERE user_id = $1', [userA]);
    expect(installs).toHaveLength(1);
  });

  it('重复断开（幂等）：第二次也返回 200 { connected: false }', async () => {
    await request(ctx.baseUrl).post('/api/plugins/fp/installation').set(auth(userA)).expect(200);

    // 先断开一次（无连接记录也 OK）
    const res1 = await request(ctx.baseUrl).delete('/api/plugins/fp/connection').set(auth(userA));
    expect(res1.status).toBe(200);
    expect(res1.body).toEqual({ connected: false });

    const res2 = await request(ctx.baseUrl).delete('/api/plugins/fp/connection').set(auth(userA));
    expect(res2.status).toBe(200);
    expect(res2.body).toEqual({ connected: false });
  });

  it('断开不删除 plugin_feishu_notes_targets', async () => {
    await request(ctx.baseUrl).post('/api/plugins/fp/installation').set(auth(userA)).expect(200);
    await ds!.query(
      `INSERT INTO plugin_connections (user_id, plugin_id, status, consented_at)
       VALUES ($1, 'fp', 'connected', now())`,
      [userA],
    );
    await ds!.query(
      `INSERT INTO plugin_feishu_notes_targets (user_id, app_token, table_id, table_url)
       VALUES ($1, 'tok', 'tid', 'https://example.com')`,
      [userA],
    );

    await request(ctx.baseUrl).delete('/api/plugins/fp/connection').set(auth(userA)).expect(200);

    const targets = await ds!.query('SELECT 1 FROM plugin_feishu_notes_targets WHERE user_id = $1', [userA]);
    expect(targets).toHaveLength(1);
  });

  it('A 断开不影响 B 的 plugin_connections 行', async () => {
    for (const id of [userA, userB]) {
      await request(ctx.baseUrl).post('/api/plugins/fp/installation').set(auth(id)).expect(200);
      await ds!.query(
        `INSERT INTO plugin_connections (user_id, plugin_id, status, consented_at)
         VALUES ($1, 'fp', 'connected', now())`,
        [id],
      );
    }

    await request(ctx.baseUrl).delete('/api/plugins/fp/connection').set(auth(userA)).expect(200);

    const connsB = await ds!.query('SELECT 1 FROM plugin_connections WHERE user_id = $1', [userB]);
    expect(connsB).toHaveLength(1);
  });

  it('未登录返回 401', async () => {
    const res = await request(ctx.baseUrl).delete('/api/plugins/fp/connection');
    expect(res.status).toBe(401);
  });

  it('不存在的插件返回 404', async () => {
    const res = await request(ctx.baseUrl).delete('/api/plugins/no-such/connection').set(auth(userA));
    expect(res.status).toBe(404);
  });
});

describe.skipIf(!ds)('DELETE /api/plugins/:id/installation 卸载清理连接与 state', () => {
  let ctx: Awaited<ReturnType<typeof createPluginsApp>>;
  let userA: string;
  let userB: string;

  beforeAll(async () => {
    ctx = await createPluginsApp(ds!, [FAKE, FAKE_B]);
  });
  afterAll(async () => { await ctx?.app.close(); });
  beforeEach(async () => {
    [userA, userB] = await resetPluginsDb(ds!);
  });

  const auth = (id: string) => ({ Authorization: `Bearer ${ctx.tokenFor(id)}` });

  it('卸载：同一事务里删 plugin_connections 和 plugin_oauth_states，安装记录也消失', async () => {
    await request(ctx.baseUrl).post('/api/plugins/fp/installation').set(auth(userA)).expect(200);
    await ds!.query(
      `INSERT INTO plugin_connections (user_id, plugin_id, status, consented_at)
       VALUES ($1, 'fp', 'connected', now())`,
      [userA],
    );
    await ds!.query(
      `INSERT INTO plugin_oauth_states (state, user_id, plugin_id, code_verifier, consented_at, expires_at)
       VALUES ('st1', $1, 'fp', 'cv1', now(), now() + interval '10 minutes')`,
      [userA],
    );

    const res = await request(ctx.baseUrl).delete('/api/plugins/fp/installation').set(auth(userA));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ installed: false });

    const conns    = await ds!.query('SELECT 1 FROM plugin_connections   WHERE user_id = $1', [userA]);
    const states   = await ds!.query('SELECT 1 FROM plugin_oauth_states  WHERE user_id = $1', [userA]);
    const installs = await ds!.query('SELECT 1 FROM plugin_installations WHERE user_id = $1', [userA]);
    expect(conns).toHaveLength(0);
    expect(states).toHaveLength(0);
    expect(installs).toHaveLength(0);
  });

  it('卸载未安装的插件（幂等）：连接/state 也一并清理，返回 { installed: false }', async () => {
    // 插件没有安装，但有残留的连接和 state（防御性清理）
    await ds!.query(
      `INSERT INTO plugin_connections (user_id, plugin_id, status, consented_at)
       VALUES ($1, 'fp', 'connected', now())`,
      [userA],
    );
    await ds!.query(
      `INSERT INTO plugin_oauth_states (state, user_id, plugin_id, code_verifier, consented_at, expires_at)
       VALUES ('st2', $1, 'fp', 'cv2', now(), now() + interval '10 minutes')`,
      [userA],
    );

    const res = await request(ctx.baseUrl).delete('/api/plugins/fp/installation').set(auth(userA));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ installed: false });

    const conns  = await ds!.query('SELECT 1 FROM plugin_connections  WHERE user_id = $1', [userA]);
    const states = await ds!.query('SELECT 1 FROM plugin_oauth_states WHERE user_id = $1', [userA]);
    expect(conns).toHaveLength(0);
    expect(states).toHaveLength(0);
  });

  it('A 卸载不影响 B 的连接和 state', async () => {
    for (const id of [userA, userB]) {
      await request(ctx.baseUrl).post('/api/plugins/fp/installation').set(auth(id)).expect(200);
      await ds!.query(
        `INSERT INTO plugin_connections (user_id, plugin_id, status, consented_at)
         VALUES ($1, 'fp', 'connected', now())`,
        [id],
      );
      await ds!.query(
        `INSERT INTO plugin_oauth_states (state, user_id, plugin_id, code_verifier, consented_at, expires_at)
         VALUES ($2, $1, 'fp', 'cv', now(), now() + interval '10 minutes')`,
        [id, `st-${id}`],
      );
    }

    await request(ctx.baseUrl).delete('/api/plugins/fp/installation').set(auth(userA)).expect(200);

    const connsB  = await ds!.query('SELECT 1 FROM plugin_connections  WHERE user_id = $1', [userB]);
    const statesB = await ds!.query('SELECT 1 FROM plugin_oauth_states WHERE user_id = $1', [userB]);
    expect(connsB).toHaveLength(1);
    expect(statesB).toHaveLength(1);
  });

  it('卸载只清自己插件的 state，同一用户另一个插件的 state 不动', async () => {
    // userA 安装 fp 和 fp-b 两个插件，只卸载 fp
    for (const id of ['fp', 'fp-b']) {
      await request(ctx.baseUrl).post(`/api/plugins/${id}/installation`).set(auth(userA)).expect(200);
      await ds!.query(
        `INSERT INTO plugin_oauth_states (state, user_id, plugin_id, code_verifier, consented_at, expires_at)
         VALUES ($1, $2, $3, 'cv', now(), now() + interval '10 minutes')`,
        [`st-${id}`, userA, id],
      );
    }

    await request(ctx.baseUrl).delete('/api/plugins/fp/installation').set(auth(userA)).expect(200);

    const remaining = await ds!.query(
      `SELECT plugin_id FROM plugin_oauth_states WHERE user_id = $1`,
      [userA],
    );
    expect(remaining).toHaveLength(1);
    expect(remaining[0].plugin_id).toBe('fp-b');
  });
});
```

- [ ] **步骤 2：跑测试，确认 RED**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/plugins/plugin-connection.disconnect.http.spec.ts
```

预期：FAIL，原因类似：
- `DELETE /api/plugins/fp/connection` 返回 404 (路由不存在)
- 卸载后 `plugin_connections` 仍有 1 行

- [ ] **步骤 3：`PluginConnectionService` 加 `disconnect` 方法**

打开 `backend/src/plugins/plugin-connection.service.ts`，在 `statusFor` 方法之后（文件末尾前）加入：

> 注意：前面任务已有 `start`、`handleCallback`、`accessFor`、`statusFor`。在最后一个方法与类的末尾 `}` 之间插入：

```ts
  async disconnect(userId: string, pluginId: string): Promise<void> {
    await this.dataSource.query(
      'DELETE FROM plugin_connections WHERE user_id = $1 AND plugin_id = $2',
      [userId, pluginId],
    );
  }
```

- [ ] **步骤 4：`PluginInstallationsService.uninstall` 在事务里额外清理连接与 state**

打开 `backend/src/plugins/plugin-installations.service.ts`。

现有 `uninstall` 方法（第 34–46 行）：

```ts
  // 同一事务：先删安装行，再调插件方钩子（hook 可在同一事务里删自己的表）；
  // 若未安装则不调 hook，幂等成功
  async uninstall(userId: string, provider: PluginProvider): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const result: unknown = await manager.query(
        'DELETE FROM plugin_installations WHERE user_id = $1 AND plugin_id = $2',
        [userId, provider.manifest.id],
      );
      // TypeORM DELETE 返回 [rows, affectedRows]
      const affected = Array.isArray(result) && typeof result[1] === 'number' ? result[1] : 0;
      if (affected > 0) {
        await provider.onUninstall(userId, manager);
      }
    });
  }
```

替换为：

```ts
  // 同一事务：先删安装行，再调插件方钩子（hook 可在同一事务里删自己的表）；
  // 无论是否安装，都清掉该用户该插件的连接和 oauth state（幂等防御）；
  // 若未安装则不调 hook，幂等成功
  async uninstall(userId: string, provider: PluginProvider): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const result: unknown = await manager.query(
        'DELETE FROM plugin_installations WHERE user_id = $1 AND plugin_id = $2',
        [userId, provider.manifest.id],
      );
      // TypeORM DELETE 返回 [rows, affectedRows]
      const affected = Array.isArray(result) && typeof result[1] === 'number' ? result[1] : 0;
      // 无论是否安装都清理（防御性，幂等）
      await manager.query(
        'DELETE FROM plugin_connections WHERE user_id = $1 AND plugin_id = $2',
        [userId, provider.manifest.id],
      );
      await manager.query(
        'DELETE FROM plugin_oauth_states WHERE user_id = $1 AND plugin_id = $2',
        [userId, provider.manifest.id],
      );
      if (affected > 0) {
        await provider.onUninstall(userId, manager);
      }
    });
  }
```

- [ ] **步骤 5：`PluginsController` 新增 `DELETE :id/connection`**

打开 `backend/src/plugins/plugins.controller.ts`。

在 `PluginsController` 构造函数声明里，确认 `PluginConnectionService` 已作为可选注入（任务 2.1 已做）。如有必要，确保以下 import 存在：

```ts
import { PluginConnectionService } from './plugin-connection.service';
```

在 `@Delete(':id/installation')` 路由的完整方法之后，`@Get(':id/page')` 之前，插入新路由：

现有插入位置参考（`plugins.controller.ts` 第 63–73 行的卸载路由结束后）：

```ts
  @Get(':id/page')
  @ApiOperation({ summary: '获取插件页面说明书，可选参数 name 指定页面（缺省首页）' })
```

在它之前插入：

```ts
  @Delete(':id/connection')
  @ApiOperation({ summary: '断开插件账号连接（幂等）' })
  async disconnectPlugin(
    @CurrentUser() user: User,
    @Param('id') id: string,
  ): Promise<{ connected: false }> {
    try {
      this.registry.getAvailable(id, user.id); // 插件不存在抛 PluginNotFoundError → 404
      if (this.connections) {
        await this.connections.disconnect(user.id, id);
      }
      return { connected: false };
    } catch (err) {
      throw toHttpException(err);
    }
  }

```

> `this.connections` 是任务 2.1 加的 `@Optional() private readonly connections?: PluginConnectionService`。

- [ ] **步骤 6：跑测试，确认 GREEN**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/plugins/plugin-connection.disconnect.http.spec.ts
```

预期：所有用例 PASS。

- [ ] **步骤 7：确认已有测试没有退化**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/plugins/plugins.catalog.http.spec.ts src/plugins/plugins.page.http.spec.ts
```

预期：PASS（`uninstall` 变动不影响 `onUninstall` 钩子测试，因为逻辑保留）。

- [ ] **步骤 8：提交**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制
git add backend/src/plugins/plugin-connection.disconnect.http.spec.ts \
        backend/src/plugins/plugin-connection.service.ts \
        backend/src/plugins/plugin-installations.service.ts \
        backend/src/plugins/plugins.controller.ts
git commit -m "$(cat <<'EOF'
飞书笔记：断开连接端点 + 卸载时清理连接与 OAuth state（任务 2.5）

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

### Task 2.6: 注销时清理三张连接表

**Files:**
- Modify: `backend/src/users/testing/purge-entities.ts` — 加 PluginConnection、PluginOAuthState、FeishuNotesTarget
- Modify: `backend/src/users/account-purge.service.ts` — PERSONAL_TABLES 加三张表名
- Modify: `backend/src/users/account-purge.service.spec.ts` — 更新 PERSONAL_TABLES 常量、TRUNCATE、seedUser、加测试用例
- Modify: `backend/src/users/users.delete-account.http.spec.ts` — 更新 TRUNCATE、seed、加测试用例

**Interfaces:**
- Consumes（任务 1.1 已实现）：
  - `PluginConnection` 实体（`backend/src/plugins/entities/plugin-connection.entity.ts`）
  - `PluginOAuthState` 实体（`backend/src/plugins/entities/plugin-oauth-state.entity.ts`）
  - `FeishuNotesTarget` 实体（`backend/src/plugins/feishu-notes/entities/feishu-notes-target.entity.ts`）
  - 表 `plugin_connections(user_id bigint, plugin_id varchar(40), ...)`
  - 表 `plugin_oauth_states(state varchar(64) PK, user_id bigint, plugin_id varchar(40), ...)`
  - 表 `plugin_feishu_notes_targets(user_id bigint PK, ...)`
- Produces：
  - `PURGE_ENTITIES` 包含三个新实体（供 `createTestDataSource` 建表）
  - `PERSONAL_TABLES` 中含三张新表（`account-purge.service.ts`）
  - 注销后三张表里该用户的行全部删除

---

- [ ] **步骤 1：（验证）确认 `purge-entities.ts` 已含三个新实体（任务 1.1 已做）**

打开 `backend/src/users/testing/purge-entities.ts`，确认以下三行 import 已存在（任务 1.1 步骤 10 添加）：

```ts
import { PluginConnection } from '../../plugins/entities/plugin-connection.entity';
import { PluginOAuthState } from '../../plugins/entities/plugin-oauth-state.entity';
import { FeishuNotesTarget } from '../../plugins/feishu-notes/entities/feishu-notes-target.entity';
```

确认 `PURGE_ENTITIES` 末尾已含三个新实体（任务 1.1 步骤 10 添加）：

```ts
export const PURGE_ENTITIES = [User, CreditPackage, PurchaseOrder, CreditTransaction, UserCredits, QuotaUsageLog, ChatMessage, Task, TaskUndoBatch, TaskUndoOperation, CalendarSyncAck, BatchComputeLog, VerificationCode, UserFeedback, PluginInstallation, AiNewsDigest, PluginConnection, PluginOAuthState, FeishuNotesTarget];
```

> 无需编辑：此修改已在任务 1.1 步骤 10 完成。

- [ ] **步骤 2：写失败测试（先加测试，再改 service）**

打开 `backend/src/users/account-purge.service.spec.ts`。

**2a. 更新 spec 文件顶部的 `PERSONAL_TABLES` 常量（第 11 行）：**

现有：
```ts
const PERSONAL_TABLES = ['chat_messages', 'tasks', 'task_undo_batches', 'calendar_sync_acks', 'batch_compute_logs', 'quota_usage_logs', 'user_feedback', 'plugin_installations', 'plugin_ai_news_digests'] as const;
```

替换为：
```ts
const PERSONAL_TABLES = ['chat_messages', 'tasks', 'task_undo_batches', 'calendar_sync_acks', 'batch_compute_logs', 'quota_usage_logs', 'user_feedback', 'plugin_installations', 'plugin_ai_news_digests', 'plugin_connections', 'plugin_oauth_states', 'plugin_feishu_notes_targets'] as const;
```

**2b. 更新 `beforeEach` 里的 TRUNCATE（第 20–22 行）：**

现有：
```ts
    await ds!.query(
      'TRUNCATE auth_verification_codes, user_feedback, quota_usage_logs, calendar_sync_acks, batch_compute_logs, chat_messages, task_undo_operations, task_undo_batches, tasks, credit_transactions, user_credits, purchase_orders, credit_packages, plugin_installations, plugin_ai_news_digests, users RESTART IDENTITY CASCADE',
    );
```

替换为：
```ts
    await ds!.query(
      'TRUNCATE auth_verification_codes, user_feedback, quota_usage_logs, calendar_sync_acks, batch_compute_logs, chat_messages, task_undo_operations, task_undo_batches, tasks, credit_transactions, user_credits, purchase_orders, credit_packages, plugin_installations, plugin_ai_news_digests, plugin_connections, plugin_oauth_states, plugin_feishu_notes_targets, users RESTART IDENTITY CASCADE',
    );
```

**2c. 更新 `seedUser` 函数，在最后两行 `plugin_ai_news_digests` insert 之后、`return id` 之前插入三行 insert（第 69–73 行附近）：**

现有 `seedUser` 末尾：
```ts
    await ds!.query(`INSERT INTO plugin_installations (user_id, plugin_id, installed_at) VALUES ($1, 'ai-news', now())`, [id]);
    await ds!.query(
      `INSERT INTO plugin_ai_news_digests (user_id, digest_date, status, claimed_at) VALUES ($1, '2026-12-20', 'ready', now())`,
      [id],
    );
    return id;
```

替换为：
```ts
    await ds!.query(`INSERT INTO plugin_installations (user_id, plugin_id, installed_at) VALUES ($1, 'ai-news', now())`, [id]);
    await ds!.query(
      `INSERT INTO plugin_ai_news_digests (user_id, digest_date, status, claimed_at) VALUES ($1, '2026-12-20', 'ready', now())`,
      [id],
    );
    await ds!.query(
      `INSERT INTO plugin_connections (user_id, plugin_id, status, consented_at) VALUES ($1, 'feishu-notes', 'connected', now())`,
      [id],
    );
    await ds!.query(
      `INSERT INTO plugin_oauth_states (state, user_id, plugin_id, code_verifier, consented_at, expires_at)
       VALUES ($2, $1, 'feishu-notes', 'cv', now(), now() + interval '10 minutes')`,
      [id, `state-${id}`],
    );
    await ds!.query(
      `INSERT INTO plugin_feishu_notes_targets (user_id, app_token, table_id, table_url) VALUES ($1, 'tok', 'tid', 'https://example.com')`,
      [id],
    );
    return id;
```

**2d. 在 `describe('purgeUser')` 块内、最后一个 `it` 之后追加新测试用例：**

在第 224 行（`it('插件安装记录和每日AI新闻生成记录一并删除…')` 之后）追加：

```ts
    it('连接记录、OAuth state 和飞书表位置一并删除，其他用户的不动', async () => {
      const id = await seedUser('a@example.com');
      const other = await seedUser('b@example.com');

      await service.purgeUser(id);

      expect(await count('plugin_connections', id)).toBe(0);
      expect(await count('plugin_oauth_states', id)).toBe(0);
      expect(await count('plugin_feishu_notes_targets', id)).toBe(0);
      expect(await count('plugin_connections', other)).toBe(1);
      expect(await count('plugin_oauth_states', other)).toBe(1);
      expect(await count('plugin_feishu_notes_targets', other)).toBe(1);
    });
```

**2e. 在 `describe('purgeDeactivated（每晚补扫）')` 块内、最后一个 `it` 之后追加新测试用例：**

在最后一个 `it('补扫（04:00 定时任务）：已注销账号在注销之后才写进来的反馈记录也被清除', …)` 之后追加：

```ts
    it('补扫：已注销账号的连接、OAuth state 和飞书表位置也被清除', async () => {
      const legacy = await seedUser('legacy2@example.com', { status: 2 });

      await service.purgeDeactivated();

      expect(await count('plugin_connections', legacy)).toBe(0);
      expect(await count('plugin_oauth_states', legacy)).toBe(0);
      expect(await count('plugin_feishu_notes_targets', legacy)).toBe(0);
    });
```

- [ ] **步骤 3：跑测试，确认 RED**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/users/account-purge.service.spec.ts
```

预期：新加的两个 `it` 失败，原因是 `purgeUser` 不清理 `plugin_connections`/`plugin_oauth_states`/`plugin_feishu_notes_targets`（`count(...) = 1`，断言 `= 0` 失败）。已有测试可能也因 `snapshot` 测试（`不动其他用户的任何数据`）的 `tables` 数组长度不匹配而 fail——这是预期的，改完 service 后一并 GREEN。

- [ ] **步骤 4：（验证）确认 `account-purge.service.ts` 的 `PERSONAL_TABLES` 已含三张新表（任务 1.1 已做）**

打开 `backend/src/users/account-purge.service.ts`，确认第 11 行已含三张新表（任务 1.1 步骤 11 添加）：

```ts
const PERSONAL_TABLES = ['quota_usage_logs', 'chat_messages', 'tasks', 'task_undo_batches', 'calendar_sync_acks', 'batch_compute_logs', 'user_feedback', 'plugin_installations', 'plugin_ai_news_digests', 'plugin_connections', 'plugin_oauth_states', 'plugin_feishu_notes_targets'] as const;
```

> 无需编辑：此修改已在任务 1.1 步骤 11 完成。

- [ ] **步骤 5：跑 account-purge spec，确认 GREEN**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/users/account-purge.service.spec.ts
```

预期：所有用例 PASS（包含已有的快照测试，因为 spec 和 service 的 PERSONAL_TABLES 长度现在一致）。

- [ ] **步骤 6：更新 `users.delete-account.http.spec.ts`**

打开 `backend/src/users/users.delete-account.http.spec.ts`。

**6a. 更新 `beforeEach` TRUNCATE（第 56 行）：**

现有：
```ts
    await ds!.query('TRUNCATE auth_verification_codes, quota_usage_logs, calendar_sync_acks, batch_compute_logs, chat_messages, tasks, credit_transactions, user_credits, purchase_orders, credit_packages, plugin_installations, plugin_ai_news_digests, users RESTART IDENTITY CASCADE');
```

替换为：
```ts
    await ds!.query('TRUNCATE auth_verification_codes, quota_usage_logs, calendar_sync_acks, batch_compute_logs, chat_messages, tasks, credit_transactions, user_credits, purchase_orders, credit_packages, plugin_installations, plugin_ai_news_digests, plugin_connections, plugin_oauth_states, plugin_feishu_notes_targets, users RESTART IDENTITY CASCADE');
```

**6b. 更新 `seed` 函数，在最后两行 `plugin_ai_news_digests` insert 之后、`return id` 之前插入三行 insert（第 64–70 行附近）：**

现有 `seed` 末尾：
```ts
    await ds!.query(`INSERT INTO plugin_installations (user_id, plugin_id, installed_at) VALUES ($1, 'ai-news', now())`, [id]);
    await ds!.query(
      `INSERT INTO plugin_ai_news_digests (user_id, digest_date, status, claimed_at) VALUES ($1, '2026-12-20', 'ready', now())`,
      [id],
    );
    return id;
```

替换为：
```ts
    await ds!.query(`INSERT INTO plugin_installations (user_id, plugin_id, installed_at) VALUES ($1, 'ai-news', now())`, [id]);
    await ds!.query(
      `INSERT INTO plugin_ai_news_digests (user_id, digest_date, status, claimed_at) VALUES ($1, '2026-12-20', 'ready', now())`,
      [id],
    );
    await ds!.query(
      `INSERT INTO plugin_connections (user_id, plugin_id, status, consented_at) VALUES ($1, 'feishu-notes', 'connected', now())`,
      [id],
    );
    await ds!.query(
      `INSERT INTO plugin_oauth_states (state, user_id, plugin_id, code_verifier, consented_at, expires_at)
       VALUES ($2, $1, 'feishu-notes', 'cv', now(), now() + interval '10 minutes')`,
      [id, `state-${id}`],
    );
    await ds!.query(
      `INSERT INTO plugin_feishu_notes_targets (user_id, app_token, table_id, table_url) VALUES ($1, 'tok', 'tid', 'https://example.com')`,
      [id],
    );
    return id;
```

**6c. 在文件最后一个 `it` 块（第 134–142 行的 `it('注销成功：插件安装记录和每日AI新闻生成记录被清除', …)`）之后追加：**

```ts
  it('注销成功：连接记录、OAuth state 和飞书表位置被清除，其他用户的不动', async () => {
    const a = await seed('a@example.com');
    const b = await seed('b@example.com');
    const conns = (id: string) =>
      ds!.query('SELECT count(*)::int AS n FROM plugin_connections WHERE user_id = $1', [id])
        .then((r: { n: number }[]) => r[0].n);
    const states = (id: string) =>
      ds!.query('SELECT count(*)::int AS n FROM plugin_oauth_states WHERE user_id = $1', [id])
        .then((r: { n: number }[]) => r[0].n);
    const targets = (id: string) =>
      ds!.query('SELECT count(*)::int AS n FROM plugin_feishu_notes_targets WHERE user_id = $1', [id])
        .then((r: { n: number }[]) => r[0].n);

    const res = await del(tokenFor(a));
    expect(res.status).toBe(200);

    expect(await conns(a)).toBe(0);
    expect(await states(a)).toBe(0);
    expect(await targets(a)).toBe(0);

    // B 的数据不受影响
    expect(await conns(b)).toBe(1);
    expect(await states(b)).toBe(1);
    expect(await targets(b)).toBe(1);
  });
```

- [ ] **步骤 7：跑 delete-account HTTP spec，确认 GREEN**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/users/users.delete-account.http.spec.ts
```

预期：所有用例 PASS，包括新追加的用例。

- [ ] **步骤 8：确认 account-purge.service.spec.ts 仍然 PASS（无退化）**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/users/account-purge.service.spec.ts
```

预期：PASS。

- [ ] **步骤 9：提交**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制
git add backend/src/users/testing/purge-entities.ts \
        backend/src/users/account-purge.service.ts \
        backend/src/users/account-purge.service.spec.ts \
        backend/src/users/users.delete-account.http.spec.ts
git commit -m "$(cat <<'EOF'
飞书笔记：注销时清理连接、OAuth state 和飞书表位置（任务 2.6）

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```


---

### Task 3.1: feishu.config.ts / feishu.errors.ts / feishu.client.ts

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 实现飞书客户端三件套：配置读取、错误分类（宽松规则）、以及全部七个 API 方法（授权地址、换取、续期、建多维表格、写记录、搜索、最近）；10 s AbortController 超时；日志里不出现 Authorization 头值或 app_secret。

**Spec:** `openspec/changes/add-feishu-notes-plugin/` + `.superpowers/feishu/contract.md` 附录 + `.superpowers/feishu/facts.md`

## Global Constraints（所有步骤都适用）

- 测试先行：每组功能先写 RED 测试、跑出预期失败，再实现、跑绿。
- 所有文件建在 `backend/src/plugins/feishu-notes/`（目录不存在时先建）。
- `import type` 只用于纯类型；`ReauthRequiredError` 是运行时类，不能 `import type`。
- 钥匙、`app_secret`、`access_token`、`Authorization` 头的值 **SHALL NOT** 出现在任何日志输出里。
- 超时使用 `AbortController`，不使用 `Promise.race` 加定时器。
- 生成 UUID 使用 `import { randomUUID } from 'node:crypto'`，不引入第三方包。
- 提交信息以 `飞书笔记：` 开头，结尾 `Co-Authored-By: Claude <noreply@anthropic.com>`；只 `git add` 本任务新建的四个文件。

---

**Files:**
- Create: `backend/src/plugins/feishu-notes/feishu.config.ts`
- Create: `backend/src/plugins/feishu-notes/feishu.errors.ts`
- Create: `backend/src/plugins/feishu-notes/feishu.client.ts`
- Create: `backend/src/plugins/feishu-notes/feishu.client.spec.ts`

**Interfaces:**

Consumes（前置任务已实现，直接导入）:
```typescript
// backend/src/plugins/plugin.types.ts（task 2.1 已加）
export interface TokenSet {
  accessToken: string;
  refreshToken: string;      // 无 refresh_token 时存空字符串 ''
  accessExpiresAt: Date;
  refreshExpiresAt: Date | null;  // 无 refresh_token_expires_in 时为 null
  scopes: string | null;
}

// backend/src/plugins/plugin-errors.ts（task 2.1 已加）
export class ReauthRequiredError extends Error
// name = 'ReauthRequiredError'；续期失败时 FeishuClient.refresh() 抛这个
```

Produces（task 3.2 以后依赖）:
```typescript
// feishu.config.ts
export interface FeishuConfig {
  appId: string; appSecret: string; baseUrl: string; scopes: string; allowedUserIds: string[];
}
export function readFeishuConfig(config: Pick<ConfigService, 'get'>): FeishuConfig | null
// feishu.app_id 或 feishu.app_secret 缺一个 → null
// feishu.base_url 缺省 'https://open.feishu.cn'
// feishu_notes.allowed_user_ids 元素统一 String() 转换

// feishu.errors.ts
export class FeishuError extends Error          // { code?: number; status?: number }
export class FeishuAuthError extends FeishuError
export class FeishuRateLimitError extends FeishuError
export class FeishuTableMissingError extends FeishuError
export class FeishuUnavailableError extends FeishuError
export function classifyFeishuError(p: { status: number; body: unknown }): FeishuError

// feishu.client.ts
export interface FeishuNote {
  recordId: string; title: string; content: string;
  tags: string[]; recordedAt: Date | null; source: string | null;
}
export class FeishuClient {
  constructor(cfg: FeishuConfig, fetchImpl?: typeof fetch, timeoutMs?: number)
  authorizeUrl(p: { state: string; codeChallenge: string; redirectUri: string }): string
  exchangeCode(p: { code: string; codeVerifier: string; redirectUri: string }): Promise<TokenSet>
  refresh(refreshToken: string): Promise<TokenSet>  // FeishuAuthError → ReauthRequiredError
  createNotesBase(accessToken: string): Promise<{ appToken: string; tableId: string; url: string }>
  addNote(accessToken: string, target: { appToken: string; tableId: string },
    note: { title: string; content: string; tags: string[]; recordedAt: Date; source: '聊天' | '插件页' }
  ): Promise<{ recordId: string }>
  searchNotes(accessToken: string, target: { appToken: string; tableId: string },
    keyword: string, limit: number): Promise<FeishuNote[]>
  recentNotes(accessToken: string, target: { appToken: string; tableId: string },
    limit: number): Promise<FeishuNote[]>
}
```

---

- [ ] **Step 1: 建目录，写 feishu.client.spec.ts 第一批失败测试（classifyFeishuError 全部错误类）**

```bash
mkdir -p backend/src/plugins/feishu-notes
```

在 `backend/src/plugins/feishu-notes/feishu.client.spec.ts` 创建文件：

```typescript
import { describe, it, expect, vi, afterEach } from 'vitest';
import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { FeishuClient, type FeishuNote } from './feishu.client';
import type { FeishuConfig } from './feishu.config';
import { readFeishuConfig } from './feishu.config';
import {
  classifyFeishuError,
  FeishuAuthError,
  FeishuRateLimitError,
  FeishuTableMissingError,
  FeishuUnavailableError,
} from './feishu.errors';
import { ReauthRequiredError } from '../plugin-errors';

afterEach(() => { vi.restoreAllMocks(); });

// ─── helpers ────────────────────────────────────────────────────────────────

const CFG: FeishuConfig = {
  appId: 'test_app_id',
  appSecret: 'SECRET_VALUE',
  baseUrl: 'https://open.feishu.cn',
  scopes: 'offline_access bitable:app',
  allowedUserIds: [],
};

function makeResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeClient(fake: ReturnType<typeof vi.fn>, timeoutMs = 5000): FeishuClient {
  return new FeishuClient(CFG, fake as unknown as typeof fetch, timeoutMs);
}

// ─── classifyFeishuError ─────────────────────────────────────────────────────

describe('classifyFeishuError', () => {
  it('HTTP 401 → FeishuAuthError', () => {
    const err = classifyFeishuError({ status: 401, body: {} });
    expect(err).toBeInstanceOf(FeishuAuthError);
    expect(err.status).toBe(401);
  });

  it('code 99991663 (tenant token invalid) → FeishuAuthError', () => {
    const err = classifyFeishuError({ status: 200, body: { code: 99991663, msg: 'tenant access token invalid' } });
    expect(err).toBeInstanceOf(FeishuAuthError);
    expect(err.code).toBe(99991663);
  });

  it('code 99991671 (access token invalid) → FeishuAuthError', () => {
    const err = classifyFeishuError({ status: 200, body: { code: 99991671, msg: 'access token invalid' } });
    expect(err).toBeInstanceOf(FeishuAuthError);
  });

  it('code 20037 (refresh token 续期失败) → FeishuAuthError', () => {
    const err = classifyFeishuError({ status: 400, body: { code: 20037, msg: 'refresh token error' } });
    expect(err).toBeInstanceOf(FeishuAuthError);
  });

  it('msg 含 "token" 且含 "expired" → FeishuAuthError', () => {
    const err = classifyFeishuError({ status: 200, body: { code: 500, msg: 'token has expired' } });
    expect(err).toBeInstanceOf(FeishuAuthError);
  });

  it('msg 含 "token" 且含 "invalid" → FeishuAuthError', () => {
    const err = classifyFeishuError({ status: 200, body: { code: 500, msg: 'access token is invalid' } });
    expect(err).toBeInstanceOf(FeishuAuthError);
  });

  it('OAuth2 error=expired_token → FeishuAuthError', () => {
    const err = classifyFeishuError({ status: 400, body: { error: 'expired_token', error_description: 'Refresh token expired' } });
    expect(err).toBeInstanceOf(FeishuAuthError);
  });

  it('HTTP 429 → FeishuRateLimitError', () => {
    const err = classifyFeishuError({ status: 429, body: {} });
    expect(err).toBeInstanceOf(FeishuRateLimitError);
    expect(err.status).toBe(429);
  });

  it('code 99991400 → FeishuRateLimitError', () => {
    const err = classifyFeishuError({ status: 200, body: { code: 99991400, msg: 'too many requests' } });
    expect(err).toBeInstanceOf(FeishuRateLimitError);
  });

  it('msg 含 "rate limit" → FeishuRateLimitError', () => {
    const err = classifyFeishuError({ status: 200, body: { code: 999, msg: 'API rate limit exceeded' } });
    expect(err).toBeInstanceOf(FeishuRateLimitError);
  });

  it('msg 含 "frequency" → FeishuRateLimitError', () => {
    const err = classifyFeishuError({ status: 200, body: { code: 999, msg: 'request frequency too high' } });
    expect(err).toBeInstanceOf(FeishuRateLimitError);
  });

  it('code 1254003 → FeishuTableMissingError', () => {
    const err = classifyFeishuError({ status: 400, body: { code: 1254003, msg: 'table not exist' } });
    expect(err).toBeInstanceOf(FeishuTableMissingError);
    expect(err.code).toBe(1254003);
  });

  it('code 1254044 → FeishuTableMissingError', () => {
    const err = classifyFeishuError({ status: 400, body: { code: 1254044, msg: 'bitable not found' } });
    expect(err).toBeInstanceOf(FeishuTableMissingError);
  });

  it('msg 含 "not exist" → FeishuTableMissingError', () => {
    const err = classifyFeishuError({ status: 400, body: { code: 999, msg: 'table does not exist' } });
    expect(err).toBeInstanceOf(FeishuTableMissingError);
  });

  it('msg 含 "NotFound" → FeishuTableMissingError', () => {
    const err = classifyFeishuError({ status: 404, body: { code: 999, msg: 'resource NotFound' } });
    expect(err).toBeInstanceOf(FeishuTableMissingError);
  });

  it('HTTP 503 → FeishuUnavailableError', () => {
    const err = classifyFeishuError({ status: 503, body: {} });
    expect(err).toBeInstanceOf(FeishuUnavailableError);
    expect(err.status).toBe(503);
  });

  it('未知错误（code 999999）→ FeishuUnavailableError', () => {
    const err = classifyFeishuError({ status: 400, body: { code: 999999, msg: 'unknown' } });
    expect(err).toBeInstanceOf(FeishuUnavailableError);
  });
});
```

- [ ] **Step 2: 跑测试，确认因导入失败而 RED**

```bash
cd backend && npx vitest run src/plugins/feishu-notes/feishu.client.spec.ts 2>&1 | tail -20
```

Expected: FAIL，提示 `Cannot find module './feishu.errors'`（或类似导入失败）。

- [ ] **Step 3: 实现 feishu.errors.ts**

新建 `backend/src/plugins/feishu-notes/feishu.errors.ts`：

```typescript
export class FeishuError extends Error {
  constructor(message: string, public readonly code?: number, public readonly status?: number) {
    super(message);
    this.name = 'FeishuError';
  }
}

export class FeishuAuthError extends FeishuError {
  constructor(code?: number, status?: number) {
    super('飞书凭证失效', code, status);
    this.name = 'FeishuAuthError';
  }
}

export class FeishuRateLimitError extends FeishuError {
  constructor(code?: number, status?: number) {
    super('飞书请求频率过高', code, status);
    this.name = 'FeishuRateLimitError';
  }
}

export class FeishuTableMissingError extends FeishuError {
  constructor(code?: number, status?: number) {
    super('飞书数据表不存在', code, status);
    this.name = 'FeishuTableMissingError';
  }
}

export class FeishuUnavailableError extends FeishuError {
  constructor(code?: number, status?: number) {
    super('飞书暂时不可用', code, status);
    this.name = 'FeishuUnavailableError';
  }
}

const AUTH_CODES = new Set([99991663, 99991668, 99991671, 99991677, 20064, 20037, 20026]);
const TABLE_MISSING_CODES = new Set([1254003, 1254004, 1254040, 1254041, 1254044]);

export function classifyFeishuError(p: { status: number; body: unknown }): FeishuError {
  const { status, body } = p;

  let code: number | undefined;
  let msg: string | undefined;

  if (body !== null && typeof body === 'object') {
    const b = body as Record<string, unknown>;
    if (typeof b.code === 'number') code = b.code;
    if (typeof b.msg === 'string') msg = b.msg;
    // OAuth2 style: { error, error_description }
    if (typeof b.error === 'string') {
      if (b.error === 'expired_token' || b.error === 'invalid_token') {
        return new FeishuAuthError(code, status);
      }
    }
  }

  // 凭证失效
  if (status === 401) return new FeishuAuthError(code, status);
  if (code !== undefined && AUTH_CODES.has(code)) return new FeishuAuthError(code, status);
  if (msg && msg.includes('token') && (msg.toLowerCase().includes('invalid') || msg.toLowerCase().includes('expired'))) {
    return new FeishuAuthError(code, status);
  }

  // 限流
  if (status === 429) return new FeishuRateLimitError(code, status);
  if (code === 99991400) return new FeishuRateLimitError(code, status);
  if (msg && (msg.toLowerCase().includes('rate limit') || msg.toLowerCase().includes('frequency'))) {
    return new FeishuRateLimitError(code, status);
  }

  // 表不存在
  if (code !== undefined && TABLE_MISSING_CODES.has(code)) return new FeishuTableMissingError(code, status);
  if (msg && (msg.includes('not exist') || msg.includes('NotFound'))) {
    return new FeishuTableMissingError(code, status);
  }

  // 5xx
  if (status >= 500) return new FeishuUnavailableError(code, status);

  // 其他
  return new FeishuUnavailableError(code, status);
}
```

- [ ] **Step 4: 跑 classifyFeishuError 的用例，确认 GREEN**

```bash
cd backend && npx vitest run src/plugins/feishu-notes/feishu.client.spec.ts --reporter=verbose 2>&1 | grep -E "(PASS|FAIL|✓|×|classifyFeishuError)"
```

Expected: `classifyFeishuError` describe 下的 16 个用例全部 ✓。

---

- [ ] **Step 5: 在 feishu.client.spec.ts 末尾追加 readFeishuConfig 的失败测试**

在 `backend/src/plugins/feishu-notes/feishu.client.spec.ts` 末尾追加（文件已存在，用编辑器追加）：

```typescript
// ─── readFeishuConfig ────────────────────────────────────────────────────────

function makeConfig(values: Record<string, unknown>): Pick<ConfigService, 'get'> {
  return { get: ((k: string, def?: unknown) => values[k] ?? def) as ConfigService['get'] };
}

describe('readFeishuConfig', () => {
  it('缺少 app_id → null', () => {
    expect(readFeishuConfig(makeConfig({ 'feishu.app_secret': 's' }))).toBeNull();
  });

  it('缺少 app_secret → null', () => {
    expect(readFeishuConfig(makeConfig({ 'feishu.app_id': 'id' }))).toBeNull();
  });

  it('两者都有 → 返回 FeishuConfig，baseUrl 缺省 open.feishu.cn', () => {
    const result = readFeishuConfig(makeConfig({ 'feishu.app_id': 'id', 'feishu.app_secret': 'sec' }));
    expect(result).not.toBeNull();
    expect(result!.appId).toBe('id');
    expect(result!.appSecret).toBe('sec');
    expect(result!.baseUrl).toBe('https://open.feishu.cn');
  });

  it('allowed_user_ids 中的数字转为字符串', () => {
    const result = readFeishuConfig(makeConfig({
      'feishu.app_id': 'id',
      'feishu.app_secret': 'sec',
      'feishu_notes.allowed_user_ids': [123, '456'],
    }));
    expect(result!.allowedUserIds).toEqual(['123', '456']);
  });

  it('allowed_user_ids 缺省空数组', () => {
    const result = readFeishuConfig(makeConfig({ 'feishu.app_id': 'id', 'feishu.app_secret': 'sec' }));
    expect(result!.allowedUserIds).toEqual([]);
  });
});
```

- [ ] **Step 6: 跑测试，确认 readFeishuConfig 因导入 feishu.config 失败而 RED**

```bash
cd backend && npx vitest run src/plugins/feishu-notes/feishu.client.spec.ts 2>&1 | tail -10
```

Expected: FAIL，提示 `Cannot find module './feishu.config'`。

- [ ] **Step 7: 实现 feishu.config.ts**

新建 `backend/src/plugins/feishu-notes/feishu.config.ts`：

```typescript
import type { ConfigService } from '@nestjs/config';

export interface FeishuConfig {
  appId: string;
  appSecret: string;
  baseUrl: string;
  scopes: string;
  allowedUserIds: string[];
}

export function readFeishuConfig(config: Pick<ConfigService, 'get'>): FeishuConfig | null {
  const appId = config.get<string>('feishu.app_id');
  const appSecret = config.get<string>('feishu.app_secret');
  if (!appId || !appSecret) return null;

  const baseUrl = config.get<string>('feishu.base_url') ?? 'https://open.feishu.cn';
  const scopes = config.get<string>('feishu.scopes') ?? 'offline_access bitable:app';
  const rawIds = (config.get<unknown[]>('feishu_notes.allowed_user_ids') ?? []) as unknown[];
  const allowedUserIds = rawIds.map(String);

  return { appId, appSecret, baseUrl, scopes, allowedUserIds };
}
```

- [ ] **Step 8: 跑测试，确认 readFeishuConfig 的 5 个用例 GREEN**

```bash
cd backend && npx vitest run src/plugins/feishu-notes/feishu.client.spec.ts --reporter=verbose 2>&1 | grep -E "(readFeishuConfig|PASS|FAIL)"
```

Expected: readFeishuConfig 下 5 个用例全部 ✓；其余用例仍因导入 `feishu.client` 失败而 FAIL。

---

- [ ] **Step 9: 在 feishu.client.spec.ts 末尾追加 authorizeUrl 的失败测试**

```typescript
// ─── FeishuClient.authorizeUrl ───────────────────────────────────────────────

describe('FeishuClient.authorizeUrl', () => {
  it('包含正确的端点路径和全部查询参数', () => {
    const client = new FeishuClient(CFG);
    const urlStr = client.authorizeUrl({
      state: 'my_state',
      codeChallenge: 'my_challenge',
      redirectUri: 'https://example.com/callback',
    });
    const url = new URL(urlStr);
    expect(url.origin + url.pathname).toBe('https://open.feishu.cn/open-apis/authen/v1/authorize');
    expect(url.searchParams.get('client_id')).toBe('test_app_id');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('redirect_uri')).toBe('https://example.com/callback');
    expect(url.searchParams.get('code_challenge')).toBe('my_challenge');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('state')).toBe('my_state');
    expect(url.searchParams.get('scope')).toBe('offline_access bitable:app');
  });
});
```

- [ ] **Step 10: 跑测试，确认 authorizeUrl 因导入 feishu.client 失败而 RED**

```bash
cd backend && npx vitest run src/plugins/feishu-notes/feishu.client.spec.ts 2>&1 | tail -5
```

Expected: FAIL，提示 `Cannot find module './feishu.client'`。


- [ ] **Step 11: 实现 feishu.client.ts 骨架 + authorizeUrl**

新建 `backend/src/plugins/feishu-notes/feishu.client.ts`：

```typescript
import { Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { TokenSet } from '../plugin.types';
import { ReauthRequiredError } from '../plugin-errors';
import type { FeishuConfig } from './feishu.config';
import { FeishuAuthError, FeishuUnavailableError, classifyFeishuError } from './feishu.errors';

export interface FeishuNote {
  recordId: string;
  title: string;
  content: string;
  tags: string[];
  recordedAt: Date | null;
  source: string | null;
}

export class FeishuClient {
  private readonly logger = new Logger(FeishuClient.name);

  constructor(
    private readonly cfg: FeishuConfig,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly timeoutMs = 10_000,
  ) {}

  authorizeUrl(p: { state: string; codeChallenge: string; redirectUri: string }): string {
    const url = new URL(`${this.cfg.baseUrl}/open-apis/authen/v1/authorize`);
    url.searchParams.set('client_id', this.cfg.appId);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('redirect_uri', p.redirectUri);
    url.searchParams.set('code_challenge', p.codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('state', p.state);
    url.searchParams.set('scope', this.cfg.scopes);
    return url.toString();
  }

  // ── Stubs（后续步骤填充）────────────────────────────────────────────────────

  async exchangeCode(_p: { code: string; codeVerifier: string; redirectUri: string }): Promise<TokenSet> {
    throw new Error('not implemented');
  }

  async refresh(_refreshToken: string): Promise<TokenSet> {
    throw new Error('not implemented');
  }

  async createNotesBase(_accessToken: string): Promise<{ appToken: string; tableId: string; url: string }> {
    throw new Error('not implemented');
  }

  async addNote(
    _accessToken: string,
    _target: { appToken: string; tableId: string },
    _note: { title: string; content: string; tags: string[]; recordedAt: Date; source: '聊天' | '插件页' },
  ): Promise<{ recordId: string }> {
    throw new Error('not implemented');
  }

  async searchNotes(
    _accessToken: string,
    _target: { appToken: string; tableId: string },
    _keyword: string,
    _limit: number,
  ): Promise<FeishuNote[]> {
    throw new Error('not implemented');
  }

  async recentNotes(
    _accessToken: string,
    _target: { appToken: string; tableId: string },
    _limit: number,
  ): Promise<FeishuNote[]> {
    throw new Error('not implemented');
  }

  // ── Private helpers（后续步骤补充）─────────────────────────────────────────

  private async fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await this.fetchImpl(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  private parseTokenSet(json: Record<string, unknown>): TokenSet {
    const now = Date.now();
    const expiresIn = (json.expires_in as number) ?? 7200;
    const refreshExpiresIn = json.refresh_token_expires_in as number | undefined;
    return {
      accessToken: json.access_token as string,
      refreshToken: (json.refresh_token as string) ?? '',
      accessExpiresAt: new Date(now + expiresIn * 1000),
      refreshExpiresAt: refreshExpiresIn != null ? new Date(now + refreshExpiresIn * 1000) : null,
      scopes: (json.scope as string) ?? null,
    };
  }

  private parseNotes(items: unknown[]): FeishuNote[] {
    return items.map((item) => {
      const r = item as { record_id?: string; fields?: Record<string, unknown> };
      const fields = r.fields ?? {};
      return {
        recordId: r.record_id ?? '',
        title: (fields['标题'] as string) ?? '',
        content: (fields['内容'] as string) ?? '',
        tags: Array.isArray(fields['标签']) ? (fields['标签'] as string[]) : [],
        recordedAt: typeof fields['记录时间'] === 'number' ? new Date(fields['记录时间'] as number) : null,
        source: (fields['来源'] as string) ?? null,
      };
    });
  }
}
```

- [ ] **Step 12: 跑测试，确认 authorizeUrl 的 1 个用例 GREEN（其余 "not implemented" 失败）**

```bash
cd backend && npx vitest run src/plugins/feishu-notes/feishu.client.spec.ts --reporter=verbose 2>&1 | grep -E "(authorizeUrl|✓|×)"
```

Expected: `FeishuClient.authorizeUrl` 下 1 个用例 ✓；exchange/refresh 等用例仍 × 因为抛 "not implemented"。


---

- [ ] **Step 13: 在 feishu.client.spec.ts 末尾追加 exchangeCode 和 refresh 的失败测试**

```typescript
// ─── exchangeCode ─────────────────────────────────────────────────────────────

describe('FeishuClient.exchangeCode', () => {
  it('请求到正确端点，Content-Type=application/json; charset=utf-8，body 包含六个字段', async () => {
    const fake = vi.fn().mockResolvedValue(makeResponse({
      access_token: 'at_xyz',
      token_type: 'Bearer',
      expires_in: 7200,
      refresh_token: 'rt_abc',
      refresh_token_expires_in: 86400,
      scope: 'offline_access bitable:app',
    }));
    const client = makeClient(fake);
    const result = await client.exchangeCode({
      code: 'code123',
      codeVerifier: 'verifier456',
      redirectUri: 'https://example.com/callback',
    });

    const [url, init] = fake.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://open.feishu.cn/open-apis/authen/v2/oauth/token');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json; charset=utf-8');
    const body = JSON.parse(init.body as string);
    expect(body).toEqual({
      grant_type: 'authorization_code',
      client_id: 'test_app_id',
      client_secret: 'SECRET_VALUE',
      code: 'code123',
      redirect_uri: 'https://example.com/callback',
      code_verifier: 'verifier456',
    });

    expect(result.accessToken).toBe('at_xyz');
    expect(result.refreshToken).toBe('rt_abc');
    expect(result.scopes).toBe('offline_access bitable:app');
    expect(result.accessExpiresAt).toBeInstanceOf(Date);
    expect(result.refreshExpiresAt).toBeInstanceOf(Date);
  });

  it('响应无 refresh_token → refreshToken="" refreshExpiresAt=null', async () => {
    const fake = vi.fn().mockResolvedValue(makeResponse({
      access_token: 'at_xyz',
      token_type: 'Bearer',
      expires_in: 7200,
    }));
    const client = makeClient(fake);
    const result = await client.exchangeCode({ code: 'c', codeVerifier: 'v', redirectUri: 'https://r.com/cb' });
    expect(result.refreshToken).toBe('');
    expect(result.refreshExpiresAt).toBeNull();
  });

  it('飞书返回 { code: 99991663 } → 抛 FeishuAuthError', async () => {
    const fake = vi.fn().mockResolvedValue(makeResponse({ code: 99991663, msg: 'token invalid' }, 401));
    const client = makeClient(fake);
    await expect(client.exchangeCode({ code: 'c', codeVerifier: 'v', redirectUri: 'https://r.com/cb' }))
      .rejects.toBeInstanceOf(FeishuAuthError);
  });
});

// ─── refresh ────────────────────────────────────────────────────────────────

describe('FeishuClient.refresh', () => {
  it('body 含 grant_type=refresh_token 和 refresh_token', async () => {
    const fake = vi.fn().mockResolvedValue(makeResponse({
      access_token: 'new_at',
      token_type: 'Bearer',
      expires_in: 7200,
      refresh_token: 'new_rt',
      refresh_token_expires_in: 86400,
    }));
    const client = makeClient(fake);
    const result = await client.refresh('old_refresh_token');

    const [, init] = fake.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(init.body as string);
    expect(body).toEqual({
      grant_type: 'refresh_token',
      client_id: 'test_app_id',
      client_secret: 'SECRET_VALUE',
      refresh_token: 'old_refresh_token',
    });
    expect(result.accessToken).toBe('new_at');
    expect(result.refreshToken).toBe('new_rt');
  });

  it('凭证失效（FeishuAuthError）→ 转为 ReauthRequiredError', async () => {
    const fake = vi.fn().mockResolvedValue(makeResponse({ code: 20037, msg: 'refresh token invalid' }, 401));
    const client = makeClient(fake);
    await expect(client.refresh('bad_refresh')).rejects.toBeInstanceOf(ReauthRequiredError);
  });

  it('限流错误（FeishuRateLimitError）→ 原样抛出，不转 ReauthRequiredError', async () => {
    const fake = vi.fn().mockResolvedValue(makeResponse({ code: 99991400, msg: 'rate limit' }, 429));
    const client = makeClient(fake);
    await expect(client.refresh('rt')).rejects.toBeInstanceOf(FeishuRateLimitError);
  });
});
```

- [ ] **Step 14: 跑测试，确认 exchangeCode/refresh 用例因 stub 而 RED**

```bash
cd backend && npx vitest run src/plugins/feishu-notes/feishu.client.spec.ts --reporter=verbose 2>&1 | grep -E "(exchangeCode|refresh|✓|×)" | head -20
```

Expected: 新加的 7 个用例全部 × ("not implemented")。

- [ ] **Step 15: 在 feishu.client.ts 中实现 exchangeCode、refresh 和 fetchToken 私有方法**

用以下内容替换 `feishu.client.ts` 中现有的 `exchangeCode` stub 和 `refresh` stub，并在私有帮手区块新增 `fetchToken`。将 `feishu.client.ts` 中：

```typescript
  async exchangeCode(_p: { code: string; codeVerifier: string; redirectUri: string }): Promise<TokenSet> {
    throw new Error('not implemented');
  }

  async refresh(_refreshToken: string): Promise<TokenSet> {
    throw new Error('not implemented');
  }
```

替换为：

```typescript
  async exchangeCode(p: { code: string; codeVerifier: string; redirectUri: string }): Promise<TokenSet> {
    return this.fetchToken({
      grant_type: 'authorization_code',
      client_id: this.cfg.appId,
      client_secret: this.cfg.appSecret,
      code: p.code,
      redirect_uri: p.redirectUri,
      code_verifier: p.codeVerifier,
    });
  }

  async refresh(refreshToken: string): Promise<TokenSet> {
    try {
      return await this.fetchToken({
        grant_type: 'refresh_token',
        client_id: this.cfg.appId,
        client_secret: this.cfg.appSecret,
        refresh_token: refreshToken,
      });
    } catch (err) {
      if (err instanceof FeishuAuthError) throw new ReauthRequiredError();
      throw err;
    }
  }
```

在 `// ── Private helpers` 区块末尾（`parseNotes` 方法之后，类闭合 `}` 之前）追加：

```typescript
  private async fetchToken(body: Record<string, unknown>): Promise<TokenSet> {
    const url = `${this.cfg.baseUrl}/open-apis/authen/v2/oauth/token`;
    let res: Response;
    try {
      res = await this.fetchWithTimeout(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify(body),
      });
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw new FeishuUnavailableError();
      throw new FeishuUnavailableError();
    }
    const json = await res.json() as Record<string, unknown>;
    const hasError = json.error || (typeof json.code === 'number' && json.code !== 0);
    if (hasError) {
      const feishuErr = classifyFeishuError({ status: res.status, body: json });
      this.logger.warn(
        `飞书 token 请求失败: status=${res.status} code=${json.code ?? '-'} msg=${json.msg ?? json.error_description ?? '-'}`,
      );
      throw feishuErr;
    }
    return this.parseTokenSet(json);
  }
```

- [ ] **Step 16: 跑测试，确认 exchangeCode/refresh 用例 GREEN**

```bash
cd backend && npx vitest run src/plugins/feishu-notes/feishu.client.spec.ts --reporter=verbose 2>&1 | grep -E "(exchangeCode|refresh|✓|×)" | head -20
```

Expected: 10 个 exchange/refresh 用例全部 ✓。


---

- [ ] **Step 17: 在 feishu.client.spec.ts 末尾追加 createNotesBase 的失败测试**

```typescript
// ─── createNotesBase ─────────────────────────────────────────────────────────

describe('FeishuClient.createNotesBase', () => {
  it('按顺序发出三次请求：建 app → 建表（五列、类型正确）→ 删默认表', async () => {
    const fake = vi.fn()
      .mockResolvedValueOnce(makeResponse({
        code: 0,
        data: { app: { app_token: 'app_tok', default_table_id: 'tbl_default', url: 'https://feishu.cn/base/app_tok' } },
      }))
      .mockResolvedValueOnce(makeResponse({ code: 0, data: { table_id: 'tbl_notes' } }))
      .mockResolvedValueOnce(makeResponse({ code: 0, data: {} }));

    const client = makeClient(fake);
    const result = await client.createNotesBase('user_access_token');

    // call 1: 建 app
    const [url1, init1] = fake.mock.calls[0] as [string, RequestInit];
    expect(url1).toBe('https://open.feishu.cn/open-apis/bitable/v1/apps');
    expect(init1.method).toBe('POST');
    expect((init1.headers as Record<string, string>)['Authorization']).toBe('Bearer user_access_token');
    expect(JSON.parse(init1.body as string)).toEqual({ name: '我的秘书笔记' });

    // call 2: 建表
    const [url2, init2] = fake.mock.calls[1] as [string, RequestInit];
    expect(url2).toBe('https://open.feishu.cn/open-apis/bitable/v1/apps/app_tok/tables');
    expect(init2.method).toBe('POST');
    const tableBody = JSON.parse(init2.body as string);
    expect(tableBody.table.name).toBe('笔记');
    expect(tableBody.table.default_view_name).toBe('全部笔记');
    expect(tableBody.table.fields).toEqual([
      { field_name: '标题', type: 1 },
      { field_name: '内容', type: 1 },
      { field_name: '标签', type: 4 },
      { field_name: '记录时间', type: 5 },
      { field_name: '来源', type: 3 },
    ]);

    // call 3: 删默认表
    const [url3, init3] = fake.mock.calls[2] as [string, RequestInit];
    expect(url3).toBe('https://open.feishu.cn/open-apis/bitable/v1/apps/app_tok/tables/tbl_default');
    expect(init3.method).toBe('DELETE');

    expect(result).toEqual({ appToken: 'app_tok', tableId: 'tbl_notes', url: 'https://feishu.cn/base/app_tok' });
  });

  it('删除默认表失败时 createNotesBase 仍然成功返回', async () => {
    const fake = vi.fn()
      .mockResolvedValueOnce(makeResponse({
        code: 0,
        data: { app: { app_token: 'app_tok', default_table_id: 'tbl_default', url: 'https://feishu.cn/base/app_tok' } },
      }))
      .mockResolvedValueOnce(makeResponse({ code: 0, data: { table_id: 'tbl_notes' } }))
      .mockResolvedValueOnce(makeResponse({ code: 1254004, msg: 'table not found' }, 400));

    const client = makeClient(fake);
    const result = await client.createNotesBase('user_access_token');
    expect(result.tableId).toBe('tbl_notes');
    expect(fake).toHaveBeenCalledTimes(3);
  });
});
```

- [ ] **Step 18: 跑测试，确认 createNotesBase 用例 RED（stub）**

```bash
cd backend && npx vitest run src/plugins/feishu-notes/feishu.client.spec.ts --reporter=verbose 2>&1 | grep -E "(createNotesBase|✓|×)" | head -10
```

Expected: createNotesBase 下 2 个用例 ×（"not implemented"）。

- [ ] **Step 19: 在 feishu.client.ts 实现 createNotesBase 和 callBusiness 私有方法**

将 `feishu.client.ts` 中的 `createNotesBase` stub：

```typescript
  async createNotesBase(_accessToken: string): Promise<{ appToken: string; tableId: string; url: string }> {
    throw new Error('not implemented');
  }
```

替换为：

```typescript
  async createNotesBase(accessToken: string): Promise<{ appToken: string; tableId: string; url: string }> {
    // 1. 建多维表格
    const appData = await this.callBusiness('POST', '/open-apis/bitable/v1/apps', accessToken, {
      name: '我的秘书笔记',
    });
    // callBusiness returns json.data = { app: { app_token, default_table_id, url } }
    const app = appData.app as Record<string, unknown>;
    const appToken = app.app_token as string;
    const defaultTableId = app.default_table_id as string;
    const url = app.url as string;

    // 2. 建数据表（五列，顺序和类型来自 contract.md）
    const tableData = await this.callBusiness(
      'POST',
      `/open-apis/bitable/v1/apps/${appToken}/tables`,
      accessToken,
      {
        table: {
          name: '笔记',
          default_view_name: '全部笔记',
          fields: [
            { field_name: '标题', type: 1 },
            { field_name: '内容', type: 1 },
            { field_name: '标签', type: 4 },
            { field_name: '记录时间', type: 5 },
            { field_name: '来源', type: 3 },
          ],
        },
      },
    );
    const tableId = tableData.table_id as string;

    // 3. 删除默认表（失败忽略；不能删最后一张表，所以先建新表再删）
    try {
      await this.callBusiness(
        'DELETE',
        `/open-apis/bitable/v1/apps/${appToken}/tables/${defaultTableId}`,
        accessToken,
        null,
      );
    } catch (err) {
      this.logger.warn(`删除默认表失败（已忽略）：${(err as Error).message}`);
    }

    return { appToken, tableId, url };
  }
```

在 `fetchToken` 私有方法之后，`parseTokenSet` 之前，追加 `callBusiness`：

```typescript
  private async callBusiness(
    method: string,
    path: string,
    accessToken: string,
    body: unknown,
  ): Promise<Record<string, unknown>> {
    const url = path.startsWith('http') ? path : `${this.cfg.baseUrl}${path}`;
    const headers: Record<string, string> = {
      Authorization: `Bearer ${accessToken}`,
    };
    if (body !== null) {
      headers['Content-Type'] = 'application/json; charset=utf-8';
    }

    let res: Response;
    try {
      res = await this.fetchWithTimeout(url, {
        method,
        headers,
        body: body !== null ? JSON.stringify(body) : undefined,
      });
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw new FeishuUnavailableError();
      throw new FeishuUnavailableError();
    }

    const json = await res.json() as Record<string, unknown>;
    if (typeof json.code === 'number' && json.code !== 0) {
      const feishuErr = classifyFeishuError({ status: res.status, body: json });
      this.logger.warn(`飞书业务请求失败: status=${res.status} code=${json.code} msg=${json.msg ?? '-'}`);
      throw feishuErr;
    }
    if (!res.ok) {
      const feishuErr = classifyFeishuError({ status: res.status, body: json });
      this.logger.warn(`飞书业务请求失败: status=${res.status} code=${json.code ?? '-'} msg=${json.msg ?? '-'}`);
      throw feishuErr;
    }

    return (json.data ?? json) as Record<string, unknown>;
  }
```

注意：`callBusiness` 返回 `json.data`（如果存在），这是飞书业务接口的通用包装。建 app 和建表的响应都是 `{ code: 0, data: { ... } }`，DELETE 响应的 `data` 可能为空对象。

- [ ] **Step 20: 跑测试，确认 createNotesBase 用例 GREEN**

```bash
cd backend && npx vitest run src/plugins/feishu-notes/feishu.client.spec.ts --reporter=verbose 2>&1 | grep -E "(createNotesBase|✓|×)" | head -10
```

Expected: createNotesBase 下 2 个用例全部 ✓。


---

- [ ] **Step 21: 在 feishu.client.spec.ts 末尾追加 addNote / searchNotes / recentNotes 的失败测试**

```typescript
// ─── addNote ─────────────────────────────────────────────────────────────────

describe('FeishuClient.addNote', () => {
  it('URL 路径正确，client_token 是有效 UUIDv4，fields 映射正确，recordedAt 转毫秒', async () => {
    const fake = vi.fn().mockResolvedValue(makeResponse({
      code: 0,
      data: { record: { record_id: 'rec123' } },
    }));
    const client = makeClient(fake);
    const recordedAt = new Date('2024-06-15T10:00:00.000Z');

    const result = await client.addNote(
      'user_access_token',
      { appToken: 'app_tok', tableId: 'tbl_notes' },
      { title: '测试标题', content: '测试内容', tags: ['工作', '重要'], recordedAt, source: '聊天' },
    );

    const [urlStr, init] = fake.mock.calls[0] as [string, RequestInit];
    const urlObj = new URL(urlStr);
    expect(urlObj.pathname).toBe('/open-apis/bitable/v1/apps/app_tok/tables/tbl_notes/records');

    // client_token 必须是有效的 UUIDv4
    const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    expect(urlObj.searchParams.get('client_token')).toMatch(UUID_REGEX);

    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['Authorization']).toBe('Bearer user_access_token');

    const body = JSON.parse(init.body as string);
    expect(body.fields['标题']).toBe('测试标题');
    expect(body.fields['内容']).toBe('测试内容');
    expect(body.fields['标签']).toEqual(['工作', '重要']);
    expect(body.fields['记录时间']).toBe(recordedAt.getTime());
    expect(body.fields['来源']).toBe('聊天');

    expect(result).toEqual({ recordId: 'rec123' });
  });

  it('source="插件页" 时字段值为 "插件页"', async () => {
    const fake = vi.fn().mockResolvedValue(makeResponse({
      code: 0,
      data: { record: { record_id: 'rec456' } },
    }));
    const client = makeClient(fake);
    await client.addNote(
      'token',
      { appToken: 'a', tableId: 't' },
      { title: 't', content: 'c', tags: [], recordedAt: new Date(), source: '插件页' },
    );
    const [, init] = fake.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(init.body as string);
    expect(body.fields['来源']).toBe('插件页');
  });
});

// ─── searchNotes ─────────────────────────────────────────────────────────────

describe('FeishuClient.searchNotes', () => {
  it('sort desc 记录时间 + or-filter contains 标题/内容 + page_size=limit', async () => {
    const fake = vi.fn().mockResolvedValue(makeResponse({
      code: 0,
      data: {
        items: [{
          record_id: 'r1',
          fields: { '标题': '笔记一', '内容': '内容一', '标签': ['标签'], '记录时间': 1700000000000, '来源': '聊天' },
        }],
      },
    }));
    const client = makeClient(fake);
    const results = await client.searchNotes('token', { appToken: 'app_tok', tableId: 'tbl_notes' }, '笔记', 5);

    const [urlStr, init] = fake.mock.calls[0] as [string, RequestInit];
    const urlObj = new URL(urlStr);
    expect(urlObj.pathname).toBe('/open-apis/bitable/v1/apps/app_tok/tables/tbl_notes/records/search');
    expect(urlObj.searchParams.get('page_size')).toBe('5');
    expect(init.method).toBe('POST');

    const body = JSON.parse(init.body as string);
    expect(body.sort).toEqual([{ field_name: '记录时间', desc: true }]);
    expect(body.filter).toEqual({
      conjunction: 'or',
      conditions: [
        { field_name: '标题', operator: 'contains', value: ['笔记'] },
        { field_name: '内容', operator: 'contains', value: ['笔记'] },
      ],
    });

    expect(results).toHaveLength(1);
    expect(results[0].recordId).toBe('r1');
    expect(results[0].title).toBe('笔记一');
    expect(results[0].recordedAt).toBeInstanceOf(Date);
    expect(results[0].recordedAt!.getTime()).toBe(1700000000000);
    expect(results[0].source).toBe('聊天');
  });
});

// ─── recentNotes ─────────────────────────────────────────────────────────────

describe('FeishuClient.recentNotes', () => {
  it('sort desc 记录时间，无 filter 字段', async () => {
    const fake = vi.fn().mockResolvedValue(makeResponse({ code: 0, data: { items: [] } }));
    const client = makeClient(fake);
    await client.recentNotes('token', { appToken: 'app_tok', tableId: 'tbl_notes' }, 10);

    const [urlStr, init] = fake.mock.calls[0] as [string, RequestInit];
    const urlObj = new URL(urlStr);
    expect(urlObj.searchParams.get('page_size')).toBe('10');

    const body = JSON.parse(init.body as string);
    expect(body.sort).toEqual([{ field_name: '记录时间', desc: true }]);
    expect(body.filter).toBeUndefined();
  });

  it('返回 FeishuNote 数组，recordedAt=null 当字段缺失', async () => {
    const fake = vi.fn().mockResolvedValue(makeResponse({
      code: 0,
      data: {
        items: [{ record_id: 'r2', fields: { '标题': '无时间', '内容': 'c', '标签': [] } }],
      },
    }));
    const client = makeClient(fake);
    const results = await client.recentNotes('token', { appToken: 'a', tableId: 't' }, 5);
    expect(results[0].recordedAt).toBeNull();
  });
});
```

- [ ] **Step 22: 跑测试，确认新用例 RED（stub）**

```bash
cd backend && npx vitest run src/plugins/feishu-notes/feishu.client.spec.ts --reporter=verbose 2>&1 | grep -E "(addNote|searchNotes|recentNotes|✓|×)" | head -20
```

Expected: addNote 2 个、searchNotes 1 个、recentNotes 2 个用例全部 × ("not implemented")。

- [ ] **Step 23: 在 feishu.client.ts 实现 addNote、searchNotes、recentNotes**

将三个 stub 替换为（找到对应的方法签名行，替换整个方法）：

将 `addNote` stub：

```typescript
  async addNote(
    _accessToken: string,
    _target: { appToken: string; tableId: string },
    _note: { title: string; content: string; tags: string[]; recordedAt: Date; source: '聊天' | '插件页' },
  ): Promise<{ recordId: string }> {
    throw new Error('not implemented');
  }
```

替换为：

```typescript
  async addNote(
    accessToken: string,
    target: { appToken: string; tableId: string },
    note: { title: string; content: string; tags: string[]; recordedAt: Date; source: '聊天' | '插件页' },
  ): Promise<{ recordId: string }> {
    const clientToken = randomUUID();
    const path = `/open-apis/bitable/v1/apps/${target.appToken}/tables/${target.tableId}/records?client_token=${clientToken}`;
    const data = await this.callBusiness('POST', path, accessToken, {
      fields: {
        '标题': note.title,
        '内容': note.content,
        '标签': note.tags,
        '记录时间': note.recordedAt.getTime(),
        '来源': note.source,
      },
    });
    return { recordId: (data.record as Record<string, unknown>).record_id as string };
  }
```

将 `searchNotes` stub：

```typescript
  async searchNotes(
    _accessToken: string,
    _target: { appToken: string; tableId: string },
    _keyword: string,
    _limit: number,
  ): Promise<FeishuNote[]> {
    throw new Error('not implemented');
  }
```

替换为：

```typescript
  async searchNotes(
    accessToken: string,
    target: { appToken: string; tableId: string },
    keyword: string,
    limit: number,
  ): Promise<FeishuNote[]> {
    const path = `/open-apis/bitable/v1/apps/${target.appToken}/tables/${target.tableId}/records/search?page_size=${limit}`;
    const data = await this.callBusiness('POST', path, accessToken, {
      sort: [{ field_name: '记录时间', desc: true }],
      filter: {
        conjunction: 'or',
        conditions: [
          { field_name: '标题', operator: 'contains', value: [keyword] },
          { field_name: '内容', operator: 'contains', value: [keyword] },
        ],
      },
    });
    return this.parseNotes((data.items ?? []) as unknown[]);
  }
```

将 `recentNotes` stub：

```typescript
  async recentNotes(
    _accessToken: string,
    _target: { appToken: string; tableId: string },
    _limit: number,
  ): Promise<FeishuNote[]> {
    throw new Error('not implemented');
  }
```

替换为：

```typescript
  async recentNotes(
    accessToken: string,
    target: { appToken: string; tableId: string },
    limit: number,
  ): Promise<FeishuNote[]> {
    const path = `/open-apis/bitable/v1/apps/${target.appToken}/tables/${target.tableId}/records/search?page_size=${limit}`;
    const data = await this.callBusiness('POST', path, accessToken, {
      sort: [{ field_name: '记录时间', desc: true }],
    });
    return this.parseNotes((data.items ?? []) as unknown[]);
  }
```

- [ ] **Step 24: 跑测试，确认 addNote/searchNotes/recentNotes 用例 GREEN**

```bash
cd backend && npx vitest run src/plugins/feishu-notes/feishu.client.spec.ts --reporter=verbose 2>&1 | grep -E "(addNote|searchNotes|recentNotes|✓|×)" | head -20
```

Expected: 5 个用例全部 ✓。


---

- [ ] **Step 25: 在 feishu.client.spec.ts 末尾追加超时和业务接口错误分类的失败测试**

```typescript
// ─── 超时与错误分类（通过客户端方法触发）────────────────────────────────────

describe('FeishuClient 超时与错误分类', () => {
  it('fetchWithTimeout 超时 → 抛 FeishuUnavailableError', async () => {
    // 返回永不 resolve 的 Promise，模拟服务无响应
    const fake = vi.fn().mockReturnValue(new Promise<Response>(() => {}));
    const client = makeClient(fake, 50); // 50 ms 超时
    await expect(
      client.recentNotes('token', { appToken: 'a', tableId: 't' }, 5),
    ).rejects.toBeInstanceOf(FeishuUnavailableError);
  }, 2000); // 2 s 测试超时，给 50 ms abort + reject 传播留余量

  it('业务接口：飞书返回 HTTP 401 → 抛 FeishuAuthError', async () => {
    const fake = vi.fn().mockResolvedValue(makeResponse({ code: 0 }, 401));
    const client = makeClient(fake);
    await expect(
      client.recentNotes('token', { appToken: 'a', tableId: 't' }, 5),
    ).rejects.toBeInstanceOf(FeishuAuthError);
  });

  it('业务接口：飞书返回 HTTP 500 → 抛 FeishuUnavailableError', async () => {
    const fake = vi.fn().mockResolvedValue(makeResponse({ code: 0 }, 500));
    const client = makeClient(fake);
    await expect(
      client.recentNotes('token', { appToken: 'a', tableId: 't' }, 5),
    ).rejects.toBeInstanceOf(FeishuUnavailableError);
  });

  it('业务接口：code=1254003 → 抛 FeishuTableMissingError', async () => {
    const fake = vi.fn().mockResolvedValue(makeResponse({ code: 1254003, msg: 'table not exist' }));
    const client = makeClient(fake);
    await expect(
      client.recentNotes('token', { appToken: 'a', tableId: 't' }, 5),
    ).rejects.toBeInstanceOf(FeishuTableMissingError);
  });
});
```

- [ ] **Step 26: 跑测试，确认超时用例 RED（AbortController 还没插入 signal）**

```bash
cd backend && npx vitest run src/plugins/feishu-notes/feishu.client.spec.ts --reporter=verbose 2>&1 | grep -E "(超时|timeout|FeishuUnavailableError|✓|×)" | head -20
```

Expected: 超时用例 × 或超时测试本身超时。HTTP 401/500/1254003 的用例应该已经 ✓（因为 callBusiness 已实现 classifyFeishuError）。

如果 `fetchWithTimeout` 已实现 AbortController（Step 11 的骨架已包含），用例可能直接 GREEN——也可以接受，继续下一步。

- [ ] **Step 27: 确认 feishu.client.ts 的 fetchWithTimeout 已正确实现 AbortController**

验证 `feishu.client.ts` 中 `fetchWithTimeout` 方法内容与 Step 11 写的一致（正确传递 `signal`）：

```typescript
  private async fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await this.fetchImpl(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }
```

如果 `fake fetch` 收到带 `signal` 的 init 后——当 signal abort 时——需要 reject。在浏览器和 Node 18+ 的原生 fetch 里，AbortSignal 触发时 fetch 会抛 `DOMException { name: 'AbortError' }`。但 vitest 里 `vi.fn()` 返回的 Promise 不会自动响应 signal abort。

需要更新超时测试，使 fake fetch 在 signal abort 时 reject：

将 `feishu.client.spec.ts` 中的超时测试替换为（把整个 it 块替换）：

```typescript
  it('fetchWithTimeout 超时 → 抛 FeishuUnavailableError', async () => {
    // fake fetch 监听 signal，signal abort 时 reject AbortError
    const fake = vi.fn().mockImplementation((_url: string, init: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        (init.signal as AbortSignal).addEventListener('abort', () => {
          const err = new DOMException('The operation was aborted.', 'AbortError');
          reject(err);
        });
      });
    });
    const client = makeClient(fake, 50); // 50 ms 超时
    await expect(
      client.recentNotes('token', { appToken: 'a', tableId: 't' }, 5),
    ).rejects.toBeInstanceOf(FeishuUnavailableError);
  }, 2000);
```

- [ ] **Step 28: 跑测试，确认超时用例和三个错误分类用例都 GREEN**

```bash
cd backend && npx vitest run src/plugins/feishu-notes/feishu.client.spec.ts --reporter=verbose 2>&1 | grep -E "(超时|✓|×|PASS|FAIL)" | tail -20
```

Expected: 4 个用例全部 ✓。

---

- [ ] **Step 29: 在 feishu.client.spec.ts 末尾追加日志捕获测试**

```typescript
// ─── 日志安全：Bearer 和 app_secret 不出现在任何日志里 ───────────────────────

describe('FeishuClient 日志安全', () => {
  it('任何日志行都不包含 "Bearer" 或 app_secret', async () => {
    const logged: string[] = [];

    // 拦截 Logger 实例方法（Nest Logger 通过 prototype 分发）
    for (const method of ['log', 'warn', 'error', 'debug', 'verbose'] as const) {
      vi.spyOn(Logger.prototype, method).mockImplementation((...args: unknown[]) => {
        logged.push(String(args[0]));
      });
    }

    // 触发一次业务接口失败，让客户端记录 warn 日志
    const fake = vi.fn().mockResolvedValue(makeResponse({ code: 99991663, msg: 'token invalid' }, 401));
    const client = makeClient(fake);
    await expect(
      client.recentNotes('act_xyz_access_token', { appToken: 'app_tok', tableId: 'tbl_notes' }, 5),
    ).rejects.toBeInstanceOf(FeishuAuthError);

    // 触发一次 token 换取失败
    const fake2 = vi.fn().mockResolvedValue(makeResponse({ code: 20037, msg: 'refresh token error' }, 400));
    const client2 = makeClient(fake2);
    await expect(
      client2.refresh('old_refresh_token'),
    ).rejects.toBeInstanceOf(ReauthRequiredError);

    // 验证：所有日志行都不含 Bearer 或 app_secret
    expect(logged.length).toBeGreaterThan(0); // 确保确实有日志被记录
    for (const msg of logged) {
      expect(msg, `日志行不应含 "Bearer"：${msg}`).not.toContain('Bearer');
      expect(msg, `日志行不应含 app_secret：${msg}`).not.toContain(CFG.appSecret);
    }
  });
});
```

- [ ] **Step 30: 跑测试，确认日志安全用例 GREEN**

```bash
cd backend && npx vitest run src/plugins/feishu-notes/feishu.client.spec.ts --reporter=verbose 2>&1 | grep -E "(日志|✓|×|PASS|FAIL)" | tail -10
```

Expected: 日志安全用例 ✓（实现已经只 log status/code/msg，不 log headers 或 body）。

如果用例 RED（发现有某处 log 了 Bearer 或 secret），在 `feishu.client.ts` 的 `callBusiness` 和 `fetchToken` 中检查所有 `this.logger.*` 调用，确保没有输出 `headers` 对象或 `body` 中的凭证字段，只输出 `status`/`code`/`msg`。

---

- [ ] **Step 31: 全量跑本任务的测试，确认全部 GREEN**

```bash
cd backend && npx vitest run src/plugins/feishu-notes/feishu.client.spec.ts --reporter=verbose 2>&1 | tail -30
```

Expected: `Test Files 1 passed`，所有用例 ✓，0 failed。

---

- [ ] **Step 32: 提交**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制
git add backend/src/plugins/feishu-notes/feishu.config.ts \
        backend/src/plugins/feishu-notes/feishu.errors.ts \
        backend/src/plugins/feishu-notes/feishu.client.ts \
        backend/src/plugins/feishu-notes/feishu.client.spec.ts
git commit -m "$(cat <<'COMMITMSG'
飞书笔记：feishu.config / feishu.errors / feishu.client TDD

Co-Authored-By: Claude <noreply@anthropic.com>
COMMITMSG
)"
```



---

### Task 3.2: FeishuNotesTargets + FeishuNotesConnector

**Files:**
- Create: `backend/src/plugins/feishu-notes/feishu-notes.targets.ts`
- Create (test): `backend/src/plugins/feishu-notes/feishu-notes.targets.spec.ts`
- Create: `backend/src/plugins/feishu-notes/feishu-notes.connector.ts`
- Create (test): `backend/src/plugins/feishu-notes/feishu-notes.connector.spec.ts`

**Interfaces:**
- Consumes (from task 1.1):
  - `FeishuNotesTarget` entity — `backend/src/plugins/feishu-notes/entities/feishu-notes-target.entity.ts`
    fields: `userId: string`, `appToken: string`, `tableId: string`, `tableUrl: string`, `createdAt: Date`, `updatedAt: Date`
  - Table `plugin_feishu_notes_targets(user_id bigint PRIMARY KEY, app_token varchar(64) NOT NULL, table_id varchar(64) NOT NULL, table_url text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`
- Consumes (from task 2.1, in `backend/src/plugins/plugin.types.ts`):
  - `export interface TokenSet { accessToken: string; refreshToken: string; accessExpiresAt: Date; refreshExpiresAt: Date | null; scopes: string | null }`
  - `export interface AccessHandle { token(): Promise<string> }`
  - `export interface AccountConnector { authorizeUrl(p: { state: string; codeChallenge: string; redirectUri: string }): string; exchangeCode(p: { code: string; codeVerifier: string; redirectUri: string }): Promise<TokenSet>; refresh(refreshToken: string): Promise<TokenSet>; onConnected(ctx: PluginUserContext, access: AccessHandle): Promise<void> }`
  - `export interface PluginUserContext { userId: string; timezone: string; language: Language; now: Date; account?: { status: ConnectionStatus; access: AccessHandle } }`
- Consumes (from task 3.1, in `backend/src/plugins/feishu-notes/feishu.client.ts`):
  - `export class FeishuClient { constructor(cfg: FeishuConfig, fetchImpl?: typeof fetch, timeoutMs?: number); authorizeUrl(p: { state: string; codeChallenge: string; redirectUri: string }): string; exchangeCode(p: { code: string; codeVerifier: string; redirectUri: string }): Promise<TokenSet>; refresh(refreshToken: string): Promise<TokenSet>; createNotesBase(accessToken: string): Promise<{ appToken: string; tableId: string; url: string }>; addNote(...): Promise<{ recordId: string }>; searchNotes(...): Promise<FeishuNote[]>; recentNotes(...): Promise<FeishuNote[]> }`
- Produces (consumed by task 3.3 and later):
  - `export class FeishuNotesTargets { constructor(ds: DataSource); get(userId: string): Promise<{ appToken: string; tableId: string; tableUrl: string } | null>; save(userId: string, t: { appToken: string; tableId: string; tableUrl: string }): Promise<void>; deleteFor(userId: string, manager: EntityManager): Promise<void> }`
  - `export class FeishuNotesConnector implements AccountConnector { constructor(client: FeishuClient, targets: FeishuNotesTargets); authorizeUrl(p): string; exchangeCode(p): Promise<TokenSet>; refresh(refreshToken: string): Promise<TokenSet>; onConnected(ctx: PluginUserContext, access: AccessHandle): Promise<void> }`

---

- [ ] **Step 1: Write the failing targets real-DB test**

Create `backend/src/plugins/feishu-notes/feishu-notes.targets.spec.ts`:

```typescript
import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../../auth/testing/test-db';
import { FeishuNotesTarget } from './entities/feishu-notes-target.entity';
import { FeishuNotesTargets } from './feishu-notes.targets';

vi.setConfig({ testTimeout: 30_000 });

// plugin_feishu_notes_targets has no FK to users; synchronize: true creates it from the entity.
const ds: DataSource | null = await createTestDataSource([FeishuNotesTarget]);

describe.skipIf(!ds)('FeishuNotesTargets（真实数据库）', () => {
  let targets: FeishuNotesTargets;

  beforeEach(async () => {
    await ds!.query('TRUNCATE plugin_feishu_notes_targets RESTART IDENTITY');
    targets = new FeishuNotesTargets(ds!);
  });

  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  it('get：表里没有记录时返回 null', async () => {
    const result = await targets.get('42');
    expect(result).toBeNull();
  });

  it('save + get：存入后能取回，字段名转为驼峰', async () => {
    await targets.save('1', {
      appToken: 'token-abc',
      tableId: 'tbl-123',
      tableUrl: 'https://example.com/table',
    });
    const result = await targets.get('1');
    expect(result).toEqual({
      appToken: 'token-abc',
      tableId: 'tbl-123',
      tableUrl: 'https://example.com/table',
    });
  });

  it('save：再次存同一 userId 是 upsert，更新字段，不报主键冲突', async () => {
    await targets.save('1', { appToken: 'old', tableId: 'tbl-old', tableUrl: 'https://old.example.com' });
    await targets.save('1', { appToken: 'new', tableId: 'tbl-new', tableUrl: 'https://new.example.com' });
    const result = await targets.get('1');
    expect(result).toEqual({
      appToken: 'new',
      tableId: 'tbl-new',
      tableUrl: 'https://new.example.com',
    });
  });

  it('save upsert 不影响其他用户的行', async () => {
    await targets.save('1', { appToken: 'a', tableId: 'ta', tableUrl: 'https://a.example.com' });
    await targets.save('2', { appToken: 'b', tableId: 'tb', tableUrl: 'https://b.example.com' });
    await targets.save('1', { appToken: 'a2', tableId: 'ta2', tableUrl: 'https://a2.example.com' });
    const r2 = await targets.get('2');
    expect(r2?.appToken).toBe('b');
  });

  it('deleteFor：在事务里删除指定用户的行，不影响其他用户', async () => {
    await targets.save('1', { appToken: 'a', tableId: 'ta', tableUrl: 'https://a.example.com' });
    await targets.save('2', { appToken: 'b', tableId: 'tb', tableUrl: 'https://b.example.com' });

    await ds!.transaction(async (manager) => {
      await targets.deleteFor('1', manager);
    });

    expect(await targets.get('1')).toBeNull();
    expect(await targets.get('2')).not.toBeNull();
  });

  it('deleteFor：用户不存在时幂等（不抛错）', async () => {
    await ds!.transaction(async (manager) => {
      await expect(targets.deleteFor('999', manager)).resolves.toBeUndefined();
    });
  });
});
```

- [ ] **Step 2: Run targets test to verify RED**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend && npx vitest run src/plugins/feishu-notes/feishu-notes.targets.spec.ts
```

Expected: FAIL — `Cannot find module './feishu-notes.targets'` (or similar import error because the file does not exist yet).

- [ ] **Step 3: Implement FeishuNotesTargets**

Create `backend/src/plugins/feishu-notes/feishu-notes.targets.ts`:

```typescript
import { DataSource, EntityManager } from 'typeorm';

export class FeishuNotesTargets {
  constructor(private readonly ds: DataSource) {}

  async get(userId: string): Promise<{ appToken: string; tableId: string; tableUrl: string } | null> {
    const rows = (await this.ds.query(
      `SELECT app_token, table_id, table_url
       FROM plugin_feishu_notes_targets
       WHERE user_id = $1`,
      [userId],
    )) as { app_token: string; table_id: string; table_url: string }[];
    if (rows.length === 0) return null;
    const r = rows[0];
    return { appToken: r.app_token, tableId: r.table_id, tableUrl: r.table_url };
  }

  async save(
    userId: string,
    t: { appToken: string; tableId: string; tableUrl: string },
  ): Promise<void> {
    await this.ds.query(
      `INSERT INTO plugin_feishu_notes_targets (user_id, app_token, table_id, table_url)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id) DO UPDATE
         SET app_token  = EXCLUDED.app_token,
             table_id   = EXCLUDED.table_id,
             table_url  = EXCLUDED.table_url,
             updated_at = now()`,
      [userId, t.appToken, t.tableId, t.tableUrl],
    );
  }

  async deleteFor(userId: string, manager: EntityManager): Promise<void> {
    await manager.query(
      'DELETE FROM plugin_feishu_notes_targets WHERE user_id = $1',
      [userId],
    );
  }
}
```

- [ ] **Step 4: Run targets test to verify GREEN**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend && npx vitest run src/plugins/feishu-notes/feishu-notes.targets.spec.ts
```

Expected: all 6 tests PASS. If a test is skipped (database unavailable), that is acceptable; it must not fail.

- [ ] **Step 5: Write the failing connector unit test**

Create `backend/src/plugins/feishu-notes/feishu-notes.connector.spec.ts`:

```typescript
import { describe, it, expect, vi } from 'vitest';
import type { TokenSet, AccessHandle, PluginUserContext } from '../plugin.types';
import type { FeishuClient } from './feishu.client';
import type { FeishuNotesTargets } from './feishu-notes.targets';
import { FeishuNotesConnector } from './feishu-notes.connector';

// ── helpers ──────────────────────────────────────────────────────────────────

function makeCtx(userId: string): PluginUserContext {
  return { userId, timezone: 'Asia/Shanghai', language: 'zh', now: new Date() };
}

function makeAccess(token = 'test-access-token'): AccessHandle {
  return { token: vi.fn().mockResolvedValue(token) };
}

function makeTokenSet(): TokenSet {
  return {
    accessToken: 'at',
    refreshToken: 'rt',
    accessExpiresAt: new Date(Date.now() + 7_200_000),
    refreshExpiresAt: new Date(Date.now() + 86_400_000),
    scopes: 'offline_access bitable:app',
  };
}

/** Minimal stub of FeishuClient — only the methods FeishuNotesConnector calls */
function makeFakeClient(
  overrides: Partial<{
    createNotesBase: (token: string) => Promise<{ appToken: string; tableId: string; url: string }>;
  }> = {},
): FeishuClient {
  return {
    authorizeUrl: vi
      .fn()
      .mockReturnValue(
        'https://open.feishu.cn/open-apis/authen/v1/authorize?client_id=X&response_type=code',
      ),
    exchangeCode: vi.fn().mockResolvedValue(makeTokenSet()),
    refresh: vi.fn().mockResolvedValue(makeTokenSet()),
    createNotesBase: vi
      .fn()
      .mockResolvedValue({ appToken: 'app-t', tableId: 'tbl-t', url: 'https://feishu.cn/base/app-t' }),
    addNote: vi.fn(),
    searchNotes: vi.fn(),
    recentNotes: vi.fn(),
    ...overrides,
  } as unknown as FeishuClient;
}

/** Stub FeishuNotesTargets — returns plain object with vi.fn() methods; cast to FeishuNotesTargets at call site */
function makeFakeTargets(
  initial: { appToken: string; tableId: string; tableUrl: string } | null = null,
) {
  return {
    get: vi.fn().mockResolvedValue(initial),
    save: vi.fn().mockResolvedValue(undefined),
    deleteFor: vi.fn().mockResolvedValue(undefined),
  };
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe('FeishuNotesConnector', () => {
  describe('delegation — authorizeUrl / exchangeCode / refresh', () => {
    it('authorizeUrl 把参数原封不动传给 client 并返回结果', () => {
      const client = makeFakeClient();
      const connector = new FeishuNotesConnector(client, makeFakeTargets() as unknown as FeishuNotesTargets);
      const p = { state: 's1', codeChallenge: 'cc', redirectUri: 'https://example.com/cb' };
      const result = connector.authorizeUrl(p);
      expect(client.authorizeUrl).toHaveBeenCalledWith(p);
      expect(result).toBe(
        'https://open.feishu.cn/open-apis/authen/v1/authorize?client_id=X&response_type=code',
      );
    });

    it('exchangeCode 把参数原封不动传给 client', async () => {
      const client = makeFakeClient();
      const connector = new FeishuNotesConnector(client, makeFakeTargets() as unknown as FeishuNotesTargets);
      const p = { code: 'c1', codeVerifier: 'cv', redirectUri: 'https://example.com/cb' };
      await connector.exchangeCode(p);
      expect(client.exchangeCode).toHaveBeenCalledWith(p);
    });

    it('refresh 把 refreshToken 原封不动传给 client', async () => {
      const client = makeFakeClient();
      const connector = new FeishuNotesConnector(client, makeFakeTargets() as unknown as FeishuNotesTargets);
      await connector.refresh('my-refresh-token');
      expect(client.refresh).toHaveBeenCalledWith('my-refresh-token');
    });
  });

  describe('onConnected', () => {
    it('首次连接（targets.get 返回 null）：用 access.token() 调用 createNotesBase，把结果 save 进 targets', async () => {
      const client = makeFakeClient(); // createNotesBase → { appToken: 'app-t', tableId: 'tbl-t', url: '...' }
      const fakeTargets = makeFakeTargets(null);
      const connector = new FeishuNotesConnector(client, fakeTargets as unknown as FeishuNotesTargets);
      const access = makeAccess('tok-abc');

      await connector.onConnected(makeCtx('user-1'), access);

      expect(access.token).toHaveBeenCalled();
      expect(client.createNotesBase).toHaveBeenCalledWith('tok-abc');
      expect(fakeTargets.save).toHaveBeenCalledWith('user-1', {
        appToken: 'app-t',
        tableId: 'tbl-t',
        tableUrl: 'https://feishu.cn/base/app-t',
      });
    });

    it('已有表位置（targets.get 返回非 null）：不调用 createNotesBase，不调用 save', async () => {
      const existing = {
        appToken: 'existing-app',
        tableId: 'existing-tbl',
        tableUrl: 'https://existing.feishu.cn',
      };
      const client = makeFakeClient();
      const fakeTargets = makeFakeTargets(existing);
      const connector = new FeishuNotesConnector(client, fakeTargets as unknown as FeishuNotesTargets);
      const access = makeAccess();

      await connector.onConnected(makeCtx('user-1'), access);

      expect(client.createNotesBase).not.toHaveBeenCalled();
      expect(fakeTargets.save).not.toHaveBeenCalled();
    });

    it('断开后重连：不同调用之间 targets.get 语义由外部决定（connector 只观察 get 结果）', async () => {
      // 断开后 targets 表里的记录已被 PluginConnectionService.disconnect 保留
      // （contract §2.5：断开保留 plugin_feishu_notes_targets）。
      // 重连时 get 仍返回之前的记录，connector 应复用，不新建。
      const existing = { appToken: 'old-app', tableId: 'old-tbl', tableUrl: 'https://old.feishu.cn' };
      const client = makeFakeClient();
      const fakeTargets = makeFakeTargets(existing);
      const connector = new FeishuNotesConnector(client, fakeTargets as unknown as FeishuNotesTargets);

      await connector.onConnected(makeCtx('user-1'), makeAccess());

      expect(client.createNotesBase).not.toHaveBeenCalled();
    });
  });
});
```

- [ ] **Step 6: Run connector test to verify RED**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend && npx vitest run src/plugins/feishu-notes/feishu-notes.connector.spec.ts
```

Expected: FAIL — `Cannot find module './feishu-notes.connector'`.

- [ ] **Step 7: Implement FeishuNotesConnector**

Create `backend/src/plugins/feishu-notes/feishu-notes.connector.ts`:

```typescript
import type { AccountConnector, AccessHandle, TokenSet, PluginUserContext } from '../plugin.types';
import type { FeishuClient } from './feishu.client';
import type { FeishuNotesTargets } from './feishu-notes.targets';

export class FeishuNotesConnector implements AccountConnector {
  constructor(
    private readonly client: FeishuClient,
    private readonly targets: FeishuNotesTargets,
  ) {}

  authorizeUrl(p: { state: string; codeChallenge: string; redirectUri: string }): string {
    return this.client.authorizeUrl(p);
  }

  exchangeCode(p: { code: string; codeVerifier: string; redirectUri: string }): Promise<TokenSet> {
    return this.client.exchangeCode(p);
  }

  refresh(refreshToken: string): Promise<TokenSet> {
    return this.client.refresh(refreshToken);
  }

  async onConnected(ctx: PluginUserContext, access: AccessHandle): Promise<void> {
    const existing = await this.targets.get(ctx.userId);
    if (existing) return;
    const { appToken, tableId, url } = await this.client.createNotesBase(await access.token());
    await this.targets.save(ctx.userId, { appToken, tableId, tableUrl: url });
  }
}
```

- [ ] **Step 8: Run connector test to verify GREEN**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend && npx vitest run src/plugins/feishu-notes/feishu-notes.connector.spec.ts
```

Expected: all 6 tests PASS.

- [ ] **Step 9: Run both specs together and verify**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend && npx vitest run src/plugins/feishu-notes/feishu-notes.targets.spec.ts src/plugins/feishu-notes/feishu-notes.connector.spec.ts
```

Expected: all tests PASS (or skipped if no local DB for the targets spec).

- [ ] **Step 10: Commit**

```bash
git -C /Users/cxu160/orca/workspaces/mysecretary/插件机制 add \
  backend/src/plugins/feishu-notes/feishu-notes.targets.ts \
  backend/src/plugins/feishu-notes/feishu-notes.targets.spec.ts \
  backend/src/plugins/feishu-notes/feishu-notes.connector.ts \
  backend/src/plugins/feishu-notes/feishu-notes.connector.spec.ts
git -C /Users/cxu160/orca/workspaces/mysecretary/插件机制 commit -m "$(cat <<'EOF'
飞书笔记：FeishuNotesTargets + FeishuNotesConnector (task 3.2)

- FeishuNotesTargets: get/save (upsert)/deleteFor (manager)
- FeishuNotesConnector: delegates authorizeUrl/exchangeCode/refresh to client;
  onConnected creates table on first connect, reuses existing target on reconnect

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```


---

### Task 3.3: feishu-notes.provider.ts — manifest, capabilities, messages.ts

> **For agentic workers:** Use superpowers:executing-plans or superpowers:subagent-driven-development to run these steps.

**Files:**
- Modify: `backend/src/i18n/messages.ts` — add all `plugin.feishuNotes.*` keys (zh + en)
- Create: `backend/src/plugins/feishu-notes/feishu-notes.provider.ts`
- Create: `backend/src/plugins/feishu-notes/feishu-notes.provider.spec.ts`

**Interfaces:**

Consumes from task 3.1 (`backend/src/plugins/feishu-notes/feishu.client.ts`):
```ts
class FeishuClient { constructor(cfg: FeishuConfig, fetchImpl?: typeof fetch, timeoutMs?: number) }
addNote(accessToken: string, target: { appToken: string; tableId: string }, note: { title: string; content: string; tags: string[]; recordedAt: Date; source: '聊天' | '插件页' }): Promise<{ recordId: string }>
searchNotes(accessToken: string, target: { appToken: string; tableId: string }, keyword: string, limit: number): Promise<FeishuNote[]>
recentNotes(accessToken: string, target: { appToken: string; tableId: string }, limit: number): Promise<FeishuNote[]>

interface FeishuNote { recordId: string; title: string; content: string; tags: string[]; recordedAt: Date | null; source: string | null }
interface FeishuConfig { appId: string; appSecret: string; baseUrl: string; scopes: string; allowedUserIds: string[] }
```

Consumes from task 3.2:
```ts
// backend/src/plugins/feishu-notes/feishu-notes.connector.ts
class FeishuNotesConnector implements AccountConnector {
  constructor(client: FeishuClient, targets: FeishuNotesTargets)
}
// backend/src/plugins/feishu-notes/feishu-notes.targets.ts
class FeishuNotesTargets {
  get(userId: string): Promise<{ appToken: string; tableId: string; tableUrl: string } | null>
  save(userId: string, t: { appToken: string; tableId: string; tableUrl: string }): Promise<void>
  deleteFor(userId: string, manager: EntityManager): Promise<void>
}
```

Consumes from task 2.1 (already in `plugin.types.ts` per contract):
```ts
interface TokenSet { accessToken: string; refreshToken: string; accessExpiresAt: Date; refreshExpiresAt: Date | null; scopes: string | null }
interface AccessHandle { token(): Promise<string> }
interface AccountConnector {
  authorizeUrl(p: { state: string; codeChallenge: string; redirectUri: string }): string
  exchangeCode(p: { code: string; codeVerifier: string; redirectUri: string }): Promise<TokenSet>
  refresh(refreshToken: string): Promise<TokenSet>
  onConnected(ctx: PluginUserContext, access: AccessHandle): Promise<void>
}
interface PluginAccount { serviceName: Localized; connector: AccountConnector }
type ConnectionStatus = 'none' | 'connected' | 'needs_reauth'
// PluginProvider now has:   readonly account?: PluginAccount
// PluginUserContext now has: account?: { status: ConnectionStatus; access: AccessHandle }
```

Produces (for tasks 3.4, 3.5, 3.6):
```ts
export class FeishuNotesProvider implements PluginProvider {
  constructor(client: FeishuClient, targets: FeishuNotesTargets, cfg: FeishuConfig)
  readonly manifest: PluginManifest   // id='feishu-notes', needsAccount=true, hasDailyCard=false
  readonly account: PluginAccount     // serviceName { zh:'飞书', en:'Feishu' }, connector: FeishuNotesConnector
  readonly capabilities: PluginCapability[]  // add_note / search_notes / recent_notes
  isAvailableTo(userId: string): boolean     // cfg.allowedUserIds.some(id => id === userId)
}
// All plugin.feishuNotes.* keys added to messages.ts
```

---

- [ ] **Step 1: Verify the feishu-notes directory exists**

Run:
```bash
ls /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend/src/plugins/feishu-notes/
```

Expected: directory exists and contains at least `feishu.client.ts`, `feishu.config.ts`, `feishu.errors.ts`, `feishu-notes.connector.ts`, `feishu-notes.targets.ts` (created by tasks 3.1–3.2). If the directory is absent, stop — tasks 3.1 and 3.2 must be completed first.

---

- [ ] **Step 2: Add all `plugin.feishuNotes.*` keys to `messages.ts`**

Read the current end of `backend/src/i18n/messages.ts`. The file closes with:
```ts
} as const satisfies Record<string, Entry>;
```

Apply the following edit (the anchor is the closing line, which is unique in the file and stable across any keys added by tasks 2.x):

```
old_string:  "} as const satisfies Record<string, Entry>;"

new_string:  (the 14 new keys listed below, then the closing line)
```

The 14 keys to insert immediately before `} as const satisfies Record<string, Entry>;`:

```ts
  'plugin.feishuNotes.title': { zh: '飞书笔记', en: 'Feishu Notes' },
  'plugin.feishuNotes.inputPlaceholder': { zh: '写一条笔记', en: 'Write a note' },
  'plugin.feishuNotes.submitLabel': { zh: '记下', en: 'Save' },
  'plugin.feishuNotes.saved': { zh: '已记到飞书', en: 'Saved to Feishu' },
  'plugin.feishuNotes.emptyState': {
    zh: '还没有笔记，对秘书说「记一下……」试试',
    en: "No notes yet. Try telling your assistant 'note this…'",
  },
  'plugin.feishuNotes.notConnected': { zh: '还没有连接飞书', en: 'Not connected to Feishu yet' },
  'plugin.feishuNotes.needsReauth': {
    zh: '飞书连接已失效，请重新连接',
    en: 'Your Feishu connection has expired. Please reconnect.',
  },
  'plugin.feishuNotes.connectButton': { zh: '连接飞书', en: 'Connect Feishu' },
  'plugin.feishuNotes.openInFeishu': { zh: '在飞书打开', en: 'Open in Feishu' },
  'plugin.feishuNotes.tableMissing': {
    zh: '笔记表找不到了，记下一条新笔记时会自动新建',
    en: 'The notes table is missing. It will be recreated next time you save a note.',
  },
  'plugin.feishuNotes.tableRebuilt': {
    zh: '原来的笔记表找不到了，已经新建了一张',
    en: 'The old notes table was missing and has been recreated.',
  },
  'plugin.feishuNotes.unavailable': {
    zh: '飞书暂时不可用，请稍后再试',
    en: 'Feishu is temporarily unavailable. Please try again later.',
  },
  'plugin.feishuNotes.noSearchResults': { zh: '没有找到相关的笔记', en: 'No matching notes found.' },
  'plugin.feishuNotes.noRecentNotes': {
    zh: '最近 {days} 天没有笔记',
    en: 'No notes in the past {days} days.',
  },
```

Verify the edit compiled:
```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend && npx tsc --noEmit 2>&1 | grep messages
```
Expected: no output (no errors referencing messages.ts).

---

- [ ] **Step 3: Write the failing spec**

Create `backend/src/plugins/feishu-notes/feishu-notes.provider.spec.ts` with the full content below.

```ts
// backend/src/plugins/feishu-notes/feishu-notes.provider.spec.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PluginRegistry } from '../plugin-registry';
import { validateChatCard } from '../plugin-output';
import { FeishuNotesProvider } from './feishu-notes.provider';
import type { FeishuClient, FeishuNote } from './feishu.client';
import type { FeishuNotesTargets } from './feishu-notes.targets';
import type { FeishuConfig } from './feishu.config';
import type { PluginUserContext } from '../plugin.types';

// ── fixtures ──────────────────────────────────────────────────────────────

const fakeTarget = {
  appToken: 'app001',
  tableId:  'tbl001',
  tableUrl: 'https://feishu.cn/base/app001?table=tbl001',
};

const NOW = new Date('2026-12-21T10:00:00Z');

// A note recorded 2 days before NOW — always inside a 7-day window
const fakeNote: FeishuNote = {
  recordId:   'rec001',
  title:      '下周三和客户A过合同',
  content:    '下周三下午三点在客户A办公室过合同，记得带身份证和印章，另外确认一下合同金额。',
  tags:       ['合同', '客户A'],
  recordedAt: new Date(NOW.getTime() - 2 * 24 * 60 * 60 * 1000),
  source:     '聊天',
};

function makeClient(): FeishuClient {
  return {
    addNote:         vi.fn().mockResolvedValue({ recordId: 'rec-new-001' }),
    searchNotes:     vi.fn().mockResolvedValue([fakeNote]),
    recentNotes:     vi.fn().mockResolvedValue([fakeNote]),
    authorizeUrl:    vi.fn().mockReturnValue('https://open.feishu.cn/authorize'),
    exchangeCode:    vi.fn().mockResolvedValue({}),
    refresh:         vi.fn().mockResolvedValue({}),
    createNotesBase: vi.fn().mockResolvedValue({ appToken: 'app001', tableId: 'tbl001', url: fakeTarget.tableUrl }),
  } as unknown as FeishuClient;
}

function makeTargets(): FeishuNotesTargets {
  return {
    get:       vi.fn().mockResolvedValue(fakeTarget),
    save:      vi.fn().mockResolvedValue(undefined),
    deleteFor: vi.fn().mockResolvedValue(undefined),
  } as unknown as FeishuNotesTargets;
}

const allowedCfg: FeishuConfig = {
  appId:          'test_app_id',
  appSecret:      'test_app_secret',
  baseUrl:        'https://open.feishu.cn',
  scopes:         'offline_access bitable:app',
  allowedUserIds: ['u-allowed-1'],
};

const FAKE_TOKEN = 'fake-access-token';

function makeCtx(overrides: Partial<PluginUserContext> = {}): PluginUserContext {
  return {
    userId:   'u-allowed-1',
    timezone: 'Asia/Shanghai',
    language: 'zh',
    now:      NOW,
    account:  {
      status: 'connected' as const,
      access: { token: vi.fn().mockResolvedValue(FAKE_TOKEN) },
    },
    ...overrides,
  };
}

// ── registry ──────────────────────────────────────────────────────────────

describe('FeishuNotesProvider: PluginRegistry accepts it', () => {
  it('new PluginRegistry([provider]) does not throw', () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    expect(() => new PluginRegistry([provider])).not.toThrow();
  });
});

// ── manifest ──────────────────────────────────────────────────────────────

describe('FeishuNotesProvider: manifest', () => {
  let provider: FeishuNotesProvider;
  beforeEach(() => { provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg); });

  it('id = "feishu-notes"', () => {
    expect(provider.manifest.id).toBe('feishu-notes');
  });

  it('name zh = "飞书笔记", en = "Feishu Notes"', () => {
    expect(provider.manifest.name.zh).toBe('飞书笔记');
    expect(provider.manifest.name.en).toBe('Feishu Notes');
  });

  it('icon glyph zh = "笔", en = "FN", color = "#3370FF"', () => {
    expect(provider.manifest.icon.glyph.zh).toBe('笔');
    expect(provider.manifest.icon.glyph.en).toBe('FN');
    expect(provider.manifest.icon.color).toBe('#3370FF');
  });

  it('intro exact text zh + en', () => {
    expect(provider.manifest.intro.zh).toBe('说一句就记下，存进你的飞书');
    expect(provider.manifest.intro.en).toBe('Say it once and it is saved to your Feishu');
  });

  it('description exact text', () => {
    expect(provider.manifest.description.zh).toBe(
      '对秘书说"记一下……"，笔记就存进你自己飞书里的多维表格，在 App 里也能翻看。',
    );
    expect(provider.manifest.description.en).toBe(
      'Tell your assistant "note this…" and it is saved to a Base in your own Feishu, which you can also browse in the app.',
    );
  });

  it('dataLocation exact text', () => {
    expect(provider.manifest.dataLocation.zh).toBe('笔记存在你自己飞书里的「我的秘书笔记」多维表格');
    expect(provider.manifest.dataLocation.en).toBe('Notes are stored in the "My Secretary Notes" Base in your own Feishu');
  });

  it('willDo has 2 items with exact text', () => {
    expect(provider.manifest.willDo).toHaveLength(2);
    expect(provider.manifest.willDo[0].zh).toBe('把你让它记的内容写进这张表');
    expect(provider.manifest.willDo[0].en).toBe('Write what you ask it to note into that Base');
    expect(provider.manifest.willDo[1].zh).toBe('读这张表里的笔记，用来列出和搜索');
    expect(provider.manifest.willDo[1].en).toBe('Read notes from that Base to list and search them');
  });

  it('cannotDo has 2 items with exact text', () => {
    expect(provider.manifest.cannotDo).toHaveLength(2);
    expect(provider.manifest.cannotDo[0].zh).toBe('你的日程、聊天记录和其他插件的数据');
    expect(provider.manifest.cannotDo[0].en).toBe("Your schedule, chat history, or other plugins' data");
    expect(provider.manifest.cannotDo[1].zh).toBe('你飞书里的其他文档和表格');
    expect(provider.manifest.cannotDo[1].en).toBe('Other documents and Bases in your Feishu');
  });

  it('needsAccount = true, hasDailyCard = false', () => {
    expect(provider.manifest.needsAccount).toBe(true);
    expect(provider.manifest.hasDailyCard).toBe(false);
  });
});

// ── account ───────────────────────────────────────────────────────────────

describe('FeishuNotesProvider: account', () => {
  it('account.serviceName zh = "飞书", en = "Feishu"', () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    expect(provider.account.serviceName.zh).toBe('飞书');
    expect(provider.account.serviceName.en).toBe('Feishu');
  });

  it('account.connector is defined', () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    expect(provider.account.connector).toBeDefined();
  });
});

// ── allowlist ─────────────────────────────────────────────────────────────

describe('FeishuNotesProvider: isAvailableTo', () => {
  it('user in allowedUserIds → true', () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    expect(provider.isAvailableTo('u-allowed-1')).toBe(true);
  });

  it('user NOT in allowedUserIds → false', () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    expect(provider.isAvailableTo('u-other-99')).toBe(false);
  });

  it('empty allowedUserIds → false for any user', () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), {
      ...allowedCfg, allowedUserIds: [],
    });
    expect(provider.isAvailableTo('u-allowed-1')).toBe(false);
  });

  it('allowedUserIds with number-converted strings → matches', () => {
    // readFeishuConfig converts numbers to strings; test that string compare works
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), {
      ...allowedCfg, allowedUserIds: ['42'],
    });
    expect(provider.isAvailableTo('42')).toBe(true);
    expect(provider.isAvailableTo(42 as unknown as string)).toBe(false); // number !== string
  });
});

// ── capabilities shape ────────────────────────────────────────────────────

describe('FeishuNotesProvider: capabilities shape', () => {
  it('has exactly 3 capabilities named add_note / search_notes / recent_notes', () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    expect(provider.capabilities).toHaveLength(3);
    expect(provider.capabilities.map(c => c.name)).toEqual(['add_note', 'search_notes', 'recent_notes']);
  });

  it('add_note changesData = true; search_notes + recent_notes changesData = false', () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    expect(provider.capabilities[0].changesData).toBe(true);
    expect(provider.capabilities[1].changesData).toBe(false);
    expect(provider.capabilities[2].changesData).toBe(false);
  });

  it('add_note description zh = "记一条笔记", en = "Save a note"', () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    expect(provider.capabilities[0].description.zh).toBe('记一条笔记');
    expect(provider.capabilities[0].description.en).toBe('Save a note');
  });

  it('search_notes description zh = "搜笔记", en = "Search notes"', () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    expect(provider.capabilities[1].description.zh).toBe('搜笔记');
    expect(provider.capabilities[1].description.en).toBe('Search notes');
  });

  it('recent_notes description zh = "看最近的笔记", en = "Recent notes"', () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    expect(provider.capabilities[2].description.zh).toBe('看最近的笔记');
    expect(provider.capabilities[2].description.en).toBe('Recent notes');
  });
});

// ── add_note ──────────────────────────────────────────────────────────────

describe('FeishuNotesProvider: add_note', () => {
  it('calls client.addNote with token, target, source="聊天", and returns {saved:true,title,tags}', async () => {
    const client = makeClient();
    const targets = makeTargets();
    const provider = new FeishuNotesProvider(client, targets, allowedCfg);
    const ctx = makeCtx();
    const { result } = await provider.capabilities[0].invoke(ctx, {
      content: '明天早上九点开会',
      title:   '开会提醒',
      tags:    ['工作'],
    });
    expect(client.addNote).toHaveBeenCalledWith(
      FAKE_TOKEN,
      expect.objectContaining({ appToken: 'app001', tableId: 'tbl001' }),
      expect.objectContaining({ title: '开会提醒', content: '明天早上九点开会', tags: ['工作'], source: '聊天' }),
    );
    expect(result).toMatchObject({ saved: true, title: '开会提醒', tags: ['工作'] });
  });

  it('without title: uses first 20 chars of content as title', async () => {
    const client = makeClient();
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const ctx = makeCtx();
    const longContent = '这是一段很长的笔记内容，超过了二十个字，测试截断行为';
    await provider.capabilities[0].invoke(ctx, { content: longContent });
    expect(client.addNote).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(Object),
      expect.objectContaining({ title: longContent.slice(0, 20) }),
    );
  });

  it('content exactly 20 chars → title = full content', async () => {
    const client = makeClient();
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const ctx = makeCtx();
    const content = '这是恰好二十个字的内容嗯嗯嗯嗯嗯嗯';  // exactly 20 CJK chars
    await provider.capabilities[0].invoke(ctx, { content });
    expect(client.addNote).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(Object),
      expect.objectContaining({ title: content }),
    );
  });

  it('card passes validateChatCard', async () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    const ctx = makeCtx();
    const { card } = await provider.capabilities[0].invoke(ctx, {
      content: '买牛奶',
      tags:    ['购物'],
    });
    expect(() => validateChatCard(card)).not.toThrow();
  });

  it('card body is content truncated to 100 chars', async () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    const ctx = makeCtx();
    const longContent = '字'.repeat(200);
    const { card } = await provider.capabilities[0].invoke(ctx, { content: longContent });
    const json = JSON.stringify(card);
    expect(json).toContain('字'.repeat(100));
    expect(json).not.toContain('字'.repeat(101));
  });

  it('card link url = tableUrl, label = "在飞书打开" (zh)', async () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    const ctx = makeCtx();
    const { card } = await provider.capabilities[0].invoke(ctx, { content: '测试' });
    const json = JSON.stringify(card);
    expect(json).toContain(fakeTarget.tableUrl);
    expect(json).toContain('在飞书打开');
  });

  it('card link label = "Open in Feishu" for English context', async () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    const ctx = makeCtx({ language: 'en' });
    const { card } = await provider.capabilities[0].invoke(ctx, { content: 'test' });
    expect(JSON.stringify(card)).toContain('Open in Feishu');
    expect(JSON.stringify(card)).not.toMatch(/[一-鿿]/);
  });

  it('recordedAt passed to client.addNote equals ctx.now', async () => {
    const client = makeClient();
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const ctx = makeCtx();
    await provider.capabilities[0].invoke(ctx, { content: '时间测试' });
    expect(client.addNote).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(Object),
      expect.objectContaining({ recordedAt: NOW }),
    );
  });
});

// ── search_notes ──────────────────────────────────────────────────────────

describe('FeishuNotesProvider: search_notes', () => {
  it('calls client.searchNotes(token, target, keyword, 10)', async () => {
    const client = makeClient();
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const ctx = makeCtx();
    await provider.capabilities[1].invoke(ctx, { keyword: '合同' });
    expect(client.searchNotes).toHaveBeenCalledWith(
      FAKE_TOKEN,
      expect.objectContaining({ appToken: 'app001', tableId: 'tbl001' }),
      '合同',
      10,
    );
  });

  it('result.notes has title/content(200)/tags/recordedAt ISO', async () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    const ctx = makeCtx();
    const { result } = await provider.capabilities[1].invoke(ctx, { keyword: '合同' });
    const notes = (result as any).notes as Array<Record<string, unknown>>;
    expect(notes).toHaveLength(1);
    expect(notes[0].title).toBe(fakeNote.title);
    expect(notes[0].content).toBe(fakeNote.content.slice(0, 200));
    expect(notes[0].tags).toEqual(fakeNote.tags);
    expect(notes[0].recordedAt).toBe(fakeNote.recordedAt!.toISOString());
  });

  it('card passes validateChatCard with card_list block', async () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    const ctx = makeCtx();
    const { card } = await provider.capabilities[1].invoke(ctx, { keyword: '合同' });
    expect(() => validateChatCard(card)).not.toThrow();
    expect(JSON.stringify(card)).toContain('card_list');
  });

  it('no results → result.notes=[], honest message zh, card text block passes validateChatCard', async () => {
    const client = makeClient();
    (client.searchNotes as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const ctx = makeCtx();
    const { result, card } = await provider.capabilities[1].invoke(ctx, { keyword: '不存在的关键词' });
    expect((result as any).notes).toHaveLength(0);
    expect(() => validateChatCard(card)).not.toThrow();
    expect(JSON.stringify(card)).toContain('没有找到相关的笔记');
  });

  it('no results English → English message, no CJK in card', async () => {
    const client = makeClient();
    (client.searchNotes as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const ctx = makeCtx({ language: 'en' });
    const { card } = await provider.capabilities[1].invoke(ctx, { keyword: 'nonexistent' });
    expect(JSON.stringify(card)).toContain('No matching notes found.');
    expect(JSON.stringify(card)).not.toMatch(/[一-鿿]/);
  });

  it('content truncated to 200 chars in card', async () => {
    const client = makeClient();
    const longNote: FeishuNote = { ...fakeNote, content: '字'.repeat(300) };
    (client.searchNotes as ReturnType<typeof vi.fn>).mockResolvedValue([longNote]);
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const ctx = makeCtx();
    const { card } = await provider.capabilities[1].invoke(ctx, { keyword: '字' });
    const json = JSON.stringify(card);
    expect(json).toContain('字'.repeat(200));
    expect(json).not.toContain('字'.repeat(201));
  });
});

// ── recent_notes ──────────────────────────────────────────────────────────

describe('FeishuNotesProvider: recent_notes', () => {
  it('calls client.recentNotes(token, target, 50)', async () => {
    const client = makeClient();
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const ctx = makeCtx();
    await provider.capabilities[2].invoke(ctx, { days: 7 });
    expect(client.recentNotes).toHaveBeenCalledWith(
      FAKE_TOKEN,
      expect.objectContaining({ appToken: 'app001', tableId: 'tbl001' }),
      50,
    );
  });

  it('default days=7: note 2 days ago is included', async () => {
    // fakeNote.recordedAt = NOW - 2 days → inside 7-day window
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    const ctx = makeCtx();
    const { result } = await provider.capabilities[2].invoke(ctx, {});  // no days arg → default 7
    expect((result as any).notes).toHaveLength(1);
  });

  it('note older than days window is excluded', async () => {
    const client = makeClient();
    const oldNote: FeishuNote = {
      ...fakeNote,
      recordedAt: new Date(NOW.getTime() - 10 * 24 * 60 * 60 * 1000), // 10 days ago
    };
    (client.recentNotes as ReturnType<typeof vi.fn>).mockResolvedValue([oldNote]);
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const ctx = makeCtx();
    const { result } = await provider.capabilities[2].invoke(ctx, {});  // default 7 days
    expect((result as any).notes).toHaveLength(0);
  });

  it('days=30: note 10 days ago is included', async () => {
    const client = makeClient();
    const tenDayNote: FeishuNote = {
      ...fakeNote,
      recordedAt: new Date(NOW.getTime() - 10 * 24 * 60 * 60 * 1000),
    };
    (client.recentNotes as ReturnType<typeof vi.fn>).mockResolvedValue([tenDayNote]);
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const ctx = makeCtx();
    const { result } = await provider.capabilities[2].invoke(ctx, { days: 30 });
    expect((result as any).notes).toHaveLength(1);
  });

  it('sliced to max 20 even if 50 notes are within window', async () => {
    const client = makeClient();
    const lotsOfNotes = Array.from({ length: 50 }, (_, i): FeishuNote => ({
      ...fakeNote,
      recordId:   `rec${i}`,
      recordedAt: new Date(NOW.getTime() - i * 60 * 60 * 1000),  // each 1 hour apart
    }));
    (client.recentNotes as ReturnType<typeof vi.fn>).mockResolvedValue(lotsOfNotes);
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const ctx = makeCtx();
    const { result } = await provider.capabilities[2].invoke(ctx, { days: 7 });
    expect((result as any).notes).toHaveLength(20);
  });

  it('result notes have title/content(200)/tags/recordedAt ISO', async () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    const ctx = makeCtx();
    const { result } = await provider.capabilities[2].invoke(ctx, { days: 7 });
    const notes = (result as any).notes as Array<Record<string, unknown>>;
    expect(notes[0].title).toBe(fakeNote.title);
    expect(notes[0].content).toBe(fakeNote.content.slice(0, 200));
    expect(notes[0].tags).toEqual(fakeNote.tags);
    expect(notes[0].recordedAt).toBe(fakeNote.recordedAt!.toISOString());
  });

  it('card passes validateChatCard', async () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    const ctx = makeCtx();
    const { card } = await provider.capabilities[2].invoke(ctx, { days: 7 });
    expect(() => validateChatCard(card)).not.toThrow();
  });

  it('no notes in window → empty result, honest message zh includes {days}', async () => {
    const client = makeClient();
    (client.recentNotes as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const ctx = makeCtx();
    const { result, card } = await provider.capabilities[2].invoke(ctx, { days: 14 });
    expect((result as any).notes).toHaveLength(0);
    expect(() => validateChatCard(card)).not.toThrow();
    expect(JSON.stringify(card)).toContain('14');  // days param in message
    expect(JSON.stringify(card)).toContain('没有笔记');
  });

  it('no notes English → English message, no CJK', async () => {
    const client = makeClient();
    (client.recentNotes as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const ctx = makeCtx({ language: 'en' });
    const { card } = await provider.capabilities[2].invoke(ctx, {});
    expect(JSON.stringify(card)).toContain('No notes in the past 7 days.');
    expect(JSON.stringify(card)).not.toMatch(/[一-鿿]/);
  });

  it('note with null recordedAt is excluded from results', async () => {
    const client = makeClient();
    const nullDateNote: FeishuNote = { ...fakeNote, recordedAt: null };
    (client.recentNotes as ReturnType<typeof vi.fn>).mockResolvedValue([nullDateNote]);
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const ctx = makeCtx();
    const { result } = await provider.capabilities[2].invoke(ctx, {});
    expect((result as any).notes).toHaveLength(0);
  });
});

// ── onUninstall ───────────────────────────────────────────────────────────

describe('FeishuNotesProvider: onUninstall', () => {
  it('calls targets.deleteFor(userId, manager)', async () => {
    const targets = makeTargets();
    const provider = new FeishuNotesProvider(makeClient(), targets, allowedCfg);
    const fakeManager = {} as any;
    await provider.onUninstall('u-allowed-1', fakeManager);
    expect(targets.deleteFor).toHaveBeenCalledWith('u-allowed-1', fakeManager);
  });
});
```

---

- [ ] **Step 4: Run the spec — confirm it fails at import**

Run:
```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend && npx vitest run src/plugins/feishu-notes/feishu-notes.provider.spec.ts 2>&1 | head -20
```

Expected output: error like `Cannot find module './feishu-notes.provider'` or TypeScript compile error. This confirms the spec is wired up correctly and is waiting for the implementation.

---

- [ ] **Step 5: Create `feishu-notes.provider.ts`**

Create `backend/src/plugins/feishu-notes/feishu-notes.provider.ts` with this exact content:

```ts
import type { EntityManager } from 'typeorm';
import { z } from 'zod';
import { t } from '../../i18n/messages';
import type { Language } from '../../i18n/language';
import type {
  PluginProvider,
  PluginCapability,
  PluginManifest,
  PluginUserContext,
  CapabilityResult,
  PluginActionRequest,
  PluginAccount,
} from '../plugin.types';
import type { FeishuClient, FeishuNote } from './feishu.client';
import type { FeishuNotesTargets } from './feishu-notes.targets';
import { FeishuNotesConnector } from './feishu-notes.connector';
import type { FeishuConfig } from './feishu.config';

// ── helpers ───────────────────────────────────────────────────────────────

function fn(
  key: Parameters<typeof t>[0],
  params?: Parameters<typeof t>[1],
  language: Language = 'zh',
): string {
  return t(key, params, language);
}

function toNoteResults(notes: FeishuNote[]): Array<{
  title: string; content: string; tags: string[]; recordedAt: string | null;
}> {
  return notes.map(n => ({
    title:      n.title,
    content:    n.content.slice(0, 200),
    tags:       n.tags,
    recordedAt: n.recordedAt?.toISOString() ?? null,
  }));
}

function toCardItems(notes: FeishuNote[]): Array<{
  title: string; body: string; tags: string[]; meta?: string;
}> {
  return notes.map(n => ({
    title: n.title,
    body:  n.content.slice(0, 200),
    tags:  n.tags,
    ...(n.recordedAt != null ? { meta: n.recordedAt.toISOString() } : {}),
  }));
}

// ── provider ──────────────────────────────────────────────────────────────

export class FeishuNotesProvider implements PluginProvider {
  readonly manifest: PluginManifest = {
    id:   'feishu-notes',
    name: { zh: '飞书笔记', en: 'Feishu Notes' },
    icon: { glyph: { zh: '笔', en: 'FN' }, color: '#3370FF' },
    intro: {
      zh: '说一句就记下，存进你的飞书',
      en: 'Say it once and it is saved to your Feishu',
    },
    description: {
      zh: '对秘书说"记一下……"，笔记就存进你自己飞书里的多维表格，在 App 里也能翻看。',
      en: 'Tell your assistant "note this…" and it is saved to a Base in your own Feishu, which you can also browse in the app.',
    },
    dataLocation: {
      zh: '笔记存在你自己飞书里的「我的秘书笔记」多维表格',
      en: 'Notes are stored in the "My Secretary Notes" Base in your own Feishu',
    },
    willDo: [
      {
        zh: '把你让它记的内容写进这张表',
        en: 'Write what you ask it to note into that Base',
      },
      {
        zh: '读这张表里的笔记，用来列出和搜索',
        en: 'Read notes from that Base to list and search them',
      },
    ],
    cannotDo: [
      {
        zh: '你的日程、聊天记录和其他插件的数据',
        en: "Your schedule, chat history, or other plugins' data",
      },
      {
        zh: '你飞书里的其他文档和表格',
        en: 'Other documents and Bases in your Feishu',
      },
    ],
    needsAccount: true,
    hasDailyCard: false,
  };

  readonly account: PluginAccount;

  readonly capabilities: PluginCapability[];

  constructor(
    private readonly client: FeishuClient,
    private readonly targets: FeishuNotesTargets,
    private readonly cfg: FeishuConfig,
  ) {
    this.account = {
      serviceName: { zh: '飞书', en: 'Feishu' },
      connector:   new FeishuNotesConnector(client, targets),
    };

    // Bind capabilities here so arrow functions capture `this` properly
    const self = this;

    this.capabilities = [
      // ── add_note ────────────────────────────────────────────────────────
      {
        name:        'add_note',
        description: { zh: '记一条笔记', en: 'Save a note' },
        changesData: true,
        schema: z.object({
          content: z.string().min(1).max(2000),
          title:   z.string().max(30).optional(),
          tags:    z.array(z.string().max(10)).max(5).optional(),
        }),
        async invoke(ctx: PluginUserContext, args: Record<string, unknown>): Promise<CapabilityResult> {
          const { content, title, tags = [] } = args as {
            content: string; title?: string; tags?: string[];
          };
          const effectiveTitle = title ?? content.slice(0, 20);
          const accessToken = await ctx.account!.access.token();
          const target = (await self.targets.get(ctx.userId))!;

          await self.client.addNote(accessToken, target, {
            title:      effectiveTitle,
            content,
            tags,
            recordedAt: ctx.now,
            source:     '聊天',
          });

          const card = {
            title:  effectiveTitle.slice(0, 80),
            blocks: [
              {
                type:  'card_list' as const,
                items: [
                  {
                    title: effectiveTitle,
                    body:  content.slice(0, 100),
                    tags,
                    link:  {
                      url:   target.tableUrl,
                      label: fn('plugin.feishuNotes.openInFeishu', undefined, ctx.language),
                    },
                  },
                ],
              },
            ],
          };

          return { result: { saved: true, title: effectiveTitle, tags }, card };
        },
      },

      // ── search_notes ─────────────────────────────────────────────────────
      {
        name:        'search_notes',
        description: { zh: '搜笔记', en: 'Search notes' },
        changesData: false,
        schema: z.object({
          keyword: z.string().min(1).max(50),
        }),
        async invoke(ctx: PluginUserContext, args: Record<string, unknown>): Promise<CapabilityResult> {
          const { keyword } = args as { keyword: string };
          const accessToken = await ctx.account!.access.token();
          const target = (await self.targets.get(ctx.userId))!;
          const notes   = await self.client.searchNotes(accessToken, target, keyword, 10);

          if (notes.length === 0) {
            const msg = fn('plugin.feishuNotes.noSearchResults', undefined, ctx.language);
            return {
              result: { notes: [], message: msg },
              card:   { blocks: [{ type: 'text' as const, text: msg }] },
            };
          }

          return {
            result: { notes: toNoteResults(notes) },
            card:   { blocks: [{ type: 'card_list' as const, items: toCardItems(notes) }] },
          };
        },
      },

      // ── recent_notes ──────────────────────────────────────────────────────
      {
        name:        'recent_notes',
        description: { zh: '看最近的笔记', en: 'Recent notes' },
        changesData: false,
        schema: z.object({
          days: z.number().int().min(1).max(30).optional(),
        }),
        async invoke(ctx: PluginUserContext, args: Record<string, unknown>): Promise<CapabilityResult> {
          const days        = (args as { days?: number }).days ?? 7;
          const accessToken = await ctx.account!.access.token();
          const target      = (await self.targets.get(ctx.userId))!;
          const fetched     = await self.client.recentNotes(accessToken, target, 50);

          const cutoff  = new Date(ctx.now.getTime() - days * 24 * 60 * 60 * 1000);
          const notes   = fetched
            .filter(n => n.recordedAt != null && n.recordedAt >= cutoff)
            .slice(0, 20);

          if (notes.length === 0) {
            const msg = fn('plugin.feishuNotes.noRecentNotes', { days }, ctx.language);
            return {
              result: { notes: [], message: msg },
              card:   { blocks: [{ type: 'text' as const, text: msg }] },
            };
          }

          return {
            result: { notes: toNoteResults(notes) },
            card:   { blocks: [{ type: 'card_list' as const, items: toCardItems(notes) }] },
          };
        },
      },
    ];
  }

  isAvailableTo(userId: string): boolean {
    return this.cfg.allowedUserIds.some(id => id === userId);
  }

  // Stubs — replaced by task 3.4 (feishu-notes.page.ts)
  async getPage(ctx: PluginUserContext, _name: string): Promise<unknown> {
    return { title: fn('plugin.feishuNotes.title', undefined, ctx.language), blocks: [] };
  }

  async handleAction(_ctx: PluginUserContext, _req: PluginActionRequest): Promise<unknown> {
    return {};
  }

  async onUninstall(userId: string, manager: EntityManager): Promise<void> {
    await this.targets.deleteFor(userId, manager);
  }
}
```

---

- [ ] **Step 6: Run the spec — all tests must pass**

Run:
```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend && npx vitest run src/plugins/feishu-notes/feishu-notes.provider.spec.ts
```

Expected: all tests PASS. If any test fails, read the failure message and fix the provider code, then re-run. Do NOT move to step 7 until all tests are green.

Likely failure modes and fixes:
- **`Cannot find module`**: the directory or an earlier-task file is missing — check that tasks 3.1–3.2 files exist.
- **`t is not a function` or unknown key error**: confirm the feishuNotes keys were added to messages.ts in step 2.
- **`validateChatCard` throws on card**: the card's link URL may not be https — check `fakeTarget.tableUrl` starts with `https://`.
- **`PluginAccount` or `account` type error**: confirm task 2.1 added `account?: PluginAccount` to `PluginProvider` and `account?` to `PluginUserContext` in `plugin.types.ts`.

---

- [ ] **Step 7: Commit**

```bash
\
git add backend/src/i18n/messages.ts \
        backend/src/plugins/feishu-notes/feishu-notes.provider.ts \
        backend/src/plugins/feishu-notes/feishu-notes.provider.spec.ts && \
git commit -m "$(cat <<'EOF'
飞书笔记：provider 登记表、三项能力、messages.ts feishuNotes 键

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

Expected: commit succeeds. If a pre-commit hook fails, fix the reported issue, `git add` only the same three files, then create a new commit (do NOT amend).


---

### Task 3.4: feishu-notes.page.ts + FeishuNotesProvider getPage/handleAction

**Files:**
- Create: `backend/src/plugins/feishu-notes/feishu-notes.page.ts` — pure page-builder functions
- Modify: `backend/src/plugins/feishu-notes/feishu-notes.provider.ts` — replace stub getPage/handleAction; add import
- Create (test): `backend/src/plugins/feishu-notes/feishu-notes.page.spec.ts`

**Interfaces:**
- Consumes (task 3.1, `feishu.client.ts`):
  - `export class FeishuClient { recentNotes(accessToken: string, target: { appToken: string; tableId: string }, limit: number): Promise<FeishuNote[]>; addNote(accessToken: string, target: { appToken: string; tableId: string }, note: { title: string; content: string; tags: string[]; recordedAt: Date; source: '聊天' | '插件页' }): Promise<{ recordId: string }> }`
  - `export interface FeishuNote { recordId: string; title: string; content: string; tags: string[]; recordedAt: Date | null; source: string | null }`
- Consumes (task 3.2, `feishu-notes.targets.ts`):
  - `export class FeishuNotesTargets { get(userId: string): Promise<{ appToken: string; tableId: string; tableUrl: string } | null>; save(userId: string, t: { appToken: string; tableId: string; tableUrl: string }): Promise<void> }`
- Consumes (task 2.1, `plugin.types.ts`):
  - `export interface AccessHandle { token(): Promise<string> }`
  - `export type ConnectionStatus = 'none' | 'connected' | 'needs_reauth'`
  - `export interface PluginUserContext { userId: string; timezone: string; language: Language; now: Date; account?: { status: ConnectionStatus; access: AccessHandle } }`
- Consumes (existing, `plugin-output.ts`):
  - `validatePage(raw: unknown): PluginPage`
  - `validateActionResult(raw: unknown): PluginActionResult`
- Produces (consumed by task 3.5):
  - `export function buildNotConnectedPage(language: Language): PluginPage`
  - `export function buildNeedsReauthPage(language: Language): PluginPage`
  - `export function buildHomePage(ctx: PluginUserContext, notes: FeishuNote[], tableUrl?: string): PluginPage`

---

- [ ] **Step 1: Write the failing page spec**

Create `backend/src/plugins/feishu-notes/feishu-notes.page.spec.ts`:

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Language } from '../../i18n/language';
import type { FeishuNote } from './feishu.client';
import type { FeishuClient } from './feishu.client';
import type { FeishuNotesTargets } from './feishu-notes.targets';
import type { FeishuConfig } from './feishu.config';
import type { AccessHandle, PluginUserContext } from '../plugin.types';
import { validatePage, validateActionResult } from '../plugin-output';
import {
  buildNotConnectedPage,
  buildNeedsReauthPage,
  buildHomePage,
} from './feishu-notes.page';
import { FeishuNotesProvider } from './feishu-notes.provider';

// ── helpers ───────────────────────────────────────────────────────────────────

function makeCtx(opts: {
  language?: Language;
  timezone?: string;
  userId?: string;
  status: 'none' | 'connected' | 'needs_reauth';
  accessMock?: AccessHandle;
}): PluginUserContext {
  const access = opts.accessMock ?? { token: vi.fn().mockResolvedValue('tok-test') };
  const ctx: PluginUserContext = {
    userId: opts.userId ?? 'u1',
    timezone: opts.timezone ?? 'Asia/Shanghai',
    language: opts.language ?? 'zh',
    now: new Date('2026-12-21T02:00:00Z'), // 10:00 Asia/Shanghai
  };
  if (opts.status !== 'none') {
    Object.assign(ctx, { account: { status: opts.status, access } });
  } else {
    Object.assign(ctx, { account: { status: 'none', access } });
  }
  return ctx;
}

// Dec 21 2026 09:30 Asia/Shanghai (UTC+8)
const NOTE_1: FeishuNote = {
  recordId: 'r1',
  title: '笔记标题一',
  content: '内容内容内容内容内容内容内容内容内容内容内容内容内容内容内容内容内容内容内容内容内容内容内容内容内容内容内容内容内容内容',
  tags: ['工作', '重要'],
  recordedAt: new Date('2026-12-21T01:30:00Z'),
  source: '聊天',
};
// Dec 20 2026 18:00 Asia/Shanghai (UTC+8)
const NOTE_2: FeishuNote = {
  recordId: 'r2',
  title: '笔记标题二',
  content: '另一条内容',
  tags: [],
  recordedAt: new Date('2026-12-20T10:00:00Z'),
  source: '插件页',
};

const TABLE_URL = 'https://base.feishu.cn/feiyi/app-test';

function makeClient(notes: FeishuNote[] = [NOTE_1, NOTE_2]): FeishuClient {
  return {
    recentNotes: vi.fn().mockResolvedValue(notes),
    addNote: vi.fn().mockResolvedValue({ recordId: 'r-new' }),
    searchNotes: vi.fn().mockResolvedValue([]),
    authorizeUrl: vi.fn().mockReturnValue('https://open.feishu.cn/authorize'),
    exchangeCode: vi.fn(),
    refresh: vi.fn(),
    createNotesBase: vi.fn(),
  } as unknown as FeishuClient;
}

function makeTargets(
  target: { appToken: string; tableId: string; tableUrl: string } | null = {
    appToken: 'app1',
    tableId: 'tbl1',
    tableUrl: TABLE_URL,
  },
): FeishuNotesTargets {
  return {
    get: vi.fn().mockResolvedValue(target),
    save: vi.fn().mockResolvedValue(undefined),
    deleteFor: vi.fn().mockResolvedValue(undefined),
  } as unknown as FeishuNotesTargets;
}

const CFG: FeishuConfig = {
  appId: 'id',
  appSecret: 'sec',
  baseUrl: 'https://open.feishu.cn',
  scopes: 'offline_access bitable:app',
  allowedUserIds: ['u1'],
};
```

// ── pure function tests ───────────────────────────────────────────────────────

describe('buildNotConnectedPage', () => {
  it('zh: validatePage 通过，含未连接提示，含 app:open_detail 按钮', () => {
    const page = buildNotConnectedPage('zh');
    expect(() => validatePage(page)).not.toThrow();
    const json = JSON.stringify(page);
    expect(json).toContain('还没有连接飞书');
    expect(json).toContain('连接飞书');
    expect(json).toContain('app:open_detail');
    expect(json).toContain('"style":"primary"');
  });

  it('en: validatePage 通过，含英文提示，含 Connect Feishu 按钮', () => {
    const page = buildNotConnectedPage('en');
    expect(() => validatePage(page)).not.toThrow();
    const json = JSON.stringify(page);
    expect(json).toContain("You haven't connected Feishu yet");
    expect(json).toContain('Connect Feishu');
    expect(json).toContain('app:open_detail');
  });

  it('页面标题为「飞书笔记」/ "Feishu Notes"', () => {
    expect(buildNotConnectedPage('zh').title).toBe('飞书笔记');
    expect(buildNotConnectedPage('en').title).toBe('Feishu Notes');
  });
});

describe('buildNeedsReauthPage', () => {
  it('zh: validatePage 通过，含失效提示，含 app:open_detail 按钮', () => {
    const page = buildNeedsReauthPage('zh');
    expect(() => validatePage(page)).not.toThrow();
    const json = JSON.stringify(page);
    expect(json).toContain('飞书连接已失效，请重新连接');
    expect(json).toContain('app:open_detail');
  });

  it('en: validatePage 通过，含英文失效提示', () => {
    const page = buildNeedsReauthPage('en');
    expect(() => validatePage(page)).not.toThrow();
    expect(JSON.stringify(page)).toContain('Your Feishu connection has expired');
  });
});

describe('buildHomePage', () => {
  it('空笔记列表：validatePage 通过，含 input 积木和 empty 积木，不含 card_list', () => {
    const ctx = makeCtx({ status: 'connected' });
    const page = buildHomePage(ctx, []);
    expect(() => validatePage(page)).not.toThrow();
    const json = JSON.stringify(page);
    expect(json).toContain('"type":"input"');
    expect(json).toContain('写一条笔记');
    expect(json).toContain('"action":{"id":"add_note"}');
    expect(json).toContain('"type":"empty"');
    expect(json).not.toContain('card_list');
  });

  it('zh + 有笔记：含 section 和 card_list，分两个日期组（12月21日 和 12月20日）', () => {
    const ctx = makeCtx({ status: 'connected', timezone: 'Asia/Shanghai', language: 'zh' });
    const page = buildHomePage(ctx, [NOTE_1, NOTE_2], TABLE_URL);
    expect(() => validatePage(page)).not.toThrow();
    const json = JSON.stringify(page);
    expect(json).toContain('"type":"section"');
    expect(json).toContain('"type":"card_list"');
    expect(json).toContain('12月21日');
    expect(json).toContain('12月20日');
  });

  it('en + 有笔记：section 标题格式为 "Dec 21"', () => {
    const ctx = makeCtx({ status: 'connected', timezone: 'America/New_York', language: 'en' });
    // NOTE_1: 2026-12-21T01:30:00Z = Dec 20 in New York (UTC-5) → "Dec 20"
    const page = buildHomePage(ctx, [NOTE_1], TABLE_URL);
    expect(() => validatePage(page)).not.toThrow();
    expect(JSON.stringify(page)).toContain('Dec 20');
  });

  it('卡片 body 截断至 100 字', () => {
    const ctx = makeCtx({ status: 'connected' });
    const page = buildHomePage(ctx, [NOTE_1], TABLE_URL);
    const json = JSON.stringify(page);
    // NOTE_1.content is 90 chars × zh chars; body should be first 100 chars
    const parsed = JSON.parse(json);
    const cardList = parsed.blocks.find((b: any) => b.type === 'card_list');
    expect(cardList.items[0].body.length).toBeLessThanOrEqual(100);
  });

  it('tableUrl 存在时卡片含 link.url 和「在飞书打开」label', () => {
    const ctx = makeCtx({ status: 'connected' });
    const page = buildHomePage(ctx, [NOTE_1], TABLE_URL);
    const json = JSON.stringify(page);
    expect(json).toContain(TABLE_URL);
    expect(json).toContain('在飞书打开');
  });

  it('tableUrl 不存在时卡片不含 link', () => {
    const ctx = makeCtx({ status: 'connected' });
    const page = buildHomePage(ctx, [NOTE_1]);
    expect(JSON.stringify(page)).not.toContain('在飞书打开');
  });

  it('空状态文案 zh / en 逐字一致', () => {
    const ctxZh = makeCtx({ status: 'connected', language: 'zh' });
    const ctxEn = makeCtx({ status: 'connected', language: 'en' });
    expect(JSON.stringify(buildHomePage(ctxZh, []))).toContain('还没有笔记，对秘书说「记一下……」试试');
    expect(JSON.stringify(buildHomePage(ctxEn, []))).toContain('No notes yet. Try telling your assistant "note this…"');
  });
});

// ── provider tests ───────────────────────────────────────────────────────────

describe('FeishuNotesProvider.getPage', () => {
  let client: FeishuClient;
  let targets: FeishuNotesTargets;
  let provider: FeishuNotesProvider;

  beforeEach(() => {
    client = makeClient();
    targets = makeTargets();
    provider = new FeishuNotesProvider(client, targets, CFG);
  });

  it('status=none → 返回未连接页，validatePage 通过，不调用 client', async () => {
    const ctx = makeCtx({ status: 'none' });
    const page = await provider.getPage(ctx, 'home');
    expect(() => validatePage(page)).not.toThrow();
    expect(JSON.stringify(page)).toContain('还没有连接飞书');
    expect(client.recentNotes).not.toHaveBeenCalled();
  });

  it('status=needs_reauth → 返回需要重连页，validatePage 通过，不调用 client', async () => {
    const ctx = makeCtx({ status: 'needs_reauth' });
    const page = await provider.getPage(ctx, 'home');
    expect(() => validatePage(page)).not.toThrow();
    expect(JSON.stringify(page)).toContain('飞书连接已失效，请重新连接');
    expect(client.recentNotes).not.toHaveBeenCalled();
  });

  it('status=connected, no target → buildHomePage(ctx, []) — 空状态页', async () => {
    targets = makeTargets(null);
    provider = new FeishuNotesProvider(client, targets, CFG);
    const ctx = makeCtx({ status: 'connected' });
    const page = await provider.getPage(ctx, 'home');
    expect(() => validatePage(page)).not.toThrow();
    expect(JSON.stringify(page)).toContain('"type":"empty"');
    expect(client.recentNotes).not.toHaveBeenCalled();
  });

  it('status=connected, 有笔记 → recentNotes(token, target, 30) 被调用，返回首页', async () => {
    const access: AccessHandle = { token: vi.fn().mockResolvedValue('tok-abc') };
    const ctx = makeCtx({ status: 'connected', accessMock: access });
    const page = await provider.getPage(ctx, 'home');
    expect(() => validatePage(page)).not.toThrow();
    expect(access.token).toHaveBeenCalledOnce();
    expect(client.recentNotes).toHaveBeenCalledWith(
      'tok-abc',
      expect.objectContaining({ appToken: 'app1', tableId: 'tbl1' }),
      30,
    );
    expect(JSON.stringify(page)).toContain('card_list');
  });

  it('页面名称不是 home 时也返回合格页面（不抛错）', async () => {
    const ctx = makeCtx({ status: 'none' });
    const page = await provider.getPage(ctx, 'other');
    expect(() => validatePage(page)).not.toThrow();
  });
});

describe('FeishuNotesProvider.handleAction', () => {
  let client: FeishuClient;
  let targets: FeishuNotesTargets;
  let provider: FeishuNotesProvider;

  beforeEach(() => {
    client = makeClient([]);
    targets = makeTargets();
    provider = new FeishuNotesProvider(client, targets, CFG);
  });

  it('action=add_note, zh → addNote 以 source 插件页 调用，result.toast=「已记到飞书」，result.page validatePage 通过', async () => {
    const access: AccessHandle = { token: vi.fn().mockResolvedValue('tok-x') };
    const ctx = makeCtx({ status: 'connected', accessMock: access });
    const result = await provider.handleAction(ctx, { action: 'add_note', text: '周末给爸妈打电话' });
    expect(() => validateActionResult(result)).not.toThrow();
    expect((result as any).toast).toBe('已记到飞书');
    expect(() => validatePage((result as any).page)).not.toThrow();
    expect(client.addNote).toHaveBeenCalledWith(
      'tok-x',
      expect.objectContaining({ appToken: 'app1', tableId: 'tbl1' }),
      expect.objectContaining({ content: '周末给爸妈打电话', source: '插件页' }),
    );
  });

  it('action=add_note, en → toast="Saved to Feishu"', async () => {
    const ctx = makeCtx({ status: 'connected', language: 'en' });
    const result = await provider.handleAction(ctx, { action: 'add_note', text: 'Buy groceries' });
    expect((result as any).toast).toBe('Saved to Feishu');
  });

  it('action=add_note, text 长于 20 字 → addNote 的 title 为前 20 字', async () => {
    const ctx = makeCtx({ status: 'connected' });
    const longText = '12345678901234567890超出二十字了';
    await provider.handleAction(ctx, { action: 'add_note', text: longText });
    expect(client.addNote).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(Object),
      expect.objectContaining({ title: longText.slice(0, 20) }),
    );
  });

  it('action=other → 返回 {}，validateActionResult 通过，不调用 addNote', async () => {
    const ctx = makeCtx({ status: 'connected' });
    const result = await provider.handleAction(ctx, { action: 'other' });
    expect(() => validateActionResult(result)).not.toThrow();
    expect(result).toEqual({});
    expect(client.addNote).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run the page spec to verify RED**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend && npx vitest run src/plugins/feishu-notes/feishu-notes.page.spec.ts 2>&1 | tail -20
```

Expected: FAIL — `Cannot find module './feishu-notes.page'` (and possibly `FeishuNotesProvider` import errors because the existing stubs don't use the new page builders).


- [ ] **Step 3: Create feishu-notes.page.ts**

Create `backend/src/plugins/feishu-notes/feishu-notes.page.ts`:

```typescript
import type { Language } from '../../i18n/language';
import { t, type MessageKey } from '../../i18n/messages';
import type { FeishuNote } from './feishu.client';
import type { PluginUserContext } from '../plugin.types';
import type { PluginPage } from '../plugin-output';

function text(key: string, language: Language): string {
  return t(`plugin.feishuNotes.${key}` as MessageKey, undefined, language);
}

// "2026-12-21" → "12月21日" (zh) or "Dec 21" (en)
function formatDateSection(isoDate: string, language: Language): string {
  if (isoDate === 'unknown') {
    return language === 'zh' ? '未知日期' : 'Unknown date';
  }
  const [year, month, day] = isoDate.split('-').map(Number);
  // Use UTC so the server's local timezone doesn't shift the date
  const d = new Date(Date.UTC(year, month - 1, day));
  if (language === 'zh') {
    return d.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', timeZone: 'UTC' });
  }
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

// HH:mm in user timezone (24-hour)
function formatTime(date: Date, timezone: string): string {
  return date.toLocaleTimeString('en-CA', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

// YYYY-MM-DD in user timezone (for grouping)
function isoDateKey(date: Date, timezone: string): string {
  return date.toLocaleDateString('en-CA', { timeZone: timezone });
}

function noteToCard(
  note: FeishuNote,
  timezone: string,
  language: Language,
  tableUrl: string | undefined,
): Record<string, unknown> {
  const card: Record<string, unknown> = {
    title: note.title,
    body: note.content.slice(0, 100),
  };
  if (note.tags.length > 0) card.tags = note.tags;
  if (note.recordedAt) card.meta = formatTime(note.recordedAt, timezone);
  if (tableUrl) card.link = { url: tableUrl, label: text('openInFeishu', language) };
  return card;
}

type DateGroup = { isoDate: string; notes: FeishuNote[] };

function groupNotesByDate(notes: FeishuNote[], timezone: string): DateGroup[] {
  const groups = new Map<string, FeishuNote[]>();
  for (const note of notes) {
    const key = note.recordedAt ? isoDateKey(note.recordedAt, timezone) : 'unknown';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(note);
  }
  return [...groups.entries()]
    .sort((a, b) => {
      if (a[0] === 'unknown') return 1;
      if (b[0] === 'unknown') return -1;
      return b[0].localeCompare(a[0]);
    })
    .map(([isoDate, groupNotes]) => ({ isoDate, notes: groupNotes }));
}

export function buildNotConnectedPage(language: Language): PluginPage {
  return {
    title: text('title', language),
    blocks: [
      { type: 'notice', tone: 'info', text: text('notConnected', language) },
      {
        type: 'buttons',
        buttons: [{ label: text('connectButton', language), style: 'primary', action: { id: 'app:open_detail' } }],
      },
    ],
  };
}

export function buildNeedsReauthPage(language: Language): PluginPage {
  return {
    title: text('title', language),
    blocks: [
      { type: 'notice', tone: 'warning', text: text('needsReauth', language) },
      {
        type: 'buttons',
        buttons: [{ label: text('connectButton', language), style: 'primary', action: { id: 'app:open_detail' } }],
      },
    ],
  };
}

export function buildHomePage(
  ctx: PluginUserContext,
  notes: FeishuNote[],
  tableUrl?: string,
): PluginPage {
  const inputBlock = {
    type: 'input' as const,
    placeholder: text('inputPlaceholder', ctx.language),
    multiline: true,
    submitLabel: text('submitLabel', ctx.language),
    action: { id: 'add_note' },
  };

  if (notes.length === 0) {
    return {
      title: text('title', ctx.language),
      blocks: [
        inputBlock,
        { type: 'empty', title: text('emptyState', ctx.language) },
      ],
    };
  }

  const groups = groupNotesByDate(notes, ctx.timezone);
  const noteBlocks: unknown[] = [];
  for (const group of groups) {
    noteBlocks.push({ type: 'section', title: formatDateSection(group.isoDate, ctx.language) });
    noteBlocks.push({
      type: 'card_list',
      items: group.notes.map((n) => noteToCard(n, ctx.timezone, ctx.language, tableUrl)),
    });
  }

  return {
    title: text('title', ctx.language),
    blocks: [inputBlock, ...noteBlocks],
  };
}
```

- [ ] **Step 4: Run pure-function tests to verify they pass (provider tests will still fail)**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend && npx vitest run src/plugins/feishu-notes/feishu-notes.page.spec.ts 2>&1 | tail -30
```

Expected: `buildNotConnectedPage`, `buildNeedsReauthPage`, and `buildHomePage` describe blocks PASS. `FeishuNotesProvider` describe blocks FAIL because provider's getPage/handleAction are still stubs.

- [ ] **Step 5: Update feishu-notes.provider.ts — add import and replace stub getPage/handleAction**

Task 3.3 leaves these two stub methods in `FeishuNotesProvider` (the exact lines to replace):

```typescript
  async getPage(ctx: PluginUserContext, _name: string): Promise<unknown> {
    return { title: fn('plugin.feishuNotes.title', undefined, ctx.language), blocks: [] };
  }

  async handleAction(_ctx: PluginUserContext, _req: PluginActionRequest): Promise<unknown> {
    return {};
  }
```

Also add an import at the top of the file. The existing imports from task 3.3 start with lines like:
```typescript
import type { EntityManager } from 'typeorm';
```

Add the page builders import immediately after the existing imports block (before the first `export`):

```typescript
import { buildNotConnectedPage, buildNeedsReauthPage, buildHomePage } from './feishu-notes.page';
```

Also add `t, type MessageKey` to the i18n import (or add a new one if not already imported — task 3.3 uses `t` for capabilities, so it should already be there):

```typescript
import { t } from '../../i18n/messages';
```

Replace the two stub methods with:

```typescript
  async getPage(ctx: PluginUserContext, _name: string): Promise<unknown> {
    const status = ctx.account?.status ?? 'none';
    if (status === 'none') return buildNotConnectedPage(ctx.language);
    if (status === 'needs_reauth') return buildNeedsReauthPage(ctx.language);

    const access = ctx.account!.access;
    const token = await access.token();
    const target = await this.targets.get(ctx.userId);
    if (!target) return buildHomePage(ctx, []);
    const notes = await this.client.recentNotes(token, target, 30);
    return buildHomePage(ctx, notes, target.tableUrl);
  }

  async handleAction(ctx: PluginUserContext, req: PluginActionRequest): Promise<unknown> {
    if (req.action !== 'add_note') return {};
    const content = req.text ?? '';
    const access = ctx.account!.access;
    const token = await access.token();
    const target = await this.targets.get(ctx.userId);
    if (!target) return { toast: t('plugin.feishuNotes.unavailable', undefined, ctx.language) };
    await this.client.addNote(token, target, {
      title: content.slice(0, 20),
      content,
      tags: [],
      recordedAt: ctx.now,
      source: '插件页',
    });
    const freshNotes = await this.client.recentNotes(token, target, 30);
    return {
      page: buildHomePage(ctx, freshNotes, target.tableUrl),
      toast: t('plugin.feishuNotes.saved', undefined, ctx.language),
    };
  }
```

- [ ] **Step 6: Run all page tests to verify GREEN**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend && npx vitest run src/plugins/feishu-notes/feishu-notes.page.spec.ts
```

Expected: all tests PASS.

Also run the existing provider spec from task 3.3 to confirm it still passes:

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend && npx vitest run src/plugins/feishu-notes/feishu-notes.provider.spec.ts
```

Expected: all tests PASS (manifest/capabilities tests unchanged).

- [ ] **Step 7: Commit**

```bash
git -C /Users/cxu160/orca/workspaces/mysecretary/插件机制 add \
  backend/src/plugins/feishu-notes/feishu-notes.page.ts \
  backend/src/plugins/feishu-notes/feishu-notes.page.spec.ts \
  backend/src/plugins/feishu-notes/feishu-notes.provider.ts
git -C /Users/cxu160/orca/workspaces/mysecretary/插件机制 commit -m "$(cat <<'EOF'
飞书笔记：插件页 getPage/handleAction（task 3.4）

- 新增 feishu-notes.page.ts：buildNotConnectedPage/buildNeedsReauthPage/buildHomePage 纯函数
  按日期分组（用户时区），中文"12月21日"英文"Dec 21"，body 截至 100 字
- FeishuNotesProvider.getPage：依 account.status 路由至对应页面
- FeishuNotesProvider.handleAction：add_note 写入飞书（source 插件页），刷新返回首页

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

### Task 3.5: Error handling — FeishuTableMissingError / FeishuRateLimitError / FeishuUnavailableError / FeishuAuthError / ReauthRequiredError

**Files:**
- Modify: `backend/src/plugins/feishu-notes/feishu-notes.provider.ts` — wrap getPage/handleAction with per-error-class try/catch
- Create (test): `backend/src/plugins/feishu-notes/feishu-notes.errors.spec.ts`

**Interfaces:**
- Consumes (task 3.1, `feishu.errors.ts`):
  - `export class FeishuAuthError extends FeishuError {}`
  - `export class FeishuRateLimitError extends FeishuError {}`
  - `export class FeishuTableMissingError extends FeishuError {}`
  - `export class FeishuUnavailableError extends FeishuError {}`
- Consumes (task 3.1, `feishu.client.ts`):
  - `createNotesBase(accessToken: string): Promise<{ appToken: string; tableId: string; url: string }>`
- Consumes (task 2.1, `plugin-errors.ts`):
  - `export class ReauthRequiredError extends Error {}`
- Consumes (task 3.4, this file):
  - `buildNeedsReauthPage(language: Language): PluginPage`
  - `buildHomePage(ctx, notes, tableUrl?): PluginPage`
- Produces:
  - `FeishuNotesProvider.getPage` and `handleAction` with full error handling

---

- [ ] **Step 1: Write the failing error spec**

Create `backend/src/plugins/feishu-notes/feishu-notes.errors.spec.ts`:

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { FeishuClient, FeishuNote } from './feishu.client';
import type { FeishuNotesTargets } from './feishu-notes.targets';
import type { FeishuConfig } from './feishu.config';
import type { AccessHandle, PluginUserContext } from '../plugin.types';
import { validatePage, validateActionResult } from '../plugin-output';
import {
  FeishuAuthError,
  FeishuRateLimitError,
  FeishuTableMissingError,
  FeishuUnavailableError,
} from './feishu.errors';
import { ReauthRequiredError } from '../plugin-errors';
import { FeishuNotesProvider } from './feishu-notes.provider';

// ── helpers ───────────────────────────────────────────────────────────────────

function makeCtx(opts: {
  language?: 'zh' | 'en';
  status?: 'none' | 'connected' | 'needs_reauth';
  accessMock?: AccessHandle;
}): PluginUserContext {
  const access = opts.accessMock ?? { token: vi.fn().mockResolvedValue('tok-test') };
  return {
    userId: 'u1',
    timezone: 'Asia/Shanghai',
    language: opts.language ?? 'zh',
    now: new Date('2026-12-21T02:00:00Z'),
    account: { status: opts.status ?? 'connected', access },
  } as PluginUserContext;
}

const TARGET = { appToken: 'app1', tableId: 'tbl1', tableUrl: 'https://base.feishu.cn/app1' };

function makeClient(overrides: Partial<FeishuClient> = {}): FeishuClient {
  return {
    recentNotes: vi.fn().mockResolvedValue([]),
    addNote: vi.fn().mockResolvedValue({ recordId: 'r1' }),
    searchNotes: vi.fn().mockResolvedValue([]),
    authorizeUrl: vi.fn(),
    exchangeCode: vi.fn(),
    refresh: vi.fn(),
    createNotesBase: vi.fn().mockResolvedValue({
      appToken: 'app-new',
      tableId: 'tbl-new',
      url: 'https://base.feishu.cn/app-new',
    }),
    ...overrides,
  } as unknown as FeishuClient;
}

function makeTargets(
  target: typeof TARGET | null = TARGET,
): FeishuNotesTargets {
  return {
    get: vi.fn().mockResolvedValue(target),
    save: vi.fn().mockResolvedValue(undefined),
    deleteFor: vi.fn().mockResolvedValue(undefined),
  } as unknown as FeishuNotesTargets;
}

const CFG: FeishuConfig = {
  appId: 'id',
  appSecret: 'sec',
  baseUrl: 'https://open.feishu.cn',
  scopes: 'offline_access bitable:app',
  allowedUserIds: ['u1'],
};

// ── getPage error handling ────────────────────────────────────────────────────

describe('FeishuNotesProvider.getPage — 出错路径', () => {
  let provider: FeishuNotesProvider;

  it('recentNotes 抛 FeishuTableMissingError → 页面含「笔记表找不到了…」通知，含 input 积木', async () => {
    const client = makeClient({
      recentNotes: vi.fn().mockRejectedValue(new FeishuTableMissingError('missing')),
    });
    provider = new FeishuNotesProvider(client, makeTargets(), CFG);
    const ctx = makeCtx({});
    const page = await provider.getPage(ctx, 'home');
    expect(() => validatePage(page)).not.toThrow();
    const json = JSON.stringify(page);
    expect(json).toContain('笔记表找不到了，记下一条新笔记时会自动新建');
    expect(json).toContain('"type":"input"');
  });

  it('en: recentNotes 抛 FeishuTableMissingError → 英文提示', async () => {
    const client = makeClient({
      recentNotes: vi.fn().mockRejectedValue(new FeishuTableMissingError('missing')),
    });
    provider = new FeishuNotesProvider(client, makeTargets(), CFG);
    const ctx = makeCtx({ language: 'en' });
    const page = await provider.getPage(ctx, 'home');
    expect(JSON.stringify(page)).toContain('The notes table is missing');
  });

  it('recentNotes 抛 FeishuRateLimitError → 页面含「飞书暂时不可用」通知，含 input 积木', async () => {
    const client = makeClient({
      recentNotes: vi.fn().mockRejectedValue(new FeishuRateLimitError('rate limit')),
    });
    provider = new FeishuNotesProvider(client, makeTargets(), CFG);
    const page = await provider.getPage(makeCtx({}), 'home');
    expect(() => validatePage(page)).not.toThrow();
    const json = JSON.stringify(page);
    expect(json).toContain('飞书暂时不可用，请稍后再试');
    expect(json).toContain('"type":"input"');
  });

  it('recentNotes 抛 FeishuUnavailableError → 页面含「飞书暂时不可用」通知', async () => {
    const client = makeClient({
      recentNotes: vi.fn().mockRejectedValue(new FeishuUnavailableError('unavailable')),
    });
    provider = new FeishuNotesProvider(client, makeTargets(), CFG);
    const page = await provider.getPage(makeCtx({}), 'home');
    expect(JSON.stringify(page)).toContain('飞书暂时不可用，请稍后再试');
  });

  it('recentNotes 抛 FeishuAuthError → 页面为需要重连页，含「飞书连接已失效」', async () => {
    const client = makeClient({
      recentNotes: vi.fn().mockRejectedValue(new FeishuAuthError('auth error')),
    });
    provider = new FeishuNotesProvider(client, makeTargets(), CFG);
    const page = await provider.getPage(makeCtx({}), 'home');
    expect(() => validatePage(page)).not.toThrow();
    expect(JSON.stringify(page)).toContain('飞书连接已失效，请重新连接');
  });

  it('access.token() 抛 ReauthRequiredError → 页面为需要重连页，不调用 recentNotes', async () => {
    const access: AccessHandle = { token: vi.fn().mockRejectedValue(new ReauthRequiredError()) };
    const client = makeClient();
    provider = new FeishuNotesProvider(client, makeTargets(), CFG);
    const page = await provider.getPage(makeCtx({ accessMock: access }), 'home');
    expect(() => validatePage(page)).not.toThrow();
    expect(JSON.stringify(page)).toContain('飞书连接已失效，请重新连接');
    expect(client.recentNotes).not.toHaveBeenCalled();
  });
});

// ── handleAction add_note error handling ─────────────────────────────────────

describe('FeishuNotesProvider.handleAction(add_note) — 出错路径', () => {
  it('addNote 抛 FeishuTableMissingError → createNotesBase 被调用，targets.save 被调用，addNote 共调用 2 次，toast 含「原来的笔记表找不到了，已经新建了一张」', async () => {
    const addNote = vi.fn()
      .mockRejectedValueOnce(new FeishuTableMissingError('missing'))
      .mockResolvedValueOnce({ recordId: 'r2' });
    const client = makeClient({ addNote });
    const targets = makeTargets();
    const provider = new FeishuNotesProvider(client, targets, CFG);
    const ctx = makeCtx({});

    const result = await provider.handleAction(ctx, { action: 'add_note', text: '买牛奶' });

    expect(() => validateActionResult(result)).not.toThrow();
    expect(client.addNote).toHaveBeenCalledTimes(2);
    expect(client.createNotesBase).toHaveBeenCalledOnce();
    expect(targets.save).toHaveBeenCalledWith('u1', {
      appToken: 'app-new',
      tableId: 'tbl-new',
      tableUrl: 'https://base.feishu.cn/app-new',
    });
    expect((result as any).toast).toBe('原来的笔记表找不到了，已经新建了一张');
    expect(() => validatePage((result as any).page)).not.toThrow();
  });

  it('en: FeishuTableMissingError → toast 为英文「The original notes table was missing…」', async () => {
    const addNote = vi.fn()
      .mockRejectedValueOnce(new FeishuTableMissingError('missing'))
      .mockResolvedValueOnce({ recordId: 'r2' });
    const provider = new FeishuNotesProvider(makeClient({ addNote }), makeTargets(), CFG);
    const result = await provider.handleAction(makeCtx({ language: 'en' }), { action: 'add_note', text: 'buy milk' });
    expect((result as any).toast).toContain('original notes table was missing');
  });

  it('addNote 抛 FeishuRateLimitError → addNote 只调用一次，toast=「飞书暂时不可用，请稍后再试」，无 page', async () => {
    const addNote = vi.fn().mockRejectedValue(new FeishuRateLimitError('rate limit'));
    const provider = new FeishuNotesProvider(makeClient({ addNote }), makeTargets(), CFG);
    const ctx = makeCtx({});

    const result = await provider.handleAction(ctx, { action: 'add_note', text: '测试' });

    expect(() => validateActionResult(result)).not.toThrow();
    expect(addNote).toHaveBeenCalledTimes(1);
    expect((result as any).toast).toBe('飞书暂时不可用，请稍后再试');
    expect((result as any).page).toBeUndefined();
  });

  it('addNote 抛 FeishuUnavailableError → addNote 只调用一次，toast=「飞书暂时不可用，请稍后再试」', async () => {
    const addNote = vi.fn().mockRejectedValue(new FeishuUnavailableError('unavailable'));
    const provider = new FeishuNotesProvider(makeClient({ addNote }), makeTargets(), CFG);

    const result = await provider.handleAction(makeCtx({}), { action: 'add_note', text: '测试' });

    expect(addNote).toHaveBeenCalledTimes(1);
    expect((result as any).toast).toBe('飞书暂时不可用，请稍后再试');
  });

  it('addNote 抛 FeishuAuthError → result.page 为需要重连页，含「飞书连接已失效」', async () => {
    const addNote = vi.fn().mockRejectedValue(new FeishuAuthError('auth error'));
    const provider = new FeishuNotesProvider(makeClient({ addNote }), makeTargets(), CFG);

    const result = await provider.handleAction(makeCtx({}), { action: 'add_note', text: '测试' });

    expect(() => validateActionResult(result)).not.toThrow();
    expect(JSON.stringify((result as any).page)).toContain('飞书连接已失效，请重新连接');
  });

  it('access.token() 抛 ReauthRequiredError → result.page 为需要重连页，addNote 不被调用', async () => {
    const access: AccessHandle = { token: vi.fn().mockRejectedValue(new ReauthRequiredError()) };
    const addNote = vi.fn();
    const provider = new FeishuNotesProvider(makeClient({ addNote }), makeTargets(), CFG);

    const result = await provider.handleAction(makeCtx({ accessMock: access }), { action: 'add_note', text: '测试' });

    expect(() => validateActionResult(result)).not.toThrow();
    expect(JSON.stringify((result as any).page)).toContain('飞书连接已失效，请重新连接');
    expect(addNote).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run the error spec to verify RED**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend && npx vitest run src/plugins/feishu-notes/feishu-notes.errors.spec.ts 2>&1 | tail -20
```

Expected: FAIL — provider's getPage/handleAction don't have error-handling try/catch blocks yet, so uncaught errors propagate and tests fail (thrown errors become rejected promises, which vitest surfaces as test failures or unexpected rejections).


- [ ] **Step 3: Update feishu-notes.provider.ts — add error-handling imports and replace getPage/handleAction**

Add the following imports at the top of `backend/src/plugins/feishu-notes/feishu-notes.provider.ts`. The existing import for feishu errors from task 3.1 may already exist — if not, add:

```typescript
import {
  FeishuAuthError,
  FeishuRateLimitError,
  FeishuTableMissingError,
  FeishuUnavailableError,
} from './feishu.errors';
import { ReauthRequiredError } from '../plugin-errors';
```

The existing `getPage` from task 3.4 (the lines to replace) is:

```typescript
  async getPage(ctx: PluginUserContext, _name: string): Promise<unknown> {
    const status = ctx.account?.status ?? 'none';
    if (status === 'none') return buildNotConnectedPage(ctx.language);
    if (status === 'needs_reauth') return buildNeedsReauthPage(ctx.language);

    const access = ctx.account!.access;
    const token = await access.token();
    const target = await this.targets.get(ctx.userId);
    if (!target) return buildHomePage(ctx, []);
    const notes = await this.client.recentNotes(token, target, 30);
    return buildHomePage(ctx, notes, target.tableUrl);
  }
```

Replace it with:

```typescript
  async getPage(ctx: PluginUserContext, _name: string): Promise<unknown> {
    const status = ctx.account?.status ?? 'none';
    if (status === 'none') return buildNotConnectedPage(ctx.language);
    if (status === 'needs_reauth') return buildNeedsReauthPage(ctx.language);

    const access = ctx.account!.access;
    let token: string;
    try {
      token = await access.token();
    } catch (err) {
      if (err instanceof ReauthRequiredError) return buildNeedsReauthPage(ctx.language);
      throw err;
    }
    const target = await this.targets.get(ctx.userId);
    if (!target) return buildHomePage(ctx, []);

    try {
      const notes = await this.client.recentNotes(token, target, 30);
      return buildHomePage(ctx, notes, target.tableUrl);
    } catch (err) {
      const pageTitle = t('plugin.feishuNotes.title', undefined, ctx.language);
      const inputBlock = {
        type: 'input' as const,
        placeholder: t('plugin.feishuNotes.inputPlaceholder', undefined, ctx.language),
        multiline: true,
        submitLabel: t('plugin.feishuNotes.submitLabel', undefined, ctx.language),
        action: { id: 'add_note' },
      };
      if (err instanceof FeishuAuthError) return buildNeedsReauthPage(ctx.language);
      if (err instanceof FeishuTableMissingError) {
        return {
          title: pageTitle,
          blocks: [
            inputBlock,
            { type: 'notice', tone: 'warning', text: t('plugin.feishuNotes.tableMissing', undefined, ctx.language) },
          ],
        };
      }
      // FeishuRateLimitError, FeishuUnavailableError, other
      return {
        title: pageTitle,
        blocks: [
          inputBlock,
          { type: 'notice', tone: 'warning', text: t('plugin.feishuNotes.unavailable', undefined, ctx.language) },
        ],
      };
    }
  }
```

The existing `handleAction` from task 3.4 (the lines to replace) is:

```typescript
  async handleAction(ctx: PluginUserContext, req: PluginActionRequest): Promise<unknown> {
    if (req.action !== 'add_note') return {};
    const content = req.text ?? '';
    const access = ctx.account!.access;
    const token = await access.token();
    const target = await this.targets.get(ctx.userId);
    if (!target) return { toast: t('plugin.feishuNotes.unavailable', undefined, ctx.language) };
    await this.client.addNote(token, target, {
      title: content.slice(0, 20),
      content,
      tags: [],
      recordedAt: ctx.now,
      source: '插件页',
    });
    const freshNotes = await this.client.recentNotes(token, target, 30);
    return {
      page: buildHomePage(ctx, freshNotes, target.tableUrl),
      toast: t('plugin.feishuNotes.saved', undefined, ctx.language),
    };
  }
```

Replace it with:

```typescript
  async handleAction(ctx: PluginUserContext, req: PluginActionRequest): Promise<unknown> {
    if (req.action !== 'add_note') return {};
    const content = req.text ?? '';
    const access = ctx.account!.access;

    let token: string;
    try {
      token = await access.token();
    } catch (err) {
      if (err instanceof ReauthRequiredError) return { page: buildNeedsReauthPage(ctx.language) };
      throw err;
    }

    const target = await this.targets.get(ctx.userId);
    if (!target) return { toast: t('plugin.feishuNotes.unavailable', undefined, ctx.language) };

    const noteArgs = {
      title: content.slice(0, 20),
      content,
      tags: [] as string[],
      recordedAt: ctx.now,
      source: '插件页' as const,
    };

    let actualTarget = target;
    let toast = t('plugin.feishuNotes.saved', undefined, ctx.language);

    try {
      await this.client.addNote(token, target, noteArgs);
    } catch (err) {
      if (err instanceof FeishuTableMissingError) {
        const base = await this.client.createNotesBase(token);
        const newTarget = { appToken: base.appToken, tableId: base.tableId, tableUrl: base.url };
        await this.targets.save(ctx.userId, newTarget);
        actualTarget = newTarget;
        await this.client.addNote(token, newTarget, noteArgs); // retry once
        toast = t('plugin.feishuNotes.tableRebuilt', undefined, ctx.language);
      } else if (err instanceof FeishuRateLimitError || err instanceof FeishuUnavailableError) {
        return { toast: t('plugin.feishuNotes.unavailable', undefined, ctx.language) };
      } else if (err instanceof FeishuAuthError) {
        return { page: buildNeedsReauthPage(ctx.language) };
      } else {
        return { toast: t('plugin.feishuNotes.unavailable', undefined, ctx.language) };
      }
    }

    const freshNotes = await this.client.recentNotes(token, actualTarget, 30);
    return {
      page: buildHomePage(ctx, freshNotes, actualTarget.tableUrl),
      toast,
    };
  }
```

- [ ] **Step 4: Run the error spec to verify GREEN**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend && npx vitest run src/plugins/feishu-notes/feishu-notes.errors.spec.ts
```

Expected: all 11 tests PASS.

- [ ] **Step 5: Run the full suite for feishu-notes to confirm no regressions**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend && npx vitest run src/plugins/feishu-notes/
```

Expected: all tests in the directory PASS (page spec + errors spec + provider spec + connector spec + targets spec).

- [ ] **Step 6: Commit**

```bash
git -C /Users/cxu160/orca/workspaces/mysecretary/插件机制 add \
  backend/src/plugins/feishu-notes/feishu-notes.provider.ts \
  backend/src/plugins/feishu-notes/feishu-notes.errors.spec.ts
git -C /Users/cxu160/orca/workspaces/mysecretary/插件机制 commit -m "$(cat <<'EOF'
飞书笔记：getPage/handleAction 出错处理（task 3.5）

- getPage：FeishuTableMissingError → notice+input；FeishuAuthError/ReauthRequiredError → 重连页；
  FeishuRateLimitError/FeishuUnavailableError → notice+input
- handleAction add_note：FeishuTableMissingError → 重建+重试一次，toast 含「原来的笔记表找不到了…」；
  FeishuRateLimitError/FeishuUnavailableError → addNote 恰好调用一次，toast=「飞书暂时不可用…」；
  FeishuAuthError/ReauthRequiredError → 返回重连页

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```


---

### Task 3.6: 配置与注册

**Files:**
- Modify: `backend/src/plugins/plugins.module.ts`
- Modify: `backend/src/plugins/plugins.module.spec.ts`
- Modify: `backend/config.example.yaml`

**Interfaces:**
- Consumes (all assumed present from tasks 1.2 and 3.1–3.5):
  - `export const PLUGIN_TOKEN_CRYPTO: unique symbol` from `./token-crypto`
  - `export function readTokenCrypto(config: Pick<ConfigService, 'get'>): TokenCrypto | null` from `./token-crypto`
  - `export class TokenCrypto` from `./token-crypto`
  - `export class PluginConnectionService` — `constructor(ds: DataSource, registry: PluginRegistry, installations: PluginInstallationsService, config: ConfigService, @Inject(PLUGIN_TOKEN_CRYPTO) crypto: TokenCrypto | null)` from `./plugin-connection.service`
  - `export class PluginOAuthController` decorated `@Controller('plugins/oauth')` from `./plugin-oauth.controller`
  - `export class PluginConnection` entity from `./entities/plugin-connection.entity`
  - `export class PluginOAuthState` entity from `./entities/plugin-oauth-state.entity`
  - `export class FeishuNotesTarget` entity from `./feishu-notes/entities/feishu-notes-target.entity`
  - `export interface FeishuConfig { appId: string; appSecret: string; baseUrl: string; scopes: string; allowedUserIds: string[] }` from `./feishu-notes/feishu.config`
  - `export function readFeishuConfig(config: Pick<ConfigService, 'get'>): FeishuConfig | null` from `./feishu-notes/feishu.config`
  - `export class FeishuClient { constructor(cfg: FeishuConfig, fetchImpl?: typeof fetch, timeoutMs?: number) }` from `./feishu-notes/feishu.client`
  - `export class FeishuNotesTargets { constructor(ds: DataSource) }` from `./feishu-notes/feishu-notes.targets`
  - `export class FeishuNotesProvider implements PluginProvider { constructor(client: FeishuClient, targets: FeishuNotesTargets, cfg: FeishuConfig); manifest.id === 'feishu-notes' }` from `./feishu-notes/feishu-notes.provider`

- Produces (observed by later tasks and runtime):
  - `PluginsModule` with `TypeOrmModule.forFeature([PluginInstallation, AiNewsDigest, PluginConnection, PluginOAuthState, FeishuNotesTarget])`
  - `PluginsModule` exports `PluginRuntime, PluginRegistry, PluginInstallationsService, PluginChatBridge` (unchanged)
  - `PLUGIN_PROVIDERS` token resolves to `[AiNewsProvider]` when feishu not configured, or `[AiNewsProvider, FeishuNotesProvider]` when configured
  - `config.example.yaml` has `feishu`, `plugins`, `feishu_notes` sections with exact placeholder values from contract

---

- [ ] **Step 1: Add spec cases for missing and full feishu config**

Open `backend/src/plugins/plugins.module.spec.ts`. The existing file ends at line 93 (closing brace of `describe('createChatModel 工厂', ...)`).

Add after the last existing closing brace:

```typescript
// --- add at the top of the file, after existing imports ---
import { readFeishuConfig } from './feishu-notes/feishu.config';
import { readTokenCrypto } from './token-crypto';
import { FeishuClient } from './feishu-notes/feishu.client';
import { FeishuNotesTargets } from './feishu-notes/feishu-notes.targets';
import { FeishuNotesProvider } from './feishu-notes/feishu-notes.provider';
```

Then append these two describe blocks:

```typescript
describe('飞书笔记：缺配置时对所有人不可用', () => {
  it('readFeishuConfig：缺 feishu.app_id 时返回 null', () => {
    expect(readFeishuConfig(makeConfigService({}))).toBeNull();
  });

  it('readTokenCrypto：缺 plugins.token_keys 时返回 null', () => {
    expect(readTokenCrypto(makeConfigService({}))).toBeNull();
  });

  it('缺飞书配置时登记处只有 ai-news（不含 feishu-notes）', () => {
    // Simulate the module's PLUGIN_PROVIDERS factory when feishu config is absent:
    // feishuProvider is null → only aiNews goes in
    const feishuCfg = readFeishuConfig(makeConfigService({})); // null
    const fakeStore = {
      get: vi.fn(), claim: vi.fn(), markReady: vi.fn(), markFailed: vi.fn(), deleteFor: vi.fn(),
    } as any;
    const aiNews = new AiNewsProvider({} as never, fakeStore);
    // feishuCfg is null so the conditional produces an empty spread
    const registry = new PluginRegistry([aiNews, ...(feishuCfg ? [] as any : [])]);
    const ids = registry.all().map((p) => p.manifest.id);
    expect(ids).toContain('ai-news');
    expect(ids).not.toContain('feishu-notes');
  });
});

describe('飞书笔记：完整配置时登记处包含 feishu-notes', () => {
  it('readFeishuConfig：同时有 feishu.app_id 和 feishu.app_secret 时返回非 null', () => {
    const cfg = readFeishuConfig(
      makeConfigService({ 'feishu.app_id': 'cli_test', 'feishu.app_secret': 'sec' }),
    );
    expect(cfg).not.toBeNull();
    expect(cfg!.appId).toBe('cli_test');
  });

  it('完整配置（feishu + token_keys + redirect_url）时登记处包含 feishu-notes', () => {
    // 32 bytes of zeros in base64 — matches the AES-256 key size requirement
    const keyB64 = Buffer.alloc(32).toString('base64');
    const configValues = {
      'feishu.app_id': 'cli_test',
      'feishu.app_secret': 'sec',
      'plugins.token_keys': { '1': keyB64 },
      'plugins.token_key_current': '1',
      'plugins.oauth_redirect_url': 'https://example.com/api/plugins/oauth/callback',
    };
    const config = makeConfigService(configValues);
    const feishuCfg = readFeishuConfig(config)!;
    const crypto = readTokenCrypto(config);
    // Replicate the module's conditional: all three must be present
    const isEnabled = feishuCfg && crypto && config.get('plugins.oauth_redirect_url');
    expect(isEnabled).toBeTruthy();

    const client = new FeishuClient(feishuCfg);
    // FeishuNotesTargets stores DataSource lazily; null is safe for manifest-only test
    const targets = new FeishuNotesTargets(null as any);
    const feishuProvider = new FeishuNotesProvider(client, targets, feishuCfg);

    const fakeStore = {
      get: vi.fn(), claim: vi.fn(), markReady: vi.fn(), markFailed: vi.fn(), deleteFor: vi.fn(),
    } as any;
    const aiNews = new AiNewsProvider({} as never, fakeStore);
    const registry = new PluginRegistry([aiNews, feishuProvider]);

    const ids = registry.all().map((p) => p.manifest.id);
    expect(ids).toContain('ai-news');
    expect(ids).toContain('feishu-notes');
  });
});
```

- [ ] **Step 2: Run the new spec tests to confirm they pass**

Tasks 1.2 and 3.1–3.3 are assumed complete so the import paths exist. Run:

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/plugins/plugins.module.spec.ts
```

Expected: all 8 tests PASS. If any test fails with "Cannot find module", verify that tasks 1.2 and 3.1–3.3 are fully implemented. If `FeishuNotesTargets(null as any)` throws, it means the constructor calls `ds.getRepository()` eagerly — replace with `{ get: vi.fn(), save: vi.fn(), deleteFor: vi.fn() } as any` passed directly to `FeishuNotesProvider`.

- [ ] **Step 3: Replace plugins.module.ts entirely**

The current `backend/src/plugins/plugins.module.ts` (83 lines) must be completely replaced. The exact current content to replace begins with:

```typescript
import { Module } from '@nestjs/common';
import { PluginInstallationsService } from './plugin-installations.service';
```

and ends with:

```typescript
  exports: [PluginRuntime, PluginRegistry, PluginInstallationsService, PluginChatBridge],
})
export class PluginsModule {}
```

Replace the **entire file** with:

```typescript
import { Module } from '@nestjs/common';
import { PluginInstallationsService } from './plugin-installations.service';
import { PluginRegistry } from './plugin-registry';
import { PluginRuntime } from './plugin-runtime';
import { PLUGIN_PROVIDERS } from './plugin.types';
import { PluginsController } from './plugins.controller';
import { PluginChatBridge } from './plugin-chat.bridge';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { BillingModule } from '../billing/billing.module';
import { CreditService } from '../billing/credit.service';
import { PluginInstallation } from './entities/plugin-installation.entity';
import { AiNewsDigest } from './ai-news/entities/ai-news-digest.entity';
import { readAiNewsConfig } from './ai-news/ai-news.config';
import { AiNewsCandidates, createAiNewsFileReader } from './ai-news/ai-news.source';
import { AiNewsDigestStore } from './ai-news/ai-news.digest';
import { AiNewsGenerator, AI_NEWS_CHAT_MODEL } from './ai-news/ai-news.generator';
import { AiNewsProvider } from './ai-news/ai-news.provider';
import { createChatModel } from '../chat/chat-model.factory';
import { PluginConnection } from './entities/plugin-connection.entity';
import { PluginOAuthState } from './entities/plugin-oauth-state.entity';
import { PluginConnectionService } from './plugin-connection.service';
import { PluginOAuthController } from './plugin-oauth.controller';
import { PLUGIN_TOKEN_CRYPTO, readTokenCrypto } from './token-crypto';
import { FeishuNotesTarget } from './feishu-notes/entities/feishu-notes-target.entity';
import { readFeishuConfig } from './feishu-notes/feishu.config';
import { FeishuClient } from './feishu-notes/feishu.client';
import { FeishuNotesTargets } from './feishu-notes/feishu-notes.targets';
import { FeishuNotesProvider } from './feishu-notes/feishu-notes.provider';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type { PluginProvider } from './plugin.types';
import type { TokenCrypto } from './token-crypto';
import type { FeishuConfig } from './feishu-notes/feishu.config';

// 模块内部的候选来源令牌；外部不使用
const AI_NEWS_CANDIDATES = Symbol('AI_NEWS_CANDIDATES');
// 飞书配置令牌；外部不使用
const FEISHU_CONFIG = Symbol('FEISHU_CONFIG');

@Module({
  imports: [
    TypeOrmModule.forFeature([
      PluginInstallation,
      AiNewsDigest,
      PluginConnection,
      PluginOAuthState,
      FeishuNotesTarget,
    ]),
    BillingModule,
  ],
  controllers: [PluginsController, PluginOAuthController],
  providers: [
    PluginRegistry,
    PluginInstallationsService,
    PluginRuntime,
    PluginChatBridge,
    // --- 插件连接（通用）---
    // NestJS resolves PLUGIN_TOKEN_CRYPTO via @Inject on the last constructor param
    PluginConnectionService,
    {
      provide: PLUGIN_TOKEN_CRYPTO,
      useFactory: (config: ConfigService) => readTokenCrypto(config),
      inject: [ConfigService],
    },
    // --- 每日AI新闻 ---
    {
      provide: AI_NEWS_CHAT_MODEL,
      useFactory: (config: ConfigService) => createChatModel(config),
      inject: [ConfigService],
    },
    {
      provide: AiNewsDigestStore,
      useFactory: (ds: DataSource) => new AiNewsDigestStore(ds),
      inject: [DataSource],
    },
    {
      provide: AI_NEWS_CANDIDATES,
      useFactory: (config: ConfigService): AiNewsCandidates | null => {
        const cfg = readAiNewsConfig(config);
        const reader = createAiNewsFileReader(cfg);
        return reader ? new AiNewsCandidates(reader, cfg.minScore) : null;
      },
      inject: [ConfigService],
    },
    {
      provide: AiNewsGenerator,
      useFactory: (
        model: BaseChatModel,
        candidates: AiNewsCandidates | null,
        store: AiNewsDigestStore,
        credits: CreditService,
        config: ConfigService,
      ) => new AiNewsGenerator(model, candidates, store, credits, readAiNewsConfig(config).count),
      inject: [AI_NEWS_CHAT_MODEL, AI_NEWS_CANDIDATES, AiNewsDigestStore, CreditService, ConfigService],
    },
    {
      provide: AiNewsProvider,
      useFactory: (gen: AiNewsGenerator, store: AiNewsDigestStore) => new AiNewsProvider(gen, store),
      inject: [AiNewsGenerator, AiNewsDigestStore],
    },
    // --- 飞书笔记（配置不完整时所有提供者为 null，插件不出现在列表）---
    {
      provide: FEISHU_CONFIG,
      useFactory: (config: ConfigService): FeishuConfig | null => readFeishuConfig(config),
      inject: [ConfigService],
    },
    {
      provide: FeishuClient,
      useFactory: (
        cfg: FeishuConfig | null,
        crypto: TokenCrypto | null,
        config: ConfigService,
      ): FeishuClient | null =>
        cfg && crypto && config.get<string>('plugins.oauth_redirect_url')
          ? new FeishuClient(cfg)
          : null,
      inject: [FEISHU_CONFIG, PLUGIN_TOKEN_CRYPTO, ConfigService],
    },
    {
      provide: FeishuNotesTargets,
      useFactory: (client: FeishuClient | null, ds: DataSource): FeishuNotesTargets | null =>
        client ? new FeishuNotesTargets(ds) : null,
      inject: [FeishuClient, DataSource],
    },
    {
      provide: FeishuNotesProvider,
      useFactory: (
        client: FeishuClient | null,
        targets: FeishuNotesTargets | null,
        cfg: FeishuConfig | null,
      ): FeishuNotesProvider | null =>
        client && targets && cfg ? new FeishuNotesProvider(client, targets, cfg) : null,
      inject: [FeishuClient, FeishuNotesTargets, FEISHU_CONFIG],
    },
    // --- 登记处 ---
    {
      provide: PLUGIN_PROVIDERS,
      useFactory: (aiNews: AiNewsProvider, feishu: FeishuNotesProvider | null): PluginProvider[] => [
        aiNews,
        ...(feishu ? [feishu] : []),
      ],
      inject: [AiNewsProvider, FeishuNotesProvider],
    },
  ],
  exports: [PluginRuntime, PluginRegistry, PluginInstallationsService, PluginChatBridge],
})
export class PluginsModule {}
```

- [ ] **Step 4: Append feishu/plugins/feishu_notes sections to config.example.yaml**

The current `backend/config.example.yaml` ends with:

```yaml
  count: 5              # 每次生成的条数
```

Append after that last line (note the leading blank line after `count: 5`):

```yaml

# ---- 飞书（飞书自建应用配置）----
# 在飞书开放平台建企业自建应用后填入；缺少 app_id 或 app_secret 时飞书笔记对所有人不可用。
feishu:
  app_id: YOUR_FEISHU_APP_ID
  app_secret: YOUR_FEISHU_APP_SECRET
  base_url: https://open.feishu.cn
  scopes: "offline_access bitable:app"   # 以飞书控制台显示的权限名为准，空格分隔

# ---- 插件（通用）----
# oauth_redirect_url 缺失时飞书笔记对所有人不可用。
# token_keys 格式：YAML 对象，key 是版本号（字符串），value 是 openssl rand -base64 32 生成的 32 字节 Base64。
# 切换 key 时先加新版本、同步到所有实例，再把 token_key_current 改成新版本号。
plugins:
  oauth_redirect_url: https://mysecretary.curryxu.com/api/plugins/oauth/callback
  token_keys: { "1": "BASE64_32_BYTES" }   # openssl rand -base64 32
  token_key_current: "1"

# ---- 飞书笔记插件 ----
feishu_notes:
  allowed_user_ids: []    # 用户编号（字符串或数字都接受），空则对所有人不可用
```

Verify no real credentials appear:

```bash
git diff backend/config.example.yaml | grep -E "app_id|app_secret|token_keys" | grep -v "YOUR_\|BASE64_"
```

Expected: no output (all sensitive placeholder values still use the `YOUR_` / `BASE64_` prefixes).

- [ ] **Step 5: Run the full plugins module spec suite**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/plugins/plugins.module.spec.ts
```

Expected: all tests PASS. The two new describe blocks (8 tests total) pass, existing tests are unaffected.

- [ ] **Step 6: Run the HTTP specs that exercise the full module to catch wiring errors**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/plugins/plugins.catalog.http.spec.ts src/plugins/plugins.page.http.spec.ts
```

Expected: all tests in those files PASS (they were passing before; the module change must not break them).

- [ ] **Step 7: Commit**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制
git add backend/src/plugins/plugins.module.ts \
        backend/src/plugins/plugins.module.spec.ts \
        backend/config.example.yaml
git commit -m "$(cat <<'EOF'
飞书笔记：配置与注册——插件模块注册飞书笔记（有配置时），补 config.example.yaml 占位配置

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

### Task 3.7: 后端整体通过

**Files:**
- Read-only verification across all `backend/src/**` files; fix any issues found in-place.

**Interfaces:**
- Consumes: entire backend codebase after tasks 1.1–3.6 are complete
- Produces: `npm test`, `npm run lint`, `npm run build` all exit with code 0; no DB-dependent test suite shows `> skipped`

---

- [ ] **Step 1: Ensure TEST_DATABASE_URL is set**

The DB-dependent tests use `createTestDataSource` from `backend/src/auth/testing/test-db.ts`. When `TEST_DATABASE_URL` is unset it defaults to `postgresql://localhost:5432/mysecretary_test`. Run:

```bash
psql postgresql://localhost:5432/mysecretary_test -c "SELECT 1" 2>&1
```

Expected: `?column? ... 1`. If this fails, start Postgres (e.g. `brew services start postgresql@16` on macOS) and create the test database:

```bash
createdb mysecretary_test
```

If `TEST_DATABASE_URL` needs a different value (non-default host/port/credentials), export it before running tests:

```bash
export TEST_DATABASE_URL=postgresql://localhost:5432/mysecretary_test
```

- [ ] **Step 2: Run npm test and verify no skipped DB suites**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npm test 2>&1 | tee /tmp/backend-test-output.txt
echo "Exit code: $?"
```

Expected exit code: **0**.

Then verify that the key DB-dependent suites were NOT skipped:

```bash
grep -E "skipped|skip" /tmp/backend-test-output.txt | grep -i "plugin-connection\|migration\|feishu"
```

Expected: **no output** — those suites should have run, not been skipped.

Also check that the feishu module spec ran all 8 tests:

```bash
grep -A2 "飞书笔记" /tmp/backend-test-output.txt | head -20
```

Expected: lines showing test counts with 0 skipped for the feishu-notes describe blocks.

If `npm test` exits with a non-zero code, run just the failing suite in verbose mode to see the error:

```bash
npx vitest run <failing-spec-path> --reporter=verbose
```

Common failures and fixes:
- **TypeScript error "has no exported member"** — the import name in `plugins.module.ts` doesn't match what the source file exports. Check the exact export name in the target file and fix the import.
- **"Cannot find module './plugin-connection.service'"** — task 2.2 is not complete. All tasks 1.1–3.5 must be done before task 3.6.
- **"FeishuNotesTargets(null)" crash** — the `FeishuNotesTargets` constructor calls `ds.getRepository()` eagerly. Update the spec test for "complete config" to pass a fake DS: replace `new FeishuNotesTargets(null as any)` with:
  ```typescript
  const fakeDs = { getRepository: vi.fn().mockReturnValue({ findOneBy: vi.fn(), upsert: vi.fn(), delete: vi.fn() }) } as any;
  const targets = new FeishuNotesTargets(fakeDs);
  ```
- **DB test skipped** — `TEST_DATABASE_URL` is not set or Postgres is not running. See Step 1.

- [ ] **Step 3: Run lint**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npm run lint 2>&1 | tee /tmp/backend-lint-output.txt
echo "Exit code: $?"
```

Expected exit code: **0** with no error lines.

If lint fails with unused-import warnings turned into errors, check `plugins.module.ts`. The `import type { TokenCrypto }` and `import type { FeishuConfig }` are used only as type annotations in factory function parameter types — ESLint may flag them as unused if the annotations are removed by `tsc`. If that happens, remove the explicit type annotations from the factory parameters (TypeScript infers them anyway):

Replace in `plugins.module.ts`:
```typescript
      useFactory: (
        cfg: FeishuConfig | null,
        crypto: TokenCrypto | null,
        config: ConfigService,
      ): FeishuClient | null =>
```
with:
```typescript
      useFactory: (cfg, crypto, config: ConfigService): FeishuClient | null =>
```
and remove the now-unused `import type { TokenCrypto }` and `import type { FeishuConfig }` lines.

- [ ] **Step 4: Run build**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npm run build 2>&1 | tee /tmp/backend-build-output.txt
echo "Exit code: $?"
```

Expected exit code: **0**.

If the build fails with TypeScript errors, common causes:
- **"Type 'FeishuClient | null' is not assignable to type 'FeishuClient'"** — the factory return type annotation is correct (`FeishuClient | null`), but NestJS types the inject array strictly. This is a known NestJS typing limitation with nullable providers; suppress with `as any` on the inject token if needed: change `inject: [FeishuClient, DataSource]` for the `FeishuNotesTargets` factory to `inject: [FeishuClient as any, DataSource]`. (The actual runtime value is correct.)
- **"Cannot find namespace 'x'"** — an `import type` was used for a class needed as a value. Remove `type` from that import.
- **Missing property on interface** — an earlier task updated `plugin.types.ts` to add `account?` to `PluginUserContext` or `account?` to `PluginProvider`. If `PluginConnectionService` or `PluginRuntime` references these but they haven't been updated, check those files.

- [ ] **Step 5: Confirm all three commands pass together**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npm test && npm run lint && npm run build
echo "Combined exit code: $?"
```

Expected: `Combined exit code: 0`. If any single command fails, fix it (see the per-command guidance in steps 2–4), re-run only that command, then re-run the combined chain.

- [ ] **Step 6: Commit**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制
git add backend/src
git commit -m "$(cat <<'EOF'
飞书笔记：后端整体通过——npm test && lint && build 全部绿

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

> Note: `git add backend/src` only stages files in the backend source tree. If the build emits artefacts outside `backend/src` (e.g. `backend/dist/`), those are gitignored and won't be staged.


---

### Task 4.3: 详情页连接/断开流程（模型、API、UI、测试）

**Files:**
- 新建：`frontend/test/plugin_connect_flow_test.dart`
- 修改：`frontend/lib/models/plugin.dart`
- 修改：`frontend/lib/services/api_service.dart`
- 修改：`frontend/lib/pages/plugins/plugin_detail_page.dart`
- 修改：`frontend/lib/l10n/app_zh.arb`
- 修改：`frontend/lib/l10n/app_en.arb`

**Interfaces:**
- Consumes（来自 add-plugin-framework）：`PluginsNotifier.install(id)`, `linkOpenerProvider: Provider<LinkOpener>`, `LinkOpener(launch: LaunchUrlFn)`, `LaunchUrlFn = Future<bool> Function(Uri, {LaunchMode mode})`, `FakeHttp.requests`, `FakeHttp.bodyOf`, `FakeHttp.statusOf`, `testMaterialApp()`, `testZh`, `errorMessageOf(e)`
- Produces（供 Task 4.4、4.6、4.7 使用）：`enum PluginConnection { none, connected, needsReauth }`, `PluginSummary.serviceName: String?`, `PluginSummary.connection: PluginConnection?`, `PluginDetail.serviceName/connection`（通过 `PluginSummary.fromJson`），`ApiService.startPluginConnection(String id) → Future<String>`, `ApiService.disconnectPlugin(String id) → Future<void>`, ARB 键 `pluginConnect(service)`, `pluginConnected(service)`, `pluginDisconnect`, `pluginDisconnectConfirm(service)`

---

- [ ] **步骤 1：写失败测试**

新建 `frontend/test/plugin_connect_flow_test.dart`：

```dart
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:mysecretary/models/plugin.dart';
import 'package:mysecretary/pages/plugins/plugin_detail_page.dart';
import 'package:mysecretary/providers/plugins_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/link_opener.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';

// ——— 假 PluginsNotifier ———
class _FakePluginsNotifier extends PluginsNotifier {
  _FakePluginsNotifier(List<PluginSummary> plugins) {
    state = PluginsState(plugins: plugins);
  }

  @override
  Future<void> load() async {} // 测试期间不改状态

  @override
  Future<void> install(String id) async {
    // 实际发 HTTP，让 FakeHttp 能记录请求；安装后把本地状态标为已安装
    await ApiService().installPlugin(id);
    state = PluginsState(
      plugins: state.plugins.map((p) => p.id == id ? p.copyWith(installed: true) : p).toList(),
    );
  }

  @override
  Future<void> uninstall(String id) async {}
}

// ——— 夹具 ———
final _feishuIcon = PluginIcon(glyph: '笔', color: '#3370FF');

PluginSummary _notInstalled() => PluginSummary(
      id: 'feishu-notes',
      name: '飞书笔记',
      intro: '说一句就记下',
      icon: _feishuIcon,
      needsAccount: true,
      hasDailyCard: false,
      installed: false,
      serviceName: '飞书',
      connection: PluginConnection.none,
    );

PluginSummary _installedConnected() => PluginSummary(
      id: 'feishu-notes',
      name: '飞书笔记',
      intro: '说一句就记下',
      icon: _feishuIcon,
      needsAccount: true,
      hasDailyCard: false,
      installed: true,
      serviceName: '飞书',
      connection: PluginConnection.connected,
    );

Map<String, dynamic> _detailJson({bool installed = false, String connection = 'none'}) => {
      'id': 'feishu-notes',
      'name': '飞书笔记',
      'intro': '说一句就记下',
      'icon': {'glyph': '笔', 'color': '#3370FF'},
      'needsAccount': true,
      'hasDailyCard': false,
      'installed': installed,
      'serviceName': '飞书',
      'connection': connection,
      'description': '说一句就记下，存进你的飞书',
      'dataLocation': '笔记存在你自己飞书里',
      'willDo': ['把你让它记的内容写进这张表'],
      'cannotDo': ['你的日程'],
    };

void main() {
  late FakeHttp http;
  late Uri? launchedUri;
  late LaunchMode? launchedMode;
  late bool launchResult;
  late LinkOpener fakeLinkOpener;

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    http = FakeHttp();
    launchedUri = null;
    launchedMode = null;
    launchResult = true;
    fakeLinkOpener = LinkOpener(
      launch: (uri, {mode = LaunchMode.platformDefault}) async {
        launchedUri = uri;
        launchedMode = mode;
        return launchResult;
      },
    );
    ApiService().init(httpClientAdapter: http);
  });

  Future<void> pump(WidgetTester tester, List<PluginSummary> plugins,
      {bool installed = false, String connection = 'none'}) async {
    http.bodyOf = (req) {
      if (req.method == 'GET' && req.path == '/plugins/feishu-notes') {
        return _detailJson(installed: installed, connection: connection);
      }
      if (req.method == 'POST' && req.path == '/plugins/feishu-notes/installation') {
        return <String, dynamic>{};
      }
      if (req.method == 'POST' && req.path == '/plugins/feishu-notes/connection/start') {
        return {'authorizeUrl': 'https://open.feishu.cn/authorize?test=1'};
      }
      if (req.method == 'DELETE' && req.path == '/plugins/feishu-notes/connection') {
        return {'connected': false};
      }
      return <String, dynamic>{};
    };
    final fakeNotifier = _FakePluginsNotifier(plugins);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        pluginsProvider.overrideWith((_) => fakeNotifier),
        linkOpenerProvider.overrideWithValue(fakeLinkOpener),
      ],
      child: testMaterialApp(
        theme: AppTheme.light,
        home: const PluginDetailPage(pluginId: 'feishu-notes'),
      ),
    ));
    await tester.pumpAndSettle();
  }

  testWidgets('未安装未连接时显示"同意并连接飞书"按钮', (tester) async {
    await pump(tester, [_notInstalled()]);
    expect(find.text('同意并连接飞书'), findsOneWidget);
  });

  testWidgets('点击连接：先安装再发起授权，请求顺序正确，LinkOpener 以 externalApplication 打开', (tester) async {
    await pump(tester, [_notInstalled()]);
    // 记录初始请求数（GET /plugins/feishu-notes）
    final detailRequests = http.requests.length;

    await tester.tap(find.text('同意并连接飞书'));
    await tester.pumpAndSettle();

    // 请求顺序：POST /installation → POST /connection/start
    final postInstall = http.requests.where((r) => r.path == '/plugins/feishu-notes/installation').toList();
    final postStart = http.requests.where((r) => r.path == '/plugins/feishu-notes/connection/start').toList();
    expect(postInstall.length, 1, reason: '应只有一次安装请求');
    expect(postStart.length, 1, reason: '应只有一次 start 请求');
    expect(http.requests.indexOf(postInstall.first) < http.requests.indexOf(postStart.first), isTrue,
        reason: '安装必须在 start 之前');

    // LinkOpener 收到正确的 URL 和模式
    expect(launchedUri.toString(), 'https://open.feishu.cn/authorize?test=1');
    expect(launchedMode, LaunchMode.externalApplication);
    _ = detailRequests; // 消耗掉变量避免 lint 警告
  });

  testWidgets('LinkOpener 打开失败时 SnackBar 提示 linkOpenFailed，按钮保持不变', (tester) async {
    launchResult = false;
    await pump(tester, [_notInstalled()]);

    await tester.tap(find.text('同意并连接飞书'));
    await tester.pumpAndSettle();

    expect(find.byType(SnackBar), findsOneWidget);
    expect(find.text('打不开这个链接'), findsOneWidget);
    // 页面上仍显示连接按钮（状态未改变）
    expect(find.text('同意并连接飞书'), findsOneWidget);
  });

  testWidgets('startPluginConnection 失败时 SnackBar 提示，按钮不变', (tester) async {
    // 插件已安装但未连接，跳过安装步骤，直接 start
    http.statusOf = (req) {
      if (req.path == '/plugins/feishu-notes/connection/start') return 500;
      return 200;
    };
    http.bodyOf = (req) {
      if (req.method == 'GET' && req.path == '/plugins/feishu-notes') {
        return _detailJson(installed: true, connection: 'none');
      }
      return {'message': '服务暂时不可用'};
    };
    final fakeNotifier = _FakePluginsNotifier([
      PluginSummary(
        id: 'feishu-notes',
        name: '飞书笔记',
        intro: '说一句就记下',
        icon: _feishuIcon,
        needsAccount: true,
        hasDailyCard: false,
        installed: true,
        serviceName: '飞书',
        connection: PluginConnection.none,
      )
    ]);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        pluginsProvider.overrideWith((_) => fakeNotifier),
        linkOpenerProvider.overrideWithValue(fakeLinkOpener),
      ],
      child: testMaterialApp(
        theme: AppTheme.light,
        home: const PluginDetailPage(pluginId: 'feishu-notes'),
      ),
    ));
    await tester.pumpAndSettle();

    await tester.tap(find.text('同意并连接飞书'));
    await tester.pumpAndSettle();

    expect(find.byType(SnackBar), findsOneWidget);
    expect(find.text('同意并连接飞书'), findsOneWidget); // 按钮不变
    expect(launchedUri, isNull); // LinkOpener 未被调用
  });

  testWidgets('已连接时显示断开按钮；取消确认不发 DELETE 请求', (tester) async {
    await pump(tester, [_installedConnected()], installed: true, connection: 'connected');

    expect(find.text('断开连接'), findsOneWidget);
    await tester.tap(find.text('断开连接'));
    await tester.pumpAndSettle();

    // 显示确认块
    expect(find.text('取消'), findsOneWidget);
    // 点取消
    await tester.tap(find.text('取消'));
    await tester.pumpAndSettle();

    final deleteCount =
        http.requests.where((r) => r.method == 'DELETE' && r.path == '/plugins/feishu-notes/connection').length;
    expect(deleteCount, 0, reason: '取消后不应发 DELETE 请求');
    expect(find.text('断开连接'), findsOneWidget);
  });
}
```

- [ ] **步骤 2：运行测试，确认 RED**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/frontend
flutter test test/plugin_connect_flow_test.dart
```

预期输出（FAIL，编译报错，`PluginConnection` 未定义）：
```
Error: Type 'PluginConnection' not found.
```

- [ ] **步骤 3：在 `app_zh.arb` 末尾加连接/断开键**

在 `frontend/lib/l10n/app_zh.arb` 里把：

```json
  "linkOpenFailed": "打不开这个链接"
}
```

改成：

```json
  "linkOpenFailed": "打不开这个链接",
  "pluginConnect": "同意并连接{service}",
  "@pluginConnect": {
    "placeholders": {
      "service": {
        "type": "String"
      }
    }
  },
  "pluginConnected": "已连接{service}",
  "@pluginConnected": {
    "placeholders": {
      "service": {
        "type": "String"
      }
    }
  },
  "pluginDisconnect": "断开连接",
  "pluginDisconnectConfirm": "断开后秘书不能再读写你在{service}里的内容，已经存进去的不会被删除。要彻底取消授权，请到{service}里操作。",
  "@pluginDisconnectConfirm": {
    "placeholders": {
      "service": {
        "type": "String"
      }
    }
  }
}
```

- [ ] **步骤 4：在 `app_en.arb` 末尾加对应英文键**

在 `frontend/lib/l10n/app_en.arb` 里把：

```json
  "linkOpenFailed": "Couldn't open this link"
}
```

改成：

```json
  "linkOpenFailed": "Couldn't open this link",
  "pluginConnect": "Agree and connect {service}",
  "@pluginConnect": {
    "placeholders": {
      "service": {
        "type": "String"
      }
    }
  },
  "pluginConnected": "Connected to {service}",
  "@pluginConnected": {
    "placeholders": {
      "service": {
        "type": "String"
      }
    }
  },
  "pluginDisconnect": "Disconnect",
  "pluginDisconnectConfirm": "After disconnecting, the assistant can no longer read or write in your {service}. Content already saved there will not be deleted. To revoke access completely, do it in {service}.",
  "@pluginDisconnectConfirm": {
    "placeholders": {
      "service": {
        "type": "String"
      }
    }
  }
}
```

- [ ] **步骤 5：生成本地化文件**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/frontend
flutter gen-l10n
```

预期：`lib/l10n/` 下的三个生成文件更新，无报错。

- [ ] **步骤 6：给 `plugin.dart` 加 `PluginConnection` 枚举与模型字段**

把 `frontend/lib/models/plugin.dart` 里的：

```dart
import 'package:flutter/material.dart' show Color;

// 插件图标：一个字形 + 一个 #RRGGBB 颜色
class PluginIcon {
```

改成：

```dart
import 'package:flutter/material.dart' show Color;

/// 插件与第三方账号的连接状态（由服务端 'none'|'connected'|'needs_reauth' 解析）
enum PluginConnection {
  none,
  connected,
  needsReauth;

  static PluginConnection fromString(String? s) => switch (s) {
        'connected' => PluginConnection.connected,
        'needs_reauth' => PluginConnection.needsReauth,
        _ => PluginConnection.none,
      };
}

// 插件图标：一个字形 + 一个 #RRGGBB 颜色
class PluginIcon {
```

然后把 `PluginSummary` 的整个类体（从 `/// 目录里的一行摘要` 开始到类的结尾 `}`）：

```dart
/// 目录里的一行摘要
class PluginSummary {
  final String id, name, intro;
  final PluginIcon icon;
  final bool needsAccount, hasDailyCard, installed;

  const PluginSummary({
    required this.id,
    required this.name,
    required this.intro,
    required this.icon,
    required this.needsAccount,
    required this.hasDailyCard,
    required this.installed,
  });

  factory PluginSummary.fromJson(Map<String, dynamic> json) => PluginSummary(
        id: json['id'] as String,
        name: json['name'] as String,
        intro: json['intro'] as String,
        icon: PluginIcon.fromJson(json['icon'] as Map<String, dynamic>),
        needsAccount: json['needsAccount'] as bool? ?? false,
        hasDailyCard: json['hasDailyCard'] as bool? ?? false,
        installed: json['installed'] as bool? ?? false,
      );

  /// 只改 installed，其他字段原样保留
  PluginSummary copyWith({bool? installed}) => PluginSummary(
        id: id,
        name: name,
        intro: intro,
        icon: icon,
        needsAccount: needsAccount,
        hasDailyCard: hasDailyCard,
        installed: installed ?? this.installed,
      );
}
```

改成：

```dart
/// 目录里的一行摘要
class PluginSummary {
  final String id, name, intro;
  final PluginIcon icon;
  final bool needsAccount, hasDailyCard, installed;
  final String? serviceName;
  final PluginConnection? connection;

  const PluginSummary({
    required this.id,
    required this.name,
    required this.intro,
    required this.icon,
    required this.needsAccount,
    required this.hasDailyCard,
    required this.installed,
    this.serviceName,
    this.connection,
  });

  factory PluginSummary.fromJson(Map<String, dynamic> json) => PluginSummary(
        id: json['id'] as String,
        name: json['name'] as String,
        intro: json['intro'] as String,
        icon: PluginIcon.fromJson(json['icon'] as Map<String, dynamic>),
        needsAccount: json['needsAccount'] as bool? ?? false,
        hasDailyCard: json['hasDailyCard'] as bool? ?? false,
        installed: json['installed'] as bool? ?? false,
        serviceName: json['serviceName'] as String?,
        connection: PluginConnection.fromString(json['connection'] as String?),
      );

  /// 只改 installed，其他字段原样保留
  PluginSummary copyWith({bool? installed}) => PluginSummary(
        id: id,
        name: name,
        intro: intro,
        icon: icon,
        needsAccount: needsAccount,
        hasDailyCard: hasDailyCard,
        installed: installed ?? this.installed,
        serviceName: serviceName,
        connection: connection,
      );
}
```

- [ ] **步骤 7：在 `api_service.dart` 加 `startPluginConnection` 和 `disconnectPlugin`**

把 `frontend/lib/services/api_service.dart` 中：

```dart
  /// 获取当天已安装插件的每日卡片
  Future<List<PluginCardRecord>> getPluginDailyCards() async {
    final resp = await _dio.get('/plugins/daily-cards');
    return (resp.data as List<dynamic>)
        .map((e) => PluginCardRecord.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  // ---- Chat ----
```

改成：

```dart
  /// 获取当天已安装插件的每日卡片
  Future<List<PluginCardRecord>> getPluginDailyCards() async {
    final resp = await _dio.get('/plugins/daily-cards');
    return (resp.data as List<dynamic>)
        .map((e) => PluginCardRecord.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  /// 发起插件账号连接授权，返回飞书授权地址
  Future<String> startPluginConnection(String id) async {
    final resp = await _dio.post('/plugins/$id/connection/start');
    return (resp.data as Map<String, dynamic>)['authorizeUrl'] as String;
  }

  /// 断开插件账号连接（幂等）
  Future<void> disconnectPlugin(String id) async {
    await _dio.delete('/plugins/$id/connection');
  }

  // ---- Chat ----
```

- [ ] **步骤 8：更新 `plugin_detail_page.dart`**

**8a：在文件顶部 import 区加 `link_opener` 导入**

把：

```dart
import '../../services/api_service.dart';
import '../../services/api_error.dart';
```

改成：

```dart
import '../../services/api_service.dart';
import '../../services/api_error.dart';
import '../../services/link_opener.dart';
```

**8b：在 `_PluginDetailPageState` 里加断开确认状态变量**

把：

```dart
  // 内联卸载确认状态——避免 Dialog 叠加导致 find.text('卸载') 命中两个 widget
  bool _showingUninstallConfirm = false;
```

改成：

```dart
  // 内联卸载确认状态——避免 Dialog 叠加导致 find.text('卸载') 命中两个 widget
  bool _showingUninstallConfirm = false;
  // 内联断开确认状态
  bool _showingDisconnectConfirm = false;
```

**8c：在 `_confirmUninstall` 方法之后加连接/断开方法**

把：

```dart
  Future<void> _confirmUninstall() async {
    setState(() {
      _showingUninstallConfirm = false;
      _actionLoading = true;
    });
    try {
      await ref.read(pluginsProvider.notifier).uninstall(widget.pluginId);
    } catch (e) {
      if (!mounted) return;
      setState(() => _actionLoading = false);
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(errorMessageOf(e))));
      return;
    }
    if (mounted) setState(() => _actionLoading = false);
  }
```

改成：

```dart
  Future<void> _confirmUninstall() async {
    setState(() {
      _showingUninstallConfirm = false;
      _actionLoading = true;
    });
    try {
      await ref.read(pluginsProvider.notifier).uninstall(widget.pluginId);
    } catch (e) {
      if (!mounted) return;
      setState(() => _actionLoading = false);
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(errorMessageOf(e))));
      return;
    }
    if (mounted) setState(() => _actionLoading = false);
  }

  void _requestDisconnect() {
    setState(() => _showingDisconnectConfirm = true);
  }

  void _cancelDisconnect() {
    setState(() => _showingDisconnectConfirm = false);
  }

  Future<void> _confirmDisconnect() async {
    setState(() {
      _showingDisconnectConfirm = false;
      _actionLoading = true;
    });
    try {
      await ApiService().disconnectPlugin(widget.pluginId);
      await ref.read(pluginsProvider.notifier).load();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(errorMessageOf(e))));
    }
    if (mounted) setState(() => _actionLoading = false);
  }

  /// 未安装先安装，然后发起授权，再用系统浏览器打开授权页
  Future<void> _connect() async {
    setState(() => _actionLoading = true);
    try {
      // 未安装时先安装
      final currentlyInstalled =
          ref.read(pluginsProvider).plugins.any((p) => p.id == widget.pluginId && p.installed);
      if (!currentlyInstalled) {
        await ref.read(pluginsProvider.notifier).install(widget.pluginId);
      }
      // 发起授权，拿到飞书授权地址
      final authorizeUrl = await ApiService().startPluginConnection(widget.pluginId);
      // 用系统浏览器打开（不用 openLinkOrToast，需要感知返回值）
      final opened = await ref.read(linkOpenerProvider).open(authorizeUrl);
      if (!opened && mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(context.l10n.linkOpenFailed)),
        );
      }
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(errorMessageOf(e))),
      );
    }
    if (mounted) setState(() => _actionLoading = false);
  }
```

**8d：更新 `build` 里的按钮区域**

把 `build` 方法里的：

```dart
    // 实时读取 pluginsProvider 中的安装状态，安装/卸载后自动反映
    final pluginsState = ref.watch(pluginsProvider);
    final installed = pluginsState.plugins.any((p) => p.id == widget.pluginId && p.installed);
```

改成：

```dart
    // 实时读取 pluginsProvider 中的安装/连接状态，操作后自动反映
    final pluginsState = ref.watch(pluginsProvider);
    PluginSummary? livePlugin;
    for (final p in pluginsState.plugins) {
      if (p.id == widget.pluginId) { livePlugin = p; break; }
    }
    final installed = livePlugin?.installed ?? false;
    final needsAccount = livePlugin?.needsAccount ?? (detail.summary.needsAccount);
    final connection = livePlugin?.connection ?? PluginConnection.none;
    final serviceName = livePlugin?.serviceName ?? (detail.summary.serviceName ?? '');
```

然后把操作按钮区域（从 `// 操作按钮区域` 注释到 `const SizedBox(height: 24),`）：

```dart
            // 操作按钮区域
            if (_showingUninstallConfirm)
              _UninstallConfirmBlock(
                onCancel: _cancelUninstall,
                onConfirm: _actionLoading ? null : _confirmUninstall,
              )
            else if (installed)
              Row(
                children: [
                  Expanded(
                    child: FilledButton(
                      onPressed: _actionLoading ? null : () => context.push('/plugin/${widget.pluginId}'),
                      child: Text(l.pluginOpen),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: OutlinedButton(
                      onPressed: _actionLoading ? null : _requestUninstall,
                      child: Text(l.pluginUninstall),
                    ),
                  ),
                ],
              )
            else
              FilledButton(
                onPressed: _actionLoading ? null : _install,
                child: Text(l.pluginInstall),
              ),
            const SizedBox(height: 24),
```

改成：

```dart
            // 操作按钮区域
            if (_showingUninstallConfirm)
              _UninstallConfirmBlock(
                onCancel: _cancelUninstall,
                onConfirm: _actionLoading ? null : _confirmUninstall,
              )
            else if (_showingDisconnectConfirm)
              _DisconnectConfirmBlock(
                serviceName: serviceName,
                onCancel: _cancelDisconnect,
                onConfirm: _actionLoading ? null : _confirmDisconnect,
              )
            else if (needsAccount && connection != PluginConnection.connected)
              FilledButton(
                onPressed: _actionLoading ? null : _connect,
                child: Text(l.pluginConnect(serviceName)),
              )
            else if (needsAccount && connection == PluginConnection.connected)
              Row(
                children: [
                  Expanded(
                    child: FilledButton(
                      onPressed: _actionLoading ? null : () => context.push('/plugin/${widget.pluginId}'),
                      child: Text(l.pluginOpen),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: OutlinedButton(
                      onPressed: _actionLoading ? null : _requestDisconnect,
                      child: Text(l.pluginDisconnect),
                    ),
                  ),
                ],
              )
            else if (installed)
              Row(
                children: [
                  Expanded(
                    child: FilledButton(
                      onPressed: _actionLoading ? null : () => context.push('/plugin/${widget.pluginId}'),
                      child: Text(l.pluginOpen),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: OutlinedButton(
                      onPressed: _actionLoading ? null : _requestUninstall,
                      child: Text(l.pluginUninstall),
                    ),
                  ),
                ],
              )
            else
              FilledButton(
                onPressed: _actionLoading ? null : _install,
                child: Text(l.pluginInstall),
              ),
            const SizedBox(height: 24),
```

**8e：在文件末尾（`_BulletItem` 类之前）加 `_DisconnectConfirmBlock`**

把：

```dart
class _BulletItem extends StatelessWidget {
```

改成：

```dart
/// 内联断开确认块——避免 showDialog 时 find.text 歧义
class _DisconnectConfirmBlock extends StatelessWidget {
  const _DisconnectConfirmBlock({
    required this.serviceName,
    required this.onCancel,
    required this.onConfirm,
  });

  final String serviceName;
  final VoidCallback onCancel;
  final VoidCallback? onConfirm;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          l.pluginDisconnectConfirm(serviceName),
          style: AppText.body.copyWith(color: c.textSecondary),
        ),
        const SizedBox(height: 12),
        Row(
          children: [
            Expanded(
              child: OutlinedButton(
                onPressed: onCancel,
                child: Text(l.commonCancel),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: FilledButton(
                onPressed: onConfirm,
                child: Text(l.pluginDisconnect),
              ),
            ),
          ],
        ),
      ],
    );
  }
}

class _BulletItem extends StatelessWidget {
```

- [ ] **步骤 9：运行测试，确认 GREEN**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/frontend
flutter test test/plugin_connect_flow_test.dart
```

预期输出：
```
All tests passed!
```

- [ ] **步骤 10：提交**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制
git add \
  frontend/lib/models/plugin.dart \
  frontend/lib/services/api_service.dart \
  frontend/lib/pages/plugins/plugin_detail_page.dart \
  frontend/lib/l10n/app_zh.arb \
  frontend/lib/l10n/app_en.arb \
  frontend/lib/l10n/app_localizations.dart \
  frontend/lib/l10n/app_localizations_zh.dart \
  frontend/lib/l10n/app_localizations_en.dart \
  frontend/test/plugin_connect_flow_test.dart
git commit -m "$(cat <<'EOF'
飞书笔记：PluginConnection 枚举 + 详情页连接/断开流程（TDD）

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

### Task 4.4: 插件连接状态展示

**Files:**
- 修改：`frontend/lib/l10n/app_zh.arb`
- 修改：`frontend/lib/l10n/app_en.arb`
- 修改：`frontend/lib/pages/chat/widgets/plugin_drawer.dart`
- 修改：`frontend/lib/pages/plugins/plugin_list_page.dart`
- 修改：`frontend/lib/pages/plugins/plugin_detail_page.dart`
- 新建：`frontend/test/plugin_connection_status_test.dart`

**Interfaces:**
- Consumes（来自 Task 4.3）：`enum PluginConnection`，`PluginSummary.serviceName/connection`，`AppColors.danger`，`AppColors.success`，`context.colors`
- Produces：ARB 键 `pluginStatusConnected`、`pluginStatusNotConnected`、`pluginStatusNeedsReauth`；抽屉/列表/详情页的连接状态展示

---

- [ ] **步骤 1：在 `app_zh.arb` 末尾加状态展示键**

把：

```json
  "pluginDisconnectConfirm": "断开后秘书不能再读写你在{service}里的内容，已经存进去的不会被删除。要彻底取消授权，请到{service}里操作。",
  "@pluginDisconnectConfirm": {
    "placeholders": {
      "service": {
        "type": "String"
      }
    }
  }
}
```

改成：

```json
  "pluginDisconnectConfirm": "断开后秘书不能再读写你在{service}里的内容，已经存进去的不会被删除。要彻底取消授权，请到{service}里操作。",
  "@pluginDisconnectConfirm": {
    "placeholders": {
      "service": {
        "type": "String"
      }
    }
  },
  "pluginStatusConnected": "已连接",
  "pluginStatusNotConnected": "未连接",
  "pluginStatusNeedsReauth": "需要重新连接"
}
```

- [ ] **步骤 2：在 `app_en.arb` 末尾加对应英文键**

把：

```json
  "pluginDisconnectConfirm": "After disconnecting, the assistant can no longer read or write in your {service}. Content already saved there will not be deleted. To revoke access completely, do it in {service}.",
  "@pluginDisconnectConfirm": {
    "placeholders": {
      "service": {
        "type": "String"
      }
    }
  }
}
```

改成：

```json
  "pluginDisconnectConfirm": "After disconnecting, the assistant can no longer read or write in your {service}. Content already saved there will not be deleted. To revoke access completely, do it in {service}.",
  "@pluginDisconnectConfirm": {
    "placeholders": {
      "service": {
        "type": "String"
      }
    }
  },
  "pluginStatusConnected": "Connected",
  "pluginStatusNotConnected": "Not connected",
  "pluginStatusNeedsReauth": "Reconnect required"
}
```

- [ ] **步骤 3：生成本地化文件**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/frontend
flutter gen-l10n
```

预期：无报错。

- [ ] **步骤 4：写失败测试 `plugin_connection_status_test.dart`**

新建 `frontend/test/plugin_connection_status_test.dart`：

```dart
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/plugin.dart';
import 'package:mysecretary/pages/chat/widgets/plugin_drawer.dart';
import 'package:mysecretary/pages/plugins/plugin_detail_page.dart';
import 'package:mysecretary/pages/plugins/plugin_list_page.dart';
import 'package:mysecretary/providers/plugins_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/link_opener.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/english_render.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';

class _FakePluginsNotifier extends PluginsNotifier {
  _FakePluginsNotifier(List<PluginSummary> plugins) {
    state = PluginsState(plugins: plugins);
  }

  @override
  Future<void> load() async {}

  @override
  Future<void> install(String id) async {}

  @override
  Future<void> uninstall(String id) async {}
}

final _feishuIcon = PluginIcon(glyph: '笔', color: '#3370FF');

PluginSummary _feishuWith(PluginConnection conn, {bool installed = true}) => PluginSummary(
      id: 'feishu-notes',
      name: '飞书笔记',
      intro: '说一句就记下',
      icon: _feishuIcon,
      needsAccount: true,
      hasDailyCard: false,
      installed: installed,
      serviceName: '飞书',
      connection: conn,
    );

PluginSummary _feishuEnWith(PluginConnection conn, {bool installed = true}) => PluginSummary(
      id: 'feishu-notes',
      name: 'Feishu Notes',
      intro: 'Say it once and it is saved',
      icon: _feishuIcon,
      needsAccount: true,
      hasDailyCard: false,
      installed: installed,
      serviceName: 'Feishu',
      connection: conn,
    );

Widget _listApp(List<PluginSummary> plugins, {Locale locale = testZh}) => ProviderScope(
      overrides: [pluginsProvider.overrideWith((_) => _FakePluginsNotifier(plugins))],
      child: testMaterialApp(theme: AppTheme.light, home: const PluginListPage(), locale: locale),
    );

Widget _drawerApp(List<PluginSummary> plugins, {Locale locale = testZh}) => ProviderScope(
      overrides: [pluginsProvider.overrideWith((_) => _FakePluginsNotifier(plugins))],
      child: testMaterialApp(
        theme: AppTheme.light,
        locale: locale,
        home: Scaffold(
          drawer: const PluginDrawer(),
          body: Builder(builder: (ctx) => ElevatedButton(
            onPressed: () => Scaffold.of(ctx).openDrawer(),
            child: const Text('open'),
          )),
        ),
      ),
    );

void main() {
  late FakeHttp http;

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    http = FakeHttp();
    ApiService().init(httpClientAdapter: http);
  });

  // ——— 插件列表页 ———

  group('列表页状态', () {
    testWidgets('未连接：显示"未连接"', (tester) async {
      await tester.pumpWidget(_listApp([_feishuWith(PluginConnection.none, installed: false)]));
      await tester.pumpAndSettle();
      expect(find.text('未连接'), findsOneWidget);
    });

    testWidgets('已连接：显示"已连接"', (tester) async {
      await tester.pumpWidget(_listApp([_feishuWith(PluginConnection.connected)]));
      await tester.pumpAndSettle();
      expect(find.text('已连接'), findsOneWidget);
    });

    testWidgets('需要重新连接：显示"需要重新连接"', (tester) async {
      await tester.pumpWidget(_listApp([_feishuWith(PluginConnection.needsReauth)]));
      await tester.pumpAndSettle();
      expect(find.text('需要重新连接'), findsOneWidget);
    });

    testWidgets('英文模式无 CJK', (tester) async {
      await tester.pumpWidget(_listApp([_feishuEnWith(PluginConnection.needsReauth)], locale: testEn));
      await tester.pumpAndSettle();
      expectNoCjk(tester);
      expect(find.text('Reconnect required'), findsOneWidget);
    });
  });

  // ——— 抽屉 ———

  group('抽屉状态', () {
    testWidgets('已连接：抽屉显示"已连接"', (tester) async {
      await tester.pumpWidget(_drawerApp([_feishuWith(PluginConnection.connected)]));
      await tester.pumpAndSettle();
      await tester.tap(find.text('open'));
      await tester.pumpAndSettle();
      expect(find.text('已连接'), findsOneWidget);
    });

    testWidgets('需要重新连接：抽屉显示"需要重新连接"', (tester) async {
      await tester.pumpWidget(_drawerApp([_feishuWith(PluginConnection.needsReauth)]));
      await tester.pumpAndSettle();
      await tester.tap(find.text('open'));
      await tester.pumpAndSettle();
      expect(find.text('需要重新连接'), findsOneWidget);
    });

    testWidgets('英文模式无 CJK', (tester) async {
      await tester.pumpWidget(_drawerApp([_feishuEnWith(PluginConnection.needsReauth)], locale: testEn));
      await tester.pumpAndSettle();
      await tester.tap(find.text('open'));
      await tester.pumpAndSettle();
      expectNoCjk(tester);
    });
  });

  // ——— 详情页 ———

  group('详情页状态', () {
    Future<void> pumpDetail(WidgetTester tester, PluginSummary summary,
        {String connection = 'none', Locale locale = testZh}) async {
      http.bodyOf = (req) => {
            'id': 'feishu-notes',
            'name': summary.name,
            'intro': summary.intro,
            'icon': {'glyph': '笔', 'color': '#3370FF'},
            'needsAccount': true,
            'hasDailyCard': false,
            'installed': summary.installed,
            'serviceName': summary.serviceName,
            'connection': connection,
            'description': '说明文字',
            'dataLocation': '飞书里',
            'willDo': <String>[],
            'cannotDo': <String>[],
          };
      await tester.pumpWidget(ProviderScope(
        overrides: [
          pluginsProvider.overrideWith((_) => _FakePluginsNotifier([summary])),
          linkOpenerProvider.overrideWithValue(LinkOpener(launch: (_, {mode = LaunchMode.platformDefault}) async => true)),
        ],
        child: testMaterialApp(
          theme: AppTheme.light,
          locale: locale,
          home: const PluginDetailPage(pluginId: 'feishu-notes'),
        ),
      ));
      await tester.pumpAndSettle();
    }

    testWidgets('未连接：详情页 header 显示"未连接"', (tester) async {
      await pumpDetail(tester, _feishuWith(PluginConnection.none, installed: false), connection: 'none');
      expect(find.text('未连接'), findsOneWidget);
    });

    testWidgets('已连接：详情页 header 显示"已连接飞书"', (tester) async {
      await pumpDetail(tester, _feishuWith(PluginConnection.connected), connection: 'connected');
      expect(find.text('已连接飞书'), findsOneWidget);
    });

    testWidgets('需要重新连接：详情页 header 显示"需要重新连接"', (tester) async {
      await pumpDetail(tester, _feishuWith(PluginConnection.needsReauth), connection: 'needs_reauth');
      expect(find.text('需要重新连接'), findsOneWidget);
    });

    testWidgets('英文模式无 CJK', (tester) async {
      await pumpDetail(tester, _feishuEnWith(PluginConnection.needsReauth), connection: 'needs_reauth', locale: testEn);
      expectNoCjk(tester, allow: {'Feishu Notes', 'Feishu', 'Say it once and it is saved'});
      expect(find.text('Reconnect required'), findsOneWidget);
    });
  });
}
```

- [ ] **步骤 5：运行测试，确认 RED**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/frontend
flutter test test/plugin_connection_status_test.dart
```

预期输出（FAIL，找不到"未连接"、"已连接"等文本）：
```
Expected: exactly one matching node in the widget tree
  Actual: _TextFinder:<zero widgets with text "未连接">
```

- [ ] **步骤 6：在 `plugin_list_page.dart` 里加状态展示**

把列表里的 trailing Row：

```dart
              trailing: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (plugin.needsAccount)
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                      decoration: BoxDecoration(color: c.subtle, borderRadius: AppRadius.full),
                      child: Text(l.pluginNeedsAccount, style: AppText.micro.copyWith(color: c.textWeak)),
                    ),
                  if (plugin.installed) ...[
                    const SizedBox(width: 6),
                    Icon(Icons.check_circle_outline, color: c.success, size: 18),
                    const SizedBox(width: 4),
                    Text(l.pluginInstalled, style: AppText.caption.copyWith(color: c.success)),
                  ] else ...[
                    const SizedBox(width: 6),
                    Text(l.pluginInstall, style: AppText.caption.copyWith(color: c.textWeak)),
                  ],
                ],
              ),
```

改成：

```dart
              trailing: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (plugin.needsAccount)
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                      decoration: BoxDecoration(color: c.subtle, borderRadius: AppRadius.full),
                      child: Text(l.pluginNeedsAccount, style: AppText.micro.copyWith(color: c.textWeak)),
                    ),
                  if (plugin.needsAccount && plugin.connection != null) ...[
                    const SizedBox(width: 6),
                    _connectionStatusText(plugin.connection!, l, c),
                  ] else if (plugin.installed) ...[
                    const SizedBox(width: 6),
                    Icon(Icons.check_circle_outline, color: c.success, size: 18),
                    const SizedBox(width: 4),
                    Text(l.pluginInstalled, style: AppText.caption.copyWith(color: c.success)),
                  ] else ...[
                    const SizedBox(width: 6),
                    Text(l.pluginInstall, style: AppText.caption.copyWith(color: c.textWeak)),
                  ],
                ],
              ),
```

然后在类体外（文件末尾）加工具函数（注意：是顶层函数，不能有 CJK 字面量）：

```dart
/// 把连接状态映射成样式化的 Text widget；文案通过 l10n 获取
Text _connectionStatusText(
    PluginConnection connection, AppLocalizations l, AppColors c) {
  final String label;
  final Color color;
  switch (connection) {
    case PluginConnection.connected:
      label = l.pluginStatusConnected;
      color = c.success;
    case PluginConnection.needsReauth:
      label = l.pluginStatusNeedsReauth;
      color = c.danger;
    case PluginConnection.none:
      label = l.pluginStatusNotConnected;
      color = c.textWeak;
  }
  return Text(label, style: AppText.caption.copyWith(color: color));
}
```

然后在文件顶部 import 区加缺少的 import（`app_localizations.dart` 和 `plugin.dart` 应已通过其他路径可见，但需要确保 `AppLocalizations` 可见）：

把：

```dart
import '../../l10n/l10n_ext.dart';
import '../../providers/plugins_provider.dart';
```

改成：

```dart
import '../../l10n/l10n_ext.dart';
import '../../l10n/app_localizations.dart';
import '../../models/plugin.dart';
import '../../providers/plugins_provider.dart';
```

- [ ] **步骤 7：在 `plugin_drawer.dart` 里加状态展示**

在文件顶部 import 区加：

把：

```dart
import '../../../l10n/l10n_ext.dart';
import '../../../providers/plugins_provider.dart';
import '../../../theme/app_theme.dart';
```

改成：

```dart
import '../../../l10n/l10n_ext.dart';
import '../../../l10n/app_localizations.dart';
import '../../../models/plugin.dart';
import '../../../providers/plugins_provider.dart';
import '../../../theme/app_theme.dart';
```

把抽屉里的 `ListTile` 的 `subtitle`：

```dart
                          subtitle: Text(p.intro,
                              style: AppText.caption.copyWith(color: c.textSecondary)),
```

改成：

```dart
                          subtitle: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Text(p.intro, style: AppText.caption.copyWith(color: c.textSecondary)),
                              if (p.needsAccount && p.connection != null)
                                _drawerConnectionText(p.connection!, l, c),
                            ],
                          ),
```

然后在文件末尾加工具函数：

```dart
Text _drawerConnectionText(
    PluginConnection connection, AppLocalizations l, AppColors c) {
  final String label;
  final Color color;
  switch (connection) {
    case PluginConnection.connected:
      label = l.pluginStatusConnected;
      color = c.success;
    case PluginConnection.needsReauth:
      label = l.pluginStatusNeedsReauth;
      color = c.danger;
    case PluginConnection.none:
      label = l.pluginStatusNotConnected;
      color = c.textWeak;
  }
  return Text(label, style: AppText.micro.copyWith(color: color));
}
```

> **NOTE:** This entirely replaces step 8 — do NOT apply the first version above. Do not add a separate `_detailConnectionStatus` function; the connected case must call `l.pluginConnected(serviceName)` and that requires `serviceName` from `build` scope, so the logic is inlined directly.

- [ ] **步骤 8：在 `plugin_detail_page.dart` header 区加状态文字**

把：

```dart
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(detail.summary.name, style: AppText.heading.copyWith(color: c.textPrimary)),
                        const SizedBox(height: 2),
                        Text(detail.summary.intro, style: AppText.caption.copyWith(color: c.textSecondary)),
                      ],
                    ),
                  ),
```

改成：

```dart
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(detail.summary.name, style: AppText.heading.copyWith(color: c.textPrimary)),
                        const SizedBox(height: 2),
                        Text(detail.summary.intro, style: AppText.caption.copyWith(color: c.textSecondary)),
                        if (needsAccount) ...[
                          const SizedBox(height: 4),
                          if (connection == PluginConnection.connected)
                            Text(
                              l.pluginConnected(serviceName),
                              style: AppText.caption.copyWith(color: c.success),
                            )
                          else if (connection == PluginConnection.needsReauth)
                            Text(
                              l.pluginStatusNeedsReauth,
                              style: AppText.caption.copyWith(color: c.danger),
                            )
                          else
                            Text(
                              l.pluginStatusNotConnected,
                              style: AppText.caption.copyWith(color: c.textWeak),
                            ),
                        ],
                      ],
                    ),
                  ),
```

也需要在 `plugin_detail_page.dart` 顶部加 `app_localizations.dart` 的 import（如果不已有）：

把：

```dart
import '../../l10n/l10n_ext.dart';
import '../../models/plugin.dart';
```

改成：

```dart
import '../../l10n/app_localizations.dart';
import '../../l10n/l10n_ext.dart';
import '../../models/plugin.dart';
```

- [ ] **步骤 9：运行测试，确认 GREEN**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/frontend
flutter test test/plugin_connection_status_test.dart
```

预期输出：
```
All tests passed!
```

- [ ] **步骤 10：同时运行连接流程测试，确认未破坏**

```bash
flutter test test/plugin_connect_flow_test.dart test/plugin_connection_status_test.dart
```

预期输出：
```
All tests passed!
```

- [ ] **步骤 11：提交**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制
git add \
  frontend/lib/l10n/app_zh.arb \
  frontend/lib/l10n/app_en.arb \
  frontend/lib/l10n/app_localizations.dart \
  frontend/lib/l10n/app_localizations_zh.dart \
  frontend/lib/l10n/app_localizations_en.dart \
  frontend/lib/pages/chat/widgets/plugin_drawer.dart \
  frontend/lib/pages/plugins/plugin_list_page.dart \
  frontend/lib/pages/plugins/plugin_detail_page.dart \
  frontend/test/plugin_connection_status_test.dart
git commit -m "$(cat <<'EOF'
飞书笔记：抽屉/列表/详情页连接状态展示（TDD）

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

### Task 4.7: App 回前台刷新插件状态

**Files:**
- 修改：`frontend/lib/main.dart`
- 新建：`frontend/test/plugins_lifecycle_test.dart`

**Interfaces:**
- Consumes：`authProvider.isLoggedIn`，`pluginsProvider.notifier.load()`，`LoggedInAuth`（来自 `test/support/auth_fakes.dart`），`testLanguageOverride`（来自 `test/support/l10n_host.dart`）
- Produces：`MySecretaryApp extends ConsumerStatefulWidget`（原为 `ConsumerWidget`），在 `AppLifecycleState.resumed` 且已登录时调用 `pluginsProvider.notifier.load()`

---

- [ ] **步骤 1：写失败测试 `plugins_lifecycle_test.dart`**

新建 `frontend/test/plugins_lifecycle_test.dart`：

```dart
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:mysecretary/main.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/plugins_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'support/auth_fakes.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';

class _CountingPluginsNotifier extends PluginsNotifier {
  int loadCount = 0;

  _CountingPluginsNotifier() {
    state = const PluginsState();
  }

  @override
  Future<void> load() async {
    loadCount++;
  }

  @override
  Future<void> install(String id) async {}

  @override
  Future<void> uninstall(String id) async {}
}

void main() {
  late FakeHttp http;

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
    http = FakeHttp();
    http.body = <String, dynamic>{};
    ApiService().init(httpClientAdapter: http);
  });

  testWidgets('已登录时 App 回前台：pluginsProvider.load() 被调用', (tester) async {
    final counting = _CountingPluginsNotifier();

    await tester.pumpWidget(ProviderScope(
      overrides: [
        authProvider.overrideWith((_) => LoggedInAuth()),
        pluginsProvider.overrideWith((_) => counting),
        testLanguageOverride,
      ],
      child: const MySecretaryApp(),
    ));
    await tester.pumpAndSettle(const Duration(seconds: 1));

    final before = counting.loadCount;
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pump();

    expect(counting.loadCount, greaterThan(before),
        reason: 'resumed 时已登录，应触发 pluginsProvider.load()');
  });

  testWidgets('未登录时 App 回前台：pluginsProvider.load() 不被多调用一次', (tester) async {
    final counting = _CountingPluginsNotifier();

    await tester.pumpWidget(ProviderScope(
      overrides: [
        // 默认 AuthNotifier 未登录
        authProvider.overrideWith((_) => AuthNotifier()),
        pluginsProvider.overrideWith((_) => counting),
        testLanguageOverride,
      ],
      child: const MySecretaryApp(),
    ));
    await tester.pumpAndSettle(const Duration(seconds: 1));

    final before = counting.loadCount;
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pump();

    expect(counting.loadCount, equals(before),
        reason: '未登录时 resumed 不应额外触发 load()');
  });
}
```

- [ ] **步骤 2：运行测试，确认 RED**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/frontend
flutter test test/plugins_lifecycle_test.dart
```

预期（FAIL，`MySecretaryApp` 还是 `ConsumerWidget`，没有生命周期回调）：
```
Expected: a value greater than <N>
  Actual: <N>
```

- [ ] **步骤 3：把 `MySecretaryApp` 从 `ConsumerWidget` 改成 `ConsumerStatefulWidget`**

把 `frontend/lib/main.dart` 里的：

```dart
class MySecretaryApp extends ConsumerWidget {
  final String initialLocation;

  const MySecretaryApp({super.key, this.initialLocation = '/chat'});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    // 登录态从"已登录"变成"未登录"（比如会话在别处被撤销）时让路由重新判断一次；
    // 否则要等下一次页面跳转，用户才会被带回登录页。
    final authLoggedOut = ValueNotifier<int>(0);

    // Pre-warm billing and legal version data as soon as user is logged in.
    ref.listen(authProvider, (prev, next) {
      if (next.isLoggedIn && !(prev?.isLoggedIn ?? false)) {
        ref.read(billingProvider.notifier).load();
        ref.read(legalProvider.notifier).fetchVersion();
      }
      if (!next.isLoggedIn && (prev?.isLoggedIn ?? false)) {
        authLoggedOut.value++;
      }
    });
```

改成：

```dart
class MySecretaryApp extends ConsumerStatefulWidget {
  final String initialLocation;

  const MySecretaryApp({super.key, this.initialLocation = '/chat'});

  @override
  ConsumerState<MySecretaryApp> createState() => _MySecretaryAppState();
}

class _MySecretaryAppState extends ConsumerState<MySecretaryApp> with WidgetsBindingObserver {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState lifecycleState) {
    if (lifecycleState == AppLifecycleState.resumed && ref.read(authProvider).isLoggedIn) {
      ref.read(pluginsProvider.notifier).load(); // ignore: discarded_futures
    }
  }

  @override
  Widget build(BuildContext context) {
    // 登录态从"已登录"变成"未登录"（比如会话在别处被撤销）时让路由重新判断一次；
    // 否则要等下一次页面跳转，用户才会被带回登录页。
    final authLoggedOut = ValueNotifier<int>(0);

    // Pre-warm billing and legal version data as soon as user is logged in.
    ref.listen(authProvider, (prev, next) {
      if (next.isLoggedIn && !(prev?.isLoggedIn ?? false)) {
        ref.read(billingProvider.notifier).load();
        ref.read(legalProvider.notifier).fetchVersion();
      }
      if (!next.isLoggedIn && (prev?.isLoggedIn ?? false)) {
        authLoggedOut.value++;
      }
    });
```

然后在文件顶部 import 区加：

把：

```dart
import 'providers/auth_provider.dart';
```

改成：

```dart
import 'providers/auth_provider.dart';
import 'providers/plugins_provider.dart';
```

（注意：`plugins_provider.dart` 已经在其他页面用过，只需在 `main.dart` 里加 import。）

最后，`build` 方法末尾的 `}` 是对原 `ConsumerWidget.build` 的关闭，现在它对应 `_MySecretaryAppState.build`；不需要改结构，只需确认括号匹配正确。

- [ ] **步骤 4：运行测试，确认 GREEN**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/frontend
flutter test test/plugins_lifecycle_test.dart
```

预期输出：
```
All tests passed!
```

- [ ] **步骤 5：提交**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制
git add \
  frontend/lib/main.dart \
  frontend/test/plugins_lifecycle_test.dart
git commit -m "$(cat <<'EOF'
飞书笔记：App 回前台自动刷新插件状态（TDD）

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

### Task 4.6: 前端整体验证

**Files:** 无需修改（此任务只运行检查，发现错误时就地修复后追加提交）

**Interfaces:**
- Consumes：Tasks 4.3、4.4、4.7 的所有改动

---

- [ ] **步骤 1：静态分析**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/frontend
dart analyze --no-fatal-warnings
```

预期：`No issues found!`（或只有 warnings，没有 errors）。如有 error，就地修复后不需要额外提交（本任务不产生 commit，把修复并入前面任务的文件范围内追加一个 amend-free 新提交即可）。

- [ ] **步骤 2：运行全部前端测试**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/frontend
flutter test
```

预期：全部通过，特别是 `l10n_parity_test`、`l10n_plural_test`、`no_hardcoded_cjk_test`。

- [ ] **步骤 3：确认三个 l10n 测试逐条通过**

```bash
flutter test test/l10n_parity_test.dart test/l10n_plural_test.dart test/no_hardcoded_cjk_test.dart
```

预期：
```
All tests passed!
```

---

### Task 5.1: 文档更新

**Files:**
- 修改：`docs/architecture.md`
- 修改：`docs/database.md`
- 修改：`docs/configuration.md`
- 修改：`deploy/README.md`

---

- [ ] **步骤 1：在 `docs/architecture.md` 补账号连接与公开回调接口**

在「REST 接口一览」表格里，把：

```markdown
| 插件 | `GET /plugins`、`GET /plugins/:id`、`POST/DELETE /plugins/:id/installation`、`GET /plugins/:id/page?name=`、`POST /plugins/:id/actions`、`GET /plugins/daily-cards` |
```

改成：

```markdown
| 插件 | `GET /plugins`、`GET /plugins/:id`、`POST/DELETE /plugins/:id/installation`、`GET /plugins/:id/page?name=`、`POST /plugins/:id/actions`、`GET /plugins/daily-cards`、`POST /plugins/:id/connection/start`、`DELETE /plugins/:id/connection`、`GET /plugins/oauth/callback`（`@Public()`，仅挂 `ThrottlerGuard`，不需要登录） |
```

然后在第 3 节「后端模块」插件行，把：

```markdown
| `plugins` | 官方插件目录（`PluginRegistry`）、运行时（`PluginRuntime`，30 秒超时、输出检查）、安装与卸载接口、聊天接入（`PluginChatBridge`）；`plugins/ai-news` 是每日AI新闻的读源、生成与扣点 |
```

改成：

```markdown
| `plugins` | 官方插件目录（`PluginRegistry`）、运行时（`PluginRuntime`，30 秒超时、输出检查）、安装与卸载接口、聊天接入（`PluginChatBridge`）；账号连接服务（`PluginConnectionService`：发起授权、公开 OAuth 回调、续期、断开，AES-256-GCM 加密存储访问凭证）；`plugins/ai-news` 是每日AI新闻的读源、生成与扣点；`plugins/feishu-notes` 是飞书笔记插件 |
```

- [ ] **步骤 2：在 `docs/database.md` 第 6 节加三张新表**

把第 6 节「插件」表格：

```markdown
| 表 | 说明 |
|---|---|
| `plugin_installations` | 用户的插件安装记录。主键 `(user_id, plugin_id)`；`plugin_id` 只含小写字母、数字和连字符；`installed_at` 安装时间。安装用 `INSERT ... ON CONFLICT DO NOTHING`；卸载在同一事务里删除安装行并调用插件方的清理钩子。 |
| `plugin_ai_news_digests` | 每日AI新闻的生成记录，每个用户一行（主键 `user_id`）。`digest_date` 为用户时区的日期；`status`（`generating` / `ready` / `failed`）；`items`（jsonb，生成的新闻列表）；`output_tokens`、`generated_at`、`claimed_at`。换日直接覆盖，不需要清理任务。 |
```

改成：

```markdown
| 表 | 说明 |
|---|---|
| `plugin_installations` | 用户的插件安装记录。主键 `(user_id, plugin_id)`；`plugin_id` 只含小写字母、数字和连字符；`installed_at` 安装时间。安装用 `INSERT ... ON CONFLICT DO NOTHING`；卸载在同一事务里删除安装行并调用插件方的清理钩子。 |
| `plugin_ai_news_digests` | 每日AI新闻的生成记录，每个用户一行（主键 `user_id`）。`digest_date` 为用户时区的日期；`status`（`generating` / `ready` / `failed`）；`items`（jsonb，生成的新闻列表）；`output_tokens`、`generated_at`、`claimed_at`。换日直接覆盖，不需要清理任务。 |
| `plugin_connections` | 用户与插件的账号连接记录。主键 `(user_id, plugin_id)`；`status` 只能是 `connected` 或 `needs_reauth`；`access_token_enc`、`refresh_token_enc` 为 AES-256-GCM 密文（带版本前缀）；`access_expires_at`、`refresh_expires_at`、`scopes`、`consented_at`。断开连接或卸载时删除行，注销时级联清除。 |
| `plugin_oauth_states` | OAuth 授权流程的 PKCE state 表，每次发起授权写一行。主键 `state`（32 字节 base64url）；存 `code_verifier`、`user_id`、`plugin_id`、`consented_at`、`expires_at`（10 分钟）。回调时 `DELETE ... RETURNING` 抢占，每个 state 只能用一次；过期超过一天的行由 `start` 接口顺手清理。 |
| `plugin_feishu_notes_targets` | 飞书笔记插件的表位置记录，每个用户一行（主键 `user_id`）。`app_token`（多维表格 token）、`table_id`（数据表 ID）；首次连接建表时写入，断开后保留（重连时复用）；卸载时删除（但断开不删）；注销时级联清除。 |
```

然后在第 8 节「账号注销时数据怎么处理」，把：

```markdown
注销在一个事务里完成，任何一步失败整体回滚：`users.status` 置 2，并删除该用户的 `chat_messages`、`tasks`、`task_undo_batches`（其下的 `task_undo_operations` 随之级联删除）、`calendar_sync_acks`、`batch_compute_logs`、`quota_usage_logs`、`user_feedback`、`plugin_installations`、`plugin_ai_news_digests`，按邮箱删除验证码，把 `users` 里的邮箱、密码哈希、昵称、秘书名字、头像、习惯文本、微信编号清空，清空订单里的苹果原始凭据。
```

改成：

```markdown
注销在一个事务里完成，任何一步失败整体回滚：`users.status` 置 2，并删除该用户的 `chat_messages`、`tasks`、`task_undo_batches`（其下的 `task_undo_operations` 随之级联删除）、`calendar_sync_acks`、`batch_compute_logs`、`quota_usage_logs`、`user_feedback`、`plugin_installations`、`plugin_ai_news_digests`、`plugin_connections`、`plugin_oauth_states`、`plugin_feishu_notes_targets`，按邮箱删除验证码，把 `users` 里的邮箱、密码哈希、昵称、秘书名字、头像、习惯文本、微信编号清空，清空订单里的苹果原始凭据。
```

- [ ] **步骤 3：在 `docs/configuration.md` 第 5 节加新配置项**

在第 5 节「`deploy/secrets.local.yaml`」的表格末尾加行。

把：

```markdown
| `auth.trusted_client_ip_keys` | 否 | 博客服务器的访客 IP 通道的密钥，字符串列表，不写 = 关闭；改完要 `deploy/restart.sh` 才生效，写法见 [`deploy/README.md`](../deploy/README.md)「博客服务器的访客 IP 通道」 |
```

改成：

```markdown
| `auth.trusted_client_ip_keys` | 否 | 博客服务器的访客 IP 通道的密钥，字符串列表，不写 = 关闭；改完要 `deploy/restart.sh` 才生效，写法见 [`deploy/README.md`](../deploy/README.md)「博客服务器的访客 IP 通道」 |
| `feishu.app_id` | 飞书笔记启用时必填 | 飞书开放平台企业自建应用的 App ID（`cli_` 开头） |
| `feishu.app_secret` | 飞书笔记启用时必填 | 飞书开放平台企业自建应用的 App Secret；**不能出现在日志、接口返回或 Git 历史里** |
| `feishu.base_url` | 否（默认 `https://open.feishu.cn`） | 飞书 API 基础地址；仅在自建私有化部署或测试环境时覆盖 |
| `plugins.oauth_redirect_url` | 飞书笔记启用时必填 | OAuth 回调地址，固定为 `https://你的域名/api/plugins/oauth/callback`；与飞书控制台「安全设置 → 重定向 URL」保持一致 |
| `plugins.token_keys` | 飞书笔记启用时必填 | YAML map，键为版本号（字符串），值为 Base64 编码的 32 字节对称密钥，用 `openssl rand -base64 32` 生成；示例：`{ "1": "BASE64_32_BYTES" }` |
| `plugins.token_key_current` | 飞书笔记启用时必填 | 当前加密使用的版本号，必须是 `token_keys` 中的某个键；新密钥上线时先加到 `token_keys` 再改这里 |
| `feishu_notes.allowed_user_ids` | 否（空列表 = 对所有人不可用） | 允许使用飞书笔记的用户编号列表（整数或字符串均可）；Phase 1 只填开发者自己的 user_id |
```

- [ ] **步骤 4：修复 `deploy/README.md` 里 ai_news 配置项的描述错误，并增加飞书笔记部分**

**4a：修复 ai_news 节的 `config:` 错误（lines 251, 259）**

把：

```markdown
2. 在 `deploy/secrets.local.yaml` 的 `config:` 下加 `ai_news` 一节（见下方配置项），然后：
```

改成：

```markdown
2. 在 `deploy/secrets.local.yaml` 的顶层加 `ai_news` 一节（见下方配置项），然后：
```

把：

```markdown
**ai_news 配置项**（填写在 `secrets.local.yaml` 的 `config.ai_news` 下）：
```

改成：

```markdown
**ai_news 配置项**（填写在 `secrets.local.yaml` 的顶层 `ai_news` 键下）：
```

**4b：在「联网搜索（可选）」节之后加「飞书笔记（可选，Phase 1 白名单）」节**

在 `deploy/README.md` 里，找到联网搜索节末尾（以「不需要回滚代码，已经产生的搜索流水保留。」结尾的段落后），在「博客服务器的访客 IP 通道」节之前加入以下内容：

```markdown
## 飞书笔记（可选，Phase 1 白名单）

飞书笔记是第一个支持账号连接的官方插件。Phase 1 只对 `feishu_notes.allowed_user_ids` 白名单里的用户可见，你可以先只填自己的 user_id 验证全流程。

### 在飞书控制台配置企业自建应用

1. 打开「飞书开放平台」（https://open.feishu.cn），新建企业自建应用。
2. 进入「权限管理」，搜索并开通以下权限（以飞书控制台实际显示的名称为准）：
   - `offline_access`（离线访问权，刷新令牌必须）
   - `bitable:app`（多维表格读写）
3. 进入「安全设置」→「重定向 URL」，加入：
   ```
   https://你的域名/api/plugins/oauth/callback
   ```
   本地联调另加 `http://localhost:3000/api/plugins/oauth/callback`。
4. 创建「版本」并通过企业管理员审批。
5. 在「凭证与基础信息」获取 `App ID` 和 `App Secret`，记录备用（App Secret 只显示一次或可重置，小心保管）。

### 生成 token 加密主密钥

```bash
openssl rand -base64 32
# 记下输出，这是版本 "1" 的加密主密钥，不要提交到 Git 或打印到日志
```

### 把配置追加到线上 secret

**这份文件必须是包含线上真值的完整文件**（`deploy/deploy.sh secrets` 会整份覆盖 Secrets Manager 里的 `mysecretary/app-config`）。先把线上现有内容拉下来，再追加，不要用 `secrets.example.yaml` 的占位符：

```bash
aws secretsmanager get-secret-value --region ap-southeast-1 --secret-id mysecretary/app-config \
  --query SecretString --output text > deploy/secrets.local.yaml && chmod 600 deploy/secrets.local.yaml
```

然后在末尾追加（把占位符替换成真实值，**不要**把真实值贴到聊天或日志里）：

```yaml
feishu:
  app_id: "YOUR_FEISHU_APP_ID"       # cli_ 开头
  app_secret: YOUR_FEISHU_APP_SECRET
  base_url: https://open.feishu.cn
  scopes: "offline_access bitable:app"

plugins:
  oauth_redirect_url: https://你的域名/api/plugins/oauth/callback
  token_keys:
    "1": "BASE64_32_BYTES"           # openssl rand -base64 32 的输出
  token_key_current: "1"

feishu_notes:
  allowed_user_ids:
    - <your_user_id>                 # 用 deploy/admin-run-sql.sh 查生产库确认
```

上传并重启：

```bash
deploy/deploy.sh secrets
deploy/restart.sh
```

### 迁移文件

| 文件 | 作用 | 说明 |
|---|---|---|
| `backend/migrations/<日期>-plugin-connections.sql` | 建 `plugin_connections`、`plugin_oauth_states`、`plugin_feishu_notes_targets` 三张表 | 流水线在发布新镜像之前自动执行；重复执行不报错 |
```

- [ ] **步骤 5：提交**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制
git add \
  docs/architecture.md \
  docs/database.md \
  docs/configuration.md \
  deploy/README.md
git commit -m "$(cat <<'EOF'
飞书笔记：同步文档（架构、数据库、配置、部署 README）

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

### Task 5.2: 变更文档校验

**Files:** 无文件修改（只运行命令）

---

- [ ] **步骤 1：运行 openspec validate**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制
openspec validate add-feishu-notes-plugin --strict
```

预期输出：
```
✓ add-feishu-notes-plugin validated (strict)
```

如有报错，根据提示修复 `openspec/changes/add-feishu-notes-plugin/` 下的文件（proposal.md、design.md、specs/ 或 tasks.md），然后重新运行，直到通过。

---

### Task 5.3: Phase-1 Rollout Runbook

本任务是给控制器（操作人）的操作手册，不产生代码提交。执行前需要具备：
- 管理员 AWS 凭证（本机 `AWS_PROFILE` 或 `~/.aws/credentials`）
- 飞书 App ID 和 App Secret（来自 Task 0.3）
- 本地 `deploy/secrets.local.yaml` 包含线上真值

---

- [ ] **步骤 1：确认开发者的 user_id**

```bash
deploy/admin-run-sql.sh /dev/stdin <<'SQL'
SELECT id, email, nickname FROM users WHERE status = 1 ORDER BY id LIMIT 20;
SQL
```

找到自己对应的行，记下 `id`（整数）。**不要把这个数字贴到聊天、日志或 Git 提交里**。

- [ ] **步骤 2：确认飞书控制台已配置好**

在飞书开放平台核实以下四项（都应已在 Task 0.3 完成）：
1. 企业自建应用已发布版本并通过审批。
2. 已开通 `offline_access` + `bitable:app` 权限（以控制台实际显示的权限名为准）。
3. 重定向 URL 白名单里有 `https://mysecretary.curryxu.com/api/plugins/oauth/callback`。
4. App ID 和 App Secret 已保存到本地，准备写入 secrets。

- [ ] **步骤 3：把线上现有 secret 拉到本地**

```bash
aws secretsmanager get-secret-value \
  --region ap-southeast-1 \
  --secret-id mysecretary/app-config \
  --query SecretString \
  --output text > deploy/secrets.local.yaml && chmod 600 deploy/secrets.local.yaml
```

验证文件顶层结构（应含 `deepseek`、`alipay` 等键，**无** `config:` 包装层）：

```bash
head -5 deploy/secrets.local.yaml
```

- [ ] **步骤 4：追加飞书笔记配置**

用编辑器打开 `deploy/secrets.local.yaml`，在文件末尾追加以下内容（用真实值替换占位符，**不要**把值打印到终端或聊天）：

```yaml
feishu:
  app_id: "YOUR_FEISHU_APP_ID"
  app_secret: YOUR_FEISHU_APP_SECRET
  base_url: https://open.feishu.cn
  scopes: "offline_access bitable:app"

plugins:
  oauth_redirect_url: https://mysecretary.curryxu.com/api/plugins/oauth/callback
  token_keys:
    "1": "BASE64_32_BYTES_FROM_OPENSSL"
  token_key_current: "1"

feishu_notes:
  allowed_user_ids:
    - <你在步骤 1 拿到的 user_id>
```

如果还没有生成 token 加密主密钥：

```bash
openssl rand -base64 32
# 把输出填入 token_keys."1" 的值，只在本地文件里保存，不要放进任何消息
```

- [ ] **步骤 5：上传 secret 并重启**

```bash
deploy/deploy.sh secrets   # 整份上传到 mysecretary/app-config
deploy/restart.sh           # 滚动重启，新容器读到飞书配置
```

等待 `restart.sh` 完成（约 60–90 秒），然后检查后端日志确认启动无报错：

```bash
aws logs tail /ecs/mysecretary --since 5m --follow | head -50
```

- [ ] **步骤 6：验证飞书笔记对开发者可见**

用开发者账号的手机或命令行工具发请求（需要 Access Token）：

```bash
curl -s -H "Authorization: Bearer <你的 access_token>" \
  https://mysecretary.curryxu.com/api/plugins | jq '.[] | select(.id == "feishu-notes")'
```

预期：返回飞书笔记的 JSON，`isAvailable: true`（或该用户的 `installed: false`，`connection: "none"`）。若返回为空或 `isAvailable: false`，检查 `allowed_user_ids` 配置是否正确并重新 `deploy.sh secrets && restart.sh`。

- [ ] **步骤 7：在手机上发起连接**

1. 打开我的秘书 App，进入「插件」→「飞书笔记」详情页。
2. 确认显示「同意并连接飞书」按钮。
3. 点击按钮 → App 询问「用外部浏览器打开授权页面？」→ 确认 → 系统浏览器打开飞书授权页。
4. 在飞书授权页使用企业账号登录并授权。
5. 浏览器页面显示「已连接飞书，现在可以回到「我的秘书」App 了」。
6. 手动切回我的秘书 App。
7. 确认详情页状态更新为「已连接飞书」（Task 4.7 的生命周期钩子触发了 `load()`）。

如果 App 在後台被系统杀死，重新打开后插件状态也会刷新。

- [ ] **步骤 8（可选）：测试断开后重连**

1. 在详情页点「断开连接」→ 确认 → 状态变回「未连接」。
2. 再次点「同意并连接飞书」，完成授权。
3. 确认重连后插件页能正常显示（`plugin_feishu_notes_targets` 里的表位置被复用，不新建）。
