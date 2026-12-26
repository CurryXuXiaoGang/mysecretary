import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../l10n/l10n_ext.dart';
import '../../providers/auth_provider.dart';
import '../../providers/language_provider.dart';
import '../../theme/app_theme.dart';
import '../../widgets/language_picker.dart';
import 'auth_widgets.dart';

class LoginPage extends ConsumerStatefulWidget {
  const LoginPage({super.key});

  @override
  ConsumerState<LoginPage> createState() => _LoginPageState();
}

class _LoginPageState extends ConsumerState<LoginPage> {
  final _email = TextEditingController();
  final _password = TextEditingController();
  bool _isLoading = false;

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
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
    FocusScope.of(context).unfocus();
    setState(() => _isLoading = true);
    await ref.read(authProvider.notifier).login(_email.text.trim(), _password.text);
    if (!mounted) return;
    setState(() => _isLoading = false);

    final auth = ref.read(authProvider);
    if (auth.isLoggedIn) {
      context.go(auth.user!.needsOnboarding ? '/onboarding' : '/chat');
    } else {
      showAuthSnack(context, auth.error ?? context.l10n.loginFailed);
    }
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
          onChanged: (_) => setState(() {}),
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
