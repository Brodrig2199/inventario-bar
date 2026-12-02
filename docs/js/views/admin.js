// Panel del administrador general.
import { call } from '../api.js';
import { esc, render, fmtFecha, badge } from '../ui.js';

const MODULOS = [
  { icono: '🧾', titulo: 'Productos', sub: 'Por unidad y por botella', href: '#/productos' },
  { icono: '📦', titulo: 'Depósito', sub: 'Stock, entradas, ajustes y abiertas', href: '#/deposito' },
  { icono: '🎉', titulo: 'Eventos y bares', sub: 'Eventos, bares, personal y asignación de inventario', href: '#/eventos' },
  { icono: '👥', titulo: 'Administradores', sub: 'Quién tiene acceso total', href: '#/admins' },
  { icono: '📑', titulo: 'Informes', sub: 'Generar los informes del cliente en Google Drive / Excel', href: '#/informes' },
  { icono: '📊', titulo: 'Reportes de venta', sub: 'Por evento, por bar y por producto', href: '#/reportes' },
  { icono: '🧮', titulo: 'Movimientos', sub: 'Historial completo de inventario', href: '#/movimientos' }
];

export function vistaAdmin(state) {
  document.getElementById('ctx-label').textContent = 'Administración general';
  const eventos = state.me.eventos;
  render(`
    <section class="page">
      <h1>Administración general</h1>

      <div class="grid-modulos">
        ${MODULOS.map(m => m.href ? `
          <a class="modulo" href="${m.href}">
            <span class="modulo-icon">${m.icono}</span>
            <strong>${esc(m.titulo)}</strong>
            <small>${esc(m.sub)}</small>
          </a>` : `
          <div class="modulo disabled" title="Disponible en la etapa ${m.etapa}">
            <span class="modulo-icon">${m.icono}</span>
            <strong>${esc(m.titulo)}</strong>
            <small>${esc(m.sub)}</small>
            <span class="badge badge-muted">Etapa ${m.etapa}</span>
          </div>`).join('')}
      </div>

      <h2>Eventos activos</h2>
      ${eventos.length ? `
        <div class="list">
          ${eventos.map(ev => `
            <div class="list-item">
              <div>
                <strong>${esc(ev.nombre)}</strong> ${badge(ev.estado)}
                <small>${esc(ev.tipo_actividad || '')} · ${fmtFecha(ev.fecha)} · ${ev.bares.length} bar(es)</small>
              </div>
              <div class="toolbar" style="margin:0">
                <a class="btn btn-sm" href="#/eventos/${esc(ev.id)}">Gestionar</a>
                <a class="btn btn-sm btn-primary" href="#/evento/${esc(ev.id)}">Solicitudes <b class="contador" data-pend="${esc(ev.id)}" hidden></b></a>
              </div>
            </div>`).join('')}
        </div>` : '<p class="muted">No hay eventos activos.</p>'}

      <div class="card demo-card" id="demo-card"></div>

      ${accesoHtml(state.me)}
    </section>`);

  async function pintarDemo() {
    const card = document.getElementById('demo-card');
    try {
      const info = await call('demo.info');
      card.innerHTML = `
        <div class="demo-card-head">
          <div>
            <strong>🎭 Modo demo ${info.activo ? '<span class="badge badge-warn">ACTIVO</span>' : '<span class="badge badge-muted">apagado</span>'}</strong>
            <small>Para probar la app sin tener los correos del personal: con su cuenta puede <strong>ver como</strong> el admin de evento o una cajera ficticia (usuarios @demo.local).
              ${info.usuarios.length ? `Usuarios demo: ${info.usuarios.map(u => esc(u.nombre)).join(', ')}.` : 'Primero, en la hoja de cálculo, use el menú <em>Inventario → Preparar demo</em>.'}</small>
          </div>
          <button class="btn ${info.activo ? '' : 'btn-primary'}" id="demo-toggle">${info.activo ? 'Desactivar modo demo' : 'Activar modo demo'}</button>
        </div>`;
      document.getElementById('demo-toggle').addEventListener('click', async ev => {
        ev.target.disabled = true;
        try {
          await call('demo.activar', { activo: !info.activo });
          window.dispatchEvent(new Event('demo:cambio'));
        } catch (e) { ev.target.disabled = false; alert(e.message); }
      });
    } catch { card.hidden = true; }
  }
  if (state.me.esAdmin && !state.me.demo?.como) pintarDemo(); else document.getElementById('demo-card').hidden = true;

  async function cargarPendientes() {
    try {
      const r = await call('solicitudes.resumen');
      document.querySelectorAll('[data-pend]').forEach(el => {
        const n = r[el.dataset.pend] || 0;
        el.hidden = !n;
        el.textContent = n;
        el.classList.toggle('on', n > 0);
      });
    } catch { /* se reintenta en el próximo ciclo */ }
  }
  cargarPendientes();
  return { refresh: c => { if (c.length) cargarPendientes(); } };
}

/** Resumen de permisos (útil para verificar la Etapa 1). */
export function accesoHtml(me) {
  const roles = [];
  if (me.esAdmin) roles.push('Administrador general');
  me.eventos.forEach(ev => {
    if (ev.esAdminEvento) roles.push(`Admin de evento: ${ev.nombre}`);
    ev.bares.filter(b => b.esCajera).forEach(b => roles.push(`Cajera: ${b.nombre} – ${ev.nombre}`));
  });
  return `
    <details class="card acceso">
      <summary>Mi acceso (${esc(me.email)})</summary>
      <ul>${roles.map(r => `<li>${esc(r)}</li>`).join('')}</ul>
    </details>`;
}
