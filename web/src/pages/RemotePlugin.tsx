import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { Input } from '../builder/controls';
import { useLoad } from '../calendar/useLoad';
import { cleanGlyph } from '../glyph';
import { t } from '../i18n';
import { Blocks } from '../plugins/Blocks';
import { Clamp } from '../plugins/Clamp';
import { PluginBlock } from '../plugins/types';
import { useAction } from '../plugins/useAction';
import { PageHeader } from './PageHeader';

type Tool = { name: string; description: string; readOnly: boolean; canMark?: boolean };
type AuthType = 'none' | 'bearer' | 'header' | 'query';
const AUTH_NAMES = { none: 'remoteAuthNone', bearer: 'remoteAuthBearer', header: 'remoteAuthHeader', query: 'remoteAuthQuery' } as const;
const MAX_TOOLS = 5;

// 接一个外部服务：地址和密钥 → 列功能 → 选、起名 → 试一次 → 保存。密钥只在这一页的内存里
export function RemotePlugin() {
  const builder = useLoad<{ canRemote?: boolean; colors: string[] }>('/plugins/builder');
  const [url, setUrl] = useState('');
  const [type, setType] = useState<AuthType>('none');
  const [header, setHeader] = useState('');
  const [param, setParam] = useState('');
  const [marked, setMarked] = useState<string[]>([]); // 对方没标只读、用户标成只是查的
  const [key, setKey] = useState('');
  const [tools, setTools] = useState<Tool[]>();
  const [chosen, setChosen] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [glyph, setGlyph] = useState('');
  const [color, setColor] = useState('');
  const [message, setMessage] = useState('');
  const [tried, setTried] = useState<PluginBlock[]>();
  const [doing, setDoing] = useState<'list' | 'try' | 'save'>();
  const { busy, error, run } = useAction();
  const navigate = useNavigate();
  const { state } = useLocation();

  const auth = type === 'header' ? { type, header: header.trim() } : type === 'query' ? { type, param: param.trim() } : { type };
  const secret = type === 'none' ? {} : { key };
  const colors = builder.data?.colors ?? [];
  const draft = { name: name.trim(), glyph, color: color || colors[0], url: url.trim(), auth, tools: chosen,
    ...(marked.some((x) => chosen.includes(x)) ? { readOnlyTools: marked.filter((x) => chosen.includes(x)) } : {}) };
  const ready = !!tools && chosen.length > 0 && !!draft.name && !!glyph;
  // 连的是哪里变了，列出来的功能就不算数了
  const reconnect = (set: (v: string) => void) => (value: string) => {
    set(value);
    setTools(undefined);
    setChosen([]);
    setMarked([]);
    setTried(undefined);
  };
  const act = (what: 'list' | 'try' | 'save', job: Parameters<typeof run>[0]) => {
    setDoing(what);
    void run(job);
  };
  const list = () => act('list', async (live) => {
    const found = await api<{ tools: Tool[] }>('/plugins/remote/tools', 'POST', { url: draft.url, auth, ...secret });
    if (live()) setTools(found.tools);
  });
  const tryOnce = () => act('try', async (live) => {
    setTried(undefined);
    const out = await api<{ card: { blocks: PluginBlock[] } }>('/plugins/remote/try', 'POST', { draft, ...secret, message: message.trim() });
    if (live()) setTried(out.card.blocks);
  });
  const save = () => act('save', async (live) => {
    const { id } = await api<{ id: string }>('/plugins/remote', 'POST', { draft, ...secret });
    if (live()) navigate(`/plugins/${encodeURIComponent(id)}`, { replace: true, state });
  });

  const input = (label: string, value: string, set: (v: string) => void, props: { type?: string; inputMode?: 'url' } = {}) => (
    <label className="field">
      <span className="lab">{label}</span>
      <input value={value} autoComplete="off" autoCapitalize="none" spellCheck={false} {...props} onChange={(e) => set(e.target.value)} />
    </label>
  );

  return (
    <div className="page">
      <PageHeader title={t('remoteEntry')} parent="pluginsTitle" fallback="/plugins" />
      <div className="builder">
        {builder.error && <p className="error" role="alert">{builder.error}</p>}
        {builder.data && !builder.data.canRemote && <p>{t('remoteNotAllowed')}</p>}
        {builder.data?.canRemote && (
          <>
            <p className="weak">{t('remoteIntro')}</p>
            {input(t('remoteUrl'), url, reconnect(setUrl), { inputMode: 'url' })}
            {url.includes('?') && <p className="error small">{t('remoteUrlQuery')}</p>}
            <div className="chips" role="radiogroup" aria-label={t('remoteAuth')}>
              {(['none', 'bearer', 'header', 'query'] as const).map((v) => (
                <label key={v} className="chip">
                  <input type="radio" name="remote-auth" checked={type === v} onChange={() => reconnect(() => setType(v))('')} />
                  {t(AUTH_NAMES[v])}
                </label>
              ))}
            </div>
            {type === 'header' && input(t('remoteHeader'), header, reconnect(setHeader))}
            {type === 'query' && input(t('remoteParam'), param, reconnect(setParam))}
            {type !== 'none' && input(t('remoteKey'), key, reconnect(setKey), { type: 'password' })}
            <button type="button" className="outlined" disabled={busy || !url.trim()} onClick={list}>{t(busy && doing === 'list' ? 'remoteListing' : 'remoteList')}</button>
            {tools && tools.length === 0 && <p>{t('remoteNoTools')}</p>}
            {tools && tools.length > 0 && (
              <>
                <h3>{t('remotePick')}</h3>
                {tools.map((tool) => (
                  <div key={tool.name} className="card col">
                    <label className="row top">
                      <input type="checkbox" checked={chosen.includes(tool.name)} disabled={!chosen.includes(tool.name) && chosen.length >= MAX_TOOLS}
                        onChange={(e) => {
                          setTried(undefined);
                          setChosen(e.target.checked ? [...chosen, tool.name] : chosen.filter((x) => x !== tool.name));
                        }} />
                      <span className="grow">{tool.name} <span className="tag">{t(tool.readOnly ? 'remoteReadOnly' : tool.canMark ? 'remoteUnmarked' : 'remoteWrites')}</span></span>
                    </label>
                    {tool.description && <Clamp text={tool.description} />}
                    {tool.canMark && chosen.includes(tool.name) && (
                      <label className="small">
                        <input type="checkbox" checked={marked.includes(tool.name)}
                          onChange={(e) => {
                            setTried(undefined);
                            setMarked(e.target.checked ? [...marked, tool.name] : marked.filter((x) => x !== tool.name));
                          }} />
                        {t('remoteMark')}
                      </label>
                    )}
                  </div>
                ))}
                {input(t('remoteName'), name, (v) => setName(v.slice(0, 12)))}
                <Input label={t('remoteGlyph')} value={glyph} clean={cleanGlyph} onChange={setGlyph} note={t('glyphRule')} />
                <div className="chips" role="radiogroup" aria-label={t('remoteColor')}>
                  {colors.map((c, i) => (
                    <input key={c} type="radio" name="remote-color" className="dot" style={{ color: c }} aria-label={t('pluginBuilderColorN', { n: i + 1 })}
                      checked={c === draft.color} onChange={() => setColor(c)} />
                  ))}
                </div>
                <label className="field">
                  <span className="lab">{t('remoteTry')}</span>
                  <input value={message} maxLength={500} onChange={(e) => setMessage(e.target.value)} />
                </label>
                <span className="weak">{t('remoteTryHint')}</span>
                <button type="button" className="outlined" disabled={busy || !ready || !message.trim()} onClick={tryOnce}>{t(busy && doing === 'try' ? 'remoteTrying' : 'remoteTry')}</button>
                {tried && <div className="card plugincard"><Blocks blocks={tried} /></div>}
              </>
            )}
            {error && <p className="error" role="alert">{error}</p>}
            {tools && tools.length > 0 && <button type="button" className="primary" disabled={busy || !ready} onClick={save}>{t('remoteSave')}</button>}
          </>
        )}
      </div>
    </div>
  );
}
