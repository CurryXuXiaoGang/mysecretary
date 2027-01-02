// 在真浏览器里量左右留白（jsdom 没有排版，单元测试量不了）。
// 直接运行：PLAYWRIGHT=<playwright-core 的路径> node check-gutter.mjs <网页地址> <页面路径…>
// 页面要先能打开（登录好的后端或假接口）。走查脚本要在某个状态下量时，直接用 offences()。
export const WIDTHS = [320, 390, 640, 744, 900, 1024, 1440];

// 在页面里跑：返回不合格的说明，空数组是合格
export function inPage() {
  const gutter = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--gutter'));
  const width = document.documentElement.clientWidth;
  const shown = (el) => {
    for (let e = el; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0' || e.matches('.unseen,.toasts,.steps,dialog')) return false;
    }
    return true;
  };
  // 内容：看得见的字，和有边框、底色的块（卡片、输入框、按钮、气泡、图）。整行的底色和分隔线不算
  const items = [];
  const add = (rect, el) => { if (rect.width > 0.5 && rect.height > 0.5 && shown(el)) items.push({ left: rect.left, right: rect.right, el }); };
  for (const root of document.querySelectorAll('.view, .banner')) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node; (node = walker.nextNode());) {
      if (!node.textContent.trim() || node.parentElement.closest('select,option,textarea,svg')) continue;
      // 只量有字的几段：换行处悬挂着的空格看不见
      for (const part of node.textContent.matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(node, part.index);
        range.setEnd(node, part.index + part[0].length);
        for (const r of range.getClientRects()) add(r, node.parentElement);
      }
    }
    for (const el of root.querySelectorAll('input,textarea,select,img,svg,button,.card,.notice,.bubble,.meter,.inside,.picon,.tag')) {
      const s = getComputedStyle(el);
      const boxed = !el.matches('button') || parseFloat(s.borderLeftWidth) > 0 || !/rgba\(.*, 0\)|transparent/.test(s.backgroundColor);
      if (boxed && !el.closest('svg svg')) add(el.getBoundingClientRect(), el);
    }
  }
  const name = (x) => `${x.el.tagName.toLowerCase()}.${String(x.el.className.baseVal ?? x.el.className).split(' ')[0]}「${x.el.textContent.trim().slice(0, 12)}」`;
  const out = [];
  if (!items.length) return ['没量到内容'];
  const leftmost = items.reduce((a, b) => (b.left < a.left ? b : a));
  const rightmost = items.reduce((a, b) => (b.right > a.right ? b : a));
  if (leftmost.left < gutter - 0.5) out.push(`左边只有 ${leftmost.left.toFixed(0)}，应至少 ${gutter}：${name(leftmost)}`);
  if (width - rightmost.right < gutter - 0.5) out.push(`右边只有 ${(width - rightmost.right).toFixed(0)}，应至少 ${gutter}：${name(rightmost)}`);

  const title = items.filter((x) => x.el.closest('.page > .bar')).sort((a, b) => a.left - b.left)[0];
  const body = items.filter((x) => x.el.closest('.page') && !x.el.closest('.page > .bar'));
  const first = body.length ? body.reduce((a, b) => (b.left < a.left ? b : a)) : null;
  if (title && first && Math.abs(title.left - first.left) > 1) out.push(`标题在 ${title.left.toFixed(0)}，内容在 ${first.left.toFixed(0)}：${name(first)}`);
  // 撑开的页面和导航栏对齐
  const nav = document.querySelector('.appnav .wrap');
  if (nav && document.querySelector('.page.wide') && first) {
    const edge = nav.getBoundingClientRect().left + parseFloat(getComputedStyle(nav).paddingLeft);
    const left = title ? title.left : first.left;
    if (Math.abs(left - edge) > 1) out.push(`导航栏在 ${edge.toFixed(0)}，页面内容在 ${left.toFixed(0)}`);
  }
  return out;
}

// 当前打开的页面逐个宽度量一遍。each(width) 可以顺手截图
export async function offences(page, label, each) {
  const size = page.viewportSize();
  const out = [];
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: width >= 900 ? 900 : 844 });
    await page.waitForTimeout(200);
    for (const line of await page.evaluate(inPage)) out.push(`${label} @${width}：${line}`);
    await each?.(width);
  }
  await page.setViewportSize(size);
  return out;
}

if (process.argv[1]?.endsWith('check-gutter.mjs')) {
  const [origin, ...paths] = process.argv.slice(2);
  const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const out = [];
  for (const path of paths) {
    await page.context().addCookies([{ name: 'onboarding', value: path === '/onboarding' ? '1' : '0', url: origin }]);
    await page.goto(origin + path);
    await page.waitForLoadState('networkidle');
    out.push(...await offences(page, path));
  }
  await browser.close();
  console.log(out.join('\n') || `合格：${paths.length} 页 × ${WIDTHS.length} 种宽度`);
  process.exit(out.length ? 1 : 0);
}
