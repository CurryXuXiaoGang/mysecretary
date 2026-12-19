import { vi } from 'vitest';
import type { SearchDepth, SearchResultItem } from '../../search/search.service';

export function fakeSearch(over: { enabled?: boolean; results?: SearchResultItem[]; error?: Error } = {}) {
  const enabled = over.enabled ?? false;
  return {
    isEnabled: () => enabled,
    pointsFor: (depth: SearchDepth) => (depth === 'deep' ? 30 : 15),
    search: vi.fn(async (_query: string, _depth: SearchDepth) => {
      if (over.error) throw over.error;
      return over.results ?? [{ title: '中国天气网', url: 'https://weather.example/bj', content: '明天北京小雨，12℃' }];
    }),
  };
}

export function fakeCredit(balancePoints = 100) {
  let balance = balancePoints;
  return {
    chargeSearch: vi.fn(async (_userId: string, points: number) => {
      if (balance - points < 1) return false;
      balance -= points;
      return true;
    }),
    refundSearch: vi.fn(async (_userId: string, points: number) => {
      balance += points;
    }),
    balance: () => balance,
  };
}
