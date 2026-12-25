// 在当前标签页去第三方的页面。单独一个文件：jsdom 不能真的跳转，测试里整个换掉。
// 走成了，这一页就没了；返回的 Promise 等到的是「没走成」：加载被停下时浏览器会通知；
// 对方没给内容（204）时没有通知，旧浏览器也没有，只能过一会儿看自己还在不在
export const leave = (url: string) => new Promise<void>((stayed) => {
  window.navigation?.addEventListener('navigateerror', () => stayed(), { once: true });
  setTimeout(stayed, 10_000);
  location.assign(url);
});
