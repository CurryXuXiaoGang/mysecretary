import { describe, it, expect } from 'vitest';
import { canonicalMajor, MAJORS } from './majors';

describe('canonicalMajor', () => {
  it('自带的键、中英文名字和明显的同义词都换成自带的键', () => {
    const groups: Record<(typeof MAJORS)[number], string[]> = {
      work: ['work', 'Work', '工作'],
      growth: ['growth', '学习成长', 'Learning', '学习', '技能', 'Skills', 'study'],
      health: ['health', '健康', '运动', '健身', 'Exercise', 'fitness'],
      mind: ['mind', '心理', 'Wellbeing', 'mental health'],
      family: ['family', '家庭', '家人', '家庭陪伴'],
      social: ['social', '社交', '朋友', 'friends'],
      finance: ['finance', '理财', 'Money', '投资', '财务', 'investing'],
      chores: ['chores', '生活事务', '家务', '生活', 'housework'],
      leisure: ['leisure', '兴趣休闲', '爱好', '娱乐', 'Hobbies', 'entertainment'],
      other: ['other', '其他', 'Other'],
    };

    expect(Object.keys(groups)).toEqual([...MAJORS]);
    for (const [key, names] of Object.entries(groups)) {
      for (const name of names) expect([name, canonicalMajor(name)]).toEqual([name, key]);
    }
  });

  it('别的名字原样', () => {
    for (const name of ['宠物', 'Pets', 'constructor', '__proto__', '运动会志愿者']) expect(canonicalMajor(name)).toBe(name);
  });
});
