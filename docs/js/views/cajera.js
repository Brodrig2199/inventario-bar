// Vistas de la cajera (celular): inicio del bar, pedir suministros y mis solicitudes.
import { call } from '../api.js';
import { $, esc, render, toast, fmtFecha, fmtNum, badge, modal, isModalOpen, confirmar, hace, borrador, beep, sonidoActivo, setSonido, fmtCajas, fmtCant } from '../ui.js';
import { verEntregado } from './entregado.js';
import { tarjetaAvisos } from '../avisos.js';
import { avisarTransferencias, tarjetaTransferencia, accionesTransferencia } from './transferencias.js';

const ESTADO_TXT = { PENDIENTE: 'Pendiente', EN_CAMINO: 'En camino', RECIBIDA: 'Recibida', DESPACHADA: 'Despachada', RECHAZADA: 'Rechazada', CANCELADA: 'Cancelada' };

const ENVIADA = ['EN_CAMINO', 'RECIBIDA', 'DESPACHADA'];

/** Recuerda el último estado visto de cada solicitud para avisar cuando cambia. */
const vistos = new Map();
function avisarCambios(lista) {
  const cambios = [];
  for (const s of lista) {
    const antes = vistos.get(s.id);
    if (antes && antes !== s.estado && ['EN_CAMINO', 'RECHAZADA'].includes(s.estado)) cambios.push(s);
    vistos.set(s.id, s.estado);
  }
  if (cambios.length) {
    cambios.forEach(s => toast(s.estado === 'EN_CAMINO'
      ? `🚚 Va en camino: ${s.items.filter(i => i.cant_despachada > 0).map(i => `${i.nombre} ${fmtNum(i.cant_despachada)}${i.cant_despachada < i.cant_pedida ? ` de ${fmtNum(i.cant_pedida)}` : ''}`).join(', ') || 'su pedido'}`
      : `Solicitud rechazada ✖${s.atendido_nombre ? ' por ' + s.atendido_nombre : ''}`, s.estado === 'EN_CAMINO' ? 'ok' : 'err', 8000));
    if (sonidoActivo()) beep();
    if (navigator.vibrate) navigator.vibrate(200);
  }
}

/** Aviso para las pantallas del bar que no muestran solicitudes (pedir, transferencias, regalías). */
export async function avisarSolicitudesBar(barId) {
  try { const r = await call('solicitudes.listar', { bar_id: barId, limite: 30 }); avisarCambios(todas(r)); } catch { /* se reintenta en el próximo ciclo */ }
}
const todas = r => [...r.pendientes, ...(r.en_camino || []), ...r.atendidas];

/** Botón "Ya lo recibí" de las tarjetas dentro de `cont`. */
function accionRecibir(cont, recargar) {
  cont.addEventListener('click', e => {
    const b = e.target.closest('[data-recibir]');
    if (!b) return;
    modal({
      titulo: 'Confirmar que llegó',
      html: `
        <p>Cuente la mercancía antes de confirmar:</p>
        <ul class="resumen-lista">${[...b.closest('.sol-card').querySelectorAll('.sol-items li')].map(li => `<li><span>${esc(li.dataset.nombre)}</span><strong>${esc(li.dataset.llega)}</strong></li>`).join('')}</ul>
        <label class="field"><span>¿Algo no llegó bien? (opcional)</span><input name="nota" maxlength="300" placeholder="Ej. llegaron 4, una rota"><small>El administrador lo verá para corregirlo.</small></label>`,
      submit: 'Ya lo recibí',
      async onSubmit(d) {
        await call('solicitudes.recibir', { id: b.dataset.recibir, nota: d.nota });
        toast('Recibido. Se le avisó al administrador.', 'ok');
        recargar();
      }
    });
  });
}

