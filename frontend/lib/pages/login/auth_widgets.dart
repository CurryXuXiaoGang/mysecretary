import 'dart:async';
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import '../../l10n/app_localizations.dart';
import '../../l10n/l10n_ext.dart';
import '../../services/api_error.dart';
import '../../theme/app_theme.dart';

final _emailPattern = RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$');

bool isValidEmail(String value) => _emailPattern.hasMatch(value.trim());

// 与后端密码规则一致：8–64 位，至少一个字母和一个数字；合规返回 null
String? passwordError(AppLocalizations l, String value) {
  if (value.length < 8) return l.authPasswordTooShort;
  if (value.length > 64) return l.authPasswordTooLong;
  if (!RegExp(r'[A-Za-z]').hasMatch(value) || !RegExp(r'\d').hasMatch(value)) {
    return l.authPasswordNeedsBoth;
  }
  return null;
}

void showAuthSnack(BuildContext context, String message) {
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(message)));
}

class AuthScaffold extends StatelessWidget {
  final List<Widget> children;
  final bool showBack;

  const AuthScaffold({super.key, required this.children, this.showBack = false});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: Stack(
          children: [
            Center(
              child: SingleChildScrollView(
                padding: const EdgeInsets.symmetric(horizontal: 32, vertical: 24),
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 420),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: children,
                  ),
                ),
              ),
            ),
            if (showBack)
              Positioned(
                left: 4,
                top: 4,
                child: BackButton(
                  color: context.colors.textPrimary,
                  onPressed: () => context.canPop() ? context.pop() : context.go('/login'),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

InputDecoration authInputDecoration({
  required String label,
  required IconData icon,
  Widget? suffix,
  String? helper,
}) {
  return InputDecoration(
    labelText: label,
    // 标签只当占位提示用，输入后消失
    floatingLabelBehavior: FloatingLabelBehavior.never,
    helperText: helper,
    prefixIcon: Icon(icon),
    suffixIcon: suffix,
    contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
  );
}

class PasswordField extends StatefulWidget {
  final TextEditingController controller;
  final String? label;
  final String? helper;
  final ValueChanged<String>? onChanged;
  final ValueChanged<String>? onSubmitted;
  final TextInputAction? textInputAction;

  const PasswordField({
    super.key,
    required this.controller,
    this.label,
    this.helper,
    this.onChanged,
    this.onSubmitted,
    this.textInputAction,
  });

  @override
  State<PasswordField> createState() => _PasswordFieldState();
}

class _PasswordFieldState extends State<PasswordField> {
  bool _obscure = true;

  @override
  Widget build(BuildContext context) {
    return TextField(
      controller: widget.controller,
      obscureText: _obscure,
      autocorrect: false,
      enableSuggestions: false,
      onChanged: widget.onChanged,
      onSubmitted: widget.onSubmitted,
      textInputAction: widget.textInputAction,
      decoration: authInputDecoration(
        label: widget.label ?? context.l10n.authPassword,
        icon: Icons.lock_outline,
        helper: widget.helper,
        suffix: IconButton(
          icon: Icon(_obscure ? Icons.visibility_off_outlined : Icons.visibility_outlined),
          onPressed: () => setState(() => _obscure = !_obscure),
        ),
      ),
    );
  }
}

// 获取验证码按钮：发送成功后按后端给的秒数倒计时；429 时按后端返回的剩余秒数倒计时。
// 按钮始终可点（倒计时和发送中除外）：blockedReason 不为空时，点击只弹出这条原因、不发请求，
// 避免按钮灰着却不说为什么。
class SendCodeButton extends StatefulWidget {
  final String? blockedReason;
  final Future<int> Function() onSend;

  const SendCodeButton({super.key, this.blockedReason, required this.onSend});

  @override
  State<SendCodeButton> createState() => _SendCodeButtonState();
}

class _SendCodeButtonState extends State<SendCodeButton> {
  Timer? _timer;
  int _remaining = 0;
  bool _sending = false;

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  void _startCountdown(int seconds) {
    _timer?.cancel();
    setState(() => _remaining = seconds);
    _timer = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (!mounted) return timer.cancel();
      setState(() => _remaining--);
      if (_remaining <= 0) timer.cancel();
    });
  }

  Future<void> _send() async {
    final blocked = widget.blockedReason;
    if (blocked != null) {
      showAuthSnack(context, blocked);
      return;
    }
    setState(() => _sending = true);
    try {
      final seconds = await widget.onSend();
      if (!mounted) return;
      _startCountdown(seconds);
      showAuthSnack(context, context.l10n.authCodeSent);
    } catch (e) {
      if (!mounted) return;
      final retry = retryAfterSecondsOf(e);
      if (retry != null) _startCountdown(retry);
      showAuthSnack(context, errorMessageOf(e, fallback: context.l10n.authCodeSendFailed));
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final canTap = !_sending && _remaining <= 0;
    return TextButton(
      onPressed: canTap ? _send : null,
      // 条件没满足时字变灰，但仍然可点
      style: widget.blockedReason != null ? TextButton.styleFrom(foregroundColor: context.colors.textWeak) : null,
      child: _sending
          ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
          : Text(_remaining > 0 ? context.l10n.authResendIn(_remaining) : context.l10n.authGetCode),
    );
  }
}

// 《用户协议》和《隐私政策》两个可点击链接
List<InlineSpan> legalLinkSpans(BuildContext context, {Color? color}) {
  final linkColor = color ?? context.colors.primary;
  final l = context.l10n;
  TextSpan link(String text, String route) => TextSpan(
        text: text,
        style: TextStyle(color: linkColor, decoration: TextDecoration.underline),
        recognizer: TapGestureRecognizer()..onTap = () => context.push(route),
      );
  return [
    link(l.legalTermsLink, '/legal/terms'),
    TextSpan(text: l.legalAnd),
    link(l.legalPrivacyLink, '/legal/privacy'),
  ];
}
