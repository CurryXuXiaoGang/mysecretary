import 'package:flutter/material.dart';
import '../../../l10n/l10n_ext.dart';
import '../../../services/voice/voice_input_controller.dart';
import '../../../theme/app_theme.dart';

class VoiceStatusLine extends StatelessWidget {
  const VoiceStatusLine({super.key, required this.state});

  final VoiceInputState state;

  @override
  Widget build(BuildContext context) {
    if (state.phase == VoicePhase.idle) return const SizedBox.shrink();
    final c = context.colors;
    final l = context.l10n;
    final label = switch (state.phase) {
      VoicePhase.finishing => l.voiceStatusProcessing,
      _ when state.cancelArmed => l.voiceStatusCancel,
      _ => l.voiceStatusRecording(state.seconds),
    };
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Text(label, style: AppText.caption.copyWith(color: state.cancelArmed ? c.danger : c.textSecondary)),
    );
  }
}
