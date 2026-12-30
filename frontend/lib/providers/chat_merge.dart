import 'package:flutter/foundation.dart' show mergeSort;
import '../models/chat_message.dart';

// 规则和网页 web/src/chat/merge.ts 一样，用例也一一对应：改一边要改另一边

const _clockSkew = Duration(minutes: 5);
const chatPageSize = 20;

/// 第 i 句回好没有：后面那条是秘书的话。它后面几乎同一刻又是用户的话，那是插件又在问，不算
bool _replied(List<ChatMessage> list, int i) {
  if (i + 1 >= list.length || !list[i + 1].isAssistant) return false;
  final next = i + 2 < list.length ? list[i + 2] : null;
  return next == null || !next.isUser || next.createdAt.difference(list[i + 1].createdAt) >= const Duration(seconds: 1);
}

/// 把最新一页并进现有列表：留着已经翻出来的更早的消息，和只在本机的（问候、每日卡片、没发出去的话）。
/// [initial]：以前还没取到过。两边接不上时，旧的整段不要，免得中间缺消息；不满一页就是全部，本页没有的是在别处清掉的。
/// 返回的 reset：原来的服务端消息没留下（或本来就没有），还有没有更早的要按这一页重新判断
({List<ChatMessage> messages, bool reset}) mergeLatest(List<ChatMessage> prev, List<ChatMessage> page, {required bool initial}) {
  final server = prev.where((m) => !m.isLocal).toList();
  final inPage = {for (final m in page) m.id};
  final whole = page.length < chatPageSize;
  final gap = server.isNotEmpty && !whole && !server.any((m) => inPage.contains(m.id));
  final byId = {for (final m in [if (!gap && !whole) ...server, ...page]) m.id: m};
  final merged = byId.values.toList();
  mergeSort(merged, compare: (a, b) => a.createdAt.compareTo(b.createdAt)); // 同一刻的照原来的先后，List.sort 会打乱

  // 本页里新出现的，每条最多顶替一条同内容的本机消息。从最新的认起：同样的话失败后重发，存进服务端的是后一次。
  // 比本机消息早的不算（容许两边时钟有偏差）
  final seen = {for (final m in server) m.id};
  final fresh = page.where((m) => !seen.contains(m.id)).toList();
  final matches = <String, String>{}; // 本机编号 → 顶替它的服务端编号
  for (final m in prev.reversed) {
    if (!m.isLocal || m.isProactiveGreeting || m.isPluginDailyCard || m.isAsked) continue;
    final earliest = m.createdAt.subtract(_clockSkew);
    final i = fresh.lastIndexWhere((f) => f.role == m.role && f.content == m.content && !f.createdAt.isBefore(earliest));
    if (i >= 0) matches[m.id] = fresh.removeAt(i).id;
  }
  // 插件问的那句跟着下面的回答走，不按内容认：回答存好了，就换成服务端存在它前面的那条；没存好的，两句都留着
  for (var i = 0; i + 1 < prev.length; i++) {
    final answer = prev[i].isAsked ? matches[prev[i + 1].id] : null;
    if (answer == null) continue;
    final at = merged.indexWhere((m) => m.id == answer);
    matches[prev[i].id] = merged[at > 0 ? at - 1 : 0].id;
  }

  // 紧跟在这个问题后面的回答；不是问题、还没有回答时就是它自己
  String? answerTo(String? id) {
    final i = merged.indexWhere((m) => m.id == id);
    return i >= 0 && merged[i].isUser && _replied(merged, i) ? merged[i + 1].id : id;
  }

  String? anchor; // 本机消息前面最近的那条服务端消息
  final after = <String?, List<ChatMessage>>{}, before = <String, List<ChatMessage>>{};
  for (final m in prev) {
    if (!m.isLocal) {
      anchor = m.id;
      continue;
    }
    if (m.isPluginDailyCard) anchor = answerTo(anchor); // 回答比卡片晚到：卡片让到它后面
    final match = matches[m.id];
    if (match == null) {
      (after[anchor] ??= []).add(m);
      continue;
    }
    // 第一次取到时，排在这条之前、前面没有服务端消息的，要留在它前面
    if (initial && anchor == null && after[null] != null) before[match] = after.remove(null)!;
    anchor = match; // 之后的本机消息排在它后面
  }

  final loose = after[null] ?? const <ChatMessage>[]; // 前面没有服务端消息的：第一次取到时排最后，否则排最前
  return (
    messages: [
      // 前面那条随缺口、清空丢掉了的，放到最前
      for (final MapEntry(key: id, value: list) in after.entries) if (id != null && !byId.containsKey(id)) ...list,
      if (!initial) ...loose,
      for (final m in merged) ...[...?before[m.id], m, ...?after[m.id]],
      if (initial) ...loose,
    ],
    reset: gap || whole || server.isEmpty,
  );
}
