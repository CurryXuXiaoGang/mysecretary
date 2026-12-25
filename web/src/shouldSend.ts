// 回车算不算发送：Shift+回车是换行，中文组字时的回车是选字（Safari 里只能靠 keyCode 229 认出来）
export const shouldSend = (e: { key: string; shiftKey: boolean; isComposing: boolean; keyCode: number }) =>
  e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229;
