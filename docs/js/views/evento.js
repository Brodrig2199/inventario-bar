// Panel del administrador de evento: cola de solicitudes en vivo (con aviso), bares y lo entregado.
// Cierres en la Etapa 5.
import { call } from '../api.js';
import { $, $$, esc, render, toast, fmtFecha, fmtNum, fmtFrac, fmtMoney, badge, modal, sonidoActivo, setSonido, beep, hace, tituloContador, fmtCajas, fmtCant, cantHtml, campoCant, campoDe, conBoton } from '../ui.js';
import { tarjetaAvisos } from '../avisos.js';
import { verEntregado } from './entregado.js';
import { formCantidad, copiarCodigo, eliminarBar } from './eventos.js';
import { tarjetaJornadas } from './jornadas.js';
import { tarjetaTransferencia, accionesTransferencia, avisarTransferencias, enviarEntreBares } from './transferencias.js';
import { listaRegalias } from './regalias.js';

const ENVIADA = ['EN_CAMINO', 'RECIBIDA', 'DESPACHADA'];
const ESTADO_TXT = { EN_CAMINO: 'En camino', RECIBIDA: 'Recibida', DESPACHADA: 'Despachada', RECHAZADA: 'Rechazada', CANCELADA: 'Cancelada' };

export function vistaEvento(state, ev) {
  document.getElementById('ctx-label').textContent = ev.nombre;
  const gestiona = state.me.esAdmin || !!ev.gestiona; // false = solo consulta (el servidor lo hace cumplir)
  const v = { primera: true, pendientes: new Map(), camino: null, deposito: {}, serverTime: '' };

  render(`
    <section class="page">
      ${state.me.esAdmin ? `<a class="back-link" href="#/eventos/${esc(ev.id)}">‹ Gestión del evento</a>` : ''}
      <div class="page-head">
        <div>
          <h1>${esc(ev.nombre)}</h1>
          <p class="muted">${esc(ev.tipo_actividad || '')} · ${fmtFecha(ev.fecha)}${ev.lugar ? ' · ' + esc(ev.lugar) : ''}</p>
        </div>
        <label class="switch" title="Sonido al llegar una solicitud">
          <input type="checkbox" id="sonido" ${sonidoActivo() ? 'checked' : ''}>
          <span>🔔 Sonido</span>
        </label>
      </div>

      ${gestiona ? '' : '<p class="alert">👁 <strong>Solo consulta.</strong> Aquí ve todo en vivo. Los cambios los hace el administrador general.</p>'}
      <div id="avisos"></div>
      <div class="card jornada-card" id="jornadas"></div>

      <h2>Solicitudes pendientes <span class="contador" id="n-pend">0</span></h2>
      <div id="pendientes" class="sol-cola"><div class="tabla-vacia">Cargando…</div></div>

      <div id="camino"></div>

      <details class="card" id="atendidas-box">
        <summary><strong>Atendidas recientes</strong></summary>
        <div id="atendidas"></div>
      </details>

      <div id="trf-pend"></div>
      <details class="card" id="trf-box" hidden><summary><strong>🔁 Transferencias entre bares <span id="trf-n"></span></strong></summary><div id="trf-hechas"></div></details>
      <details class="card" id="reg-box" hidden><summary><strong>🎁 Regalías dadas <span id="reg-n"></span></strong></summary><div id="reg-lista" class="list"></div></details>
      <details class="card" id="mer-box" hidden><summary><strong>💥 Mermas reportadas <span id="mer-n"></span></strong></summary><div id="mer-lista" class="list"></div></details>

      <h2>Bares ${ev.estado === 'FINALIZADO' || !gestiona ? '' : '<button class="btn btn-sm btn-primary" id="cajas" disabled>+ Agregar cajas</button>'}</h2>
      <div class="grid-bares grid-bares-lg" id="bares"><div class="tabla-vacia">Cargando…</div></div>

      <a class="list-item" href="#/deposito" style="margin-top:1rem">
        <div><strong>📦 Stock del depósito</strong><small>Consulta del inventario disponible para reponer</small></div>
        <span class="chev">›</span>
      </a>
      <a class="list-item" href="#/reportes?ev=${esc(ev.id)}" style="margin-top:.6rem">
        <div><strong>📊 Ventas del evento</strong><small>Por bar y por producto, según los cierres</small></div>
        <span class="chev">›</span>
      </a>
    </section>`);
  $('#sonido').addEventListener('change', e => setSonido(e.target.checked));
  tarjetaAvisos($('#avisos'));
  const jor = tarjetaJornadas($('#jornadas'), { eventoId: ev.id, puedeEditar: state.me.esAdmin, gestiona, finalizado: ev.estado === 'FINALIZADO', alCambiar: () => { cargarBares(); cargarSolicitudes(); } });

  /* ---------- Solicitudes ---------- */
  function tarjetaPendiente(s) {
    return `
      <div class="sol-card sol-pendiente" data-sol="${esc(s.id)}">
        <div class="sol-head">
          <div><strong class="sol-bar">${esc(s.bar_nombre)}</strong> <small class="muted">· ${esc(s.solicitado_nombre)}</small></div>
          <small class="muted" data-hace="${esc(s.solicitado_en)}">${esc(hace(s.solicitado_en, v.serverTime))}</small>
        </div>
        ${s.nota ? `<p class="sol-nota">“${esc(s.nota)}”</p>` : ''}
        <table class="despacho">
          <thead><tr><th>Producto</th><th class="num">Pidió</th><th class="num">Depósito</th>${gestiona ? '<th class="num">Enviar</th>' : ''}</tr></thead>
          <tbody>${s.items.map(i => {
            const dep = v.deposito[i.producto_id] || { cantidad: 0, abiertas: [] };
            return `<tr>
              <td>${esc(i.nombre)}
                ${gestiona && i.tipo === 'BOTELLA' && dep.abiertas.length ? `<div class="abiertas-sel"><small>+ abiertas del depósito:</small>${dep.abiertas.map(b => `<button type="button" class="chip chip-sm" data-ab="${esc(b.id)}">${fmtFrac(b.fraccion)}</button>`).join(' ')}</div>` : ''}</td>
              <td class="num">${cantHtml(i.cant_pedida, i.unidades_por_caja)}</td>
              <td class="num ${dep.cantidad < i.cant_pedida ? 'neg' : ''}" data-dep="${esc(i.producto_id)}" data-upc="${esc(i.unidades_por_caja || 1)}">${cantHtml(dep.cantidad, i.unidades_por_caja)}</td>
              ${gestiona ? `<td class="num">${campoCant({ upc: i.unidades_por_caja, valor: Math.min(i.cant_pedida, Math.max(0, dep.cantidad)), nombre: i.nombre, clase: 'cant',
                attrs: `data-prod="${esc(i.producto_id)}" data-pidio="${i.cant_pedida}" data-nombre="${esc(i.nombre)}"` })}</td>` : ''}
            </tr>`;
          }).join('')}</tbody>
        </table>
        <p class="hint" data-resumen hidden></p>
        ${gestiona ? `<div class="sol-acciones">
          <input class="nota-desp" maxlength="300" placeholder="Nota para la cajera (opcional)" aria-label="Nota del despacho">
          <button class="btn" data-rechazar="${esc(s.id)}">Rechazar</button>
          <button class="btn btn-primary" data-despachar="${esc(s.id)}">Aprobar y enviar</button>
        </div>` : ''}
      </div>`;
  }

  /** "Va incompleto": lo que se manda de menos, para que el admin lo vea antes de aprobar. */
  function resumirEnvio(card) {
    const menos = $$('.cant', card).filter(i => Number(i.value) < Number(i.dataset.pidio));
    const p = $('[data-resumen]', card);
    p.hidden = !menos.length;
    p.textContent = menos.length ? `Se envía menos de lo pedido: ${menos.map(i => `${i.dataset.nombre} ${fmtNum(i.value)} de ${i.dataset.pidio}`).join(', ')}. El bar lo verá.` : '';
  }

  function pintarCamino(lista, atendidas) {
    // Aviso cuando un bar confirma algo que aquí estaba en camino
    const recibidas = v.camino ? atendidas.filter(s => s.estado === 'RECIBIDA' && v.camino.has(s.id) && s.recibido_por !== state.me.email) : [];
    v.camino = new Set(lista.map(s => s.id));
    recibidas.forEach(s => toast(`✔ ${s.bar_nombre} recibió la mercancía${s.nota_recepcion ? `. Ojo: ${s.nota_recepcion}` : ''}`, s.nota_recepcion ? 'warn' : 'ok', 8000));
    if (recibidas.length && sonidoActivo()) beep();
    const el = $('#camino');
    if (!el) return;
    el.innerHTML = lista.length ? `<h2>🚚 En camino <span class="contador on">${lista.length}</span></h2>
      <p class="muted" style="margin-top:-.4rem">El bar confirma cuando le llega.${gestiona ? ' Usted también puede marcarlo si hace falta.' : ''}</p>
      <div class="list">${lista.map(s => `
        <div class="list-item" style="align-items:flex-start">
          <div><strong>${esc(s.bar_nombre)}</strong>${s.parcial ? ' <span class="badge badge-info">Ajustada</span>' : ''}
            <small>${detalleEnvio(s)}</small>
            <small>Aprobó ${esc(s.atendido_nombre)} · ${esc(hace(s.atendido_en, v.serverTime))}</small></div>
          ${gestiona ? `<button class="btn btn-sm" data-recibir="${esc(s.id)}">Marcar recibido</button>` : ''}
        </div>`).join('')}</div>` : '';
  }
  const detalleEnvio = s => s.items.map(i => `${esc(i.nombre)} ${ENVIADA.includes(s.estado) && i.cant_despachada !== i.cant_pedida ? `${fmtNum(i.cant_despachada)} de ${fmtNum(i.cant_pedida)}${fmtCajas(i.cant_despachada, i.unidades_por_caja) ? ` (${fmtCajas(i.cant_despachada, i.unidades_por_caja)})` : ''}` : fmtCant(i.cant_pedida, i.unidades_por_caja)}`).join(' · ');

  function pintarPendientes(lista) {
    const cont = $('#pendientes');
    if (!cont) return;
    const ids = new Set(lista.map(s => s.id));
    // Quitar las que ya no están pendientes (sin tocar las que el admin está editando)
    $$('[data-sol]', cont).forEach(el => { if (!ids.has(el.dataset.sol)) el.remove(); });
    const nuevas = [];
    lista.forEach(s => {
      if (!cont.querySelector(`[data-sol="${CSS.escape(s.id)}"]`)) {
        cont.insertAdjacentHTML('beforeend', tarjetaPendiente(s));
        resumirEnvio(cont.lastElementChild);
        if (!v.primera && !v.pendientes.has(s.id)) nuevas.push(s);
      }
      v.pendientes.set(s.id, s);
    });
    [...v.pendientes.keys()].forEach(id => { if (!ids.has(id)) v.pendientes.delete(id); });
    // Refrescar datos vivos de las existentes: tiempo y depósito
    $$('[data-hace]', cont).forEach(el => { el.textContent = hace(el.dataset.hace, v.serverTime); });
    $$('[data-dep]', cont).forEach(el => {
      const dep = v.deposito[el.dataset.dep] || { cantidad: 0 };
      el.innerHTML = cantHtml(dep.cantidad, el.dataset.upc);
    });
    $('.tabla-vacia', cont)?.remove();
    if (!lista.length) cont.innerHTML = '<div class="tabla-vacia">No hay solicitudes pendientes. ✔</div>';
    $('#n-pend').textContent = lista.length;
    $('#n-pend').classList.toggle('on', lista.length > 0);
    tituloContador(lista.length);

    if (nuevas.length) {
      nuevas.forEach(s => cont.querySelector(`[data-sol="${CSS.escape(s.id)}"]`)?.classList.add('nueva'));
      toast(`Nueva solicitud de ${nuevas.map(s => s.bar_nombre).join(', ')}`, 'warn', 6000);
      if (sonidoActivo()) beep();
    }
    v.primera = false;
  }

  function pintarAtendidas(lista) {
    $('#atendidas').innerHTML = lista.length ? `<div class="list">${lista.map(s => `
      <div class="list-item" style="align-items:flex-start">
        <div>
          <strong>${esc(s.bar_nombre)}</strong> ${badge(s.estado, ESTADO_TXT[s.estado] || s.estado)}${s.parcial ? ' <span class="badge badge-info">Ajustada</span>' : ''}
          <small>${detalleEnvio(s)}</small>
          <small>Pidió ${esc(s.solicitado_nombre)} ${esc(fmtFecha(s.solicitado_en))} · ${s.estado === 'CANCELADA' ? 'cancelada' : `${ENVIADA.includes(s.estado) ? 'aprobó' : 'rechazó'} ${esc(s.atendido_nombre)} ${esc(fmtFecha(s.atendido_en))}`}${s.recibido_en ? ` · recibió ${esc(s.recibido_nombre)} ${esc(fmtFecha(s.recibido_en))}` : ''}</small>
          ${s.nota_recepcion ? `<small class="sol-motivo">Al recibir: ${esc(s.nota_recepcion)}</small>` : ''}
          ${s.motivo_rechazo ? `<small>Motivo: ${esc(s.motivo_rechazo)}</small>` : ''}
        </div>
      </div>`).join('')}</div>` : '<p class="muted">Aún no hay solicitudes atendidas.</p>';
  }

  async function cargarSolicitudes() {
    try {
      const r = await call('solicitudes.listar', { evento_id: ev.id, limite: 20 });
      v.deposito = r.deposito || {};
      v.serverTime = r.serverTime;
      pintarPendientes(r.pendientes);
      pintarCamino(r.en_camino || [], r.atendidas);
      pintarAtendidas(r.atendidas);
    } catch (e) {
      if (v.primera) $('#pendientes').innerHTML = `<div class="tabla-vacia">${esc(e.message)}</div>`;
    }
  }

  $('#camino').addEventListener('click', e => {
    const b = e.target.closest('[data-recibir]');
    if (b) conBoton(b, async () => {
      try { await call('solicitudes.recibir', { id: b.dataset.recibir }); toast('Marcado como recibido', 'ok'); } catch (err) { toast(err.message, 'err', 6000); }
      cargarSolicitudes();
    });
  });
  $('#pendientes').addEventListener('click', async e => {
    const ab = e.target.closest('[data-ab]');
    if (ab) { ab.classList.toggle('on'); return; }
    const card = e.target.closest('[data-sol]');
    if (!card) return;
    const id = card.dataset.sol;
    const btnD = e.target.closest('[data-despachar]');
    const btnR = e.target.closest('[data-rechazar]');
    if (btnD) {
      const items = $$('.cant', card).map(i => ({ producto_id: i.dataset.prod, cantidad: i.value === '' ? 0 : Number(i.value) }));
      const abiertas = $$('[data-ab].on', card).map(b => b.dataset.ab);
      if (items.some(i => !Number.isInteger(i.cantidad) || i.cantidad < 0)) return toast('Las cantidades deben ser enteros de 0 en adelante.', 'warn');
      if (!items.some(i => i.cantidad > 0) && !abiertas.length) return toast('Todo está en 0. Si no puede enviar nada, use Rechazar.', 'warn');
      btnD.disabled = true; btnD.classList.add('busy');
      try {
        await call('solicitudes.despachar', { id, items, abiertas, nota: $('.nota-desp', card).value });
        toast(`Aprobado: va en camino a ${v.pendientes.get(id)?.bar_nombre || 'bar'}`, 'ok');
        card.remove();
      } catch (err) {
        toast(err.message, 'err', 6000);
      } finally {
        btnD.disabled = false; btnD.classList.remove('busy');
      }
      cargarSolicitudes();
    }
    if (btnR) {
      const s = v.pendientes.get(id);
      modal({
        titulo: `Rechazar solicitud de ${s?.bar_nombre || ''}`,
        html: `<label class="field"><span>Motivo (la cajera lo verá)</span><input name="motivo" maxlength="300" placeholder="Ej. no hay stock, ya se envió"></label>`,
        submit: 'Rechazar', peligro: true,
        async onSubmit(d) {
          await call('solicitudes.rechazar', { id, motivo: d.motivo });
          toast('Solicitud rechazada', 'ok');
          card.remove();
          cargarSolicitudes();
        }
      });
    }
  });
  $('#pendientes').addEventListener('input', e => {
    const campo = campoDe(e.target);
    if (!campo.classList.contains('cant')) return;
    const dep = v.deposito[campo.dataset.prod]?.cantidad ?? 0;
    campo.classList.toggle('invalido', Number(campo.value) > dep || Number(campo.value) < 0);
    resumirEnvio(e.target.closest('[data-sol]'));
  });

  /* ---------- Transferencias y regalías ---------- */
  async function cargarTransferencias() {
    try {
      const r = await call('transferencias.listar', { evento_id: ev.id });
      if (!$('#trf-box')) return;
      avisarTransferencias(r.pendientes);
      $('#trf-pend').innerHTML = r.pendientes.length ? `<h2>Transferencias por confirmar <span class="contador on">${r.pendientes.length}</span></h2>
        <p class="muted" style="margin-top:-.4rem">Las confirma el otro bar.${gestiona ? ' Usted también puede hacerlo si hace falta.' : ''}</p>
        <div class="sol-cola">${r.pendientes.map(t => tarjetaTransferencia(t, r.serverTime)).join('')}</div>` : '';
      $('#trf-box').hidden = false;
      $('#trf-n').textContent = `(${r.atendidas.filter(t => t.estado === 'RECIBIDA').length})`;
      $('#trf-hechas').innerHTML = r.atendidas.map(t => tarjetaTransferencia(t, r.serverTime)).join('') || '<p class="muted">Todavía no hay.</p>';
    } catch { /* servidor sin esta función o sin conexión: se reintenta */ }
  }
  async function cargarRegalias() {
    try {
      const r = await call('regalias.listar', { evento_id: ev.id });
      if (!$('#reg-box')) return;
      $('#reg-box').hidden = false;
      $('#reg-n').textContent = `(${r.activas})`;
      if (r.mermas) {
        $('#mer-box').hidden = false;
        $('#mer-n').textContent = `(${r.mermas_activas})`;
        $('#mer-lista').innerHTML = listaRegalias(r.mermas, { conBar: true }) || '<p class="muted">Todavía no hay.</p>';
      }
      $('#reg-lista').innerHTML = listaRegalias(r.regalias, { conBar: true }) || '<p class="muted">Todavía no hay.</p>';
    } catch { /* igual que arriba */ }
  }
  accionesTransferencia($('#trf-pend'), () => { cargarTransferencias(); });

  /* ---------- Bares ---------- */
  let bares = [];
  async function cargarBares() {
    try {
      const d = await call('eventos.get', { id: ev.id });
      if (!$('#bares')) return;
      bares = d.bares;
      if ($('#cajas')) $('#cajas').disabled = false;
      $('#bares').innerHTML = d.bares.map(b => `
        <div class="bar-card">
          <div class="bar-card-head"><strong>${esc(b.nombre)}</strong><span>${badge(b.estado)}${gestiona && b.usado === false && d.evento.estado !== 'FINALIZADO' ? ` <button class="icon-btn" data-borrar="${esc(b.id)}" title="Eliminar" aria-label="Eliminar ${esc(b.nombre)}">🗑</button>` : ''}</span></div>
          ${b.codigo && d.evento.estado !== 'FINALIZADO' ? `<small class="muted">Código para entrar</small>
          <div class="codigo-bar"><strong class="codigo">${esc(b.codigo)}</strong><button class="btn btn-sm" data-copiar="${esc(b.id)}">Copiar</button></div>` : ''}
          <small class="muted">Cajeras</small>
          <div class="personas">${b.cajeras.map(c => `<span class="persona"><span><strong>${esc(c.nombre || c.email)}</strong>${c.nombre ? `<small>${esc(c.email)}</small>` : ''}</span></span>`).join('') || `<span class="muted">${b.tiene_codigo ? 'Entran con el código del bar.' : 'Sin cajeras.'}</span>`}</div>
          ${b.cierre ? `<div class="bar-cierre">Venta <strong>${fmtMoney(b.cierre.total_venta)}</strong>${b.cierre.diferencia !== null ? ` · <span class="${b.cierre.diferencia < 0 ? 'neg' : b.cierre.diferencia > 0 ? 'pos' : ''}">dif. ${fmtMoney(b.cierre.diferencia)}</span>` : ''}<small>Cerró ${esc(b.cierre.cerrado_nombre)} · ${esc(fmtFecha(b.cierre.cerrado_en))}</small></div>` : ''}
          <div class="bar-acciones">
            ${gestiona && b.estado === 'ABIERTO' && d.evento.estado !== 'FINALIZADO' ? `<a class="btn btn-sm btn-primary" href="#/asignar/${esc(b.id)}">Asignar inventario</a>` : ''}
            ${gestiona && b.estado === 'ABIERTO' && d.evento.estado !== 'FINALIZADO' && d.bares.filter(x => x.estado === 'ABIERTO').length > 1 ? `<button class="btn btn-sm" data-enviar="${esc(b.id)}">Enviar a otro bar</button>` : ''}
            <button class="btn btn-sm" data-entregado="${esc(b.id)}" data-nombre="${esc(b.nombre)}">Lo entregado</button>
            ${b.estado === 'CERRADO'
              ? `<a class="btn btn-sm" href="#/cierre/${esc(b.id)}">Ver cierre</a>`
              : gestiona ? `<a class="btn btn-sm" href="#/cierre/${esc(b.id)}">Cerrar bar</a>` : ''}
          </div>
        </div>`).join('') || '<p class="muted">Este evento no tiene bares.</p>';
    } catch (e) {
      $('#bares').innerHTML = `<div class="tabla-vacia">${esc(e.message)}</div>`;
    }
  }
  $('#cajas')?.addEventListener('click', () => formCantidad(ev.id, bares.length, cargarBares));
  $('#bares').addEventListener('click', e => {
    const c = e.target.closest('[data-copiar]');
    const x = e.target.closest('[data-borrar]');
    const en = e.target.closest('[data-enviar]');
    if (en) conBoton(en, () => enviarEntreBares(bares.find(b => b.id === en.dataset.enviar), cargarTransferencias));
    if (x) return eliminarBar(bares.find(b => b.id === x.dataset.borrar), cargarBares);
    if (c) return copiarCodigo(bares.find(x => x.id === c.dataset.copiar), ev.nombre);
    const b = e.target.closest('[data-entregado]');
    if (b) verEntregado(b.dataset.entregado, `Lo entregado – ${b.dataset.nombre}`);
  });

  cargarSolicitudes();
  cargarBares();
  cargarTransferencias();
  cargarRegalias();
  return {
    refresh: c => {
      if (c.includes(ev.id) || c.includes('global')) cargarSolicitudes();
      if (c.includes(ev.id)) { cargarTransferencias(); cargarRegalias(); }
      if (c.includes(ev.id) || c.includes('permisos')) { cargarBares(); jor.recargar(); }
    },
    salir: () => tituloContador(0)
  };
}
