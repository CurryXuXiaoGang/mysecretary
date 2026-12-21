import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/profile_name.dart';

void main() {
  group('ProfileName.problem', () {
    test('合格的名字没有问题', () {
      expect(ProfileName.problem('小明'), isNull);
      expect(ProfileName.problem('  小明 '), isNull);
      expect(ProfileName.problem('小 明'), isNull);
      expect(ProfileName.problem('x' * 20), isNull);
      expect(ProfileName.problem('\u{1F600}' * 20), isNull);
    });

    test('空的或只有空白', () {
      expect(ProfileName.problem(''), ProfileNameProblem.empty);
      expect(ProfileName.problem('   '), ProfileNameProblem.empty);
    });

    test('超过 20 个字符（按码点，表情算 1 个）', () {
      expect(ProfileName.problem('x' * 21), ProfileNameProblem.tooLong);
      expect(ProfileName.problem('\u{1F600}' * 21), ProfileNameProblem.tooLong);
    });

    test('含换行、制表符、行/段分隔符', () {
      expect(ProfileName.problem('阿\n福'), ProfileNameProblem.badChars);
      expect(ProfileName.problem('阿\t福'), ProfileNameProblem.badChars);
      expect(ProfileName.problem('a\u2028b'), ProfileNameProblem.badChars);
      expect(ProfileName.problem('a\u2029b'), ProfileNameProblem.badChars);
    });
  });

  test('normalize 只去首尾空白', () {
    expect(ProfileName.normalize('  小 明 '), '小 明');
  });
}
