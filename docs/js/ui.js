// Utilidades de interfaz: escape HTML, formato de moneda/fechas, toasts y sonido.

const CFG = window.APP_CONFIG;

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

/** Escapa texto para insertarlo en HTML. Usar SIEMPRE con datos del servidor. */
export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const usd = new Intl.NumberFormat(CFG.LOCALE, { style: 'currency', currency: CFG.MONEDA });
export const fmtMoney = n => usd.format(Number(n) || 0);

const num = new Intl.NumberFormat(CFG.LOCALE, { maximumFractionDigits: 2 });
export const fmtNum = n => num.format(Number(n) || 0);

/** "2026-11-29 23:40:00" → "29/11 23:40" ; "2026-11-29" → "29/11/2026" */
export function fmtFecha(s, { conAnio = false } = {}) {
  if (!s) return '';
  const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
  if (!m) return String(s);
  const [, y, mo, d, hh, mm] = m;
  if (!hh) return `${d}/${mo}/${y}`;
  return `${d}/${mo}${conAnio ? '/' + y : ''} ${hh}:${mm}`;
}

export function toast(msg, tipo = 'info', ms = 3500) {
  const box = $('#toasts');
  const el = document.createElement('div');
  el.className = `toast toast-${tipo}`;
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.classList.add('out'), ms);
  setTimeout(() => el.remove(), ms + 400);
}

export function render(html) {
  $('#app').innerHTML = html;
}

export function loading(texto = 'Cargando…') {
  render(`<div class="center muted"><div class="spinner"></div>${esc(texto)}</div>`);
}

/** Bloquea un botón mientras corre una promesa (evita doble envío). */
export async function conBoton(btn, fn) {
  if (btn.disabled) return;
  const txt = btn.textContent;
  btn.disabled = true;
  btn.classList.add('busy');
  try {
    return await fn();
  } finally {
    btn.disabled = false;
    btn.classList.remove('busy');
    btn.textContent = txt;
  }
}

/* ---------- Sonido de aviso (opcional, se activa por el usuario) ---------- */
let audioCtx = null;
export function sonidoActivo() {
  try { return localStorage.getItem('inv_sonido') === '1'; } catch { return false; }
}
export function setSonido(on) {
  try { localStorage.setItem('inv_sonido', on ? '1' : '0'); } catch { /* sin almacenamiento */ }
  if (on) beep(); // el clic del usuario desbloquea el audio del navegador
}
export function beep() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const t = audioCtx.currentTime;
    [880, 1320].forEach((f, i) => {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + i * 0.18);
      g.gain.exponentialRampToValueAtTime(0.3, t + i * 0.18 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.18 + 0.16);
      o.connect(g).connect(audioCtx.destination);
      o.start(t + i * 0.18);
      o.stop(t + i * 0.18 + 0.17);
    });
  } catch { /* audio no disponible */ }
}

export const ESTADO_BADGE = {
  ACTIVO: 'ok', PLANIFICADO: 'info', FINALIZADO: 'muted',
  ABIERTO: 'ok', CERRADO: 'muted',
  PENDIENTE: 'warn', DESPACHADA: 'ok', EN_CAMINO: 'info', PARCIAL: 'info', RECHAZADA: 'err', CANCELADA: 'muted', RECIBIDA: 'ok'
};
export function badge(estado, texto = estado) {
  return `<span class="badge badge-${ESTADO_BADGE[estado] || 'info'}">${esc(texto)}</span>`;
}

/* ---------- Fracciones de botella ---------- */
const FRAC = { 0.25: '¼', 0.5: '½', 0.75: '¾' };
/** 0.5 → "½", 0.33 → "0.33" */
export function fmtFrac(f) {
  const n = Math.round(Number(f) * 10000) / 10000;
  return FRAC[n] || fmtNum(n);
}
/** 2 cerradas + abiertas [0.5] → "2 + ½" */
export function fmtBotellas(cerradas, abiertas = []) {
  const partes = [fmtNum(cerradas)];
  if (abiertas.length) partes.push(abiertas.map(b => fmtFrac(b.fraccion ?? b)).join(' + '));
  return partes.join(' + ');
}

