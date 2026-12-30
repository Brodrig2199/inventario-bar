// Eventos (admin general): lista, crear/editar, bares, personal y acceso a la asignación de inventario.
import { call } from '../api.js';
import { $, esc, render, toast, fmtFecha, badge, modal, isModalOpen, confirmar, conBoton } from '../ui.js';
import { verEntregado } from './entregado.js';
import { tarjetaJornadas } from './jornadas.js';

const TIPOS_ACT = ['Boda', 'Quinceañero', 'Corporativo', 'Cumpleaños', 'Festival', 'Concierto', 'Graduación'];
const hoy = () => new Date().toLocaleDateString('en-CA');

/* ======================= Lista ======================= */
export function vistaEventos() {
  document.getElementById('ctx-label').textContent = 'Eventos';
  const v = { eventos: [], finalizados: false };
  render(`
    <section class="page">
      <a class="back-link" href="#/admin">‹ Administración</a>
      <div class="page-head">
        <h1>Eventos</h1>
        <button class="btn btn-primary" id="nuevo">+ Nuevo evento</button>
      </div>
      <div class="toolbar"><label class="switch"><input type="checkbox" id="fin"><span>Ver finalizados</span></label></div>
      <div id="lista" class="list"><div class="tabla-vacia">Cargando…</div></div>
    </section>`);

  async function cargar() {
    try {
      v.eventos = await call('eventos.list', { incluirFinalizados: v.finalizados });
      $('#lista').innerHTML = v.eventos.length ? v.eventos.map(e => `
        <a class="list-item" href="#/eventos/${esc(e.id)}">
          <div>
            <strong>${esc(e.nombre)}</strong>
            <small>${esc(e.tipo_actividad || 'Evento')} · ${fmtFecha(e.fecha)}${e.lugar ? ' · ' + esc(e.lugar) : ''}</small>
            <small>${e.n_bares} bar(es)${e.n_bares_cerrados ? ` (${e.n_bares_cerrados} cerrados)` : ''} · ${e.n_admins} admin(s) · ${e.n_cajeras} cajera(s)</small>
          </div>
          ${badge(e.estado)}
        </a>`).join('') : '<div class="tabla-vacia">No hay eventos. Cree el primero.</div>';
    } catch (e) { $('#lista').innerHTML = `<div class="tabla-vacia">${esc(e.message)}</div>`; }
  }

  $('#fin').addEventListener('change', e => { v.finalizados = e.target.checked; cargar(); });
  $('#nuevo').addEventListener('click', () => formEvento(null, ev => { location.hash = `#/eventos/${ev.id}`; }));
  cargar();
  return { refresh: c => { if (!isModalOpen() && c.some(k => k === 'global')) cargar(); } };
}

function formEvento(ev, alGuardar) {
  const nuevo = !ev;
  ev = ev || { fecha: hoy() };
  modal({
    titulo: nuevo ? 'Nuevo evento' : 'Editar evento',
    html: `
      <label class="field"><span>Nombre</span><input name="nombre" required maxlength="80" value="${esc(ev.nombre || '')}" placeholder="Ej. Boda Pérez"></label>
      <div class="row2">
        <label class="field"><span>Tipo de actividad</span><input name="tipo_actividad" list="tipos-act" maxlength="40" value="${esc(ev.tipo_actividad || '')}">
          <datalist id="tipos-act">${TIPOS_ACT.map(t => `<option value="${esc(t)}">`).join('')}</datalist></label>
        <label class="field"><span>Fecha</span><input name="fecha" type="date" required value="${esc(ev.fecha || '')}"></label>
      </div>
      <label class="field"><span>Lugar</span><input name="lugar" maxlength="80" value="${esc(ev.lugar || '')}"></label>
      ${nuevo ? `<div class="row2">
        <label class="field"><span>Cantidad de bares</span><input name="n_bares" type="number" min="0" max="30" step="1" value="3" inputmode="numeric">
          <small>Se crean como "Bar 1", "Bar 2"… Luego puede renombrarlos, agregar o quitar.</small></label>
        <label class="field"><span>Turno de la primera jornada</span><select name="turno"><option value="">Sin turno (evento de una jornada)</option><option value="DIA">Día</option><option value="NOCHE">Noche</option></select>
          <small>En eventos de varios días, cada jornada (día/noche) se cierra por separado.</small></label>
      </div>` : ''}`,
    submit: nuevo ? 'Crear evento' : 'Guardar',
    async onSubmit(d) {
      const r = await call('eventos.save', { ...d, id: ev.id });
      toast(nuevo ? 'Evento creado' : 'Evento actualizado', 'ok');
      alGuardar(r);
    }
  });
}

