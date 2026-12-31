/**
 * EVENTOS, BARES, PERSONAL (asignaciones) Y ADMINISTRADORES GENERALES
 * Todo lo de esta hoja lo gestiona solo el administrador general (el dueño).
 * El admin de evento puede CONSULTAR su evento.
 */

const ESTADOS_EVENTO = ['PLANIFICADO', 'ACTIVO', 'FINALIZADO'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function emailValido_(e) {
  const x = normEmail_(e);
  if (!EMAIL_RE.test(x)) throw new AppError('Correo no válido: ' + (e || '(vacío)'), 'VALIDATION');
  return x;
}

function fechaValida_(f) {
  const s = String(f || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || isNaN(new Date(s + 'T12:00:00').getTime())) {
    throw new AppError('Fecha no válida (use el selector de fecha).', 'VALIDATION');
  }
  return s;
}

function nombresUsuarios_() {
  const m = {};
  Db.all('Usuarios').forEach(function (u) { m[normEmail_(u.email)] = u.nombre; });
  return m;
}

function cambioPermisos_(eventoId) {
  bumpPermisos_();
  bumpVersion_(eventoId || null);
}

/* ---------------- Eventos ---------------- */

function actionEventosList_(ctx, d) {
  requireAdmin_(ctx);
  const bares = Db.all('Bares');
  const asigs = Db.all('Asignaciones').filter(function (a) { return isTrue_(a.activo); });
  return Db.all('Eventos')
    .filter(function (e) { return d.incluirFinalizados || e.estado !== 'FINALIZADO'; })
    .map(function (e) {
      const o = limpio_(e);
      const bs = bares.filter(function (b) { return b.evento_id === e.id; });
      o.n_bares = bs.length;
      o.n_bares_cerrados = bs.filter(function (b) { return b.estado === 'CERRADO'; }).length;
      o.n_admins = asigs.filter(function (a) { return a.evento_id === e.id && a.rol === 'ADMIN_EVENTO'; }).length;
      o.n_cajeras = asigs.filter(function (a) { return a.evento_id === e.id && a.rol === 'CAJERA'; }).length;
      return o;
    })
    .sort(function (a, b) { return String(b.fecha).localeCompare(String(a.fecha)); });
}

/** Detalle de un evento: bares con sus cajeras, admins del evento. Admin general o admin de ese evento. */
function actionEventosGet_(ctx, d) {
  const ev = Db.byId('Eventos', d.id);
  if (!ev) throw new AppError('Evento no encontrado.', 'NOT_FOUND');
  requireAdminEvento_(ctx, ev.id);
  const nombres = nombresUsuarios_();
  const asigs = Db.all('Asignaciones')
    .filter(function (a) { return a.evento_id === ev.id && isTrue_(a.activo); })
    .map(function (a) {
      const o = limpio_(a);
      o.nombre = nombres[normEmail_(a.email)] || '';
      return o;
    });
  const pendientes = {};
  Db.all('Solicitudes').forEach(function (s) {
    if (s.evento_id === ev.id && s.estado === 'PENDIENTE') pendientes[s.bar_id] = (pendientes[s.bar_id] || 0) + 1;
  });
  const usados = baresUsados_();
  const bares = Db.all('Bares')
    .filter(function (b) { return b.evento_id === ev.id; })
    .sort(function (a, b) { return Number(a.orden || 0) - Number(b.orden || 0); })
    .map(function (b) {
      const o = limpio_(b);
      o.cajeras = asigs.filter(function (a) { return a.rol === 'CAJERA' && a.bar_id === b.id; });
      o.solicitudes_pendientes = pendientes[b.id] || 0;
      o.tiene_codigo = !!codigoDe_(b);
      o.usado = !!usados[b.id];
      const c = b.cierre_vigente_id ? Db.byId('Cierres', b.cierre_vigente_id) : null;
      o.cierre = c ? { id: c.id, total_venta: Number(c.total_venta || 0), diferencia: c.diferencia === '' ? null : Number(c.diferencia),
        cerrado_nombre: c.cerrado_nombre, cerrado_en: c.cerrado_en } : null;
      return o;
    });
  // El código abre el bar y deja pedir, transferir y cerrar: quien solo consulta no lo recibe. Cambiarlo es solo del general
  const gestiona = gestionaEvento_(ctx, ev.id);
  bares.forEach(function (o) { if (gestiona) o.codigo = codigoDe_(Db.byId('Bares', o.id)); else delete o.codigo; });
  const jActual = Db.byId('Jornadas', jornadaActualId_(ev));
  const out = {
    evento: limpio_(ev),
    jornada: jActual ? jornadaPublica_(jActual) : null,
    n_jornadas: Db.all('Jornadas').filter(function (j) { return j.evento_id === ev.id; }).length,
    bares: bares,
    admins: asigs.filter(function (a) { return a.rol === 'ADMIN_EVENTO'; }),
    puedeEditar: ctx.esAdmin
  };
  // Sugerencias de correos para asignar (solo admin general).
  if (ctx.esAdmin) {
    out.usuarios = Db.all('Usuarios').map(function (u) { return { email: u.email, nombre: u.nombre }; });
  }
  return out;
}

/** Crear o editar. data: { id?, nombre, tipo_actividad, fecha, lugar, n_bares? (solo al crear) } */
function actionEventosSave_(ctx, d) {
  requireAdmin_(ctx);
  return withLock_(function () {
    const nombre = String(d.nombre || '').trim();
    if (!nombre) throw new AppError('El nombre del evento es obligatorio.', 'VALIDATION');
    const rec = {
      nombre: nombre,
      tipo_actividad: String(d.tipo_actividad || '').trim(),
      fecha: fechaValida_(d.fecha),
      lugar: String(d.lugar || '').trim()
    };
    let ev;
    if (d.id) {
      ev = Db.byId('Eventos', d.id);
      if (!ev) throw new AppError('Evento no encontrado.', 'NOT_FOUND');
      Db.update('Eventos', ev, rec);
      bitacora_(ctx, 'EVENTO_EDITADO', 'Eventos', ev.id, rec);
    } else {
      const nBares = d.n_bares === undefined || d.n_bares === '' ? 0 : num_(d.n_bares, 'Cantidad de bares', { min: 0, int: true });
      if (nBares > 30) throw new AppError('Máximo 30 bares por evento.', 'VALIDATION');
      rec.id = nextId_('EV');
      rec.estado = 'PLANIFICADO';
      rec.creado_por = ctx.email;
      rec.creado_en = nowStr_();
      ev = Db.insert('Eventos', rec);
      const j1 = crearJornada_(ev, { nombre: d.primera_jornada || '', fecha: rec.fecha, turno: d.turno || '' }, ctx, 'ABIERTA');
      Db.update('Eventos', ev, { jornada_actual_id: j1.id });
      const bares = [];
      for (let i = 1; i <= nBares; i++) {
        bares.push({ id: nextId_('BAR'), evento_id: ev.id, nombre: 'Bar ' + i, orden: i, estado: 'ABIERTO', cierre_vigente_id: '', codigo: codigoInicial_('Bar ' + i) });
      }
      Db.insertMany('Bares', bares);
      bitacora_(ctx, 'EVENTO_CREADO', 'Eventos', ev.id, { evento: rec, bares: nBares });
    }
    cambioPermisos_(ev.id);
    return limpio_(ev);
  });
}

/** Cambia el estado. No se puede finalizar con bares abiertos que tengan inventario entregado. */
function actionEventosEstado_(ctx, d) {
  requireAdmin_(ctx);
  return withLock_(function () {
    const ev = Db.byId('Eventos', d.id);
    if (!ev) throw new AppError('Evento no encontrado.', 'NOT_FOUND');
    const estado = String(d.estado || '').toUpperCase();
    if (ESTADOS_EVENTO.indexOf(estado) === -1) throw new AppError('Estado no válido.', 'VALIDATION');
    if (estado === ev.estado) return limpio_(ev);
    if (estado === 'FINALIZADO') {
      sinTransferenciasPendientes_(ev.id);
      sinEnviosEnCamino_(ev.id);
      const pendientes = Db.all('Bares').filter(function (b) {
        if (b.evento_id !== ev.id || b.estado === 'CERRADO') return false;
        const ent = entregadoBar_(b.id);
        return Object.keys(ent).some(function (pid) { return ent[pid].total > 0; });
      });
      if (pendientes.length) {
        throw new AppError('No se puede finalizar: ' + pendientes.map(function (b) { return b.nombre; }).join(', ') +
          ' tiene(n) inventario sin cerrar.', 'VALIDATION');
      }
    }
    const antes = ev.estado;
    if (antes === 'FINALIZADO') resolverCodigosRepetidos_(ev.id);
    if (estado === 'FINALIZADO') {
      const j = Db.byId('Jornadas', jornadaActualId_(ev));
      if (j && j.estado !== 'CERRADA') Db.update('Jornadas', j, { estado: 'CERRADA', cerrada_por: ctx.email, cerrada_en: nowStr_(), mov_hasta: seqMov_() });
    }
    Db.update('Eventos', ev, { estado: estado });
    bitacora_(ctx, 'EVENTO_ESTADO', 'Eventos', ev.id, { antes: antes, despues: estado });
    cambioPermisos_(ev.id);
    return limpio_(ev);
  });
}

/* ---------------- Bares ---------------- */

/** data: { id?, evento_id, nombre, zona? } (zona: agrupa bares en los reportes, ej. "Arriba", "Lounge") */
function actionBaresSave_(ctx, d) {
  requireAdmin_(ctx);
  return withLock_(function () {
    const nombre = String(d.nombre || '').trim();
    if (!nombre) throw new AppError('El nombre del bar es obligatorio.', 'VALIDATION');
    let bar = d.id ? Db.byId('Bares', d.id) : null;
    if (d.id && !bar) throw new AppError('Bar no encontrado.', 'NOT_FOUND');
    const eventoId = bar ? bar.evento_id : d.evento_id;
    const ev = Db.byId('Eventos', eventoId);
    if (!ev) throw new AppError('Evento no encontrado.', 'NOT_FOUND');
    if (ev.estado === 'FINALIZADO') throw new AppError('El evento está finalizado.', 'VALIDATION');
    const hermanos = Db.all('Bares').filter(function (b) { return b.evento_id === ev.id; });
    if (hermanos.some(function (b) { return b.nombre.toLowerCase() === nombre.toLowerCase() && (!bar || b.id !== bar.id); })) {
      throw new AppError('Ya hay un bar llamado "' + nombre + '" en este evento.', 'VALIDATION');
    }
    const zona = String(d.zona || '').trim().slice(0, 40);
    if (bar) {
      Db.update('Bares', bar, { nombre: nombre, zona: zona });
      bitacora_(ctx, 'BAR_EDITADO', 'Bares', bar.id, { nombre: nombre, zona: zona });
    } else {
      const orden = hermanos.reduce(function (m, b) { return Math.max(m, Number(b.orden || 0)); }, 0) + 1;
      bar = Db.insert('Bares', { id: nextId_('BAR'), evento_id: ev.id, nombre: nombre, orden: orden, estado: 'ABIERTO', cierre_vigente_id: '', zona: zona, codigo: codigoInicial_(nombre) });
      bitacora_(ctx, 'BAR_CREADO', 'Bares', bar.id, { evento: ev.id, nombre: nombre });
    }
    cambioPermisos_(ev.id);
    return limpio_(bar);
  });
}

/**
 * Cuántas cajas (bares) va a haber en total: crea las que falten como "Bar N", cada una con su código. Admin general o del evento.
 * No quita: para eso está bares.delete. data: { evento_id, total }
 */
function actionBaresCantidad_(ctx, d) {
  requireGestion_(ctx, d.evento_id);
  return withLock_(function () {
    const ev = Db.byId('Eventos', d.evento_id);
    if (!ev) throw new AppError('Evento no encontrado.', 'NOT_FOUND');
    if (ev.estado === 'FINALIZADO') throw new AppError('El evento está finalizado.', 'VALIDATION');
    const total = num_(d.total, 'Cantidad de cajas', { min: 1, int: true });
    if (total > 30) throw new AppError('Máximo 30 cajas por evento.', 'VALIDATION');
    const hermanos = Db.all('Bares').filter(function (b) { return b.evento_id === ev.id; });
    if (total < hermanos.length) throw new AppError('El evento ya tiene ' + hermanos.length + ' cajas. Para quitar una sin usar, toque 🗑 en su tarjeta.', 'VALIDATION');
    const nombres = {};
    hermanos.forEach(function (b) { nombres[normCodigo_(b.nombre)] = true; });
    let orden = hermanos.reduce(function (m, b) { return Math.max(m, Number(b.orden || 0)); }, 0);
    const nuevos = [];
    for (let n = 1; nuevos.length < total - hermanos.length; n++) {
      const nombre = 'Bar ' + n;
      if (nombres[normCodigo_(nombre)]) continue;
      nuevos.push({ id: nextId_('BAR'), evento_id: ev.id, nombre: nombre, orden: ++orden, estado: 'ABIERTO', cierre_vigente_id: '', zona: '', codigo: codigoInicial_(nombre) });
    }
    if (nuevos.length) {
      Db.insertMany('Bares', nuevos);
      bitacora_(ctx, 'BARES_AGREGADOS', 'Eventos', ev.id, { bares: nuevos.map(function (b) { return b.nombre; }), total: total });
      cambioPermisos_(ev.id);
    }
    return { agregados: nuevos.map(function (b) { return { nombre: b.nombre, codigo: b.codigo }; }), total: total };
  });
}

/** Bares con historial (inventario, pedidos, transferencias o regalías): { bar_id: true }. No se pueden eliminar. */
function baresUsados_() {
  const s = {};
  ['Movimientos', 'Solicitudes', 'Regalias'].forEach(function (h) { Db.all(h).forEach(function (r) { if (r.bar_id) s[r.bar_id] = true; }); });
  Db.all('Transferencias').forEach(function (t) { s[t.bar_origen_id] = true; s[t.bar_destino_id] = true; });
  return s;
}

/** Solo si el bar nunca se usó. Retira también a sus cajeras. Admin general o del evento. */
function actionBaresDelete_(ctx, d) {
  return withLock_(function () {
    const bar = Db.byId('Bares', d.id);
    if (!bar) throw new AppError('Bar no encontrado.', 'NOT_FOUND');
    requireGestion_(ctx, bar.evento_id);
    if (baresUsados_()[bar.id]) throw new AppError('No se puede eliminar: el bar ya tiene inventario o solicitudes registradas.', 'VALIDATION');
    const now = nowStr_();
    Db.all('Asignaciones').forEach(function (a) {
      if (a.bar_id === bar.id && isTrue_(a.activo)) Db.update('Asignaciones', a, { activo: false, retirado_por: ctx.email, retirado_en: now });
    });
    // Borrado físico de la fila (no tiene historial asociado).
    Db.sheet('Bares').deleteRow(bar._row);
    Db.flush();
    bitacora_(ctx, 'BAR_ELIMINADO', 'Bares', bar.id, { nombre: bar.nombre, evento: bar.evento_id });
    cambioPermisos_(bar.evento_id);
    return { ok: true };
  });
}

/* ---------------- Personal del evento ---------------- */

/** data: { evento_id, bar_id? (obligatorio para CAJERA), email, rol: 'ADMIN_EVENTO'|'CAJERA' } */
function actionAsignacionesAdd_(ctx, d) {
  requireAdmin_(ctx);
  return withLock_(function () {
    const ev = Db.byId('Eventos', d.evento_id);
    if (!ev) throw new AppError('Evento no encontrado.', 'NOT_FOUND');
    if (ev.estado === 'FINALIZADO') throw new AppError('El evento está finalizado.', 'VALIDATION');
    const rol = String(d.rol || '').toUpperCase();
    if (rol !== 'ADMIN_EVENTO' && rol !== 'CAJERA') throw new AppError('Rol no válido.', 'VALIDATION');
    const email = emailValido_(d.email);
    let barId = '';
    if (rol === 'CAJERA') {
      const bar = Db.byId('Bares', d.bar_id);
      if (!bar || bar.evento_id !== ev.id) throw new AppError('Seleccione un bar de este evento.', 'VALIDATION');
      barId = bar.id;
    }
    const dup = Db.all('Asignaciones').some(function (a) {
      return isTrue_(a.activo) && a.evento_id === ev.id && a.rol === rol && normEmail_(a.email) === email && String(a.bar_id || '') === barId;
    });
    if (dup) throw new AppError(email + ' ya tiene esa asignación.', 'VALIDATION');
    const a = Db.insert('Asignaciones', {
      id: nextId_('AS'), evento_id: ev.id, bar_id: barId, email: email, rol: rol, activo: true,
      asignado_por: ctx.email, asignado_en: nowStr_(), retirado_por: '', retirado_en: ''
    });
    bitacora_(ctx, 'ASIGNACION_PERSONAL', 'Asignaciones', a.id, { evento: ev.id, bar: barId, email: email, rol: rol });
    cambioPermisos_(ev.id);
    return limpio_(a);
  });
}

function actionAsignacionesRemove_(ctx, d) {
  requireAdmin_(ctx);
  return withLock_(function () {
    const a = Db.byId('Asignaciones', d.id);
    if (!a || !isTrue_(a.activo)) throw new AppError('La asignación ya no está activa.', 'VALIDATION');
    Db.update('Asignaciones', a, { activo: false, retirado_por: ctx.email, retirado_en: nowStr_() });
    bitacora_(ctx, 'RETIRO_PERSONAL', 'Asignaciones', a.id, { evento: a.evento_id, bar: a.bar_id, email: a.email, rol: a.rol });
    cambioPermisos_(a.evento_id);
    return { ok: true };
  });
}

/* ---------------- Administradores generales ---------------- */

function actionAdminsList_(ctx) {
  requireAdmin_(ctx);
  const nombres = nombresUsuarios_();
  return Db.all('Admins').map(function (a) {
    const o = limpio_(a);
    o.activo = isTrue_(a.activo);
    o.nombre = nombres[normEmail_(a.email)] || a.nombre || '';
    o.esYo = normEmail_(a.email) === ctx.email;
    return o;
  });
}

function actionAdminsAdd_(ctx, d) {
  requireAdmin_(ctx);
  return withLock_(function () {
    const email = emailValido_(d.email);
    const ex = Db.all('Admins').find(function (a) { return normEmail_(a.email) === email; });
    if (ex && isTrue_(ex.activo)) throw new AppError(email + ' ya es administrador.', 'VALIDATION');
    if (ex) Db.update('Admins', ex, { activo: true, agregado_por: ctx.email, fecha: nowStr_() });
    else Db.insert('Admins', { email: email, nombre: String(d.nombre || '').trim(), activo: true, agregado_por: ctx.email, fecha: nowStr_() });
    bitacora_(ctx, 'ADMIN_AGREGADO', 'Admins', email, null);
    cambioPermisos_(null);
    return { ok: true };
  });
}

function actionAdminsRemove_(ctx, d) {
  requireAdmin_(ctx);
  return withLock_(function () {
    const email = normEmail_(d.email);
    const a = Db.all('Admins').find(function (x) { return normEmail_(x.email) === email && isTrue_(x.activo); });
    if (!a) throw new AppError('Ese correo no es administrador activo.', 'VALIDATION');
    if (email === ctx.email) throw new AppError('No puede quitarse a sí mismo. Pida a otro administrador que lo haga.', 'VALIDATION');
    Db.update('Admins', a, { activo: false });
    bitacora_(ctx, 'ADMIN_QUITADO', 'Admins', email, null);
    cambioPermisos_(null);
    return { ok: true };
  });
}
