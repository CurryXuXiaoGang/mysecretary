/** 自带大类的键，顺序就是页面上的顺序；自定义的排在「其他」前面 */
export const MAJORS = ['work', 'growth', 'health', 'mind', 'family', 'social', 'finance', 'chores', 'leisure', 'other'] as const;
export type BuiltInMajor = (typeof MAJORS)[number];
/** 自带的键，或自定义的名字 */
export type Major = string;

/** 大类名、小类名最长几个字 */
export const NAME_MAX = 20;
/** 模型起的小类每个大类最多几个。「其他」不限：它的小类是长出新大类的依据，零碎的占满了就再也长不出来 */
export const SUBS_PER_MAJOR = 6;
/** 「其他」下的小类只给模型用得最多的几个 */
export const OTHER_SUBS_SENT = 30;
/** 「其他」下一个小类打勾过几件就单独成大类 */
export const GROW_AT = 5;
/** 这样长出来的大类最多几个 */
export const GROWN_MAX = 5;

export const isBuiltIn = (value: unknown): value is BuiltInMajor => (MAJORS as readonly unknown[]).includes(value);

// 页面上的中英文名字和明显的同义词，都小写
const SYNONYMS: Record<BuiltInMajor, string[]> = {
  work: ['工作', '上班', 'job'],
  growth: ['学习成长', '学习', '成长', '技能', 'learning', 'study', 'studying', 'skill', 'skills'],
  health: ['健康', '运动', '健身', 'exercise', 'fitness', 'sport', 'sports', 'workout'],
  mind: ['心理', 'wellbeing', 'mental health'],
  family: ['家庭', '家人', '家庭陪伴'],
  social: ['社交', '朋友', 'friend', 'friends'],
  finance: ['理财', '投资', '财务', 'money', 'finances', 'investing', 'investment', 'investments'],
  chores: ['生活事务', '家务', '生活', 'chore', 'housework'],
  leisure: ['兴趣休闲', '兴趣', '休闲', '爱好', '娱乐', 'hobby', 'hobbies', 'entertainment'],
  other: ['其他'],
};
const BY_NAME = new Map(MAJORS.flatMap((key) => [key, ...SYNONYMS[key]].map((name) => [name, key] as const)));

/** 和自带大类重名或同义的换成自带的键，别的原样 */
export const canonicalMajor = (name: string): Major => BY_NAME.get(name.toLowerCase()) ?? name;

/** 压成一行、去掉控制字符（库里存不进 \0） */
export const oneLine = (text: string): string => text.replace(/\s+/g, ' ').replace(/\p{Cc}/gu, '').trim();

/** 模型给的小类：压成一行、截到 20 字；空的、不是文字的当没有 */
export function cleanSub(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  return Array.from(oneLine(value)).slice(0, NAME_MAX).join('').trim() || null;
}
