import 'package:mysecretary/models/user.dart';
import 'package:mysecretary/providers/auth_provider.dart';

const testUser = AppUser(
  id: '1',
  nickname: '小明',
  timezone: 'Asia/Shanghai',
  voiceReplyEnabled: true,
  nightSummaryTime: '21:00:00',
  morningGreetingTime: '07:00:00',
  sleepStartTime: '23:00',
  sleepEndTime: '07:00',
  workStartTime: '09:00',
  workEndTime: '18:00',
);

class LoggedInAuth extends AuthNotifier {
  LoggedInAuth({super.onSignedOut}) {
    state = const AuthState(user: testUser);
  }

  @override
  Future<void> updateSettings(Map<String, dynamic> settings) async {}

  @override
  Future<bool> refreshProfile() async => true;
}

AppUser testAccountUser({String id = '1', bool isTest = false, bool canUse = false, String? nickname}) => AppUser(
      id: id,
      nickname: nickname ?? (isTest ? '测试账户' : '小明'),
      timezone: 'Asia/Shanghai',
      voiceReplyEnabled: true,
      nightSummaryTime: '21:00:00',
      morningGreetingTime: '07:00:00',
      sleepStartTime: '23:00',
      sleepEndTime: '07:00',
      workStartTime: '09:00',
      workEndTime: '18:00',
      isTestAccount: isTest,
      canUseTestAccount: canUse,
    );

// 记下切换、切回、清空、退出被调用了几次；switchBackResult 控制切回是否成功
class FakeAccountAuth extends AuthNotifier {
  FakeAccountAuth(AppUser user, {this.switchBackResult = true}) {
    state = AuthState(user: user);
  }

  final bool switchBackResult;
  int switchCalls = 0;
  int backCalls = 0;
  int resetCalls = 0;
  int logoutCalls = 0;

  @override
  Future<bool> switchToTestAccount() async {
    switchCalls++;
    return true;
  }

  @override
  Future<bool> switchBack() async {
    backCalls++;
    return switchBackResult;
  }

  @override
  Future<void> resetTestData() async {
    resetCalls++;
  }

  @override
  Future<bool> refreshProfile() async => true;

  @override
  Future<void> updateSettings(Map<String, dynamic> settings) async {}

  @override
  Future<void> logout() async {
    logoutCalls++;
    state = const AuthState();
  }
}
