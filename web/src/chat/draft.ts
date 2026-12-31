// 输入框里的内容。spoken：里面有说出来的，发出去时标成语音输入；改过几个字也算，清空就不算了
// fresh：别的页面刚写进来的，主页和输入框看到以后就去掉
export type Draft = { text: string; spoken: boolean; fresh?: boolean };
export type DraftState = [Draft, (draft: Draft) => void];
export const NOTHING: Draft = { text: '', spoken: false };
/** 接上一句：写到一半的字留着，这句另起一行；已经有一行就是这句的不再加 */
export function withLine({ text, spoken }: Draft, line: string): Draft {
  const written = text.trimEnd();
  return { text: written.split('\n').includes(line) ? written : [written, line].filter(Boolean).join('\n'), spoken, fresh: true };
}
