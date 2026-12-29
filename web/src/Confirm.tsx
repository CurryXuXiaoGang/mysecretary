import { Dialog } from './Dialog';
import { t } from './i18n';

type Props = { title: string; body: string; note?: string; action: string; danger?: boolean; onClose: () => void; onConfirm: () => void };
export function Confirm(p: Props) {
  return (
    <Dialog title={p.title} onClose={p.onClose}>
      <p>{p.body}</p>
      {p.note && <p className="weak">{p.note}</p>}
      <div className="actions">
        <button onClick={p.onClose} autoFocus>{t('cancel')}</button>
        <button className={p.danger ? 'error' : undefined} onClick={p.onConfirm}>{p.action}</button>
      </div>
    </Dialog>
  );
}
