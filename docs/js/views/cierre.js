// Cierre de un bar: conteo (devuelto, merma, botellas completas, sin inventario), cortesías/cuentas,
// cierre de caja, confirmación, resultado y reapertura.
// El cálculo en pantalla es una guía; el servidor recalcula todo al revisar y al confirmar.
import { call } from '../api.js';
import { $, $$, esc, render, toast, fmtMoney, fmtNum, fmtFrac, fmtFecha, badge, modal, isModalOpen, borrador, fmtCant, cantHtml, campoCant } from '../ui.js';
import { medidaTxt } from './regalias.js';

const EPS = 1e-9;
const r4 = n => Math.round(n * 10000) / 10000;
const r2 = n => Math.round(n * 100) / 100;
const FR = [[0, 'Vacía'], [0.25, '¼'], [0.5, '½'], [0.75, '¾']];
const TIPOS = { CORTESIA: 'Cortesía', PERSONAL: 'Consumo de personal', CUENTA: 'Cuenta por cobrar' };
const BILLETES = [100, 50, 20, 10, 5, 2, 1];
const MONEDAS = [1, 0.5, 0.25, 0.1, 0.05, 0.01];
const vacio = v => v === undefined || v === null || String(v).trim() === '';
const num = v => (vacio(v) ? 0 : Number(v));

/* ======================= Cálculo (igual que Cierres.gs) ======================= */

function precioUnitario(prod, pr) {
  if (prod.tipo === 'BOTELLA') return num(pr.precio_trago) * num(prod.tragos_por_botella);
  if (prod.tipo === 'UNIDAD') return num(pr.precio_unidad) / (num(pr.unidades_por_venta) || 1);
  return num(pr.precio_unidad);
}

function valorizarConsumo(c, prod, pr) {
  const cant = num(c.cantidad);
  if (prod.tipo === 'BOTELLA' && c.medida !== 'BOTELLA') {
    return { equiv: r4(cant / (num(prod.tragos_por_botella) || 1)), valor: r2(cant * num(pr.precio_trago)) };
  }
  if (prod.tipo === 'BOTELLA') {
    const pb = vacio(pr.precio_botella) ? precioUnitario(prod, pr) : num(pr.precio_botella);
    return { equiv: cant, valor: r2(cant * pb) };
  }
  return { equiv: cant, valor: r2(cant * precioUnitario(prod, pr)) };
}

/** mermaBar = lo que ya reportó el bar; c.merma = lo que agrega el administrador. */
function calcularLinea(p, prod, pr, c, cort, mermaBar = 0) {
  pr = pr || {};
  const merma = num(c.merma) < 0 ? num(c.merma) : r4(num(c.merma) + mermaBar);
  if (p.tipo === 'UNIDAD') {
    const dev = Math.max(0, Math.floor(num(c.cerradas)));
    const consumo = p.total - dev;
    const vendido = consumo - merma - cort;
    const upv = num(pr.unidades_por_venta) || 1;
    const paquetes = Math.floor(Math.max(0, vendido) / upv + EPS);
    let error = '';
    if (num(c.cerradas) < 0 || !Number.isInteger(num(c.cerradas))) error = 'Lo devuelto debe ser un número entero de cajas y unidades';
    else if (dev > p.total) error = `Máximo ${fmtCant(p.total, prod?.unidades_por_caja)}`;
    else if (!Number.isInteger(merma) || merma < 0) error = 'La merma debe ser un número entero';
    else if (vendido < 0) error = 'Merma + cortesías superan lo consumido';
    return { consumo, vendido, upv, paquetes, sueltas: Math.max(0, vendido) - paquetes * upv, monto: r2(paquetes * num(pr.precio_unidad)), error };
  }
  const cerr = Math.max(0, Math.floor(num(c.cerradas)));
  const fr = (c.fracciones || []).map(Number);
  const dev = r4(cerr + fr.reduce((s, f) => s + (f || 0), 0));
  const consumo = r4(p.total - dev);
  const vendido = r4(consumo - merma - cort);
  const bc = Math.max(0, Math.floor(num(c.botellas_completas)));
  const tragos = Math.floor(Math.max(0, vendido - bc) * num(prod?.tragos_por_botella) + EPS);
  let error = '';
  if (num(c.cerradas) < 0 || !Number.isInteger(num(c.cerradas))) error = 'Lo devuelto debe ser un número entero de cajas y botellas';
  else if (cerr > p.cerradas) error = `Solo se entregaron ${fmtCant(p.cerradas, prod?.unidades_por_caja)} cerradas`;
  else if (fr.some(f => !(f >= 0 && f < 1))) error = 'Cada abierta debe ser de 0 a menos de 1';
  else if (fr.length > p.cerradas - cerr + p.abiertas.length) error = 'Demasiadas botellas abiertas';
  else if (dev > p.total + EPS) error = 'Lo devuelto supera lo entregado';
  else if (merma < 0) error = 'La merma no puede ser negativa';
  else if (vendido < -EPS) error = 'Merma + cortesías superan lo consumido';
  else if (bc > Math.floor(Math.max(0, vendido) + EPS)) error = `Solo se vendieron ${fmtNum(Math.max(0, vendido))} botellas`;
  else if (bc > 0 && vacio(pr.precio_botella)) error = 'No tiene precio de botella completa';
  return { consumo, vendido: Math.max(0, vendido), tragos, bc, monto: r2(tragos * num(pr.precio_trago) + bc * num(pr.precio_botella)), error };
}

