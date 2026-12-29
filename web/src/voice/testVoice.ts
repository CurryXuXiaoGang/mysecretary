import { act } from '@testing-library/react';
import { vi } from 'vitest';

// 测试里的假麦克风、假连接：jsdom 两样都没有。只有测试用
export const io = {
  sockets: [] as FakeSocket[],
  mics: [] as { stop: () => void; on: boolean; unplug: () => void }[],
  contexts: [] as { rate?: number; closed: boolean; resumed: number }[],
  state: 'running', // 拿到麦克风时声音在不在跑
  script: (): Promise<unknown> => Promise.resolve(), // 声音脚本下载得怎么样
  convert: () => {}, // 旧版 Firefox 换算不了时，在这里抛错
  allow: () => {}, // 用户点了「允许」
  deny: (_name: string) => {}, // 用户点了「不允许」，或者没有麦克风
  hear: (_samples: number) => {}, // 麦克风收到这么多个采样
  asked: 0, // 要过几次麦克风
};

export class FakeSocket {
  static OPEN = 1;
  readyState = 0;
  binaryType = '';
  sent: (string | number)[] = []; // 文本帧原样，音频帧记字节数
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onclose?: () => void;
  constructor(public url: string) { io.sockets.push(this); }
  send(data: string | ArrayBuffer | ArrayBufferView) {
    if (this.readyState !== 1) throw new Error('还没连上');
    this.sent.push(typeof data === 'string' ? (JSON.parse(data) as { type: string }).type : data.byteLength);
  }
  close() { this.readyState = 3; }
  // 下面是服务端做的事
  open() { this.readyState = 1; this.onopen?.(); }
  say(message: object) { this.onmessage?.({ data: JSON.stringify(message) }); }
  drop() { this.readyState = 3; this.onclose?.(); }
}
export const socket = () => io.sockets[io.sockets.length - 1];

export function fakeVoice() {
  Object.assign(io, { sockets: [], mics: [], contexts: [], state: 'running', asked: 0, script: () => Promise.resolve(), convert: () => {} });
  class FakeContext {
    self: (typeof io.contexts)[number];
    constructor(options?: { sampleRate?: number }) { this.self = { rate: options?.sampleRate, closed: false, resumed: 0 }; io.contexts.push(this.self); }
    get state() { return io.state; }
    audioWorklet = { addModule: () => io.script() };
    createMediaStreamSource = () => { io.convert(); return { connect: () => {} }; };
    resume = () => { this.self.resumed++; return Promise.reject(new DOMException('', 'InvalidStateError')); }; // Safari 里没拿到麦克风时会这样，不能没人接
    close = async () => { this.self.closed = true; };
  }
  class FakeNode {
    port = { onmessage: null as ((e: { data: ArrayBuffer }) => void) | null };
    constructor() { io.hear = (samples) => this.port.onmessage?.({ data: new Int16Array(samples).buffer }); }
  }
  vi.stubGlobal('AudioContext', FakeContext);
  vi.stubGlobal('AudioWorkletNode', FakeNode);
  vi.stubGlobal('WebSocket', FakeSocket);
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: {
    getUserMedia: () => new Promise((resolve, reject) => {
      io.asked++;
      io.allow = () => {
        const mic = { on: true, onended: undefined as (() => void) | undefined, stop() { this.on = false; }, unplug() { this.onended?.(); } };
        io.mics.push(mic);
        resolve({ getTracks: () => [mic], getAudioTracks: () => [mic] });
      };
      io.deny = (name) => reject(new DOMException('', name));
    }),
  } });
}
export const noVoice = () => { delete (navigator as { mediaDevices?: unknown }).mediaDevices; };

// 假的朗读
type FakeVoice = { name: string; lang: string; localService: boolean; default?: boolean };
export const speaker = { voices: [] as FakeVoice[], said: [] as string[], voice: '', stopped: 0, listeners: 0, loaded: () => {} };
export function fakeSpeaker() {
  Object.assign(speaker, { voices: [{ name: 'Tingting', lang: 'zh-CN', localService: true }], said: [], voice: '', stopped: 0, listeners: 0, loaded: () => {} });
  vi.stubGlobal('SpeechSynthesisUtterance', class { voice?: FakeVoice; constructor(public text: string) {} });
  vi.stubGlobal('speechSynthesis', {
    getVoices: () => speaker.voices,
    addEventListener: (_: string, done: () => void) => { speaker.listeners++; speaker.loaded = done; },
    removeEventListener: () => { speaker.listeners--; },
    speak: (u: { text: string; voice?: FakeVoice }) => { speaker.said.push(u.text); speaker.voice = u.voice?.name ?? ''; },
    cancel: () => { speaker.stopped++; },
  });
}
export const noSpeaker = () => { vi.unstubAllGlobals(); };

// 等一轮异步的事做完
export const settle = () => act(async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); });
