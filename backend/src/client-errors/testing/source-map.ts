import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function vlq(n: number): string {
  let v = n < 0 ? (-n << 1) | 1 : n << 1;
  let out = '';
  do {
    const digit = v & 31;
    v >>>= 5;
    out += B64[v ? digit | 32 : digit];
  } while (v);
  return out;
}

/**
 * 在 <dir>/assets 下写一份只有一行产物的 map（位置都从 1 起）：
 * 1:1 → src/pages/ChatPage.tsx:42:7，原名 sendMessage
 * 1:101 → src/pages/ChatPage.tsx:50:3，没有原名
 * 1:201 → node_modules/react-dom/client.js:9:1，原名 renderRoot
 * 1:301 → 没有对应的源码（后面 1:401 那段是垫的：Node 解析不对结尾处的无源码段）
 */
export function writeSampleMap(dir: string, jsFile: string): void {
  const segments = [[0, 0, 41, 6, 0], [100, 0, 8, -4], [100, 1, -41, -2, 1], [100], [100, 0, 0, 0, 0]];
  mkdirSync(join(dir, 'assets'), { recursive: true });
  writeFileSync(
    join(dir, 'assets', `${jsFile}.map`),
    JSON.stringify({
      version: 3,
      sources: ['../../src/pages/ChatPage.tsx', '../../node_modules/react-dom/client.js'],
      names: ['sendMessage', 'renderRoot'],
      mappings: segments.map((s) => s.map(vlq).join('')).join(','),
    }),
  );
}
