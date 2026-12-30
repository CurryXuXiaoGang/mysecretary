// 去支付宝付的是哪一单，留在这个标签页里，按账号分开：没付就按后退回来的，凭它问一次；登录过期去登录再回来，凭它接着问
const PREFIX = 'topup:';

// returned：已经从支付宝跳回来过，要一直问到有结果；没跳回来的，问到第一个确切的回答为止
export type LastOrder = { no: string; returned: boolean };

export function keepOrder(userId: string, order: LastOrder) {
  try {
    sessionStorage.setItem(PREFIX + userId, JSON.stringify(order));
  } catch { /* 存不下：按后退回来时没有提示，点数照样到账 */ }
}
export function keptOrder(userId: string): LastOrder | null {
  try {
    const kept = JSON.parse(sessionStorage.getItem(PREFIX + userId) ?? 'null') as LastOrder | null;
    return typeof kept?.no === 'string' ? kept : null;
  } catch {
    return null;
  }
}
// 只删问完的那一单：问的时候可能又下了一单
export const dropOrder = (userId: string, no: string) => { if (keptOrder(userId)?.no === no) sessionStorage.removeItem(PREFIX + userId); };
// 退出登录时全删
export const dropOrders = () => { for (const k of Object.keys(sessionStorage)) if (k.startsWith(PREFIX)) sessionStorage.removeItem(k); };
