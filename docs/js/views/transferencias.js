// Transferencias entre bares: un bar envía o pide producto a otro; el otro bar (o el admin del evento) confirma.
import { call } from '../api.js';
import { $, $$, esc, render, toast, fmtFecha, fmtCajas, fmtCant, fmtNum, campoCant, badge, modal, isModalOpen, confirmar, hace, beep, sonidoActivo } from '../ui.js';

const ESTADO = { PENDIENTE: 'Por confirmar', RECIBIDA: 'Hecha', RECHAZADA: 'Rechazada', CANCELADA: 'Cancelada' };

/** Avisa (toast + sonido) cuando llega una transferencia que este usuario tiene que confirmar. */
const vistas = new Set();
let primera = true;
export function avisarTransferencias(pendientes) {
  const nuevas = pendientes.filter(t => t.puedeConfirmar && !t.puedeCancelar && !vistas.has(t.id)); // la propia no se avisa
  pendientes.forEach(t => vistas.add(t.id));
  if (nuevas.length && !primera) {
    nuevas.forEach(t => toast(t.iniciada === 'ORIGEN' ? `${t.origen} le envía producto a ${t.destino}: confirme al recibir` : `${t.destino} pide producto a ${t.origen}`, 'warn', 6000));
    if (sonidoActivo()) beep();
    if (navigator.vibrate) navigator.vibrate(200);
  }
  primera = false;
}

export function tarjetaTransferencia(t, serverTime, barId = '') {
  const envio = t.iniciada === 'ORIGEN';
  // El verbo depende de quién confirma: el que recibe o el que entrega
  const confirmarTxt = !barId ? 'Confirmar' : envio ? 'Ya lo recibí' : 'Ya lo entregué';
  return `
    <div class="sol-card ${t.estado === 'PENDIENTE' ? 'sol-pendiente' : ''}" data-trf="${esc(t.id)}">
      <div class="sol-head">
        <strong>${esc(t.origen)} → ${esc(t.destino)}</strong>
        <span>${badge(t.estado, ESTADO[t.estado] || t.estado)}</span>
      </div>
      <small class="muted">${envio ? 'Envío registrado' : 'Pedido'} por ${esc(t.creado_nombre)} · ${esc(hace(t.creado_en, serverTime))}</small>
      <ul class="sol-items">${t.items.map(i => `<li><span>${esc(i.nombre)}</span><strong>${fmtCant(i.cantidad, i.unidades_por_caja)}</strong></li>`).join('')}</ul>
      ${t.nota ? `<small class="muted">Nota: ${esc(t.nota)}</small>` : ''}
      ${t.estado === 'PENDIENTE' ? `<small class="muted">El inventario se mueve cuando ${esc(t.confirma)} confirme.</small>`
        : `<small class="muted">${t.estado === 'RECIBIDA' ? 'Confirmó' : t.estado === 'RECHAZADA' ? 'Rechazó' : 'Canceló'} ${esc(t.atendido_nombre)} · ${esc(fmtFecha(t.atendido_en))}</small>`}
      ${t.motivo_rechazo ? `<small class="sol-motivo">Motivo: ${esc(t.motivo_rechazo)}</small>` : ''}
      ${t.puedeConfirmar || t.puedeCancelar ? `<div class="sol-acciones">
        ${t.puedeCancelar ? '<button class="btn btn-sm" data-trf-ac="cancelar">Cancelar</button>' : ''}
        ${t.puedeConfirmar ? `${t.puedeCancelar ? '' : '<button class="btn" data-trf-ac="rechazar">Rechazar</button>'}<button class="btn btn-primary" data-trf-ac="confirmar">${confirmarTxt}</button>` : ''}
      </div>` : ''}
    </div>`;
}

/** Engancha los botones Confirmar / Rechazar / Cancelar de las tarjetas dentro de `cont`. */
export function accionesTransferencia(cont, recargar) {
  cont.addEventListener('click', async e => {
    const b = e.target.closest('[data-trf-ac]');
    if (!b) return;
    const id = b.closest('[data-trf]').dataset.trf;
    const ac = b.dataset.trfAc;
    if (ac === 'rechazar') {
      return modal({
        titulo: 'Rechazar transferencia',
        html: '<label class="field"><span>Motivo (el otro bar lo verá)</span><input name="motivo" maxlength="300" placeholder="Ej. no llegó, tampoco tenemos"></label>',
        submit: 'Rechazar', peligro: true,
        async onSubmit(d) { await call('transferencias.rechazar', { id, motivo: d.motivo }); toast('Transferencia rechazada', 'ok'); recargar(); }
      });
    }
    if (ac === 'cancelar' && !(await confirmar('Cancelar transferencia', 'No se moverá nada entre los bares.', { submit: 'Sí, cancelar', peligro: true }))) return;
    b.disabled = true; b.classList.add('busy');
    try {
      await call(`transferencias.${ac}`, { id });
      toast(ac === 'confirmar' ? 'Transferencia confirmada: el inventario ya pasó de un bar al otro' : 'Transferencia cancelada', 'ok');
    } catch (err) { toast(err.message, 'err', 6000); }
    recargar();
  });
}

