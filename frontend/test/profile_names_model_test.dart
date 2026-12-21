import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/user.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'support/fake_http.dart';

const _json = {
  'id': '1',
  'nickname': '小明',
  'timezone': 'Asia/Shanghai',
  'voiceReplyEnabled': true,
  'nightSummaryTime': '21:00:00',
  'morningGreetingTime': '07:00:00',
  'sleepStartTime': '23:00',
  'sleepEndTime': '07:00',
  'workStartTime': '09:00',
  'workEndTime': '18:00',
};

class _Auth extends AuthNotifier {
  _Auth(AppUser user) : super(onSignedOut: () async {}) {
    state = AuthState(user: user);
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('解析 assistantName；服务端没返回（旧后端）时为空字符串', () {
    expect(AppUser.fromJson({..._json, 'assistantName': '阿福'}).assistantName, '阿福');
    expect(AppUser.fromJson(_json).assistantName, '');
  });

  test('copyWith 能改昵称和秘书名字，其余不变', () {
    final user = AppUser.fromJson({..._json, 'assistantName': '小白'});
    final changed = user.copyWith(nickname: '小红', assistantName: '阿福');
    expect(changed.nickname, '小红');
    expect(changed.assistantName, '阿福');
    expect(changed.timezone, user.timezone);
    expect(user.copyWith(voiceReplyEnabled: false).nickname, '小明');
    expect(user.copyWith(voiceReplyEnabled: false).assistantName, '小白');
  });

  test('updateSettings 预填用户时不丢 assistantName（即使随后刷新失败）', () async {
    FlutterSecureStorage.setMockInitialValues({});
    final http = FakeHttp()..statusOf = (o) => o.method == 'GET' ? 500 : 200;
    ApiService().init(httpClientAdapter: http);
    final auth = _Auth(AppUser.fromJson({..._json, 'assistantName': '阿福'}));

    await expectLater(auth.updateSettings({'nickname': '小红'}), throwsA(anything));

    expect(auth.state.user!.nickname, '小红');
    expect(auth.state.user!.assistantName, '阿福');
  });
}
