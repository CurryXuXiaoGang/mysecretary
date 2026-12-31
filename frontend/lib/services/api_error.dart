import 'package:dio/dio.dart';
import '../l10n/app_language.dart';

// 把接口错误转成可以直接展示给用户的提示；服务端的 message 已经按请求语言返回
String errorMessageOf(Object error, {String? fallback}) {
  final l = currentL10n();
  if (error is DioException) {
    final data = error.response?.data;
    if (data is Map) {
      final message = data['message'];
      if (message is String && message.isNotEmpty) {
        // @nestjs/throttler 的默认英文提示
        if (message.contains('ThrottlerException')) return l.errorThrottled;
        // Nest 出错时自己的英文，不是写给用户看的
        if (message == 'Internal server error') return fallback ?? l.errorGeneric;
        return message;
      }
      // class-validator 的校验错误是英文数组，对用户没有意义
      if (message is List && message.isNotEmpty) return l.errorValidation;
    }
    switch (error.type) {
      case DioExceptionType.connectionTimeout:
      case DioExceptionType.sendTimeout:
      case DioExceptionType.receiveTimeout:
      case DioExceptionType.connectionError:
        return l.errorNetwork;
      default:
        break;
    }
  }
  return fallback ?? l.errorGeneric;
}

/// 没连上、没办成的原因。服务端答复了的用它的说明；没有答复的（没网、超时、读到一半断了，抛的是系统自己的英文错误）
/// 都是网络的事。401 是续期没成：登录服务没答复的也是网络的事；答复了只是出错、续上了服务端还是不认的，不能让人去查网络
String failureReasonOf(Object error) {
  final l = currentL10n();
  if (error is! DioException || error.response == null) return l.errorNetwork;
  if (error.response!.statusCode != 401) return errorMessageOf(error);
  final extra = error.requestOptions.extra;
  return extra['renewalAnswered'] == true || extra['retried'] == true ? l.errorGeneric : l.errorNetwork;
}

// 点数不够
bool isOutOfCredits(Object error) => error is DioException && error.response?.statusCode == 402;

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

// 登录：账号开了两步验证，缺验证码或验证码不对
bool isMfaRequired(Object error) {
  if (error is! DioException || error.response?.statusCode != 401) return false;
  final data = error.response?.data;
  return data is Map && data['mfaRequired'] == true;
}

// 服务端明确答复「任务已经不存在」：404 并且带 code: task_not_found。
// 不带这个 code 的 404（比如服务端还没有删除接口）不算，否则会把「接口不存在」当成删除成功
bool isTaskNotFound(Object error) {
  if (error is! DioException || error.response?.statusCode != 404) return false;
  final data = error.response?.data;
  return data is Map && data['code'] == 'task_not_found';
}

// 服务端拒绝进入测试账户（已经不在名单里）：403 并且带专门的代码。别的 403（例如插件没安装）不算
bool isTestAccountForbidden(DioException error) {
  final data = error.response?.data;
  return error.response?.statusCode == 403 && data is Map && data['code'] == 'test_account_forbidden';
}
