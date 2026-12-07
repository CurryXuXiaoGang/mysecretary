import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../providers/auth_provider.dart';
import '../../theme/app_theme.dart';
import 'auth_widgets.dart';

class RegisterPage extends ConsumerStatefulWidget {
  const RegisterPage({super.key});

  @override
  ConsumerState<RegisterPage> createState() => _RegisterPageState();
}

class _RegisterPageState extends ConsumerState<RegisterPage> {
  final _email = TextEditingController();
  final _code = TextEditingController();
  final _password = TextEditingController();
  bool _agreed = false;
  bool _isLoading = false;

  @override
  void dispose() {
    _email.dispose();
    _code.dispose();
    _password.dispose();
    super.dispose();
  }

  bool get _emailOk => isValidEmail(_email.text);

  // 按钮不置灰：条件没满足时点一下弹出原因。勾选同意放在最前面，它最容易被漏掉。
  String? get _sendBlockedReason {
    if (!_agreed) return '请先勾选同意《用户协议》和《隐私政策》';
    if (!_emailOk) return '请先输入正确的邮箱地址';
    return null;
  }

  String? get _submitError {
    if (!_agreed) return '请先勾选同意《用户协议》和《隐私政策》';
    if (!_emailOk) return '请输入正确的邮箱地址';
    if (_code.text.trim().length != 6) return '请输入邮箱收到的 6 位验证码';
    return passwordError(_password.text);
  }

  Future<void> _register() async {
    if (_isLoading) return;
    final error = _submitError;
    if (error != null) {
      showAuthSnack(context, error);
      return;
    }
    FocusScope.of(context).unfocus();
    setState(() => _isLoading = true);
    final isNew = await ref
        .read(authProvider.notifier)
        .register(_email.text.trim(), _code.text.trim(), _password.text);
    if (!mounted) return;
    setState(() => _isLoading = false);

    final auth = ref.read(authProvider);
    if (auth.isLoggedIn) {
      context.go(isNew ? '/onboarding' : '/chat');
    } else {
      showAuthSnack(context, auth.error ?? '注册失败，请重试');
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
          '注册账号',
          textAlign: TextAlign.center,
          style: AppText.display.copyWith(color: c.textPrimary),
        ),
        const SizedBox(height: 32),
        TextField(
          key: const Key('register_email'),
          controller: _email,
          keyboardType: TextInputType.emailAddress,
          textInputAction: TextInputAction.next,
          autocorrect: false,
          onChanged: (_) => setState(() {}),
          decoration: authInputDecoration(
            label: '邮箱',
            icon: Icons.mail_outline,
            suffix: SendCodeButton(
              key: const Key('register_send_code'),
              blockedReason: _sendBlockedReason,
              onSend: () => ref.read(authProvider.notifier).sendCode(_email.text.trim(), 'register'),
            ),
          ),
        ),
        const SizedBox(height: 16),
        TextField(
          key: const Key('register_code'),
          controller: _code,
          keyboardType: TextInputType.number,
          maxLength: 6,
          onChanged: (_) => setState(() {}),
          decoration: authInputDecoration(label: '邮箱验证码', icon: Icons.verified_outlined).copyWith(counterText: ''),
        ),
        const SizedBox(height: 16),
        PasswordField(
          key: const Key('register_password'),
          controller: _password,
          label: '设置密码',
          helper: passwordMsg,
          onChanged: (_) => setState(() {}),
          onSubmitted: (_) => _register(),
        ),
        const SizedBox(height: 8),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Checkbox(
              key: const Key('register_agree'),
              value: _agreed,
              onChanged: (v) => setState(() => _agreed = v ?? false),
            ),
            Expanded(
              child: Padding(
                padding: const EdgeInsets.only(top: 12),
                child: Text.rich(
                  TextSpan(
                    style: AppText.caption.copyWith(color: c.textSecondary),
                    children: [
                      const TextSpan(text: '我已阅读并同意'),
                      ...legalLinkSpans(context),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 16),
        SizedBox(
          height: 52,
          child: ElevatedButton(
            key: const Key('register_submit'),
            onPressed: _isLoading ? null : _register,
            child: _isLoading
                ? SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2, color: c.onPrimary))
                : const Text('注册并登录'),
          ),
        ),
      ],
    );
  }
}