/* ======================= Detalle ======================= */
export function vistaEventoAdmin(state, eventoId) {
  document.getElementById('ctx-label').textContent = 'Evento';
  let data = null;
  render(`<section class="page" id="pg"><a class="back-link" href="#/eventos">‹ Eventos</a><div class="tabla-vacia">Cargando…</div></section>`);

  async function cargar() {
    try {
      data = await call('eventos.get', { id: eventoId });
      pintar();
    } catch (e) {
      $('#pg').innerHTML = `<a class="back-link" href="#/eventos">‹ Eventos</a><div class="card narrow"><p class="alert alert-err">${esc(e.message)}</p></div>`;
    }
  }

  const persona = a => `
    <span class="persona">
      <span><strong>${esc(a.nombre || a.email)}</strong>${a.nombre ? `<small>${esc(a.email)}</small>` : '<small>aún no ha iniciado sesión</small>'}</span>
      ${!fin() ? `<button class="x" data-quitar="${esc(a.id)}" data-email="${esc(a.email)}" title="Quitar" aria-label="Quitar ${esc(a.email)}">×</button>` : ''}
    </span>`;
  const fin = () => data.evento.estado === 'FINALIZADO';
  const formEmail = (rol, barId = '') => fin() ? '' : `
    <form class="add-email" data-rol="${rol}" data-bar="${esc(barId)}">
      <input type="email" name="email" list="usuarios-dl" placeholder="correo@gmail.com" required aria-label="Correo">
      <button class="btn btn-sm" type="submit">Agregar</button>
    </form>`;

  function pintar() {
    const ev = data.evento;
    document.getElementById('ctx-label').textContent = ev.nombre;
    $('#pg').innerHTML = `
      <a class="back-link" href="#/eventos">‹ Eventos</a>
      <div class="page-head">
        <div>
          <h1>${esc(ev.nombre)} ${badge(ev.estado)}</h1>
          <p class="muted">${esc(ev.tipo_actividad || 'Evento')} · ${fmtFecha(ev.fecha, { conAnio: true })}${ev.lugar ? ' · ' + esc(ev.lugar) : ''}</p>
        </div>
        <div class="toolbar" style="margin:0">
          ${fin() ? '' : `<a class="btn btn-primary" href="#/evento/${esc(ev.id)}">Panel de solicitudes</a>`}
          <a class="btn" href="#/precios/${esc(ev.id)}">Precios</a>
          <a class="btn" href="#/informes?ev=${esc(ev.id)}">Informes</a>
          <button class="btn" id="editar">Editar</button>
          <select id="estado" aria-label="Estado del evento" style="width:auto">
            ${['PLANIFICADO', 'ACTIVO', 'FINALIZADO'].map(s => `<option value="${s}" ${s === ev.estado ? 'selected' : ''}>${s[0] + s.slice(1).toLowerCase()}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="card jornada-card" id="jornadas"></div>
      <datalist id="usuarios-dl">${(data.usuarios || []).map(u => `<option value="${esc(u.email)}">${esc(u.nombre)}</option>`).join('')}</datalist>

      <div class="card">
        <h2>Administradores del evento</h2>
        <p class="muted" style="margin-top:-.5rem">Aprueban solicitudes y hacen los cierres de este evento.</p>
        <div class="personas">${data.admins.map(persona).join('') || '<span class="muted">Nadie asignado.</span>'}</div>
        ${formEmail('ADMIN_EVENTO')}
      </div>

      <h2>Bares ${fin() ? '' : '<button class="btn btn-sm btn-primary" id="cajas">+ Agregar cajas</button> <button class="btn btn-sm" id="nuevo-bar">Bar con otro nombre</button>'}</h2>
      <div class="grid-bares grid-bares-lg">
        ${data.bares.map(b => `
          <div class="bar-card">
            <div class="bar-card-head">
              <strong>${esc(b.nombre)}${b.zona ? ` <small class="zona">${esc(b.zona)}</small>` : ''}</strong>
              <span>${badge(b.estado)}
                ${fin() ? '' : `<button class="icon-btn" data-renombrar="${esc(b.id)}" title="Editar nombre y zona" aria-label="Editar ${esc(b.nombre)}">✎</button>
                <button class="icon-btn" data-borrar="${esc(b.id)}" title="Eliminar" aria-label="Eliminar ${esc(b.nombre)}">🗑</button>`}</span>
            </div>
            ${b.codigo === undefined || fin() ? '' : `
            <small class="muted">Código para entrar</small>
            <div class="codigo-bar">${b.codigo
              ? `<strong class="codigo">${esc(b.codigo)}</strong>
                <button class="btn btn-sm" data-copiar="${esc(b.id)}">Copiar</button>
                <button class="btn btn-sm" data-codigo="${esc(b.id)}">Cambiar</button>
                <button class="btn-link" data-sincodigo="${esc(b.id)}">Quitar</button>`
              : `<span class="muted">Sin código.</span><button class="btn btn-sm" data-codigo="${esc(b.id)}">Poner código</button>`}</div>`}
            <small class="muted">Cajeras con correo (opcional)</small>
            <div class="personas">${b.cajeras.map(persona).join('') || '<span class="muted">Ninguna.</span>'}</div>
            ${formEmail('CAJERA', b.id)}
            <div class="bar-acciones">
              ${b.estado === 'ABIERTO' && !fin() ? `<a class="btn btn-sm btn-primary" href="#/asignar/${esc(b.id)}">Asignar inventario</a>` : ''}
              <button class="btn btn-sm" data-entregado="${esc(b.id)}" data-nombre="${esc(b.nombre)}">Lo entregado</button>
              <a class="btn btn-sm" href="#/cierre/${esc(b.id)}">${b.estado === 'CERRADO' ? 'Ver cierre' : 'Cierre'}</a>
            </div>
          </div>`).join('') || '<p class="muted">Este evento no tiene bares.</p>'}
      </div>`;
    tarjetaJornadas($('#jornadas'), { eventoId, puedeEditar: true, finalizado: fin(), alCambiar: cargar });
  }

  // Delegación de eventos sobre la página
  const pg = $('#pg');
  pg.addEventListener('submit', async e => {
    const f = e.target.closest('.add-email');
    if (!f) return;
    e.preventDefault();
    const btn = f.querySelector('button');
    await conBoton(btn, async () => {
      try {
        await call('asignaciones.add', { evento_id: eventoId, bar_id: f.dataset.bar, rol: f.dataset.rol, email: f.email.value });
        toast(`${f.email.value} asignado`, 'ok');
        await cargar();
      } catch (err) { toast(err.message, 'err', 5000); }
    });
  });
  pg.addEventListener('click', async e => {
    const t = e.target.closest('button');
    if (!t || !data) return;
    if (t.id === 'editar') return formEvento(data.evento, cargar);
    const zonas = [...new Set(data.bares.map(b => b.zona).filter(Boolean))];
    if (t.id === 'cajas') return formCantidad(eventoId, data.bares.length, cargar);
    if (t.id === 'nuevo-bar') return formBar({ evento_id: eventoId }, zonas, cargar);
    if (t.dataset.renombrar) return formBar(data.bares.find(b => b.id === t.dataset.renombrar), zonas, cargar);
    if (t.dataset.entregado) return verEntregado(t.dataset.entregado, `Lo entregado – ${t.dataset.nombre}`);
    if (t.dataset.copiar) {
      return copiarCodigo(data.bares.find(x => x.id === t.dataset.copiar), data.evento.nombre);
    }
    if (t.dataset.codigo) return formCodigo(data.bares.find(x => x.id === t.dataset.codigo), cargar);
    if (t.dataset.sincodigo) {
      const b = data.bares.find(x => x.id === t.dataset.sincodigo);
      if (!(await confirmar('Quitar código', `Quien haya entrado a ${b.nombre} con código saldrá de inmediato y no podrá volver a entrar así.`, { submit: 'Quitar', peligro: true }))) return;
      try { await call('bares.codigo', { bar_id: b.id, quitar: true }); toast('Código quitado', 'ok'); cargar(); } catch (err) { toast(err.message, 'err', 6000); }
      return;
    }
    if (t.dataset.borrar) return eliminarBar(data.bares.find(x => x.id === t.dataset.borrar), cargar);
    if (t.dataset.quitar) {
      if (!(await confirmar('Quitar acceso', `${t.dataset.email} dejará de ver este evento/bar de inmediato.`, { submit: 'Quitar', peligro: true }))) return;
      try { await call('asignaciones.remove', { id: t.dataset.quitar }); toast('Acceso retirado', 'ok'); cargar(); } catch (err) { toast(err.message, 'err'); }
    }
  });
  pg.addEventListener('change', async e => {
    if (e.target.id !== 'estado') return;
    const nuevo = e.target.value;
    const msg = nuevo === 'FINALIZADO'
      ? 'El personal dejará de ver este evento. Solo se puede si todos los bares con inventario están cerrados.'
      : `El evento pasará a ${nuevo.toLowerCase()}.`;
    if (!(await confirmar('Cambiar estado', msg))) { e.target.value = data.evento.estado; return; }
    try { await call('eventos.estado', { id: eventoId, estado: nuevo }); toast('Estado actualizado', 'ok'); cargar(); } catch (err) {
      toast(err.message, 'err', 6000);
      e.target.value = data.evento.estado;
    }
  });

  cargar();
  return { conservar: true, refresh: c => { if (!isModalOpen() && !document.activeElement?.matches('input') && c.some(k => k === eventoId || k === 'permisos')) cargar(); } };
}

/** Cuántas cajas (bares) va a haber en total: crea las que falten y muestra el código de cada una. */
export function formCantidad(eventoId, actuales, alGuardar) {
  modal({
    titulo: 'Cantidad de cajas',
    html: `
      <label class="field"><span>¿Cuántas cajas va a haber en total?</span>
        <input name="total" type="number" min="1" max="30" step="1" inputmode="numeric" required value="${Math.min(30, actuales + 1)}">
        <small>${actuales ? `Ahora hay ${actuales}. Se crean solo las que faltan.` : 'Todavía no hay ninguna.'}</small></label>
      <p class="muted">Cada caja es un bar con su propio código para entrar: Bar 1, Bar 2, Bar 3…</p>`,
    submit: 'Agregar cajas',
    async onSubmit(d) {
      const r = await call('bares.cantidad', { evento_id: eventoId, total: d.total });
      alGuardar();
      if (!r.agregados.length) return toast(`El evento ya tiene ${r.total} cajas.`, 'info');
      modal({
        titulo: `${r.agregados.length} caja(s) agregada(s)`, cancelar: 'Listo',
        html: `<p>Quien atiende abre el sitio, escribe su nombre y este código:</p>
          <ul class="resumen-lista">${r.agregados.map(b => `<li><span>${esc(b.nombre)}</span><strong class="codigo">${esc(b.codigo)}</strong></li>`).join('')}</ul>`
      });
    }
  });
}

/** Elimina una caja que nunca se usó. */
export async function eliminarBar(bar, alTerminar) {
  if (!(await confirmar('Eliminar bar', `¿Eliminar ${bar.nombre}? Su código dejará de servir. Solo es posible si nunca recibió inventario ni hizo pedidos.`, { submit: 'Eliminar', peligro: true }))) return;
  try { await call('bares.delete', { id: bar.id }); toast(`${bar.nombre} eliminado`, 'ok'); alTerminar(); } catch (err) { toast(err.message, 'err', 5000); }
}

/** Copia el enlace del sitio y el código de un bar, listo para enviar. */
export async function copiarCodigo(bar, evento) {
  const texto = `${bar.nombre} – ${evento}\nEntrar en: ${location.origin}${location.pathname}\nCódigo: ${bar.codigo}`;
  try { await navigator.clipboard.writeText(texto); toast('Copiado: enlace y código del bar', 'ok'); } catch { toast(`Código de ${bar.nombre}: ${bar.codigo}`, 'info', 8000); }
}

function formCodigo(bar, alGuardar) {
  modal({
    titulo: `Código de ${bar.nombre}`,
    html: `
      <label class="field"><span>Código nuevo</span><input name="codigo" maxlength="16" autocomplete="off" placeholder="Vacío = uno al azar">
        <small>De 3 a 12 letras o números. Uno fácil como BAR 1 sirve para probar; para un evento real conviene uno al azar.</small></label>
      ${bar.codigo ? '<p class="muted">Quien haya entrado con el código actual saldrá y necesitará el nuevo.</p>' : ''}`,
    async onSubmit(d) {
      const r = await call('bares.codigo', { bar_id: bar.id, codigo: d.codigo });
      toast(`Código de ${bar.nombre}: ${r.codigo}`, 'ok', 6000);
      alGuardar();
    }
  });
}

function formBar(bar, zonas, alGuardar) {
  modal({
    titulo: bar.id ? `Editar ${bar.nombre}` : 'Agregar bar',
    html: `
      <label class="field"><span>Nombre del bar</span><input name="nombre" required maxlength="40" value="${esc(bar.nombre || '')}" placeholder="Ej. Bar 1 Arriba, Bar VIP"></label>
      <label class="field"><span>Zona (opcional)</span><input name="zona" maxlength="40" list="zonas-dl" value="${esc(bar.zona || '')}" placeholder="Ej. Arriba, Lounge, Afuera">
        <datalist id="zonas-dl">${zonas.map(z => `<option value="${esc(z)}">`).join('')}</datalist>
        <small>Agrupa bares en los reportes (venta por zona).</small></label>`,
    submit: bar.id ? 'Guardar' : 'Agregar',
    async onSubmit(d) {
      await call('bares.save', { id: bar.id, evento_id: bar.evento_id, nombre: d.nombre, zona: d.zona });
      toast('Bar guardado', 'ok');
      alGuardar();
    }
  });
}
