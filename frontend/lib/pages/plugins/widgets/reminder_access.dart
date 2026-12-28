import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../l10n/l10n_ext.dart';
import '../../../providers/plugin_reminder_provider.dart';
import '../../../services/task_reminder/reminder_permissions.dart';
import '../../../services/test_mode.dart';
import '../../../theme/app_theme.dart';

/// 到点响不了的原因：测试账户不发通知，或者没有通知权限（有「去开启」）；能响时是 [otherwise]
class ReminderAccess extends ConsumerStatefulWidget {
  const ReminderAccess({super.key, this.otherwise = const SizedBox.shrink()});

  final Widget otherwise;

  @override
  ConsumerState<ReminderAccess> createState() => _ReminderAccessState();
}

class _ReminderAccessState extends ConsumerState<ReminderAccess> {
  late final AppLifecycleListener _lifecycle;

  @override
  void initState() {
    super.initState();
    // 从系统设置里允许了再回来，这句话就没了
    _lifecycle = AppLifecycleListener(onResume: () {
      if (!TestMode.active) ref.read(pluginReminderProvider.notifier).recheck(); // ignore: discarded_futures
    });
  }

  @override
  void dispose() {
    _lifecycle.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    if (TestMode.active) {
      return Padding(
        padding: const EdgeInsets.only(top: 8),
        child: Text(l.pluginReminderTestAccount, style: AppText.caption.copyWith(color: c.textWeak)),
      );
    }
    final status = ref.watch(pluginReminderProvider);
    if (status == null || !status.supported || status.access == NotificationAccess.granted) return widget.otherwise;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const SizedBox(height: 8),
        Text(l.pluginReminderNoAccess, style: AppText.caption.copyWith(color: c.danger)),
        TextButton(
          style: TextButton.styleFrom(padding: EdgeInsets.zero, alignment: Alignment.centerLeft),
          onPressed: ref.read(pluginReminderProvider.notifier).allow,
          child: Text(l.pluginReminderAllow, style: AppText.captionStrong),
        ),
      ],
    );
  }
}