/** Selector rápido de fracción (¼ ½ ¾ + campo decimal). name = nombre del input. */
export function fraccionPicker(name, valor = '') {
  return `
    <div class="frac-picker">
      ${[0.25, 0.5, 0.75].map(f => `<button type="button" class="chip ${Number(valor) === f ? 'on' : ''}" data-frac="${f}">${FRAC[f]}</button>`).join('')}
      <input type="number" name="${esc(name)}" value="${esc(valor)}" min="0.01" max="0.99" step="0.01"
        inputmode="decimal" placeholder="0.00" required aria-label="Fracción restante">
    </div>`;
}
function activarFraccionPickers(root) {
  root.querySelectorAll('.frac-picker').forEach(fp => {
    const input = fp.querySelector('input');
    const marcar = () => fp.querySelectorAll('[data-frac]').forEach(b => b.classList.toggle('on', Number(b.dataset.frac) === Number(input.value)));
    fp.addEventListener('click', e => {
      const b = e.target.closest('[data-frac]');
      if (!b) return;
      input.value = b.dataset.frac;
      marcar();
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    input.addEventListener('input', marcar);
  });
}

/* ---------- Modal con formulario ---------- */
let modalesAbiertos = 0;
export const isModalOpen = () => modalesAbiertos > 0;

/**
 * Abre un modal con un <form>.
 * onSubmit(datos, form) → si devuelve false, el modal sigue abierto. Si lanza error, se muestra dentro.
 * onOpen(form) → para enganchar eventos.
 */
export function modal({ titulo, html, submit = 'Guardar', cancelar = 'Cancelar', peligro = false, ancho = '', onSubmit, onOpen }) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-back';
  wrap.innerHTML = `
    <form class="modal ${ancho}" novalidate>
      <div class="modal-head">
        <h2>${esc(titulo)}</h2>
        <button type="button" class="modal-x" aria-label="Cerrar">×</button>
      </div>
      <div class="modal-body">${html}</div>
      <p class="alert alert-err modal-error" hidden></p>
      <div class="modal-foot">
        ${cancelar ? `<button type="button" class="btn" data-cancel>${esc(cancelar)}</button>` : ''}
        ${onSubmit ? `<button type="submit" class="btn ${peligro ? 'btn-danger' : 'btn-primary'}">${esc(submit)}</button>` : ''}
      </div>
    </form>`;
  document.body.appendChild(wrap);
  document.body.classList.add('no-scroll');
  modalesAbiertos++;
  const form = wrap.querySelector('form');
  const errBox = wrap.querySelector('.modal-error');

  let cerrado = false;
  const cerrar = () => {
    if (cerrado) return;
    cerrado = true;
    modalesAbiertos--;
    wrap.remove();
    if (!modalesAbiertos) document.body.classList.remove('no-scroll');
    document.removeEventListener('keydown', onKey);
  };
  const onKey = e => { if (e.key === 'Escape') cerrar(); };
  document.addEventListener('keydown', onKey);
  wrap.addEventListener('mousedown', e => { if (e.target === wrap) cerrar(); });
  wrap.querySelector('.modal-x').addEventListener('click', cerrar);
  wrap.querySelector('[data-cancel]')?.addEventListener('click', cerrar);

  form.addEventListener('submit', async e => {
    e.preventDefault();
    errBox.hidden = true;
    if (!form.checkValidity()) {
      const inv = form.querySelector(':invalid');
      errBox.textContent = inv?.validationMessage ? `${inv.closest('label')?.querySelector('span')?.textContent || 'Campo'}: ${inv.validationMessage}` : 'Revise los campos marcados.';
      errBox.hidden = false;
      inv?.focus();
      return;
    }
    const btn = form.querySelector('[type=submit]');
    try {
      const r = await conBoton(btn, () => onSubmit(datosForm(form), form));
      if (r !== false) cerrar();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.hidden = false;
    }
  });

  activarFraccionPickers(form);
  onOpen?.(form, cerrar);
  setTimeout(() => form.querySelector('input:not([type=hidden]):not([disabled]), select, textarea')?.focus(), 30);
  return { form, cerrar };
}

/** Datos de un formulario como objeto (checkbox → boolean). */
export function datosForm(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    if (el.type === 'checkbox') out[el.name] = el.checked;
    else if (el.type === 'radio') { if (el.checked) out[el.name] = el.value; }
    else out[el.name] = el.value;
  }
  return out;
}

export function confirmar(titulo, mensaje, { submit = 'Confirmar', peligro = false } = {}) {
  return new Promise(resolve => {
    let ok = false;
    const m = modal({
      titulo, html: `<p>${esc(mensaje)}</p>`, submit, peligro,
      onSubmit: () => { ok = true; }
    });
    const obs = new MutationObserver(() => {
      if (!document.body.contains(m.form)) { obs.disconnect(); resolve(ok); }
    });
    obs.observe(document.body, { childList: true });
  });
}

/* ---------- Tiempo relativo ---------- */
const parseLocal = s => {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) : null;
};
/** "hace 5 min" comparando dos fechas del servidor (misma zona horaria). */
export function hace(fecha, ahoraServidor) {
  const a = parseLocal(fecha), b = parseLocal(ahoraServidor);
  if (!a || !b) return fmtFecha(fecha);
  const min = Math.max(0, Math.round((b - a) / 60000));
  if (min < 1) return 'ahora';
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  return h < 24 ? `hace ${h} h ${min % 60 ? (min % 60) + ' min' : ''}`.trim() : fmtFecha(fecha);
}

/** Muestra (N) en el título de la pestaña. */
export function tituloContador(n) {
  const base = document.title.replace(/^\(\d+\)\s*/, '');
  document.title = n > 0 ? `(${n}) ${base}` : base;
}

