import 'package:dio/dio.dart';

// 把接口错误转成可以直接展示给用户的中文提示
String errorMessageOf(Object error, {String fallback = '操作失败，请稍后重试'}) {
  if (error is DioException) {
    final data = error.response?.data;
    if (data is Map) {
      final message = data['message'];
      if (message is String && message.isNotEmpty) {
        // @nestjs/throttler 的默认英文提示
        if (message.contains('ThrottlerException')) return '操作太频繁，请稍后再试';
        return message;
      }
      // class-validator 的校验错误是英文数组，对用户没有意义
      if (message is List && message.isNotEmpty) return '请检查输入内容是否完整、格式是否正确';
    }
    switch (error.type) {
      case DioExceptionType.connectionTimeout:
      case DioExceptionType.sendTimeout:
      case DioExceptionType.receiveTimeout:
      case DioExceptionType.connectionError:
        return '网络连接失败，请检查网络后重试';
      default:
        break;
    }
  }
  return fallback;
}

// 429 时后端会带上还需要等待的秒数
int? retryAfterSecondsOf(Object error) {
  if (error is DioException && error.response?.statusCode == 429) {
    final data = error.response?.data;
    if (data is Map && data['retryAfterSeconds'] is num) {
      return (data['retryAfterSeconds'] as num).toInt();
    }
  }
  return null;
}
