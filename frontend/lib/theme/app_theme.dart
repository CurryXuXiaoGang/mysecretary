import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

class AppColors extends ThemeExtension<AppColors> {
  final Color background;
  final Color card;
  final Color subtle;
  final Color border;
  final Color borderStrong;
  final Color textPrimary;
  final Color textSecondary;
  final Color textWeak;
  final Color disabled;
  final Color primary;
  final Color onPrimary;
  final Color onPrimaryWeak;
  final Color primarySoft;
  final Color success;
  final Color successSoft;
  final Color warning;
  final Color warningSoft;
  final Color danger;
  final Color dangerSoft;
  final Color ink;
  final Color onInk;
  final Color onInkWeak;

  const AppColors({
    required this.background,
    required this.card,
    required this.subtle,
    required this.border,
    required this.borderStrong,
    required this.textPrimary,
    required this.textSecondary,
    required this.textWeak,
    required this.disabled,
    required this.primary,
    required this.onPrimary,
    required this.onPrimaryWeak,
    required this.primarySoft,
    required this.success,
    required this.successSoft,
    required this.warning,
    required this.warningSoft,
    required this.danger,
    required this.dangerSoft,
    required this.ink,
    required this.onInk,
    required this.onInkWeak,
  });

  static const light = AppColors(
    background: Color(0xFFF7F8F8),
    card: Color(0xFFFFFFFF),
    subtle: Color(0xFFF3F4F5),
    border: Color(0xFFE6E6E6),
    borderStrong: Color(0xFFD0D6E0),
    textPrimary: Color(0xFF0F1011),
    textSecondary: Color(0xFF5B6068),
    textWeak: Color(0xFF6B7078),
    disabled: Color(0xFFB4B8BF),
    primary: Color(0xFF4F6AF0),
    onPrimary: Color(0xFFFFFFFF),
    onPrimaryWeak: Color(0x99FFFFFF),
    primarySoft: Color(0x1A4F6AF0),
    success: Color(0xFF10B981),
    successSoft: Color(0x1A10B981),
    warning: Color(0xFFF59E0B),
    warningSoft: Color(0x1AF59E0B),
    danger: Color(0xFFEF4444),
    dangerSoft: Color(0x1AEF4444),
    ink: Color(0xFF0F1011),
    onInk: Color(0xFFFFFFFF),
    onInkWeak: Color(0xB3FFFFFF),
  );

  static const dark = AppColors(
    background: Color(0xFF0F1011),
    card: Color(0xFF191A1B),
    subtle: Color(0xFF232427),
    border: Color(0xFF23252A),
    borderStrong: Color(0xFF34343A),
    textPrimary: Color(0xFFF7F8F8),
    textSecondary: Color(0xFFD0D6E0),
    textWeak: Color(0xFF8A8F98),
    disabled: Color(0xFF62666D),
    primary: Color(0xFF8296F7),
    onPrimary: Color(0xFF0F1011),
    onPrimaryWeak: Color(0xCC0F1011),
    primarySoft: Color(0x298296F7),
    success: Color(0xFF34D399),
    successSoft: Color(0x2934D399),
    warning: Color(0xFFFBBF24),
    warningSoft: Color(0x29FBBF24),
    danger: Color(0xFFF87171),
    dangerSoft: Color(0x29F87171),
    ink: Color(0xFF2A2C31),
    onInk: Color(0xFFF7F8F8),
    onInkWeak: Color(0xB3F7F8F8),
  );

  static const alipayBlue = Color(0xFF1677FF);
  static const onAlipayBlue = Color(0xFFFFFFFF);

  @override
  AppColors copyWith() => this;

  @override
  AppColors lerp(ThemeExtension<AppColors>? other, double t) {
    if (other is! AppColors) return this;
    Color mix(Color a, Color b) => Color.lerp(a, b, t)!;
    return AppColors(
      background: mix(background, other.background),
      card: mix(card, other.card),
      subtle: mix(subtle, other.subtle),
      border: mix(border, other.border),
      borderStrong: mix(borderStrong, other.borderStrong),
      textPrimary: mix(textPrimary, other.textPrimary),
      textSecondary: mix(textSecondary, other.textSecondary),
      textWeak: mix(textWeak, other.textWeak),
      disabled: mix(disabled, other.disabled),
      primary: mix(primary, other.primary),
      onPrimary: mix(onPrimary, other.onPrimary),
      onPrimaryWeak: mix(onPrimaryWeak, other.onPrimaryWeak),
      primarySoft: mix(primarySoft, other.primarySoft),
      success: mix(success, other.success),
      successSoft: mix(successSoft, other.successSoft),
      warning: mix(warning, other.warning),
      warningSoft: mix(warningSoft, other.warningSoft),
      danger: mix(danger, other.danger),
      dangerSoft: mix(dangerSoft, other.dangerSoft),
      ink: mix(ink, other.ink),
      onInk: mix(onInk, other.onInk),
      onInkWeak: mix(onInkWeak, other.onInkWeak),
    );
  }
}

