import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../l10n/l10n_ext.dart';
import '../../models/profile_name.dart';
import '../../providers/auth_provider.dart';
import '../../services/api_error.dart';
import '../../services/legal_service.dart';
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
  final _nickname = TextEditingController();
  final _password = TextEditingController();
  bool _agreed = false;
  bool _isLoading = false;

  @override
  void dispose() {
    _email.dispose();
    _code.dispose();
    _nickname.dispose();
    _password.dispose();
    super.dispose();
  }

  bool get _emailOk => isValidEmail(_email.text);

  // 按钮不置灰：条件没满足时点一下弹出原因。勾选同意放在最前面，它最容易被漏掉。
  String? get _sendBlockedReason {
    if (!_agreed) return context.l10n.registerAgreeFirst;
    if (!_emailOk) return context.l10n.authEnterEmailFirst;
    return null;
  }

  String? get _submitError {
    final l = context.l10n;
    if (!_agreed) return l.registerAgreeFirst;
    if (!_emailOk) return l.authEnterValidEmail;
    if (_code.text.trim().length != 6) return l.authEnterCode;
    final nameProblem = ProfileName.problem(_nickname.text);
    if (nameProblem != null) {
      return switch (nameProblem) {
        ProfileNameProblem.empty => l.authEnterNickname,
        ProfileNameProblem.tooLong => l.authNicknameTooLong,
        ProfileNameProblem.badChars => l.authNicknameBadChars,
      };
    }
    return passwordError(l, _password.text);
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
    // 注册要带用户看到的协议版本，由登录服务记同意
    final legal = LegalService();
    final String version;
    try {
      version = (await legal.fetchVersion())['termsVersion'] as String;
    } catch (e) {
      if (!mounted) return;
      setState(() => _isLoading = false);
      showAuthSnack(context, errorMessageOf(e, fallback: context.l10n.registerFailed));
      return;
    }
    await ref.read(authProvider.notifier).register(
        _email.text.trim(), _code.text.trim(), _password.text, ProfileName.normalize(_nickname.text), version);
    if (!mounted) return;
    setState(() => _isLoading = false);

    final auth = ref.read(authProvider);
    if (auth.isLoggedIn) {
      await legal.setLocalAgreedVersion(version);
      await legal.setLatestKnownTermsVersion(version);
      if (!mounted) return;
      context.go(auth.user!.needsOnboarding ? '/onboarding' : '/chat');
    } else {
      showAuthSnack(context, auth.error ?? context.l10n.registerFailed);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final passwordMsg = _password.text.isEmpty ? l.authPasswordHint : passwordError(l, _password.text);
    final c = context.colors;

    return AuthScaffold(
      showBack: true,
      children: [
        const SizedBox(height: 24),
        Text(
          l.registerTitle,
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
            label: l.authEmail,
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
          decoration: authInputDecoration(label: l.authEmailCode, icon: Icons.verified_outlined).copyWith(counterText: ''),
        ),
        const SizedBox(height: 16),
        TextField(
          key: const Key('register_nickname'),
          controller: _nickname,
          textInputAction: TextInputAction.next,
          onChanged: (_) => setState(() {}),
          decoration: authInputDecoration(label: l.authNickname, icon: Icons.person_outline),
        ),
        const SizedBox(height: 16),
        PasswordField(
          key: const Key('register_password'),
          controller: _password,
          label: l.authSetPassword,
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
                      TextSpan(text: l.registerAgreementPrefix),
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
                : Text(l.registerSubmit),
          ),
        ),
      ],
    );
  }
}
