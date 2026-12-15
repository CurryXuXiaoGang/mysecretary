import { describe, it, expect } from 'vitest';
import { createFeedbackSyncClient } from './feedback.module';

const configWith = (value: string | undefined) => ({ get: (key: string) => (key === 'feedback.sync_function' ? value : undefined) }) as never;

describe('createFeedbackSyncClient', () => {
  it('配置了 feedback.sync_function 时启用同步', () => {
    expect(createFeedbackSyncClient(configWith('mysecretary-error-triage')).enabled).toBe(true);
  });

  it.each([[undefined], ['']])('没配置或留空（%s）时只存库，不启用同步', (value) => {
    expect(createFeedbackSyncClient(configWith(value)).enabled).toBe(false);
  });
});
