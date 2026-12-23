import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/user.dart';

void main() {
  test('缺省：两个标记都是 false', () {
    final u = AppUser.fromJson({'id': '1'});
    expect(u.isTestAccount, isFalse);
    expect(u.canUseTestAccount, isFalse);
  });

  test('服务端给了就照用', () {
    final u = AppUser.fromJson({'id': '1', 'isTestAccount': true, 'canUseTestAccount': false});
    expect(u.isTestAccount, isTrue);
    final owner = AppUser.fromJson({'id': '2', 'isTestAccount': false, 'canUseTestAccount': true});
    expect(owner.canUseTestAccount, isTrue);
  });

  test('copyWith 保留两个标记', () {
    final u = AppUser.fromJson({'id': '1', 'isTestAccount': true, 'canUseTestAccount': true});
    final copy = u.copyWith(nickname: '新名字');
    expect(copy.nickname, '新名字');
    expect(copy.isTestAccount, isTrue);
    expect(copy.canUseTestAccount, isTrue);
  });
}
