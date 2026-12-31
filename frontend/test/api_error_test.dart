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

  test('服务端出错时自己的英文不给用户看', () {
    final crashed = _error({'statusCode': 500, 'message': 'Internal server error'}, status: 500);
    expect(errorMessageOf(crashed), '操作失败，请稍后重试');
    expect(errorMessageOf(crashed, fallback: '提交失败，请稍后重试'), '提交失败，请稍后重试');
  });

  test('没连上的原因：服务端答复了的用它的说明；没有答复的、续期没连上的（401）都是网络的事', () {
    const network = '网络连接失败，请检查网络后重试';
    expect(failureReasonOf(_error({'message': '登录服务暂时不可用'}, status: 503)), '登录服务暂时不可用');
    expect(failureReasonOf(_error(null, type: DioExceptionType.unknown)), network);
    expect(failureReasonOf(_error({'message': '登录已失效'}, status: 401)), network);
    final broken = _error({'message': '登录已失效'}, status: 401)..requestOptions.extra['renewalAnswered'] = true;
    expect(failureReasonOf(broken), '操作失败，请稍后重试'); // 登录服务答复了，只是出错
    final refused = _error({'message': '登录已失效'}, status: 401)..requestOptions.extra['retried'] = true;
    expect(failureReasonOf(refused), '操作失败，请稍后重试'); // 续上了，服务端还是不认
    expect(failureReasonOf(const FormatException('Unexpected end of input')), network);
  });

  test('调用方传了 fallback 就用调用方的', () {
    expect(errorMessageOf(_error(null, type: DioExceptionType.unknown), fallback: '登录失败，请重试'), '登录失败，请重试');
  });

  test('点数不够只认 402', () {
    expect(isOutOfCredits(_error({'message': '点数不足', 'code': 'INSUFFICIENT_CREDITS'}, status: 402)), isTrue);
    expect(isOutOfCredits(_error({'message': '上一份还在写'}, status: 409)), isFalse);
    expect(isOutOfCredits(_error(null, type: DioExceptionType.connectionError)), isFalse);
    expect(isOutOfCredits(Exception('402')), isFalse);
  });
}