function calcularCaja(caja, ventaContado) {
  const hay = ['fondo', 'efectivo', 'tarjeta', 'yappy', 'movil_pago'].some(k => !vacio(caja[k])) || caja.gastos.some(g => !vacio(g.monto));
  if (!hay) return { reportado: null, diferencia: null };
  const gastos = caja.gastos.reduce((s, g) => s + num(g.monto), 0);
  const reportado = r2(num(caja.efectivo) - num(caja.fondo) + num(caja.tarjeta) + num(caja.yappy) + num(caja.movil_pago) + gastos);
  return { reportado, diferencia: r2(reportado - ventaContado) };
}

/* ======================= Tablas reutilizables (vista previa y resultado) ======================= */

export function tablaCierre(lineas) {
  const conCosto = lineas.some(l => l.costo_total !== undefined);
  return `
    <table class="tabla tabla-cierre">
      <thead><tr><th>Producto</th><th class="num">Entregado</th><th class="num">Devuelto</th><th class="num">Merma / cortesías</th><th class="num">Vendido</th><th class="num">Precio</th><th class="num">Venta</th>${conCosto ? '<th class="num">Costo</th>' : ''}</tr></thead>
      <tbody>${lineas.map(l => {
        const esB = l.tipo === 'BOTELLA';
        const esS = l.tipo === 'SERVICIO';
        const fr = (l.dev_fracciones || []);
        const mc = [Number(l.merma) ? `merma ${fmtNum(l.merma)}` : '', Number(l.cortesias) ? `cort./cuentas ${fmtNum(l.cortesias)}` : ''].filter(Boolean).join(' · ');
        return `<tr>
          <td class="td-main"><strong>${esc(l.nombre)}</strong><small>${esS ? 'sin inventario' : esB ? `${esc(l.presentacion || '')} · ${fmtNum(l.tragos_por_botella)} tragos/botella` : esc(l.unidad || '')}</small></td>
          <td class="num" data-label="Entregado">${esS ? '—' : cantHtml(l.entregado_total, l.unidades_por_caja)}${Number(l.entregado_reposicion) || Number(l.entregado_transferencia) ? ` <small>${fmtNum(l.entregado_inicial)}${Number(l.entregado_reposicion) ? ` + ${fmtNum(l.entregado_reposicion)} repos.` : ''}${Number(l.entregado_transferencia) ? ` ${Number(l.entregado_transferencia) > 0 ? '+' : '−'} ${fmtNum(Math.abs(l.entregado_transferencia))} transf.` : ''}</small>` : ''}</td>
          <td class="num" data-label="Devuelto">${esS ? '—' : esB && fr.length ? fmtNum(l.dev_total) : cantHtml(l.dev_total, l.unidades_por_caja)}${esB && fr.length ? ` <small>${fmtCant(l.dev_cerradas, l.unidades_por_caja)} cerr. + ${fr.map(f => f ? fmtFrac(f) : 'vacía').join(', ')}</small>` : ''}</td>
          <td class="num" data-label="Merma / cortesías">${mc ? `<small>${mc}</small>` : '<span class="muted">—</span>'}</td>
          <td class="num" data-label="Vendido">${esB
            ? `<strong>${Number(l.botellas_completas) ? `${fmtNum(l.botellas_completas)} bot. + ` : ''}${fmtNum(l.tragos_vendidos)} tragos</strong> <small>${fmtNum(l.vendido)} botellas</small>`
            : Number(l.unidades_por_venta) > 1 ? `<strong>${fmtNum(l.paquetes_vendidos)} paq.</strong> <small>${fmtNum(l.vendido)} unid.${Number(l.unidades_sueltas) ? ` · ${fmtNum(l.unidades_sueltas)} sueltas sin cobrar` : ''}</small>`
            : `<strong>${fmtNum(l.vendido)}</strong>`}</td>
          <td class="num" data-label="Precio">${fmtMoney(l.precio_aplicado)}<small>${esB ? `por trago${Number(l.botellas_completas) ? ` · ${fmtMoney(l.precio_botella)} bot.` : ''}` : Number(l.unidades_por_venta) > 1 ? `por ${l.unidades_por_venta}` : 'por unidad'}</small></td>
          <td class="num" data-label="Venta"><strong>${fmtMoney(l.monto)}</strong></td>
          ${conCosto ? `<td class="num" data-label="Costo">${l.costo_total === '' || l.costo_total === null ? '<span class="muted">—</span>' : fmtMoney(l.costo_total)}</td>` : ''}
        </tr>`;
      }).join('')}</tbody>
    </table>`;
}

function tablaConsumos(consumos) {
  if (!consumos?.length) return '';
  return `
    <h2>Cuentas y regalías</h2>
    <div class="tabla-wrap"><table class="tabla">
      <thead><tr><th>Persona / cuenta</th><th>Tipo</th><th>Motivo</th><th>Producto</th><th class="num">Cantidad</th><th class="num">Valor</th></tr></thead>
      <tbody>${consumos.map(c => `<tr>
        <td class="td-main"><strong>${esc(c.persona)}</strong></td>
        <td data-label="Tipo">${esc(TIPOS[c.tipo] || c.tipo)}</td>
        <td data-label="Motivo">${c.motivo ? esc(c.motivo) : '<span class="muted">—</span>'}</td>
        <td data-label="Producto">${esc(c.nombre)}</td>
        <td class="num" data-label="Cantidad">${fmtNum(c.cantidad)} ${c.medida === 'TRAGO' ? 'tragos' : c.medida === 'BOTELLA' ? 'bot.' : ''}</td>
        <td class="num" data-label="Valor">${fmtMoney(c.valor)}</td></tr>`).join('')}</tbody>
    </table></div>`;
}

