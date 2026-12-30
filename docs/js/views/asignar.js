// Asignación (o retiro) de inventario de un bar. Admin general o del evento.
import { call } from '../api.js';
import { $, $$, esc, render, toast, fmtNum, fmtFrac, modal, isModalOpen, conBoton, fmtCajas, fmtCant, cantHtml } from '../ui.js';

export function vistaAsignar(state, barId) {
  document.getElementById('ctx-label').textContent = 'Asignar inventario';
  const v = { modo: 'asignar', stock: [], bar: null, ev: null, entregado: {} };
  render(`<section class="page" id="pg"><div class="tabla-vacia">Cargando…</div></section>`);

  async function cargar() {
    try {
      const [st, ib] = await Promise.all([call('deposito.stock'), call('inventario.bar', { bar_id: barId })]);
      v.stock = st.productos.filter(p => p.activo);
      v.bar = ib.bar;
      v.ev = ib.evento;
      v.entregado = Object.fromEntries(ib.productos.map(p => [p.id, p]));
      pintar();
    } catch (e) {
      $('#pg').innerHTML = `<a class="back-link" href="${state.me.esAdmin ? '#/eventos' : '#/inicio'}">‹ Volver</a><div class="card narrow"><p class="alert alert-err">${esc(e.message)}</p></div>`;
    }
  }

  function filas() {
    const asignar = v.modo === 'asignar';
    // En retiro solo se listan los productos que el bar tiene.
    const lista = asignar ? v.stock : v.stock.filter(p => v.entregado[p.id]?.total > 0)
      .concat(Object.values(v.entregado).filter(e => e.total > 0 && !v.stock.some(p => p.id === e.id)));
    if (!lista.length) return `<div class="tabla-vacia">${asignar ? 'No hay productos en el depósito.' : 'Este bar no tiene inventario para retirar.'}</div>`;
    return `
      <table class="tabla tabla-asignar">
        <thead><tr><th>Producto</th><th class="num">${asignar ? 'En depósito' : 'Cerradas en el bar'}</th><th class="num">Ya en el bar</th><th class="num">${asignar ? 'Asignar' : 'Retirar'}</th></tr></thead>
        <tbody>${lista.map(p => {
          const e = v.entregado[p.id] || { total: 0, cerradas: 0, abiertas: [] };
          const max = asignar ? p.cantidad : e.cerradas;
          const esB = p.tipo === 'BOTELLA';
          const abiertas = asignar ? (p.abiertas || []) : e.abiertas;
          const upc = Number(p.unidades_por_caja) || Number(v.stock.find(s => s.id === p.id)?.unidades_por_caja) || 1;
          return `<tr>
            <td class="td-main"><strong>${esc(p.nombre)}</strong>
              <small>${esB ? `${esc(p.presentacion || '')} · botellas cerradas` : esc(p.unidad || '')}</small>
              ${esB && abiertas.length ? `<div class="abiertas-sel">
                <small>${asignar ? 'Abiertas en depósito' : 'Abiertas en el bar'} (toque para incluir):</small>
                ${abiertas.map(b => `<button type="button" class="chip chip-sm" data-ab="${esc(b.id)}" aria-pressed="false">${fmtFrac(b.fraccion)}</button>`).join(' ')}
              </div>` : ''}</td>
            <td class="num" data-label="${asignar ? 'En depósito' : 'Cerradas en el bar'}">${fmtNum(max)}${fmtCajas(max, upc) ? `<small>${fmtCajas(max, upc)}</small>` : ''}${asignar && p.abiertas_equiv ? ` <small>+ ${fmtNum(p.abiertas_equiv)} abiertas</small>` : ''}</td>
            <td class="num" data-label="Ya en el bar">${cantHtml(e.total, upc)}</td>
            <td class="num" data-label="${asignar ? 'Asignar' : 'Retirar'}">
              <div class="cj-u" data-prod="${esc(p.id)}" data-nombre="${esc(p.nombre)}" data-upc="${upc}" data-max="${max}">
                ${upc > 1 ? `<input class="cj" type="number" min="0" step="1" inputmode="numeric" placeholder="cajas" title="Cajas de ${upc}" ${max <= 0 ? 'disabled' : ''} aria-label="Cajas de ${esc(p.nombre)}">` : ''}
                <input class="cant" type="number" min="0" step="1" inputmode="numeric" placeholder="${upc > 1 ? 'unid.' : '0'}"
                  ${max <= 0 ? 'disabled' : ''} aria-label="Unidades de ${esc(p.nombre)}">
              </div>
              <small class="cj-total"></small>
            </td>
          </tr>`;
        }).join('')}</tbody>
      </table>`;
  }

  function pintar() {
    const asignar = v.modo === 'asignar';
    document.getElementById('ctx-label').textContent = `${v.bar.nombre} · ${v.ev.nombre}`;
    $('#pg').innerHTML = `
      <a class="back-link" href="#/${state.me.esAdmin ? 'eventos' : 'evento'}/${esc(v.ev.id)}">‹ ${esc(v.ev.nombre)}</a>
      <div class="page-head">
        <div><h1>${esc(v.bar.nombre)}</h1><p class="muted">${esc(v.ev.nombre)}</p></div>
      </div>
      <div class="seg seg-inline">
        <label><input type="radio" name="modo" value="asignar" ${asignar ? 'checked' : ''}>Asignar del depósito</label>
        <label><input type="radio" name="modo" value="retirar" ${!asignar ? 'checked' : ''}>Retirar (corrección)</label>
      </div>
      ${asignar ? '' : '<p class="alert alert-warn">Use el retiro solo para corregir una asignación antes del cierre. Lo que sobre al final se cuenta en el cierre del bar.</p>'}
      <div class="tabla-wrap">${filas()}</div>
      <label class="field" style="margin-top:1rem"><span>${asignar ? 'Nota (opcional)' : 'Motivo del retiro (obligatorio)'}</span>
        <input id="nota" maxlength="200" ${asignar ? '' : 'required'}></label>
      <div class="sticky-foot">
        <span id="resumen" class="muted">Nada seleccionado</span>
        <button class="btn btn-primary" id="enviar" disabled>${asignar ? `Asignar a ${esc(v.bar.nombre)}` : 'Retirar al depósito'}</button>
      </div>`;
  }

  function seleccion() {
    const items = $$('.cj-u', $('#pg')).map(c => {
      const cj = Number(c.querySelector('.cj')?.value || 0);
      const u = Number(c.querySelector('.cant').value || 0);
      return { producto_id: c.dataset.prod, nombre: c.dataset.nombre, cantidad: cj * Number(c.dataset.upc) + u, max: Number(c.dataset.max), upc: Number(c.dataset.upc), cj, u };
    }).filter(i => i.cantidad > 0);
    const abiertas = $$('[data-ab].on', $('#pg')).map(b => ({ id: b.dataset.ab, nombre: b.closest('tr').querySelector('strong').textContent, frac: b.textContent }));
    return { items, abiertas };
  }

  function actualizarResumen() {
    const { items, abiertas } = seleccion();
    const malos = items.filter(i => !Number.isInteger(i.cj) || !Number.isInteger(i.u) || i.cantidad > i.max);
    $$('.cj-u', $('#pg')).forEach(c => {
      const it = items.find(i => i.producto_id === c.dataset.prod);
      c.querySelectorAll('input').forEach(i => i.classList.toggle('invalido', !!it && malos.includes(it)));
      const t = c.parentElement.querySelector('.cj-total');
      t.textContent = it && Number(c.dataset.upc) > 1 && it.cj ? `= ${fmtNum(it.cantidad)} unid.` : '';
    });
    const n = items.length + abiertas.length;
    $('#resumen').textContent = malos.length
      ? `Revise: ${malos.map(m => m.nombre).join(', ')} supera lo disponible`
      : n ? `${items.length} producto(s)${abiertas.length ? ` + ${abiertas.length} abierta(s)` : ''}` : 'Nada seleccionado';
    $('#resumen').classList.toggle('neg', malos.length > 0);
    $('#enviar').disabled = !n || malos.length > 0;
  }

  const pg = $('#pg');
  pg.addEventListener('input', e => { if (e.target.closest('.cj-u')) actualizarResumen(); });
  pg.addEventListener('change', e => { if (e.target.name === 'modo') { v.modo = e.target.value; pintar(); } });
  pg.addEventListener('click', e => {
    const ab = e.target.closest('[data-ab]');
    if (ab) { ab.classList.toggle('on'); ab.setAttribute('aria-pressed', ab.classList.contains('on')); actualizarResumen(); }
    if (e.target.id === 'enviar') confirmarEnvio();
  });

  function confirmarEnvio() {
    const asignar = v.modo === 'asignar';
    const nota = $('#nota').value.trim();
    if (!asignar && !nota) { toast('Indique el motivo del retiro.', 'warn'); $('#nota').focus(); return; }
    const { items, abiertas } = seleccion();
    modal({
      titulo: asignar ? `Asignar a ${v.bar.nombre}` : `Retirar de ${v.bar.nombre}`,
      html: `
        <p>${asignar ? 'Saldrá del depósito y quedará entregado al bar:' : 'Volverá al depósito:'}</p>
        <ul class="resumen-lista">
          ${items.map(i => `<li><span>${esc(i.nombre)}</span><strong>${fmtCant(i.cantidad, i.upc)}</strong></li>`).join('')}
          ${abiertas.map(a => `<li><span>${esc(a.nombre)} (abierta)</span><strong>${esc(a.frac)}</strong></li>`).join('')}
        </ul>
        ${nota ? `<p class="muted">Nota: ${esc(nota)}</p>` : ''}`,
      submit: asignar ? 'Confirmar asignación' : 'Confirmar retiro',
      async onSubmit() {
        await call('inventario.asignar', {
          bar_id: barId, modo: v.modo, nota,
          items: items.map(i => ({ producto_id: i.producto_id, cantidad: i.cantidad })),
          abiertas: abiertas.map(a => a.id)
        });
        toast(asignar ? 'Inventario asignado' : 'Retiro registrado', 'ok');
        await cargar();
      }
    });
  }

  cargar();
  return { conservar: true,
    refresh: c => {
      // No recargar si el usuario está escribiendo cantidades
      if (isModalOpen() || seleccion().items.length || seleccion().abiertas.length) return;
      if (c.includes('global')) cargar();
    }
  };
}
