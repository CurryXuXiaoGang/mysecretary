import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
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
          const SnackBar(content: Text('操作失败，请重试')),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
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
                  '协议更新',
                  style: AppText.title.copyWith(color: c.textPrimary),
                ),
                const SizedBox(height: 12),
                Text(
                  '我们更新了用户协议和隐私政策，请重新阅读并确认。',
                  style: AppText.body.copyWith(color: c.textSecondary),
                ),
                const SizedBox(height: 24),
                RichText(
                  text: TextSpan(
                    style: baseStyle,
                    children: [
                      const TextSpan(text: '请阅读：'),
                      TextSpan(
                        text: '《用户协议》',
                        style: linkStyle,
                        recognizer: TapGestureRecognizer()
                          ..onTap = () => context.push('/legal/terms'),
                      ),
                      const TextSpan(text: ' 和 '),
                      TextSpan(
                        text: '《隐私政策》',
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
                            const TextSpan(text: '我已阅读并同意'),
                            TextSpan(
                              text: '《用户协议》',
                              style: linkStyle,
                              recognizer: TapGestureRecognizer()
                                ..onTap = () => context.push('/legal/terms'),
                            ),
                            const TextSpan(text: '和'),
                            TextSpan(
                              text: '《隐私政策》',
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
                          : const Text('确认并继续'),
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
