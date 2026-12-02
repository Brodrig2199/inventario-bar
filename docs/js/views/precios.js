// Precios de venta del evento y excepciones por bar (solo admin general).
// Campo vacío = hereda (el bar hereda del evento; el evento hereda del precio base del producto).
import { call } from '../api.js';
import { $, $$, esc, render, toast, conBoton } from '../ui.js';

export function vistaPrecios(state, eventoId) {
  document.getElementById('ctx-label').textContent = 'Precios del evento';
  const v = { barId: '', data: null, bares: [], q: '' };
  render(`<section class="page" id="pg"><div class="tabla-vacia">Cargando…</div></section>`);

  async function cargar() {
    try {
      const [ev, pr] = await Promise.all([call('eventos.get', { id: eventoId }), call('precios.get', { evento_id: eventoId, bar_id: v.barId })]);
      v.bares = ev.bares;
      v.data = pr;
      pintar();
    } catch (e) {
      $('#pg').innerHTML = `<div class="card narrow"><p class="alert alert-err">${esc(e.message)}</p></div>`;
    }
  }

  const num = (name, valor, heredado, attrs = '') => `
    <input type="number" min="0" step="${name === 'unidades_por_venta' ? 1 : 0.01}" inputmode="${name === 'unidades_por_venta' ? 'numeric' : 'decimal'}"
      data-k="${name}" value="${valor === '' || valor === null ? '' : esc(valor)}"
      placeholder="${heredado === '' || heredado === null || heredado === undefined ? '—' : esc(name === 'unidades_por_venta' ? heredado : Number(heredado).toFixed(2))}" ${attrs}>`;

  function pintar() {
    const d = v.data;
    const nombreBar = v.barId ? (v.bares.find(b => b.id === v.barId)?.nombre || '') : '';
    const q = v.q.trim().toLowerCase();
    const lista = d.productos.filter(p => !q || `${p.nombre} ${p.categoria}`.toLowerCase().includes(q));
    $('#pg').innerHTML = `
      <a class="back-link" href="#/eventos/${esc(eventoId)}">‹ ${esc(d.evento.nombre)}</a>
      <div class="page-head"><h1>Precios de venta</h1></div>
      <div class="toolbar">
        <select id="bar" aria-label="Aplicar a" style="width:auto;min-width:220px">
          <option value="">Todo el evento</option>
          ${v.bares.map(b => `<option value="${esc(b.id)}" ${b.id === v.barId ? 'selected' : ''}>Solo ${esc(b.nombre)}${b.zona ? ` (${esc(b.zona)})` : ''}</option>`).join('')}
        </select>
        <div class="grow"><input type="search" id="q" placeholder="Buscar producto" value="${esc(v.q)}" aria-label="Buscar"></div>
      </div>
      <p class="hint">${v.barId
        ? `Excepciones para <strong>${esc(nombreBar)}</strong>. Deje vacío para usar el precio del evento (el que se ve en gris).`
        : 'Precios para <strong>todos los bares</strong> de este evento. Deje vacío para usar el precio base del producto (el que se ve en gris).'}
        "Se vende de a" permite paquetes: por ejemplo 3 sodas por $10.</p>
      <div class="tabla-wrap">
        <table class="tabla tabla-precios">
          <thead><tr><th>Producto</th><th class="num">Precio</th><th class="num">Se vende de a</th><th class="num">Precio botella</th></tr></thead>
          <tbody>${lista.map(p => {
            const h = p.heredado, o = p.propio;
            return `<tr data-id="${esc(p.id)}">
              <td class="td-main"><strong>${esc(p.nombre)}</strong><small>${p.tipo === 'BOTELLA' ? `${esc(p.presentacion || '')} · precio por trago` : p.tipo === 'SERVICIO' ? 'sin inventario' : esc(p.unidad || '')}</small></td>
              <td class="num" data-label="${p.tipo === 'BOTELLA' ? 'Por trago' : 'Precio'}">${p.tipo === 'BOTELLA' ? num('precio_trago', o.precio_trago, h.precio_trago) : num('precio_unidad', o.precio_unidad, h.precio_unidad)}</td>
              <td class="num" data-label="Se vende de a">${p.tipo === 'UNIDAD' ? num('unidades_por_venta', o.unidades_por_venta, h.unidades_por_venta, 'min="1"') : '<span class="muted">—</span>'}</td>
              <td class="num" data-label="Precio botella">${p.tipo === 'BOTELLA' ? num('precio_botella', o.precio_botella, h.precio_botella) : '<span class="muted">—</span>'}</td>
            </tr>`;
          }).join('')}</tbody>
        </table>
      </div>
      <div class="sticky-foot">
        <span class="muted" id="pie">Sin cambios</span>
        <button class="btn btn-primary" id="guardar" disabled>Guardar precios</button>
      </div>`;
  }

  const pg = $('#pg');
  pg.addEventListener('change', e => {
    if (e.target.id === 'bar') {
      if (!$('#guardar').disabled && !confirm('Hay cambios sin guardar. ¿Descartarlos?')) { e.target.value = v.barId; return; }
      v.barId = e.target.value;
      cargar();
    }
  });
  pg.addEventListener('input', e => {
    if (e.target.id === 'q') {
      const sucios = $$('tr.sucio', pg).length;
      if (sucios) { toast('Guarde los cambios antes de buscar.', 'warn'); e.target.value = v.q; return; }
      v.q = e.target.value; pintar(); $('#q').focus(); return;
    }
    const tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    tr.classList.add('sucio');
    const n = $$('tr.sucio', pg).length;
    $('#pie').textContent = `${n} producto(s) con cambios`;
    $('#guardar').disabled = false;
  });
  pg.addEventListener('click', async e => {
    if (e.target.id !== 'guardar') return;
    const items = $$('tr.sucio', pg).map(tr => {
      const it = { producto_id: tr.dataset.id };
      $$('[data-k]', tr).forEach(i => { it[i.dataset.k] = i.value; });
      return it;
    });
    await conBoton(e.target, async () => {
      try {
        const r = await call('precios.save', { evento_id: eventoId, bar_id: v.barId, items });
        toast(r.cambios ? `Precios guardados (${r.cambios})` : 'No había cambios', 'ok');
        await cargar();
      } catch (err) { toast(err.message, 'err', 6000); }
    });
  });

  cargar();
  return { conservar: true, refresh: () => { /* no pisar precios en edición */ } };
}
