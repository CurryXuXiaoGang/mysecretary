import 'dart:typed_data';

// 麦克风每次给多少字节取决于平台；AWS 要求每块 50 到 200 毫秒，这里统一凑成 100 毫秒（16kHz、16 位、单声道 = 3200 字节）。
class PcmChunker {
  PcmChunker({this.chunkBytes = 3200});

  final int chunkBytes;
  final BytesBuilder _pending = BytesBuilder();

  List<Uint8List> add(Uint8List data) {
    _pending.add(data);
    final all = _pending.takeBytes();
    final chunks = <Uint8List>[];
    var offset = 0;
    while (all.length - offset >= chunkBytes) {
      chunks.add(Uint8List.sublistView(all, offset, offset + chunkBytes));
      offset += chunkBytes;
    }
    if (offset < all.length) _pending.add(Uint8List.sublistView(all, offset));
    return chunks;
  }

  // 每个采样 2 字节，零头里不成对的最后一个字节没有意义，丢掉
  Uint8List? flush() {
    final rest = _pending.takeBytes();
    final even = rest.length - (rest.length % 2);
    if (even == 0) return null;
    return Uint8List.sublistView(rest, 0, even);
  }
}
