import 'package:flutter/material.dart';
import '../../../services/voice/voice_input_controller.dart';
import '../../../theme/app_theme.dart';

class VoiceStatusLine extends StatelessWidget {
  const VoiceStatusLine({super.key, required this.state});

  final VoiceInputState state;

  @override
  Widget build(BuildContext context) {
    if (state.phase == VoicePhase.idle) return const SizedBox.shrink();
    final c = context.colors;
    final label = switch (state.phase) {
      VoicePhase.finishing => '正在整理…',
      _ when state.cancelArmed => '松开取消',
      _ => '松开完成，上滑取消 · ${state.seconds}s',
    };
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Text(label, style: AppText.caption.copyWith(color: state.cancelArmed ? c.danger : c.textSecondary)),
    );
  }
}
