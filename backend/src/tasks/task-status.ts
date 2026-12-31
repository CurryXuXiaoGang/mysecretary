// 工具结果和撤销说明里给模型看的状态
const STATUS_TEXT: Record<number, string> = { 2: '已完成', 3: '已取消', 4: '没做到' };
export const taskStatusText = (status: number): string => STATUS_TEXT[status] ?? '未完成';