function tarjetaSolicitud(s, serverTime, { cancelable = false } = {}) {
  const atendida = s.estado !== 'PENDIENTE';
  return `
    <div class="sol-card sol-${s.estado.toLowerCase()}">
      <div class="sol-head">
        <span>${badge(s.estado, ESTADO_TXT[s.estado] || s.estado)}${s.parcial ? ' <span class="badge badge-info">Cantidad ajustada</span>' : ''}</span>
        <small class="muted">${esc(hace(s.solicitado_en, serverTime))}</small>
      </div>
      <ul class="sol-items">
        ${s.items.map(i => `<li data-nombre="${esc(i.nombre)}" data-llega="${esc(fmtCant(i.cant_despachada ?? i.cant_pedida, i.unidades_por_caja))}">
          <span>${esc(i.nombre)}</span>
          <span>${ENVIADA.includes(s.estado)
            ? (i.cant_despachada === i.cant_pedida ? `<strong>${fmtCant(i.cant_pedida, i.unidades_por_caja)}</strong>` : `<small class="muted">pidió ${fmtNum(i.cant_pedida)} ·</small> le mandan <strong>${fmtCant(i.cant_despachada, i.unidades_por_caja)}</strong>`)
            : `<strong>${fmtCant(i.cant_pedida, i.unidades_por_caja)}</strong>`}</span>
        </li>`).join('')}
      </ul>
      ${s.nota ? `<small class="muted">Nota: ${esc(s.nota)}</small>` : ''}
      ${atendida && s.estado !== 'CANCELADA' ? `<small class="muted">${ENVIADA.includes(s.estado) ? 'Aprobó' : 'Rechazó'} ${esc(s.atendido_nombre)} · ${esc(fmtFecha(s.atendido_en))}</small>` : ''}
      ${s.recibido_en ? `<small class="muted">Recibió ${esc(s.recibido_nombre)} · ${esc(fmtFecha(s.recibido_en))}</small>` : ''}
      ${s.nota_recepcion ? `<small class="sol-motivo">Al recibir: ${esc(s.nota_recepcion)}</small>` : ''}
      ${s.motivo_rechazo ? `<small class="sol-motivo">Motivo: ${esc(s.motivo_rechazo)}</small>` : ''}
      ${s.nota_despacho ? `<small class="muted">Nota del despacho: ${esc(s.nota_despacho)}</small>` : ''}
      ${s.estado === 'EN_CAMINO' ? `<button class="btn btn-primary" data-recibir="${esc(s.id)}">Ya lo recibí</button>` : ''}
      ${cancelable && s.estado === 'PENDIENTE' ? `<button class="btn btn-sm" data-cancelar="${esc(s.id)}">Cancelar solicitud</button>` : ''}
    </div>`;
}

