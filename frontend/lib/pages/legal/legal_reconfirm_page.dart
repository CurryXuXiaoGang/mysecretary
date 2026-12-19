import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import '../../l10n/l10n_ext.dart';
import '../../services/legal_service.dart';
import '../../theme/app_theme.dart';

class LegalReconfirmPage extends StatefulWidget {
  const LegalReconfirmPage({super.key});

  @override
  State<LegalReconfirmPage> createState() => _LegalReconfirmPageState();
}

class _LegalReconfirmPageState extends State<LegalReconfirmPage> {
  bool _agreed = false;
  bool _loading = false;
  final _service = LegalService();

  Future<void> _confirm() async {
    if (!_agreed) return;
    setState(() => _loading = true);
    try {
      final data = await _service.fetchVersion();
      final version = data['termsVersion'] as String;
      await _service.agreeToTerms(version);
      if (mounted) context.go('/chat');
    } catch (_) {
      setState(() => _loading = false);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(context.l10n.legalReconfirmFailed)),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    final linkStyle = TextStyle(color: c.primary, decoration: TextDecoration.underline);
    final baseStyle = AppText.body.copyWith(color: c.textPrimary);

    return PopScope(
      canPop: false,
      child: Scaffold(
        body: SafeArea(
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 32),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const SizedBox(height: 24),
                Text(
                  l.legalReconfirmTitle,
                  style: AppText.title.copyWith(color: c.textPrimary),
                ),
                const SizedBox(height: 12),
                Text(
                  l.legalReconfirmBody,
                  style: AppText.body.copyWith(color: c.textSecondary),
                ),
                const SizedBox(height: 24),
                RichText(
                  text: TextSpan(
                    style: baseStyle,
                    children: [
                      TextSpan(text: l.legalReconfirmRead),
                      TextSpan(
                        text: l.legalTermsLink,
                        style: linkStyle,
                        recognizer: TapGestureRecognizer()
                          ..onTap = () => context.push('/legal/terms'),
                      ),
                      TextSpan(text: l.legalAndSpaced),
                      TextSpan(
                        text: l.legalPrivacyLink,
                        style: linkStyle,
                        recognizer: TapGestureRecognizer()
                          ..onTap = () => context.push('/legal/privacy'),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 24),
                Row(
                  crossAxisAlignment: CrossAxisAlignment.center,
                  children: [
                    Checkbox(
                      value: _agreed,
                      onChanged: (v) => setState(() => _agreed = v ?? false),
                    ),
                    Expanded(
                      child: RichText(
                        text: TextSpan(
                          style: baseStyle,
                          children: [
                            TextSpan(text: l.legalReconfirmAgree),
                            TextSpan(
                              text: l.legalTermsLink,
                              style: linkStyle,
                              recognizer: TapGestureRecognizer()
                                ..onTap = () => context.push('/legal/terms'),
                            ),
                            TextSpan(text: l.legalAnd),
                            TextSpan(
                              text: l.legalPrivacyLink,
                              style: linkStyle,
                              recognizer: TapGestureRecognizer()
                                ..onTap = () => context.push('/legal/privacy'),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
                const Spacer(),
                SizedBox(
                  width: double.infinity,
                  height: 52,
                  child: Opacity(
                    opacity: _agreed ? 1.0 : 0.5,
                    child: ElevatedButton(
                      onPressed: (_agreed && !_loading) ? _confirm : null,
                      child: _loading
                          ? SizedBox(
                              width: 20,
                              height: 20,
                              child: CircularProgressIndicator(strokeWidth: 2, color: c.onPrimary),
                            )
                          : Text(l.legalReconfirmSubmit),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
