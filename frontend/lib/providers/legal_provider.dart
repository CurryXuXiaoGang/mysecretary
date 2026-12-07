import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../services/legal_service.dart';

class LegalState {
  final String? latestTermsVersion;
  final String? latestPrivacyVersion;
  final bool isLoading;

  const LegalState({
    this.latestTermsVersion,
    this.latestPrivacyVersion,
    this.isLoading = false,
  });

  LegalState copyWith({
    String? latestTermsVersion,
    String? latestPrivacyVersion,
    bool? isLoading,
  }) {
    return LegalState(
      latestTermsVersion: latestTermsVersion ?? this.latestTermsVersion,
      latestPrivacyVersion: latestPrivacyVersion ?? this.latestPrivacyVersion,
      isLoading: isLoading ?? this.isLoading,
    );
  }
}

class LegalNotifier extends StateNotifier<LegalState> {
  LegalNotifier() : super(const LegalState());

  final _service = LegalService();

  Future<void> fetchVersion() async {
    state = state.copyWith(isLoading: true);
    try {
      final data = await _service.fetchVersion();
      final termsVersion = data['termsVersion'] as String?;
      final privacyVersion = data['privacyVersion'] as String?;
      state = state.copyWith(
        latestTermsVersion: termsVersion,
        latestPrivacyVersion: privacyVersion,
        isLoading: false,
      );
      // Persist so GoRouter redirect can compare synchronously on next navigation.
      if (termsVersion != null) {
        await _service.setLatestKnownTermsVersion(termsVersion);
      }
    } catch (_) {
      state = state.copyWith(isLoading: false);
    }
  }
}

final legalProvider = StateNotifierProvider<LegalNotifier, LegalState>((ref) {
  return LegalNotifier();
});
