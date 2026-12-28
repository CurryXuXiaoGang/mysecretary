import 'package:shared_preferences/shared_preferences.dart';

class ReminderPreference {
  const ReminderPreference();

  static const key = 'task_reminder_enabled';
  static const _pluginsOffKey = 'plugin_reminder_off';

  Future<bool> isEnabled() async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getBool(key) ?? false;
  }

  Future<void> setEnabled(bool value) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(key, value);
  }

  /// 在这台手机上关掉了提醒的插件
  Future<Set<String>> pluginsOff() async =>
      (await SharedPreferences.getInstance()).getStringList(_pluginsOffKey)?.toSet() ?? {};

  Future<void> setPluginOn(String pluginId, bool on) async {
    final off = await pluginsOff();
    on ? off.remove(pluginId) : off.add(pluginId);
    await (await SharedPreferences.getInstance()).setStringList(_pluginsOffKey, off.toList());
  }
}
