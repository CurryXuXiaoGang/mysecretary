// 临时走查用，不提交
import { it } from 'vitest';
import { writeFileSync, existsSync } from 'fs';
import { AIMessage } from '@langchain/core/messages';
import { createTestDataSource, destroyTestDataSource } from './testing/test-db';
import { createPluginsApp, insertRecipe, PLUGINS_ENTITIES, resetPluginsDb } from './plugins/testing/plugins-http-fixture';

const run = (name: string, glyph: string, color: string, intro: string) => ({
  version: 1, language: 'zh', name, icon: { glyph, color }, intro,
  record: { fields: [{ key: 'f1', label: '距离', type: 'number', unit: '公里' }] },
  abilities: [
    { action: 'add_record', when: '用户说跑了多远时', example: '跑了 5 公里' },
    { action: 'ask_model', when: '用户要鼓励时', example: '给我打打气', prompt: '根据最近的记录写一句鼓励的话' },
  ],
  page: { show: 'records' },
  remind: { times: ['21:00'], days: [1, 2, 3, 4, 5, 6, 7], text: '今天跑了吗' },
});

it('走查服务', async () => {
  const ds = (await createTestDataSource(PLUGINS_ENTITIES))!;
  const [author, other] = await resetPluginsDb(ds);
  const [{ id: boss }] = await ds.query('INSERT INTO users (nickname) VALUES (NULL) RETURNING id');
  const ctx = await createPluginsApp(ds, [], [], {
    allowedUserIds: ['*'], marketUsers: [author, other], reviewers: [String(boss)],
    model: { invoke: async () => new AIMessage('（走查用的假 AI）今天也很棒，继续保持！') } as never,
  });
  const source = await insertRecipe(ds, author, run('跑步打卡', '跑', '#2563EB', '记每次跑了多远'), { install: true });
  const second = await insertRecipe(ds, author, run('晚间复盘', '晚', '#7C3AED', '睡前记一记今天跑了多远'), { install: true });
  const users = { author, other, boss: String(boss) };
  const save = () => writeFileSync('/tmp/market-demo.json', JSON.stringify({
    url: ctx.baseUrl.replace('[::1]', '127.0.0.1'), source, second,
    tokens: Object.fromEntries(Object.entries(users).map(([k, v]) => [k, ctx.tokenFor(v)])), ids: users,
  }));
  save();
  for (let i = 1; !existsSync('/tmp/market-demo.stop'); i++) {
    if (i % 240 === 0) save();
    await new Promise(r => setTimeout(r, 1000));
  }
  await ctx.app.close();
  await destroyTestDataSource(ds);
}, 7_200_000);
