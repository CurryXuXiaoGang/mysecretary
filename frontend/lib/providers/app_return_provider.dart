import 'package:flutter_riverpod/flutter_riverpod.dart';

/// 真的切走过再切回来（切到别的应用、回桌面、锁屏），而且确认还是同一个人登录着，就加一。
/// 点数、聊天记录、系统日历和提醒由 main.dart 重取；正打开的页面看着它，各自重取自己的
final appReturnsProvider = StateProvider<int>((_) => 0);
