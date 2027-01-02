// 解析得了、协议也在允许范围里才算：javascript:、data: 和格式不对的地址都不能拿去打开
export function isUrl(url: string, ...protocols: string[]) {
  try {
    return protocols.includes(new URL(url).protocol);
  } catch {
    return false;
  }
}

// 只打开飞书自己的页面：https，主机名是 feishu.cn 或它的子域名。别的返回 null，不给打开也不画二维码
export function feishuLink(url: string | null): string | null {
  if (!url || !isUrl(url, 'https:')) return null;
  const { hostname, href } = new URL(url);
  return hostname === 'feishu.cn' || hostname.endsWith('.feishu.cn') ? href : null;
}
