import 'package:flutter/material.dart';

// 默认的 SnackBar 贴在底部，正好盖住聊天页最下面的输入区，用户紧接着再按麦克风会按到提示条上
void showVoiceMessage(BuildContext context, GlobalKey inputAreaKey, String message,
    {Duration duration = const Duration(seconds: 3)}) {
  final box = inputAreaKey.currentContext?.findRenderObject() as RenderBox?;
  final inputHeight = box != null && box.hasSize ? box.size.height : 0.0;
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(
      SnackBar(
        content: Text(message),
        behavior: SnackBarBehavior.floating,
        margin: EdgeInsets.fromLTRB(16, 0, 16, inputHeight + 8),
        duration: duration,
      ),
    );
}
