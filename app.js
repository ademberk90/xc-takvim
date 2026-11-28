'use strict';

// ---------- constants ----------

const KEYS = ['Superfinal', 'PWC', 'PrePWC', 'Cat1', 'Cat2', 'NoCat'];
const LABELS = {
  Superfinal: 'PWC Superfinal',
  PWC: 'PWC',
  PrePWC: 'Pre-PWC',
  Cat1: 'Cat 1',
  Cat2: 'Cat 2',
  NoCat: 'Kategorisiz',
  Manual: 'Manuel',
};
const LEGEND_EXTRA = { Cat1: 'Cat 1 (Dünya/Kıta şampiyonası)' };
const STORE = { selected: 'xc.selected.v1', filters: 'xc.filters.v1', holidays: 'xc.holidays.v1', view: 'xc.view.v1', countries: 'xc.countries.v1' };

const fmtMonth = new Intl.DateTimeFormat('tr-TR', { month: 'long', year: 'numeric' });
const fmtDay = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' });
const fmtDayY = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });
const fmtStamp = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });

// ---------- state ----------

let feed = []; // competitions from data/competitions.json
let byAlias = new Map(); // any source id -> feed competition
let selected = load(STORE.selected, []); // snapshots, so past/removed events still show
let filters = new Set(load(STORE.filters, KEYS));
let countries = new Set(load(STORE.countries, [])); // ISO alpha-2; empty = every country

const regionNames = new Intl.DisplayNames('tr', { type: 'region' });
const countryName = (cc) => {
  if (!/^[A-Z]{2}$/.test(cc || '')) return cc || '';
  try { return regionNames.of(cc); } catch { return cc; }
};
const flag = (cc) => (/^[A-Z]{2}$/.test(cc || '') ? String.fromCodePoint(...[...cc].map((ch) => 0x1f1a5 + ch.charCodeAt(0))) : '');
let cursor = monthStart(new Date());
let holidays = new Map(); // YYYY-MM-DD -> { name, half }
let showHolidays = load(STORE.holidays, true);
let view = load(STORE.view, 'month') === 'scroll' ? 'scroll' : 'month';

function load(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    return v ?? fallback;
  } catch {
    return fallback;
  }
}
function save() {
  try {
    localStorage.setItem(STORE.selected, JSON.stringify(selected));
    localStorage.setItem(STORE.filters, JSON.stringify([...filters]));
    localStorage.setItem(STORE.countries, JSON.stringify([...countries]));
    localStorage.setItem(STORE.holidays, JSON.stringify(showHolidays));
    localStorage.setItem(STORE.view, JSON.stringify(view));
  } catch {
    /* private mode: works for this visit only */
  }
}

// ---------- date helpers (all dates are local YYYY-MM-DD strings) ----------

const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const addDays = (s, n) => {
  const d = parse(s);
  d.setDate(d.getDate() + n);
  return iso(d);
};
function monthStart(d) {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}
function range(c) {
  const s = parse(c.start);
  const e = parse(c.end);
  const sameYear = s.getFullYear() === e.getFullYear();
  if (c.start === c.end) return fmtDayY.format(s);
  return `${(sameYear ? fmtDay : fmtDayY).format(s)} – ${fmtDayY.format(e)}`;
}
const todayIso = iso(new Date());

// ---------- domain helpers ----------

const keyOf = (c) => (c.manual ? 'Manual' : c.type || c.category || 'NoCat');
const overlaps = (a, b) => a.start <= b.end && b.start <= a.end;
const isSelected = (c) => selected.some((s) => s.id === c.id || (c.ids || []).includes(s.id) || (s.ids || []).includes(c.id));

function clashesOf(c) {
  return selected.filter((o) => o.id !== c.id && overlaps(o, c));
}

// tiny DOM builder
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const ch of children.flat()) if (ch != null && ch !== false) el.append(ch);
  return el;
}

// ---------- data loading ----------

