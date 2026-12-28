#!/usr/bin/env bash
# 使用统计报表的参数校验和 SQL，由 stats.sh source；依赖 common.sh 的 die。
# 参数会拼进 SQL，所以这里只放行写死形状的日期和清单里的事件名，别的一律退出。

STATS_EVENTS_JSON="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)/backend/src/analytics/events.json"
STATS_TODAY="(now() AT TIME ZONE 'Asia/Shanghai')::date"
STATS_MAX_STEPS=8
# 逐个列出来：[0-9] 在有的语言环境里会放过别的数字字符
STATS_DIGIT='[0123456789]'

# 清单里的事件名。events.json 里事件名那一层恰好缩进 4 个空格（test_stats.sh 会和真正解析出来的比对）
stats_event_names() {
  sed -n 's/^    "\([a-z_]*\)": {.*/\1/p' "$STATS_EVENTS_JSON"
}

stats_check_date() {
  local y m d last
  [[ "$1" =~ ^20${STATS_DIGIT}${STATS_DIGIT}-${STATS_DIGIT}${STATS_DIGIT}-${STATS_DIGIT}${STATS_DIGIT}$ ]] || die "日期要写成 2026-12-01 这样，现在是「$1」。"
  y="$((10#${1:0:4}))" m="$((10#${1:5:2}))" d="$((10#${1:8:2}))"
  case "$m" in
    1 | 3 | 5 | 7 | 8 | 10 | 12) last=31 ;;
    4 | 6 | 9 | 11) last=30 ;;
    2) if [ "$((y % 4))" -eq 0 ] && { [ "$((y % 100))" -ne 0 ] || [ "$((y % 400))" -eq 0 ]; }; then last=29; else last=28; fi ;;
    *) die "没有这一天：$1。" ;;
  esac
  { [ "$d" -ge 1 ] && [ "$d" -le "$last" ]; } || die "没有这一天：$1。"
}

# 用法：stats_check_range [起] [止]。没写的可以不传，传了空的算写错
stats_check_range() {
  [ "$#" -le 2 ] || die "参数太多：日期只有开始和结束两个。"
  local day
  for day in "$@"; do stats_check_date "$day"; done
  if [ "$#" -eq 2 ] && [[ "$1" > "$2" ]]; then die "开始日期 $1 晚于结束日期 $2。"; fi
}

stats_check_user() {
  [[ "$1" =~ ^[123456789]${STATS_DIGIT}{0,18}$ ]] || die "账号编号要是一个正整数，现在是「$1」。"
}

# 把 a,b,c 变成 (1,'a'),(2,'b'),(3,'c')
stats_steps() {
  local rest="$1," step names seen="," n=0 out=""
  names="$(stats_event_names)"
  while [ -n "$rest" ]; do
    step="${rest%%,*}"
    rest="${rest#*,}"
    [[ "$step" =~ ^[a-z_]+$ ]] && grep -qxF -- "$step" <<<"$names" ||
      die "「${step}」不是事件清单里的事件名。漏斗步骤用英文逗号隔开，不要空格；事件名见 backend/src/analytics/events.json。"
    case "$seen" in *",${step},"*) die "「${step}」写了两次。" ;; esac
    seen="${seen}${step},"
    n=$((n + 1))
    out="${out}${out:+,}(${n},'${step}')"
  done
  { [ "$n" -ge 2 ] && [ "$n" -le "$STATS_MAX_STEPS" ]; } || die "漏斗要 2 到 ${STATS_MAX_STEPS} 步，现在是 ${n} 步。"
  printf '%s' "$out"
}

# 用法：stats_sql active|retention|events|hours [起] [止]，或 stats_sql funnel 步骤 [起] [止]。打印要执行的 SQL
stats_sql() {
  local report="$1" steps="" sql from to
  shift
  if [ "$report" = funnel ]; then
    steps="$(stats_steps "${1:-}")" || exit 1
    shift
  fi
  stats_check_range "$@"
  to="$STATS_TODAY"
  [ -z "${2:-}" ] || to="date '$2'"
  from="${to} - 29"
  [ -z "${1:-}" ] || from="date '$1'"

  sql="$(stats_template "$report")"
  sql="${sql//@from@/$from}"
  sql="${sql//@to@/$to}"
  printf '%s\n' "${sql//@steps@/$steps}"
}

# active、retention 读每日汇总（算到昨天，长期保留），其余读原始事件（算到此刻，只有最近 180 天）。
# 活跃只算有会话的事件，和 backend/src/analytics/usage-rollup.service.ts 一致；日期和小时都按北京时间
stats_template() {
  local range="occurred_at >= (@from@)::timestamp AT TIME ZONE 'Asia/Shanghai'
     AND occurred_at < (@to@ + 1)::timestamp AT TIME ZONE 'Asia/Shanghai'"
  case "$1" in
    active)
      cat <<'SQL'
