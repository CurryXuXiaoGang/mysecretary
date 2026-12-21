enum ProfileNameProblem { empty, tooLong, badChars }

// 与后端 backend/src/users/profile-name.ts 同一套规则：去首尾空白，1–20 个字符（按码点），
// 不含控制字符和行/段分隔符。昵称和秘书名字共用。
class ProfileName {
  ProfileName._();

  static const maxLength = 20;
  static final _forbidden = RegExp(r'[\u0000-\u001F\u007F-\u009F\u2028\u2029]');

  static String normalize(String raw) => raw.trim();

  static ProfileNameProblem? problem(String raw) {
    final name = normalize(raw);
    if (name.isEmpty) return ProfileNameProblem.empty;
    if (_forbidden.hasMatch(name)) return ProfileNameProblem.badChars;
    if (name.runes.length > maxLength) return ProfileNameProblem.tooLong;
    return null;
  }
}
