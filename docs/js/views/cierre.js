// Cierre de un bar: conteo de devolución, cálculo de venta, confirmación, resultado y reapertura.
// El cálculo en pantalla es una guía; el servidor recalcula todo al revisar y al confirmar.
import { call } from '../api.js';
import { $, $$, esc, render, toast, fmtMoney, fmtNum, fmtFrac, fmtFecha, badge, modal, borrador } from '../ui.js';

const EPS = 1e-9;
const r4 = n => Math.round(n * 10000) / 10000;
const r2 = n => Math.round(n * 100) / 100;
const FR = [[0, 'Vacía'], [0.25, '¼'], [0.5, '½'], [0.75, '¾']];

/** Misma fórmula que el servidor (Cierres.gs). pr = precios del bar (evento/bar/base ya resueltos). */
function calcularLinea(p, prod, pr, c) {
  pr = pr || {};
  if (p.tipo === 'UNIDAD') {
    const dev = Math.max(0, Math.floor(Number(c.cerradas) || 0));
    const vendido = p.total - dev;
    const upv = Number(pr.unidades_por_venta) || 1;
    const paquetes = Math.floor(vendido / upv + EPS);
    return { dev, vendido, tragos: null, upv, paquetes, sueltas: vendido - paquetes * upv,
      monto: r2(paquetes * (Number(pr.precio_unidad) || 0)), error: dev > p.total ? `Máximo ${p.total}` : '' };
  }
  const cerr = Math.max(0, Math.floor(Number(c.cerradas) || 0));
  const fr = (c.fracciones || []).map(Number);
  const dev = r4(cerr + fr.reduce((s, f) => s + (f || 0), 0));
  const vendido = r4(p.total - dev);
  const tragos = Math.floor(Math.max(0, vendido) * (Number(prod?.tragos_por_botella) || 0) + EPS);
  let error = '';
  if (cerr > p.cerradas) error = `Solo se entregaron ${p.cerradas} cerradas`;
  else if (fr.some(f => !(f >= 0 && f < 1))) error = 'Cada abierta debe ser de 0 a menos de 1';
  else if (fr.length > p.cerradas - cerr + p.abiertas.length) error = 'Demasiadas botellas abiertas';
  else if (dev > p.total + EPS) error = 'Lo devuelto supera lo entregado';
  return { dev, vendido, tragos, monto: r2(tragos * (Number(pr.precio_trago) || 0)), error };
}

/** Tabla del cierre (vista previa del servidor o cierre guardado). */
export function tablaCierre(lineas) {
  const conCosto = lineas.some(l => l.costo_total !== undefined);
  return `
    <table class="tabla tabla-cierre">
      <thead><tr><th>Producto</th><th class="num">Entregado</th><th class="num">Devuelto</th><th class="num">Vendido</th><th class="num">Precio</th><th class="num">Venta</th>${conCosto ? '<th class="num">Costo</th>' : ''}</tr></thead>
      <tbody>${lineas.map(l => {
        const esB = l.tipo === 'BOTELLA';
        const fr = (l.dev_fracciones || []);
        return `<tr>
          <td class="td-main"><strong>${esc(l.nombre)}</strong><small>${esB ? `${esc(l.presentacion || '')} · ${fmtNum(l.tragos_por_botella)} tragos/botella` : esc(l.unidad || '')}</small></td>
          <td class="num" data-label="Entregado">${fmtNum(l.entregado_total)}${Number(l.entregado_reposicion) ? ` <small>${fmtNum(l.entregado_inicial)} + ${fmtNum(l.entregado_reposicion)} repos.</small>` : ''}</td>
          <td class="num" data-label="Devuelto">${fmtNum(l.dev_total)}${esB && fr.length ? ` <small>${fmtNum(l.dev_cerradas)} cerr. + ${fr.map(f => f ? fmtFrac(f) : 'vacía').join(', ')}</small>` : ''}</td>
          <td class="num" data-label="Vendido">${esB ? `<strong>${fmtNum(l.tragos_vendidos)} tragos</strong> <small>${fmtNum(l.vendido)} botellas</small>`
            : Number(l.unidades_por_venta) > 1 ? `<strong>${fmtNum(l.paquetes_vendidos)} paq.</strong> <small>${fmtNum(l.vendido)} unid.${Number(l.unidades_sueltas) ? ` · ${fmtNum(l.unidades_sueltas)} sueltas sin cobrar` : ''}</small>`
            : `<strong>${fmtNum(l.vendido)}</strong>`}</td>
          <td class="num" data-label="Precio">${fmtMoney(l.precio_aplicado)}<small>${esB ? 'por trago' : Number(l.unidades_por_venta) > 1 ? `por ${l.unidades_por_venta}` : 'por unidad'}</small></td>
          <td class="num" data-label="Venta"><strong>${fmtMoney(l.monto)}</strong></td>
          ${conCosto ? `<td class="num" data-label="Costo">${l.costo_total === '' || l.costo_total === null ? '<span class="muted">—</span>' : fmtMoney(l.costo_total)}</td>` : ''}
        </tr>`;
      }).join('')}</tbody>
    </table>`;
}

