import { FormEvent, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api';
import { Key, t } from '../i18n';
import { PageHeader, useBack } from './PageHeader';

const categories: [string, Key][] = [['bug', 'categoryBug'], ['idea', 'categoryIdea'], ['other', 'categoryOther']];
const MAX = 2000;

export function Feedback({ onSent }: { onSent: () => void }) {
  const [content, setContent] = useState('');
  const [category, setCategory] = useState('bug');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const back = useBack();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const text = content.trim();
    if (!text || busy) return;
    setBusy(true);
    setError('');
    try {
      // 不带 platform：接口只认 android 和 ios
      await api('/feedback', 'POST', { content: text, category });
    } catch (err) {
      setBusy(false);
      // 服务端内部错误的原文对用户没有意义
      setError((err as ApiError).status >= 500 ? t('feedbackFailed') : (err as ApiError).message);
      return;
    }
    if (!mounted.current) return; // 用户已经自己离开了
    onSent();
    back();
  };

  return (
    <div className="page">
      <PageHeader title={t('feedback')} parent="settingsTitle" />
      <form className="form" onSubmit={submit}>
        <p className="weak">{t('feedbackBody')}</p>
        <textarea rows={8} maxLength={MAX} autoFocus aria-label={t('feedbackHint')} placeholder={t('feedbackHint')}
          value={content} disabled={busy} onChange={(e) => setContent(e.target.value)} />
        <div className="weak count">{content.length}/{MAX}</div>
        <label className="card row between">
          <span>{t('category')}</span>
          <select value={category} disabled={busy} onChange={(e) => setCategory(e.target.value)}>
            {categories.map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
          </select>
        </label>
        <p className="error" role="alert">{error}</p>
        {/* 公开提示必须和提交按钮一起可见 */}
        <div className="submit">
          <p className="weak">{t('feedbackNotice')}</p>
          <button className="primary" disabled={busy || !content.trim()}>{t('submit')}</button>
        </div>
      </form>
    </div>
  );
}
