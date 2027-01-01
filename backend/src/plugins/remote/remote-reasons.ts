// 插件包哪里不合格，给用户看的话；接口和插件市场共用
import { currentLanguage } from '../../i18n/language-context';

export const remoteReason = (key: string): string => {
  const zh = currentLanguage() === 'zh';
  const texts: Record<string, [string, string]> = {
    url: ['地址要用 https 开头的公网地址', 'Use a public https address'],
    query: ['地址里不要带问号后面的部分。密钥请挪到密钥框，密钥方式选「写在网址里」', 'Leave out everything after “?”. Put the key in the key box and choose “In the address”.'],
    pathkey: ['地址路径里有一段像密钥，会被明文保存、上架后别人也能用，暂时不能接这种地址', "Part of the address looks like a key. It would be stored in plain text and shared if published, so this address can't be used yet."],
    mark: ['对方标明会改数据的功能，不能标成只是查', "A tool the service marks as changing data can't be marked read only"],
    param: ['参数名只能是字母、数字、下划线、点和横线', 'The parameter name may only use letters, numbers, _ . -'],
    name: ['名字要 1 到 12 个字', 'The name needs 1 to 12 characters'],
    glyph: ['图标上的字：填一个汉字，或一到两个字母', 'Icon: one Chinese character, or one or two letters'],
    color: ['请选一个颜色', 'Pick a colour'],
    tools: ['请选 1 到 5 个功能；对方可能改过了，重新列一次', 'Pick 1 to 5 tools; list them again if the service changed'],
    header: ['请求头名字不能用', "That header name can't be used"],
    key: ['请填密钥，不能有换行或中文', 'Enter the key (no line breaks or non-ASCII characters)'],
    message: ['写一句话再试', 'Write a sentence to try'],
    limit: ['最多接 10 个外部服务', 'You can connect at most 10 external services'],
  };
  const [zhText, enText] = texts[key] ?? ['填的内容不对', 'Something in the form is wrong'];
  return zh ? zhText : enText;
};
