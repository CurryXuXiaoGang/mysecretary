import { ReactNode } from 'react';
import { t } from '../i18n';
import { Blocks } from '../plugins/Blocks';
import { PluginBlock, PluginCardItem } from '../plugins/types';
import { CardView, Note } from './controls';
import { purposeOf } from './flow';
import { Push } from './remind';
import { current, stepFor, triedFor } from './state';
import { Builder, Scene } from './useBuilder';

// 最后一步：建好以后是这样。按用户会遇到的场合一块一块画，内容由后端按草稿生成

const Bubble = ({ me, children }: { me?: boolean; children: ReactNode }) => <div className={me ? 'msg me' : 'msg'}><div className="bubble">{children}</div></div>;

// 点开插件看到的：有图先画图，下面一条一行，日期只写月和日；练习计划一段一条，下面写着练什么
function Page({ blocks }: { blocks: PluginBlock[] }) {
  const rows = blocks.flatMap((x): PluginCardItem[] => (x.type === 'card_list' ? x.items : x.type === 'text' ? [{ title: x.text }] : []));
  return (
    <div className="card group">
      {blocks.some((x) => x.type === 'chart') && <div className="blocks"><Blocks blocks={blocks.filter((x) => x.type === 'chart')} plain /></div>}
      {rows.map(({ title, body, meta }, i) => (
        <div key={i} className="kv">
          <span>{title && body ? <><b>{title}</b>{body.split('\n').map((line, at) => <small key={at}>{line}</small>)}</> : title ?? body}</span>
          {meta && <span className="weak">{meta.replace(/^\d{4}-/, '')}</span>}
        </div>
      ))}
    </div>
  );
}

function SceneView({ b, scene, request }: { b: Builder; scene: Scene; request?: string }): ReactNode {
  const { draft, material } = current(b.state), kind = purposeOf(draft);
  // AI 写的内容：试写过、之后没改过要求就用试写的结果，能复制；不然是后端给的占位文字
  const tried = request === undefined ? undefined : triedFor(b.state, request);
  const written = (blocks: PluginBlock[]) => blocks.map((x): PluginBlock => (x.type === 'text' ? { ...x, text: tried?.text ?? x.text, copyable: tried?.text !== undefined } : x));
  // 用户说的话后面带上给它的内容；显示的是试写结果时，就用试写那次给的。按周练习填的是「想练什么」，不接。说法本来就以冒号结尾的，不再多加一个
  const said = (say: string) => {
    const given = tried?.text !== undefined ? tried.material : b.state.purpose?.kind === 'practice' ? '' : material.trim();
    return request !== undefined && given ? t('pluginBuilderSayWith', { say: say.replace(/\s*[：:]$/, ''), material: given }) : say;
  };
  switch (scene.type) {
    case 'plan': return (
      <>
        <b>{t('pluginBuilderScenePlan')}</b>
        <Bubble me>{scene.say}</Bubble>
        <Bubble>{scene.reply}</Bubble>
        <CardView name={draft.name} blocks={scene.card.blocks} />
        <Bubble me>{scene.agree}</Bubble>
        <Bubble>{scene.done}<div className="taskline"><span className="grow">{scene.task.title}</span><b>{scene.task.time}</b></div></Bubble>
        <Note>{t('pluginBuilderScenePlanNote')}</Note>
      </>
    );
    case 'chat': return (
      <>
        <b>{t(kind === 'inbox' ? 'pluginBuilderSceneStore' : 'pluginBuilderSceneChat')}</b>
        {scene.say && <Bubble me>{said(scene.say)}</Bubble>}
        <Bubble>{scene.reply}</Bubble>
        <CardView name={draft.name} blocks={request === undefined ? scene.card.blocks : written(scene.card.blocks)} />
        {scene.alsoAsk && <Note>{t('pluginBuilderAlsoAsk', { text: scene.alsoAsk })}</Note>}
      </>
    );
    case 'daily': return (
      <><b>{t('pluginBuilderSceneDaily')}</b><CardView name={draft.name} blocks={request === undefined ? scene.card.blocks : written(scene.card.blocks)} /><Note>{t('pluginBuilderSceneDailyNote')}</Note></>
    );
    case 'remind': return (
      <>
        <b>{t('pluginBuilderSceneRemind')}</b>
        <Note>{scene.schedule}</Note>
        <Push draft={draft} text={scene.text} />
        {scene.answer && <><Note>{t('pluginBuilderSceneRemindNote')}</Note><Bubble>{scene.text}</Bubble><Bubble me>{scene.answer}</Bubble><Bubble>{scene.reply!}</Bubble><CardView name={draft.name} blocks={scene.card!.blocks} /></>}
      </>
    );
    case 'page': return (
      <>
        <b>{t(kind === 'log' ? 'pluginBuilderScenePageLog' : kind === 'inbox' ? 'pluginBuilderScenePageInbox' : kind === 'daily' ? 'pluginBuilderScenePageLines' : 'pluginBuilderScenePageOther')}</b>
        <Page blocks={scene.blocks} />
        <Note>{t('pluginBuilderOpenOnWeb', { name: draft.name })}</Note>
      </>
    );
    case 'organize': return (
      <>
        <b>{t('pluginBuilderSceneOrganize')}</b>
        {scene.say && <Bubble me>{scene.say}</Bubble>}
        <Bubble>{scene.list}</Bubble><Bubble me>{scene.agree}</Bubble><Bubble>{scene.done}</Bubble>
        {scene.card && <CardView name={draft.name} blocks={scene.card.blocks} />}
      </>
    );
    default: return null; // 以后新加的场合：跳过
  }
}

export function Result({ b }: { b: Builder }) {
  const { scenes, rejected = [], failure, saving } = b, { draft } = current(b.state);
  // AI 写的几段对话和「让 AI 写」的几项一一对应
  const requests = draft.abilities.filter((a) => a.action === 'ask_model').map((a) => a.prompt);
  const chats = scenes?.filter((x) => x.type === 'chat' && x.ai) ?? [];
  const requestFor = (s: Scene) => (s.type === 'chat' && s.ai ? requests[chats.indexOf(s)] : s.type === 'daily' && s.ai ? draft.dailyPrompt : undefined);
  return (
    <>
      {rejected.map((issue, i) => (
        <div key={i} className="row error" role="alert"><span className="grow">{issue.reason}</span>
          {stepFor(b.state, issue.path) && <button type="button" className="link" disabled={saving} onClick={() => b.dispatch({ type: 'fix', path: issue.path })}>{t('pluginBuilderFix')}</button>}</div>
      ))}
      {failure && <p className="error" role="alert">{failure} {!scenes && <button type="button" onClick={b.reload}>{t('retry')}</button>}</p>}
      {scenes?.map((scene, i) => <div key={i} className="scene"><SceneView b={b} scene={scene} request={requestFor(scene)} /></div>)}
      {(scenes || rejected.length > 0) && <button type="button" className="link add" disabled={saving} onClick={() => b.dispatch({ type: 'more' })}>{t('pluginBuilderMore')}</button>}
      {!scenes && !failure && !rejected.length && <p className="weak">{t('loading')}</p>}
    </>
  );
}