function totalesHtml(c) {
  const dif = vacio(c.diferencia) ? null : Number(c.diferencia);
  const n = k => (vacio(c[k]) ? 0 : Number(c[k]));
  const ventaContado = vacio(c.venta_contado) ? n('total_venta') : n('venta_contado');
  return `
    <div class="stats">
      <div class="stat"><strong>${fmtMoney(ventaContado)}</strong><small>Venta de contado</small></div>
      ${n('venta_credito') ? `<div class="stat"><strong>${fmtMoney(n('venta_credito'))}</strong><small>Cuentas por cobrar</small></div>` : ''}
      <div class="stat"><strong>${vacio(c.dinero_reportado) ? '—' : fmtMoney(c.dinero_reportado)}</strong><small>Reportado en caja</small></div>
      <div class="stat"><strong class="${dif === null ? '' : dif < 0 ? 'neg' : dif > 0 ? 'pos' : ''}">${dif === null ? '—' : (dif > 0 ? '+' : '') + fmtMoney(dif)}</strong>
        <small>${dif === null ? 'Diferencia' : dif < 0 ? 'Faltante' : dif > 0 ? 'Sobrante' : 'Cuadra exacto'}</small></div>
      ${n('valor_cortesias') || n('valor_personal') ? `<div class="stat"><strong>${fmtMoney(n('valor_cortesias') + n('valor_personal'))}</strong><small>Cortesías ${fmtMoney(n('valor_cortesias'))} · personal ${fmtMoney(n('valor_personal'))}</small></div>` : ''}
      ${n('valor_merma') ? `<div class="stat"><strong>${fmtMoney(n('valor_merma'))}</strong><small>Merma (a precio de venta)</small></div>` : ''}
    </div>`;
}

function cajaHtml(c) {
  const cj = c.caja || c;
  if (vacio(cj.efectivo) && vacio(cj.tarjeta) && vacio(cj.yappy) && !(cj.gastos || []).length) return '';
  const fila = (t, v, cls = '') => vacio(v) || Number(v) === 0 ? '' : `<li class="${cls}"><span>${t}</span><strong>${fmtMoney(v)}</strong></li>`;
  const desg = cj.efectivo_desglose && typeof cj.efectivo_desglose === 'object'
    ? Object.entries(cj.efectivo_desglose).sort((a, b) => b[0] - a[0]).map(([d, n]) => `${n} × $${d}`).join(' · ') : '';
  return `
    <div class="card caja-res">
      <h2>Cierre de caja</h2>
      <ul class="resumen-lista">
        ${fila('Efectivo contado', cj.efectivo)}
        ${desg ? `<li class="sub"><small>${esc(desg)}</small></li>` : ''}
        ${fila('− Fondo de cambio', cj.fondo)}
        ${fila('Tarjeta (cierre de terminal)', cj.tarjeta)}
        ${fila('Yappy', cj.yappy)}
        ${fila('Móvil Pago', cj.movil_pago)}
        ${(cj.gastos || []).map(g => fila(`Pagado con la caja: ${esc(g.concepto)}`, g.monto)).join('')}
        ${fila('Total reportado', c.dinero_reportado, 'total')}
      </ul>
    </div>`;
}

/** Mermas que reportó el bar durante la jornada, con quién y por qué. */
function mermasHtml(mermas, abierto = false) {
  if (!mermas?.length) return '';
  return `<div class="card regalias-cierre"><strong>💥 Mermas que reportó el bar</strong>${abierto ? ' <small class="muted">(se suman solas, no las repita)</small>' : ''}
    <ul class="resumen-lista">${mermas.map(m => `<li><span>${fmtNum(m.cantidad)} ${medidaTxt(m)} ${esc(m.nombre)} <small class="muted">· ${esc(m.motivo)}</small></span><small class="muted">${esc(m.registrado_nombre)} · ${esc(fmtFecha(m.registrado_en))}</small></li>`).join('')}</ul></div>`;
}

/** Lo que volvió al depósito con este cierre (según los movimientos registrados). */
function devolucionHtml(c) {
  if (!c.devolucion) return ''; // servidor anterior
  return `
    <div class="card caja-res">
      <h2>↩️ Devuelto al depósito</h2>
      ${c.devolucion.length ? `<ul class="resumen-lista">${c.devolucion.map(d => `<li><span>${esc(d.nombre)}</span><strong>${[d.cerradas ? fmtCant(d.cerradas, d.unidades_por_caja) : '', ...d.abiertas.map(f => `${fmtFrac(f)} abierta`)].filter(Boolean).join(' + ')}</strong></li>`).join('')}</ul>
      <small class="muted">Ya está sumado al stock del depósito.</small>` : '<p class="muted">Este bar no devolvió nada.</p>'}
    </div>`;
}

/* ======================= Vista ======================= */

