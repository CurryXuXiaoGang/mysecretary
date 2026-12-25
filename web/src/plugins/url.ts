// 解析得了、协议也在允许范围里才算：javascript:、data: 和格式不对的地址都不能拿去打开
export function isUrl(url: string, ...protocols: string[]) {
  try {
    return protocols.includes(new URL(url).protocol);
  } catch {
    return false;
  }
}