async function loadFeed() {
  const status = document.getElementById('data-status');
  try {
    const res = await fetch(`data/competitions.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(res.status);
    const data = await res.json();
    feed = data.competitions || [];
    byAlias = new Map();
    for (const c of feed) for (const id of c.ids || [c.id]) byAlias.set(id, c);

    // refresh stored snapshots (dates or names may have changed at the source)
    selected = selected.map((s) => {
      if (s.manual) return s;
      const fresh = byAlias.get(s.id) || (s.ids || []).map((i) => byAlias.get(i)).find(Boolean);
      return fresh ? { ...fresh } : s;
    });
    save();

    const parts = Object.entries(data.sources || {}).map(([k, v]) => {
      const name = { civl: 'CIVL', airtribune: 'AirTribune', pwca: 'PWCA' }[k] || k;
      return v.ok ? `${name} ${v.count}` : `${name} ⚠ güncellenemedi`;
    });
    status.textContent = `${feed.length} yarışma · ${parts.join(' · ')} · son güncelleme ${fmtStamp.format(new Date(data.generatedAt))}`;
  } catch (err) {
    status.textContent = 'Yarışma listesi yüklenemedi. Manuel ekleme çalışmaya devam eder.';
    console.error(err);
  }
}

async function loadHolidays() {
  try {
    const res = await fetch(`data/holidays.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(res.status);
    holidays = new Map((await res.json()).map((x) => [x.date, x]));
  } catch (err) {
    console.error('holidays', err);
  }
}

// ---------- picker ----------

function renderChips() {
  const counts = Object.fromEntries(KEYS.map((k) => [k, 0]));
  for (const c of feed) counts[keyOf(c)] = (counts[keyOf(c)] || 0) + 1;
  const box = document.getElementById('filter-chips');
  box.replaceChildren(
    ...KEYS.map((k) =>
      h(
        'button',
        {
          type: 'button',
          class: `chip k-${k}`,
          'aria-pressed': String(filters.has(k)),
          title: 'Tıkla: aç/kapa · Çift tıkla: sadece bu',
          onclick: () => {
            filters.has(k) ? filters.delete(k) : filters.add(k);
            save();
            renderChips();
            renderSelect();
          },
          ondblclick: () => {
            filters = new Set([k]);
            save();
            renderChips();
            renderSelect();
          },
        },
        h('span', { class: 'dot' }),
        LABELS[k],
        h('span', { class: 'n' }, String(counts[k])),
      ),
    ),
  );
}

let compPicker = null; // Listbox, created in wire()
let countryPicker = null; // MultiSelect, created in wire()

// the countries that have competitions, with how many
function renderCountries() {
  const counts = new Map();
  for (const c of feed) if (c.country) counts.set(c.country, (counts.get(c.country) || 0) + 1);
  // drop remembered countries that no longer have any competition
  countries = new Set([...countries].filter((cc) => counts.has(cc)));
  const options = [...counts]
    .map(([cc, n]) => ({ value: cc, label: countryName(cc), icon: flag(cc), meta: String(n) }))
    .sort((a, b) => a.label.localeCompare(b.label, 'tr'));
  countryPicker?.setOptions(options, countries);
}

function renderSelect() {
  const q = document.getElementById('search').value.trim().toLocaleLowerCase('tr');
  const list = feed.filter(
    (c) =>
      filters.has(keyOf(c)) &&
      (!countries.size || countries.has(c.country)) &&
      (!q || `${c.name} ${c.location} ${countryName(c.country)}`.toLocaleLowerCase('tr').includes(q)),
  );
  const options = list.map((c) => {
    const added = isSelected(c);
    return {
      value: c.id,
      label: c.name,
      meta: [range(c), c.location, LABELS[keyOf(c)] + (c.type && c.category ? ` · ${LABELS[c.category]}` : '')].filter(Boolean).join(' · ') + (added ? ' · eklendi' : ''),
      group: fmtMonth.format(parse(c.start)).replace(/^./, (ch) => ch.toLocaleUpperCase('tr')),
      color: `k-${keyOf(c)}`,
      disabled: added,
      checked: added,
    };
  });
  compPicker?.setOptions(
    options,
    list.length ? 'Takvime eklemek için seç…' : feed.length ? 'Filtreye uyan yarışma yok' : 'Liste boş',
  );
  document.getElementById('option-count').textContent = `(${list.length})`;
}

function addCompetition(c) {
  if (isSelected(c)) return;
  selected.push({ ...c });
  save();
  renderAll();
  goTo(parse(c.start));
}

function removeCompetition(id) {
  selected = selected.filter((s) => s.id !== id);
  save();
  renderAll();
}

// ---------- selected list ----------

function renderSelected() {
  const sorted = [...selected].sort((a, b) => a.start.localeCompare(b.start));
  document.getElementById('selected-count').textContent = selected.length ? `(${selected.length})` : '';
  document.getElementById('selected-empty').hidden = selected.length > 0;
  document.getElementById('selected-list').replaceChildren(
    ...sorted.map((c) => {
      const clashes = clashesOf(c);
      return h(
        'li',
        { class: `k-${keyOf(c)}${c.end < todayIso ? ' past' : ''}` },
        h('span', { class: 'stripe' }),
        h(
          'div',
          {},
          h('div', { class: 'name', onclick: () => { goTo(parse(c.start)); openDetail(c); } }, c.name),
          h('div', { class: 'meta' }, `${range(c)}${c.location ? ' · ' + c.location : ''} · ${LABELS[keyOf(c)]}`),
          clashes.length ? h('div', { class: 'clash' }, `⚠ Çakışıyor: ${clashes.map((x) => x.name).join(', ')}`) : null,
        ),
        h('button', { type: 'button', class: 'remove', 'aria-label': `${c.name} yarışmasını kaldır`, title: 'Kaldır', onclick: () => removeCompetition(c.id) }, '✕'),
      );
    }),
  );
}

// ---------- calendar ----------

const monthKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const addMonths = (d, n) => new Date(d.getFullYear(), d.getMonth() + n, 1);

// Weeks of one month. In scroll mode days of the neighbouring months are left blank and
// bars are clipped to the month, so stacked months read as one continuous calendar.
function buildMonthWeeks(month, continuous) {
  const monthIdx = month.getMonth();
  const mFirst = iso(month);
  const mLast = iso(new Date(month.getFullYear(), monthIdx + 1, 0));
  const offset = (month.getDay() + 6) % 7; // Monday = 0
  let weekStart = iso(new Date(month.getFullYear(), monthIdx, 1 - offset));
  const weeks = [];

  for (let w = 0; w < 6; w++) {
    if (w > 0 && parse(weekStart).getMonth() !== monthIdx) break;
    const weekEnd = addDays(weekStart, 6);
    const lo = continuous && mFirst > weekStart ? mFirst : weekStart;
    const hi = continuous && mLast < weekEnd ? mLast : weekEnd;

    // events touching this week, packed into lanes
    const events = selected
      .filter((c) => c.start <= hi && c.end >= lo)
      .sort((a, b) => a.start.localeCompare(b.start) || b.end.localeCompare(a.end));
    const laneEnds = [];
    const placed = events.map((c) => {
      const s = c.start < lo ? lo : c.start;
      const e = c.end > hi ? hi : c.end;
      let lane = laneEnds.findIndex((end) => end < s);
      if (lane === -1) lane = laneEnds.length;
      laneEnds[lane] = e;
      return { c, s, e, lane };
    });
    const lanes = laneEnds.length;

    const days = [];
    for (let i = 0; i < 7; i++) {
      const d = addDays(weekStart, i);
      const dt = parse(d);
      const inMonth = dt.getMonth() === monthIdx;
      const rowSpan = `grid-column:${i + 1};grid-row:1 / ${lanes + 3}`;
      if (continuous && !inMonth) {
        days.push(h('div', { class: 'day blank', style: rowSpan }));
        continue;
      }
      const cls = ['day'];
      if (i >= 5) cls.push('weekend');
      if (!inMonth) cls.push('out');
      if (d === todayIso) cls.push('today');
      const hol = showHolidays ? holidays.get(d) : null;
      if (hol) cls.push(hol.half ? 'holiday-half' : 'holiday');
      days.push(
        h(
          'div',
          { class: cls.join(' '), style: rowSpan, title: hol ? hol.name : null },
          h('span', { class: 'num' }, String(dt.getDate())),
          hol ? h('span', { class: 'hname' }, hol.name) : null,
        ),
      );
    }

    const bars = placed.map(({ c, s, e, lane }) => {
      const col = Math.round((parse(s) - parse(weekStart)) / 864e5) + 1;
      const span = Math.round((parse(e) - parse(s)) / 864e5) + 1;
      const cls = ['bar', `k-${keyOf(c)}`];
      if (c.start < s) cls.push('cont-l');
      if (c.end > e) cls.push('cont-r');
      if (clashesOf(c).length) cls.push('clash');
      return h(
        'button',
        {
          type: 'button',
          class: cls.join(' '),
          style: `grid-column:${col} / span ${span};grid-row:${lane + 2}`,
          title: `${c.name} · ${range(c)}`,
          onclick: () => openDetail(c),
        },
        c.name,
      );
    });

    weeks.push(
      h('div', { class: 'week', style: `grid-template-rows:var(--head) repeat(${lanes}, var(--rh)) minmax(8px, 1fr)` }, days, bars),
    );
    weekStart = addDays(weekStart, 7);
  }
  return weeks;
}

// month range shown in scroll mode: a month back from today (or the earliest pick)
// up to the last known competition, at least 12 months ahead
function scrollRange() {
  const now = monthStart(new Date());
  let from = addMonths(now, -1);
  let to = addMonths(now, 12);
  for (const c of [...selected, ...feed]) {
    const s = monthStart(parse(c.start));
    const e = monthStart(parse(c.end));
    if (s < from) from = s;
    if (e > to) to = e;
  }
  if (cursor < from) from = cursor;
  if (cursor > to) to = cursor;
  return [from, to];
}

function renderCalendar() {
  const box = document.getElementById('weeks');
  const scroll = view === 'scroll';
  document.getElementById('cal').classList.toggle('is-scroll', scroll);
  for (const b of document.querySelectorAll('.view-toggle button')) b.setAttribute('aria-pressed', String(b.dataset.view === view));

  if (!scroll) {
    document.getElementById('month-title').textContent = fmtMonth.format(cursor);
    box.replaceChildren(...buildMonthWeeks(cursor, false));
    return;
  }
  const keep = box.scrollTop;
  const [from, to] = scrollRange();
  const months = [];
  for (let m = from; m <= to; m = addMonths(m, 1)) {
    months.push(
      h('section', { class: 'month-block', 'data-month': monthKey(m) }, h('h3', { class: 'month-label' }, fmtMonth.format(m)), buildMonthWeeks(m, true)),
    );
  }
  box.replaceChildren(...months);
  box.scrollTop = keep;
  document.getElementById('month-title').textContent = fmtMonth.format(cursor);
}

// jump the calendar to a month (page in month mode, scroll in scroll mode)
function goTo(month, smooth = true) {
  cursor = monthStart(month);
  if (view !== 'scroll') return renderCalendar();
  let block = document.querySelector(`.month-block[data-month="${monthKey(cursor)}"]`);
  if (!block) {
    renderCalendar();
    block = document.querySelector(`.month-block[data-month="${monthKey(cursor)}"]`);
  }
  const box = document.getElementById('weeks');
  if (block) box.scrollTo({ top: block.offsetTop - box.offsetTop, behavior: smooth ? 'smooth' : 'auto' });
  document.getElementById('month-title').textContent = fmtMonth.format(cursor);
}

// keep the header title on the month at the top while scrolling
let scrollTick = 0;
function onCalendarScroll() {
  if (view !== 'scroll' || scrollTick) return;
  scrollTick = requestAnimationFrame(() => {
    scrollTick = 0;
    const box = document.getElementById('weeks');
    const top = box.scrollTop + 40;
    let current = null;
    for (const b of box.querySelectorAll('.month-block')) {
      if (b.offsetTop - box.offsetTop <= top) current = b;
      else break;
    }
    if (!current) return;
    const [y, m] = current.dataset.month.split('-').map(Number);
    cursor = new Date(y, m - 1, 1);
    document.getElementById('month-title').textContent = fmtMonth.format(cursor);
  });
}

function setView(v) {
  if (v === view) return;
  view = v;
  save();
  renderCalendar();
  if (view === 'scroll') goTo(cursor, false);
}

function renderLegend() {
  document.getElementById('legend').replaceChildren(
    ...[...KEYS, 'Manual'].map((k) => h('span', { class: `k-${k}` }, h('i'), LEGEND_EXTRA[k] || LABELS[k])),
    showHolidays ? h('span', { class: 'lg-holiday' }, h('i'), 'Resmi tatil') : null,
    showHolidays ? h('span', { class: 'lg-half' }, h('i'), 'Yarım gün (arife)') : null,
  );
}

// ---------- detail dialog ----------

let detailId = null;
let editStart = null; // DatePickers of the dialog's edit form, created in wire()
let editEnd = null;
function openDetail(c) {
  c = selected.find((s) => s.id === c.id) || c; // always the stored copy (it may have been edited)
  detailId = c.id;
  const dlg = document.getElementById('detail');
  // a manual competition is edited in place; source competitions keep their dates
  const editable = Boolean(c.manual);
  document.getElementById('d-edit').hidden = !editable;
  document.getElementById('d-save').hidden = !editable;
  document.getElementById('d-dates').hidden = editable;
  document.getElementById('d-location').hidden = editable;
  document.getElementById('d-edit-error').hidden = true;
  if (editable) {
    document.getElementById('d-edit-name').value = c.name;
    document.getElementById('d-edit-location').value = c.location || '';
    editStart.set(c.start, { silent: true });
    editEnd.set(c.end, { silent: true });
  }
  document.getElementById('d-name').textContent = c.name;
  document.getElementById('d-dates').textContent = range(c);
  document.getElementById('d-location').textContent = [c.location, c.country ? `${flag(c.country)} ${countryName(c.country)}` : ''].filter(Boolean).join(' · ');
  const tags = [];
  if (c.manual) tags.push('Manual');
  else {
    if (c.type) tags.push(c.type);
    if (c.category) tags.push(c.category);
  }
  document.getElementById('d-tags').replaceChildren(...tags.map((t) => h('span', { class: `tag k-${t}` }, LABELS[t])));
  document.getElementById('d-sources').replaceChildren(
    ...(c.sources || []).map((s) => h('a', { href: s.url, target: '_blank', rel: 'noopener' }, `${s.name} ↗`)),
  );
  const clashes = clashesOf(c);
  const warn = document.getElementById('d-conflict');
  warn.hidden = !clashes.length;
  warn.textContent = clashes.length ? `Bu tarihlerde seçtiğin başka yarışma var: ${clashes.map((x) => x.name).join(', ')}` : '';
  dlg.showModal();
}

// ---------- export / import ----------

function download(name, type, text) {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function icsEscape(s) {
  return String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

function exportIcs() {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//xc-takvim//TR', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:XC Yarışmalarım'];
  for (const c of selected) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${c.id.replace(/[^a-zA-Z0-9:_-]/g, '')}@xc-takvim`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${c.start.replace(/-/g, '')}`,
      `DTEND;VALUE=DATE:${addDays(c.end, 1).replace(/-/g, '')}`,
      `SUMMARY:${icsEscape(c.name)}`,
      c.location ? `LOCATION:${icsEscape(c.location)}` : null,
      `DESCRIPTION:${icsEscape([LABELS[keyOf(c)], ...(c.sources || []).map((s) => `${s.name}: ${s.url}`)].join('\n'))}`,
      (c.sources || [])[0] ? `URL:${c.sources[0].url}` : null,
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  download('xc-yarismalarim.ics', 'text/calendar', lines.filter(Boolean).join('\r\n') + '\r\n');
}

// Excel export: ExcelJS is loaded only when the button is pressed
let excelLib = null;
function loadExcel() {
  if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
  excelLib ??= new Promise((resolve, reject) => {
    const sc = document.createElement('script');
    sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js';
    sc.onload = () => resolve(window.ExcelJS);
    sc.onerror = () => { excelLib = null; reject(new Error('exceljs')); };
    document.head.append(sc);
  });
  return excelLib;
}

// weekdays in the range that are not public holidays (half days count as half)
function leaveDays(c) {
  let n = 0;
  for (let d = c.start; d <= c.end; d = addDays(d, 1)) {
    const wd = parse(d).getDay();
    if (wd === 0 || wd === 6) continue;
    const hol = holidays.get(d);
    n += hol ? (hol.half ? 0.5 : 0) : 1;
  }
  return n;
}

const XL = {
  type: { Superfinal: 'C27C0E', PWC: '2456D6', PrePWC: '0F8F9F', Cat1: 'C8174A', Cat2: '52627A', NoCat: '8D97A8', Manual: '7C3AED' },
  weekendFill: 'E2EFDA', weekendInk: '375623',
  holidayFill: 'FFD966', holidayInk: '7F6000',
  halfFill: 'FFF2CC',
  headFill: 'F3F4F6', line: 'D9D9D9', ink: '1F2937', muted: '6B7280',
};
const DOW_TR = ['Pzr', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
const fill = (hex) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + hex } });
const thin = { style: 'thin', color: { argb: 'FF' + XL.line } };
const box = { top: thin, left: thin, bottom: thin, right: thin };

// consecutive holiday days with the same base name -> "30 Mart - 01 Nisan  Ramazan Bayramı"
function holidayRanges(from, to) {
  const fmt = new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: 'long' });
  const out = [];
  for (const [d, hol] of [...holidays].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (d < from || d > to) continue;
    for (const part of hol.name.split(' · ')) {
      const base = part.replace(/\s*\d+\.\s*Gün/, '').replace(/\s*\((tahmini|yarım gün)\)/g, '').trim();
      const last = out.find((r) => r.base === base && addDays(r.end, 1) === d);
      if (last) last.end = d;
      else out.push({ base, start: d, end: d, tentative: /tahmini/.test(part), half: /yarım gün/.test(part) });
    }
  }
  return out
    .sort((a, b) => a.start.localeCompare(b.start))
    .map((r) => ({
      when: r.start === r.end ? fmt.format(parse(r.start)) : `${fmt.format(parse(r.start))} - ${fmt.format(parse(r.end))}`,
      name: r.base + (r.half ? ' (yarım gün)' : '') + (r.tentative ? ' (tahmini)' : ''),
    }));
}

