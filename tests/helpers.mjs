// Serves the built site and stands in for AniList, so browser tests don't depend on their service.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';

export const URL_ = 'http://localhost:4173/anime-shelf/';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

export async function serve(site, edit = (path, body) => body) {
  const server = http.createServer(async (req, res) => {
    let path = new URL(req.url, 'http://x').pathname.replace(/^\/anime-shelf\//, '/');
    if (path.endsWith('/')) path += 'index.html';
    try {
      const body = edit(path, await readFile(join(site, path)));
      res.writeHead(200, { 'Content-Type': types[extname(path)] || 'application/octet-stream' });
      res.end(body);
    } catch { res.writeHead(404); res.end(); }
  });
  await new Promise(ok => server.listen(4173, ok));
  return server;
}

let nextId = 100;
const ids = new Map();
export const idOf = term => {
  const key = term.toLowerCase();
  if (!ids.has(key)) ids.set(key, nextId++);
  return ids.get(key);
};
const cover = id => `https://s4.anilist.co/file/test/${id}.svg`;
export const fake = (term, extra = {}) => {
  const id = idOf(term);
  return { id, type: 'ANIME', status: 'FINISHED', isAdult: false, title: { english: term, romaji: term, native: '' }, synonyms: [], format: 'TV', seasonYear: 2000 + (id % 25), startDate: {},
    episodes: 12 + (id % 3) * 12, duration: 24, genres: [['Action', 'Fantasy'], ['Comedy', 'Romance'], ['Drama']][id % 3], popularity: 50000, coverImage: { medium: cover(id), large: cover(id), color: null }, ...extra };
};
const sequels = () => ({
  [idOf('Frieren')]: [
    { relationType: 'SEQUEL', node: fake('Frieren Season 2', { status: 'RELEASING', seasonYear: 2026 }) },
    { relationType: 'SEQUEL', node: fake('Frieren Mini Theatre', { format: 'ONA', duration: 2 }) },
  ],
  [idOf('Steins;Gate')]: [{ relationType: 'SEQUEL', node: fake('Steins;Gate Next', { status: 'NOT_YET_RELEASED', seasonYear: null, startDate: { year: 2027 } }) }],
});

const cors = { 'access-control-allow-origin': '*' };
export async function standIn(context) {
  await context.route('https://graphql.anilist.co/**', async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...cors, 'access-control-allow-headers': '*' } });
    const { query, variables } = route.request().postDataJSON();
    const none = v => /nothing/i.test(v);
    const data = {};
    if (query.includes('id_in')) data.Page = { media: variables.ids.map(id => ({ id, relations: { edges: sequels()[id] || [] } })) };
    else if (query.includes('a0:')) Object.entries(variables).forEach(([k, v]) => { data['a' + k.slice(1)] = { media: none(v) ? [] : [fake(v)] }; });
    else data.Page = { media: none(variables.s) ? [] : [fake(variables.s), fake(variables.s + ' Season 2')] };
    await route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ data }) });
  });
  await context.route('https://s4.anilist.co/**', route => {
    const id = Number(route.request().url().match(/(\d+)\.svg/)?.[1] || 0);
    const hue = (id * 47) % 360;
    route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'image/svg+xml' },
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="142"><rect width="100" height="142" fill="hsl(${hue},30%,40%)"/><circle cx="62" cy="50" r="28" fill="hsl(${(hue + 40) % 360},45%,68%)"/><path d="M0 142 45 78 100 142Z" fill="hsl(${(hue + 200) % 360},25%,24%)"/></svg>` });
  });
}
