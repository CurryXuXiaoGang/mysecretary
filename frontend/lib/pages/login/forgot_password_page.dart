import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../providers/auth_provider.dart';
import '../../services/api_error.dart';
import '../../theme/app_theme.dart';
import 'auth_widgets.dart';

class ForgotPasswordPage extends ConsumerStatefulWidget {
  const ForgotPasswordPage({super.key});

  @override
  ConsumerState<ForgotPasswordPage> createState() => _ForgotPasswordPageState();
}

class _ForgotPasswordPageState extends ConsumerState<ForgotPasswordPage> {
  final _email = TextEditingController();
  final _code = TextEditingController();
  final _password = TextEditingController();
  bool _isLoading = false;

  @override
  void dispose() {
    _email.dispose();
    _code.dispose();
    _password.dispose();
    super.dispose();
  }

  bool get _emailOk => isValidEmail(_email.text);

  String? get _sendBlockedReason => _emailOk ? null : '请先输入注册时使用的邮箱';

  String? get _submitError {
    if (!_emailOk) return '请输入正确的邮箱地址';
    if (_code.text.trim().length != 6) return '请输入邮箱收到的 6 位验证码';
    return passwordError(_password.text);
  }

  Future<void> _reset() async {
    if (_isLoading) return;
    final error = _submitError;
    if (error != null) {
      showAuthSnack(context, error);
      return;
    }
    FocusScope.of(context).unfocus();
    setState(() => _isLoading = true);
    try {
      await ref
          .read(authProvider.notifier)
          .resetPassword(_email.text.trim(), _code.text.trim(), _password.text);
      if (!mounted) return;
      showAuthSnack(context, '密码已重置，请用新密码登录');
      context.go('/login');
    } catch (e) {
      if (!mounted) return;
      showAuthSnack(context, errorMessageOf(e, fallback: '重置失败，请重试'));
    } finally {
      if (mounted) setState(() => _isLoading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final passwordMsg = _password.text.isEmpty ? '8–64 位，需同时包含字母和数字' : passwordError(_password.text);

    final c = context.colors;
    return AuthScaffold(
      showBack: true,
      children: [
        const SizedBox(height: 24),
        Text(
          '重置密码',
          textAlign: TextAlign.center,
          style: AppText.display.copyWith(color: c.textPrimary),
        ),
        const SizedBox(height: 32),
        TextField(
          key: const Key('forgot_email'),
          controller: _email,
          keyboardType: TextInputType.emailAddress,
          textInputAction: TextInputAction.next,
          autocorrect: false,
          onChanged: (_) => setState(() {}),
          decoration: authInputDecoration(
            label: '注册时使用的邮箱',
            icon: Icons.mail_outline,
            suffix: SendCodeButton(
              key: const Key('forgot_send_code'),
              blockedReason: _sendBlockedReason,
              onSend: () => ref.read(authProvider.notifier).sendCode(_email.text.trim(), 'reset_password'),
            ),
          ),
        ),
        const SizedBox(height: 16),
        TextField(
          key: const Key('forgot_code'),
          controller: _code,
          keyboardType: TextInputType.number,
          maxLength: 6,
          onChanged: (_) => setState(() {}),
          decoration: authInputDecoration(label: '邮箱验证码', icon: Icons.verified_outlined).copyWith(counterText: ''),
        ),
        const SizedBox(height: 16),
        PasswordField(
          key: const Key('forgot_password'),
          controller: _password,
          label: '新密码',
          helper: passwordMsg,
          onChanged: (_) => setState(() {}),
          onSubmitted: (_) => _reset(),
        ),
        const SizedBox(height: 24),
        SizedBox(
          height: 52,
          child: ElevatedButton(
            key: const Key('forgot_submit'),
            onPressed: _isLoading ? null : _reset,
            child: _isLoading
                ? SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2, color: c.onPrimary))
                : const Text('重置密码'),
          ),
        ),
      ],
    );
  }
}
