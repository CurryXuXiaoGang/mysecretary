// 只有触屏的设备：键盘按不出 Shift 加回车，浏览器也不让网页直接弹通知
export const touchOnly = () => matchMedia('(hover: none) and (pointer: coarse)').matches;
