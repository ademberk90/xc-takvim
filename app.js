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
const STORE = { selected: 'xc.selected.v1', filters: 'xc.filters.v1', holidays: 'xc.holidays.v1', view: 'xc.view.v1' };

const fmtMonth = new Intl.DateTimeFormat('tr-TR', { month: 'long', year: 'numeric' });
const fmtDay = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' });
const fmtDayY = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });
const fmtStamp = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });

// ---------- state ----------

let feed = []; // competitions from data/competitions.json
let byAlias = new Map(); // any source id -> feed competition
let selected = load(STORE.selected, []); // snapshots, so past/removed events still show
let filters = new Set(load(STORE.filters, KEYS));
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

function renderSelect() {
  const q = document.getElementById('search').value.trim().toLocaleLowerCase('tr');
  const list = feed.filter(
    (c) =>
      filters.has(keyOf(c)) &&
      (!q || `${c.name} ${c.location} ${c.country}`.toLocaleLowerCase('tr').includes(q)),
  );
  const sel = document.getElementById('comp-select');
  const groups = new Map();
  for (const c of list) {
    const label = fmtMonth.format(parse(c.start));
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(c);
  }
  const placeholder = h(
    'option',
    { value: '', selected: true },
    list.length ? 'Takvime eklemek için seç…' : feed.length ? 'Filtreye uyan yarışma yok' : 'Liste boş',
  );
  sel.replaceChildren(
    placeholder,
    ...[...groups].map(([label, cs]) =>
      h(
        'optgroup',
        { label },
        cs.map((c) => {
          const added = isSelected(c);
          const tag = c.type ? ` [${LABELS[c.type]}]` : ` [${LABELS[c.category]}]`;
          return h(
            'option',
            { value: c.id, disabled: added },
            `${added ? '✓ ' : ''}${range(c)} · ${c.name}${c.location ? ' — ' + c.location : ''}${tag}`,
          );
        }),
      ),
    ),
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
function openDetail(c) {
  detailId = c.id;
  const dlg = document.getElementById('detail');
  document.getElementById('d-name').textContent = c.name;
  document.getElementById('d-dates').textContent = range(c);
  document.getElementById('d-location').textContent = [c.location, c.country && !c.location?.includes(c.country) ? c.country : ''].filter(Boolean).join(' · ');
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

// Excel export: SheetJS is loaded only when the button is pressed
let xlsxLib = null;
function loadXlsx() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  xlsxLib ??= new Promise((resolve, reject) => {
    const sc = document.createElement('script');
    sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
    sc.onload = () => resolve(window.XLSX);
    sc.onerror = () => { xlsxLib = null; reject(new Error('xlsx')); };
    document.head.append(sc);
  });
  return xlsxLib;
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

async function exportXlsx() {
  if (!selected.length) return alert('Önce takvime yarışma ekle.');
  const btn = document.getElementById('export-xlsx');
  btn.disabled = true;
  try {
    const XLSX = await loadXlsx();
    const rows = [...selected]
      .sort((a, b) => a.start.localeCompare(b.start))
      .map((c) => {
        const hols = [];
        for (let d = c.start; d <= c.end; d = addDays(d, 1)) if (holidays.has(d)) hols.push(`${fmtDay.format(parse(d))}: ${holidays.get(d).name}`);
        return {
          'Yarışma': c.name,
          'Başlangıç': parse(c.start),
          'Bitiş': parse(c.end),
          'Gün': Math.round((parse(c.end) - parse(c.start)) / 864e5) + 1,
          'İzin (iş günü)': leaveDays(c),
          'Yer': c.location || '',
          'Ülke': c.country || '',
          'Tür': LABELS[keyOf(c)],
          'Kategori': c.manual ? '' : LABELS[c.category] || '',
          'Çakışan seçimler': clashesOf(c).map((x) => x.name).join(', '),
          'Denk gelen resmi tatiller': hols.join(' · '),
          'Link': (c.sources || [])[0]?.url || '',
          'Diğer kaynaklar': (c.sources || []).slice(1).map((s) => s.url).join(' '),
        };
      });
    const ws = XLSX.utils.json_to_sheet(rows, { cellDates: true });
    const range = XLSX.utils.decode_range(ws['!ref']);
    for (let r = 1; r <= range.e.r; r++) {
      for (const col of [1, 2]) {
        const cell = ws[XLSX.utils.encode_cell({ r, c: col })];
        if (cell) cell.z = 'dd.mm.yyyy';
      }
      const link = ws[XLSX.utils.encode_cell({ r, c: 11 })];
      if (link && link.v) link.l = { Target: link.v };
    }
    ws['!cols'] = [44, 12, 12, 6, 12, 30, 7, 15, 12, 34, 44, 44, 44].map((wch) => ({ wch }));
    ws['!autofilter'] = { ref: ws['!ref'] };
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Yarışmalarım');
    XLSX.writeFile(wb, `xc-yarismalarim-${todayIso}.xlsx`, { cellDates: true });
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
  document.getElementById('comp-select').addEventListener('change', (e) => {
    const c = feed.find((x) => x.id === e.target.value);
    if (c) addCompetition(c);
  });

  document.getElementById('prev').addEventListener('click', () => goTo(addMonths(cursor, -1)));
  document.getElementById('next').addEventListener('click', () => goTo(addMonths(cursor, 1)));
  document.getElementById('today').addEventListener('click', () => goTo(new Date()));
  document.getElementById('weeks').addEventListener('scroll', onCalendarScroll, { passive: true });
  for (const b of document.querySelectorAll('.view-toggle button')) b.addEventListener('click', () => setView(b.dataset.view));
  document.addEventListener('keydown', (e) => {
    if (document.querySelector('dialog[open]') || /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName)) return;
    if (e.key === 'ArrowLeft') document.getElementById('prev').click();
    if (e.key === 'ArrowRight') document.getElementById('next').click();
  });

  const form = document.getElementById('manual-form');
  const err = document.getElementById('manual-error');
  form.start.addEventListener('change', () => { if (!form.end.value || form.end.value < form.start.value) form.end.value = form.start.value; });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = form.name.value.trim();
    const start = form.start.value;
    const end = form.end.value;
    if (!name || !start || !end) return;
    if (end < start) {
      err.textContent = 'Bitiş tarihi başlangıçtan önce olamaz.';
      err.hidden = false;
      return;
    }
    err.hidden = true;
    addCompetition({ id: `manual:${Date.now()}`, manual: true, name, start, end, location: form.location.value.trim(), category: null, type: null, sources: [] });
    form.reset();
  });

  document.getElementById('d-remove').addEventListener('click', () => {
    document.getElementById('detail').close();
    if (detailId) removeCompetition(detailId);
  });
  document.getElementById('detail').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) e.currentTarget.close(); // click on backdrop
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
  renderAll();
  if (view === 'scroll') goTo(cursor, false);
})();
