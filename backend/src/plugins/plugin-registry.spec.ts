import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { PluginRegistry } from './plugin-registry';
import { FakePluginProvider, makeFakeCapability } from './testing/fake-plugin';
import type { PluginCapability } from './plugin.types';

function makeCapability(name: string, description: string): PluginCapability {
  return {
    name,
    description,
    schema: z.object({}),
    invoke: async () => ({ result: {} }),
  };
}

describe('PluginRegistry 构造时校验登记表', () => {
  it('合法的登记表：能正常构造', () => {
    const a = new FakePluginProvider({ id: 'plugin-a', capabilities: [makeFakeCapability('do_thing', { result: {} })] });
    const b = new FakePluginProvider({ id: 'plugin-b' });
    expect(() => new PluginRegistry([a, b])).not.toThrow();
  });

  it('空登记表：能正常构造', () => {
    expect(() => new PluginRegistry([])).not.toThrow();
  });

  // ── 编号格式 ────────────────────────────────────────────────────────────

  it('插件编号含大写字母：抛 Error，消息含编号', () => {
    const p = new FakePluginProvider({ id: 'BadPlugin' });
    expect(() => new PluginRegistry([p])).toThrow(/BadPlugin/);
  });

  it('插件编号含下划线：抛 Error，消息含编号', () => {
    const p = new FakePluginProvider({ id: 'bad_plugin' });
    expect(() => new PluginRegistry([p])).toThrow(/bad_plugin/);
  });

  it('插件编号超过 40 字符：抛 Error', () => {
    const longId = 'a'.repeat(41);
    const p = new FakePluginProvider({ id: longId });
    expect(() => new PluginRegistry([p])).toThrow(new RegExp(longId));
  });

  it('插件编号为空字符串：抛 Error', () => {
    const p = new FakePluginProvider({ id: '' });
    expect(() => new PluginRegistry([p])).toThrow();
  });

  // ── 编号不重复 ───────────────────────────────────────────────────────────

  it('两个插件共享相同编号：抛 Error，消息含编号', () => {
    const a = new FakePluginProvider({ id: 'dup-id' });
    const b = new FakePluginProvider({ id: 'dup-id' });
    expect(() => new PluginRegistry([a, b])).toThrow(/dup-id/);
  });

  // ── 能力数量 ─────────────────────────────────────────────────────────────

  it('插件有 5 项能力：合法，不抛', () => {
    const caps = Array.from({ length: 5 }, (_, i) => makeCapability(`cap_${i}`, '说明'));
    const p = new FakePluginProvider({ id: 'five-caps', capabilities: caps });
    expect(() => new PluginRegistry([p])).not.toThrow();
  });

  it('插件有 6 项能力：抛 Error，消息含编号', () => {
    const caps = Array.from({ length: 6 }, (_, i) => makeCapability(`cap_${i}`, '说明'));
    const p = new FakePluginProvider({ id: 'too-many', capabilities: caps });
    expect(() => new PluginRegistry([p])).toThrow(/too-many/);
  });

  // ── 能力名格式 ──────────────────────────────────────────────────────────

  it('能力名以数字开头：抛 Error，消息含插件编号', () => {
    const p = new FakePluginProvider({ id: 'my-plugin', capabilities: [makeCapability('1bad', '说明')] });
    expect(() => new PluginRegistry([p])).toThrow(/my-plugin/);
  });

  it('能力名含大写字母：抛 Error，消息含插件编号', () => {
    const p = new FakePluginProvider({ id: 'my-plugin2', capabilities: [makeCapability('Bad', '说明')] });
    expect(() => new PluginRegistry([p])).toThrow(/my-plugin2/);
  });

  it('能力名含连字符：抛 Error，消息含插件编号', () => {
    const p = new FakePluginProvider({ id: 'my-plugin3', capabilities: [makeCapability('bad-name', '说明')] });
    expect(() => new PluginRegistry([p])).toThrow(/my-plugin3/);
  });

  it('能力名超过 31 字符（含首字母）：抛 Error', () => {
    const longName = 'a' + 'b'.repeat(31); // 32 chars total
    const p = new FakePluginProvider({ id: 'my-plugin4', capabilities: [makeCapability(longName, '说明')] });
    expect(() => new PluginRegistry([p])).toThrow(/my-plugin4/);
  });

  it('能力名恰好 31 字符：合法，不抛', () => {
    const name = 'a' + 'b'.repeat(30); // 31 chars — a + 30 more
    const p = new FakePluginProvider({ id: 'my-plugin5', capabilities: [makeCapability(name, '说明')] });
    expect(() => new PluginRegistry([p])).not.toThrow();
  });

  // ── 能力说明长度 ─────────────────────────────────────────────────────────

  it('能力说明恰好 200 字：合法，不抛', () => {
    const desc = '字'.repeat(200);
    const p = new FakePluginProvider({ id: 'ok-desc', capabilities: [makeCapability('my_cap', desc)] });
    expect(() => new PluginRegistry([p])).not.toThrow();
  });

  it('能力说明 201 字：抛 Error，消息含插件编号', () => {
    const desc = '字'.repeat(201);
    const p = new FakePluginProvider({ id: 'long-desc', capabilities: [makeCapability('my_cap', desc)] });
    expect(() => new PluginRegistry([p])).toThrow(/long-desc/);
  });
});
