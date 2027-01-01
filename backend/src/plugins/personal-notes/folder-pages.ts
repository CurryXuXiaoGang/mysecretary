// 选文件夹的几页：用现有的页面积木拼。走到哪一层记在按钮的附带数据里，服务端不存
import { ROOT_FOLDER, type FolderPage, type NoteFolder } from './note-backend';
import { PLUGIN_LIMITS, type PluginAction, type PluginBlock, type PluginPage } from '../plugin-output';
import { cutText } from '../../common/text.util';

// 客户端回传的附带数据最多 4 KB：层级路径超过这个就不能再往下进
const PAYLOAD_MAX_BYTES = 4000;
const PER_PAGE = PLUGIN_LIMITS.cardsPerList;

export interface FolderView { path: NoteFolder[]; after?: string; skip: number }

/** 附带数据是客户端带回来的，形状不对就当在最上层 */
export function readView(payload: Record<string, unknown> | undefined): FolderView {
  const raw = Array.isArray(payload?.path) ? payload.path : [];
  const path = raw.every((f): f is NoteFolder => !!f && typeof f.id === 'string' && !!f.id && f.id.length <= 100 && typeof f.name === 'string')
    ? raw.map(f => ({ id: f.id, name: cutText(f.name, PLUGIN_LIMITS.title) }))
    : [];
  return {
    path,
    ...(typeof payload?.after === 'string' ? { after: payload.after } : {}),
    skip: typeof payload?.skip === 'number' && payload.skip > 0 ? Math.floor(payload.skip) : 0,
  };
}

export const parentOf = (view: FolderView): string => view.path[view.path.length - 1]?.id ?? ROOT_FOLDER;

export function folderPage(
  title: string, view: FolderView, found: FolderPage, text: (key: string, params?: Record<string, string>) => string,
  flat = false,
): PluginPage {
  const here = view.path[view.path.length - 1];
  const act = (id: string, payload?: Record<string, unknown>): PluginAction => ({ id, ...(payload ? { payload } : {}) });
  const button = (label: string, style: 'primary' | 'secondary', action: PluginAction) => ({ label, style, action });
  const back = here ? act('folder_open', { path: view.path.slice(0, -1) }) : act('folder_close');
  const shown = found.folders.slice(view.skip, view.skip + PER_PAGE);
  const more = found.folders.length > view.skip + PER_PAGE
    ? { path: view.path, ...(view.after ? { after: view.after } : {}), skip: view.skip + PER_PAGE }
    : found.next ? { path: view.path, after: found.next } : null;
  const empty = view.after || view.skip ? 'noMoreFolders' : 'noSubfolders';

  const blocks: PluginBlock[] = [
    { type: 'text', text: here ? text('folderHere', { folder: here.name }) : text('folderPickHint') },
    {
      type: 'buttons',
      buttons: [
        ...(here ? [button(text('folderUseThis'), 'primary', act('folder_pick', { path: view.path }))] : []),
        button(text('folderBack'), 'secondary', back),
      ],
    },
    { type: 'buttons', buttons: [button(text('folderUseDefault'), 'secondary', act('folder_default'))] },
    ...(shown.length > 0
      ? [{
          type: 'card_list' as const,
          items: shown.map(folder => {
            const payload = { path: [...view.path, folder] };
            const fits = Buffer.byteLength(JSON.stringify(payload), 'utf8') <= PAYLOAD_MAX_BYTES;
            return { title: folder.name || text('untitled'), ...(fits ? { action: act(flat ? 'folder_pick' : 'folder_open', payload) } : {}) };
          }),
        }]
      : [{ type: 'text' as const, text: text(empty) }]),
    ...(more ? [{ type: 'buttons' as const, buttons: [button(text('folderMore'), 'secondary', act('folder_open', more))] }] : []),
  ];
  return { title, blocks };
}
