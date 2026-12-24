import 'package:flutter/material.dart';
import '../../../../l10n/l10n_ext.dart';
import '../../../../theme/app_theme.dart';

/// Returns an [InputDecoration] with a live counter and an optional over-limit
/// helper text.  The caller MUST call [setState] inside the TextField's
/// [onChanged] so that [length] is recomputed on every keystroke.
InputDecoration limitDecoration(
  BuildContext context, {
  String? label,
  required int length,
  required int max,
  bool isDense = true,
}) {
  final l = context.l10n;
  final c = context.colors;
  return InputDecoration(
    labelText: label,
    isDense: isDense,
    counterText: '$length/$max',
    counterStyle: AppText.micro.copyWith(color: c.textWeak),
    helperText: length > max ? l.pluginBuilderTooLong(max) : null,
  );
}
