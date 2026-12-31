// 临时：只看海外机器连不连得到两家笔记服务，看完就删。不带任何密钥。
import { it } from 'vitest';

const probes: Array<[string, string, RequestInit]> = [
  ['youdao-sse', 'https://open.mail.163.com/api/ynote/mcp/sse', { headers: { accept: 'text/event-stream' } }],
  ['yinxiang-search', 'https://app.yinxiang.com/third/ai-chat-note/grpc-api/search/searchNotesByFilter', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"source":"skill"}',
  }],
];

it('connectivity probe', async () => {
  for (const [name, url, init] of probes) {
    for (let attempt = 1; attempt <= 3; attempt++) {
      const started = Date.now();
      try {
        const res = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) });
        const reader = res.body?.getReader();
        const first = reader ? await reader.read() : undefined;
        const body = Buffer.from(first?.value ?? []).toString('utf8').slice(0, 300);
        await reader?.cancel();
        process.stdout.write(`PROBE ${name} #${attempt} status=${res.status} ms=${Date.now() - started} type=${res.headers.get('content-type')} body=${JSON.stringify(body)}\n`);
      } catch (err) {
        const e = err as Error & { cause?: { code?: string } };
        process.stdout.write(`PROBE ${name} #${attempt} error=${e.name} code=${e.cause?.code} ms=${Date.now() - started}\n`);
      }
    }
  }
}, 180_000);
