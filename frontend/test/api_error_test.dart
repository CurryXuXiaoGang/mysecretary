import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'package:mysecretary/services/api_error.dart';

DioException _error(Object? data, {int? status, DioExceptionType type = DioExceptionType.badResponse}) {
  final options = RequestOptions(path: '/x');
  return DioException(
    requestOptions: options,
    type: type,
    response: data == null ? null : Response(requestOptions: options, statusCode: status, data: data),
  );
}

void main() {
  tearDown(() => AppLanguage.current = 'zh');

  test('服务端给了 message 就原样用（服务端已经按语言返回）', () {
    expect(errorMessageOf(_error({'message': 'Email already registered'})), 'Email already registered');
  });

  test('没有 message 时用兜底文案，跟随当前语言', () {
    expect(errorMessageOf(_error(null, type: DioExceptionType.unknown)), '操作失败，请稍后重试');
    AppLanguage.current = 'en';
    expect(errorMessageOf(_error(null, type: DioExceptionType.unknown)), 'Something went wrong. Please try again later.');
  });

  test('网络类错误和限流、校验错误按语言给提示', () {
    AppLanguage.current = 'en';
    expect(errorMessageOf(_error(null, type: DioExceptionType.connectionTimeout)), 'Network connection failed. Check your connection and try again.');
    expect(errorMessageOf(_error({'message': 'ThrottlerException: Too Many Requests'})), 'Too many attempts. Please try again later.');
    expect(errorMessageOf(_error({'message': ['email must be an email']})), 'Please check that everything is filled in correctly.');
  });

  test('调用方传了 fallback 就用调用方的', () {
    expect(errorMessageOf(_error(null, type: DioExceptionType.unknown), fallback: '登录失败，请重试'), '登录失败，请重试');
  });
}
