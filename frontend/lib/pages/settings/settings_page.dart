import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:permission_handler/permission_handler.dart';
import '../../providers/auth_provider.dart';
import '../../providers/billing_provider.dart';
import '../../providers/plugins_provider.dart';
import '../../providers/task_reminder_provider.dart';
import '../../services/api_service.dart';
import '../../services/task_reminder/reminder_permissions.dart';
import '../../theme/app_theme.dart';
import '../../widgets/avatar_widget.dart';
import 'delete_account_dialog.dart';
import 'habit_dialog.dart';

class SettingsPage extends ConsumerStatefulWidget {
  const SettingsPage({super.key});

  @override
  ConsumerState<SettingsPage> createState() => _SettingsPageState();
}

class _SettingsPageState extends ConsumerState<SettingsPage> with WidgetsBindingObserver {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    // Always refresh in background; cached value shows instantly if available.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      ref.read(billingProvider.notifier).refresh();
      ref.read(reminderStatusProvider.notifier).refresh();
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) ref.read(reminderStatusProvider.notifier).refresh();
  }

  Future<void> _pickUserAvatar() async {
    final current = ref.read(avatarProvider).userIndex;
    final picked = await showAvatarPicker(context, current: current);
    if (picked != null) {
      await ref.read(avatarProvider.notifier).setUserAvatar(picked);
    }
  }

  Future<void> _pickAiAvatar() async {
    final current = ref.read(avatarProvider).aiIndex;
    final picked = await showAiAvatarPicker(context, current: current);
    if (picked != null) {
      await ref.read(avatarProvider.notifier).setAiAvatar(picked);
    }
  }

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(authProvider).user;
    if (user == null) return const SizedBox();
    final c = context.colors;

    return Scaffold(
      body: CustomScrollView(
        slivers: [
          SliverAppBar(
            expandedHeight: 128,
            pinned: true,
            flexibleSpace: FlexibleSpaceBar(
              background: SafeArea(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(20, 16, 20, 0),
                  child: Row(
                    children: [
                      GestureDetector(
                        onTap: _pickUserAvatar,
                        child: Stack(
                          children: [
                            const UserAvatar(size: 64, fontSize: 34),
                            Positioned(
                              right: 0,
                              bottom: 0,
                              child: Container(
                                width: 22,
                                height: 22,
                                decoration: BoxDecoration(
                                  color: c.card,
                                  shape: BoxShape.circle,
                                  border: Border.all(color: c.border),
                                ),
                                child: Icon(Icons.edit_rounded, size: 12, color: c.primary),
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 16),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(user.nickname ?? '用户',
                                style: AppText.title.copyWith(color: c.textPrimary)),
                            const SizedBox(height: 4),
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                              decoration: BoxDecoration(
                                color: c.primarySoft,
                                borderRadius: AppRadius.full,
                              ),
                              child: Text('私人秘书账户', style: AppText.micro.copyWith(color: c.primary)),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
            title: const Text('我的'),
          ),
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  _buildQuotaCard(context),
                  const SizedBox(height: 12),

                  _buildSection(context, '助手设置', [
                    _buildAvatarTile(context,
                      title: '秘书头像',
                      subtitle: '点击更换助手形象',
                      isAi: true,
                      onTap: _pickAiAvatar,
                    ),
                    _buildSwitchTile(
                      icon: Icons.volume_up_rounded,
                      title: '语音播报',
                      subtitle: '助手回复时自动朗读',
                      value: user.voiceReplyEnabled,
                      onChanged: (v) => ref.read(authProvider.notifier).updateSettings({'voiceReplyEnabled': v}),
                    ),
                    _buildNavTile(icon: Icons.psychology_alt_rounded,
                        title: '助手记住的习惯', subtitle: '查看或清除助手记下的偏好',
                        onTap: () => showHabitDialog(context, load: ApiService().getHabit, clear: ApiService().clearHabit)),
                  ]),
                  const SizedBox(height: 12),

                  _buildSection(context, '插件', [
                    _buildNavTile(
                      icon: Icons.extension_rounded,
                      title: '已安装的插件',
                      subtitle:
                          '${ref.watch(pluginsProvider).installed.length} 个插件',
                      onTap: () => context.push('/settings/plugins'),
                    ),
                  ]),
                  const SizedBox(height: 12),

                  _buildSection(context, '时间偏好', [
                    _buildTimeTile(context, icon: Icons.wb_sunny_rounded,
                        title: '晨间问候', value: user.morningGreetingTime,
                        onChanged: (v) => ref.read(authProvider.notifier).updateSettings({'morningGreetingTime': v})),
                    _buildTimeTile(context, icon: Icons.nights_stay_rounded,
                        title: '晚间总结', value: user.nightSummaryTime,
                        onChanged: (v) => ref.read(authProvider.notifier).updateSettings({'nightSummaryTime': v})),
                    _buildTimeTile(context, icon: Icons.bedtime_rounded,
                        title: '睡眠开始', value: user.sleepStartTime,
                        onChanged: (v) => ref.read(authProvider.notifier).updateSettings({'sleepStartTime': v})),
                    _buildTimeTile(context, icon: Icons.alarm_rounded,
                        title: '睡眠结束', value: user.sleepEndTime,
                        onChanged: (v) => ref.read(authProvider.notifier).updateSettings({'sleepEndTime': v})),
                    _buildTimeTile(context, icon: Icons.work_rounded,
                        title: '工作开始', value: user.workStartTime,
                        onChanged: (v) => ref.read(authProvider.notifier).updateSettings({'workStartTime': v})),
                    _buildTimeTile(context, icon: Icons.work_off_rounded,
                        title: '工作结束', value: user.workEndTime,
                        onChanged: (v) => ref.read(authProvider.notifier).updateSettings({'workEndTime': v})),
                  ]),
                  const SizedBox(height: 12),

                  _buildSection(context, '系统', [
                    _buildNavTile(icon: Icons.calendar_month_rounded,
                        title: '系统日历权限', subtitle: '允许写入任务到系统日历',
                        onTap: () => openAppSettings()),
                    _buildReminderTile(context),
                  ]),
                  const SizedBox(height: 12),

                  _buildSection(context, '关于', [
                    _buildNavTile(icon: Icons.feedback_outlined,
                        title: '意见反馈', subtitle: '遇到问题或有建议，告诉我们',
                        onTap: () => context.push('/feedback')),
                    _buildNavTile(icon: Icons.info_outline_rounded,
                        title: '关于我们', onTap: () => context.push('/about')),
                    _buildNavTile(icon: Icons.description_outlined,
                        title: '用户协议', onTap: () => context.push('/legal/terms')),
                    _buildNavTile(icon: Icons.privacy_tip_outlined,
                        title: '隐私政策', onTap: () => context.push('/legal/privacy')),
                  ]),
                  const SizedBox(height: 12),

                  _buildSection(context, '账户', [
                    _buildNavTile(icon: Icons.logout_rounded,
                        title: '退出登录', onTap: _logout),
                    _buildNavTile(icon: Icons.delete_forever_rounded,
                        title: '注销账户', danger: true, onTap: _deleteAccount),
                  ]),
                  const SizedBox(height: 32),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildQuotaCard(BuildContext context) {
    final quota = ref.watch(billingProvider);
    final balance = quota?.balance;
    final replies = quota?.estimatedReplies;

    final c = context.colors;

    return Card(
      margin: EdgeInsets.zero,
      child: Padding(
      padding: const EdgeInsets.all(16),
      child: Row(
        children: [
          Icon(Icons.account_balance_wallet_outlined, size: 20, color: c.textSecondary),
          const SizedBox(width: 8),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                balance == null
                    ? Container(width: 80, height: 16, decoration: BoxDecoration(color: c.border, borderRadius: AppRadius.sm))
                    : Text('$balance 点', style: AppText.heading.copyWith(color: c.textPrimary)),
                const SizedBox(height: 2),
                replies == null
                    ? Container(width: 120, height: 12, decoration: BoxDecoration(color: c.subtle, borderRadius: AppRadius.sm))
                    : Text('≈ $replies 条 AI 回复', style: AppText.caption.copyWith(color: c.textSecondary)),
              ],
            ),
          ),
          TextButton(
            onPressed: () => context.push('/billing'),
            style: TextButton.styleFrom(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
              backgroundColor: c.primarySoft,
              shape: const RoundedRectangleBorder(borderRadius: AppRadius.full),
            ),
            child: Text('充值', style: AppText.captionStrong.copyWith(color: c.primary)),
          ),
        ],
      ),
      ),
    );
  }

  Widget _buildSection(BuildContext context, String title, List<Widget> children) {
    final c = context.colors;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.only(left: 4, bottom: 8),
          child: Text(title, style: AppText.captionStrong.copyWith(color: c.textWeak)),
        ),
        Card(
          margin: EdgeInsets.zero,
          clipBehavior: Clip.antiAlias,
          child: Column(
            children: children.asMap().entries.map((e) {
              final isLast = e.key == children.length - 1;
              return Column(children: [
                e.value,
                if (!isLast) const Divider(height: 1, indent: 56, endIndent: 16),
              ]);
            }).toList(),
          ),
        ),
      ],
    );
  }

  Widget _buildAvatarTile(BuildContext context, {
    required String title, String? subtitle,
    required bool isAi, required VoidCallback onTap,
  }) {
    return ListTile(
      leading: SizedBox(
        width: 36,
        height: 36,
        child: isAi ? const AiAvatar(size: 36, fontSize: 20) : const UserAvatar(size: 36, fontSize: 20),
      ),
      title: Text(title),
      subtitle: subtitle != null ? Text(subtitle, style: AppText.caption) : null,
      trailing: Icon(Icons.chevron_right, color: context.colors.textWeak, size: 20),
      onTap: onTap,
    );
  }

  Widget _buildReminderTile(BuildContext context) {
    final status = ref.watch(reminderStatusProvider);
    if (!status.supported) return const SizedBox.shrink();
    final c = context.colors;
    final permissionOff = status.enabled && status.access != NotificationAccess.granted;
    final inexact = status.active && !status.exactAvailable;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _buildSwitchTile(
          icon: Icons.notifications_active_outlined,
          title: '任务提醒',
          subtitle: permissionOff ? '通知权限已关闭' : '任务开始时发一条通知',
          value: status.enabled,
          onChanged: _toggleReminder,
        ),
        if (permissionOff)
          Padding(
            padding: const EdgeInsets.only(left: 16, bottom: 8),
            child: TextButton(
              onPressed: () => ref.read(taskReminderSchedulerProvider).openNotificationSettings(),
              child: const Text('去系统设置'),
            ),
          ),
        if (inexact) ...[
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: Text('精确提醒未开启，通知可能晚几分钟', style: AppText.caption.copyWith(color: c.textWeak)),
          ),
          Padding(
            padding: const EdgeInsets.only(left: 16, bottom: 8),
            child: TextButton(
              onPressed: () => ref.read(taskReminderSchedulerProvider).openExactAlarmSettings(),
              child: const Text('去开启精确提醒'),
            ),
          ),
        ],
      ],
    );
  }

  Future<void> _toggleReminder(bool on) async {
    final notifier = ref.read(reminderStatusProvider.notifier);
    if (!on) {
      await notifier.disable();
      return;
    }
    final status = await notifier.enable();
    if (!mounted || status.active) return;
    if (status.access == NotificationAccess.permanentlyDenied) {
      await _askOpenNotificationSettings();
    } else {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('未授予通知权限，任务提醒未开启')),
      );
    }
  }

  Future<void> _askOpenNotificationSettings() async {
    final open = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('任务提醒'),
        content: const Text('需要通知权限才能在任务开始时提醒你，请到系统设置里开启'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
          TextButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('去设置')),
        ],
      ),
    );
    if (open == true && mounted) await ref.read(taskReminderSchedulerProvider).openNotificationSettings();
  }

  Widget _buildSwitchTile({
    required IconData icon,
    required String title, String? subtitle,
    required bool value, required ValueChanged<bool> onChanged,
  }) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 2),
      child: SwitchListTile(
        secondary: _iconBadge(icon),
        title: Text(title),
        subtitle: subtitle != null ? Text(subtitle, style: AppText.caption) : null,
        value: value,
        onChanged: onChanged,
      ),
    );
  }

  Widget _buildTimeTile(BuildContext context, {
    required IconData icon,
    required String title, required String value,
    required ValueChanged<String> onChanged,
  }) {
    final c = context.colors;
    return ListTile(
      leading: _iconBadge(icon),
      title: Text(title),
      trailing: GestureDetector(
        onTap: () async {
          final parts = value.split(':');
          final time = await showTimePicker(
            context: context,
            initialTime: TimeOfDay(
              hour: int.tryParse(parts[0]) ?? 0,
              minute: int.tryParse(parts.length > 1 ? parts[1] : '0') ?? 0,
            ),
          );
          if (time != null) {
            onChanged('${time.hour.toString().padLeft(2, '0')}:${time.minute.toString().padLeft(2, '0')}');
          }
        },
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
          decoration: BoxDecoration(
            color: c.primarySoft,
            borderRadius: AppRadius.full,
          ),
          child: Text(value.length > 5 ? value.substring(0, 5) : value,
              style: AppText.bodyStrong.copyWith(color: c.primary)),
        ),
      ),
    );
  }

  Widget _buildNavTile({
    required IconData icon,
    required String title, String? subtitle, bool danger = false,
    required VoidCallback onTap,
  }) {
    final c = context.colors;
    return ListTile(
      leading: _iconBadge(icon, danger: danger),
      title: Text(title, style: danger ? TextStyle(color: c.danger) : null),
      subtitle: subtitle != null ? Text(subtitle, style: AppText.caption) : null,
      trailing: Icon(Icons.chevron_right, color: c.textWeak, size: 20),
      onTap: onTap,
    );
  }

  Widget _iconBadge(IconData icon, {bool danger = false}) {
    final c = context.colors;
    return Container(
      width: 36,
      height: 36,
      decoration: BoxDecoration(
        color: danger ? c.dangerSoft : c.subtle,
        borderRadius: AppRadius.sm,
      ),
      child: Icon(icon, size: 20, color: danger ? c.danger : c.textSecondary),
    );
  }

  Future<void> _logout() async {
    final confirm = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('退出登录'),
        content: const Text('确认退出吗？退出后需重新登录'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
          TextButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('退出')),
        ],
      ),
    );
    if (confirm == true && mounted) {
      await ref.read(authProvider.notifier).logout();
      context.go('/login');
    }
  }

  Future<void> _deleteAccount() async {
    if (!await confirmDeleteAccount(context) || !mounted) return;
    try {
      await ApiService().deleteAccount();
    } catch (_) {
      // 服务端清除失败时整个注销会回滚，账号还在，用户可以重试
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('注销失败，请稍后重试')));
      }
      return;
    }
    if (!mounted) return;
    await ref.read(authProvider.notifier).logout();
    if (mounted) context.go('/login');
  }
}
