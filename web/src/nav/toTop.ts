// 回到最上面，连导航两行一起露出来。滚的不一定是整页：测试账户里是横条下面那一层
export const toTop = (page: Element | null) => { (page?.closest('.shell') ?? page)?.firstElementChild?.scrollIntoView?.(); };