/** Formulario de enviar o pedir. `datos` es la respuesta de transferencias.listar de ese bar. admin = lo registra un administrador, no el bar. */
function formTransferencia({ bar, datos, modo, alGuardar, admin = false }) {
  if (!datos.otros.length) return toast('No hay otro bar abierto en este evento.', 'warn', 5000);
  const envio = modo === 'ENVIAR';
  const productosDe = id => (envio ? datos.mios : datos.otros.find(o => o.id === id)?.productos || []);
  const filas = id => productosDe(id).map(p => `
    <div class="trf-fila"><span><strong>${esc(p.nombre)}</strong><small>${p.tipo === 'BOTELLA' ? 'botellas cerradas' : esc(p.unidad || '')} · máx. ${fmtNum(p.max)}${fmtCajas(p.max, p.unidades_por_caja) ? ` (${fmtCajas(p.max, p.unidades_por_caja)})` : ''}</small></span>
      ${campoCant({ upc: p.unidades_por_caja, nombre: p.nombre, attrs: `data-max="${p.max}" data-nombre="${esc(p.nombre)}" data-prod="${esc(p.id)}"` })}</div>`).join('')
    || `<p class="muted">${envio && !admin ? 'Su bar no tiene' : 'Ese bar no tiene'} producto para transferir.</p>`;
  modal({
    titulo: envio ? (admin ? `De ${bar.nombre} a otro bar` : 'Enviar a otro bar') : 'Pedir a otro bar',
    html: `
      <label class="field"><span>${envio ? '¿A qué bar?' : '¿A qué bar se lo pide?'}</span>
        <select name="otro" required>${datos.otros.map(o => `<option value="${esc(o.id)}">${esc(o.nombre)}</option>`).join('')}</select></label>
      <div class="field"><span>¿Qué y cuánto?</span><div class="trf-lista" id="trf-filas">${filas(datos.otros[0].id)}</div>
        <small>Escriba cajas, unidades o las dos. El máximo es lo que ese bar recibió; la app no descuenta lo ya vendido.</small></div>
      <label class="field"><span>Nota (opcional)</span><input name="nota" maxlength="300"></label>`,
    submit: envio ? 'Registrar envío' : 'Enviar pedido',
    onOpen(form) { form.otro.addEventListener('change', () => { if (!envio) $('#trf-filas', form).innerHTML = filas(form.otro.value); }); },
    async onSubmit(d, form) {
      const llenos = $$('[data-prod]', form).filter(i => i.value !== '' && Number(i.value) !== 0);
      for (const i of llenos) {
        const n = Number(i.value);
        if (!Number.isInteger(n) || n < 0) throw new Error(`${i.dataset.nombre}: escriba una cantidad entera.`);
        if (n > Number(i.dataset.max)) throw new Error(`${i.dataset.nombre}: el máximo es ${i.dataset.max}.`);
      }
      const items = llenos.map(i => ({ producto_id: i.dataset.prod, cantidad: Number(i.value) }));
      if (!items.length) throw new Error('Indique la cantidad de al menos un producto.');
      await call('transferencias.crear', { bar_id: bar.id, otro_bar_id: d.otro, modo, items, nota: d.nota });
      toast(envio ? `Envío registrado. ${datos.otros.find(o => o.id === d.otro)?.nombre || 'El otro bar'} solo tiene que confirmar que lo recibió.` : 'Pedido enviado al otro bar.', 'ok', 5000);
      alGuardar();
    }
  });
}

/** Un administrador del evento manda producto de un bar a otro; el de destino solo confirma que llegó. */
export async function enviarEntreBares(bar, alGuardar) {
  try { formTransferencia({ bar, datos: await call('transferencias.listar', { bar_id: bar.id }), modo: 'ENVIAR', alGuardar, admin: true }); } catch (e) { toast(e.message, 'err', 6000); }
}

export function vistaTransferencias(state, ev, bar) {
  document.getElementById('ctx-label').textContent = `${bar.nombre} · Transferencias`;
  const cerrado = bar.estado === 'CERRADO';
  let datos = null;
  render(`
    <section class="page cajera">
      <a class="back-link" href="#/bar/${esc(bar.id)}">‹ ${esc(bar.nombre)}</a>
      <h1>Transferencias entre bares</h1>
      <p class="muted" style="margin-top:0">Para pasarse producto entre bares sin volver al depósito. El otro bar siempre confirma.</p>
      ${cerrado ? '<p class="alert alert-warn">Este bar está cerrado. Solo puede consultar.</p>' : `
      <div class="dos-botones">
        <button class="btn btn-primary" id="pedir">📥 Pedir</button>
        <button class="btn" id="enviar">📤 Enviar</button>
      </div>`}
      <div id="lista"><div class="tabla-vacia">Cargando…</div></div>
    </section>`);

  async function cargar() {
    try {
      datos = await call('transferencias.listar', { bar_id: bar.id });
      const el = $('#lista');
      if (!el) return;
      avisarTransferencias(datos.pendientes);
      const mias = datos.pendientes.filter(t => t.puedeConfirmar);
      const espera = datos.pendientes.filter(t => !t.puedeConfirmar);
      const grupo = (tit, l) => (l.length ? `<h2>${tit}</h2>${l.map(t => tarjetaTransferencia(t, datos.serverTime, bar.id)).join('')}` : '');
      el.innerHTML = grupo('Usted tiene que confirmar', mias) + grupo('Esperando al otro bar', espera) + grupo('Anteriores', datos.atendidas)
        || '<div class="tabla-vacia">Todavía no hay transferencias.</div>';
    } catch (e) { const el = $('#lista'); if (el) el.innerHTML = `<div class="tabla-vacia">${esc(e.message)}</div>`; }
  }

  const formulario = modo => (datos ? formTransferencia({ bar, datos, modo, alGuardar: cargar }) : toast('Espere a que cargue la pantalla.', 'warn'));
  $('#pedir')?.addEventListener('click', () => formulario('PEDIR'));
  $('#enviar')?.addEventListener('click', () => formulario('ENVIAR'));
  accionesTransferencia($('#lista'), cargar);
  cargar();
  return { refresh: c => { if (c.includes(ev.id) && !isModalOpen()) cargar(); } };
}
