import 'dart:convert';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/voice/voice_tokens.dart';

class _RefreshAdapter implements HttpClientAdapter {
  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? requestStream, Future<void>? cancelFuture) async {
    return ResponseBody.fromString(
      jsonEncode({'accessToken': 'new-access', 'refreshToken': 'new-refresh'}),
      200,
      headers: {Headers.contentTypeHeader: ['application/json']},
    );
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({'access_token': 'old-access', 'refresh_token': 'old-refresh'});
    ApiService().init(httpClientAdapter: _RefreshAdapter());
  });

  test('读到本地保存的访问令牌', () async {
    expect(await ApiVoiceTokens().accessToken(), 'old-access');
  });

  test('刷新成功后，再读到的是新的访问令牌', () async {
    final tokens = ApiVoiceTokens();
    expect(await tokens.refresh(), isTrue);
    expect(await tokens.accessToken(), 'new-access');
  });

  test('没有刷新令牌时刷新返回 false', () async {
    FlutterSecureStorage.setMockInitialValues({'access_token': 'old-access'});
    expect(await ApiVoiceTokens().refresh(), isFalse);
  });
}
