import 'package:shared_preferences/shared_preferences.dart';

class ReminderPreference {
  const ReminderPreference();

  static const key = 'task_reminder_enabled';

  Future<bool> isEnabled() async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getBool(key) ?? false;
  }

  Future<void> setEnabled(bool value) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(key, value);
  }
}
