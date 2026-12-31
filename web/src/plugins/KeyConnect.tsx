import { ReactNode, useState } from 'react';
import { t } from '../i18n';
import { KeyGuide } from './types';
import { isUrl } from './url';

// 填密钥连接。密钥只放在这个组件的内存里：不写进浏览器存储、地址、统计和错误上报
export function KeyConnect({ service, guide, busy, problem, onSubmit }: {
  service: string; guide: KeyGuide; busy: boolean; problem: ReactNode; onSubmit: (key: string, saved: () => void) => void;
}) {
  const [key, setKey] = useState('');
  // type="password" 会让浏览器问要不要存密码、把存着的登录密码填进来：能用样式遮字的就不用它
  const masked = typeof CSS !== 'undefined' && !!CSS.supports?.('-webkit-text-security', 'disc');
  return (
    <form className="keyconnect" onSubmit={(e) => { e.preventDefault(); if (key.trim()) onSubmit(key.trim(), () => setKey('')); }}>
      <h3>{t('pluginKeyHowTo')}</h3>
      <ol>{guide.steps.map((step, i) => <li key={i}>{step}</li>)}</ol>
      {isUrl(guide.url, 'https:') && <a href={guide.url} target="_blank" rel="noreferrer">{t('pluginKeyOpenPage', { service })}</a>}
      <label className="field">
        <span className="weak">{guide.label}</span>
        <input {...(masked ? { type: 'text', className: 'masked', autoComplete: 'off' } : { type: 'password', autoComplete: 'new-password' })}
          spellCheck={false} autoCapitalize="off" autoCorrect="off" value={key} onChange={(e) => setKey(e.target.value)} />
      </label>
      {problem}
      <p className="weak">{t('pluginKeyHint')}</p>
      <button className="primary" disabled={busy || !key.trim()}>{t('pluginConnect', { service })}</button>
    </form>
  );
}
