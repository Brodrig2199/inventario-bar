/**
 * JORNADAS (día / noche) DENTRO DE UN EVENTO
 * Un evento de varios días tiene varias jornadas. Siempre hay una jornada ACTUAL (Eventos.jornada_actual_id).
 * Todo lo que pasa en un bar (asignación, reposición, retiro, solicitudes, cierre) queda marcado con la jornada actual.
 * "Lo entregado", las solicitudes y el estado del bar (ABIERTO/CERRADO) se refieren SIEMPRE a la jornada actual.
 * Para pasar a la siguiente jornada, todos los bares con inventario deben estar cerrados:
 * entonces la jornada se cierra y los bares vuelven a ABIERTO, vacíos, para la nueva jornada.
 * Eventos creados antes de esta etapa: se migran solos a "Jornada 1" (sus registros quedan en esa jornada).
 */

const TURNOS = { DIA: 'Día', NOCHE: 'Noche', '': '' };

/** Número del último movimiento registrado (MOV-0123 → 123). */
function seqMov_() {
  return Number(PropertiesService.getScriptProperties().getProperty('seq:MOV') || 0);
}
function numMov_(id) { return Number(String(id || '').replace(/^\D+-/, '')) || 0; }

function nombreJornada_(fecha, turno) {
  const dias = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
  const d = new Date(String(fecha) + 'T12:00:00');
  const base = isNaN(d.getTime()) ? String(fecha) : dias[d.getDay()] + ' ' + String(fecha).slice(8, 10) + '/' + String(fecha).slice(5, 7);
  return base + (turno ? ' ' + TURNOS[turno].toLowerCase() : '');
}

function jornadaPublica_(j) {
  const o = limpio_(j);
  o.turno_nombre = TURNOS[j.turno] || '';
  return o;
}

/**
 * Devuelve el id de la jornada actual del evento. Si el evento no tiene (creado antes de la etapa 8),
 * crea "Jornada 1" y le asigna los registros existentes del evento.
 */
function jornadaActualId_(ev) {
  if (ev.jornada_actual_id) return ev.jornada_actual_id;
  return withLock_(function () {
    const fresco = Db.byId('Eventos', ev.id);
    if (fresco.jornada_actual_id) { ev.jornada_actual_id = fresco.jornada_actual_id; return fresco.jornada_actual_id; }
    const j = crearJornada_(fresco, { nombre: 'Jornada 1', fecha: fresco.fecha, turno: '' }, null, 'ABIERTA');
    // La jornada migrada empieza justo antes del primer movimiento del evento
    const primeros = Db.all('Movimientos').filter(function (m) { return m.evento_id === fresco.id; }).map(function (m) { return numMov_(m.id); });
    if (primeros.length) Db.update('Jornadas', j, { mov_desde: Math.min.apply(null, primeros) - 1 });
    ['Movimientos', 'Solicitudes', 'Cierres', 'CierreConsumos'].forEach(function (hoja) {
      Db.all(hoja).forEach(function (r) {
        if (r.evento_id === fresco.id && !r.jornada_id) Db.update(hoja, r, { jornada_id: j.id });
      });
    });
    Db.update('Eventos', fresco, { jornada_actual_id: j.id });
    ev.jornada_actual_id = j.id;
    return j.id;
  });
}

function crearJornada_(ev, datos, ctx, estado) {
  const orden = Db.all('Jornadas').filter(function (x) { return x.evento_id === ev.id; }).length + 1;
  const fecha = datos.fecha ? fechaValida_(datos.fecha) : ev.fecha;
  const turno = String(datos.turno || '').toUpperCase();
  if (!(turno in TURNOS)) throw new AppError('Turno no válido (Día, Noche o vacío).', 'VALIDATION');
  const nombre = String(datos.nombre || '').trim().slice(0, 60) || nombreJornada_(fecha, turno);
  return Db.insert('Jornadas', {
    id: nextId_('J'), evento_id: ev.id, nombre: nombre, fecha: fecha, turno: turno, orden: orden, estado: estado || 'ABIERTA',
    abierta_por: ctx ? ctx.email : 'sistema', abierta_en: nowStr_(), cerrada_por: '', cerrada_en: '',
    mov_desde: seqMov_(), mov_hasta: ''
  });
}

/** Jornada actual (registro) de un evento por id. */
function jornadaActual_(eventoId) {
  const ev = Db.byId('Eventos', eventoId);
  if (!ev) throw new AppError('Evento no encontrado.', 'NOT_FOUND');
  return Db.byId('Jornadas', jornadaActualId_(ev));
}

