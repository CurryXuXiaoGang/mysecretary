/** HTML-escape a string so it is safe to embed in attribute values or text nodes. */
export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}

/**
 * Render the OAuth callback result page.
 * - All user-supplied strings are HTML-escaped.
 * - On success:  deep-link href is  mysecretary://plugins/<pluginId>/connected
 * - On failure:  deep-link href is  mysecretary://plugins/<pluginId>/connect-failed?reason=<failReason>
 *   (or mysecretary://connect-failed?reason=<failReason> when pluginId is null)
 * - No script tags, no meta-refresh. CSP / Cache-Control are set by the controller.
 */
export function renderCallbackPage(p: {
  ok: boolean;
  pluginId: string | null;
  message: string;
  backLabel: string;
  title: string;
  failReason?: string;
}): string {
  let href: string;
  if (p.ok && p.pluginId) {
    href = `mysecretary://plugins/${encodeURIComponent(p.pluginId)}/connected`;
  } else if (p.pluginId) {
    const reason = p.failReason ? encodeURIComponent(p.failReason) : '';
    href = `mysecretary://plugins/${encodeURIComponent(p.pluginId)}/connect-failed?reason=${reason}`;
  } else {
    const reason = p.failReason ? encodeURIComponent(p.failReason) : '';
    href = `mysecretary://connect-failed?reason=${reason}`;
  }

  return `<!DOCTYPE html>
<html lang="zh">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(p.title)}</title>
<style>
body{font-family:system-ui,-apple-system,sans-serif;max-width:480px;margin:60px auto;padding:0 24px;text-align:center}
p{font-size:16px;line-height:1.6;color:#333}
a{display:inline-block;margin-top:24px;padding:12px 28px;background:#3370FF;color:#fff;text-decoration:none;border-radius:8px;font-size:16px}
</style>
</head>
<body>
<p>${escapeHtml(p.message)}</p>
<a href="${escapeHtml(href)}">${escapeHtml(p.backLabel)}</a>
</body>
</html>`;
}
