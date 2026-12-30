// 本机假的模型接口：测模型库真实的收发行为，不连外网
import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface FakeLlmServer { url: string; close(): void }

export async function startFakeLlmServer(
  reply: (body: { stream?: boolean }, res: ServerResponse) => void,
): Promise<FakeLlmServer> {
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => reply(JSON.parse(raw), res));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
