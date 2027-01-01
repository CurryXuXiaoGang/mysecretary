// 用户给自己插件填的图标字：一个汉字，或一到两个字母、数字；和界面语言无关
const USER_GLYPH_RE = /^(?:[一-鿿]|[A-Z0-9]{1,2})$/;

/** 小写变大写；不合格返回 null */
export function userGlyph(raw: string): string | null {
  const glyph = raw.replace(/[a-z]/g, (c) => c.toUpperCase());
  return USER_GLYPH_RE.test(glyph) ? glyph : null;
}