SELECT day::text AS "日期",
       COALESCE(max(users) FILTER (WHERE name = '_active' AND platform = 'all'), 0) AS "日活",
       max(users) FILTER (WHERE name = '_active_7d') AS "周活",
       max(users) FILTER (WHERE name = '_active_30d') AS "月活",
       COALESCE(max(users) FILTER (WHERE name = '_active' AND platform = 'android'), 0) AS android,
       COALESCE(max(users) FILTER (WHERE name = '_active' AND platform = 'ios'), 0) AS ios,
       COALESCE(max(users) FILTER (WHERE name = '_active' AND platform = 'web'), 0) AS web
  FROM usage_daily
 WHERE name IN ('_active', '_active_7d', '_active_30d') AND day BETWEEN @from@ AND @to@
 GROUP BY day ORDER BY day;
SQL
      ;;
    retention)
      cat <<'SQL'
SELECT n.day::text AS "首次出现", n.users AS "新用户",
       COALESCE(max(k.users || '（' || round(100.0 * k.users / n.users) || '%）') FILTER (WHERE k.name = '_kept_1d'), '还没到') AS "次日",
       COALESCE(max(k.users || '（' || round(100.0 * k.users / n.users) || '%）') FILTER (WHERE k.name = '_kept_7d'), '还没到') AS "7日",
       COALESCE(max(k.users || '（' || round(100.0 * k.users / n.users) || '%）') FILTER (WHERE k.name = '_kept_30d'), '还没到') AS "30日"
  FROM usage_daily n LEFT JOIN usage_daily k ON k.day = n.day AND k.name IN ('_kept_1d', '_kept_7d', '_kept_30d')
 WHERE n.name = '_new' AND n.day BETWEEN @from@ AND @to@
 GROUP BY n.day, n.users ORDER BY n.day;
SQL
      ;;
    events)
      cat <<SQL
SELECT name AS "事件", count(*)::int AS "次数", count(DISTINCT subject)::int AS "人数",
       (count(*) FILTER (WHERE platform = 'android'))::int AS android,
       (count(*) FILTER (WHERE platform = 'ios'))::int AS ios,
       (count(*) FILTER (WHERE platform = 'web'))::int AS web,
       (count(*) FILTER (WHERE platform IS NULL))::int AS "没有平台"
  FROM usage_events
 WHERE ${range}
 GROUP BY name ORDER BY 2 DESC, 1;
SQL
      ;;
    hours)
      cat <<SQL
SELECT h AS "点钟", count(DISTINCT e.subject)::int AS "人数", (count(*) FILTER (WHERE e.name = 'app_open'))::int AS "打开次数"
  FROM generate_series(0, 23) h
  LEFT JOIN usage_events e ON h = extract(hour FROM occurred_at AT TIME ZONE 'Asia/Shanghai') AND session_id IS NOT NULL
     AND ${range}
 GROUP BY h ORDER BY h;
SQL
      ;;
    funnel)
      # 每个人在这段时间里依次走到第几步：每一步取上一步之后最早的那次
      cat <<SQL
WITH RECURSIVE steps(n, name) AS (VALUES @steps@), ev AS MATERIALIZED (
  SELECT subject, name, occurred_at AS at FROM usage_events
   WHERE name IN (SELECT name FROM steps)
     AND ${range}
), walk(subject, n, at) AS (
  SELECT subject, 1, min(at) FROM ev WHERE name = (SELECT name FROM steps WHERE n = 1) GROUP BY subject
  UNION ALL
  SELECT w.subject, s.n, x.at FROM walk w JOIN steps s ON s.n = w.n + 1
    JOIN LATERAL (SELECT min(at) AS at FROM ev WHERE ev.subject = w.subject AND ev.name = s.name AND ev.at >= w.at) x ON x.at IS NOT NULL
), reached AS (
  SELECT s.n, s.name, count(w.subject)::int AS users FROM steps s LEFT JOIN walk w USING (n) GROUP BY s.n, s.name
)
SELECT n AS "步", name AS "事件", users AS "人数",
       round(100.0 * users / NULLIF(lag(users) OVER (ORDER BY n), 0))::int AS "占上一步%",
       round(100.0 * users / NULLIF(first_value(users) OVER (ORDER BY n), 0))::int AS "占第一步%"
  FROM reached ORDER BY n;
SQL
      ;;
    *) die "没有这个报表：$1。" ;;
  esac
}
