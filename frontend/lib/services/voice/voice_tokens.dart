import '../api_service.dart';

abstract class VoiceTokens {
  Future<String?> accessToken();
  // 刷新成功返回 true；失败（含网络不通）返回 false
  Future<bool> refresh();
}

class ApiVoiceTokens implements VoiceTokens {
  @override
  Future<String?> accessToken() => ApiService().readAccessToken();

  @override
  Future<bool> refresh() => ApiService().refreshAccessToken();
}