extension AppThemeContext on BuildContext {
  // 页面没挂自定义主题时（比如测试里的裸 MaterialApp）退回浅色
  AppColors get colors => Theme.of(this).extension<AppColors>() ?? AppColors.light;
}

class AppText {
  static const display = TextStyle(fontSize: 32, fontWeight: FontWeight.w600, height: 1.2);
  static const title = TextStyle(fontSize: 20, fontWeight: FontWeight.w600, height: 1.3);
  static const heading = TextStyle(fontSize: 17, fontWeight: FontWeight.w600, height: 1.3);
  static const body = TextStyle(fontSize: 15, fontWeight: FontWeight.w400, height: 1.5);
  static const bodyStrong = TextStyle(fontSize: 15, fontWeight: FontWeight.w600, height: 1.5);
  static const caption = TextStyle(fontSize: 13, fontWeight: FontWeight.w400, height: 1.5);
  static const captionStrong = TextStyle(fontSize: 13, fontWeight: FontWeight.w600, height: 1.5);
  static const micro = TextStyle(fontSize: 11, fontWeight: FontWeight.w500, height: 1.4);
}

class AppRadius {
  static const double smValue = 8;
  static const double mdValue = 12;
  static const double lgValue = 20;
  static const double fullValue = 999;

  static const sm = BorderRadius.all(Radius.circular(smValue));
  static const md = BorderRadius.all(Radius.circular(mdValue));
  static const lg = BorderRadius.all(Radius.circular(lgValue));
  static const full = BorderRadius.all(Radius.circular(fullValue));
}

class AppTheme {
  static ThemeData get light => _build(AppColors.light, Brightness.light);
  static ThemeData get dark => _build(AppColors.dark, Brightness.dark);

