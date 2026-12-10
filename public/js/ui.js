// Small UI toolkit: safe HTML templating, icons, formatting, toasts and modals.
// Every value placed in a template is HTML-escaped unless it is explicitly marked as safe,
// so data coming from the database can never inject markup or scripts (XSS protection).

class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Safe(String(s));

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ESC[c]);

function render(v) {
  if (v === null || v === undefined || v === false) return '';
  if (v instanceof Safe) return v.s;
  if (Array.isArray(v)) return v.map(render).join('');
  return esc(v);
}

// Tagged template: html`<p>${userText}</p>` escapes userText.
export function html(strings, ...values) {
  let out = strings[0];
  values.forEach((v, i) => { out += render(v) + strings[i + 1]; });
  return new Safe(out);
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const mount = (el, content) => { el.innerHTML = String(content); return el; };

// ── Icons (stroke icons, 24px grid) ──
const P = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  briefcase: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  building: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2M10 21v-3h4v3"/>',
  shield: '<path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  activity: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  flask: '<path d="M9 3h6M10 3v6L4.5 18.5A2 2 0 0 0 6.2 21.5h11.6a2 2 0 0 0 1.7-3L14 9V3"/><path d="M7.5 15h9"/>',
  logout: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H3"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  send: '<path d="M21 3 10 14M21 3l-7 18-4-7-7-4z"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
  terminal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3M13 15h4"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  zap: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  archive: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m14 6 4 4"/>',
  graduation: '<path d="M2 9 12 4l10 5-10 5z"/><path d="M6 11v5c3 2.5 9 2.5 12 0v-5M22 9v6"/>',
  database: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'
};
export const icon = (name) => raw(`<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || P.info}</svg>`);

// ── Domain vocabulary ──
export const ROLE = {
  student: { label: 'Student', color: 'lavender', icon: 'graduation' },
  coordinator: { label: 'Internship Coordinator', color: 'sky', icon: 'briefcase' },
  administrator: { label: 'Administrator', color: 'peach', icon: 'shield' },
  academic_supervisor: { label: 'Academic Supervisor', color: 'mint', icon: 'file' },
  company_supervisor: { label: 'Company Supervisor', color: 'butter', icon: 'building' }
};
export const roleLabel = (r) => (ROLE[r] ? ROLE[r].label : r);
export const pretty = (s) => String(s || '').replace(/_/g, ' ');
export const status = (s) => html`<span class="status s-${s}">${pretty(s)}</span>`;
export const initials = (name = '?') => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
export const avatar = (name, role) => {
  const c = (ROLE[role] || ROLE.student).color;
  return html`<span class="avatar" style="background:var(--${c});color:var(--${c}-ink)">${initials(name)}</span>`;
};
export const shortId = (id) => (id ? `…${String(id).slice(-6)}` : '—');

const dtf = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const dttf = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export const date = (d) => (d ? dtf.format(new Date(d)) : '—');
export const dateTime = (d) => (d ? dttf.format(new Date(d)) : '—');
export const isoDay = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
export function ago(d) {
  if (!d) return '—';
  const s = (Date.now() - new Date(d).getTime()) / 1000;
  const fut = s < 0; const a = Math.abs(s);
  const [n, u] = a < 60 ? [a, 'second'] : a < 3600 ? [a / 60, 'minute'] : a < 86400 ? [a / 3600, 'hour'] : [a / 86400, 'day'];
  const v = Math.round(n);
  return fut ? `in ${v} ${u}${v === 1 ? '' : 's'}` : `${v} ${u}${v === 1 ? '' : 's'} ago`;
}

// Cover colours for cards, chosen deterministically from a string.
const COVERS = ['lavender', 'sky', 'peach', 'mint', 'butter', 'rose'];
export const coverFor = (key) => {
  let h = 0; for (const ch of String(key)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return COVERS[h % COVERS.length];
};

// ── Animated numbers ──
export function countUp(root = document) {
  $$('[data-count]', root).forEach((el) => {
    const target = Number(el.dataset.count) || 0;
    const decimals = (String(el.dataset.count).split('.')[1] || '').length;
    const t0 = performance.now(); const dur = 900;
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur); const e = 1 - (1 - k) ** 3;
      el.textContent = (target * e).toFixed(decimals);
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  // bars and rings animate from 0 once they are in the DOM
  requestAnimationFrame(() => requestAnimationFrame(() => {
    $$('[data-w]', root).forEach((el) => { el.style.width = `${el.dataset.w}%`; });
    $$('[data-p]', root).forEach((el) => { el.style.setProperty('--p', el.dataset.p); });
  }));
}

// ── Toasts ──
export function toast(message, { code, kind = 'ok' } = {}) {
  const box = $('#toasts');
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.innerHTML = String(html`${code ? html`<span class="code">${code}</span>` : ''}<span>${message}</span>`);
  box.appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 320); }, 3600);
}
export function toastError(err) {
  const detail = err.details && err.details.length ? `: ${err.details.map((d) => d.message).join(' ')}` : '';
  toast(`${err.message}${detail}`, { code: err.status || 'ERR', kind: 'err' });
}

// ── Modal ──
// openModal returns a promise that resolves with the value passed to close().
export function openModal({ title, subtitle, body, foot, wide = false, onMount }) {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'overlay';
    overlay.innerHTML = String(html`
      <div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${title}">
        <div class="modal-head">
          <div><h2>${title}</h2>${subtitle ? html`<p>${subtitle}</p>` : ''}</div>
          <button class="icon-btn" data-close aria-label="Close">${icon('x')}</button>
        </div>
        <div class="modal-body">${body}</div>
        ${foot ? html`<div class="modal-foot">${foot}</div>` : ''}
      </div>`);
    const close = (value) => {
      overlay.style.animation = 'fade .2s ease reverse both';
      setTimeout(() => overlay.remove(), 180);
      document.removeEventListener('keydown', onKey);
      resolve(value);
    };
    const onKey = (e) => { if (e.key === 'Escape') close(null); };
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay || e.target.closest('[data-close]')) close(null);
    });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(overlay);
    const first = overlay.querySelector('input, select, textarea');
    if (first) setTimeout(() => first.focus(), 60);
    if (onMount) onMount(overlay, close);
  });
}

// Reads a form into a plain object. Empty strings are dropped so optional fields stay optional.
export function formData(form) {
  const out = {};
  for (const [k, v] of new FormData(form).entries()) {
    const val = typeof v === 'string' ? v.trim() : v;
    if (val !== '') out[k] = val;
  }
  return out;
}

// Shows express-validator field errors next to their inputs.
export function showFieldErrors(form, err) {
  $$('.field', form).forEach((f) => { f.classList.remove('invalid'); const e = $('.err', f); if (e) e.remove(); });
  (err.details || []).forEach((d) => {
    const input = form.querySelector(`[name="${CSS.escape(String(d.field).split('.')[0].split('[')[0])}"]`);
    const field = input && input.closest('.field');
    if (field) {
      field.classList.add('invalid');
      field.insertAdjacentHTML('beforeend', String(html`<span class="err">${d.message}</span>`));
    }
  });
}

export const setLoading = (btn, on) => { if (btn) { btn.classList.toggle('loading', on); btn.disabled = on; } };

export const empty = (text, ic = 'folder') => html`<div class="empty">${icon(ic)}<div>${text}</div></div>`;
export const skeleton = (n = 3, h = 120) => html`<div class="cards">${Array.from({ length: n }, () => html`<div class="skel" style="height:${h}px"></div>`)}</div>`;
