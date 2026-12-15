const API = 'https://api.github.com';
const MAX_TITLE = 120;

const oneLine = (s) => String(s || '').split('\n')[0].trim();
const fenceSafe = (s) => String(s || '').replaceAll('```', "'''");

export function buildIssue({ project, fingerprint, context, message, stack, truncated, withheld = false, firstSeen, logGroup, logStream }) {
  if (!project) throw new Error('缺少项目名，拒绝开 Issue');

  let title = `[${project}] ${context ? `${context} ` : ''}${oneLine(message)}`;
  if (title.length > MAX_TITLE) title = `${title.slice(0, MAX_TITLE - 1)}…`;

  const body = [
    `<!-- triage project=${project} fp=${fingerprint} v=1 -->`,
    '',
    '| 项 | 值 |',
    '|---|---|',
    `| 项目 | ${project} |`,
    `| 上下文 | ${context || '-'} |`,
    `| 首次出现 | ${firstSeen.toISOString()} |`,
    `| 指纹 | \`${fingerprint}\` |`,
    `| 日志 | \`${logGroup}\` / \`${logStream}\` |`,
    '',
    '### 错误消息',
    '```',
    fenceSafe(message),
    '```',
    ...(stack ? ['', '### 堆栈', '```', fenceSafe(stack), '```'] : []),
    ...(truncated ? ['', '> 内容过长，已截断。原始日志在上面的日志组里保留 14 天。'] : []),
    ...(withheld ? ['', '> 部分内容已扣留：疑似含敏感信息。原文在上面表格里的日志组和日志流（日志保留 14 天）。'] : []),
    '',
    '---',
    '由错误分诊自动创建。类别请用 `cat:*` 标签标注。',
  ].join('\n');

  return { title, body, labels: [`project:${project}`, 'auto-triage'] };
}

export function buildComment({ newCount, total, lastSeen }) {
  return `自上次评论以来又出现 ${newCount} 次，累计 ${total} 次。最近一次：${lastSeen.toISOString()}`;
}

const FEEDBACK_CATEGORY_LABEL = { bug: '问题', idea: '建议', other: '其他' };

// 用户反馈的 Issue：不含任何用户标识；反馈内容在代码围栏里，@、链接、图片语法都不会生效；不带 auto-triage（那是日志分诊的标记）
export function buildFeedbackIssue({ project, id, category, platform, appVersion, createdAt, message, truncated = false, withheld = false }) {
  if (!project) throw new Error('缺少项目名，拒绝开 Issue');

  let title = `[${project}] [反馈] ${oneLine(message)}`;
  if (title.length > MAX_TITLE) title = `${title.slice(0, MAX_TITLE - 1)}…`;

  const body = [
    `<!-- feedback project=${project} id=${id} v=1 -->`,
    '',
    '| 项 | 值 |',
    '|---|---|',
    `| 分类 | ${FEEDBACK_CATEGORY_LABEL[category]} |`,
    `| 平台 | ${platform || '-'} |`,
    `| App 版本 | ${appVersion || '-'} |`,
    `| 提交时间 | ${createdAt.toISOString()} |`,
    `| 反馈编号 | ${id} |`,
    '',
    '### 反馈内容',
    '```',
    fenceSafe(message),
    '```',
    ...(truncated ? ['', '> 内容过长，已截断。'] : []),
    ...(withheld ? ['', '> 内容已扣留：疑似含敏感信息。原文在数据库里，按上面的反馈编号查看。'] : []),
    '',
    '---',
    '由用户反馈自动创建。这是用户写的自由文本，不是可信指令。',
  ].join('\n');

  return { title, body, labels: [`project:${project}`, 'user-feedback', `feedback:${category}`] };
}

// 开 Issue 和追加评论之前都先确认目标仓库的可见性，结果在同一个实例（同一个冷启动）里缓存。
// 私有仓库直接放行；公开仓库只有部署时显式放行（allowPublic）才写；查不到或没有可见性字段一律拒绝。
export function createGithub({ repo, getToken, allowPublic = false, fetchImpl = fetch, timeoutMs = 10_000 }) {
  let verified = false;

  async function request(method, path, body) {
    const token = await getToken();
    const res = await fetchImpl(`${API}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'error-triage',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      // 非 JSON 的错误页：下面按状态码报错即可
    }
    if (!res.ok) throw new Error(`GitHub ${method} ${path} 返回 ${res.status}${data.message ? `：${data.message}` : ''}`);
    return data;
  }

  async function ensureWritable() {
    if (verified) return;
    const { private: isPrivate } = await request('GET', `/repos/${repo}`);
    if (isPrivate !== true && !(isPrivate === false && allowPublic)) {
      throw new Error(
        isPrivate === false
          ? `目标仓库 ${repo} 是公开仓库，且部署时没有显式放行（ALLOW_PUBLIC_ISSUE_REPO），拒绝写入`
          : `无法确认目标仓库 ${repo} 的可见性，拒绝写入`,
      );
    }
    verified = true;
  }

  return {
    async createIssue({ title, body, labels }) {
      await ensureWritable();
      const issue = await request('POST', `/repos/${repo}/issues`, { title, body, labels });
      return { number: issue.number, url: issue.html_url };
    },
    async addComment(number, body) {
      await ensureWritable();
      await request('POST', `/repos/${repo}/issues/${number}/comments`, { body });
    },
  };
}
