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
  Future<void> refreshProfile() async {}
}
