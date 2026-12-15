import { ADAPTERS } from '../../apps/admin/feed-adapters.mjs';
import { FeedError } from '../../apps/admin/feed-fetch.mjs';

// Synthetic records; the UI and import are exercised without contacting any feed.
export const FIXTURES = {
  github: JSON.stringify({ items: [
    { name: 'focus-desk', html_url: 'https://github.com/nlg-demo/focus-desk', stargazers_count: 1842, description: 'Offline sample: a small focus timer.' },
    { name: 'note-canvas', html_url: 'https://github.com/nlg-demo/note-canvas', stargazers_count: 437 },
    { name: 'CrossDesk', html_url: 'https://github.com/kunkundi/crossdesk/?utm_source=test', stargazers_count: 180 },
    { name: 'Skipped', html_url: 'https://other.example.com/tool', stargazers_count: 2 },
  ] }),
  itch: `<?xml version="1.0"?><rss version="2.0"><channel><title>Top rated games</title>
    <item><title>月球邮差</title><link>https://nlg-demo.itch.io/moon-post</link></item>
    <item><title>微风棋局</title><link>https://nlg-demo.itch.io/wind-chess</link></item>
    </channel></rss>`,
  youtube: `<feed xmlns="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/">
    <entry><title>夜空里的导航</title><link href="https://www.youtube.com/watch?v=abcdefghijk" />
      <media:group><media:community><media:statistics views="8400" /></media:community></media:group></entry>
    <entry><title>观测入门</title><link rel="alternate" href="https://www.youtube.com/watch?v=lmnopqrstuv" /></entry>
    </feed>`,
  apple: JSON.stringify({ feed: { results: [
    { name: '清晨电台', artistName: 'Demo Artist', url: 'https://music.apple.com/us/song/demo-track/123456789' },
  ] } }),
  rss: `<rss version="2.0"><channel><title>Demo feed</title><item><title><![CDATA[<em>来源标题</em>]]></title>
    <link>https://feeds.example.org/entry</link></item></channel></rss>`,
  json: JSON.stringify({ items: [
    { title: 'Quiet notes', url: 'https://feeds.example.org/note', stats: { views: 51 } },
  ] }),
};

export async function mockedFeed(raw, { allows }) {
  const url = new URL(raw);
  if (!allows(url)) throw new FeedError('来源不在允许范围内。');
  const adapter = Object.keys(FIXTURES).find((key) => raw === ADAPTERS[key].example) ||
    (url.pathname === '/rss.xml' ? 'rss' : url.pathname === '/list.json' ? 'json' : '');
  if (!adapter) throw new FeedError('上游限流（HTTP 429）。', Date.now() + 120_000);
  return { text: FIXTURES[adapter], url };
}
