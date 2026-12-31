import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLoad } from '../calendar/useLoad';
import { t } from '../i18n';
import { useAction } from './useAction';
import { MarketList } from './types';
import { PluginIcon } from './PluginIcon';

// 插件市场标签页：搜索框 + 列表 + 审核入口
export function Market({ navState }: { navState?: unknown }) {
  const { data, error, reload } = useLoad<MarketList>('/plugins/market');
  const { busy, run } = useAction();
  const [query, setQuery] = useState('');
  const navigate = useNavigate();

  const q = query.toLowerCase();
  const items = data?.items ?? [];
  const filtered = q
    ? items.filter((p) => p.name.toLowerCase().includes(q) || p.intro.toLowerCase().includes(q) || p.authorName.toLowerCase().includes(q))
    : items;

  const goReview = () => void navigate('/plugin/market-review', { state: navState });

  return (
    <div className="plugins">
      <div style={{ padding: '0 0 8px' }}>
        <input
          type="search"
          className="mkt-search"
          placeholder={t('marketSearchPlaceholder')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {error && <p className="error">{error} <button disabled={busy} onClick={() => void run(() => reload())}>{t('retry')}</button></p>}
      {!data && !error && <p className="weak">{t('loading')}</p>}
      {data && (
        <>
          {filtered.length === 0 && (
            <p className="weak">{q ? t('marketNoMatches') : t('marketEmpty')}</p>
          )}
          {filtered.length > 0 && (
            <ul className="card group list">
              {filtered.map((p, i) => (
                <li key={p.id}>
                  {i > 0 && <div style={{ height: 1, margin: '0 16px 0 60px', background: 'var(--border)' }} />}
                  <Link className="open" to={`/plugins/${encodeURIComponent(p.id)}`} state={navState}>
                    <PluginIcon icon={p.icon} />
                    <span className="grow">
                      <b>{p.name}</b>
                      <span className="intro">{p.intro}</span>
                      <span className="intro">{t('marketAuthor', { name: p.authorName })}</span>
                    </span>
                    {p.installed && <span className="weak" style={{ fontSize: 13 }}>{t('marketInstalled')}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {data.canReview && (
            <div style={{ marginTop: 8 }}>
              <ul className="card group list">
                <li>
                  <button className="open" aria-label={t('marketReview')} onClick={goReview} style={{ width: '100%' }}>
                    <span className="picon" aria-hidden style={{ width: 36, height: 36, fontSize: 18, color: 'var(--primary)', backgroundColor: 'var(--primary-soft)' }}>审</span>
                    <span className="grow">
                      <b>{t('marketReview')}</b>
                      <span className="intro">{t('marketReviewSub', { pending: data.pending, reports: data.reports })}</span>
                    </span>
                    <span className="weak" aria-hidden>›</span>
                  </button>
                </li>
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}
