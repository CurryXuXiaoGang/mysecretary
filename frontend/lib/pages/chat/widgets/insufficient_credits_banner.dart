import 'package:flutter/material.dart';
import '../../../l10n/l10n_ext.dart';
import '../../../theme/app_theme.dart';

class InsufficientCreditsBanner extends StatelessWidget {
  final VoidCallback onTap;
  const InsufficientCreditsBanner({super.key, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return GestureDetector(
      onTap: onTap,
      child: Container(
        width: double.infinity,
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
        color: c.warningSoft,
        child: Row(
          children: [
            Icon(Icons.warning_amber_rounded, color: c.warning, size: 18),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                context.l10n.chatNoCreditsBanner,
                style: AppText.caption.copyWith(color: c.textPrimary),
              ),
            ),
            Icon(Icons.chevron_right, color: c.textWeak, size: 18),
          ],
        ),
      ),
    );
  }
}
