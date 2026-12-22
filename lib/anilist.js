// AniList's public GraphQL API. No key needed; it limits requests per minute, so calls are paced.
const API = 'https://graphql.anilist.co';
const FIELDS = 'id title{romaji english native} synonyms format seasonYear startDate{year} episodes duration nextAiringEpisode{episode} genres popularity coverImage{medium large color}';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let remaining = 30, resetAt = 0, lastAt = 0;

async function gql(query, variables, { signal, tries = 4, gap = 0, cost = 1 } = {}) {
  // AniList counts every aliased search, so bulk work leaves a few free for a search typed meanwhile.
  const need = gap ? cost + 5 : cost;
  for (let attempt = 1; ; attempt++) {
    // Bulk lookups keep a gap between requests; bursts are refused even inside the per-minute limit.
    while (Date.now() - lastAt < gap) await sleep(gap - (Date.now() - lastAt));
    if (remaining < need && resetAt > Date.now()) {
      await sleep(resetAt - Date.now());
      remaining = 30;
    }
    lastAt = Date.now();
    // A request that never comes back on a poor connection would hold up everything behind it.
    const patience = new AbortController(), give = () => patience.abort();
    const timer = setTimeout(give, 60000);
    signal?.addEventListener('abort', give);
    if (signal?.aborted) give();
    let res, body;
    try {
      res = await fetch(API, {
        method: 'POST', signal: patience.signal,
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ query, variables }),
      });
      const left = res.headers.get('X-RateLimit-Remaining');
      if (left !== null) remaining = Number(left);
      const reset = res.headers.get('X-RateLimit-Reset');
      resetAt = reset ? Number(reset) * 1000 : Date.now() + 60000;
      if (res.status === 429 && attempt < tries) {
        await sleep(Math.min(Math.max(resetAt - Date.now(), 5000), 65000));
        remaining = 30;
        continue;
      }
      body = await res.json().catch(() => null);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', give);
    }
    if (!res.ok || !body?.data) throw new Error('AniList answered ' + res.status);
    return body.data;
  }
}

// What is needed of a related anime to tell which story it belongs to, and to show it.
const RELATED = 'id type format status isAdult title{romaji english native} synonyms seasonYear startDate{year month day} episodes duration nextAiringEpisode{episode} genres popularity coverImage{medium large color}';

/** `related` adds each result's direct relations, so that results can be grouped into stories. */
export async function search(term, { signal, limit = 12, related = false } = {}) {
  const fields = related ? `${FIELDS} status type isAdult relations{edges{relationType node{${RELATED}}}}` : FIELDS;
  const q = `query($s:String,$n:Int){Page(perPage:$n){media(search:$s,type:ANIME,format_not:MUSIC,isAdult:false,sort:SEARCH_MATCH){${fields}}}}`;
  const data = await gql(q, { s: term, n: limit }, { signal, tries: 2 });
  return data.Page.media;
}

/** One page of the most watched anime: fifty titles for the price of one search. */
export async function popular(page, { signal } = {}) {
  const query = `query($p:Int){Page(page:$p,perPage:50){media(type:ANIME,format_not:MUSIC,isAdult:false,sort:POPULARITY_DESC){${FIELDS}}}}`;
  return (await gql(query, { p: page }, { signal, gap: 2200 })).Page.media;
}

/** Several searches in one request. Returns one candidate list per term. */
export async function searchMany(terms, { signal } = {}) {
  const vars = terms.map((_, i) => `$s${i}:String`).join(',');
  const parts = terms.map((_, i) => `a${i}:Page(perPage:6){media(search:$s${i},type:ANIME,format_not:MUSIC,isAdult:false,sort:SEARCH_MATCH){${FIELDS}}}`).join(' ');
  const variables = Object.fromEntries(terms.map((t, i) => ['s' + i, t]));
  const data = await gql(`query(${vars}){${parts}}`, variables, { signal, gap: 2200, cost: terms.length });
  return terms.map((_, i) => data['a' + i]?.media || []);
}

/** Related anime for up to 50 entries in one request: {id: [{type, media}]}. */
export async function relationsFor(ids, { signal, gap = 2200 } = {}) {
  const query = `query($ids:[Int]){Page(perPage:50){media(id_in:$ids,type:ANIME){id relations{edges{relationType node{${RELATED}}}}}}}`;
  const data = await gql(query, { ids }, { signal, gap });
  return Object.fromEntries(data.Page.media.map(m => [m.id, (m.relations?.edges || []).map(e => ({ type: e.relationType, media: e.node }))]));
}

/** What people who liked each of these also liked: {id: [{rating, media}]}, best first. */
export async function recommendationsFor(ids, { signal } = {}) {
  const query = `query($ids:[Int]){Page(perPage:50){media(id_in:$ids,type:ANIME){id recommendations(sort:RATING_DESC,perPage:8){nodes{rating mediaRecommendation{${FIELDS} status type isAdult relations{edges{relationType node{id}}}}}}}}}`;
  const data = await gql(query, { ids }, { signal, tries: 2 });
  return Object.fromEntries(data.Page.media.map(m => [m.id, (m.recommendations?.nodes || []).map(n => ({ rating: n.rating, media: n.mediaRecommendation }))]));
}
