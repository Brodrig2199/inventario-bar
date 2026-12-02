// Arranque, sesión y router por hash.
import { initAuth, getToken, onLogin, logout } from './auth.js';
import { call, onAuthRequired } from './api.js';
import { startPolling, stopPolling, onCambio } from './poll.js';
import { $, render, loading, toast } from './ui.js';
import { vistaLogin, vistaSinAcceso, vistaError, vistaSelector, contextosDe } from './views/comunes.js';
import { vistaAdmin } from './views/admin.js';
import { vistaEvento } from './views/evento.js';
import { vistaBar, vistaPedir, vistaMisSolicitudes } from './views/cajera.js';
import { vistaProductos } from './views/productos.js';
import { vistaDeposito } from './views/deposito.js';
import { vistaEventos, vistaEventoAdmin } from './views/eventos.js';
import { vistaAsignar } from './views/asignar.js';
import { vistaAdmins } from './views/admins.js';
import { vistaCierre } from './views/cierre.js';
import { vistaReportes } from './views/reportes.js';
import { vistaMovimientos } from './views/movimientos.js';
import { vistaPrecios } from './views/precios.js';
import { vistaInformes } from './views/informes.js';

const CFG = window.APP_CONFIG;

export const state = {
  me: null,       // respuesta de auth.me
  vista: null     // { refresh?(cambios) } de la vista actual
};

/* ---------- Router ---------- */

const esAlgunAdminEvento = () => state.me.eventos.some(e => e.esAdminEvento);
const soloAdmin = () => state.me.esAdmin;
const barDeCajera = id => {
  for (const ev of state.me.eventos) {
    const bar = ev.bares.find(b => b.id === id && b.esCajera);
    if (bar) return { ev, bar };
  }
  return null;
};
const eventoDeAdmin = id => state.me.eventos.find(e => e.id === id && (e.esAdminEvento || state.me.esAdmin));
const adminDeBar = id => state.me.esAdmin || state.me.eventos.some(e => e.esAdminEvento && e.bares.some(b => b.id === id));

