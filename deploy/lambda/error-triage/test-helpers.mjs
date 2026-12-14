// 测试专用：内存版的记录存储和假 GitHub，行为和真实实现的条件写入语义一致。不会被打包进 Lambda。
export function memoryStore() {
  const items = new Map();
  const quota = new Map();
  const tick = () => Promise.resolve();
  return {
    items,
    quota,
    async get(pk) {
      await tick();
      const cur = items.get(pk);
      return cur && { ...cur };
    },
    async claim(pk, item, { nowSec, staleBeforeMs }) {
      await tick();
      const cur = items.get(pk);
      const claimable = !cur || cur.expires_at <= nowSec || (cur.state === 'creating' && cur.claimed_at < staleBeforeMs);
      if (!claimable) return false;
      items.set(pk, { ...item });
      return true;
    },
    async finalize(pk, patch) {
      await tick();
      Object.assign(items.get(pk), patch);
    },
    async addOccurrences(pk, { count, lastSeen, expiresAt }) {
      await tick();
      const cur = items.get(pk);
      cur.count += count;
      cur.last_seen = lastSeen;
      cur.expires_at = expiresAt;
    },
    async markCommented(pk, { at, count }) {
      await tick();
      Object.assign(items.get(pk), { last_commented_at: at, last_commented_count: count });
    },
    async release(pk, claimedAt) {
      await tick();
      const cur = items.get(pk);
      if (cur && cur.state === 'creating' && cur.claimed_at === claimedAt) items.delete(pk);
    },
    async takeQuota(pk, limit, expiresAt) {
      await tick();
      const n = quota.get(pk)?.new_issues ?? 0;
      if (n >= limit) return false;
      quota.set(pk, { new_issues: n + 1, expires_at: expiresAt });
      return true;
    },
    async returnQuota(pk) {
      await tick();
      const cur = quota.get(pk);
      if (cur) cur.new_issues -= 1;
    },
  };
}

// 假密钥里任何连续 8 个字符都不能出现在输出里（密钥不足 8 位时整串不能出现）：
// 只抹掉一部分、尾巴漏出几个字符，也算泄漏。
export function leaks(haystack, secret) {
  if (secret.length <= 8) return haystack.includes(secret);
  for (let i = 0; i + 8 <= secret.length; i++) {
    if (haystack.includes(secret.slice(i, i + 8))) return true;
  }
  return false;
}

export function fakeGithub({ failCreate = false } = {}) {
  const calls = [];
  let next = 1;
  return {
    calls,
    failCreate,
    async createIssue(issue) {
      calls.push({ op: 'createIssue', issue });
      if (this.failCreate) throw new Error('GitHub 503');
      const number = next++;
      return { number, url: `https://github.com/o/curry-issue/issues/${number}` };
    },
    async addComment(number, body) {
      calls.push({ op: 'addComment', number, body });
    },
  };
}
