import type { APIRoute } from 'astro';
import { countsForPublished, vote } from '../../../shared/likes.mjs';

export const prerender = false;

const VOTED = 'nlg_voted';

function readVoted(cookie: string | null) {
  if (!cookie) return [];
  const pair = cookie
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${VOTED}=`));
  if (!pair) return [];
  return decodeURIComponent(pair.slice(VOTED.length + 1))
    .split(',')
    .map((id) => id.trim())
    .filter((id) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id))
    .slice(0, 200);
}

function json(body: unknown, status = 200, cookie?: string) {
  const headers = new Headers({
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  if (cookie) headers.append('set-cookie', cookie);
  return new Response(JSON.stringify(body), { status, headers });
}

export const GET: APIRoute = async ({ request }) => {
  return json({
    counts: countsForPublished(),
    voted: readVoted(request.headers.get('cookie')),
  });
};

export const POST: APIRoute = async ({ request }) => {
  let body: { id?: unknown } | null = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  if (!body || typeof body.id !== 'string') {
    return json({ error: '需要 JSON：{"id":"..."}' }, 400);
  }
  const voted = new Set(readVoted(request.headers.get('cookie')));
  const result = await vote(body.id, { already: voted.has(body.id) });
  if (!result.ok) return json({ error: result.error }, result.status);
  voted.add(result.id);
  const cookie = `${VOTED}=${[...voted].slice(-200).join(',')}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax`;
  return json({ id: result.id, count: result.count, voted: true }, 200, cookie);
};
