import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../l10n/l10n_ext.dart';
import '../providers/language_provider.dart';
import '../theme/app_theme.dart';

// 每个选项用它自己的语言书写，不随当前语言变化
const languageOptions = <String, String>{'zh': '简体中文', 'en': 'English'};

String languageSelfName(String code) => languageOptions[code] ?? languageOptions['en']!;

Future<void> showLanguageSheet(BuildContext context) {
  final container = ProviderScope.containerOf(context);
  return showModalBottomSheet<void>(
    context: context,
    showDragHandle: true,
    builder: (sheetContext) => Consumer(
      builder: (context, ref, _) {
        final selected = ref.watch(languageProvider).code;
        final c = context.colors;
        return SafeArea(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
                child: Align(
                  alignment: Alignment.centerLeft,
                  child: Text(context.l10n.languageSheetTitle, style: AppText.heading.copyWith(color: c.textPrimary)),
                ),
              ),
              for (final entry in languageOptions.entries)
                ListTile(
                  key: Key('language_option_${entry.key}'),
                  title: Text(entry.value),
                  trailing: entry.key == selected ? Icon(Icons.check_rounded, color: c.primary) : null,
                  onTap: () {
                    Navigator.pop(sheetContext);
                    unawaited(container.read(languageProvider.notifier).choose(entry.key));
                  },
                ),
            ],
          ),
        );
      },
    ),
  );
}
