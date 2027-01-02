import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useLoad } from '../calendar/useLoad';
import { t } from '../i18n';
import { useAction } from './useAction';
import { MarketList } from './types';
import { PluginIcon } from './PluginIcon';

// 每条历史里搜过的字：看完详情退回来还在。只在内存里
const searched = new Map<string, string>(); // 键是 location.key

// 插件市场标签页：搜索框 + 列表 + 审核入口
export function Market() {
  const { data, error, reload } = useLoad<MarketList>('/plugins/market', true);
  const { busy, run } = useAction();
  const { key } = useLocation();
  const [query, setQuery] = useState(() => searched.get(key) ?? '');
  const navigate = useNavigate();

  const q = query.toLowerCase();
  const items = data?.items ?? [];
  const filtered = q
    ? items.filter((p) => p.name.toLowerCase().includes(q) || p.intro.toLowerCase().includes(q) || p.authorName.toLowerCase().includes(q))
    : items;

  const goReview = () => void navigate('/plugin/market-review');

  return (
    <div className="plugins">
      <div style={{ padding: '12px 0 8px' }}>
        <input
          type="search"
          className="mkt-search"
          placeholder={t('marketSearchPlaceholder')}
          value={query}
          onChange={(e) => { searched.set(key, e.target.value); setQuery(e.target.value); }}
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
            <ul className="card group list cardgrid">
              {filtered.map((p) => (
                <li key={p.id}>
                  <Link className="open" to={`/plugins/${encodeURIComponent(p.id)}`}>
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
              <ul className="card group list cardgrid">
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
