// Fetches upcoming paragliding XC competitions from CIVL, AirTribune and PWCA,
// merges the same competition listed on several platforms, and writes
// data/competitions.json for the static page.
//
// Run: node scripts/fetch.mjs   (Node 20+, no dependencies)

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = join(ROOT, 'data');
const UA = 'Mozilla/5.0 (compatible; xc-takvim/1.0; +https://github.com)';
const today = new Date().toISOString().slice(0, 10);

// every country as ISO 3166 alpha-2: CIVL gives alpha-3, AirTribune alpha-2, PWCA an English name
const ISO3 = JSON.parse(await readFile(join(ROOT, 'scripts', 'iso3-to-iso2.json'), 'utf8'));
const EN = new Intl.DisplayNames('en', { type: 'region' });
const BY_NAME = new Map();
for (const a2 of Object.values(ISO3)) {
  try {
    BY_NAME.set(EN.of(a2).toLowerCase(), a2);
  } catch {}
}
for (const [alias, a2] of Object.entries({ usa: 'US', 'united states of america': 'US', uk: 'GB', 'great britain': 'GB', 'south korea': 'KR', russia: 'RU', 'bosnia and herzegovina': 'BA', 'bosnia & herzegovina': 'BA', 'north macedonia': 'MK', macedonia: 'MK', kosovo: 'XK', turkey: 'TR', türkiye: 'TR', 'czech republic': 'CZ', czechia: 'CZ' }))
  BY_NAME.set(alias, a2);
const countryFromName = (name) => BY_NAME.get(String(name || '').trim().toLowerCase()) || '';

// ---------- helpers ----------

async function get(url, headers = {}) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, ...headers }, signal: AbortSignal.timeout(45000) });
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
  return res;
}

