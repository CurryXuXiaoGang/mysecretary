import { DataSource } from 'typeorm';

export async function seedUser(ds: DataSource, email = 'a@example.com'): Promise<string> {
  const rows = await ds.query('INSERT INTO users (email) VALUES ($1) RETURNING id', [email]);
  return String(rows[0].id);
}

export async function seedTask(
  ds: DataSource,
  userId: string,
  overrides: Record<string, unknown> = {},
): Promise<Record<string, any>> {
  const t = {
    parent_id: null,
    level: 4,
    title: '任务',
    period_start: '2026-12-20',
    period_end: '2026-12-20',
    start_time: '09:00',
    end_time: '10:00',
    status: 1,
    source: 1,
    ...overrides,
  };
  const rows = await ds.query(
    `INSERT INTO tasks (user_id, parent_id, level, title, period_start, period_end, start_time, end_time, status, source)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
    [userId, t.parent_id, t.level, t.title, t.period_start, t.period_end, t.start_time, t.end_time, t.status, t.source],
  );
  return rows[0];
}

export async function taskRow(ds: DataSource, id: string | number): Promise<Record<string, any>> {
  return (await ds.query('SELECT * FROM tasks WHERE id = $1', [id]))[0];
}
