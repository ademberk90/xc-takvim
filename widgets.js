'use strict';

// Two small UI widgets, styled after the agent portal's v2 fields:
//   DatePicker – a trigger showing "Cmt 13.12.2026" and a month calendar popover
//   Listbox    – a dropdown whose list opens under the trigger, grouped under headings

const ICON = {
  calendar:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4M8 14h.01M12 14h.01M16 14h.01M8 17.5h.01M12 17.5h.01"/></svg>',
  left: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>',
  right: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
  chevron: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
};

const wPad = (n) => String(n).padStart(2, '0');
const wIso = (d) => `${d.getFullYear()}-${wPad(d.getMonth() + 1)}-${wPad(d.getDate())}`;
const wParse = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
};

// close a popover on outside click / Escape; one open at a time
let openWidget = null;
document.addEventListener('pointerdown', (e) => {
  if (openWidget && !openWidget.root.contains(e.target)) openWidget.close();
});

// keep a popover inside the viewport horizontally
function placePopover(root, pop) {
  pop.style.left = '0';
  pop.style.right = 'auto';
  const r = pop.getBoundingClientRect();
  if (r.right > window.innerWidth - 8) {
    pop.style.left = 'auto';
    pop.style.right = '0';
  }
}

class DatePicker {
  constructor(root, { placeholder = 'Tarih seç', required = false, min = null, onChange = null, labelledBy = null } = {}) {
    this.root = root;
    this.required = required;
    this.minFn = typeof min === 'function' ? min : () => min;
    this.onChange = onChange;
    this.placeholder = placeholder;
    this.value = '';
    this.month = null;
    this.focusDay = null;

    root.classList.add('dp');
    root.innerHTML = `
      <button type="button" class="dp-trigger" aria-haspopup="dialog" aria-expanded="false">
        <span class="dp-value"></span>${ICON.calendar}
      </button>
      <div class="dp-pop" role="dialog" aria-label="Tarih seç" hidden>
        <div class="dp-head">
          <button type="button" class="dp-nav" data-step="-1" aria-label="Önceki ay">${ICON.left}</button>
          <span class="dp-caption" aria-live="polite"></span>
          <button type="button" class="dp-nav" data-step="1" aria-label="Sonraki ay">${ICON.right}</button>
        </div>
        <div class="dp-weekdays" aria-hidden="true"><span>Pt</span><span>Sa</span><span>Ça</span><span>Pe</span><span>Cu</span><span>Ct</span><span>Pz</span></div>
        <div class="dp-grid" role="grid"></div>
        <div class="dp-foot">
          <button type="button" class="dp-link dp-today">Bugün</button>
          <button type="button" class="dp-link dp-clear">Temizle</button>
        </div>
      </div>`;
    this.trigger = root.querySelector('.dp-trigger');
    if (labelledBy) this.trigger.setAttribute('aria-labelledby', labelledBy);
    this.pop = root.querySelector('.dp-pop');
    this.grid = root.querySelector('.dp-grid');

    this.trigger.addEventListener('click', () => (this.pop.hidden ? this.open() : this.close()));
    root.querySelectorAll('.dp-nav').forEach((b) =>
      b.addEventListener('click', () => {
        this.month = new Date(this.month.getFullYear(), this.month.getMonth() + Number(b.dataset.step), 1);
        this.focusDay = null;
        this.renderGrid();
      }),
    );
    root.querySelector('.dp-today').addEventListener('click', () => this.pick(wIso(new Date())));
    root.querySelector('.dp-clear').addEventListener('click', () => this.pick(''));
    this.grid.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-day]');
      if (b && !b.disabled) this.pick(b.dataset.day);
    });
    this.grid.addEventListener('keydown', (e) => this.onGridKey(e));
    root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !this.pop.hidden) {
        e.preventDefault(); // inside a <dialog>, Escape would close the whole dialog
        e.stopPropagation();
        this.close();
        this.trigger.focus();
      }
    });
    this.renderTrigger();
  }

  get min() {
    return this.minFn() || '';
  }

  set(value, { silent = false } = {}) {
    this.value = value || '';
    this.renderTrigger();
    if (!silent && this.onChange) this.onChange(this.value);
  }

  pick(day) {
    if (day && this.min && day < this.min) return;
    this.set(day);
    this.close();
    this.trigger.focus();
  }

  open() {
    if (openWidget && openWidget !== this) openWidget.close();
    openWidget = this;
    const base = wParse(this.value) || wParse(this.min) || new Date();
    this.month = new Date(base.getFullYear(), base.getMonth(), 1);
    this.focusDay = this.value || (this.min && this.min > wIso(new Date()) ? this.min : wIso(new Date()));
    this.renderGrid();
    this.root.querySelector('.dp-clear').hidden = this.required || !this.value;
    const todayIso = wIso(new Date());
    this.root.querySelector('.dp-today').disabled = Boolean(this.min && todayIso < this.min);
    this.pop.hidden = false;
    this.trigger.setAttribute('aria-expanded', 'true');
    placePopover(this.root, this.pop);
    this.grid.querySelector('button[tabindex="0"]')?.focus();
  }

  close() {
    if (this.pop.hidden) return;
    this.pop.hidden = true;
    this.trigger.setAttribute('aria-expanded', 'false');
    if (openWidget === this) openWidget = null;
  }

  renderTrigger() {
    const d = wParse(this.value);
    const span = this.root.querySelector('.dp-value');
    if (!d) {
      span.textContent = this.placeholder;
      span.classList.add('placeholder');
      return;
    }
    const wd = new Intl.DateTimeFormat('tr-TR', { weekday: 'short' }).format(d);
    span.textContent = `${wd} ${wPad(d.getDate())}.${wPad(d.getMonth() + 1)}.${d.getFullYear()}`;
    span.classList.remove('placeholder');
  }

  renderGrid() {
    const m = this.month;
    this.root.querySelector('.dp-caption').textContent = new Intl.DateTimeFormat('tr-TR', { month: 'long', year: 'numeric' }).format(m);
    const offset = (m.getDay() + 6) % 7;
    const start = new Date(m.getFullYear(), m.getMonth(), 1 - offset);
    const today = wIso(new Date());
    const min = this.min;
    // keep the roving focus inside the shown month
    const inShown = (s) => s && s.slice(0, 7) === wIso(m).slice(0, 7);
    if (!inShown(this.focusDay)) this.focusDay = inShown(this.value) ? this.value : wIso(m);
    const rows = [];
    for (let w = 0; w < 6; w++) {
      const cells = [];
      for (let i = 0; i < 7; i++) {
        const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7 + i);
        const s = wIso(d);
        const cls = ['dp-day'];
        if (d.getMonth() !== m.getMonth()) cls.push('outside');
        if (s === today) cls.push('today');
        if (s === this.value) cls.push('selected');
        const disabled = Boolean(min && s < min);
        cells.push(
          `<button type="button" role="gridcell" class="${cls.join(' ')}" data-day="${s}" tabindex="${s === this.focusDay ? 0 : -1}"` +
            `${disabled ? ' disabled' : ''} aria-selected="${s === this.value}" aria-label="${d.toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}">${d.getDate()}</button>`,
        );
      }
      rows.push(`<div class="dp-week" role="row">${cells.join('')}</div>`);
    }
    this.grid.innerHTML = rows.join('');
  }

  onGridKey(e) {
    const steps = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (!(e.key in steps) && e.key !== 'PageUp' && e.key !== 'PageDown') return;
    e.preventDefault();
    const cur = wParse(this.focusDay) || this.month;
    let next;
    if (e.key === 'PageUp' || e.key === 'PageDown') next = new Date(cur.getFullYear(), cur.getMonth() + (e.key === 'PageUp' ? -1 : 1), cur.getDate());
    else next = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() + steps[e.key]);
    this.focusDay = wIso(next);
    if (next.getMonth() !== this.month.getMonth() || next.getFullYear() !== this.month.getFullYear()) {
      this.month = new Date(next.getFullYear(), next.getMonth(), 1);
    }
    this.renderGrid();
    this.grid.querySelector(`button[data-day="${this.focusDay}"]`)?.focus();
  }
}

