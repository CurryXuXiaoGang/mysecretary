import { api, testMode } from '../api';
import { record } from './recorder';

// 一次说话的全过程，不管界面。规则和手机 voice_input_controller.dart 一样，除了这几条：
// 说到一半出错，已经识别的文字留下；切走算说完，不算取消；打开麦克风 10 秒还没连上就停，不让人一直白说；
// 浏览器不说为什么连不上，所以连不上就先发一个普通请求（登录过期会续期，续不了去登录页）再连一次
export type Phase = 'asking' | 'recording' | 'finishing'; // 在等麦克风；在录；说完了，等最后的文字
export type Trouble = 'permission' | 'noMic' | 'busy' | 'noSound' | 'unavailable' | 'empty' | 'limit';
type Events = {
  phase: (phase: Phase) => void;
  text: (text: string) => void; // 到现在为止识别出来的
  end: (text: string, trouble?: Trouble) => void; // 一次说话恰好一次。text 是要留下的文字
};
type FromServer = { type: 'ready' } | { type: 'partial' | 'final'; segment: number; text: string }
  | { type: 'done'; text: string; reason: string } | { type: 'error'; code: string };

const LIMIT = 60_000, WAIT_RESULT = 3_000, WAIT_CONNECT = 10_000;
const TROUBLES: Record<string, Trouble> = { busy: 'busy', idle_timeout: 'noSound', NotAllowedError: 'permission', NotFoundError: 'noMic' };

export type Speech = ReturnType<typeof speak>;
export function speak(on: Events) {
  let phase: Phase = 'asking', over = false, open = false, ready = false, renewed = false, hitLimit = false;
  let socket: WebSocket | undefined;
  let limit: ReturnType<typeof setTimeout>, wait: ReturnType<typeof setTimeout>;
  const early: Uint8Array<ArrayBuffer>[] = []; // 还没连上时录到的，连上再补发
  const segments: string[] = []; // 每一段最新的文字
  const settled = new Set<number>(); // 定稿的段不再变
  const text = () => segments.join('');

  const end = (keep: string, trouble?: Trouble) => {
    if (over) return;
    over = true;
    clearTimeout(limit);
    clearTimeout(wait);
    window.removeEventListener('offline', lost);
    mic.stop();
    socket?.close();
    on.end(keep, trouble);
  };
  const lost = () => end(text(), 'unavailable');
  const settle = () => { // 以已经收到的为准
    if (!ready) lost(); // 一直没连上，不能说成没听清
    else end(text(), !text() ? 'empty' : hitLimit ? 'limit' : undefined);
  };
  const giveUp = (after: number) => {
    clearTimeout(wait);
    wait = setTimeout(settle, after);
  };
  const askResult = () => {
    socket!.send('{"type":"stop"}');
    giveUp(WAIT_RESULT);
  };
  const receive = (m: FromServer) => {
    if (m.type === 'ready') {
      ready = true;
      clearTimeout(wait);
      early.splice(0).forEach((chunk) => socket!.send(chunk));
      if (phase === 'finishing') askResult();
    } else if (m.type === 'partial' || m.type === 'final') {
      if (settled.has(m.segment)) return;
      if (m.type === 'final') settled.add(m.segment);
      segments[m.segment] = m.text;
      on.text(text());
    } else if (m.type === 'done') {
      segments.splice(0, Infinity, m.text);
      hitLimit ||= m.reason === 'max_duration';
      settle();
    } else if (m.type === 'error') end(text(), TROUBLES[m.code] ?? 'unavailable');
  };
  const connect = () => {
    const ws = socket = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/api/voice/transcribe${testMode.on() ? '?test=1' : ''}`);
    let opened = false;
    ws.onopen = () => {
      opened = true;
      ws.send('{"type":"start"}');
    };
    ws.onmessage = (e: MessageEvent<string>) => { if (!over) receive(JSON.parse(e.data) as FromServer); };
    ws.onclose = async () => {
      if (over) return;
      if (opened && phase === 'finishing') return settle();
      if (opened || renewed) return lost();
      renewed = true;
      const ok = await api('/users/me').then(() => true, () => false);
      if (over) return;
      if (ok) connect();
      else lost();
    };
  };
  const finish = () => {
    if (phase === 'asking') return end(''); // 还没开始录
    if (over || phase === 'finishing') return;
    phase = 'finishing';
    clearTimeout(limit);
    mic.stop(); // 最后的零头在这里交出来
    on.phase(phase);
    if (ready) askResult();
    else giveUp(WAIT_CONNECT);
  };

  // 断网时浏览器要很久才发现连接没了，听系统的通知
  window.addEventListener('offline', lost);
  const mic = record((chunk) => {
    if (over) return;
    if (ready) socket!.send(chunk);
    else early.push(chunk);
  }, () => {
    if (document.visibilityState !== 'visible') return end(''); // 人已经切走了
    open = true;
    giveUp(WAIT_CONNECT);
  }, () => end(text(), 'noMic'));
  mic.started.then(() => {
    if (over) return;
    phase = 'recording';
    on.phase(phase);
    limit = setTimeout(() => { hitLimit = true; finish(); }, LIMIT);
    connect(); // 拿到麦克风才连：第一次要等用户点「允许」，先连的话服务端等不到声音就断了
  }, (e: Error) => end('', TROUBLES[e.name] ?? 'unavailable'));

  return {
    finish,
    cancel() {
      if (ready && !over) socket!.send('{"type":"cancel"}');
      end('');
    },
    hidden: () => { if (open) finish(); }, // 切到别的标签页就是说完了；还在问能不能用麦克风的，回来接着
    leave: () => end(text()), // 离开这一页：马上停，识别出来的留下
  };
}
