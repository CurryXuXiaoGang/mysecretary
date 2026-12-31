import { describe, expect, it } from 'vitest';
import { PackageKinds, type PackageKind } from './package-kind';

const kind = (name: PackageKind['kind']): PackageKind => ({
  kind: name,
  source: async () => null,
  parse: raw => raw,
  toProvider: () => { throw new Error('用不到'); },
  reviewFacts: () => [],
});

describe('PackageKinds', () => {
  it('按种类取回登记过的那一个，没登记的是 undefined', () => {
    const kinds = new PackageKinds();
    const recipe = kind('recipe');
    kinds.register(recipe);
    expect(kinds.get('recipe')).toBe(recipe);
    expect(kinds.get('remote')).toBeUndefined();
  });

  it('同一种类登记两次报错', () => {
    const kinds = new PackageKinds();
    kinds.register(kind('remote'));
    expect(() => kinds.register(kind('remote'))).toThrow('remote');
  });
});