// Listbox: options = [{ value, label, meta?, group?, color?, disabled?, checked? }]
class Listbox {
  constructor(root, { placeholder = 'Seç…', emptyText = 'Seçenek yok', onSelect = null, labelledBy = null } = {}) {
    this.root = root;
    this.placeholder = placeholder;
    this.emptyText = emptyText;
    this.onSelect = onSelect;
    this.options = [];
    this.active = -1;
    this.uid = `lb-${Math.random().toString(36).slice(2, 8)}`;

    root.classList.add('lb');
    root.innerHTML = `
      <button type="button" class="lb-trigger" aria-haspopup="listbox" aria-expanded="false" aria-controls="${this.uid}">
        <span class="lb-value placeholder"></span>${ICON.chevron}
      </button>
      <div class="lb-pop" hidden><ul class="lb-list" role="listbox" id="${this.uid}" tabindex="-1"></ul></div>`;
    this.trigger = root.querySelector('.lb-trigger');
    if (labelledBy) this.trigger.setAttribute('aria-labelledby', labelledBy);
    this.pop = root.querySelector('.lb-pop');
    this.list = root.querySelector('.lb-list');
    root.querySelector('.lb-value').textContent = placeholder;

    this.trigger.addEventListener('click', () => (this.pop.hidden ? this.open() : this.close()));
    this.trigger.addEventListener('keydown', (e) => {
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && this.pop.hidden) {
        e.preventDefault();
        this.open();
      }
    });
    this.list.addEventListener('click', (e) => {
      const li = e.target.closest('li[data-index]');
      if (li) this.choose(Number(li.dataset.index));
    });
    this.list.addEventListener('pointermove', (e) => {
      const li = e.target.closest('li[data-index]');
      if (li && !li.hasAttribute('aria-disabled')) this.setActive(Number(li.dataset.index), false);
    });
    this.list.addEventListener('keydown', (e) => this.onKey(e));
    root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !this.pop.hidden) {
        e.preventDefault(); // inside a <dialog>, Escape would close the whole dialog
        e.stopPropagation();
        this.close();
        this.trigger.focus();
      }
    });
  }

  setOptions(options, placeholder) {
    this.options = options;
    if (placeholder) this.placeholder = placeholder;
    this.root.querySelector('.lb-value').textContent = this.placeholder;
    this.trigger.disabled = false;
    if (!this.pop.hidden) this.renderList();
  }

  open() {
    if (openWidget && openWidget !== this) openWidget.close();
    openWidget = this;
    this.renderList();
    this.pop.hidden = false;
    this.trigger.setAttribute('aria-expanded', 'true');
    this.setActive(this.options.findIndex((o) => !o.disabled), true);
    this.list.focus({ preventScroll: true });
  }

  close() {
    if (this.pop.hidden) return;
    this.pop.hidden = true;
    this.trigger.setAttribute('aria-expanded', 'false');
    if (openWidget === this) openWidget = null;
  }

  renderList() {
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    if (!this.options.length) {
      this.list.innerHTML = `<li class="lb-empty">${esc(this.emptyText)}</li>`;
      return;
    }
    let html = '';
    let group = null;
    const sizes = new Map();
    for (const o of this.options) if (o.group) sizes.set(o.group, (sizes.get(o.group) || 0) + 1);
    this.options.forEach((o, i) => {
      if (o.group && o.group !== group) {
        group = o.group;
        html += `<li class="lb-group" role="presentation"><span>${esc(group)}</span><span class="lb-group-n">${sizes.get(group)}</span></li>`;
      }
      html +=
        `<li role="option" id="${this.uid}-${i}" data-index="${i}" class="lb-item${o.checked ? ' checked' : ''}"` +
        ` aria-selected="${Boolean(o.checked)}"${o.disabled ? ' aria-disabled="true"' : ''}>` +
        `<span class="lb-dot ${o.color || ''}"></span>` +
        `<span class="lb-text"><span class="lb-label">${esc(o.label)}</span>${o.meta ? `<span class="lb-meta">${esc(o.meta)}</span>` : ''}</span>` +
        `${o.checked ? ICON.check : ''}</li>`;
    });
    this.list.innerHTML = html;
  }

  setActive(i, scroll) {
    this.list.querySelector('.lb-item.active')?.classList.remove('active');
    this.active = i;
    const li = this.list.querySelector(`li[data-index="${i}"]`);
    if (!li) return this.list.removeAttribute('aria-activedescendant');
    li.classList.add('active');
    this.list.setAttribute('aria-activedescendant', li.id);
    if (scroll) li.scrollIntoView({ block: 'nearest' });
  }

  move(dir) {
    if (!this.options.length) return;
    let i = this.active;
    for (let n = 0; n < this.options.length; n++) {
      i = (i + dir + this.options.length) % this.options.length;
      if (!this.options[i].disabled) return this.setActive(i, true);
    }
  }

  onKey(e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); this.move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); this.move(-1); }
    else if (e.key === 'Home') { e.preventDefault(); this.active = -1; this.move(1); }
    else if (e.key === 'End') { e.preventDefault(); this.active = this.options.length; this.move(-1); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.choose(this.active); }
    else if (e.key === 'Tab') this.close();
  }

  choose(i) {
    const o = this.options[i];
    if (!o || o.disabled) return;
    this.close();
    this.trigger.focus();
    if (this.onSelect) this.onSelect(o.value);
  }
}

