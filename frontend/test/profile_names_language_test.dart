import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'package:mysecretary/models/user.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/language_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/fake_http.dart';

class _Auth extends AuthNotifier {
  _Auth(AppUser user) : super(onSignedOut: () async {}) {
    state = AuthState(user: user);
  }
}

// 模拟服务端：秘书名字没设置过时按请求头的语言给默认名，设置过就原样返回
Object _server(RequestOptions o, {String? custom}) {
  if (o.method != 'GET') return {'success': true};
  final en = o.headers['Accept-Language'] == 'en';
  return {
    'id': '1',
    'nickname': '小明',
    'timezone': 'Asia/Shanghai',
    'language': en ? 'en' : 'zh',
    'assistantName': custom ?? (en ? 'Xiaobai' : '小白'),
    'voiceReplyEnabled': true,
    'nightSummaryTime': '21:00:00',
    'morningGreetingTime': '07:00:00',
    'sleepStartTime': '23:00',
    'sleepEndTime': '07:00',
    'workStartTime': '09:00',
    'workEndTime': '18:00',
  };
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
  });
  tearDown(() => AppLanguage.current = 'zh');

  Future<_Auth> loggedIn({String? custom}) async {
    ApiService().init(httpClientAdapter: FakeHttp()..bodyOf = (o) => _server(o, custom: custom));
    return _Auth(AppUser.fromJson(_server(RequestOptions(path: '/users/me'), custom: custom) as Map<String, dynamic>));
  }

  test('没改过名字：从中文切到英文后，秘书名字变成 Xiaobai', () async {
    final auth = await loggedIn();
    expect(auth.state.user!.assistantName, '小白');
    final language = LanguageNotifier(system: 'zh', syncToServer: (code) => auth.updateSettings({'accountLanguage': code}));

    await language.choose('en');

    expect(auth.state.user!.assistantName, 'Xiaobai');
  });

  test('改过名字：切换语言后名字不变', () async {
    final auth = await loggedIn(custom: '阿福');
    final language = LanguageNotifier(system: 'zh', syncToServer: (code) => auth.updateSettings({'accountLanguage': code}));

    await language.choose('en');

    expect(auth.state.user!.assistantName, '阿福');
  });
}