/** Lista de jornadas de un evento (más antigua primero). Admin del evento. data: { evento_id } */
function actionJornadasList_(ctx, d) {
  requireAdminEvento_(ctx, d.evento_id);
  const ev = Db.byId('Eventos', d.evento_id);
  const actual = jornadaActualId_(ev);
  return Db.all('Jornadas')
    .filter(function (j) { return j.evento_id === ev.id; })
    .sort(function (a, b) { return Number(a.orden) - Number(b.orden); })
    .map(function (j) {
      const o = jornadaPublica_(j);
      const c = inicioJornada_(ev, j);
      o.actual = j.id === actual;
      o.inicio_en = c ? c.en : '';
      o.inicio_nombre = c ? c.nombre : '';
      if (o.actual) o.con_entregas = jornadaConEntregas_(j);
      return o;
    });
}

/** Renombrar / cambiar fecha o turno de una jornada. Admin general. data: { id, nombre, fecha, turno } */
function actionJornadasSave_(ctx, d) {
  requireAdmin_(ctx);
  return withLock_(function () {
    const j = Db.byId('Jornadas', d.id);
    if (!j) throw new AppError('Jornada no encontrada.', 'NOT_FOUND');
    const turno = String(d.turno === undefined ? j.turno : d.turno).toUpperCase();
    if (!(turno in TURNOS)) throw new AppError('Turno no válido.', 'VALIDATION');
    const fecha = d.fecha ? fechaValida_(d.fecha) : j.fecha;
    const nombre = String(d.nombre || '').trim().slice(0, 60) || nombreJornada_(fecha, turno);
    Db.update('Jornadas', j, { nombre: nombre, fecha: fecha, turno: turno });
    bitacora_(ctx, 'JORNADA_EDITADA', 'Jornadas', j.id, { nombre: nombre, fecha: fecha, turno: turno });
    bumpPermisos_();
    bumpVersion_(j.evento_id);
    return jornadaPublica_(j);
  });
}

/**
 * Cierra la jornada actual y abre la siguiente. Admin del evento.
 * Requisitos: ningún bar con inventario sin cerrar y ninguna solicitud pendiente.
 * data: { evento_id, nombre?, fecha?, turno? }  (si no viene nombre, se arma con la fecha y el turno)
 */
function actionJornadasAvanzar_(ctx, d) {
  requireAdminEvento_(ctx, d.evento_id);
  return withLock_(function () {
    const ev = Db.byId('Eventos', d.evento_id);
    if (!ev || ev.estado === 'FINALIZADO') throw new AppError('El evento está finalizado.', 'VALIDATION');
    const actual = Db.byId('Jornadas', jornadaActualId_(ev));
    const bares = Db.all('Bares').filter(function (b) { return b.evento_id === ev.id; });
    const abiertos = bares.filter(function (b) {
      if (b.estado === 'CERRADO') return false;
      const ent = entregadoBar_(b.id);
      return Object.keys(ent).some(function (pid) { return ent[pid].total > 0; });
    });
    if (abiertos.length) {
      throw new AppError('Primero cierre: ' + abiertos.map(function (b) { return b.nombre; }).join(', ') + ' (tienen inventario de ' + actual.nombre + ').', 'VALIDATION');
    }
    const pend = Db.all('Solicitudes').filter(function (s) { return s.evento_id === ev.id && s.estado === 'PENDIENTE'; }).length;
    if (pend) throw new AppError('Hay ' + pend + ' solicitud(es) pendiente(s). Despáchelas o rechácelas primero.', 'VALIDATION');

    sinTransferenciasPendientes_(ev.id);
    sinEnviosEnCamino_(ev.id);

    const now = nowStr_();
    Db.update('Jornadas', actual, { estado: 'CERRADA', cerrada_por: ctx.email, cerrada_en: now, mov_hasta: seqMov_() });
    const nueva = crearJornada_(ev, { nombre: d.nombre, fecha: d.fecha || actual.fecha, turno: d.turno === undefined ? '' : d.turno }, ctx, 'ABIERTA');
    Db.update('Eventos', ev, { jornada_actual_id: nueva.id });
    bares.forEach(function (b) {
      if (b.estado !== 'ABIERTO' || b.cierre_vigente_id) Db.update('Bares', b, { estado: 'ABIERTO', cierre_vigente_id: '' });
    });
    bitacora_(ctx, 'JORNADA_NUEVA', 'Eventos', ev.id, {
      cerrada: actual.nombre, abierta: nueva.nombre,
      texto: ctx.nombre + ' cerró la jornada ' + actual.nombre + ' y abrió ' + nueva.nombre + ' – ' + ev.nombre + ' – ' + now
    });
    bumpPermisos_();
    bumpVersion_(ev.id);
    return jornadaPublica_(nueva);
  });
}