/** admin = false: lo abre el propio bar. */
export function vistaCierre(state, barId, admin = true) {
  document.getElementById('ctx-label').textContent = 'Cierre de bar';
  const vacioCaja = () => ({ fondo: '', efectivo: '', desglose: {}, tarjeta: '', yappy: '', movil_pago: '', gastos: [] });
  const v = { data: null, entregado: [], prods: {}, conteo: {}, consumos: [], caja: vacioCaja(), obs: '', jornadaSel: '' };
  const clave = `cierre_${barId}`;
  render(`<section class="page" id="pg"><div class="tabla-vacia">Cargando…</div></section>`);

  /** Merma que reportó el bar durante el evento (unidades o botellas equivalentes). */
  const mermaDelBar = id => r4((v.data.mermas || []).filter(m => m.producto_id === id).reduce((s, m) => s + m.equiv, 0));
  const precio = id => v.data.precios?.[id] || v.prods[id] || {};

  async function cargar() {
    try {
      const [g, ib, ps] = await Promise.all([
        call('cierres.get', { bar_id: barId, jornada_id: v.jornadaSel }),
        call('inventario.bar', { bar_id: barId }),
        call('productos.list', { incluirInactivos: true })
      ]);
      v.data = g;
      // El inicio del bar usa este estado: que no espere al próximo aviso del servidor
      if (!g.jornada || g.jornada.actual) state.me.eventos.forEach(e => e.bares.forEach(b => { if (b.id === barId) b.estado = g.bar.estado; }));
      v.entregado = ib.productos.filter(p => p.total > 0);
      v.prods = Object.fromEntries(ps.map(p => [p.id, p]));
      v.servicios = ps.filter(p => p.tipo === 'SERVICIO' && p.activo);
      document.getElementById('ctx-label').textContent = `Cierre · ${g.bar.nombre}`;
      if (g.jornada && !g.jornada.actual) {
        if (g.vigente) pintarResultado();
        else $('#pg').innerHTML = `${volver()}${selectorJornada()}<div class="card narrow"><p>${esc(g.bar.nombre)} no tiene cierre en la jornada <strong>${esc(g.jornada.nombre)}</strong>.</p></div>`;
      } else if (g.bar.estado === 'CERRADO') pintarResultado();
      else if (g.puedeCerrar === false) $('#pg').innerHTML = `${volver()}${selectorJornada()}<div class="card narrow"><p>${esc(g.bar.nombre)} todavía no ha cerrado. Cuando cierre, aquí verá el resultado.</p></div>`;
      else {
        const b = borrador.get(clave);
        if (b) {
          v.conteo = b.conteo || {}; v.consumos = b.consumos || []; v.obs = b.obs || '';
          v.caja = Object.assign(vacioCaja(), b.caja || {});
        }
        pintarFormulario();
      }
    } catch (e) {
      $('#pg').innerHTML = `<div class="card narrow"><p class="alert alert-err">${esc(e.message)}</p></div>`;
    }
  }

  const volver = () => (admin ? `<a class="back-link" href="#/evento/${esc(v.data.evento.id)}">‹ ${esc(v.data.evento.nombre)}</a>` : `<a class="back-link" href="#/bar/${esc(barId)}">‹ ${esc(v.data.bar.nombre)}</a>`);
  const jornadaTxt = () => (v.data.jornada ? ` · ${esc(v.data.jornada.nombre)}` : '');
  const selectorJornada = () => (v.data.jornadas || []).length > 1 ? `
    <label class="selector-jornada no-print">Jornada
      <select id="sel-jornada">${v.data.jornadas.map(j => `<option value="${esc(j.id)}" ${j.id === v.data.jornada?.id ? 'selected' : ''}>${esc(j.nombre)}${j.actual ? ' (actual)' : ''}${j.total_venta !== null ? ` · ${fmtMoney(j.total_venta)}` : ' · sin cierre'}</option>`).join('')}</select>
    </label>` : '';

  /* ---------- Formulario ---------- */
  function pintarFormulario() {
    const g = v.data;
    const cj = v.caja;
    $('#pg').innerHTML = `
      ${volver()}
      <div class="page-head">
        <div><h1>Cerrar ${esc(g.bar.nombre)}</h1><p class="muted">${esc(g.evento.nombre)}${jornadaTxt() || ' · ' + fmtFecha(g.evento.fecha)}</p></div>
        <div>${badge(g.bar.estado)} ${selectorJornada()}</div>
      </div>
      ${g.solicitudes_pendientes ? `<p class="alert alert-warn">Hay ${g.solicitudes_pendientes} solicitud(es) pendiente(s) de este bar. ${admin ? 'Despáchelas o rechácelas antes de cerrar.' : `Cancélelas en <a href="#/bar/${esc(barId)}/solicitudes">Mis solicitudes</a> o espere a que el administrador las atienda.`}</p>` : ''}

      ${g.envios_en_camino ? `<p class="alert alert-warn">Hay ${g.envios_en_camino} envío(s) en camino que este bar no ha confirmado. Márquelos como recibidos en ${admin ? `el <a href="#/evento/${esc(g.evento.id)}">panel del evento</a>` : `el <a href="#/bar/${esc(barId)}">inicio de su bar</a>`} antes de cerrar.</p>` : ''}
      ${g.transferencias_pendientes ? `<p class="alert alert-warn">Hay ${g.transferencias_pendientes} transferencia(s) con otro bar sin confirmar. ${admin ? `Confírmelas o rechácelas en el <a href="#/evento/${esc(g.evento.id)}">panel del evento</a>` : `Resuélvalas en <a href="#/bar/${esc(barId)}/transferencias">Transferencias</a>`} antes de cerrar.</p>` : ''}

      <h2>1. Conteo de lo devuelto</h2>
      <p class="muted" style="margin-top:-.4rem">Escriba cajas, unidades sueltas o las dos. Para botellas: las cerradas y, por cada abierta, cuánto le queda. <strong>Merma</strong> = rotura o derrame.</p>
      ${mermasHtml(g.mermas, true)}
      <div id="lineas" class="cierre-lineas">
        ${v.entregado.length ? v.entregado.map(lineaHtml).join('') : '<div class="tabla-vacia">Este bar no recibió inventario.</div>'}
      </div>

      ${v.servicios.length ? `
        <h2>2. Vendidos sin inventario</h2>
        <div class="card servicios">${v.servicios.map(s => `
          <label class="field field-inline"><span>${esc(s.nombre)} <small class="muted">${fmtMoney(precio(s.id).precio_unidad)}</small></span>
            <input type="number" min="0" step="1" inputmode="numeric" data-servicio="${esc(s.id)}" value="${esc(v.conteo[s.id]?.vendidos ?? '')}" placeholder="0"></label>`).join('')}
        </div>` : ''}

      <h2>${v.servicios.length ? '3' : '2'}. Cortesías, consumo de personal y cuentas</h2>
      <p class="muted" style="margin-top:-.4rem">Lo que salió del bar sin cobrarse en caja: regalías (DJ, artista), consumo del personal y cuentas por cobrar (por ejemplo, la cuenta de un hotel).</p>
      ${g.regalias?.length ? `<div class="card regalias-cierre"><strong>🎁 Regalías que registró el bar</strong> <small class="muted">(se suman solas, no las repita)</small>
        <ul class="resumen-lista">${g.regalias.map(r => `<li><span>${fmtNum(r.cantidad)} ${medidaTxt(r)} ${esc(r.nombre)} <small class="muted">· ${esc(r.motivo)}</small></span><strong>${esc(r.persona)}</strong></li>`).join('')}</ul></div>` : ''}
      <datalist id="personas-dl"></datalist>
      <div id="consumos" class="consumos">${v.consumos.map(consumoHtml).join('')}</div>
      <button type="button" class="btn btn-sm" id="add-consumo">+ Agregar</button>

      <h2>${v.servicios.length ? '4' : '3'}. Cierre de caja</h2>
      <div class="card caja">
        <div class="row3">
          <label class="field"><span>Fondo de cambio</span><input data-caja="fondo" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(cj.fondo)}" placeholder="$0.00"></label>
          <label class="field"><span>Efectivo contado (con el fondo)</span><input data-caja="efectivo" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(cj.efectivo)}" placeholder="$0.00">
            <button type="button" class="btn-link" id="contar">Contar billetes y monedas</button></label>
          <label class="field"><span>Tarjeta (cierre de terminal)</span><input data-caja="tarjeta" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(cj.tarjeta)}" placeholder="$0.00"></label>
          <label class="field"><span>Yappy</span><input data-caja="yappy" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(cj.yappy)}" placeholder="$0.00"></label>
          <label class="field"><span>Móvil Pago</span><input data-caja="movil_pago" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(cj.movil_pago)}" placeholder="$0.00"></label>
        </div>
        <div id="desglose" class="desglose" hidden>
          <div><strong>Billetes</strong>${BILLETES.map(d => denomHtml(d)).join('')}</div>
          <div><strong>Monedas</strong>${MONEDAS.map(d => denomHtml(d, true)).join('')}</div>
          <p class="hint" id="desglose-total"></p>
        </div>
        <div class="field"><span>Pagos hechos con dinero de la caja (viáticos, pago de bartenders…)</span>
          <div id="gastos">${cj.gastos.map(gastoHtml).join('')}</div>
          <button type="button" class="btn btn-sm" id="add-gasto">+ Agregar pago</button>
        </div>
        <label class="field"><span>Observaciones</span><input id="obs" maxlength="500" value="${esc(v.obs)}"></label>
      </div>

      <div class="sticky-foot">
        <span id="total-pie"></span>
        <button class="btn btn-primary" id="revisar" ${g.solicitudes_pendientes || g.envios_en_camino || g.transferencias_pendientes ? 'disabled' : ''}>Revisar y cerrar</button>
      </div>`;
    if (Object.keys(cj.desglose || {}).length) $('#desglose').hidden = false;
    recalcular();
  }

  function denomHtml(d, moneda) {
    const k = String(d);
    return `<label class="denom"><span>${moneda && d < 1 ? `${Math.round(d * 100)}¢` : `$${d}`}</span>
      <input type="number" min="0" step="1" inputmode="numeric" data-denom="${k}" value="${esc(v.caja.desglose?.[k] ?? '')}" placeholder="0"></label>`;
  }

  function lineaHtml(p) {
    const c = v.conteo[p.id] || {};
    const esB = p.tipo === 'BOTELLA';
    const pr = precio(p.id);
    const upc = Number(v.prods[p.id]?.unidades_por_caja) || 1;
    return `
      <div class="cierre-linea" data-id="${esc(p.id)}">
        <div class="cl-head">
          <div><strong>${esc(p.nombre)}</strong>
            <small>Entregado: <strong>${esB ? fmtNum(p.total) : fmtCant(p.total, upc)}</strong> ${esB ? `botellas (${fmtCant(p.cerradas, upc)} cerradas${p.abiertas.length ? ` + abiertas ${p.abiertas.map(b => fmtFrac(b.fraccion)).join(', ')}` : ''})` : esc(p.unidad || '')}</small></div>
          <div class="cl-res" data-res></div>
        </div>
        <div class="cl-body">
          <div class="cl-nums">
            <div class="field cl-dev"><span>${esB ? 'Cerradas devueltas' : 'Devueltas'}${upc > 1 ? ` (caja de ${upc})` : ''}</span>
              ${campoCant({ upc, valor: c.cerradas ?? '', nombre: p.nombre, attrs: 'data-k="cerradas"' })}</div>
            <label class="field"><span>${mermaDelBar(p.id) ? 'Otra merma' : 'Merma'}${esB ? ' (botellas)' : ''}</span>
              <input type="number" min="0" step="${esB ? '0.01' : '1'}" inputmode="${esB ? 'decimal' : 'numeric'}" data-k="merma" value="${esc(c.merma ?? '')}" placeholder="0"></label>
            ${esB && !vacio(pr.precio_botella) ? `<label class="field"><span>Botellas completas vendidas <small>${fmtMoney(pr.precio_botella)}</small></span>
              <input type="number" min="0" step="1" inputmode="numeric" data-k="botellas_completas" value="${esc(c.botellas_completas ?? '')}" placeholder="0"></label>` : ''}
          </div>
          ${esB ? `
            <div class="field"><span>Botellas abiertas devueltas</span>
              <div data-abiertas>${(c.fracciones || []).map((f, i) => abiertaHtml(Number.isNaN(f) || f === null ? '' : f, i)).join('')}</div>
              <button type="button" class="btn btn-sm" data-add-abierta>+ Botella abierta</button>
            </div>` : ''}
        </div>
        ${mermaDelBar(p.id) ? `<small class="muted">💥 El bar ya reportó merma: <strong>${fmtNum(mermaDelBar(p.id))}</strong>. Se suma sola, no la repita.</small>` : ''}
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

  function opcionesProducto(sel) {
    const ids = v.entregado.map(p => p.id).concat(v.servicios.map(s => s.id));
    return `<option value="">Producto…</option>` + ids.map(id => `<option value="${esc(id)}" ${id === sel ? 'selected' : ''}>${esc(v.prods[id]?.nombre || id)}</option>`).join('');
  }

  function consumoHtml(c = {}) {
    const prod = v.prods[c.producto_id];
    return `
      <div class="consumo-row">
        <select data-c="tipo" aria-label="Tipo">${Object.entries(TIPOS).map(([k, t]) => `<option value="${k}" ${c.tipo === k ? 'selected' : ''}>${t}</option>`).join('')}</select>
        <input data-c="persona" list="personas-dl" maxlength="60" placeholder="¿A quién? (DJ, Gabriel, Hotel…)" value="${esc(c.persona || '')}" aria-label="Persona o cuenta">
        <select data-c="producto_id" aria-label="Producto">${opcionesProducto(c.producto_id)}</select>
        <input data-c="cantidad" type="number" min="1" step="1" inputmode="numeric" placeholder="Cant." value="${esc(c.cantidad || '')}" aria-label="Cantidad">
        <select data-c="medida" aria-label="Medida" ${prod?.tipo === 'BOTELLA' ? '' : 'hidden'}>
          <option value="TRAGO" ${c.medida !== 'BOTELLA' ? 'selected' : ''}>tragos</option>
          <option value="BOTELLA" ${c.medida === 'BOTELLA' ? 'selected' : ''}>botellas</option>
        </select>
        <span class="consumo-valor" data-valor></span>
        <button type="button" class="x" data-quitar-consumo aria-label="Quitar">×</button>
        <input data-c="motivo" maxlength="300" value="${esc(c.motivo || '')}" aria-label="Motivo">
      </div>`;
  }

  function gastoHtml(g = {}) {
    return `
      <div class="gasto-row">
        <input data-g="concepto" maxlength="120" placeholder="Concepto" value="${esc(g.concepto || '')}" aria-label="Concepto">
        <input data-g="monto" type="number" min="0" step="0.01" inputmode="decimal" placeholder="$0.00" value="${esc(g.monto ?? '')}" aria-label="Monto">
        <button type="button" class="x" data-quitar-gasto aria-label="Quitar">×</button>
      </div>`;
  }

  function leer() {
    const pg = $('#pg');
    v.conteo = {};
    $$('.cierre-linea', pg).forEach(el => {
      const c = { fracciones: $$('[data-frv]', el).map(i => (i.value === '' ? NaN : Number(i.value))) };
      $$('[data-k]', el).forEach(i => { c[i.dataset.k] = i.value; });
      v.conteo[el.dataset.id] = c;
    });
    $$('[data-servicio]', pg).forEach(i => { v.conteo[i.dataset.servicio] = { vendidos: i.value }; });
    v.consumos = $$('.consumo-row', pg).map(r => {
      const c = {};
      $$('[data-c]', r).forEach(i => { c[i.dataset.c] = i.value; });
      return c;
    });
    const desglose = {};
    $$('[data-denom]', pg).forEach(i => { if (i.value !== '') desglose[i.dataset.denom] = i.value; });
    v.caja = { desglose, gastos: $$('.gasto-row', pg).map(r => ({ concepto: $('[data-g=concepto]', r).value, monto: $('[data-g=monto]', r).value })) };
    $$('[data-caja]', pg).forEach(i => { v.caja[i.dataset.caja] = i.value; });
    v.obs = $('#obs')?.value ?? '';
    borrador.set(clave, { conteo: v.conteo, consumos: v.consumos, caja: v.caja, obs: v.obs });
  }

  function recalcular() {
    leer();
    let contado = 0, credito = 0, errores = 0;
    // Consumos → equivalente por producto
    const cortPor = {};
    (v.data.regalias || []).forEach(r => {
      const prod = v.prods[r.producto_id];
      if (prod) cortPor[prod.id] = r4((cortPor[prod.id] || 0) + valorizarConsumo(r, prod, precio(prod.id)).equiv);
    });
    $$('.consumo-row').forEach((row, i) => {
      const c = v.consumos[i];
      const prod = v.prods[c.producto_id];
      $('[data-c=medida]', row).hidden = prod?.tipo !== 'BOTELLA';
      const mot = $('[data-c=motivo]', row);
      const falta = c.tipo === 'CORTESIA' && (c.motivo || '').trim().length < 3;
      mot.placeholder = c.tipo === 'CORTESIA' ? 'Motivo de la cortesía (obligatorio)' : 'Nota (opcional)';
      mot.classList.toggle('invalido', falta && !!prod && !vacio(c.cantidad));
      if (!prod || vacio(c.cantidad)) { $('[data-valor]', row).textContent = ''; return; }
      const r = valorizarConsumo(c, prod, precio(prod.id));
      cortPor[prod.id] = r4((cortPor[prod.id] || 0) + r.equiv);
      if (c.tipo === 'CUENTA') credito += r.valor;
      $('[data-valor]', row).textContent = fmtMoney(r.valor);
    });
    const personas = [...new Set(v.consumos.map(c => c.persona).filter(Boolean))];
    $('#personas-dl').innerHTML = personas.map(p => `<option value="${esc(p)}">`).join('');

    v.entregado.forEach(p => {
      const el = $(`.cierre-linea[data-id="${CSS.escape(p.id)}"]`);
      const c = v.conteo[p.id] || {};
      const r = calcularLinea(p, v.prods[p.id], precio(p.id), c, cortPor[p.id] || 0, mermaDelBar(p.id));
      const sinValor = (c.fracciones || []).some(f => Number.isNaN(f));
      const error = sinValor ? 'Indique cuánto le queda a cada botella abierta' : r.error;
      if (error) errores++;
      contado += error ? 0 : r.monto;
      $('[data-err]', el).textContent = error;
      el.classList.toggle('con-error', !!error);
      const vend = p.tipo === 'BOTELLA' ? `${r.bc ? `${r.bc} bot. + ` : ''}${fmtNum(r.tragos)} tragos`
        : r.upv > 1 ? `${fmtNum(r.paquetes)} × ${r.upv}${r.sueltas ? ` (+${fmtNum(r.sueltas)} sueltas)` : ''}` : fmtNum(r.vendido);
      const extra = [num(c.merma) || mermaDelBar(p.id) ? `merma ${fmtNum(r4(num(c.merma) + mermaDelBar(p.id)))}` : '', cortPor[p.id] ? `cort. ${fmtNum(cortPor[p.id])}` : ''].filter(Boolean).join(' · ');
      $('[data-res]', el).innerHTML = error ? '' : `Vendido: <strong>${vend}</strong>${extra ? `<br><small>${extra}</small>` : ''}<br><strong>${fmtMoney(r.monto)}</strong>`;
    });
    $$('[data-servicio]').forEach(i => { contado += num(i.value) * num(precio(i.dataset.servicio).precio_unidad); });

    // Desglose de efectivo
    if (!$('#desglose').hidden) {
      const tot = r2(Object.entries(v.caja.desglose).reduce((s, [d, n]) => s + Number(d) * num(n), 0));
      $('#desglose-total').innerHTML = `Total contado: <strong>${fmtMoney(tot)}</strong>`;
      if (Object.keys(v.caja.desglose).length) { $('[data-caja=efectivo]').value = tot; v.caja.efectivo = String(tot); }
    }
    contado = r2(contado);
    const cj = calcularCaja(v.caja, contado);
    $('#total-pie').innerHTML = `Contado: <strong>${fmtMoney(contado)}</strong>${credito ? ` · Crédito ${fmtMoney(r2(credito))}` : ''}${cj.reportado === null ? ''
      : ` · Caja ${fmtMoney(cj.reportado)} · <span class="${cj.diferencia < 0 ? 'neg' : cj.diferencia > 0 ? 'pos' : ''}">${cj.diferencia < 0 ? 'Faltan' : cj.diferencia > 0 ? 'Sobran' : 'Cuadra'} ${cj.diferencia ? fmtMoney(Math.abs(cj.diferencia)) : ''}</span>`}`;
    $('#revisar').disabled = errores > 0 || !!v.data.solicitudes_pendientes || !!v.data.envios_en_camino || !!v.data.transferencias_pendientes;
  }

  const pg = $('#pg');
  const enFormulario = () => v.data && v.data.bar.estado === 'ABIERTO' && (!v.data.jornada || v.data.jornada.actual);
  pg.addEventListener('change', e => {
    if (e.target.id !== 'sel-jornada') return;
    const j = v.data.jornadas.find(x => x.id === e.target.value);
    v.jornadaSel = j && !j.actual ? j.id : '';
    cargar();
  });
  pg.addEventListener('input', e => {
    if (!enFormulario()) return;
    if (e.target.matches('[data-frv]')) {
      const row = e.target.closest('.abierta-row');
      $$('[data-fr]', row).forEach(b => b.classList.toggle('on', e.target.value !== '' && Number(b.dataset.fr) === Number(e.target.value)));
    }
    if (e.target.matches('[data-caja=efectivo]')) $$('[data-denom]').forEach(i => { i.value = ''; });
    recalcular();
  });
  pg.addEventListener('change', e => { if (enFormulario() && e.target.matches('select')) recalcular(); });
  pg.addEventListener('click', e => {
    if (!enFormulario()) return;
    const t = e.target;
    const linea = t.closest('.cierre-linea');
    if (t.closest('[data-add-abierta]')) {
      const cont = $('[data-abiertas]', linea);
      cont.insertAdjacentHTML('beforeend', abiertaHtml('', cont.children.length));
      recalcular();
    }
    const fr = t.closest('[data-fr]');
    if (fr) {
      const row = fr.closest('.abierta-row');
      $('[data-frv]', row).value = fr.dataset.fr;
      $$('[data-fr]', row).forEach(b => b.classList.toggle('on', b === fr));
      recalcular();
    }
    if (t.closest('[data-quitar-ab]')) {
      const cont = t.closest('[data-abiertas]');
      t.closest('.abierta-row').remove();
      $$('.abierta-row', cont).forEach((r, i) => { r.dataset.i = i; r.querySelector('span').textContent = `#${i + 1}`; });
      recalcular();
    }
    if (t.id === 'add-consumo') {
      const ult = v.consumos[v.consumos.length - 1] || {};
      $('#consumos').insertAdjacentHTML('beforeend', consumoHtml({ tipo: ult.tipo || 'CORTESIA', persona: ult.persona || '' }));
      $('#consumos').lastElementChild.querySelector('[data-c=persona]').focus();
      recalcular();
    }
    if (t.closest('[data-quitar-consumo]')) { t.closest('.consumo-row').remove(); recalcular(); }
    if (t.id === 'add-gasto') { $('#gastos').insertAdjacentHTML('beforeend', gastoHtml()); $('#gastos').lastElementChild.querySelector('input').focus(); }
    if (t.closest('[data-quitar-gasto]')) { t.closest('.gasto-row').remove(); recalcular(); }
    if (t.id === 'contar') { const d = $('#desglose'); d.hidden = !d.hidden; recalcular(); }
    if (t.id === 'revisar') revisar();
  });

  function payload() {
    leer();
    const desg = v.caja.desglose || {};
    return {
      bar_id: barId,
      conteo: v.conteo,
      consumos: v.consumos.filter(c => c.producto_id && !vacio(c.cantidad)),
      caja: {
        fondo: v.caja.fondo, efectivo: v.caja.efectivo, tarjeta: v.caja.tarjeta, yappy: v.caja.yappy, movil_pago: v.caja.movil_pago,
        efectivo_desglose: Object.keys(desg).length ? desg : undefined,
        gastos: v.caja.gastos.filter(g => !vacio(g.monto) || !vacio(g.concepto))
      },
      observaciones: v.obs
    };
  }

  async function revisar() {
    const datos = payload();
    const btn = $('#revisar');
    btn.disabled = true; btn.classList.add('busy');
    let pv;
    try {
      pv = await call('cierres.preview', datos);
    } catch (e) {
      toast(e.message, 'err', 7000);
      return;
    } finally {
      btn.disabled = false; btn.classList.remove('busy');
    }
    // El servidor rechaza el cierre si las regalías cambiaron después de esta revisión
    datos.mermas_vistas = pv.mermas_ids;
    datos.regalias_vistas = pv.consumos.map(c => c.regalia_id).filter(Boolean);
    modal({
      titulo: `Confirmar cierre de ${v.data.bar.nombre}`,
      ancho: 'ancho',
      html: `
        ${totalesHtml(pv)}
        <div class="tabla-wrap">${pv.lineas.length ? tablaCierre(pv.lineas) : '<div class="tabla-vacia">Sin productos.</div>'}</div>
        ${tablaConsumos(pv.consumos)}
        ${cajaHtml(pv)}
        <p class="alert alert-warn">Lo devuelto vuelve al depósito y el bar queda <strong>bloqueado</strong>. Solo el administrador general puede reabrirlo.${admin ? '' : ' Ya no podrá pedir, transferir ni registrar nada más.'}</p>`,
      submit: 'Confirmar cierre',
      async onSubmit() {
        await call('cierres.confirmar', datos);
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
          <p class="muted">${esc(g.evento.nombre)}${jornadaTxt() || ' · ' + fmtFecha(g.evento.fecha)}</p>
          <p><strong>${esc(c.cerrado_nombre)}</strong> cerró ${esc(g.bar.nombre)} – ${esc(g.evento.nombre)}${g.jornada ? ` (${esc(g.jornada.nombre)})` : ''} – ${esc(fmtFecha(c.cerrado_en))}${Number(c.version) > 1 ? ` <span class="badge badge-info">Versión ${esc(c.version)}</span>` : ''}</p>
        </div>
        <div class="toolbar no-print" style="margin:0">
          ${selectorJornada()}
          <button class="btn" id="imprimir">Imprimir</button>
          ${g.puedeReabrir !== undefined && state.me.esAdmin ? `<a class="btn" href="#/informes?ev=${esc(g.evento.id)}${g.jornada ? '&j=' + esc(g.jornada.id) : ''}">Informe</a>` : ''}
          ${g.puedeReabrir && g.evento.estado !== 'FINALIZADO' ? '<button class="btn btn-danger" id="reabrir">Reabrir bar</button>' : ''}
        </div>
      </div>
      ${totalesHtml(c)}
      <div class="tabla-wrap">${c.lineas.length ? tablaCierre(c.lineas) : '<div class="tabla-vacia">El bar no tenía inventario.</div>'}</div>
      ${devolucionHtml(c)}
      ${mermasHtml(g.mermas)}
      ${tablaConsumos(c.consumos)}
      ${cajaHtml(c)}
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
      if (!v.data || !c.includes(v.data.evento.id) || isModalOpen()) return;
      // Con un conteo en curso solo se recarga si nadie está escribiendo (lo escrito se guarda y se repone).
      if (enFormulario()) {
        if (pg.contains(document.activeElement) && document.activeElement.matches('input, select')) return;
        leer();
      }
      cargar();
    }
  };
}