/* ======================= Inicio del bar ======================= */
export function vistaBar(state, ev, bar) {
  document.getElementById('ctx-label').textContent = `${bar.nombre} · ${ev.nombre}`;
  const cerrado = bar.estado === 'CERRADO';
  render(`
    <section class="page cajera">
      <div class="bar-hero">
        <div>
          <h1>${esc(bar.nombre)}</h1>
          <p>${esc(ev.nombre)} · ${ev.jornada ? esc(ev.jornada.nombre) : fmtFecha(ev.fecha)}</p>
        </div>
        ${badge(bar.estado)}
      </div>

      ${cerrado ? '<p class="alert alert-warn">Este bar está cerrado. Solo puede consultar.</p>' : ''}

      <div id="camino"></div>
      <div id="trf-camino"></div>
      <div id="avisos"></div>
      <div class="acciones-grandes">
        <a class="accion accion-primaria" href="#/bar/${esc(bar.id)}/pedir" ${cerrado ? 'aria-disabled="true"' : ''}>
          <span>➕</span><strong>Pedir suministros</strong><small>Enviar una solicitud al administrador</small>
        </a>
        <a class="accion" href="#/bar/${esc(bar.id)}/solicitudes">
          <span>🕒</span><strong>Mis solicitudes <b class="contador" id="pend" hidden></b></strong><small id="ult">Estado de lo que pidió</small>
        </a>
        <a class="accion" href="#/bar/${esc(bar.id)}/transferencias">
          <span>🔁</span><strong>Transferir entre bares <b class="contador" id="trf" hidden></b></strong><small id="trf-txt">Pedir o enviar producto a otro bar</small>
        </a>
        <a class="accion" href="#/bar/${esc(bar.id)}/regalias">
          <span>🎁</span><strong>Dar regalía</strong><small>Registrar una cortesía con su motivo</small>
        </a>
        <a class="accion" href="#/bar/${esc(bar.id)}/mermas">
          <span>💥</span><strong>Reportar merma</strong><small>Algo se rompió, se derramó o se dañó</small>
        </a>
        <button class="accion" id="entregado">
          <span>📦</span><strong>Lo entregado</strong><small>Inventario recibido en este bar</small>
        </button>
        <a class="accion" href="#/cierre/${esc(bar.id)}">
          <span>🔒</span><strong>${cerrado ? 'Ver mi cierre' : 'Cerrar mi bar'}</strong><small>${cerrado ? 'Lo que se contó y se devolvió' : 'Contar lo que sobró y cuadrar la caja'}</small>
        </a>
      </div>
      <label class="switch" style="margin-top:1rem"><input type="checkbox" id="sonido" ${sonidoActivo() ? 'checked' : ''}><span>🔔 Avisarme con sonido</span></label>
    </section>`);
  $('#entregado').addEventListener('click', () => verEntregado(bar.id, `Lo entregado – ${bar.nombre}`));
  $('#sonido').addEventListener('change', e => setSonido(e.target.checked));

  async function cargar() {
    try {
      const r = await call('solicitudes.listar', { bar_id: bar.id, limite: 5 });
      avisarCambios(todas(r));
      const n = r.pendientes.length;
      const pend = $('#pend');
      if (!pend) return;
      const camino = r.en_camino || [];
      $('#camino').innerHTML = camino.length ? `<h2>🚚 En camino <span class="contador on">${camino.length}</span></h2>
        <p class="muted" style="margin-top:-.4rem">Cuando le llegue, confírmelo aquí.</p>${camino.map(s => tarjetaSolicitud(s, r.serverTime)).join('')}` : '';
      pend.hidden = !n;
      pend.textContent = n;
      const ult = r.atendidas[0];
      $('#ult').textContent = n ? `${n} pendiente(s)` : ult ? `Última: ${ESTADO_TXT[ult.estado].toLowerCase()} ${hace(ult.recibido_en || ult.atendido_en, r.serverTime)}` : 'Estado de lo que pidió';
    } catch { /* se reintenta en el próximo ciclo */ }
  }
  async function cargarTransferencias() {
    try {
      const r = await call('transferencias.listar', { bar_id: bar.id });
      const c = $('#trf');
      if (!c) return;
      avisarTransferencias(r.pendientes);
      const n = r.pendientes.filter(t => t.puedeConfirmar).length;
      c.hidden = !n;
      c.textContent = n;
      const porConfirmar = r.pendientes.filter(t => t.puedeConfirmar);
      $('#trf-camino').innerHTML = porConfirmar.length ? `<h2>🔁 De otro bar <span class="contador on">${porConfirmar.length}</span></h2>
        ${porConfirmar.map(t => tarjetaTransferencia(t, r.serverTime, bar.id)).join('')}` : '';
      $('#trf-txt').textContent = n ? `${n} por confirmar` : r.pendientes.length ? `${r.pendientes.length} esperando al otro bar` : 'Pedir o enviar producto a otro bar';
    } catch { /* se reintenta en el próximo ciclo */ }
  }
  tarjetaAvisos($('#avisos'));
  accionRecibir($('#camino'), cargar);
  accionesTransferencia($('#trf-camino'), cargarTransferencias);
  cargar();
  cargarTransferencias();
  return { refresh: c => { if (c.includes(ev.id)) { cargar(); cargarTransferencias(); } } };
}

