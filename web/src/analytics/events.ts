// 网页记的界面事件。唯一清单是后端的 backend/src/analytics/events.json，
// 改这里要两边一起改（manifest.test.ts 逐项对照）

// 字段只有这几种，没有自由文字：用户写的内容进不来
type Field =
  | { type: 'enum'; values: readonly string[]; optional?: boolean }
  | { type: 'bool' | 'int' | 'page'; optional?: boolean };

export const EVENTS = {
  app_open: {
    source: { type: 'enum', values: ['icon', 'task_reminder', 'plugin_reminder', 'web'] },
    cold: { type: 'bool' },
  },
  app_background: { duration_s: { type: 'int' } },
  screen_view: { screen: { type: 'page' }, from: { type: 'page', optional: true } },
  app_error: { kind: { type: 'enum', values: ['dart', 'js', 'native'] } },
  onboarding_step: {
    step: { type: 'enum', values: ['timezone', 'greeting', 'schedule', 'calendar'] },
    result: { type: 'enum', values: ['done', 'skipped'] },
  },
  signed_out: {},
  text_copied: { what: { type: 'enum', values: ['message', 'card', 'note', 'email'] } },
  calendar_viewed: { view: { type: 'enum', values: ['month', 'day'] } },
  billing_viewed: { from: { type: 'enum', values: ['banner', 'settings'] } },
} satisfies Record<string, Record<string, Field>>;

export type EventName = keyof typeof EVENTS;

/** 能记的页面模板（两端路由的并集）。加新路由要同时加进后端清单的 pages */
export const PAGES = [
  '/', '/login', '/register', '/forgot-password', '/offline', '/onboarding', '/chat', '/calendar', '/settings',
  '/billing', '/task/:id', '/review', '/about', '/feedback', '/legal/terms', '/legal/privacy', '/legal/reconfirm',
  '/ask/:id', '/plugin/:id', '/plugins', '/plugins/new', '/plugins/:id/edit', '/plugins/:id', '/settings/plugins',
];

function accepts(field: Field, value: unknown): boolean {
  switch (field.type) {
    case 'enum': return field.values.includes(value as string);
    case 'bool': return typeof value === 'boolean';
    case 'int': return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 1e9;
    case 'page': return PAGES.includes(value as string);
  }
}

/** 只留清单里有、取值也对的字段 */
export function cleanProps(name: EventName, raw: Record<string, unknown>): Record<string, unknown> {
  const fields: Record<string, Field> = EVENTS[name];
  return Object.fromEntries(Object.entries(raw)
    .filter(([key, value]) => Object.hasOwn(fields, key) && accepts(fields[key], value)));
}
