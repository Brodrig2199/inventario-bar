// "Tiempo real" por polling: consulta versiones cada POLL_MS y avisa qué cambió.
// Se pausa con la pestaña oculta y consulta de inmediato al volver.
import { call } from './api.js';
import { $ } from './ui.js';

const CFG = window.APP_CONFIG;
const intervalo = Math.min(15000, Math.max(10000, Number(CFG.POLL_MS) || 12000));

let timer = null;
let ultimas = null;
let corriendo = false;
const subs = new Set();

/** fn(cambios, versiones) — cambios = ['global', 'EV-0001', 'permisos', ...] */
export function onCambio(fn) {
  subs.add(fn);
  return () => subs.delete(fn);
}

function setLive(ok) {
  const el = $('#live');
  if (!el) return;
  el.classList.toggle('off', !ok);
  el.querySelector('span').textContent = ok ? 'En vivo' : 'Sin conexión';
}

async function tick() {
  if (corriendo || document.hidden) return;
  corriendo = true;
  try {
    const r = await call('poll');
    setLive(true);
    const v = r.versiones || {};
    if (ultimas) {
      const cambios = Object.keys(v).filter(k => v[k] !== ultimas[k]);
      if (cambios.length) subs.forEach(fn => { try { fn(cambios, v); } catch (e) { console.error(e); } });
    }
    ultimas = v;
  } catch (e) {
    setLive(false);
    if (e.code !== 'NETWORK') console.warn('poll:', e.message);
  } finally {
    corriendo = false;
  }
}

export function startPolling() {
  if (timer) return;
  tick();
  timer = setInterval(tick, intervalo);
  document.addEventListener('visibilitychange', onVis);
}

export function stopPolling() {
  clearInterval(timer);
  timer = null;
  ultimas = null;
  document.removeEventListener('visibilitychange', onVis);
}

function onVis() {
  if (!document.hidden) tick();
}