const decode = (s) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/<!--.*?-->/gs, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const civlDate = (s) => s.replace(/\//g, '-'); // 2026/11/28 -> 2026-11-28
const dmy = (s) => {
  const [d, m, y] = s.split('.');
  return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
};
const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

// Competition "type" read from the title. PWCA's own events are tagged by the PWCA parser.
function typeFromTitle(title) {
  const t = title.toLowerCase();
  if (/super\s*-?\s*final/.test(t)) return 'Superfinal';
  if (/pre[\s-]*(pwc|world\s*cup)/.test(t)) return 'PrePWC';
  if (/\bpwc\b|paragliding world cup|pwca/.test(t)) return 'PWC';
  return null;
}

// Not distance (XC) events that AirTribune lists under paragliding. CIVL is queried for the XC
// discipline only, so it is not keyword-filtered (championship "Test event"s are real XC comps).
const NOT_XC = /acro|aerobatic|accuracy|precision|hike\s*(&|and|n)?\s*fly|h&f|x-?alps|membership|club flights|speed arms|boot ?camp|battle|training/i;

// ---------- sources ----------

async function fetchCivl() {
  const out = [];
  for (let page = 0; page < 20; page++) {
    const url = `https://civlcomps.org/events/paragliding-xc?search%5Bdates%5D=upcoming&search%5Bpage%5D=${page}`;
    const json = await (await get(url, { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' })).json();
    for (const e of json.events || []) {
      if (e.primaryDiscipline !== 'paragliding-xc') continue;
      out.push({
        id: `civl:${e.id}`,
        source: 'CIVL',
        name: decode(e.eventTitle),
        start: civlDate(e.start),
        end: civlDate(e.end),
        location: [e.cityTitle, e.countryTitle].filter(Boolean).join(', ').replace(/(,\s*)+/g, ', '),
        country: ISO3[(e.countryIso3 || '').toUpperCase()] || '',
        category: e.faiCategory === 1 ? 'Cat1' : e.faiCategory === 2 ? 'Cat2' : 'NoCat',
        type: typeFromTitle(e.eventTitle),
        url: e.eventLink,
      });
    }
    if (page + 1 >= (json.pagesCount || 1)) break;
  }
  return out;
}

async function fetchAirtribune() {
  const html = await (await get('https://airtribune.com/events/')).text();
  const m = html.match(/window\.ATDATA\.eventLists\s*=\s*(\{.*?\});\s*\n/s);
  if (!m) throw new Error('AirTribune: eventLists not found');
  const lists = JSON.parse(m[1]);
  const events = [...(lists['current-events']?.content || []), ...(lists['next-events']?.content || [])];
  const out = [];
  for (const e of events) {
    if (e.sport !== 0) continue; // 0 = paragliding, 2 = hang gliding
    if (NOT_XC.test(e.title)) continue;
    if (days(e.start_date, e.end_date) > 21) continue; // season-long leagues, not a single competition
    out.push({
      id: `at:${e.id}`,
      source: 'AirTribune',
      name: decode(e.title),
      start: e.start_date,
      end: e.end_date,
      location: e.place || e.country?.name || '',
      country: (e.country?.code || '').toUpperCase(),
      category: e.fai_category === 1 ? 'Cat1' : e.fai_category === 2 ? 'Cat2' : 'NoCat',
      type: typeFromTitle(e.title),
      url: `https://airtribune.com${e.url}`,
    });
  }
  return out;
}

async function fetchPwca() {
  const html = await (await get('https://pwca.org/events')).text();
  const out = new Map();
  // World Cup cards are <div data-event>, Pre World Cup cards are <div data-events-box2>
  for (const block of html.split(/<div data-event>|<div data-events-box2>/).slice(1)) {
    const name = block.match(/data-flux-heading>(.*?)<\/h[23]>/s)?.[1];
    const date = block.match(/data-date>.*?<span>(.*?)<\/span>/s)?.[1];
    const loc = block.match(/data-location>.*?<span>(.*?)<\/span>/s)?.[1];
    const flag = block.match(/<img[^>]*alt="([^"]+)"[^>]*data-country-flag-icon/)?.[1];
    const url = block.match(/href="(https:\/\/pwca\.org\/events\/[^"]+)"/)?.[1];
    if (!name || !date || !url || url.endsWith('/past')) continue;
    let [s, e] = decode(date).split(/\s*-\s*/);
    if (!s || !e) continue;
    const end = dmy(e);
    if (s.split('.').filter(Boolean).length === 2) {
      // "13.12 - 19.12.2026": start has no year; take the end's, or the year before if it crosses New Year
      s = `${s.replace(/\.$/, '')}.${end.slice(0, 4)}`;
      if (dmy(s) > end) s = s.replace(/\d{4}$/, String(+end.slice(0, 4) - 1));
    }
    const title = decode(name);
    const slug = url.split('/').pop();
    out.set(url, {
      id: `pwca:${slug}`,
      source: 'PWCA',
      name: title,
      start: dmy(s),
      end,
      location: loc ? decode(loc) : [title.split(/\s+-\s+/).slice(1).join(' - '), flag].filter(Boolean).join(', '),
      country: countryFromName(flag) || countryFromName((loc ? decode(loc) : '').split(',')[0]),
      category: 'Cat2', // PWC events are FAI Cat2; CIVL data overrides this when merged
      type: typeFromTitle(title) || (/asian tour/i.test(title) ? 'PWC' : 'PWC'),
      url,
    });
  }
  return [...out.values()];
}

// ---------- merge duplicates ----------

const STOP = new Set(
  ('open paragliding parapente parapendio gleitschirm championship championships campeonato cup copa coupe world pre pwc pwca fai ' +
    'national nationals the of de del la le los las and di du des et y e edition round stage xc international int ' +
    'league liga series serie comp competition event pg paraglide paragliding powered by season tour trophy ' +
    'january february march april may june july august september october november december')
    .split(' '),
);

function tokens(c) {
  return new Set(
    `${c.name} ${c.location}`
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4 && !STOP.has(w) && !/^\d+(st|nd|rd|th)?$/.test(w)),
  );
}

function sameCompetition(a, b) {
  if (Math.abs(days(a.start, b.start)) > 1 || Math.abs(days(a.end, b.end)) > 1) return false;
  const ta = tokens(a);
  for (const w of tokens(b)) if (ta.has(w)) return true;
  return false;
}

const SOURCE_RANK = { CIVL: 0, AirTribune: 1, PWCA: 2 }; // who wins for category / id
const TYPE_RANK = { Superfinal: 0, PWC: 1, PrePWC: 2 };

function merge(all) {
  const groups = [];
  for (const c of all) {
    const g = groups.find((g) => g.some((x) => x.source !== c.source && sameCompetition(x, c)));
    if (g) g.push(c);
    else groups.push([c]);
  }
  return groups.map((g) => {
    g.sort((a, b) => SOURCE_RANK[a.source] - SOURCE_RANK[b.source]);
    const main = g[0];
    const pwca = g.find((x) => x.source === 'PWCA');
    const types = g.map((x) => x.type).filter(Boolean).sort((a, b) => TYPE_RANK[a] - TYPE_RANK[b]);
    const nonPwcaCat = g.find((x) => x.source !== 'PWCA')?.category;
    return {
      id: main.id,
      ids: g.map((x) => x.id),
      name: pwca && !g.some((x) => x.source === 'CIVL') ? pwca.name : main.name,
      start: main.start,
      end: main.end,
      location: main.location || pwca?.location || '',
      country: g.find((x) => x.country)?.country || '',
      category: nonPwcaCat || main.category,
      type: pwca?.type || types[0] || null,
      sources: g.map((x) => ({ name: x.source, url: x.url })),
    };
  });
}

// ---------- main ----------

async function loadRaw(name) {
  try {
    return JSON.parse(await readFile(join(DATA, `raw-${name}.json`), 'utf8'));
  } catch {
    return [];
  }
}

const SOURCES = { civl: fetchCivl, airtribune: fetchAirtribune, pwca: fetchPwca };

await mkdir(DATA, { recursive: true });
const status = {};
let all = [];
for (const [name, fn] of Object.entries(SOURCES)) {
  let list;
  try {
    list = await fn();
    if (!list.length) throw new Error('0 events parsed');
    await writeFile(join(DATA, `raw-${name}.json`), JSON.stringify(list, null, 1) + '\n');
    status[name] = { ok: true, count: list.length };
  } catch (err) {
    // keep the last good data for this source so one broken site doesn't empty the dropdown
    list = await loadRaw(name);
    status[name] = { ok: false, count: list.length, error: String(err.message || err) };
    console.error(`[${name}] failed, using cached ${list.length}:`, err.message || err);
  }
  all = all.concat(list.filter((c) => c.end >= today));
}

const competitions = merge(all).sort((a, b) => a.start.localeCompare(b.start) || a.name.localeCompare(b.name));
await writeFile(
  join(DATA, 'competitions.json'),
  JSON.stringify({ generatedAt: new Date().toISOString(), sources: status, competitions }, null, 1) + '\n',
);
console.log(status, `-> ${competitions.length} competitions (${all.length} before merge)`);

// ---------- Turkish public holidays (Nager.Date), current year + 2 ----------

async function fetchHolidays() {
  const year = new Date().getFullYear();
  const byDate = new Map();
  const add = (date, name, half = false) => {
    const prev = byDate.get(date);
    if (prev) {
      if (!prev.name.includes(name)) prev.name += ` · ${name}`;
      prev.half = prev.half && half;
    } else byDate.set(date, { date, name, half });
  };
  for (const y of [year, year + 1, year + 2]) {
    const list = await (await get(`https://date.nager.at/api/v3/PublicHolidays/${y}/TR`)).json();
    for (const h of list) {
      const tentative = /tentative/i.test(h.localName);
      const name = h.localName.replace(/\s*\(tentative date\)/i, '') + (tentative ? ' (tahmini)' : '');
      add(h.date, name);
      // arife: half day before Ramazan / Kurban Bayramı
      const bayram = h.localName.match(/^(Ramazan|Kurban) Bayramı 1\. Gün/);
      if (bayram) add(addDaysIso(h.date, -1), `${bayram[1]} Bayramı Arifesi (yarım gün)`, true);
    }
    add(`${y}-10-28`, 'Cumhuriyet Bayramı Arifesi (yarım gün)', true);
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function addDaysIso(s, n) {
  const d = new Date(`${s}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

try {
  const holidays = await fetchHolidays();
  await writeFile(join(DATA, 'holidays.json'), JSON.stringify(holidays, null, 1) + '\n');
  console.log(`holidays: ${holidays.length}`);
} catch (err) {
  console.error('holidays failed, keeping previous file:', err.message || err);
}
if (Object.values(status).every((s) => !s.ok)) process.exit(1);