/* ======================= Pedir suministros ======================= */
export function vistaPedir(state, ev, bar) {
  document.getElementById('ctx-label').textContent = `${bar.nombre} · Pedir`;
  const clave = `pedido_${bar.id}`;
  const v = { productos: [], cant: borrador.get(clave) || {}, q: '' };

  render(`
    <section class="page cajera">
      <a class="back-link" href="#/bar/${esc(bar.id)}">‹ ${esc(bar.nombre)}</a>
      <h1>Pedir suministros</h1>
      <p class="muted" style="margin-top:0">Pida en cajas, en unidades o en las dos. La app hace la cuenta.</p>
      <div class="toolbar"><div class="grow"><input type="search" id="q" placeholder="Buscar producto" aria-label="Buscar producto"></div></div>
      <div id="lista"><div class="tabla-vacia">Cargando…</div></div>
      <div class="sticky-foot">
        <button class="btn" id="limpiar">Limpiar</button>
        <button class="btn btn-primary" id="enviar" disabled>Enviar solicitud</button>
      </div>
    </section>`);

  const total = () => Object.values(v.cant).filter(n => n > 0).length;
  function actualizarPie() {
    const n = total();
    $('#enviar').disabled = !n;
    $('#enviar').textContent = n ? `Enviar solicitud (${n})` : 'Enviar solicitud';
    borrador.set(clave, v.cant);
  }

  const paso = (p, parte, valor, titulo) => `<div class="paso">${titulo ? `<small>${titulo}</small>` : ''}<div class="stepper">
      <button type="button" data-d="-1" aria-label="Quitar: ${titulo || 'uno'} de ${esc(p.nombre)}" ${valor ? '' : 'disabled'}>−</button>
      <input type="number" inputmode="numeric" min="0" step="1" value="${valor || ''}" placeholder="0" data-parte="${parte}" aria-label="${titulo || 'Cantidad'} de ${esc(p.nombre)}">
      <button type="button" data-d="1" aria-label="Agregar: ${titulo || 'uno'} de ${esc(p.nombre)}">+</button>
    </div></div>`;
  /** Lo que la app entiende: cajas ↔ unidades. */
  const enUnidades = (n, upc) => (n && upc > 1 ? `Pide ${fmtCajas(n, upc) ? fmtCant(n, upc) : `${fmtNum(n)} unid.`}` : '');

  function pintar() {
    const q = v.q.trim().toLowerCase();
    const lista = v.productos.filter(p => !q || `${p.nombre} ${p.categoria}`.toLowerCase().includes(q));
    const grupos = {};
    lista.forEach(p => { (grupos[p.categoria || 'Otros'] = grupos[p.categoria || 'Otros'] || []).push(p); });
    $('#lista').innerHTML = Object.keys(grupos).sort().map(cat => `
      <h2 class="cat">${esc(cat)}</h2>
      <div class="pedido-lista">
        ${grupos[cat].map(p => {
          const n = v.cant[p.id] || 0;
          return `<div class="pedido-item ${n ? 'on' : ''}" data-id="${esc(p.id)}">
            <div><strong>${esc(p.nombre)}</strong><small>${p.tipo === 'BOTELLA' ? `${esc(p.presentacion)} · botellas` : esc(p.unidad)}${p.unidades_por_caja > 1 ? ` · caja de ${p.unidades_por_caja}` : ''}</small><small data-cajas>${enUnidades(n, p.unidades_por_caja)}</small></div>
            <div class="pedir-campos">${p.unidades_por_caja > 1
              ? paso(p, 'cj', Math.floor(n / p.unidades_por_caja), `Cajas de ${p.unidades_por_caja}`) + paso(p, 'un', n % p.unidades_por_caja, 'Unidades')
              : paso(p, 'un', n, '')}</div>
          </div>`;
        }).join('')}
      </div>`).join('') || '<div class="tabla-vacia">Ningún producto coincide.</div>';
  }

  /** Suma cajas × empaque + unidades de esa fila y lo guarda en unidades. */
  function leerFila(item) {
    const upc = Number(v.productos.find(p => p.id === item.dataset.id)?.unidades_por_caja) || 1;
    const campo = k => Math.max(0, Math.floor(Number(item.querySelector(`[data-parte=${k}]`)?.value) || 0));
    const n = Math.min(9999, campo('cj') * upc + campo('un'));
    v.cant[item.dataset.id] = n;
    if (!n) delete v.cant[item.dataset.id];
    item.classList.toggle('on', n > 0);
    item.querySelector('[data-cajas]').textContent = enUnidades(n, upc);
    item.querySelectorAll('.stepper').forEach(s => { s.querySelector('[data-d="-1"]').disabled = !(Number(s.querySelector('input').value) > 0); });
    actualizarPie();
  }

  $('#lista').addEventListener('click', e => {
    const b = e.target.closest('[data-d]');
    if (!b) return;
    const inp = b.parentElement.querySelector('input');
    inp.value = Math.max(0, Math.floor(Number(inp.value) || 0) + Number(b.dataset.d)) || '';
    leerFila(b.closest('.pedido-item'));
  });
  $('#lista').addEventListener('input', e => {
    if (e.target.matches('.stepper input')) leerFila(e.target.closest('.pedido-item'));
  });
  $('#q').addEventListener('input', e => { v.q = e.target.value; pintar(); });
  $('#limpiar').addEventListener('click', () => { v.cant = {}; borrador.del(clave); pintar(); actualizarPie(); });
  $('#enviar').addEventListener('click', () => {
    const items = v.productos.filter(p => v.cant[p.id] > 0).map(p => ({ producto_id: p.id, nombre: p.nombre, cantidad: v.cant[p.id], upc: p.unidades_por_caja }));
    modal({
      titulo: 'Confirmar solicitud',
      html: `
        <ul class="resumen-lista">${items.map(i => `<li><span>${esc(i.nombre)}</span><strong>${fmtCant(i.cantidad, i.upc)}</strong></li>`).join('')}</ul>
        <label class="field"><span>Nota (opcional)</span><input name="nota" maxlength="300" placeholder="Ej. urgente, hielo aparte…"></label>`,
      submit: 'Enviar',
      async onSubmit(d) {
        await call('solicitudes.crear', { bar_id: bar.id, nota: d.nota, items: items.map(i => ({ producto_id: i.producto_id, cantidad: i.cantidad })) });
        borrador.del(clave);
        toast('Solicitud enviada', 'ok');
        location.hash = `#/bar/${bar.id}/solicitudes`;
      }
    });
  });

  (async () => {
    try {
      v.productos = (await call('productos.list')).filter(p => p.tipo !== 'SERVICIO');
      // El borrador puede tener productos que ya no existen o están desactivados
      Object.keys(v.cant).forEach(id => { if (!v.productos.some(p => p.id === id)) delete v.cant[id]; });
      pintar();
      actualizarPie();
    } catch (e) { $('#lista').innerHTML = `<div class="tabla-vacia">${esc(e.message)}</div>`; }
  })();
  return { conservar: true, refresh: () => {} };
}

