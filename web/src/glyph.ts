// 图标上的字：一个汉字，或一到两个字母、数字，和界面语言无关。后端 plugins/glyph.ts 同一套规则
export const GLYPH_RE = /^(?:[\u4e00-\u9fff]|[A-Z0-9]{1,2})$/;

/** 打进来的东西整理成图标字：有汉字留最后一个，否则留前两个字母数字、转大写 */
export const cleanGlyph = (raw: string) =>
  raw.match(/[\u4e00-\u9fff]/g)?.pop() ?? raw.replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase();
