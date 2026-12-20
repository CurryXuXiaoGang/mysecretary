import 'package:flutter/material.dart';
import '../../../theme/app_theme.dart';

// 按住说话的麦克风按钮：按下开始、抬起结束；手指上滑超过阈值进入「松开取消」。
// 用 Listener 而不是手势识别器：要在手指移出按钮之后继续收到移动事件。
class VoiceMicButton extends StatefulWidget {
  const VoiceMicButton({
    super.key,
    required this.recording,
    required this.cancelArmed,
    required this.busy,
    required this.disabled,
    required this.onStart,
    required this.onEnd,
    required this.onCancel,
    required this.onCancelArmedChanged,
    this.cancelThreshold = 80,
  });

  final bool recording;
  final bool cancelArmed;
  // 录音或整理结果期间：新的按下要被忽略，不能让它碰到正在进行的这一次
  final bool busy;
  final bool disabled;
  final VoidCallback onStart;
  final VoidCallback onEnd;
  final VoidCallback onCancel;
  final ValueChanged<bool> onCancelArmedChanged;
  final double cancelThreshold;

  @override
  State<VoiceMicButton> createState() => _VoiceMicButtonState();
}

class _VoiceMicButtonState extends State<VoiceMicButton> {
  // 只跟踪被接受的那一根手指；被忽略的按下，它的移动、抬起、系统取消都不往外传
  int? _activePointer;
  Offset? _downPosition;
  bool _armed = false;

  void _handleDown(PointerDownEvent event) {
    if (widget.disabled || widget.busy || _activePointer != null) return;
    _activePointer = event.pointer;
    _downPosition = event.position;
    _armed = false;
    widget.onStart();
  }

  void _handleMove(PointerMoveEvent event) {
    final down = _downPosition;
    if (event.pointer != _activePointer || down == null) return;
    final armed = down.dy - event.position.dy > widget.cancelThreshold;
    if (armed == _armed) return;
    _armed = armed;
    widget.onCancelArmedChanged(armed);
  }

  void _handleUp(PointerUpEvent event) {
    if (event.pointer != _activePointer) return;
    _resetPress();
    widget.onEnd();
  }

  void _handleCancel(PointerCancelEvent event) {
    if (event.pointer != _activePointer) return;
    _resetPress();
    widget.onCancel();
  }

  void _resetPress() {
    _activePointer = null;
    _downPosition = null;
    _armed = false;
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final background = widget.cancelArmed ? c.danger : (widget.recording ? c.primary : Colors.transparent);
    final foreground = widget.disabled ? c.disabled : (widget.recording ? c.onPrimary : c.textSecondary);
    return Listener(
      behavior: HitTestBehavior.opaque,
      onPointerDown: _handleDown,
      onPointerMove: _handleMove,
      onPointerUp: _handleUp,
      onPointerCancel: _handleCancel,
      child: Container(
        width: 44,
        height: 44,
        decoration: BoxDecoration(shape: BoxShape.circle, color: background),
        child: Icon(widget.recording ? Icons.mic : Icons.mic_none, color: foreground),
      ),
    );
  }
}
