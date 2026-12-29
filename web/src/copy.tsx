import { useEffect, useRef, useState } from 'react';
import { record } from './analytics/usage';
import { Key, t } from './i18n';

// 复制按钮：结果显示在按钮旁约 1.5 秒。平时是否隐藏由样式决定（.copyable 悬停时显示），always 一直显示
// what 只说复制的是哪类文字，给使用统计用
type Props = { text: string; what: 'message' | 'card' | 'note' | 'email'; always?: boolean };
export function CopyButton({ text, what, always }: Props) {
  const [result, setResult] = useState<Key | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    let next: Key = 'copied';
    try {
      await navigator.clipboard.writeText(text);
      record('text_copied', { what });
    } catch { // 被拒绝，或浏览器没有剪贴板接口
      next = 'copyFailed';
    }
    clearTimeout(timer.current);
    setResult(next);
    timer.current = setTimeout(() => setResult(null), 1500);
  };
  return (
    <span className={`copybox${result ? ' on' : ''}${always ? ' always' : ''}`}>
      <span role="status">{result && t(result)}</span>
      <button type="button" className="copy" onClick={() => void copy()}>{t('copy')}</button>
    </span>
  );
}
