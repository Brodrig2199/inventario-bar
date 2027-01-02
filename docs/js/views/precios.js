// Precios de venta del evento y excepciones por bar (solo admin general).
// Campo vacío = hereda (el bar hereda del evento; el evento hereda del precio base del producto).
import { call } from '../api.js';
import { $, $$, esc, render, toast, conBoton, modal, fmtMoney } from '../ui.js';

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
      <div class="page-head"><h1>Precios de venta</h1><button class="btn" id="corregir">Corregir cierres ya hechos</button></div>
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
  /** Un bar cerró con un precio equivocado: se recalcula el dinero con el precio de ahora, sin reabrir ni volver a contar. */
  async function corregirCierres() {
    if (!$('#guardar').disabled) return toast('Primero guarde los precios.', 'warn');
    let r;
    try { r = await call('precios.corregir', { evento_id: eventoId }); } catch (err) { return toast(err.message, 'err', 6000); }
    if (!r.productos.length) {
      return toast(r.n_cierres ? 'Los cierres ya tienen estos precios. Si hay uno mal, cámbielo aquí, guarde y vuelva a tocar este botón.' : 'Este evento no tiene bares cerrados.', 'warn', 8000);
    }
    const precio = (x, p) => `${fmtMoney(x.precio)}${x.de_a > 1 ? ` por ${x.de_a}` : ''}${p.tipo === 'BOTELLA' ? ' el trago' : ''}${p.tipo === 'BOTELLA' && x.botella !== null ? ` / ${fmtMoney(x.botella)} la botella` : ''}`;
    const marcados = f => r.productos.filter(p => f.querySelector(`[data-corr="${CSS.escape(p.id)}"]`).checked);
    const despues = f => Math.round((r.venta_antes + marcados(f).reduce((s, p) => s + p.diferencia, 0)) * 100) / 100;
    let form;
    modal({
      titulo: 'Corregir cierres ya hechos',
      html: `
        <p>Estos productos se cerraron con un precio distinto al de ahora. Marque <strong>solo</strong> los que estaban mal:</p>
        ${r.productos.map(p => `<label class="switch" style="display:flex;margin-bottom:.5rem"><input type="checkbox" data-corr="${esc(p.id)}" ${r.productos.length === 1 ? 'checked' : ''}>
          <span><strong>${esc(p.nombre)}</strong><br><small class="muted">${p.antes.map(x => precio(x, p)).join(', ')} → ${p.despues.map(x => precio(x, p)).join(', ')} · venta ${p.diferencia < 0 ? '−' : '+'}${fmtMoney(Math.abs(p.diferencia))}</small></span></label>`).join('')}
        <p>Venta del evento: ${fmtMoney(r.venta_antes)} → <strong id="corr-total"></strong></p>
        <p class="hint">Cambia el dinero de los cierres, también el faltante o sobrante de caja. No cambia cantidades, depósito ni lo que se reportó en caja.</p>
        <label class="field"><span>Motivo (obligatorio)</span><input name="motivo" required maxlength="200" placeholder="Ej. precio mal puesto"></label>`,
      submit: 'Corregir',
      onOpen(f) {
        form = f;
        const pinta = () => { $('#corr-total').textContent = fmtMoney(despues(form)); };
        f.addEventListener('change', pinta);
        pinta();
      },
      async onSubmit(x) {
        const ps = marcados(form);
        if (!ps.length) throw new Error('Marque al menos un producto.');
        const c = await call('precios.corregir', { evento_id: eventoId, aplicar: true, producto_ids: ps.map(p => p.id), motivo: x.motivo, esperado: despues(form) });
        toast(`Corregido: ${c.cierres.length} cierre(s). Venta ${fmtMoney(c.venta_antes)} → ${fmtMoney(c.venta_despues)}. Ya puede generar el informe de nuevo.`, 'ok', 9000);
      }
    });
  }

  pg.addEventListener('click', async e => {
    if (e.target.id === 'corregir') return conBoton(e.target, corregirCierres);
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
