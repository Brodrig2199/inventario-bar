// "Lo entregado" a un bar: inicial + reposiciones − retiros, y el historial de entregas.
// Se usa en la vista de la cajera, del admin de evento y del admin general.
import { call } from '../api.js';
import { $, esc, fmtNum, fmtFrac, fmtFecha, modal } from '../ui.js';

const TIPO = { ASIGNACION: 'Asignación', REPOSICION: 'Reposición', RETIRO: 'Retiro',
  TRANSFERENCIA_ENTRADA: 'Transferencia recibida', TRANSFERENCIA_SALIDA: 'Transferencia enviada' };

/** HTML de la tabla de entregado (reutilizable). */
export function tablaEntregado(productos) {
  if (!productos.length) return '<div class="tabla-vacia">Este bar todavía no recibió inventario.</div>';
  return `
    <table class="tabla">
      <thead><tr><th>Producto</th><th class="num">Inicial</th><th class="num">Reposición</th><th class="num">Total en el bar</th></tr></thead>
      <tbody>${productos.map(p => {
        const esB = p.tipo === 'BOTELLA';
        return `<tr>
          <td class="td-main"><strong>${esc(p.nombre)}</strong>
            <small>${esB ? `${esc(p.presentacion || '')}${p.abiertas.length ? ` · ${p.cerradas} cerradas + abiertas ${p.abiertas.map(b => fmtFrac(b.fraccion)).join(', ')}` : ''}` : esc(p.unidad || '')}
            ${p.retiro ? ` · retirado ${fmtNum(p.retiro)}` : ''}${p.transferido ? ` · ${p.transferido > 0 ? 'recibido de' : 'enviado a'} otro bar ${fmtNum(Math.abs(p.transferido))}` : ''}</small></td>
          <td class="num" data-label="Inicial">${fmtNum(p.inicial)}</td>
          <td class="num" data-label="Reposición">${fmtNum(p.reposicion)}</td>
          <td class="num" data-label="Total en el bar"><strong>${fmtNum(p.total)}</strong>${esB ? ' <small>botellas</small>' : ''}</td>
        </tr>`;
      }).join('')}</tbody>
    </table>`;
}

export function historialHtml(historial) {
  if (!historial.length) return '';
  return `
    <h2>Entregas</h2>
    <div class="list">${historial.map(h => `
      <div class="list-item" style="align-items:flex-start">
        <div>
          <strong>${esc(TIPO[h.tipo] || h.tipo)}</strong> <small style="display:inline">· ${esc(fmtFecha(h.fecha))} · ${esc(h.usuario)}</small>
          <small>${h.items.map(i => `${esc(i.producto)} ${i.abierta ? `(abierta ${fmtFrac(Math.abs(i.cantidad))})` : `× ${fmtNum(Math.abs(i.cantidad))}`}`).join(' · ')}</small>
          ${h.motivo ? `<small>Nota: ${esc(h.motivo)}</small>` : ''}
        </div>
      </div>`).join('')}</div>`;
}

/** Abre un modal con lo entregado a un bar. */
export async function verEntregado(barId, titulo) {
  const m = modal({ titulo: titulo || 'Lo entregado', ancho: 'ancho', cancelar: 'Cerrar', html: '<div id="ent"><div class="tabla-vacia">Cargando…</div></div>' });
  try {
    const r = await call('inventario.bar', { bar_id: barId });
    const el = $('#ent', m.form);
    if (el) el.innerHTML = `${r.jornada ? `<p class="muted" style="margin-top:0">Jornada: <strong>${esc(r.jornada.nombre)}</strong></p>` : ''}<div class="tabla-wrap">${tablaEntregado(r.productos)}</div>${historialHtml(r.historial)}`;
  } catch (e) {
    const el = $('#ent', m.form);
    if (el) el.innerHTML = `<div class="tabla-vacia">${esc(e.message)}</div>`;
  }
}
