import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api, ApiError } from '../api';
import { useLoad } from '../calendar/useLoad';
import { t } from '../i18n';
import { toTop } from '../nav/toTop';
import { Blocks } from '../plugins/Blocks';
import { splitAt } from '../plugins/layout';
import { PluginAction, PluginPageSpec } from '../plugins/types';
import { useAction } from '../plugins/useAction';
import { PageHeader } from './PageHeader';

function Page({ id }: { id: string }) {
  const detail = `/plugins/${encodeURIComponent(id)}`; // 详情页的地址，接口也以它开头
  const { data, error, status, reload } = useLoad<PluginPageSpec>(`${detail}/page`);
  const { busy, run } = useAction();
  // 动作给的新页面。每收到一份 n 加一，内容一样也算：从头画，输入框清空
  const [latest, setLatest] = useState<{ n: number; page?: PluginPageSpec }>({ n: 0 });
  const [toast, setToast] = useState<{ text: string } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const asked = useRef(false); // 上一份新页面在问用户一件事
  const navigate = useNavigate();
  const { state } = useLocation(); // 列表是从哪个入口进来的，带着走
  const page = latest.page ?? data;
  const split = page ? splitAt(page.blocks) : 0; // 宽屏分两栏时右边从第几块起
  // 没有列表的页面（长文字、说明、空状态）撑开了不好读，还放中间
  const wide = !page || split > 0 || page.blocks.some((x) => x.type === 'card_list');

  useLayoutEffect(() => {
    // 平时滚动的是窗口，测试模式下是横条下面那一层。让要看的那个露出来，两种都管用
    if (!latest.n) return;
    const question = root.current?.querySelector('.question');
    // 在问用户一件事（要不要删这条记录）：就在刚点的那条下面，让整组露出来，已经露着就不动
    if (question) question.scrollIntoView?.({ block: 'nearest' });
    else if (!asked.current) toTop(root.current); // 刚答完的留在原处，其余回到顶部
    asked.current = !!question;
  }, [latest.n]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(timer);
  }, [toast]);

  const onAction = (action: PluginAction, text?: string) => {
    if (action.id === 'app:open_detail') return void navigate(detail, { state });
    if (action.id.startsWith('app:')) return; // 以后只有手机 App 认得的动作
    void run(async (live) => {
      setToast(null);
      try {
        const result = await api<{ page?: PluginPageSpec; toast?: string }>(`${detail}/actions`, 'POST',
          { action: action.id, payload: action.payload, text });
        if (!live()) return;
        if (result.page) setLatest(({ n }) => ({ n: n + 1, page: result.page }));
        if (result.toast) setToast({ text: result.toast });
      } catch (e) {
        if (!live()) return;
        const failure = e as ApiError;
        // 刚在别处卸载或删掉了：这一页已经没用，详情页会说明。正在提交文字的不转，写好的字不能丢
        const gone = failure.status === 403 || failure.status === 404;
        if (gone && text === undefined) return void navigate(detail, { replace: true, state });
        setToast({ text: failure.message });
      }
    });
  };

  if (status === 403) return <Navigate to={detail} replace state={state} />; // 没安装，去详情页装
  const missing = status === 404;
  return (
    <div className={wide ? 'page wide pluginpage' : 'page pluginpage'} ref={root}>
      <PageHeader title={page?.title ?? t('pluginsTitle')} parent="pluginsTitle">
        {!missing && id !== 'market-review' && <Link to={detail} state={state}>{t('pluginManage')}</Link>}
      </PageHeader>
      <div className={split ? 'blocks split' : 'blocks'}>
        {missing && <p>{t('pluginNotFound')}</p>}
        {!missing && error && <p className="error">{error} <button disabled={busy} onClick={() => void run(() => reload())}>{t('retry')}</button></p>}
        {!page && !error && <p className="weak">{t('loading')}</p>}
        {page && (split ? [page.blocks.slice(0, split), page.blocks.slice(split)].map((part, i) => (
          <div key={`${latest.n}-${i}`}><Blocks blocks={part} onAction={onAction} busy={busy} /></div>
        )) : <Blocks key={latest.n} blocks={page.blocks} onAction={onAction} busy={busy} />)}
      </div>
      <div className="toasts" role="status">{toast && <span className="toast">{toast.text}</span>}</div>
    </div>
  );
}

export function PluginPage() {
  const { id = '' } = useParams();
  return <Page key={id} id={id} />;
}
