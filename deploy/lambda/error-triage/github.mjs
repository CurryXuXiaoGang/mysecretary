const API = 'https://api.github.com';
const MAX_TITLE = 120;

const oneLine = (s) => String(s || '').split('\n')[0].trim();
const fenceSafe = (s) => String(s || '').replaceAll('```', "'''");

export function buildIssue({ project, fingerprint, context, message, stack, truncated, firstSeen, logGroup, logStream }) {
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
    '',
    '---',
    '由错误分诊自动创建。类别请用 `cat:*` 标签标注。',
  ].join('\n');

  return { title, body, labels: [`project:${project}`, 'auto-triage'] };
}

export function buildComment({ newCount, total, lastSeen }) {
  return `自上次评论以来又出现 ${newCount} 次，累计 ${total} 次。最近一次：${lastSeen.toISOString()}`;
}

// 目标仓库必须是私有的：开 Issue 和追加评论之前都先确认，结果在同一个实例（同一个冷启动）里缓存。
export function createGithub({ repo, getToken, fetchImpl = fetch, timeoutMs = 10_000 }) {
  let verifiedPrivate = false;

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

  async function ensurePrivate() {
    if (verifiedPrivate) return;
    const info = await request('GET', `/repos/${repo}`);
    if (info.private !== true) throw new Error(`目标仓库 ${repo} 不是私有仓库（或无法确认），拒绝写入`);
    verifiedPrivate = true;
  }

  return {
    async createIssue({ title, body, labels }) {
      await ensurePrivate();
      const issue = await request('POST', `/repos/${repo}/issues`, { title, body, labels });
      return { number: issue.number, url: issue.html_url };
    },
    async addComment(number, body) {
      await ensurePrivate();
      await request('POST', `/repos/${repo}/issues/${number}/comments`, { body });
    },
  };
}
