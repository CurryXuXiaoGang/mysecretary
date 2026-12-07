import 'package:shared_preferences/shared_preferences.dart';
import 'api_service.dart';

class LegalService {
  static final LegalService _instance = LegalService._internal();
  factory LegalService() => _instance;
  LegalService._internal();

  static const _kLastAgreedTermsVersion = 'lastAgreedTermsVersion';
  static const _kLatestKnownTermsVersion = 'lastKnownTermsVersion';

  final _api = ApiService();

  Future<Map<String, dynamic>> fetchTerms() async {
    return _api.legalGet('/legal/terms');
  }

  Future<Map<String, dynamic>> fetchPrivacy() async {
    return _api.legalGet('/legal/privacy');
  }

  Future<Map<String, dynamic>> fetchVersion() async {
    return _api.legalGet('/legal/version');
  }

  Future<void> agreeToTerms(String version) async {
    await _api.legalAgree(version);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_kLastAgreedTermsVersion, version);
  }

  Future<String?> getLocalAgreedVersion() async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getString(_kLastAgreedTermsVersion);
  }

  Future<void> setLocalAgreedVersion(String version) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_kLastAgreedTermsVersion, version);
  }

  Future<String?> getLatestKnownTermsVersion() async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getString(_kLatestKnownTermsVersion);
  }

  Future<void> setLatestKnownTermsVersion(String version) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_kLatestKnownTermsVersion, version);
  }
}