  static ThemeData _build(AppColors c, Brightness brightness) {
    final makeScheme = brightness == Brightness.dark ? ColorScheme.dark : ColorScheme.light;
    final scheme = makeScheme(
      primary: c.primary,
      onPrimary: c.onPrimary,
      primaryContainer: Color.alphaBlend(c.primarySoft, c.card),
      onPrimaryContainer: c.textPrimary,
      secondary: c.textSecondary,
      onSecondary: c.onPrimary,
      secondaryContainer: c.subtle,
      onSecondaryContainer: c.textPrimary,
      error: c.danger,
      onError: c.onPrimary,
      surface: c.card,
      onSurface: c.textPrimary,
      onSurfaceVariant: c.textSecondary,
      surfaceContainerLowest: c.card,
      surfaceContainerLow: c.card,
      surfaceContainer: c.card,
      surfaceContainerHigh: c.card,
      surfaceContainerHighest: c.subtle,
      outline: c.borderStrong,
      outlineVariant: c.border,
      surfaceTint: Colors.transparent,
    );

    final defaults = ThemeData(useMaterial3: true, colorScheme: scheme).textTheme;
    final textTheme = defaults
        .copyWith(
          headlineSmall: defaults.headlineSmall!.merge(AppText.title),
          titleLarge: defaults.titleLarge!.merge(AppText.heading),
          titleMedium: defaults.titleMedium!.merge(AppText.bodyStrong),
          titleSmall: defaults.titleSmall!.merge(AppText.captionStrong),
          bodyLarge: defaults.bodyLarge!.merge(AppText.body),
          bodyMedium: defaults.bodyMedium!.merge(AppText.body),
          bodySmall: defaults.bodySmall!.merge(AppText.caption),
          labelLarge: defaults.labelLarge!.merge(AppText.bodyStrong),
          labelMedium: defaults.labelMedium!.merge(AppText.captionStrong),
          labelSmall: defaults.labelSmall!.merge(AppText.micro),
        )
        .apply(bodyColor: c.textPrimary, displayColor: c.textPrimary);

    OutlineInputBorder inputBorder(Color color, [double width = 1]) => OutlineInputBorder(
          borderRadius: AppRadius.md,
          borderSide: BorderSide(color: color, width: width),
        );

    const buttonShape = RoundedRectangleBorder(borderRadius: AppRadius.md);

    return ThemeData(
      useMaterial3: true,
      colorScheme: scheme,
      textTheme: textTheme,
      scaffoldBackgroundColor: c.background,
      extensions: [c],
      appBarTheme: AppBarTheme(
        centerTitle: false,
        elevation: 0,
        scrolledUnderElevation: 0,
        backgroundColor: c.background,
        surfaceTintColor: Colors.transparent,
        foregroundColor: c.textPrimary,
        titleTextStyle: AppText.heading.copyWith(color: c.textPrimary),
        systemOverlayStyle: (brightness == Brightness.dark ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark)
            .copyWith(statusBarColor: Colors.transparent),
      ),
      navigationBarTheme: NavigationBarThemeData(
        backgroundColor: c.card,
        surfaceTintColor: Colors.transparent,
        shadowColor: Colors.transparent,
        elevation: 0,
        indicatorColor: Colors.transparent,
        iconTheme: WidgetStateProperty.resolveWith((states) {
          final selected = states.contains(WidgetState.selected);
          return IconThemeData(size: 24, color: selected ? c.primary : c.textWeak);
        }),
        labelTextStyle: WidgetStateProperty.resolveWith((states) {
          final selected = states.contains(WidgetState.selected);
          return AppText.micro.copyWith(
            color: selected ? c.primary : c.textWeak,
            fontWeight: selected ? FontWeight.w600 : FontWeight.w500,
          );
        }),
      ),
      cardTheme: CardThemeData(
        elevation: 0,
        color: c.card,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(
          borderRadius: AppRadius.md,
          side: BorderSide(color: c.border),
        ),
      ),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          backgroundColor: c.primary,
          foregroundColor: c.onPrimary,
          disabledBackgroundColor: c.border,
          disabledForegroundColor: c.textWeak,
          elevation: 0,
          shadowColor: Colors.transparent,
          shape: buttonShape,
          textStyle: AppText.bodyStrong,
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: c.primary,
          foregroundColor: c.onPrimary,
          disabledBackgroundColor: c.border,
          disabledForegroundColor: c.textWeak,
          shape: buttonShape,
          textStyle: AppText.bodyStrong,
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          foregroundColor: c.primary,
          shape: buttonShape,
          textStyle: AppText.bodyStrong,
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: c.card,
        hintStyle: AppText.body.copyWith(color: c.textWeak),
        border: inputBorder(c.border),
        enabledBorder: inputBorder(c.border),
        disabledBorder: inputBorder(c.border),
        focusedBorder: inputBorder(c.primary, 1.5),
        errorBorder: inputBorder(c.danger),
        focusedErrorBorder: inputBorder(c.danger, 1.5),
      ),
      switchTheme: SwitchThemeData(
        thumbColor: WidgetStateProperty.resolveWith(
          (states) => states.contains(WidgetState.selected) ? c.onPrimary : Colors.white,
        ),
        trackColor: WidgetStateProperty.resolveWith(
          (states) => states.contains(WidgetState.selected) ? c.primary : c.borderStrong,
        ),
        trackOutlineColor: const WidgetStatePropertyAll(Colors.transparent),
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: c.card,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        shape: const RoundedRectangleBorder(borderRadius: AppRadius.lg),
        titleTextStyle: AppText.heading.copyWith(color: c.textPrimary),
        contentTextStyle: AppText.body.copyWith(color: c.textSecondary),
      ),
      bottomSheetTheme: BottomSheetThemeData(
        backgroundColor: c.card,
        modalBackgroundColor: c.card,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        clipBehavior: Clip.antiAlias,
        shape: const RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(top: Radius.circular(AppRadius.lgValue)),
        ),
      ),
      dividerTheme: DividerThemeData(color: c.border, thickness: 1),
      snackBarTheme: SnackBarThemeData(
        behavior: SnackBarBehavior.floating,
        backgroundColor: c.ink,
        contentTextStyle: AppText.body.copyWith(color: c.onInk),
        shape: const RoundedRectangleBorder(borderRadius: AppRadius.md),
      ),
    );
  }
}