// ok(params) decide si el usuario puede entrar (solo para la interfaz; el backend vuelve a validar todo).
const RUTAS = [
  { re: /^#\/admin$/, ok: soloAdmin, fn: () => vistaAdmin(state) },
  { re: /^#\/productos$/, ok: soloAdmin, fn: () => vistaProductos(state) },
  { re: /^#\/admins$/, ok: soloAdmin, fn: () => vistaAdmins(state) },
  { re: /^#\/eventos$/, ok: soloAdmin, fn: () => vistaEventos(state) },
  { re: /^#\/eventos\/([\w-]+)$/, ok: soloAdmin, fn: ([id]) => vistaEventoAdmin(state, id) },
  { re: /^#\/asignar\/([\w-]+)$/, ok: soloAdmin, fn: ([id]) => vistaAsignar(state, id) },
  { re: /^#\/precios\/([\w-]+)$/, ok: soloAdmin, fn: ([id]) => vistaPrecios(state, id) },
  { re: /^#\/deposito$/, ok: () => soloAdmin() || esAlgunAdminEvento(), fn: () => vistaDeposito(state) },
  { re: /^#\/movimientos$/, ok: soloAdmin, fn: () => vistaMovimientos(state) },
  { re: /^#\/informes(?:\?ev=([\w-]+)(?:&j=([\w-]+))?)?$/, ok: soloAdmin, fn: ([ev, j]) => vistaInformes(state, ev, j) },
  { re: /^#\/reportes(?:\?ev=([\w-]+)(?:&j=([\w-]+))?)?$/, ok: () => soloAdmin() || esAlgunAdminEvento(), fn: ([ev, j]) => vistaReportes(state, ev, j) },
  { re: /^#\/cierre\/([\w-]+)$/, ok: ([id]) => adminDeBar(id), fn: ([id]) => vistaCierre(state, id) },
  { re: /^#\/evento\/([\w-]+)$/, ok: ([id]) => !!eventoDeAdmin(id), fn: ([id]) => vistaEvento(state, eventoDeAdmin(id)) },
  {
    re: /^#\/bar\/([\w-]+)$/, ok: ([id]) => !!barDeCajera(id),
    fn: ([id]) => { const x = barDeCajera(id); return vistaBar(state, x.ev, x.bar); }
  },
  {
    re: /^#\/bar\/([\w-]+)\/pedir$/, ok: ([id]) => barDeCajera(id)?.bar.estado === 'ABIERTO',
    fn: ([id]) => { const x = barDeCajera(id); return vistaPedir(state, x.ev, x.bar); }
  },
  {
    re: /^#\/bar\/([\w-]+)\/solicitudes$/, ok: ([id]) => !!barDeCajera(id),
    fn: ([id]) => { const x = barDeCajera(id); return vistaMisSolicitudes(state, x.ev, x.bar); }
  }
];

function rutaActual() {
  const hash = location.hash || '#/inicio';
  for (const r of RUTAS) {
    const m = hash.match(r.re);
    if (m) return { r, params: m.slice(1) };
  }
  return null;
}

function route() {
  if (!state.me) return;
  state.vista?.salir?.();
  const x = rutaActual();
  if (x) {
    if (x.r.ok(x.params)) { state.vista = x.r.fn(x.params) || {}; return; }
    toast('No tiene acceso a esa sección.', 'warn');
  }
  // Inicio: si solo tiene un contexto, entrar directo
  const ctxs = contextosDe(state.me);
  if (ctxs.length === 1) {
    if (location.hash !== ctxs[0].href) { location.replace(ctxs[0].href); return; }
  }
  if (location.hash !== '#/inicio' && ctxs.length !== 1) history.replaceState(null, '', '#/inicio');
  state.vista = vistaSelector(state);
}

window.addEventListener('hashchange', route);

/* ---------- Sesión ---------- */

function mostrarTopbar(me) {
  $('#topbar').hidden = false;
  $('#brand-name').textContent = me.empresa || CFG.NOMBRE_APP;
  $('#user-name').textContent = me.nombre;
  $('#user-email').textContent = me.email;
  const foto = $('#user-photo');
  foto.hidden = !me.foto;
  if (me.foto) foto.src = me.foto; else foto.removeAttribute('src');
  $('#user-btn').dataset.inicial = (me.nombre || me.email || '?').trim().charAt(0).toUpperCase();
  $('#menu-cambiar').hidden = contextosDe(me).length < 2;
}

export function setContextoLabel(texto) {
  $('#ctx-label').textContent = texto || '';
}

async function entrar() {
  loading('Verificando acceso…');
  try {
    state.me = await call('auth.me');
  } catch (e) {
    state.me = null;
    stopPolling();
    $('#topbar').hidden = true;
    if (e.code === 'NO_ACCESS') return vistaSinAcceso(e.message);
    if (e.code === 'AUTH') return vistaLogin(e.message);
    return vistaError(e.message, entrar);
  }
  mostrarTopbar(state.me);
  startPolling();
  route();
}

/** Recarga permisos sin parpadeo (cuando el admin cambia asignaciones). */
async function recargarPermisos(cambios) {
  try {
    const firmaAntes = JSON.stringify(state.me);
    state.me = await call('auth.me');
    mostrarTopbar(state.me);
    const cambioContexto = JSON.stringify({ ...state.me, serverTime: '' }) !== JSON.stringify({ ...JSON.parse(firmaAntes), serverTime: '' });
    // Si sigue teniendo acceso a la pantalla actual, se refresca sin volver a dibujarla cuando:
    // - la vista tiene datos que el usuario está editando (conservar), o
    // - sus permisos/bares no cambiaron (por ejemplo, el cambio fue de otra persona).
    const x = rutaActual();
    if (x && x.r.ok(x.params) && state.vista?.refresh && (state.vista.conservar || !cambioContexto)) state.vista.refresh(cambios);
    else route();
  } catch (e) {
    if (e.code === 'NO_ACCESS') {
      stopPolling();
      $('#topbar').hidden = true;
      vistaSinAcceso(e.message);
    }
  }
}

function salir() {
  stopPolling();
  logout();
  state.me = null;
  $('#topbar').hidden = true;
  $('#user-menu').hidden = true;
  history.replaceState(null, '', '#/inicio');
  vistaLogin();
}

onCambio(cambios => {
  if (cambios.includes('permisos')) return recargarPermisos(cambios);
  state.vista?.refresh?.(cambios);
});

onAuthRequired(() => {
  if (!state.me) return;
  stopPolling();
  $('#topbar').hidden = true;
  state.me = null;
  vistaLogin('Su sesión expiró. Vuelva a iniciar sesión para continuar.');
});

/* ---------- Menú de usuario ---------- */
$('#user-btn').addEventListener('click', e => {
  e.stopPropagation();
  const menu = $('#user-menu');
  menu.hidden = !menu.hidden;
  $('#user-btn').setAttribute('aria-expanded', String(!menu.hidden));
});
document.addEventListener('click', () => { $('#user-menu').hidden = true; });
$('#menu-salir').addEventListener('click', salir);

/* ---------- Arranque ---------- */

function configIncompleta() {
  return [CFG.WEBAPP_URL, CFG.CLIENT_ID].some(v => !v || v.includes('PEGAR_AQUI'));
}

async function boot() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(err => console.warn('SW:', err));
  }
  if (configIncompleta()) {
    return render(`<div class="card narrow"><h2>Falta configuración</h2>
      <p>Edite <code>config.js</code> y complete <code>WEBAPP_URL</code> y <code>CLIENT_ID</code>.
      Vea el README para los pasos.</p></div>`);
  }
  try {
    await initAuth();
  } catch (e) {
    return vistaError(e.message, boot);
  }
  onLogin(() => { if (!state.me) entrar(); });
  if (getToken()) entrar();
  else vistaLogin();
}

boot();
