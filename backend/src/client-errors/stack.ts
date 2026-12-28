import { readFileSync } from 'node:fs';
import { SourceMap } from 'node:module';
import { join } from 'node:path';
import { MAX_POSITION } from './report';

export interface Frame {
  fn?: string | null;
  file: string;
  line: number;
  col: number;
  id?: string | null;
}

const APP_PACKAGE = 'package:mysecretary/';
const NATIVE = /^(java|so|macho):(.+)$/;
const APP_NATIVE = /^(java:com\.curryxu\..+|so:lib(app|flutter)\.so|macho:(Runner|App|Flutter))$/;
const MAX_BINARIES = 8;
const WEB_ASSET = /^\/assets\/([A-Za-z0-9_-]+\.js)$/;
const inRange = (n: number) => n >= 1 && n <= MAX_POSITION;
const BUILD_HASH = /-[A-Za-z0-9_-]{8}\.js$/;

/** 把网页压缩后的位置换算回源码，map 随网页产物放在 <webDir>/assets 下 */
export class WebSourceMaps {
  private readonly parsed = new Map<string, SourceMap>();

  constructor(private readonly webDir: string) {}

  resolve({ file, line, col }: Frame): Frame | null {
    const name = WEB_ASSET.exec(file)?.[1]; // 校验过才拼路径，防止读到目录外面
    const map = name && this.load(name);
    if (!map) return null;
    const entry = map.findEntry(line - 1, col - 1);
    // 这一行没有映射时 Node 会拿前面某行的顶替，换算出的行号没有意义
    if (!('generatedLine' in entry) || entry.generatedLine !== line - 1) return null;
    const origin = map.findOrigin(line, col);
    if (!('fileName' in origin) || !origin.fileName) return null;
    if (!inRange(origin.lineNumber) || !inRange(origin.columnNumber)) return null;
    const source = origin.fileName.replace(/^(\.\.\/)+/, '');
    return {
      fn: origin.name,
      file: source.slice(Math.max(source.indexOf('node_modules/'), 0)),
      line: origin.lineNumber,
      col: origin.columnNumber,
    };
  }

  // 找不到的不记：文件名是匿名请求给的，记下来会无限变长
  private load(name: string): SourceMap | null {
    const cached = this.parsed.get(name);
    if (cached) return cached;
    try {
      const map = new SourceMap(JSON.parse(readFileSync(join(this.webDir, 'assets', `${name}.map`), 'utf8')));
      this.parsed.set(name, map);
      return map;
    } catch {
      return null;
    }
  }
}

/** 改写成错误分诊认识的路径：非应用代码都归到 node_modules/ 下，分诊取指纹时会跳过它们 */
export function rewriteFrames(frames: Frame[], maps: WebSourceMaps): Frame[] {
  return frames.map((frame) => {
    const { file } = frame;
    if (file.startsWith(APP_PACKAGE)) return frame;
    const native = NATIVE.exec(file);
    if (native) {
      const [, kind, name] = native;
      // 类名直接接行号时，Token、Session 这类结尾会被分诊当成键值对，行号被抹掉
      const path = kind === 'java' ? `${name}.class` : name;
      // _kDart 开头的是整块 Dart 代码的占位符号，不换成偏移的话不同的崩溃会并成一个
      const fn = frame.fn?.startsWith('_kDart') ? `+0x${frame.col.toString(16)}` : frame.fn;
      return { ...frame, fn, file: APP_NATIVE.test(file) ? path : `node_modules/${kind}/${path}` };
    }
    if (file.startsWith('package:')) return { ...frame, file: `node_modules/${file.slice('package:'.length)}` };
    if (file.startsWith('dart:')) return { ...frame, file: `node_modules/dart/${file.slice('dart:'.length)}` };
    // 换算不了时不写函数名：压缩名每次构建都变，会让同一处错误开出新 Issue
    return maps.resolve(frame) ?? { ...frame, fn: undefined, file: file.replace(BUILD_HASH, '.js') };
  });
}

/** 每个带构建编号的二进制一行，事后靠它找符号表（去掉 id 里的 -）；入参是改写前的帧。名和 id 之间不用 =，否则分诊会扣掉整条消息 */
export function binaryLines(frames: Frame[]): string[] {
  const ids = new Map<string, string>();
  // 应用的排前面：栈顶常常全是系统库，超过上限时要丢的是它们
  const appFirst = [...frames].sort((a, b) => Number(APP_NATIVE.test(b.file)) - Number(APP_NATIVE.test(a.file)));
  for (const { file, id } of appFirst) {
    const name = NATIVE.exec(file)?.[2];
    // 转小写、按 10 位重新分段：长串会被分诊当成密钥，11 位以上的纯数字段会被当成编号抹掉
    if (name && id && !ids.has(name)) ids.set(name, id.replace(/-/g, '').toLowerCase().match(/.{1,10}/g)!.join('-'));
  }
  return Array.from(ids, ([name, id]) => `二进制 ${name} ${id}`).slice(0, MAX_BINARIES);
}

// Android 是 Linux 的编号，iOS 是 Darwin 的，7、10、12 含义不同
const COMMON_SIGNALS = { 3: 'SIGQUIT', 4: 'SIGILL', 5: 'SIGTRAP', 6: 'SIGABRT', 8: 'SIGFPE', 9: 'SIGKILL', 11: 'SIGSEGV', 13: 'SIGPIPE', 15: 'SIGTERM' };
const SIGNALS: Record<string, Record<string, string>> = {
  AndroidNativeCrash: { ...COMMON_SIGNALS, 7: 'SIGBUS', 16: 'SIGSTKFLT', 31: 'SIGSYS' },
  iOSCrash: { ...COMMON_SIGNALS, 7: 'SIGEMT', 10: 'SIGBUS', 12: 'SIGSYS' },
};

/** 信号号换成信号名：分诊取指纹时把数字都当成一样的。不认识的原样返回 */
export function nameSignal(type: string): string {
  const [, kind, number] = /^(AndroidNativeCrash|iOSCrash)\.SIG(\d+)$/.exec(type) ?? [];
  const name = SIGNALS[kind]?.[number];
  return name ? `${kind}.${name}` : type;
}

export function formatStack(frames: Frame[]): string {
  return frames
    .map(({ fn, file, line, col }) => {
      const at = `${file}:${line}:${col}`;
      return fn ? `    at ${fn} (${at})` : `    at ${at}`;
    })
    .join('\n');
}

/** 第一个应用帧的"文件名#函数名"，和分诊指纹取的是同一处；入参是改写过的帧 */
export function topAppFrame(frames: Frame[]): string {
  const top = frames.find(({ file }) => !file.includes('node_modules'));
  return top ? `${top.file.slice(top.file.lastIndexOf('/') + 1)}#${top.fn ?? ''}` : '';
}
