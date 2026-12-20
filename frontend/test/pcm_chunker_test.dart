import 'dart:typed_data';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/voice/pcm_chunker.dart';

Uint8List bytes(int length, {int start = 0}) => Uint8List.fromList(List.generate(length, (i) => (start + i) % 256));

void main() {
  test('不足一块先攒着，凑满才吐出整块', () {
    final chunker = PcmChunker();
    expect(chunker.add(bytes(1000)), isEmpty);
    final out = chunker.add(bytes(2200, start: 1000));
    expect(out, hasLength(1));
    expect(out.single.length, 3200);
  });

  test('一次给很多：吐出多块，零头留着，内容和顺序不变', () {
    final chunker = PcmChunker();
    final out = chunker.add(bytes(7000));
    expect(out.map((c) => c.length), [3200, 3200]);
    expect(out[0].first, 0);
    expect(out[1].first, 3200 % 256);
    expect(chunker.flush()!.length, 600);
  });

  test('flush 丢掉不成对的最后一个字节（每个采样 2 字节）', () {
    final chunker = PcmChunker();
    chunker.add(bytes(3));
    expect(chunker.flush()!.length, 2);
  });

  test('没有剩余时 flush 返回 null，flush 之后再 flush 也是 null', () {
    final chunker = PcmChunker();
    expect(chunker.flush(), isNull);
    chunker.add(bytes(4));
    chunker.flush();
    expect(chunker.flush(), isNull);
  });

  test('可以自定义块大小', () {
    final chunker = PcmChunker(chunkBytes: 4);
    expect(chunker.add(bytes(10)).map((c) => c.length), [4, 4]);
  });
}
