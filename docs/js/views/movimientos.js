// Historial de movimientos de inventario con filtros (admin general) + exportar CSV.
import { call } from '../api.js';
import { $, esc, render, fmtNum, fmtFecha, fmtCajas, cantHtml } from '../ui.js';
import { descargarCSV } from './reportes.js';

const TIPO = {
  INICIAL: 'Inventario inicial', ENTRADA: 'Compra', AJUSTE: 'Ajuste', ASIGNACION: 'Asignación', REPOSICION: 'Reposición',
  RETIRO: 'Retiro', TRANSFERENCIA_SALIDA: 'Transferencia (sale del bar)', TRANSFERENCIA_ENTRADA: 'Transferencia (entra al bar)', DEVOLUCION: 'Devolución (cierre)', REVERSO: 'Reverso (reapertura)'
};

export function vistaMovimientos() {
  document.getElementById('ctx-label').textContent = 'Movimientos';
  let movs = [];
  render(`
    <section class="page">
      <a class="back-link" href="#/admin">‹ Administración</a>
      <div class="page-head"><h1>Historial de movimientos</h1><button class="btn" id="csv">Exportar CSV</button></div>
      <p class="muted" style="margin-top:0">La columna <strong>Depósito</strong> muestra el efecto sobre el depósito: + entra, − sale.</p>
      <div class="toolbar">
        <select id="f-prod" aria-label="Producto" style="width:auto"><option value="">Todos los productos</option></select>
        <select id="f-tipo" aria-label="Tipo" style="width:auto"><option value="">Todos los tipos</option>
          ${Object.entries(TIPO).map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join('')}</select>
        <select id="f-ev" aria-label="Evento" style="width:auto"><option value="">Todos los eventos</option></select>
        <label class="inline-field">Desde <input type="date" id="f-desde"></label>
        <label class="inline-field">Hasta <input type="date" id="f-hasta"></label>
      </div>
      <div class="tabla-wrap" id="tabla"><div class="tabla-vacia">Cargando…</div></div>
    </section>`);

  async function cargar() {
    $('#tabla').innerHTML = '<div class="tabla-vacia">Cargando…</div>';
    try {
      movs = await call('movimientos.list', {
        producto_id: $('#f-prod').value, tipo: $('#f-tipo').value, evento_id: $('#f-ev').value,
        desde: $('#f-desde').value, hasta: $('#f-hasta').value, limite: 500
      });
      $('#tabla').innerHTML = movs.length ? `
        <table class="tabla">
          <thead><tr><th>Fecha</th><th>Producto</th><th>Tipo</th><th class="num">Depósito</th><th>Origen → destino</th><th>Detalle</th><th>Usuario</th></tr></thead>
          <tbody>${movs.map(m => {
            const c = Number(m.cantidad);
            const esTrf = m.tipo.startsWith('TRANSFERENCIA');
            return `<tr>
              <td class="td-main">${esc(fmtFecha(m.fecha, { conAnio: true }))}</td>
              <td data-label="Producto">${esc(m.producto_nombre)}</td>
              <td data-label="Tipo">${esc(TIPO[m.tipo] || m.tipo)}</td>
              <td class="num ${esTrf ? '' : c < 0 ? 'neg' : 'pos'}" data-label="Depósito">${esTrf ? `${cantHtml(Math.abs(c), m.unidades_por_caja)}<small>entre bares</small>` : `${c > 0 ? '+' : ''}${cantHtml(c, m.unidades_por_caja)}`}${m.botella_abierta_id ? ' <small>abierta</small>' : ''}</td>
              <td data-label="Origen → destino"><small>${esc(m.origen_nombre || '')} → ${esc(m.destino_nombre || '')}</small></td>
              <td data-label="Detalle"><small>${esc(m.motivo || '')}${m.ref_id ? ` · ${esc(m.ref_id)}` : ''}</small></td>
              <td data-label="Usuario"><small>${esc(m.usuario_nombre)}</small></td>
            </tr>`;
          }).join('')}</tbody>
        </table>${movs.length === 500 ? '<p class="muted" style="padding:.5rem 1rem">Se muestran los 500 más recientes. Use los filtros para acotar.</p>' : ''}`
        : '<div class="tabla-vacia">Sin movimientos con estos filtros.</div>';
    } catch (e) { $('#tabla').innerHTML = `<div class="tabla-vacia">${esc(e.message)}</div>`; }
  }

  (async () => {
    try {
      const [ps, evs] = await Promise.all([call('productos.list', { incluirInactivos: true }), call('eventos.list', { incluirFinalizados: true })]);
      $('#f-prod').insertAdjacentHTML('beforeend', ps.map(p => `<option value="${esc(p.id)}">${esc(p.nombre)}</option>`).join(''));
      $('#f-ev').insertAdjacentHTML('beforeend', evs.map(e => `<option value="${esc(e.id)}">${esc(e.nombre)} · ${fmtFecha(e.fecha)}</option>`).join(''));
    } catch { /* filtros mínimos */ }
    cargar();
  })();
  ['#f-prod', '#f-tipo', '#f-ev', '#f-desde', '#f-hasta'].forEach(s => $(s).addEventListener('change', cargar));
  $('#csv').addEventListener('click', () => descargarCSV('movimientos.csv', [
    ['ID', 'Fecha', 'Tipo', 'Producto', 'Cantidad (efecto depósito)', 'En cajas', 'Cerradas', 'Fracción', 'Botella abierta', 'Origen', 'Destino', 'Evento', 'Bar', 'Referencia', 'Motivo', 'Usuario', 'Correo'],
    ...movs.map(m => [m.id, m.fecha, m.tipo, m.producto_nombre, m.cantidad, fmtCajas(m.cantidad, m.unidades_por_caja), m.cerradas, m.fraccion, m.botella_abierta_id, m.origen_nombre, m.destino_nombre, m.evento_id, m.bar_id, m.ref_id, m.motivo, m.usuario_nombre, m.usuario_email])
  ]));
  return {};
}
