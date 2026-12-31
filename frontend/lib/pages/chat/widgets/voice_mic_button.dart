import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../../l10n/l10n_ext.dart';
import '../../../services/voice/voice_input_controller.dart';
import '../../../theme/app_theme.dart';

// 相对按下位置的竖直移动（逻辑像素）。进和出两个数不同，手指停在边界上不会来回跳
const _sendEnter = 60.0;
const _sendKeep = 44.0;
const _editEnter = 32.0; // 麦克风离屏幕底约 34，再大就滑不到
const _editKeep = 20.0;

// 按住说话的麦克风按钮：按下开始、抬起结束；按住时上滑进入「松开发送」，下滑进入「松开编辑」。
// 用 Listener 收指针事件：手指移出按钮之后还要继续收到移动事件。
class VoiceMicButton extends StatefulWidget {
  const VoiceMicButton({
    super.key,
    required this.recording,
    required this.release,
    required this.busy,
    required this.disabled,
    required this.onStart,
    required this.onEnd,
    required this.onCancel,
    required this.onReleaseChanged,
  });

  final bool recording;
  final VoiceRelease release;
  // 录音或整理结果期间：新的按下要被忽略，不能让它碰到正在进行的这一次
  final bool busy;
  final bool disabled;
  final VoidCallback onStart;
  final VoidCallback onEnd;
  final VoidCallback onCancel;
  final ValueChanged<VoiceRelease> onReleaseChanged;

  @override
  State<VoiceMicButton> createState() => _VoiceMicButtonState();
}

class _VoiceMicButtonState extends State<VoiceMicButton> {
  // 只跟踪被接受的那一根手指；被忽略的按下，它的移动、抬起、系统取消都不往外传
  int? _activePointer;
  Offset? _downPosition;
  VoiceRelease _zone = VoiceRelease.fill;
  // 手指还按着，这次录音已经结束了（到了时长上限等）：再滑动没有意义，不震动
  bool _over = false;

  @override
  void didUpdateWidget(VoiceMicButton oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.recording && !widget.recording && _activePointer != null) _over = true;
  }

  void _handleDown(PointerDownEvent event) {
    if (widget.disabled || widget.busy || _activePointer != null) return;
    _activePointer = event.pointer;
    _downPosition = event.position;
    _zone = VoiceRelease.fill;
    _over = false;
    widget.onStart();
  }

  void _handleMove(PointerMoveEvent event) {
    final down = _downPosition;
    if (event.pointer != _activePointer || down == null || _over) return;
    final zone = _zoneFor(event.position - down);
    if (zone == _zone) return;
    _zone = zone;
    if (zone != VoiceRelease.fill) HapticFeedback.mediumImpact();
    widget.onReleaseChanged(zone);
  }

  VoiceRelease _zoneFor(Offset moved) {
    final up = -moved.dy;
    if (_zone == VoiceRelease.send && up >= _sendKeep) return VoiceRelease.send;
    if (_zone == VoiceRelease.edit && moved.dy >= _editKeep) return VoiceRelease.edit;
    if (moved.dy.abs() <= moved.dx.abs()) return VoiceRelease.fill; // 斜着划按主方向算
    if (up >= _sendEnter) return VoiceRelease.send;
    if (moved.dy >= _editEnter) return VoiceRelease.edit;
    return VoiceRelease.fill;
  }

  // 抬起时不按抬起点重新算：界面上显示的是什么就是什么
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
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    final background = widget.recording ? c.primary : Colors.transparent;
    final foreground = widget.disabled ? c.disabled : (widget.recording ? c.onPrimary : c.textSecondary);
    final icon = !widget.recording
        ? Icons.mic_none
        : switch (widget.release) {
            VoiceRelease.fill => Icons.mic,
            VoiceRelease.send => Icons.send,
            VoiceRelease.edit => Icons.keyboard,
          };
    // 读屏不用滑动：激活一次开始，再激活一次结束
    final onTap = widget.disabled || (widget.busy && !widget.recording)
        ? null
        : (widget.recording ? widget.onEnd : widget.onStart);
    return Semantics(
      container: true,
      button: true,
      enabled: onTap != null,
      label: l.voiceMicLabel,
      hint: widget.recording ? l.voiceMicStopHint : null,
      onTap: onTap,
      // 按下就认领手势，聊天页的抽屉拖出、iOS 右滑返回抢不走麦克风上的滑动
      child: RawGestureDetector(
        excludeFromSemantics: true,
        gestures: {
          EagerGestureRecognizer: GestureRecognizerFactoryWithHandlers<EagerGestureRecognizer>(
            EagerGestureRecognizer.new,
            (_) {},
          ),
        },
        child: Listener(
          behavior: HitTestBehavior.opaque,
          onPointerDown: _handleDown,
          onPointerMove: _handleMove,
          onPointerUp: _handleUp,
          onPointerCancel: _handleCancel,
          child: Container(
            width: 44,
            height: 44,
            decoration: BoxDecoration(shape: BoxShape.circle, color: background),
            child: Icon(icon, color: foreground),
          ),
        ),
      ),
    );
  }
}
