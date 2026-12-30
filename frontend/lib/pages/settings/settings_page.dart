import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:permission_handler/permission_handler.dart';
import '../../l10n/date_text.dart';
import '../../l10n/l10n_ext.dart';
import '../../providers/auth_provider.dart';
import '../../providers/billing_provider.dart';
import '../../providers/plugins_provider.dart';
import '../../providers/language_provider.dart';
import '../../providers/task_reminder_provider.dart';
import '../../services/api_error.dart';
import '../../services/api_service.dart';
import '../../services/task_reminder/reminder_permissions.dart';
import '../../theme/app_theme.dart';
import '../../widgets/avatar_widget.dart';
import '../../widgets/language_picker.dart';
import '../billing/open_billing.dart';
import 'delete_account_dialog.dart';
import 'habit_dialog.dart';
import 'name_dialog.dart';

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
    final current = ref.read(avatarProvider).userId;
    final picked = await showUserAvatarPicker(context, current: current);
    if (picked != null) {
      await ref.read(avatarProvider.notifier).setUserAvatar(picked);
    }
  }

  Future<void> _pickAiAvatar() async {
    final current = ref.read(avatarProvider).aiId;
    final picked = await showAiAvatarPicker(context, current: current);
    if (picked != null) {
      await ref.read(avatarProvider.notifier).setAiAvatar(picked);
    }
  }

  Future<void> _editNickname() {
    return showNameDialog(
      context,
      title: context.l10n.settingsNicknameDialogTitle,
      initial: ref.read(authProvider).user?.nickname ?? '',
      onSave: (name) => ref.read(authProvider.notifier).updateSettings({'nickname': name}),
    );
  }

  Future<void> _editAssistantName() {
    return showNameDialog(
      context,
      title: context.l10n.settingsAssistantName,
      initial: ref.read(authProvider).user?.assistantName ?? '',
      onSave: (name) => ref.read(authProvider.notifier).updateSettings({'assistantName': name}),
    );
  }

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(authProvider).user;
    if (user == null) return const SizedBox();
    final c = context.colors;
    final l = context.l10n;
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
                            const UserAvatar(size: 64),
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
                            InkWell(
                              key: const Key('settings-nickname'),
                              onTap: _editNickname,
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Flexible(
                                    child: Text(
                                      (user.nickname == null || user.nickname!.isEmpty) ? l.settingsDefaultNickname : user.nickname!,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: AppText.title.copyWith(color: c.textPrimary),
                                    ),
                                  ),
                                  const SizedBox(width: 6),
                                  Icon(Icons.edit_rounded, size: 14, color: c.textWeak),
                                ],
                              ),
                            ),
                            const SizedBox(height: 4),
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                              decoration: BoxDecoration(
                                color: c.primarySoft,
                                borderRadius: AppRadius.full,
                              ),
                              child: Text(l.settingsAccountBadge, style: AppText.micro.copyWith(color: c.primary)),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
            title: Text(l.tabMine),
          ),
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  _buildQuotaCard(context),
                  const SizedBox(height: 12),

                  _buildSection(context, l.settingsSectionPlan, [
                    _buildNavTile(icon: Icons.bar_chart_rounded,
                        title: l.reviewTitle, subtitle: l.settingsReviewHint,
                        onTap: () => context.push('/review')),
                  ]),
                  const SizedBox(height: 12),

                  _buildSection(context, l.settingsSectionAssistant, [
                    _buildAvatarTile(context,
                      title: l.settingsAssistantAvatar,
                      subtitle: l.settingsAssistantAvatarHint,
                      onTap: _pickAiAvatar,
                    ),
                    _buildNavTile(icon: Icons.badge_outlined,
                        title: l.settingsAssistantName,
                        subtitle: user.assistantName.isEmpty ? null : user.assistantName,
                        onTap: _editAssistantName),
                    _buildSwitchTile(
                      icon: Icons.volume_up_rounded,
                      title: l.settingsVoiceReply,
                      subtitle: l.settingsVoiceReplyHint,
                      value: user.voiceReplyEnabled,
                      onChanged: (v) => ref.read(authProvider.notifier).updateSettings({'voiceReplyEnabled': v}),
                    ),
                    _buildNavTile(icon: Icons.psychology_alt_rounded,
                        title: l.settingsHabit, subtitle: l.settingsHabitHint,
                        onTap: () => showHabitDialog(context, load: ApiService().getHabit, clear: ApiService().clearHabit)),
                  ]),
                  const SizedBox(height: 12),

                  _buildSection(context, l.pluginsTitle, [
                    _buildNavTile(
                      icon: Icons.extension_rounded,
                      title: l.pluginsInstalledTitle,
                      subtitle:
                          l.pluginsInstalledCount(ref.watch(pluginsProvider).installed.length),
                      onTap: () => context.push('/settings/plugins'),
                    ),
                  ]),
                  const SizedBox(height: 12),

                  _buildSection(context, l.settingsSectionTime, [
                    _buildTimeTile(context, icon: Icons.wb_sunny_rounded,
                        title: l.settingsMorningGreeting, value: user.morningGreetingTime,
                        onChanged: (v) => ref.read(authProvider.notifier).updateSettings({'morningGreetingTime': v})),
                    _buildTimeTile(context, icon: Icons.nights_stay_rounded,
                        title: l.settingsNightSummary, value: user.nightSummaryTime,
                        onChanged: (v) => ref.read(authProvider.notifier).updateSettings({'nightSummaryTime': v})),
                    _buildTimeTile(context, icon: Icons.bedtime_rounded,
                        title: l.settingsSleepStart, value: user.sleepStartTime,
                        onChanged: (v) => ref.read(authProvider.notifier).updateSettings({'sleepStartTime': v})),
                    _buildTimeTile(context, icon: Icons.alarm_rounded,
                        title: l.settingsSleepEnd, value: user.sleepEndTime,
                        onChanged: (v) => ref.read(authProvider.notifier).updateSettings({'sleepEndTime': v})),
                    _buildTimeTile(context, icon: Icons.work_rounded,
                        title: l.settingsWorkStart, value: user.workStartTime,
                        onChanged: (v) => ref.read(authProvider.notifier).updateSettings({'workStartTime': v})),
                    _buildTimeTile(context, icon: Icons.work_off_rounded,
                        title: l.settingsWorkEnd, value: user.workEndTime,
                        onChanged: (v) => ref.read(authProvider.notifier).updateSettings({'workEndTime': v})),
                  ]),
                  const SizedBox(height: 12),

                  _buildSection(context, l.settingsSectionSystem, [
                    _buildNavTile(icon: Icons.language_rounded,
                        title: l.settingsLanguage,
                        subtitle: languageSelfName(ref.watch(languageProvider).code),
                        onTap: () => showLanguageSheet(context)),
                    // 这两个设置是整台手机共用的，测试模式不写日历、不发通知，不能让测试账户去动它们
                    if (user.isTestAccount)
                      _buildNoteTile(l.settingsTestNoDeviceEffects)
                    else ...[
                      _buildNavTile(icon: Icons.calendar_month_rounded,
                          title: l.settingsCalendarPermission, subtitle: l.settingsCalendarPermissionHint,
                          onTap: () => openAppSettings()),
                      _buildReminderTile(context),
                      _buildSwitchTile(
                        icon: Icons.insights_rounded,
                        title: l.settingsUsageStats,
                        subtitle: l.settingsUsageStatsHint,
                        value: user.usageStats,
                        onChanged: _setUsageStats,
                      ),
                    ],
                  ]),
                  const SizedBox(height: 12),

                  _buildSection(context, l.settingsSectionAbout, [
                    _buildNavTile(icon: Icons.feedback_outlined,
                        title: l.settingsFeedback, subtitle: l.settingsFeedbackHint,
                        onTap: () => context.push('/feedback')),
                    _buildNavTile(icon: Icons.info_outline_rounded,
                        title: l.settingsAboutUs, onTap: () => context.push('/about')),
                    _buildNavTile(icon: Icons.description_outlined,
                        title: l.legalTermsTitle, onTap: () => context.push('/legal/terms')),
                    _buildNavTile(icon: Icons.privacy_tip_outlined,
                        title: l.legalPrivacyTitle, onTap: () => context.push('/legal/privacy')),
                  ]),
                  const SizedBox(height: 12),

                  _buildSection(context, l.settingsSectionAccount, [
                    if (user.isTestAccount) ...[
                      _buildNavTile(icon: Icons.swap_horiz_rounded,
                          title: l.settingsSwitchBack, onTap: _switchBack),
                      _buildNavTile(icon: Icons.cleaning_services_rounded,
                          title: l.settingsResetTestData, danger: true, onTap: _resetTestData),
                    ] else ...[
                      if (user.canUseTestAccount)
                        _buildNavTile(icon: Icons.swap_horiz_rounded,
                            title: l.settingsSwitchToTest, onTap: _switchToTest),
                      _buildNavTile(icon: Icons.logout_rounded,
                          title: l.settingsLogout, onTap: _logout),
                      _buildNavTile(icon: Icons.delete_forever_rounded,
                          title: l.settingsDeleteAccount, danger: true, onTap: _deleteAccount),
                    ],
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
    final l = context.l10n;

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
                    : Text(l.settingsBalance(balance), style: AppText.heading.copyWith(color: c.textPrimary)),
                const SizedBox(height: 2),
                replies == null
                    ? Container(width: 120, height: 12, decoration: BoxDecoration(color: c.subtle, borderRadius: AppRadius.sm))
                    : Text(l.settingsEstimatedReplies(replies), style: AppText.caption.copyWith(color: c.textSecondary)),
              ],
            ),
          ),
          TextButton(
            onPressed: () => openBilling(context, from: 'settings'),
            style: TextButton.styleFrom(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
              backgroundColor: c.primarySoft,
              shape: const RoundedRectangleBorder(borderRadius: AppRadius.full),
            ),
            child: Text(l.settingsTopUp, style: AppText.captionStrong.copyWith(color: c.primary)),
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
    required VoidCallback onTap,
  }) {
    return ListTile(
      leading: const SizedBox(
        width: 36,
        height: 36,
        child: AiAvatar(size: 36),
      ),
      title: Text(title),
      subtitle: subtitle != null ? Text(subtitle, style: AppText.caption) : null,
      trailing: Icon(Icons.chevron_right, color: context.colors.textWeak, size: 20),
      onTap: onTap,
    );
  }

  Future<void> _setUsageStats(bool on) async {
    try {
      await ref.read(authProvider.notifier).updateSettings({'usageStats': on});
    } catch (e) {
      if (mounted) _snack(errorMessageOf(e));
    }
  }

  Widget _buildReminderTile(BuildContext context) {
    final status = ref.watch(reminderStatusProvider);
    if (!status.supported) return const SizedBox.shrink();
    final c = context.colors;
    final l = context.l10n;
    final permissionOff = status.enabled && status.access != NotificationAccess.granted;
    final inexact = status.active && !status.exactAvailable;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _buildSwitchTile(
          icon: Icons.notifications_active_outlined,
          title: l.settingsReminder,
          subtitle: permissionOff ? l.settingsReminderPermissionOff : l.settingsReminderHint,
          value: status.enabled,
          onChanged: _toggleReminder,
        ),
        if (permissionOff)
          Padding(
            padding: const EdgeInsets.only(left: 16, bottom: 8),
            child: TextButton(
              onPressed: () => ref.read(taskReminderSchedulerProvider).openNotificationSettings(),
              child: Text(l.settingsOpenSystemSettings),
            ),
          ),
        if (inexact) ...[
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: Text(l.settingsExactOff, style: AppText.caption.copyWith(color: c.textWeak)),
          ),
          Padding(
            padding: const EdgeInsets.only(left: 16, bottom: 8),
            child: TextButton(
              onPressed: () => ref.read(taskReminderSchedulerProvider).openExactAlarmSettings(),
              child: Text(l.settingsExactEnable),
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
        SnackBar(content: Text(context.l10n.settingsReminderDenied)),
      );
    }
  }

  Future<void> _askOpenNotificationSettings() async {
    final open = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(ctx.l10n.settingsReminder),
        content: Text(ctx.l10n.settingsReminderDialogBody),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(ctx.l10n.commonCancel)),
          TextButton(onPressed: () => Navigator.pop(ctx, true), child: Text(ctx.l10n.settingsGoToSettings)),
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
          child: Text(clockText(value),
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
        title: Text(ctx.l10n.settingsLogout),
        content: Text(ctx.l10n.settingsLogoutConfirm),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(ctx.l10n.commonCancel)),
          TextButton(onPressed: () => Navigator.pop(ctx, true), child: Text(ctx.l10n.settingsLogoutAction)),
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
    final bool deleted;
    try {
      deleted = await ApiService().deleteAccount();
    } catch (_) {
      // 服务端清除失败时整个注销会回滚，账号还在，用户可以重试
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(context.l10n.settingsDeleteFailed)));
      }
      return;
    }
    if (!mounted) return;
    // 登录已失效时账号还在：同样回登录页，重新登录后再注销
    final expired = context.l10n.settingsDeleteFailed;
    final messenger = ScaffoldMessenger.of(context);
    await ref.read(authProvider.notifier).logout();
    if (!deleted) messenger.showSnackBar(SnackBar(content: Text(expired)));
    if (mounted) context.go('/login');
  }

  void _snack(String text) {
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));
  }

  Future<void> _switchToTest() async {
    final ok = await ref.read(authProvider.notifier).switchToTestAccount();
    if (!mounted) return;
    if (ok) {
      context.go('/chat');
    } else {
      _snack(context.l10n.settingsSwitchFailed);
    }
  }

  Future<void> _switchBack() async {
    final ok = await ref.read(authProvider.notifier).switchBack();
    if (!mounted) return;
    if (ok) {
      context.go('/chat');
    } else {
      _snack(context.l10n.settingsSwitchFailed);
    }
  }

  Future<void> _resetTestData() async {
    final confirm = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(ctx.l10n.settingsResetTestData),
        content: Text(ctx.l10n.settingsResetTestConfirm),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(ctx.l10n.commonCancel)),
          TextButton(onPressed: () => Navigator.pop(ctx, true), child: Text(ctx.l10n.settingsResetTestAction)),
        ],
      ),
    );
    if (confirm != true || !mounted) return;
    try {
      await ref.read(authProvider.notifier).resetTestData();
      if (mounted) _snack(context.l10n.settingsResetTestDone);
    } catch (_) {
      if (mounted) _snack(context.l10n.settingsResetTestFailed);
    }
  }

  Widget _buildNoteTile(String text) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
      child: Text(text, style: AppText.caption.copyWith(color: context.colors.textWeak)),
    );
  }
}
