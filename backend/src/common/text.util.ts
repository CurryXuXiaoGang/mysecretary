/** 最多留 max 个字符；不把一个 emoji 切成两半——半个 emoji 存不进 jsonb，整条聊天消息都会存失败 */
export function cutText(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, max).replace(/[\uD800-\uDBFF]$/, '');
}
