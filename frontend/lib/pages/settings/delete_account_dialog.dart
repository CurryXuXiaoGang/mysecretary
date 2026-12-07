import 'package:flutter/material.dart';
import '../../theme/app_theme.dart';

// 注销是立即清除个人数据的（订单和点数流水会匿名保留），所以文案要说清楚、并明确「不可逆」
const deleteAccountWarning = '注销后账户立即停用，聊天记录、任务和日历数据将被清除，此操作不可逆。充值订单和点数流水会匿名保留。确认注销吗？';

Future<bool> confirmDeleteAccount(BuildContext context) async {
  final confirm = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: const Text('注销账户'),
      content: const Text(deleteAccountWarning),
      actions: [
        TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
        TextButton(
          onPressed: () => Navigator.pop(ctx, true),
          child: Text('确认注销', style: TextStyle(color: ctx.colors.danger)),
        ),
      ],
    ),
  );
  return confirm == true;
}
