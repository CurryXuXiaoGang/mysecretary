// 输入框里的内容。spoken：里面有说出来的，发出去时标成语音输入；改过几个字也算，清空就不算了
export type Draft = { text: string; spoken: boolean };
export type DraftState = [Draft, (draft: Draft) => void];
export const NOTHING: Draft = { text: '', spoken: false };
