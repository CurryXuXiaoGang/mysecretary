// 在当前标签页去第三方的页面。单独一个文件：jsdom 不能真的跳转，测试里整个换掉
export const leave = (url: string) => location.assign(url);
