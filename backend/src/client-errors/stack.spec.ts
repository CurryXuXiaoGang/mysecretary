import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Frame, WebSourceMaps, formatStack, rewriteFrames, topAppFrame } from './stack';
import { writeSampleMap } from './testing/source-map';

describe('客户端堆栈改写', () => {
  let root: string;
  let dir: string;
  let maps: WebSourceMaps;
  const render = (frames: Frame[]) => formatStack(rewriteFrames(frames, maps));
  const web = (col: number, file = '/assets/index-AbC123_x.js', line = 1): Frame => ({ fn: 'xY', file, line, col });

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'crash-'));
    dir = join(root, 'web');
    writeSampleMap(dir, 'index-AbC123_x.js');
    writeFileSync(join(dir, 'assets', 'broken-12345678.js.map'), '不是 JSON');
    writeSampleMap(root, 'outside.js');
    maps = new WebSourceMaps(dir);
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it('Dart：应用代码原样，别的包和 SDK 归到 node_modules，没有函数名时只写位置', () => {
    expect(
      render([
        { fn: 'State.setState', file: 'package:flutter/src/widgets/framework.dart', line: 1199, col: 9 },
        { fn: '_rootRunUnary', file: 'dart:async/zone.dart', line: 1407, col: 47 },
        { fn: 'ChatPage.build.<anonymous_closure>', file: 'package:mysecretary/pages/chat/chat_page.dart', line: 12, col: 5 },
        { file: 'package:mysecretary/main.dart', line: 3, col: 0 },
        { fn: '', file: 'package:mysecretary_tools/a.dart', line: 1, col: 1 },
      ]),
    ).toBe(
      [
        '    at State.setState (node_modules/flutter/src/widgets/framework.dart:1199:9)',
        '    at _rootRunUnary (node_modules/dart/async/zone.dart:1407:47)',
        '    at ChatPage.build.<anonymous_closure> (package:mysecretary/pages/chat/chat_page.dart:12:5)',
        '    at package:mysecretary/main.dart:3:0',
        '    at node_modules/mysecretary_tools/a.dart:1:1',
      ].join('\n'),
    );
  });

  it('原生：应用代码写类名或二进制名，其余归到 node_modules', () => {
    expect(
      render([
        { fn: 'MainActivity.onCreate', file: 'java:com.curryxu.mysecretary.MainActivity', line: 12, col: 0 },
        { fn: 'Looper.loop', file: 'java:android.os.Looper', line: 288, col: 0 },
        { file: 'java:com.curryxuother.A', line: 0, col: 0 },
        { fn: '+0x1a2b', file: 'so:libapp.so', line: 0, col: 6699, id: 'abcdef01' },
        { fn: 'x', file: 'so:libflutter.so', line: 0, col: 1 },
        { fn: 'abort', file: 'so:libc.so', line: 0, col: 2 },
        { fn: 'a', file: 'macho:Runner', line: 0, col: 3 },
        { fn: 'b', file: 'macho:App', line: 0, col: 4 },
        { fn: 'c', file: 'macho:Flutter', line: 0, col: 5 },
        { fn: 'd', file: 'macho:UIKitCore', line: 0, col: 6 },
        { fn: 'e', file: 'so:Runner', line: 0, col: 7 },
      ]),
    ).toBe(
      [
        '    at MainActivity.onCreate (com.curryxu.mysecretary.MainActivity.class:12:0)',
        '    at Looper.loop (node_modules/java/android.os.Looper.class:288:0)',
        '    at node_modules/java/com.curryxuother.A.class:0:0',
        '    at +0x1a2b (libapp.so:0:6699)',
        '    at x (libflutter.so:0:1)',
        '    at abort (node_modules/so/libc.so:0:2)',
        '    at a (Runner:0:3)',
        '    at b (App:0:4)',
        '    at c (Flutter:0:5)',
        '    at d (node_modules/macho/UIKitCore:0:6)',
        '    at e (node_modules/so/Runner:0:7)',
      ].join('\n'),
    );
  });

  it('原生：_kDart 开头的占位符号换成偏移', () => {
    expect(
      render([
        { fn: '_kDartIsolateSnapshotInstructions', file: 'so:libapp.so', line: 0, col: 6699 },
        { fn: '_kDartVmSnapshotInstructions', file: 'macho:App', line: 0, col: 255 },
      ]),
    ).toBe(['    at +0x1a2b (libapp.so:0:6699)', '    at +0xff (App:0:255)'].join('\n'));
  });

  it('网页：换算成源文件和原名，没有原名时不写压缩名', () => {
    expect(render([web(201), web(1), web(101)])).toBe(
      [
        '    at renderRoot (node_modules/react-dom/client.js:9:1)',
        '    at sendMessage (src/pages/ChatPage.tsx:42:7)',
        '    at src/pages/ChatPage.tsx:50:3',
      ].join('\n'),
    );
  });

  it.each([
    ['没有 map（旧版本）', web(5, '/assets/index-Zz_-9876.js', 3), '/assets/index.js:3:5'],
    ['名字里没有哈希', web(5, '/assets/app.js'), '/assets/app.js:1:5'],
    ['map 坏了', web(5, '/assets/broken-12345678.js'), '/assets/broken.js:1:5'],
    ['这个位置没有对应的源码', web(301), '/assets/index.js:1:301'],
    ['行号是 0', web(1, '/assets/index-AbC123_x.js', 0), '/assets/index.js:0:1'],
    ['列号是 0', web(0), '/assets/index.js:1:0'],
  ])('网页换算不了：%s，保留行列，去掉构建哈希，不写压缩名', (_name, frame, expected) => {
    expect(render([frame])).toBe(`    at ${expected}`);
  });

  it.each([
    ['行号超出产物', web(1, '/assets/index-AbC123_x.js', 9), '/assets/index.js:9:1'],
    ['列号超过上限', web(10_000_000, '/assets/far-12345678.js'), '/assets/far.js:1:10000000'],
    ['map 给出负的行号', web(1, '/assets/negative-12345678.js'), '/assets/negative.js:1:1'],
  ])('换算结果不合理：%s，按换算不了处理', (_name, frame, expected) => {
    const write = (name: string, mappings: string) =>
      writeFileSync(join(dir, 'assets', `${name}.js.map`), JSON.stringify({ version: 3, sources: ['../../src/a.ts'], names: ['n'], mappings }));
    write('far-12345678', 'AAAAA,CAAofA'); // 1:2 → 源码 1:501
    // 第 0 列对应源码第 -2 行（从 0 起）；后面一段是垫的
    write('negative-12345678', 'AAFAA,oGAAAA');
    expect(render([frame])).toBe(`    at ${expected}`);
  });

  it('文件名不合规时不读文件，哪怕目录外真有这个 map', () => {
    expect(render([web(1, '/assets/../../assets/outside.js')])).not.toContain('ChatPage');
  });

  it('解析过的 map 留在内存里，不再读文件', () => {
    writeSampleMap(dir, 'cached-12345678.js');
    render([web(1, '/assets/cached-12345678.js')]);
    rmSync(join(dir, 'assets', 'cached-12345678.js.map'));
    expect(render([web(1, '/assets/cached-12345678.js')])).toContain('src/pages/ChatPage.tsx:42:7');
  });

  it('第一个应用帧取文件名和函数名，跳过 node_modules；没有应用帧时为空', () => {
    const frames = rewriteFrames(
      [
        { fn: 'State.setState', file: 'package:flutter/src/widgets/framework.dart', line: 1, col: 1 },
        { fn: 'ChatPage.build', file: 'package:mysecretary/pages/chat/chat_page.dart', line: 12, col: 5 },
      ],
      maps,
    );
    expect(topAppFrame(frames)).toBe('chat_page.dart#ChatPage.build');
    expect(topAppFrame(frames.slice(0, 1))).toBe('');
    expect(topAppFrame([])).toBe('');
  });

  it('没有帧时堆栈是空串', () => {
    expect(render([])).toBe('');
  });
});
