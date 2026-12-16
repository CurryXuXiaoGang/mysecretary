import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../providers/task_reminder_provider.dart';

class PendingTaskOpener extends ConsumerStatefulWidget {
  const PendingTaskOpener({super.key, required this.router, required this.child});

  final GoRouter router;
  final Widget child;

  @override
  ConsumerState<PendingTaskOpener> createState() => _PendingTaskOpenerState();
}

class _PendingTaskOpenerState extends ConsumerState<PendingTaskOpener> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _open());
  }

  void _open() {
    if (!mounted) return;
    final taskId = ref.read(pendingTaskOpenProvider);
    if (taskId == null) return;
    ref.read(pendingTaskOpenProvider.notifier).state = null;
    widget.router.push('/task/$taskId');
  }

  @override
  Widget build(BuildContext context) {
    ref.listen<String?>(pendingTaskOpenProvider, (_, __) => _open());
    return widget.child;
  }
}
