import 'package:flutter/material.dart';
import '../../l10n/app_localizations.dart';
import '../../l10n/l10n_ext.dart';
import '../../theme/app_theme.dart';

// 注销是立即清除个人数据的（订单和点数流水会匿名保留），所以文案要说清楚、并明确「不可逆」
String deleteAccountWarning(AppLocalizations l) => l.settingsDeleteWarning;

Future<bool> confirmDeleteAccount(BuildContext context) async {
  final confirm = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      scrollable: true, // 提示文字长，小屏加大字号时要能滚着看全
      title: Text(ctx.l10n.settingsDeleteAccount),
      content: Text(ctx.l10n.settingsDeleteWarning),
      actions: [
        TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(ctx.l10n.commonCancel)),
        TextButton(
          onPressed: () => Navigator.pop(ctx, true),
          child: Text(ctx.l10n.settingsDeleteConfirm, style: TextStyle(color: ctx.colors.danger)),
        ),
      ],
    ),
  );
  return confirm == true;
}
