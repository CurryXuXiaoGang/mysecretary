// 预置头像。编号与 backend/src/users/avatar-ids.ts、手机端 avatar_widget.dart 一致，名称照手机端的翻译
import { Lang } from './i18n';

const files = import.meta.glob<string>('./assets/avatars/*.png', { eager: true, query: '?url', import: 'default' });

export type AvatarKind = 'assistant' | 'user';
type Def = { id: string; src: string } & Record<Lang, string>;
const defs = (list: [string, string, string][]): Def[] =>
  list.map(([id, zh, en]) => ({ id, zh, en, src: files[`./assets/avatars/${id}.png`] }));

// oxlint-disable-next-line react/only-export-components
export const AI_AVATARS = defs([
  ['suit_1', '短发眼镜', 'Bob with glasses'], ['suit_2', '直发', 'Straight hair'], ['suit_3', '丸子头', 'Hair bun'],
  ['suit_4', '中长发', 'Mid-length hair'], ['suit_5', '男士眼镜', 'Man with glasses'], ['suit_6', '男士短发', 'Man, short hair'],
  ['suit_7', '男士微卷', 'Man, wavy hair'], ['suit_8', '长卷发', 'Long curly hair'],
  ['line_1', '线条·圆框', 'Line art, round glasses'], ['line_2', '线条·清爽', 'Line art, clean'],
  ['line_3', '线条·眼镜', 'Line art, glasses'], ['line_4', '线条·柔和', 'Line art, soft'],
  ['neutral_1', '中性·碎发', 'Neutral, layered hair'], ['neutral_2', '中性·圆框', 'Neutral, round glasses'],
  ['neutral_3', '中性·黑框', 'Neutral, dark frames'], ['brand', '星光气泡', 'Sparkle bubble'],
  ['icon_briefcase', '公文包', 'Briefcase'], ['icon_clock', '时钟', 'Clock'], ['icon_pen', '钢笔', 'Pen'],
  ['icon_laptop', '笔记本电脑', 'Laptop'],
]);
// oxlint-disable-next-line react/only-export-components
export const USER_AVATARS = defs([
  ['owner_1', '短发', 'Short hair'], ['owner_2', '卷发圆框', 'Curly hair, round glasses'],
  ['owner_3', '齐刘海波波头', 'Bob with bangs'], ['owner_4', '银发黑框', 'Silver hair, dark frames'],
  ['owner_5', '蓝西装', 'Navy blazer'], ['owner_6', '灰西装眼镜', 'Grey blazer, glasses'],
  ['owner_7', '长发浅灰西装', 'Long hair, light blazer'], ['owner_8', '翻领毛衣', 'Collared sweater'],
  ['owner_9', '墨镜', 'Sunglasses'], ['owner_10', '波波头墨镜', 'Bob with sunglasses'],
  ['owner_11', '银发墨镜', 'Silver hair, sunglasses'], ['owner_12', '方框墨镜', 'Wayfarer shades'],
]);

// 没选过或编号不认识：第 1 个
export function Avatar({ kind, id, size }: { kind: AvatarKind; id: string | null | undefined; size: number }) {
  const list = kind === 'assistant' ? AI_AVATARS : USER_AVATARS;
  const def = list.find((a) => a.id === id) ?? list[0];
  return <img className="avatar" src={def.src} data-avatar={def.id} width={size} height={size} alt="" />;
}