/* ======================= Mis solicitudes ======================= */
export function vistaMisSolicitudes(state, ev, bar) {
  document.getElementById('ctx-label').textContent = `${bar.nombre} · Solicitudes`;
  render(`
    <section class="page cajera">
      <a class="back-link" href="#/bar/${esc(bar.id)}">‹ ${esc(bar.nombre)}</a>
      <div class="page-head" style="margin-bottom:.5rem">
        <h1>Mis solicitudes</h1>
        ${bar.estado === 'CERRADO' ? '' : `<a class="btn btn-primary btn-sm" href="#/bar/${esc(bar.id)}/pedir">+ Pedir</a>`}
      </div>
      <p class="muted" style="margin-top:0">Se actualiza sola. Las del bar las ve también la otra cajera del bar.</p>
      <div id="lista"><div class="tabla-vacia">Cargando…</div></div>
    </section>`);

  async function cargar() {
    try {
      const r = await call('solicitudes.listar', { bar_id: bar.id, limite: 30 });
      avisarCambios(todas(r));
      const el = $('#lista');
      if (!el) return;
      const camino = r.en_camino || [];
      el.innerHTML = (camino.length ? `<h2>🚚 En camino</h2>${camino.map(s => tarjetaSolicitud(s, r.serverTime)).join('')}` : '')
        + (r.pendientes.length ? `<h2>Pendientes</h2>${r.pendientes.slice().reverse().map(s => tarjetaSolicitud(s, r.serverTime, { cancelable: s.solicitado_por === state.me.email })).join('')}` : '')
        + (r.atendidas.length ? `<h2>Atendidas</h2>${r.atendidas.map(s => tarjetaSolicitud(s, r.serverTime)).join('')}` : '')
        || '<div class="tabla-vacia">Todavía no hay solicitudes.</div>';
    } catch (e) { const el = $('#lista'); if (el) el.innerHTML = `<div class="tabla-vacia">${esc(e.message)}</div>`; }
  }

  accionRecibir($('#lista'), cargar);
  $('#lista').addEventListener('click', async e => {
    const b = e.target.closest('[data-cancelar]');
    if (!b) return;
    if (!(await confirmar('Cancelar solicitud', 'El administrador ya no la verá.', { submit: 'Cancelar solicitud', peligro: true }))) return;
    try { await call('solicitudes.cancelar', { id: b.dataset.cancelar }); toast('Solicitud cancelada', 'ok'); cargar(); } catch (err) { toast(err.message, 'err'); cargar(); }
  });

  cargar();
  return { refresh: c => { if (c.includes(ev.id) && !isModalOpen()) cargar(); } };
}

