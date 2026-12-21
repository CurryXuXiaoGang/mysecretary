import '../../l10n/app_localizations.dart';
import '../../models/user.dart';

// 聊天页顶部显示的名字：秘书当前的名字；服务端没返回（旧后端）时退回 App 名
String assistantTitle(AppUser? user, AppLocalizations l) {
  final name = user?.assistantName ?? '';
  return name.isEmpty ? l.appName : name;
}