// shorter label for the timeline bars: drop years, "Season 2026", trailing separators
function shortName(name) {
  return (
    name
      .replace(/[-–,]?\s*season\s+\d{4}/gi, '')
      .replace(/\b(19|20)\d{2}\b/g, '')
      .replace(/\s*[,\-–]\s*(?=[,\-–]|$)/g, '')
      .replace(/\s{2,}/g, ' ')
      .replace(/^[\s,\-–]+|[\s,\-–]+$/g, '')
      .trim() || name
  );
}

function buildTimelineSheet(wb, list) {
  const ws = wb.addWorksheet('Takvim', {
    views: [{ showGridLines: false }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 },
  });
  ws.properties.defaultRowHeight = 18;
  ws.getColumn(1).width = 14;
  for (let c = 2; c <= 32; c++) ws.getColumn(c).width = 6.2;
  const base = { name: 'Calibri', size: 10, color: { argb: 'FF' + XL.ink } };
  const center = { horizontal: 'center', vertical: 'middle' };

  const first = monthStart(parse(list[0].start));
  const lastEnd = list.reduce((m, c) => (c.end > m ? c.end : m), list[0].end);
  const last = monthStart(parse(lastEnd));
  const usedKeys = new Set();
  let r = 1;

  const title = ws.getCell(r, 1);
  title.value = 'XC Yarışma Takvimi';
  title.font = { ...base, size: 14, bold: true };
  ws.getCell(r, 8).value = `Oluşturuldu: ${fmtDayY.format(new Date())}`;
  ws.getCell(r, 8).font = { ...base, color: { argb: 'FF' + XL.muted } };
  r += 2;

  for (let m = first; m <= last; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) {
    const daysInMonth = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
    const mFirst = iso(m);
    const mLast = iso(new Date(m.getFullYear(), m.getMonth(), daysInMonth));
    const dowRow = r;
    const numRow = r + 1;

    ws.mergeCells(dowRow, 1, numRow, 1);
    const label = ws.getCell(dowRow, 1);
    label.value = fmtMonth.format(m).replace(/^./, (ch) => ch.toLocaleUpperCase('tr'));
    label.font = { ...base, bold: true, size: 11 };
    label.alignment = { vertical: 'middle', horizontal: 'left' };

    for (let day = 1; day <= daysInMonth; day++) {
      const d = iso(new Date(m.getFullYear(), m.getMonth(), day));
      const wd = parse(d).getDay();
      const weekend = wd === 0 || wd === 6;
      const hol = holidays.get(d);
      const col = day + 1;

      const dc = ws.getCell(dowRow, col);
      dc.value = DOW_TR[wd];
      dc.alignment = center;
      dc.border = box;
      dc.font = { ...base, size: 9, color: { argb: 'FF' + (weekend ? XL.weekendInk : XL.muted) }, bold: weekend };
      dc.fill = fill(weekend ? XL.weekendFill : XL.headFill);

      const nc = ws.getCell(numRow, col);
      nc.value = day;
      nc.alignment = center;
      nc.border = box;
      nc.font = { ...base, bold: !!hol, color: { argb: 'FF' + (hol ? XL.holidayInk : XL.ink) } };
      if (hol) {
        nc.fill = fill(hol.half ? XL.halfFill : XL.holidayFill);
        nc.note = hol.name;
      } else if (weekend) nc.fill = fill(XL.weekendFill);
    }

    // competitions of this month, clipped to it and packed into lanes
    const events = list
      .filter((c) => c.start <= mLast && c.end >= mFirst)
      .sort((a, b) => a.start.localeCompare(b.start) || b.end.localeCompare(a.end));
    const laneEnds = [];
    for (const c of events) {
      const s = c.start < mFirst ? mFirst : c.start;
      const e = c.end > mLast ? mLast : c.end;
      let lane = laneEnds.findIndex((end) => end < s);
      if (lane === -1) lane = laneEnds.length;
      laneEnds[lane] = e;
      const row = numRow + 1 + lane;
      const c1 = parse(s).getDate() + 1;
      const c2 = parse(e).getDate() + 1;
      if (c2 > c1) ws.mergeCells(row, c1, row, c2);
      const cell = ws.getCell(row, c1);
      const key = keyOf(c);
      usedKeys.add(key);
      cell.value = shortName(c.name);
      cell.font = { ...base, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = fill(XL.type[key] || XL.type.NoCat);
      cell.alignment = { ...center, shrinkToFit: true };
      cell.border = { top: { style: 'thin', color: { argb: 'FFFFFFFF' } }, bottom: { style: 'thin', color: { argb: 'FFFFFFFF' } } };
      cell.note = [c.name, range(c), c.location, LABELS[key]].filter(Boolean).join('\n');
    }
    r = numRow + 1 + Math.max(laneEnds.length, 1) + 1; // lanes + one empty spacer row
  }

  // legend
  r += 1;
  ws.getCell(r, 1).value = 'Renkler';
  ws.getCell(r, 1).font = { ...base, bold: true };
  r += 1;
  const legend = [
    ...[...KEYS, 'Manual'].filter((k) => usedKeys.has(k)).map((k) => [XL.type[k], LEGEND_EXTRA[k] || LABELS[k]]),
    [XL.weekendFill, 'Hafta sonu'],
    [XL.holidayFill, 'Resmi tatil'],
    [XL.halfFill, 'Yarım gün (arife)'],
  ];
  for (const [hex, text] of legend) {
    ws.mergeCells(r, 2, r, 3);
    ws.getCell(r, 2).fill = fill(hex);
    ws.getCell(r, 2).border = box;
    ws.getCell(r, 4).value = text;
    ws.getCell(r, 4).font = base;
    r += 1;
  }

  // holidays in the period
  const hols = holidayRanges(iso(first), iso(new Date(last.getFullYear(), last.getMonth() + 1, 0)));
  if (hols.length) {
    r += 1;
    ws.getCell(r, 1).value = 'Resmi tatiller';
    ws.getCell(r, 1).font = { ...base, bold: true };
    r += 1;
    for (const h of hols) {
      ws.mergeCells(r, 2, r, 5);
      ws.getCell(r, 2).value = h.when;
      ws.getCell(r, 2).font = base;
      ws.mergeCells(r, 6, r, 14);
      ws.getCell(r, 6).value = h.name;
      ws.getCell(r, 6).font = base;
      r += 1;
    }
  }
}

function buildListSheet(wb, list) {
  const ws = wb.addWorksheet('Liste', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = [
    { header: 'Yarışma', key: 'name', width: 46 },
    { header: 'Başlangıç', key: 'start', width: 12, style: { numFmt: 'dd.mm.yyyy' } },
    { header: 'Bitiş', key: 'end', width: 12, style: { numFmt: 'dd.mm.yyyy' } },
    { header: 'Gün', key: 'days', width: 6 },
    { header: 'İzin (iş günü)', key: 'leave', width: 13 },
    { header: 'Yer', key: 'location', width: 30 },
    { header: 'Ülke', key: 'country', width: 7 },
    { header: 'Tür', key: 'type', width: 15 },
    { header: 'Kategori', key: 'category', width: 11 },
    { header: 'Çakışan seçimler', key: 'clash', width: 34 },
    { header: 'Denk gelen resmi tatiller', key: 'hols', width: 44 },
    { header: 'Link', key: 'link', width: 44 },
  ];
  for (const c of list) {
    const hols = [];
    for (let d = c.start; d <= c.end; d = addDays(d, 1)) if (holidays.has(d)) hols.push(`${fmtDay.format(parse(d))}: ${holidays.get(d).name}`);
    const url = (c.sources || [])[0]?.url;
    const row = ws.addRow({
      name: c.name,
      // ExcelJS writes Dates as UTC; build them at UTC midnight so the day doesn't shift
      start: new Date(`${c.start}T00:00:00Z`),
      end: new Date(`${c.end}T00:00:00Z`),
      days: Math.round((parse(c.end) - parse(c.start)) / 864e5) + 1,
      leave: leaveDays(c),
      location: c.location || '',
      country: countryName(c.country),
      type: LABELS[keyOf(c)],
      category: c.manual ? '' : LABELS[c.category] || '',
      clash: clashesOf(c).map((x) => x.name).join(', '),
      hols: hols.join(' · '),
      link: url ? { text: url, hyperlink: url } : '',
    });
    row.getCell('type').font = { bold: true, color: { argb: 'FF' + (XL.type[keyOf(c)] || XL.type.NoCat) } };
    if (url) row.getCell('link').font = { color: { argb: 'FF2563EB' }, underline: true };
  }
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: 'FF' + XL.ink } };
  head.eachCell((cell) => { cell.fill = fill(XL.headFill); cell.border = { bottom: thin }; });
  ws.autoFilter = { from: 'A1', to: 'L1' };
}