/** Borrador local (por ejemplo, la solicitud que la cajera va armando). Nunca es la fuente de verdad. */
export const borrador = {
  get(k) { try { return JSON.parse(localStorage.getItem('inv_borrador_' + k) || 'null'); } catch { return null; } },
  set(k, v) { try { localStorage.setItem('inv_borrador_' + k, JSON.stringify(v)); } catch { /* sin almacenamiento */ } },
  del(k) { try { localStorage.removeItem('inv_borrador_' + k); } catch { /* sin almacenamiento */ } }
};

/* ---------- Cajas ---------- */
/** 53 unidades, caja de 24 → "2 cajas + 5 sueltas" ; si la caja es de 1 o no alcanza una caja, devuelve ''. El signo se ignora. */
export function fmtCajas(n, upc) {
  upc = Number(upc) || 1;
  n = Math.abs(Number(n) || 0);
  if (upc <= 1 || n < upc) return '';
  const cj = Math.floor(n / upc);
  const r = Math.round((n - cj * upc) * 100) / 100;
  return `${fmtNum(cj)} caja${cj === 1 ? '' : 's'}${r ? ` + ${fmtNum(r)} ${!Number.isInteger(r) ? 'botellas' : r === 1 ? 'suelta' : 'sueltas'}` : ''}`;
}
/** En una frase: "5 cajas = 120 unid." ; si no llega a una caja, solo el número. */
export const fmtCant = (n, upc) => (fmtCajas(n, upc) ? `${fmtCajas(n, upc)} = ${fmtNum(n)} unid.` : fmtNum(n));
/** En una tabla: el número y, debajo, las cajas. */
export const cantHtml = (n, upc) => `${fmtNum(n)}${fmtCajas(n, upc) ? `<small>${fmtCajas(n, upc)}</small>` : ''}`;

/**
 * Campo de cantidad en cajas y/o unidades sueltas. El total en unidades queda en un input oculto que lleva `attrs` y `clase`,
 * así que cada pantalla lo lee como un campo normal. Vacío = '' ; algo que no sea entero de 0 en adelante = '-1' (no válido).
 */
export function campoCant({ upc, valor = '', nombre = '', attrs = '', clase = '' }) {
  upc = Number(upc) || 1;
  if (upc <= 1) return `<input class="${clase}" type="number" min="0" step="1" inputmode="numeric" placeholder="0" value="${esc(valor)}" ${attrs} aria-label="Cantidad de ${esc(nombre)}">`;
  const [cj, un] = partirCant(valor, upc);
  const inp = (k, v, txt, aria) => `<input class="${k}" data-cu="${k}" type="number" min="0" step="1" inputmode="numeric" placeholder="${txt}" value="${esc(v)}" aria-label="${aria} de ${esc(nombre)}">`;
  return `<span class="cu" data-upc="${upc}"><span class="cu-campos">${inp('cj', cj, 'cajas', `Cajas de ${upc}`)}${inp('un', un, 'unid.', 'Unidades sueltas')}</span>`
    + `<input type="hidden" class="${clase}" ${attrs} value="${esc(valor)}"><small data-cu-total>${totalCant(valor, cj)}</small></span>`;
}
function partirCant(valor, upc) {
  const n = Number(valor);
  if (valor === '' || valor === null || valor === undefined || !Number.isInteger(n) || n < 0) return ['', ''];
  const cj = Math.floor(n / upc);
  return [cj || '', n - cj * upc || (cj ? '' : 0)];
}
const totalCant = (valor, cj) => (Number(valor) < 0 ? 'Solo números enteros' : cj ? `= ${fmtNum(valor)} unid.` : '');
/** El input que lleva el total, desde cualquiera de sus partes. */
export const campoDe = t => (t.dataset?.cu ? t.closest('.cu').querySelector('input[type=hidden]') : t);
/** Cambia el valor de un campoCant (o de un input normal). */
export function ponerCant(input, valor) {
  input.value = valor;
  const c = input.closest('.cu');
  if (!c) return;
  const [cj, un] = partirCant(valor, Number(c.dataset.upc));
  c.querySelector('[data-cu=cj]').value = cj;
  c.querySelector('[data-cu=un]').value = un;
  c.querySelector('[data-cu-total]').textContent = totalCant(valor, cj);
}
// En captura: el total ya está al día cuando la pantalla recibe el evento
document.addEventListener('input', e => {
  if (!e.target.dataset?.cu) return;
  const c = e.target.closest('.cu');
  const [cj, un] = ['cj', 'un'].map(k => c.querySelector(`[data-cu=${k}]`).value);
  const ok = [cj, un].every(x => Number.isInteger(Number(x)) && Number(x) >= 0);
  const v = cj === '' && un === '' ? '' : ok ? Number(cj) * Number(c.dataset.upc) + Number(un) : -1;
  campoDe(e.target).value = v;
  c.querySelector('[data-cu-total]').textContent = totalCant(v, cj);
}, true);
