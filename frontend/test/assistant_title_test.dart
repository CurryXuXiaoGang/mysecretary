import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/user.dart';
import 'package:mysecretary/pages/chat/assistant_title.dart';
import 'support/l10n_host.dart';

AppUser _user(String assistantName) => AppUser(
      id: '1',
      assistantName: assistantName,
      timezone: 'Asia/Shanghai',
      voiceReplyEnabled: true,
      nightSummaryTime: '21:00:00',
      morningGreetingTime: '07:00:00',
      sleepStartTime: '23:00',
      sleepEndTime: '07:00',
      workStartTime: '09:00',
      workEndTime: '18:00',
    );

void main() {
  test('默认显示服务端返回的名字', () {
    expect(assistantTitle(_user('小白'), zhL10n), '小白');
    expect(assistantTitle(_user('Xiaobai'), enL10n), 'Xiaobai');
  });

  test('改名后显示新名字', () {
    expect(assistantTitle(_user('阿福'), zhL10n), '阿福');
  });

  test('服务端没返回名字（旧后端）或没有用户时退回 App 名', () {
    expect(assistantTitle(_user(''), zhL10n), zhL10n.appName);
    expect(assistantTitle(null, enL10n), enL10n.appName);
  });
}
