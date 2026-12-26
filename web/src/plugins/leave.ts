// 在当前标签页去第三方的页面。单独一个文件：jsdom 不能真的跳转，测试里整个换掉。
// 走成了，这一页就没了，等不到结果。等到的都是没走成：stopped 是浏览器通知加载被停下了；
// unknown 是 10 秒后自己还在，也没有通知：可能还在加载，可能对方没给内容（204），旧浏览器被停下也不会通知
export const leave = (url: string) => new Promise<'stopped' | 'unknown'>((result) => {
  location.assign(url);
  // 要在 assign 之后听：上一次没走完时，浏览器取消它的通知就在 assign 里面发，不能算成这一次被停下
  window.navigation?.addEventListener('navigateerror', () => result('stopped'), { once: true });
  setTimeout(() => result('unknown'), 10_000);
});
