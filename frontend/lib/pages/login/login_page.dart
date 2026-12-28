import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../l10n/app_localizations.dart';
import '../../l10n/l10n_ext.dart';
import '../../providers/auth_provider.dart';
import '../../providers/language_provider.dart';
import '../../theme/app_theme.dart';
import '../../widgets/language_picker.dart';
import 'auth_widgets.dart';

// 429 的提示后面写明还要等多久
String _waitText(AppLocalizations l, int seconds) {
  if (seconds < 60) return l.loginRetryInSeconds(seconds);
  final minutes = (seconds / 60).ceil();
  if (minutes < 60) return l.loginRetryInMinutes(minutes);
  final hours = minutes ~/ 60;
  return minutes % 60 == 0 ? l.loginRetryInHours(hours) : l.loginRetryInHoursMinutes(hours, minutes % 60);
}

class LoginPage extends ConsumerStatefulWidget {
  const LoginPage({super.key});

  @override
  ConsumerState<LoginPage> createState() => _LoginPageState();
}

class _LoginPageState extends ConsumerState<LoginPage> {
  final _email = TextEditingController();
  final _password = TextEditingController();
  final _code = TextEditingController();
  final _codeFocus = FocusNode();
  bool _isLoading = false;
  // 服务端要过验证码之后显示输入框，改邮箱才收起
  bool _needsCode = false;
  String _codeEmail = '';

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    _code.dispose();
    _codeFocus.dispose();
    super.dispose();
  }

  Future<void> _login() async {
    if (_isLoading) return;
    final l = context.l10n;
    if (!isValidEmail(_email.text)) {
      showAuthSnack(context, l.authEnterValidEmail);
      return;
    }
    if (_password.text.isEmpty) {
      showAuthSnack(context, l.loginPasswordRequired);
      return;
    }
    if (_needsCode && _code.text.length != 6) {
      showAuthSnack(context, l.loginMfaHint);
      return;
    }
    final email = _email.text.trim();
    final code = _needsCode ? _code.text : null;
    FocusScope.of(context).unfocus();
    setState(() => _isLoading = true);
    await ref.read(authProvider.notifier).login(email, _password.text, code: code);
    if (!mounted) return;
    setState(() => _isLoading = false);

    final auth = ref.read(authProvider);
    if (auth.isLoggedIn) {
      context.go(auth.user!.needsOnboarding ? '/onboarding' : '/chat');
      return;
    }
    // 请求途中改了邮箱：这个结果说的不是现在这个账号
    if (auth.mfaRequired && _email.text.trim() == email) {
      setState(() {
        _needsCode = true;
        _codeEmail = email;
      });
      _codeFocus.requestFocus();
      // 全选：再输入就替换掉错的那个
      _code.selection = TextSelection(baseOffset: 0, extentOffset: _code.text.length);
      // 第一次没带验证码，服务端那句是写给没有输入框的旧版 App 的；框下的说明已经够了
      if (code == null) return;
    }
    final wait = auth.retryAfterSeconds;
    final message = auth.error ?? context.l10n.loginFailed;
    showAuthSnack(context, wait == null ? message : '$message${_waitText(context.l10n, wait)}');
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final c = context.colors;
    return AuthScaffold(
      children: [
        Align(
          alignment: Alignment.centerRight,
          child: TextButton.icon(
            key: const Key('login_language'),
            onPressed: _isLoading ? null : () => showLanguageSheet(context),
            icon: Icon(Icons.language_rounded, size: 18, color: c.textSecondary),
            label: Text(
              languageSelfName(ref.watch(languageProvider).code),
              style: TextStyle(color: c.textSecondary),
            ),
          ),
        ),
        Icon(Icons.assistant, size: 72, color: c.primary),
        const SizedBox(height: 16),
        Text(
          l.appName,
          textAlign: TextAlign.center,
          style: AppText.display.copyWith(color: c.textPrimary),
        ),
        const SizedBox(height: 8),
        Text(
          l.loginTagline,
          textAlign: TextAlign.center,
          style: AppText.body.copyWith(color: c.textSecondary),
        ),
        const SizedBox(height: 40),
        TextField(
          key: const Key('login_email'),
          controller: _email,
          keyboardType: TextInputType.emailAddress,
          textInputAction: TextInputAction.next,
          autocorrect: false,
          onChanged: (value) => setState(() {
            if (_needsCode && value.trim() != _codeEmail) {
              _needsCode = false;
              _code.clear();
            }
          }),
          decoration: authInputDecoration(label: l.authEmail, icon: Icons.mail_outline),
        ),
        const SizedBox(height: 16),
        PasswordField(
          key: const Key('login_password'),
          controller: _password,
          textInputAction: TextInputAction.done,
          onChanged: (_) => setState(() {}),
          onSubmitted: (_) => _login(),
        ),
        if (_needsCode) ...[
          const SizedBox(height: 16),
          TextField(
            key: const Key('login_mfa_code'),
            controller: _code,
            focusNode: _codeFocus,
            autofocus: true,
            keyboardType: TextInputType.number,
            textInputAction: TextInputAction.done,
            autofillHints: const [AutofillHints.oneTimeCode],
            inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(6)],
            onSubmitted: (_) => _login(),
            decoration: authInputDecoration(label: l.loginMfaCode, icon: Icons.shield_outlined, helper: l.loginMfaHint),
          ),
        ],
        const SizedBox(height: 24),
        SizedBox(
          height: 52,
          child: ElevatedButton(
            key: const Key('login_submit'),
            onPressed: _isLoading ? null : _login,
            child: _isLoading
                ? SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2, color: c.onPrimary))
                : Text(l.loginSubmit),
          ),
        ),
        const SizedBox(height: 8),
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Flexible(
              child: TextButton(
                key: const Key('go_register'),
                onPressed: _isLoading ? null : () => context.push('/register'),
                child: Text(l.loginGoRegister),
              ),
            ),
            Flexible(
              child: TextButton(
                key: const Key('go_forgot_password'),
                onPressed: _isLoading ? null : () => context.push('/forgot-password'),
                child: Text(l.loginForgotPassword, style: TextStyle(color: c.textWeak)),
              ),
            ),
          ],
        ),
        const SizedBox(height: 16),
        Text.rich(
          TextSpan(
            style: AppText.caption.copyWith(color: c.textWeak),
            children: [
              TextSpan(text: l.loginAgreementPrefix),
              ...legalLinkSpans(context),
            ],
          ),
          textAlign: TextAlign.center,
        ),
      ],
    );
  }
}
