// Vistas comunes: login, sin acceso, error y selector de contexto.
import { renderBotonGoogle } from '../auth.js';
import { esc, render, fmtFecha, $ } from '../ui.js';

const CFG = window.APP_CONFIG;

export function vistaLogin(mensaje = '') {
  render(`
    <div class="login">
      <img src="icons/icon-512.png" alt="" class="login-logo" width="96" height="96">
      <h1>${esc(CFG.NOMBRE_APP)}</h1>
      <p class="muted">Inicie sesión con su cuenta de Google para continuar.</p>
      ${mensaje ? `<p class="alert alert-warn">${esc(mensaje)}</p>` : ''}
      <div id="gbtn" class="gbtn"></div>
    </div>`);
  renderBotonGoogle($('#gbtn'));
}

export function vistaSinAcceso(mensaje) {
  render(`
    <div class="login">
      <div class="big-icon">🔒</div>
      <h1>Sin acceso</h1>
      <p>${esc(mensaje)}</p>
      <p class="muted">Si cree que es un error, pida al administrador que lo asigne a un evento o bar.</p>
      <button class="btn" id="otra-cuenta">Usar otra cuenta</button>
    </div>`);
  $('#otra-cuenta').addEventListener('click', () => {
    try { google.accounts.id.disableAutoSelect(); } catch { /* */ }
    localStorage.removeItem('inv_id_token');
    location.reload();
  });
}

export function vistaError(mensaje, reintentar) {
  render(`
    <div class="card narrow">
      <h2>Ocurrió un problema</h2>
      <p class="alert alert-err">${esc(mensaje)}</p>
      <button class="btn btn-primary" id="reintentar">Reintentar</button>
    </div>`);
  $('#reintentar').addEventListener('click', () => reintentar());
}

/** Lista de "lugares" a los que el usuario puede entrar según sus asignaciones. */
export function contextosDe(me) {
  const out = [];
  if (me.esAdmin) {
    out.push({ icono: '🏢', titulo: 'Administración general', sub: 'Depósito, productos, eventos y personal', href: '#/admin' });
  }
  for (const ev of me.eventos) {
    if (ev.esAdminEvento) {
      out.push({ icono: '📋', titulo: ev.nombre, sub: `Admin de evento · ${fmtFecha(ev.fecha)}`, href: `#/evento/${ev.id}` });
    }
    for (const b of ev.bares.filter(b => b.esCajera)) {
      out.push({ icono: '🍹', titulo: `${b.nombre} – ${ev.nombre}`, sub: `Cajera · ${fmtFecha(ev.fecha)}`, href: `#/bar/${b.id}` });
    }
  }
  return out;
}

export function vistaSelector(state) {
  const ctxs = contextosDe(state.me);
  document.getElementById('ctx-label').textContent = '';
  render(`
    <section class="page">
      <h1>Hola, ${esc(state.me.nombre.split(' ')[0])}</h1>
      <p class="muted">¿Dónde va a trabajar?</p>
      <div class="ctx-list">
        ${ctxs.map(c => `
          <a class="ctx-card" href="${c.href}">
            <span class="ctx-icon">${c.icono}</span>
            <span><strong>${esc(c.titulo)}</strong><small>${esc(c.sub)}</small></span>
            <span class="chev">›</span>
          </a>`).join('')}
      </div>
    </section>`);
  return {};
}
