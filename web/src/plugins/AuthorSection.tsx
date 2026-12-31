import { useState } from 'react';
import { api } from '../api';
import { Confirm } from '../Confirm';
import { Dialog } from '../Dialog';
import { t } from '../i18n';
import { MineMarketStatus } from './types';
import { useAction } from './useAction';

type Props = {
  pluginId: string;
  status: MineMarketStatus | undefined;
  reload: () => Promise<void>;
};

// 「申请上架」「提交新版本」共用的输入对话框
function SubmitDialog({ initial, onClose, onSubmit }: { initial: string | null; onClose: () => void; onSubmit: (name: string) => Promise<void> }) {
  const [name, setName] = useState(initial ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const disabled = !name.trim();
  const submit = async () => {
    if (disabled) return;
    setBusy(true);
    setError('');
    try {
      await onSubmit(name.trim());
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog title={t('marketSectionTitle')} onClose={onClose}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, margin: '12px 0' }}>
        <label>
          <span style={{ display: 'block', marginBottom: 4, fontSize: 13, color: 'var(--text2)' }}>{t('marketAuthorNameLabel')}</span>
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} style={{ width: '100%' }} />
        </label>
        <p style={{ margin: 0, fontSize: 13, color: 'var(--text2)' }}>{t('marketSubmitHint')}</p>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button onClick={onClose}>{t('cancel')}</button>
        <button className="primary" disabled={disabled || busy} onClick={() => void submit()}>{t('marketSubmitBtn')}</button>
      </div>
    </Dialog>
  );
}

type DialogMode = 'submit' | 'unlist' | null;

// 作者的「插件市场」管理区，显示在自建插件的详情页
export function AuthorSection({ pluginId, status, reload }: Props) {
  const [dialog, setDialog] = useState<DialogMode>(null);
  const { busy, run } = useAction();

  if (!status) return null;

  const { state, pending, rejectReason, blockReason, authorName } = status;

  // 状态文字
  let stateText: string;
  if (pending) {
    stateText = state === 'listed' ? t('marketStateListedReview') : t('marketStateReview');
  } else if (state === 'none') {
    stateText = t('marketStateNone');
  } else if (state === 'listed') {
    stateText = t('marketStateListed');
  } else if (state === 'delisted') {
    stateText = t('marketStateDelisted');
  } else {
    stateText = t('marketStateBlocked', { reason: blockReason ?? '' });
  }

  const withdraw = () => void run(async (live) => {
    await api(`/plugins/market/mine/${encodeURIComponent(pluginId)}/submission`, 'DELETE');
    if (live()) await reload();
  });

  const submitToMarket = async (name: string) => {
    await api(`/plugins/market/mine/${encodeURIComponent(pluginId)}/submission`, 'PUT', { authorName: name });
    await reload();
  };

  const unlist = () => void run(async (live) => {
    await api(`/plugins/market/mine/${encodeURIComponent(pluginId)}/listing`, 'DELETE');
    if (live()) await reload();
  });

  const showUnlist = state === 'listed';

  return (
    <div className="card" style={{ margin: '16px 0' }}>
      <div style={{ padding: '12px 0 4px', fontWeight: 600, fontSize: 15 }}>{t('marketSectionTitle')}</div>
      <p style={{ margin: '4px 0', fontSize: 15 }}>{stateText}</p>
      {rejectReason && <p style={{ margin: '4px 0', fontSize: 13, color: 'var(--text2)' }}>{t('marketRejectReason', { reason: rejectReason })}</p>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
        {pending && (
          <button disabled={busy} onClick={withdraw}>{t('marketWithdraw')}</button>
        )}
        {!pending && (state === 'none' || state === 'delisted' || state === 'blocked') && (
          <button disabled={busy} onClick={() => setDialog('submit')}>{t('marketSubmit')}</button>
        )}
        {!pending && state === 'listed' && (
          <button disabled={busy} onClick={() => setDialog('submit')}>{t('marketNewVersion')}</button>
        )}
        {showUnlist && (
          <button disabled={busy} onClick={() => setDialog('unlist')}>{t('marketUnlist')}</button>
        )}
      </div>

      {dialog === 'submit' && (
        <SubmitDialog
          initial={authorName}
          onClose={() => setDialog(null)}
          onSubmit={submitToMarket}
        />
      )}
      {dialog === 'unlist' && (
        <Confirm
          title={t('marketSectionTitle')}
          body={t('marketUnlistConfirm')}
          action={t('marketUnlist')}
          onClose={() => setDialog(null)}
          onConfirm={() => { setDialog(null); unlist(); }}
        />
      )}
    </div>
  );
}
