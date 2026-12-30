import { describe, it, expect, afterAll, vi } from 'vitest';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createAppLogger } from '../../app.logger';
import { captureLogs } from '../../testing/logs';
import { createTestDataSource, destroyTestDataSource } from '../../testing/test-db';
import { createPluginsApp, PLUGINS_ENTITIES, resetPluginsDb } from '../testing/plugins-http-fixture';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(PLUGINS_ENTITIES);
afterAll(async () => { await destroyTestDataSource(ds); });

describe.skipIf(!ds)('写库出错时的日志', () => {
  it('写给 AI 的要求里带半个表情：返回 500，全部日志里没有原文', async () => {
    const [userA] = await resetPluginsDb(ds!);
    const ctx = await createPluginsApp(ds!, [], [], { allowedUserIds: [userA] });
    ctx.app.useLogger(createAppLogger({ LOG_FORMAT: 'json' })!);
    const logs = captureLogs();
    try {
      const res = await request(ctx.baseUrl)
        .post('/api/plugins/mine')
        .set({ Authorization: `Bearer ${ctx.tokenFor(userA)}` })
        .send({
          name: '喝水', icon: { glyph: '水', color: '#2563EB' }, intro: '每天记一记喝了几杯水',
          record: { fields: [{ label: '杯数', type: 'number' }] },
          abilities: [{ action: 'add_record', when: '用户说喝了水时' }],
          daily: { source: 'model', prompt: '紫色长颈鹿\ud83d' },
        });
      const out = logs.lines().join('\n');
      expect(res.status).toBe(500);
      expect(out).toContain('QueryFailedError');
      expect(out).not.toContain('紫色长颈鹿');
    } finally {
      logs.restore();
      await ctx.app.close();
    }
  });
});
