import 'package:flutter/material.dart';
import '../../../theme/app_theme.dart';

// 按住说话的麦克风按钮：按下开始、抬起结束；手指上滑超过阈值进入「松开取消」。
// 用 Listener 而不是手势识别器：要在手指移出按钮之后继续收到移动事件。
class VoiceMicButton extends StatefulWidget {
  const VoiceMicButton({
    super.key,
    required this.recording,
    required this.cancelArmed,
    required this.disabled,
    required this.onStart,
    required this.onEnd,
    required this.onCancel,
    required this.onCancelArmedChanged,
    this.cancelThreshold = 80,
  });

  final bool recording;
  final bool cancelArmed;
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
  Offset? _downPosition;
  bool _armed = false;

  void _handleDown(PointerDownEvent event) {
    _downPosition = event.position;
    _armed = false;
    widget.onStart();
  }

  void _handleMove(PointerMoveEvent event) {
    final down = _downPosition;
    if (down == null) return;
    final armed = down.dy - event.position.dy > widget.cancelThreshold;
    if (armed == _armed) return;
    _armed = armed;
    widget.onCancelArmedChanged(armed);
  }

  void _handleUp() {
    _downPosition = null;
    _armed = false;
    widget.onEnd();
  }

  void _handleCancel() {
    _downPosition = null;
    _armed = false;
    widget.onCancel();
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final background = widget.cancelArmed ? c.danger : (widget.recording ? c.primary : Colors.transparent);
    final foreground = widget.disabled ? c.disabled : (widget.recording ? c.onPrimary : c.textSecondary);
    return Listener(
      behavior: HitTestBehavior.opaque,
      onPointerDown: widget.disabled ? null : _handleDown,
      onPointerMove: widget.disabled ? null : _handleMove,
      onPointerUp: widget.disabled ? null : (_) => _handleUp(),
      onPointerCancel: widget.disabled ? null : (_) => _handleCancel(),
      child: Container(
        width: 44,
        height: 44,
        decoration: BoxDecoration(shape: BoxShape.circle, color: background),
        child: Icon(widget.recording ? Icons.mic : Icons.mic_none, color: foreground),
      ),
    );
  }
}
