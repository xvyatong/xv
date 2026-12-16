export function githubRequestHeaders(token) {
  const headers = { accept: 'application/vnd.github+json' };
  const value = String(token || '').trim();
  if (!value) return headers;
  if (/^[A-Za-z0-9._-]{8,255}$/.test(value)) {
    headers.authorization = `Bearer ${value}`;
    return headers;
  }
  console.error('GITHUB_TOKEN 格式不对，已忽略。');
  return headers;
}
