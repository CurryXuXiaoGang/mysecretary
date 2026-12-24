import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { t, useLang } from '../i18n';
import { agreeTerms } from '../session';
import { AgreementLinks } from './AgreementLinks';

// 深色下覆盖协议自带的浅色样式，对照 App 协议页的行为。iframe 里读不到页面的 CSS 变量，只能写死颜色
const DARK = '<style>@media (prefers-color-scheme:dark){:root{color-scheme:dark}body{background:#0F1011;color:#F7F8F8}h2,td,th{border-color:#34343A}}</style>';

export function Legal({ type }: { type: 'terms' | 'privacy' }) {
  const lang = useLang();
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const title = t(type === 'terms' ? 'termsTitle' : 'privacyTitle');
  useEffect(() => {
    let stale = false;
    api<{ html: string }>(`/legal/${type}`).then(
      (d) => { if (!stale) { setError(''); setHtml(d.html); } },
      (e: Error) => { if (!stale) setError(e.message); },
    );
    return () => { stale = true; };
  }, [type, lang, attempt]);
  return (
    <div style={{ maxWidth: 820, margin: '0 auto', padding: 16 }}>
      <div className="row" style={{ marginBottom: 12 }}>
        <Link to="/" aria-label={t('back')}>‹</Link>
        <h2>{title}</h2>
      </div>
      {error && <p className="error">{error} <button onClick={() => { setError(''); setAttempt(attempt + 1); }}>{t('retry')}</button></p>}
      {/* sandbox 不给任何权限：协议里的脚本不会执行 */}
      {html !== null && <iframe className="legal" title={title} sandbox="" srcDoc={html + DARK} />}
    </div>
  );
}

export function Reconfirm({ userId, version, onDone }: { userId: string; version: string; onDone: () => void }) {
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState('');
  return (
    <div className="auth">
      <h2>{t('reconfirmTitle')}</h2>
      <p>{t('reconfirmBody')}</p>
      <p><AgreementLinks /></p>
      <label>
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        {t('agreePrefix')}<AgreementLinks />
      </label>
      <button className="primary" disabled={!agreed}
        onClick={() => void agreeTerms(userId, version).then(onDone, (e: Error) => setError(e.message))}>{t('reconfirmSubmit')}</button>
      <p className="error" role="alert">{error}</p>
    </div>
  );
}
