// user_feedback 的列。迁移测试和实体测试共用：生产用迁移建表，本地和测试库用实体建表，两边不能悄悄分叉
export const FEEDBACK_COLUMNS = [
  'id',
  'user_id',
  'category',
  'content',
  'platform',
  'app_version',
  'status',
  'attempts',
  'next_attempt_at',
  'claimed_at',
  'issue_number',
  'issue_url',
  'synced_at',
  'created_at',
] as const;
