// 把地址换成 App.tsx 里声明的路由模板，编号不出本机
const FIXED = ['/', '/settings', '/billing', '/review', '/feedback', '/about', '/onboarding', '/plugins', '/plugins/new'];

export function pageTemplate(pathname: string): string {
  const path = pathname.replace(/(.)\/+$/, '$1');
  if (FIXED.includes(path)) return path;
  const withId = /^\/(task|plugins|plugin|ask)\/[^/]+$|^\/(plugins)\/[^/]+(\/edit)$/.exec(path);
  return withId ? `/${withId[1] ?? withId[2]}/:id${withId[3] ?? ''}` : '/';
}
