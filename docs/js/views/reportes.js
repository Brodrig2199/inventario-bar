// Consultas: ventas por evento, por bar y por producto (cierres vigentes) + exportar CSV.
import { call } from '../api.js';
import { $, esc, render, fmtMoney, fmtNum, fmtFecha, badge } from '../ui.js';

/** Descarga un CSV (abre bien en Excel/Sheets: separador coma, BOM UTF-8). */
export function descargarCSV(nombre, filas) {
  const celda = v => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = '﻿' + filas.map(f => f.map(celda).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

const difHtml = d => d === null || d === undefined ? '<span class="muted">—</span>'
  : `<span class="${d < 0 ? 'neg' : d > 0 ? 'pos' : ''}">${d > 0 ? '+' : ''}${fmtMoney(d)}</span>`;

export function vistaReportes(state, eventoInicial) {
  document.getElementById('ctx-label').textContent = 'Reportes de venta';
  const v = { tab: 'evento', data: null, eventos: [] };
  render(`
    <section class="page">
      <a class="back-link" href="${state.me.esAdmin ? '#/admin' : '#/inicio'}">‹ Volver</a>
      <div class="page-head"><h1>Reportes de venta</h1>
        <button class="btn" id="csv">Exportar CSV</button></div>
      <p class="muted" style="margin-top:0">Calculado con los cierres vigentes. Los bares todavía abiertos no suman venta.</p>
      <div class="toolbar">
        <select id="f-evento" aria-label="Evento" style="width:auto;min-width:200px"><option value="">Todos los eventos</option></select>
        <label class="inline-field">Desde <input type="date" id="f-desde"></label>
        <label class="inline-field">Hasta <input type="date" id="f-hasta"></label>
      </div>
      <div class="stats" id="tot"></div>
      <div class="tabs" role="tablist">
        <button role="tab" data-tab="evento" class="on">Por evento</button>
        <button role="tab" data-tab="bar">Por bar</button>
        <button role="tab" data-tab="producto">Por producto</button>
      </div>
      <div class="tabla-wrap" id="tabla"><div class="tabla-vacia">Cargando…</div></div>
    </section>`);

  async function cargarEventos() {
    try {
      v.eventos = state.me.esAdmin
        ? await call('eventos.list', { incluirFinalizados: true })
        : state.me.eventos.filter(e => e.esAdminEvento);
      $('#f-evento').insertAdjacentHTML('beforeend', v.eventos.map(e =>
        `<option value="${esc(e.id)}" ${e.id === eventoInicial ? 'selected' : ''}>${esc(e.nombre)} · ${fmtFecha(e.fecha)}</option>`).join(''));
    } catch { /* el filtro queda solo con "Todos" */ }
  }

  async function cargar() {
    $('#tabla').innerHTML = '<div class="tabla-vacia">Cargando…</div>';
    try {
      v.data = await call('reportes.ventas', { evento_id: $('#f-evento').value, desde: $('#f-desde').value, hasta: $('#f-hasta').value });
      pintar();
    } catch (e) { $('#tabla').innerHTML = `<div class="tabla-vacia">${esc(e.message)}</div>`; }
  }

  function pintar() {
    const d = v.data, t = d.totales;
    $('#tot').innerHTML = `
      <div class="stat"><strong>${fmtMoney(t.total_venta)}</strong><small>Venta total</small></div>
      <div class="stat"><strong>${fmtMoney(t.dinero_reportado)}</strong><small>Dinero reportado</small></div>
      <div class="stat"><strong>${difHtml(t.diferencia)}</strong><small>Diferencia (bares con dinero reportado)</small></div>
      <div class="stat"><strong>${t.bares_cerrados}</strong><small>Bares cerrados${t.bares_abiertos ? ` · <span class="neg">${t.bares_abiertos} abiertos</span>` : ''}</small></div>`;
    document.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === v.tab));
    let html = '';
    if (v.tab === 'evento') {
      html = d.porEvento.length ? `
        <table class="tabla"><thead><tr><th>Evento</th><th class="num">Bares cerrados</th><th class="num">Venta</th><th class="num">Dinero</th><th class="num">Diferencia</th></tr></thead>
        <tbody>${d.porEvento.map(e => `<tr>
          <td class="td-main"><strong>${esc(e.evento)}</strong> ${badge(e.estado)}<small>${fmtFecha(e.fecha, { conAnio: true })}</small></td>
          <td class="num" data-label="Bares cerrados">${e.bares_cerrados} / ${e.bares}</td>
          <td class="num" data-label="Venta"><strong>${fmtMoney(e.total_venta)}</strong></td>
          <td class="num" data-label="Dinero">${e.dinero_reportado === null ? '—' : fmtMoney(e.dinero_reportado)}</td>
          <td class="num" data-label="Diferencia">${difHtml(e.diferencia)}</td></tr>`).join('')}</tbody></table>` : '';
    } else if (v.tab === 'bar') {
      html = d.porBar.length ? `
        <table class="tabla"><thead><tr><th>Bar</th><th>Cerró</th><th class="num">Venta</th><th class="num">Dinero</th><th class="num">Diferencia</th><th></th></tr></thead>
        <tbody>${d.porBar.map(b => `<tr>
          <td class="td-main"><strong>${esc(b.bar)}</strong><small>${esc(b.evento)}${Number(b.version) > 1 ? ` · versión ${esc(b.version)}` : ''}</small></td>
          <td data-label="Cerró"><small>${esc(b.cerrado_nombre)} · ${esc(fmtFecha(b.cerrado_en))}</small></td>
          <td class="num" data-label="Venta"><strong>${fmtMoney(b.total_venta)}</strong></td>
          <td class="num" data-label="Dinero">${b.dinero_reportado === null ? '—' : fmtMoney(b.dinero_reportado)}</td>
          <td class="num" data-label="Diferencia">${difHtml(b.diferencia)}</td>
          <td class="acc"><a class="btn btn-sm" href="#/cierre/${esc(b.bar_id)}">Ver cierre</a></td></tr>`).join('')}</tbody></table>` : '';
    } else {
      html = d.porProducto.length ? `
        <table class="tabla"><thead><tr><th>Producto</th><th class="num">Entregado</th><th class="num">Devuelto</th><th class="num">Vendido</th><th class="num">Venta</th></tr></thead>
        <tbody>${d.porProducto.map(p => `<tr>
          <td class="td-main"><strong>${esc(p.nombre)}</strong><small>${p.tipo === 'BOTELLA' ? 'botellas' : esc(p.unidad || '')}</small></td>
          <td class="num" data-label="Entregado">${fmtNum(p.entregado)}</td>
          <td class="num" data-label="Devuelto">${fmtNum(p.devuelto)}</td>
          <td class="num" data-label="Vendido">${p.tipo === 'BOTELLA' ? `<strong>${fmtNum(p.tragos)} tragos</strong> <small>${fmtNum(p.vendido)} botellas</small>` : `<strong>${fmtNum(p.vendido)}</strong>`}</td>
          <td class="num" data-label="Venta"><strong>${fmtMoney(p.monto)}</strong></td></tr>`).join('')}</tbody></table>` : '';
    }
    $('#tabla').innerHTML = html || '<div class="tabla-vacia">No hay cierres con estos filtros.</div>';
  }

  function exportar() {
    if (!v.data) return;
    const d = v.data;
    const filas = v.tab === 'evento'
      ? [['Evento', 'Fecha', 'Estado', 'Bares', 'Bares cerrados', 'Venta', 'Dinero reportado', 'Diferencia'],
        ...d.porEvento.map(e => [e.evento, e.fecha, e.estado, e.bares, e.bares_cerrados, e.total_venta, e.dinero_reportado, e.diferencia])]
      : v.tab === 'bar'
        ? [['Evento', 'Bar', 'Versión', 'Cerró', 'Fecha cierre', 'Venta', 'Dinero reportado', 'Diferencia'],
          ...d.porBar.map(b => [b.evento, b.bar, b.version, b.cerrado_nombre, b.cerrado_en, b.total_venta, b.dinero_reportado, b.diferencia])]
        : [['Producto', 'Control', 'Entregado', 'Devuelto', 'Vendido', 'Tragos', 'Venta'],
          ...d.porProducto.map(p => [p.nombre, p.tipo, p.entregado, p.devuelto, p.vendido, p.tipo === 'BOTELLA' ? p.tragos : '', p.monto])];
    descargarCSV(`ventas_por_${v.tab}.csv`, filas);
  }

  document.querySelector('.tabs').addEventListener('click', e => {
    const b = e.target.closest('[data-tab]');
    if (b) { v.tab = b.dataset.tab; if (v.data) pintar(); }
  });
  ['#f-evento', '#f-desde', '#f-hasta'].forEach(s => $(s).addEventListener('change', cargar));
  $('#csv').addEventListener('click', exportar);

  cargarEventos().then(cargar);
  return { refresh: c => { if (c.includes('global')) cargar(); } };
}