function totalesHtml(c) {
  const dif = c.diferencia === '' || c.diferencia === null || c.diferencia === undefined ? null : Number(c.diferencia);
  return `
    <div class="stats">
      <div class="stat"><strong>${fmtMoney(c.total_venta)}</strong><small>Venta calculada</small></div>
      <div class="stat"><strong>${c.dinero_reportado === '' || c.dinero_reportado === null ? '—' : fmtMoney(c.dinero_reportado)}</strong><small>Dinero en caja</small></div>
      <div class="stat"><strong class="${dif === null ? '' : dif < 0 ? 'neg' : dif > 0 ? 'pos' : ''}">${dif === null ? '—' : (dif > 0 ? '+' : '') + fmtMoney(dif)}</strong>
        <small>${dif === null ? 'Diferencia' : dif < 0 ? 'Faltante' : dif > 0 ? 'Sobrante' : 'Cuadra exacto'}</small></div>
    </div>`;
}

export function vistaCierre(state, barId) {
  document.getElementById('ctx-label').textContent = 'Cierre de bar';
  const v = { data: null, entregado: [], prods: {}, conteo: {}, dinero: '', obs: '' };
  const clave = `cierre_${barId}`;
  render(`<section class="page" id="pg"><div class="tabla-vacia">Cargando…</div></section>`);

  async function cargar() {
    try {
      const [g, ib, ps] = await Promise.all([
        call('cierres.get', { bar_id: barId }),
        call('inventario.bar', { bar_id: barId }),
        call('productos.list', { incluirInactivos: true })
      ]);
      v.data = g;
      v.entregado = ib.productos.filter(p => p.total > 0);
      v.prods = Object.fromEntries(ps.map(p => [p.id, p]));
      document.getElementById('ctx-label').textContent = `Cierre · ${g.bar.nombre}`;
      if (g.bar.estado === 'CERRADO') pintarResultado();
      else {
        const b = borrador.get(clave);
        if (b) { v.conteo = b.conteo || {}; v.dinero = b.dinero || ''; v.obs = b.obs || ''; }
        pintarFormulario();
      }
    } catch (e) {
      $('#pg').innerHTML = `<div class="card narrow"><p class="alert alert-err">${esc(e.message)}</p></div>`;
    }
  }

  const volver = () => `<a class="back-link" href="#/evento/${esc(v.data.evento.id)}">‹ ${esc(v.data.evento.nombre)}</a>`;

  /* ---------- Formulario de conteo ---------- */
  function pintarFormulario() {
    const g = v.data;
    $('#pg').innerHTML = `
      ${volver()}
      <div class="page-head">
        <div><h1>Cerrar ${esc(g.bar.nombre)}</h1><p class="muted">${esc(g.evento.nombre)} · ${fmtFecha(g.evento.fecha)}</p></div>
        ${badge(g.bar.estado)}
      </div>
      ${g.solicitudes_pendientes ? `<p class="alert alert-warn">Hay ${g.solicitudes_pendientes} solicitud(es) pendiente(s) de este bar. Despáchelas o rechácelas antes de cerrar.</p>` : ''}
      <p class="muted">Cuente lo que <strong>devuelve</strong> el bar. Para botellas: las cerradas y, por cada botella abierta, cuánto le queda.</p>
      <div id="lineas" class="cierre-lineas">
        ${v.entregado.length ? v.entregado.map(lineaHtml).join('') : '<div class="tabla-vacia">Este bar no recibió inventario. Puede cerrarlo con venta $0.</div>'}
      </div>
      <div class="card">
        <div class="row2">
          <label class="field"><span>Dinero reportado en caja (opcional)</span>
            <input id="dinero" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(v.dinero)}" placeholder="$0.00"></label>
          <label class="field"><span>Observaciones</span><input id="obs" maxlength="500" value="${esc(v.obs)}"></label>
        </div>
      </div>
      <div class="sticky-foot">
        <span id="total-pie"></span>
        <button class="btn btn-primary" id="revisar" ${g.solicitudes_pendientes ? 'disabled' : ''}>Revisar y cerrar</button>
      </div>`;
    recalcular();
  }

  function lineaHtml(p) {
    const c = v.conteo[p.id] || {};
    const esB = p.tipo === 'BOTELLA';
    return `
      <div class="cierre-linea" data-id="${esc(p.id)}">
        <div class="cl-head">
          <div><strong>${esc(p.nombre)}</strong>
            <small>Entregado: <strong>${fmtNum(p.total)}</strong> ${esB ? `botellas (${p.cerradas} cerradas${p.abiertas.length ? ` + abiertas ${p.abiertas.map(b => fmtFrac(b.fraccion)).join(', ')}` : ''})` : esc(p.unidad || '')}</small></div>
          <div class="cl-res" data-res></div>
        </div>
        <div class="cl-body">
          <label class="field"><span>${esB ? 'Botellas cerradas devueltas' : `Devueltas (${esc(p.unidad || 'unidades')})`}</span>
            <input type="number" min="0" step="1" inputmode="numeric" data-cerradas value="${esc(c.cerradas ?? '')}" placeholder="0"></label>
          ${esB ? `
            <div class="field"><span>Botellas abiertas devueltas</span>
              <div data-abiertas>${(c.fracciones || []).map((f, i) => abiertaHtml(f, i)).join('')}</div>
              <button type="button" class="btn btn-sm" data-add-abierta>+ Botella abierta</button>
            </div>` : ''}
        </div>
        <small class="neg" data-err></small>
      </div>`;
  }

  function abiertaHtml(f, i) {
    return `
      <div class="abierta-row" data-i="${i}">
        <span class="muted">#${i + 1}</span>
        ${FR.map(([val, txt]) => `<button type="button" class="chip ${f !== '' && Number(f) === val ? 'on' : ''}" data-fr="${val}">${txt}</button>`).join('')}
        <input type="number" min="0" max="0.99" step="0.01" inputmode="decimal" value="${esc(f)}" data-frv aria-label="Fracción restante">
        <button type="button" class="x" data-quitar-ab aria-label="Quitar">×</button>
      </div>`;
  }

  function leerConteo() {
    v.conteo = {};
    $$('.cierre-linea', $('#pg')).forEach(el => {
      const fr = $$('[data-frv]', el).map(i => i.value === '' ? NaN : Number(i.value));
      v.conteo[el.dataset.id] = { cerradas: $('[data-cerradas]', el).value, fracciones: fr };
    });
    v.dinero = $('#dinero')?.value ?? '';
    v.obs = $('#obs')?.value ?? '';
    borrador.set(clave, { conteo: v.conteo, dinero: v.dinero, obs: v.obs });
  }

  function recalcular() {
    leerConteo();
    let total = 0, errores = 0;
    v.entregado.forEach(p => {
      const el = $(`.cierre-linea[data-id="${CSS.escape(p.id)}"]`);
      // Precios del evento/bar; si el backend todavía no los envía (versión anterior), usa los del producto.
      const r = calcularLinea(p, v.prods[p.id], v.data.precios?.[p.id] || v.prods[p.id], v.conteo[p.id] || {});
      const sinValor = (v.conteo[p.id]?.fracciones || []).some(f => Number.isNaN(f));
      const error = sinValor ? 'Indique cuánto le queda a cada botella abierta' : r.error;
      if (error) errores++;
      total += error ? 0 : r.monto;
      $('[data-err]', el).textContent = error;
      el.classList.toggle('con-error', !!error);
      const vend = p.tipo === 'BOTELLA' ? `${fmtNum(r.tragos)} tragos`
        : r.upv > 1 ? `${fmtNum(r.paquetes)} × ${r.upv}${r.sueltas ? ` (+${fmtNum(r.sueltas)} sueltas)` : ''}` : fmtNum(r.vendido);
      $('[data-res]', el).innerHTML = error ? '' : `Vendido: <strong>${vend}</strong><br><strong>${fmtMoney(r.monto)}</strong>`;
    });
    total = r2(total);
    const din = v.dinero === '' ? null : Number(v.dinero);
    const dif = din === null ? null : r2(din - total);
    $('#total-pie').innerHTML = `Venta: <strong>${fmtMoney(total)}</strong>${dif === null ? '' : ` · <span class="${dif < 0 ? 'neg' : dif > 0 ? 'pos' : ''}">${dif < 0 ? 'Faltan' : dif > 0 ? 'Sobran' : 'Cuadra'} ${dif ? fmtMoney(Math.abs(dif)) : ''}</span>`}`;
    $('#revisar').disabled = errores > 0 || !!v.data.solicitudes_pendientes;
  }

  const pg = $('#pg');
  pg.addEventListener('input', e => {
    if (!v.data || v.data.bar.estado === 'CERRADO') return;
    if (e.target.matches('[data-frv]')) {
      const row = e.target.closest('.abierta-row');
      $$('[data-fr]', row).forEach(b => b.classList.toggle('on', e.target.value !== '' && Number(b.dataset.fr) === Number(e.target.value)));
    }
    recalcular();
  });
  pg.addEventListener('click', e => {
    if (!v.data || v.data.bar.estado === 'CERRADO') return;
    const linea = e.target.closest('.cierre-linea');
    if (e.target.closest('[data-add-abierta]')) {
      const cont = $('[data-abiertas]', linea);
      cont.insertAdjacentHTML('beforeend', abiertaHtml('', cont.children.length));
      recalcular();
    }
    const fr = e.target.closest('[data-fr]');
    if (fr) {
      const row = fr.closest('.abierta-row');
      $('[data-frv]', row).value = fr.dataset.fr;
      $$('[data-fr]', row).forEach(b => b.classList.toggle('on', b === fr));
      recalcular();
    }
    if (e.target.closest('[data-quitar-ab]')) {
      const cont = e.target.closest('[data-abiertas]');
      e.target.closest('.abierta-row').remove();
      $$('.abierta-row', cont).forEach((r, i) => { r.dataset.i = i; r.querySelector('span').textContent = `#${i + 1}`; });
      recalcular();
    }
    if (e.target.id === 'revisar') revisar();
  });

  async function revisar() {
    leerConteo();
    const btn = $('#revisar');
    btn.disabled = true; btn.classList.add('busy');
    let pv;
    try {
      pv = await call('cierres.preview', { bar_id: barId, conteo: v.conteo, dinero_reportado: v.dinero });
    } catch (e) {
      toast(e.message, 'err', 6000);
      return;
    } finally {
      btn.disabled = false; btn.classList.remove('busy');
    }
    modal({
      titulo: `Confirmar cierre de ${v.data.bar.nombre}`,
      ancho: 'ancho',
      html: `
        <div class="tabla-wrap">${pv.lineas.length ? tablaCierre(pv.lineas) : '<div class="tabla-vacia">Sin productos.</div>'}</div>
        ${totalesHtml(pv)}
        <p class="alert alert-warn">Lo devuelto vuelve al depósito y el bar queda <strong>bloqueado</strong>. Solo el administrador general puede reabrirlo.</p>`,
      submit: 'Confirmar cierre',
      async onSubmit() {
        await call('cierres.confirmar', { bar_id: barId, conteo: v.conteo, dinero_reportado: v.dinero, observaciones: v.obs });
        borrador.del(clave);
        toast(`${v.data.bar.nombre} cerrado`, 'ok');
        await cargar();
      }
    });
  }

  /* ---------- Resultado (bar cerrado) ---------- */
  function pintarResultado() {
    const g = v.data;
    const c = g.vigente;
    const anulados = g.historial.filter(h => h.estado === 'ANULADO');
    $('#pg').innerHTML = `
      ${volver()}
      <div class="page-head">
        <div>
          <h1>Cierre ${esc(g.bar.nombre)} ${badge('CERRADO')}</h1>
          <p class="muted">${esc(g.evento.nombre)} · ${fmtFecha(g.evento.fecha)}</p>
          <p><strong>${esc(c.cerrado_nombre)}</strong> cerró ${esc(g.bar.nombre)} – ${esc(g.evento.nombre)} – ${esc(fmtFecha(c.cerrado_en))}${Number(c.version) > 1 ? ` <span class="badge badge-info">Versión ${esc(c.version)}</span>` : ''}</p>
        </div>
        <div class="toolbar no-print" style="margin:0">
          <button class="btn" id="imprimir">Imprimir</button>
          ${g.puedeReabrir && g.evento.estado !== 'FINALIZADO' ? '<button class="btn btn-danger" id="reabrir">Reabrir bar</button>' : ''}
        </div>
      </div>
      ${totalesHtml(c)}
      <div class="tabla-wrap">${c.lineas.length ? tablaCierre(c.lineas) : '<div class="tabla-vacia">El bar no tenía inventario.</div>'}</div>
      ${c.observaciones ? `<p class="card">Observaciones: ${esc(c.observaciones)}</p>` : ''}
      ${anulados.length ? `
        <details class="card">
          <summary><strong>Cierres anteriores anulados (${anulados.length})</strong></summary>
          <ul>${anulados.map(h => `<li>Versión ${esc(h.version)}: ${fmtMoney(h.total_venta)} · cerró ${esc(h.cerrado_nombre)} ${esc(fmtFecha(h.cerrado_en))} · reabrió ${esc(h.anulado_nombre)} ${esc(fmtFecha(h.anulado_en))} — ${esc(h.motivo_anulacion)}</li>`).join('')}</ul>
        </details>` : ''}`;
    $('#imprimir').addEventListener('click', () => window.print());
    $('#reabrir')?.addEventListener('click', () => modal({
      titulo: `Reabrir ${g.bar.nombre}`,
      html: `
        <p>El cierre se anula y lo que se devolvió sale otra vez del depósito. Después se puede volver a contar y cerrar.</p>
        <label class="field"><span>Motivo (queda registrado)</span><input name="motivo" required maxlength="300" placeholder="Ej. error en el conteo de ron"></label>`,
      submit: 'Reabrir', peligro: true,
      async onSubmit(d) {
        await call('cierres.reabrir', { bar_id: barId, motivo: d.motivo });
        toast(`${g.bar.nombre} reabierto`, 'ok');
        await cargar();
      }
    }));
  }

  cargar();
  return {
    conservar: true,
    refresh: c => {
      // Solo refrescar el resultado; no pisar un conteo en curso.
      if (v.data?.bar.estado === 'CERRADO' && c.includes(v.data.evento.id)) cargar();
    }
  };
}
