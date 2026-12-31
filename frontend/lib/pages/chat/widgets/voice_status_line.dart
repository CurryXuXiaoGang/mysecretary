import 'package:flutter/material.dart';
import '../../../l10n/l10n_ext.dart';
import '../../../services/voice/voice_input_controller.dart';
import '../../../theme/app_theme.dart';

// 输入条上方的提示：按住时是三行方向提示，滑过阈值后换成一整块大字，松手后是整理中
class VoiceStatusLine extends StatelessWidget {
  const VoiceStatusLine({super.key, required this.state});

  final VoiceInputState state;

  @override
  Widget build(BuildContext context) {
    if (state.phase == VoicePhase.idle) return const SizedBox.shrink();
    final c = context.colors;
    final l = context.l10n;
    final caption = AppText.caption.copyWith(color: c.textSecondary);
    final Widget child;
    if (state.phase == VoicePhase.finishing) {
      final label = state.release == VoiceRelease.send ? l.voiceStatusSending : l.voiceStatusProcessing;
      child = Text(label, style: caption);
    } else {
      // 三行和大字块用同一个最小高度，切换时输入条不跳；字号放大时可以长高
      // 每行的高度排版时向上取整
      final line = MediaQuery.textScalerOf(context).scale(AppText.caption.fontSize!) * AppText.caption.height!;
      final minHeight = line.ceilToDouble() * 3;
      final hints = ConstrainedBox(
        constraints: BoxConstraints(minWidth: double.infinity, minHeight: minHeight),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            for (final hint in [l.voiceHintSend, l.voiceStatusRecording(state.seconds), l.voiceHintEdit])
              Text(hint, style: caption, textAlign: TextAlign.center),
          ],
        ),
      );
      child = switch (state.release) {
        VoiceRelease.fill => hints,
        VoiceRelease.send => _block(l.voiceStatusSend, c.primary, c.onPrimary, minHeight),
        VoiceRelease.edit => _block(l.voiceStatusEdit, c.primarySoft, c.primary, minHeight),
      };
    }
    return Padding(padding: const EdgeInsets.only(bottom: 8), child: child);
  }

  Widget _block(String label, Color background, Color foreground, double minHeight) => DecoratedBox(
        decoration: BoxDecoration(color: background, borderRadius: AppRadius.md),
        child: ConstrainedBox(
          constraints: BoxConstraints(minWidth: double.infinity, minHeight: minHeight),
          child: Center(
            heightFactor: 1,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12),
              child: Text(label, style: AppText.bodyStrong.copyWith(color: foreground), textAlign: TextAlign.center),
            ),
          ),
        ),
      );
}