async function exportXlsx() {
  if (!selected.length) return alert('Önce takvime yarışma ekle.');
  const btn = document.getElementById('export-xlsx');
  btn.disabled = true;
  try {
    const ExcelJS = await loadExcel();
    const list = [...selected].sort((a, b) => a.start.localeCompare(b.start));
    const wb = new ExcelJS.Workbook();
    wb.creator = 'XC Yarışma Takvimi';
    buildTimelineSheet(wb, list);
    buildListSheet(wb, list);
    const buf = await wb.xlsx.writeBuffer();
    download(`xc-yarismalarim-${todayIso}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buf);
  } catch (err) {
    console.error(err);
    alert('Excel dosyası oluşturulamadı. İnternet bağlantını kontrol edip tekrar dene.');
  } finally {
    btn.disabled = false;
  }
}

function exportJson() {
  download('xc-takvim-yedek.json', 'application/json', JSON.stringify({ version: 1, selected }, null, 2));
}

async function importJson(file) {
  try {
    const data = JSON.parse(await file.text());
    const items = Array.isArray(data) ? data : data.selected;
    if (!Array.isArray(items)) throw new Error('format');
    const valid = items.filter((c) => c && c.id && c.name && /^\d{4}-\d{2}-\d{2}$/.test(c.start) && /^\d{4}-\d{2}-\d{2}$/.test(c.end));
    let added = 0;
    for (const c of valid) if (!selected.some((s) => s.id === c.id)) { selected.push(c); added++; }
    save();
    renderAll();
    alert(`${added} yarışma eklendi${valid.length - added ? `, ${valid.length - added} tanesi zaten vardı` : ''}.`);
  } catch {
    alert('Bu dosya okunamadı. "Yedekle" ile alınmış bir dosya seç.');
  }
}

// ---------- wiring ----------

function renderAll() {
  renderSelect();
  renderSelected();
  renderCalendar();
}

function wire() {
  document.getElementById('search').addEventListener('input', renderSelect);
  const hol = document.getElementById('show-holidays');
  hol.checked = showHolidays;
  hol.addEventListener('change', () => {
    showHolidays = hol.checked;
    save();
    renderLegend();
    renderCalendar();
  });
  countryPicker = new MultiSelect(document.getElementById('country-select'), {
    placeholder: 'Tüm ülkeler',
    labelledBy: 'country-label',
    onChange: (v) => {
      countries = v;
      save();
      renderSelect();
    },
  });
  compPicker = new Listbox(document.getElementById('comp-select'), {
    labelledBy: 'comp-label',
    emptyText: 'Filtreye uyan yarışma yok',
    onSelect: (id) => {
      const c = feed.find((x) => x.id === id);
      if (c) addCompetition(c);
    },
  });

  document.getElementById('prev').addEventListener('click', () => goTo(addMonths(cursor, -1)));
  document.getElementById('next').addEventListener('click', () => goTo(addMonths(cursor, 1)));
  document.getElementById('today').addEventListener('click', () => goTo(new Date()));
  document.getElementById('weeks').addEventListener('scroll', onCalendarScroll, { passive: true });
  for (const b of document.querySelectorAll('.view-toggle button')) b.addEventListener('click', () => setView(b.dataset.view));
  document.addEventListener('keydown', (e) => {
    if (document.querySelector('dialog[open]') || /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName) || document.activeElement?.closest('.dp, .lb')) return;
    if (e.key === 'ArrowLeft') document.getElementById('prev').click();
    if (e.key === 'ArrowRight') document.getElementById('next').click();
  });

  const form = document.getElementById('manual-form');
  const err = document.getElementById('manual-error');
  const dpEnd = new DatePicker(document.getElementById('dp-end'), { required: true, labelledBy: 'lbl-end', min: () => dpStart.value });
  const dpStart = new DatePicker(document.getElementById('dp-start'), {
    required: true,
    labelledBy: 'lbl-start',
    // the end follows the start until it is set later than it
    onChange: (v) => { if (v && (!dpEnd.value || dpEnd.value < v)) dpEnd.set(v, { silent: true }); },
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = form.name.value.trim();
    const start = dpStart.value;
    const end = dpEnd.value;
    const fail = (msg) => { err.textContent = msg; err.hidden = false; };
    if (!name) return form.name.focus();
    if (!start || !end) return fail('Başlangıç ve bitiş tarihini seç.');
    if (end < start) return fail('Bitiş tarihi başlangıçtan önce olamaz.');
    err.hidden = true;
    addCompetition({ id: `manual:${Date.now()}`, manual: true, name, start, end, location: form.location.value.trim(), category: null, type: null, sources: [] });
    form.reset();
    dpStart.set('', { silent: true });
    dpEnd.set('', { silent: true });
  });

  editEnd = new DatePicker(document.getElementById('d-dp-end'), { required: true, labelledBy: 'd-lbl-end', min: () => editStart.value });
  editStart = new DatePicker(document.getElementById('d-dp-start'), {
    required: true,
    labelledBy: 'd-lbl-start',
    onChange: (v) => { if (v && (!editEnd.value || editEnd.value < v)) editEnd.set(v, { silent: true }); },
  });
  document.getElementById('d-save').addEventListener('click', () => {
    const err = document.getElementById('d-edit-error');
    const name = document.getElementById('d-edit-name').value.trim();
    const start = editStart.value;
    const end = editEnd.value;
    const fail = (msg) => { err.textContent = msg; err.hidden = false; };
    if (!name) return fail('Ad boş olamaz.');
    if (!start || !end) return fail('Başlangıç ve bitiş tarihini seç.');
    if (end < start) return fail('Bitiş tarihi başlangıçtan önce olamaz.');
    const i = selected.findIndex((s) => s.id === detailId);
    if (i === -1) return;
    selected[i] = { ...selected[i], name, start, end, location: document.getElementById('d-edit-location').value.trim() };
    save();
    document.getElementById('detail').close();
    renderAll();
    goTo(parse(start));
  });
  document.getElementById('d-remove').addEventListener('click', () => {
    document.getElementById('detail').close();
    if (detailId) removeCompetition(detailId);
  });
  document.getElementById('detail').addEventListener('click', (e) => {
    // close on a click on the backdrop only (the dialog's own padding is part of the dialog)
    if (e.target !== e.currentTarget) return;
    const r = e.currentTarget.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) e.currentTarget.close();
  });

  document.getElementById('export-ics').addEventListener('click', exportIcs);
  document.getElementById('export-xlsx').addEventListener('click', exportXlsx);
  document.getElementById('export-json').addEventListener('click', exportJson);
  document.getElementById('import-json').addEventListener('change', (e) => {
    if (e.target.files[0]) importJson(e.target.files[0]);
    e.target.value = '';
  });
}

(async function init() {
  renderLegend();
  wire();
  renderAll();
  await Promise.all([loadFeed(), loadHolidays()]);
  renderChips();
  renderCountries();
  renderAll();
  if (view === 'scroll') goTo(cursor, false);
})();
