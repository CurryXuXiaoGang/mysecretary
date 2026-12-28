import worklet from './pcm.worklet.js?url&no-inline'; // 不能并进脚本里：网页的安全头不许 data: 脚本

// 麦克风：给出 16 kHz、16 位、单声道的声音，每 100 毫秒一块，和手机一样
const RATE = 16_000;
const CHUNK = RATE / 10 * 2;
type Chunk = Uint8Array<ArrayBuffer>;

// 攒成一样大的块；rest 交出最后的零头
export function chunker(emit: (chunk: Chunk) => void) {
  let pending: Chunk = new Uint8Array(0);
  return {
    add(data: ArrayBuffer) {
      const all = new Uint8Array(pending.length + data.byteLength);
      all.set(pending);
      all.set(new Uint8Array(data), pending.length);
      let from = 0;
      for (; all.length - from >= CHUNK; from += CHUNK) emit(all.slice(from, from + CHUNK));
      pending = all.slice(from);
    },
    rest() {
      if (pending.length) emit(pending);
      pending = new Uint8Array(0);
    },
  };
}

export const canRecord = () => !!navigator.mediaDevices?.getUserMedia && typeof AudioWorkletNode !== 'undefined';

// 要在点击里同步调用：Safari 只在点击里允许启动声音。started 在真的开始录时完成，录不了就失败。
// opened 是麦克风打开了、声音脚本可能还没下完；lost 是录到一半麦克风断开（拔掉、蓝牙断了）。
// stop 什么时候都能调；还在问能不能用麦克风时就停的，之后点了「允许」也马上关掉
export function record(emit: (chunk: Chunk) => void, opened = () => {}, lost = () => {}) {
  let on = true, context: AudioContext | undefined, stream: MediaStream | undefined, awake: WakeLockSentinel | undefined;
  const chunks = chunker(emit);
  const release = () => stream?.getTracks().forEach((track) => track.stop());
  const start = async () => {
    context = new AudioContext({ sampleRate: RATE }); // 麦克风多半是 48 kHz，浏览器自己换算
    const run = () => { context!.resume().catch(() => {}); }; // Safari 里没拿到麦克风时会失败，录不了的原因另外说
    run();
    const asked = navigator.mediaDevices.getUserMedia({ audio: true }).then((s) => {
      stream = s;
      if (!on) release();
      else {
        if (context!.state !== 'running') run(); // iPhone 弹权限框时可能把声音停住了
        s.getAudioTracks()[0].onended = () => { if (on) lost(); }; // 自己关的不会有这个通知
        opened();
      }
      return s;
    });
    const [source] = await Promise.all([asked, context.audioWorklet.addModule(worklet)]);
    if (!on) return;
    const node = new AudioWorkletNode(context, 'pcm', { channelCount: 1, channelCountMode: 'explicit' });
    node.port.onmessage = (e: MessageEvent<ArrayBuffer>) => { if (on) chunks.add(e.data); };
    context.createMediaStreamSource(source).connect(node);
  };
  const started = start();
  // 手机没人碰，30 秒就自动锁屏，录音跟着断。不支持的、不给的就算了。排在后面：点击的机会先给声音用
  navigator.wakeLock?.request('screen').then((lock) => { if (on) awake = lock; else void lock.release(); }, () => {});
  return {
    started,
    stop() {
      if (!on) return;
      on = false;
      chunks.rest();
      release();
      void awake?.release();
      void context?.close().catch(() => {});
    },
  };
}
