import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/copy_hint.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('从没提示过：该提示', () async {
    SharedPreferences.setMockInitialValues({});
    expect(await shouldShowCopyHint(), isTrue);
  });

  test('记为已提示之后：不该再提示', () async {
    SharedPreferences.setMockInitialValues({});
    await markCopyHintDone();
    expect(await shouldShowCopyHint(), isFalse);
  });

  test('标记已经是真（之前提示过或用过长按复制）：不该提示', () async {
    SharedPreferences.setMockInitialValues({copyHintDoneKey: true});
    expect(await shouldShowCopyHint(), isFalse);
  });

  test('读标记抛错：宁可不提示', () async {
    expect(await shouldShowCopyHint(prefs: () async => throw Exception('读不出来')), isFalse);
  });

  test('写标记抛错：不往外抛，不影响复制', () async {
    await markCopyHintDone(prefs: () async => throw Exception('写不进去'));
  });
}