// MultiSelect: options = [{ value, label, meta? , icon? }]; the value is a Set (empty = no filter)
class MultiSelect {
  constructor(root, { placeholder = 'Tümü', onChange = null, labelledBy = null } = {}) {
    this.root = root;
    this.placeholder = placeholder;
    this.onChange = onChange;
    this.options = [];
    this.value = new Set();
    this.active = -1;
    this.uid = `ms-${Math.random().toString(36).slice(2, 8)}`;

    root.classList.add('lb', 'ms');
    root.innerHTML = `
      <div class="ms-trigger" role="combobox" tabindex="0" aria-haspopup="listbox" aria-expanded="false" aria-controls="${this.uid}">
        <span class="ms-chips"></span>${ICON.chevron}
      </div>
      <div class="lb-pop" hidden>
        <ul class="lb-list" role="listbox" aria-multiselectable="true" id="${this.uid}" tabindex="-1"></ul>
        <div class="ms-foot"><span class="ms-count"></span><button type="button" class="dp-link ms-clear">Temizle</button></div>
      </div>`;
    this.trigger = root.querySelector('.ms-trigger');
    if (labelledBy) this.trigger.setAttribute('aria-labelledby', labelledBy);
    this.pop = root.querySelector('.lb-pop');
    this.list = root.querySelector('.lb-list');

    this.trigger.addEventListener('click', (e) => {
      const x = e.target.closest('.ms-chip-x');
      if (x) {
        e.stopPropagation();
        this.toggle(x.dataset.value);
        return;
      }
      this.pop.hidden ? this.open() : this.close();
    });
    this.trigger.addEventListener('keydown', (e) => {
      if (['ArrowDown', 'Enter', ' '].includes(e.key)) {
        e.preventDefault();
        this.open();
      } else if (e.key === 'Backspace' && this.value.size) {
        this.toggle([...this.value].pop());
      }
    });
    this.list.addEventListener('click', (e) => {
      const li = e.target.closest('li[data-index]');
      if (li) this.toggle(this.options[Number(li.dataset.index)].value, true);
    });
    this.list.addEventListener('pointermove', (e) => {
      const li = e.target.closest('li[data-index]');
      if (li) this.setActive(Number(li.dataset.index), false);
    });
    this.list.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); this.setActive(Math.min(this.active + 1, this.options.length - 1), true); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); this.setActive(Math.max(this.active - 1, 0), true); }
      else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (this.options[this.active]) this.toggle(this.options[this.active].value, true); }
      else if (e.key === 'Tab') this.close();
    });
    root.querySelector('.ms-clear').addEventListener('click', () => {
      this.value.clear();
      this.changed(true);
    });
    root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !this.pop.hidden) {
        e.preventDefault(); // inside a <dialog>, Escape would close the whole dialog
        e.stopPropagation();
        this.close();
        this.trigger.focus();
      }
    });
  }

  setOptions(options, value) {
    this.options = options;
    if (value) this.value = new Set(value);
    this.renderChips();
    if (!this.pop.hidden) this.renderList();
  }

  toggle(v, keepOpen = false) {
    this.value.has(v) ? this.value.delete(v) : this.value.add(v);
    this.changed(keepOpen);
  }

  changed(keepOpen) {
    this.renderChips();
    if (keepOpen && !this.pop.hidden) {
      const a = this.active;
      this.renderList();
      this.setActive(a, false);
    }
    if (this.onChange) this.onChange(new Set(this.value));
  }

  open() {
    if (openWidget && openWidget !== this) openWidget.close();
    openWidget = this;
    this.renderList();
    this.pop.hidden = false;
    this.trigger.setAttribute('aria-expanded', 'true');
    this.setActive(0, true);
    this.list.focus({ preventScroll: true });
  }

  close() {
    if (this.pop.hidden) return;
    this.pop.hidden = true;
    this.trigger.setAttribute('aria-expanded', 'false');
    if (openWidget === this) openWidget = null;
  }

  renderChips() {
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    const box = this.root.querySelector('.ms-chips');
    const chosen = this.options.filter((o) => this.value.has(o.value));
    box.innerHTML = chosen.length
      ? chosen
          .map(
            (o) =>
              `<span class="ms-chip">${o.icon ? `<span class="ms-icon">${o.icon}</span>` : ''}${esc(o.label)}` +
              `<button type="button" class="ms-chip-x" data-value="${esc(o.value)}" aria-label="${esc(o.label)} kaldır">✕</button></span>`,
          )
          .join('')
      : `<span class="lb-value placeholder">${esc(this.placeholder)}</span>`;
  }

  renderList() {
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    this.list.innerHTML = this.options
      .map((o, i) => {
        const on = this.value.has(o.value);
        return (
          `<li role="option" id="${this.uid}-${i}" data-index="${i}" class="lb-item ms-item${on ? ' checked' : ''}" aria-selected="${on}">` +
          `<span class="ms-box">${on ? ICON.check : ''}</span>` +
          `${o.icon ? `<span class="ms-icon">${o.icon}</span>` : ''}` +
          `<span class="lb-label">${esc(o.label)}</span>${o.meta ? `<span class="ms-meta">${esc(o.meta)}</span>` : ''}</li>`
        );
      })
      .join('');
    this.root.querySelector('.ms-count').textContent = this.value.size ? `${this.value.size} seçili` : 'Hepsi gösteriliyor';
    this.root.querySelector('.ms-clear').hidden = !this.value.size;
  }

  setActive(i, scroll) {
    this.list.querySelector('.lb-item.active')?.classList.remove('active');
    this.active = i;
    const li = this.list.querySelector(`li[data-index="${i}"]`);
    if (!li) return;
    li.classList.add('active');
    this.list.setAttribute('aria-activedescendant', li.id);
    if (scroll) li.scrollIntoView({ block: 'nearest' });
  }
}
