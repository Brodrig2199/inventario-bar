/**
 * TRANSFERENCIAS ENTRE BARES
 * Un bar pasa producto a otro del mismo evento sin que vuelva al depósito.
 *
 * Dos formas de empezar, y SIEMPRE confirma el otro bar (o un administrador del evento):
 *   ENVIAR: el bar que tiene el producto registra el envío → el otro bar confirma que lo recibió.
 *   PEDIR : el bar que se quedó sin producto lo pide → el bar que lo tiene confirma que lo entregó.
 * Un administrador del evento también puede registrar un ENVIAR desde cualquier bar: el bar de destino solo confirma que llegó.
 * El inventario se mueve al confirmar (no antes).
 *
 * Estados: PENDIENTE → RECIBIDA | RECHAZADA (el otro bar o el admin) | CANCELADA (quien la inició).
 * En el libro son dos movimientos que en el depósito suman cero: sale de un bar (TRANSFERENCIA_SALIDA, +)
 * y entra al otro (TRANSFERENCIA_ENTRADA, −).
 * Solo unidades y botellas cerradas.
 */

/**
 * Cuánto puede salir de un bar por producto: { producto_id: enteros }.
 * Es lo recibido (cerradas) menos las regalías ya dadas. La app no sabe lo vendido hasta el cierre.
 */
function maximoSalidaBar_(barId, jornadaId, restarPendientes) {
  const ent = entregadoBar_(barId, jornadaId);
  const reg = regaliasEquiv_(barId, jornadaId);
  const pend = {};
  if (restarPendientes) {
    const ids = {};
    Db.all('Transferencias').forEach(function (t) {
      if (t.estado === 'PENDIENTE' && t.bar_origen_id === barId && t.iniciada === 'ORIGEN') ids[t.id] = true;
    });
    Db.all('TransferenciaDetalle').forEach(function (x) {
      if (ids[x.transferencia_id]) pend[x.producto_id] = (pend[x.producto_id] || 0) + Number(x.cantidad);
    });
  }
  const out = {};
  Object.keys(ent).forEach(function (pid) {
    const e = ent[pid];
    out[pid] = Math.max(0, Math.min(e.cerradas, Math.floor(e.total - (reg[pid] || 0) + EPS)) - (pend[pid] || 0));
  });
  return out;
}

/** Transferencias pendientes en las que participa un bar (como origen o destino). */
function transferenciasPendientes_(barId) {
  return Db.all('Transferencias').filter(function (t) {
    return t.estado === 'PENDIENTE' && (t.bar_origen_id === barId || t.bar_destino_id === barId);
  }).length;
}

/** Para cambiar de jornada o finalizar no puede quedar producto "en camino" entre bares. */
function sinTransferenciasPendientes_(eventoId) {
  const n = Db.all('Transferencias').filter(function (t) { return t.evento_id === eventoId && t.estado === 'PENDIENTE'; }).length;
  if (n) throw new AppError('Hay ' + n + ' transferencia(s) entre bares sin confirmar. Confírmelas o rechácelas primero.', 'VALIDATION');
}

/** El bar que tiene que confirmar: el que NO la inició. */
function barQueConfirma_(t) { return t.iniciada === 'ORIGEN' ? t.bar_destino_id : t.bar_origen_id; }
function barQueInicia_(t) { return t.iniciada === 'ORIGEN' ? t.bar_origen_id : t.bar_destino_id; }

function transferenciaPendiente_(id) {
  const t = Db.byId('Transferencias', id);
  if (!t) throw new AppError('Transferencia no encontrada.', 'NOT_FOUND');
  if (t.estado !== 'PENDIENTE') {
    throw new AppError('Esta transferencia ya fue ' + t.estado.toLowerCase() + (t.atendido_nombre ? ' por ' + t.atendido_nombre : '') + '.', 'YA_ATENDIDA');
  }
  return t;
}

/** data: { bar_id (el que la inicia), otro_bar_id, modo: 'ENVIAR'|'PEDIR', items:[{producto_id, cantidad}], nota } */
function actionTransferenciasCrear_(ctx, d) {
  return withLock_(function () {
    const modo = String(d.modo || 'ENVIAR').toUpperCase();
    // Pedir lo hace solo el propio bar; enviar, también un administrador del evento
    const mio = modo === 'ENVIAR' ? requireOperarBar_(ctx, d.bar_id) : requireCajera_(ctx, d.bar_id);
    const o = barOperable_(mio.id);
    const otro = Db.byId('Bares', d.otro_bar_id);
    if (!otro || otro.evento_id !== mio.evento_id) throw new AppError('Elija otro bar de este evento.', 'VALIDATION');
    if (otro.id === mio.id) throw new AppError('Elija un bar distinto al suyo.', 'VALIDATION');
    barOperable_(otro.id);
    if (modo !== 'ENVIAR' && modo !== 'PEDIR') throw new AppError('Tipo de transferencia no válido.', 'VALIDATION');
    const origen = modo === 'ENVIAR' ? mio : otro;
    const destino = modo === 'ENVIAR' ? otro : mio;
    const jornadaId = jornadaActualId_(o.ev);
    const max = maximoSalidaBar_(origen.id, jornadaId, modo === 'ENVIAR');

    const vistos = {};
    const lineas = [];
    (Array.isArray(d.items) ? d.items : []).forEach(function (it) {
      const p = Db.byId('Productos', it.producto_id);
      if (!p || p.tipo === 'SERVICIO') throw new AppError('Producto no válido para transferir.', 'VALIDATION');
      const c = num_(it.cantidad === '' || it.cantidad === undefined ? 0 : it.cantidad, 'Cantidad de ' + p.nombre, { min: 0, int: true });
      if (c === 0) return;
      if (vistos[p.id]) throw new AppError(p.nombre + ' aparece dos veces.', 'VALIDATION');
      vistos[p.id] = true;
      validarMaximo_(p, c, max[p.id] || 0, origen);
      lineas.push({ producto_id: p.id, cantidad: c });
    });
    if (!lineas.length) throw new AppError('Indique al menos un producto y su cantidad.', 'VALIDATION');

    const t = Db.insert('Transferencias', {
      id: nextId_('TRF'), evento_id: mio.evento_id, jornada_id: jornadaId, bar_origen_id: origen.id, bar_destino_id: destino.id,
      iniciada: modo === 'ENVIAR' ? 'ORIGEN' : 'DESTINO', estado: 'PENDIENTE', nota: textoLibre_(d.nota, 300),
      creado_por: ctx.email, creado_nombre: ctx.nombre, creado_en: nowStr_(),
      atendido_por: '', atendido_nombre: '', atendido_en: '', motivo_rechazo: ''
    });
    Db.insertMany('TransferenciaDetalle', lineas.map(function (l) {
      return { transferencia_id: t.id, producto_id: l.producto_id, cantidad: l.cantidad };
    }));
    bumpVersion_(mio.evento_id);
    return { id: t.id };
  });
}

function validarMaximo_(p, c, max, origen) {
  if (c > max) {
    throw new AppError('No se puede pasar ' + c + ' de ' + p.nombre + ': ' + origen.nombre + ' tiene como máximo ' + max +
      (p.tipo === 'BOTELLA' ? ' botella(s) cerrada(s)' : '') + ' según lo que recibió.', 'VALIDATION');
  }
}

/** Confirma y mueve el inventario. La hace el otro bar o un admin del evento. data: { id } */
function actionTransferenciasConfirmar_(ctx, d) {
  return withLock_(function () {
    const t = transferenciaPendiente_(d.id);
    if (!gestionaEvento_(ctx, t.evento_id)) requireCajera_(ctx, barQueConfirma_(t));
    const a = barOperable_(t.bar_origen_id);
    const b = barOperable_(t.bar_destino_id);
    const max = maximoSalidaBar_(a.bar.id, jornadaActualId_(a.ev), false);
    const texto = a.bar.nombre + ' → ' + b.bar.nombre + (t.nota ? ' · ' + t.nota : '');
    const movs = [];
    Db.all('TransferenciaDetalle').forEach(function (x) {
      if (x.transferencia_id !== t.id) return;
      const p = Db.byId('Productos', x.producto_id);
      const c = Number(x.cantidad);
      validarMaximo_(p, c, max[p.id] || 0, a.bar);
      const base = { producto_id: p.id, origen: a.bar.id, destino: b.bar.id, evento_id: t.evento_id, ref_tipo: 'TRANSFERENCIA', ref_id: t.id, motivo: texto };
      movs.push(Object.assign({ tipo: 'TRANSFERENCIA_SALIDA', cerradas: c, bar_id: a.bar.id }, base));
      movs.push(Object.assign({ tipo: 'TRANSFERENCIA_ENTRADA', cerradas: -c, bar_id: b.bar.id }, base));
    });
    registrarMovimientos_(ctx, movs);
    Db.update('Transferencias', t, { estado: 'RECIBIDA', atendido_por: ctx.email, atendido_nombre: ctx.nombre, atendido_en: nowStr_() });
    bumpVersion_(t.evento_id);
    return { id: t.id, estado: 'RECIBIDA' };
  });
}

/** El otro bar (o el admin) no la acepta. No se mueve nada. data: { id, motivo } */
function actionTransferenciasRechazar_(ctx, d) {
  return withLock_(function () {
    const t = transferenciaPendiente_(d.id);
    if (!gestionaEvento_(ctx, t.evento_id)) requireCajera_(ctx, barQueConfirma_(t));
    Db.update('Transferencias', t, {
      estado: 'RECHAZADA', atendido_por: ctx.email, atendido_nombre: ctx.nombre, atendido_en: nowStr_(), motivo_rechazo: textoLibre_(d.motivo, 300)
    });
    bumpVersion_(t.evento_id);
    return { id: t.id, estado: 'RECHAZADA' };
  });
}

/** El bar que la inició, o el administrador que la registró. */
function puedeCancelarTransferencia_(ctx, t) {
  return ctx.cajeraBares.indexOf(barQueInicia_(t)) !== -1 || (t.creado_por === ctx.email && gestionaEvento_(ctx, t.evento_id));
}

/** Quien la inició se arrepiente mientras sigue pendiente. data: { id } */
function actionTransferenciasCancelar_(ctx, d) {
  return withLock_(function () {
    const t = transferenciaPendiente_(d.id);
    if (!puedeCancelarTransferencia_(ctx, t)) throw new AppError('Solo puede cancelarla quien la inició.', 'FORBIDDEN');
    Db.update('Transferencias', t, { estado: 'CANCELADA', atendido_por: ctx.email, atendido_nombre: ctx.nombre, atendido_en: nowStr_() });
    bumpVersion_(t.evento_id);
    return { id: t.id, estado: 'CANCELADA' };
  });
}

/**
 * Transferencias de la jornada actual. data: { bar_id } (cajera o admin) | { evento_id } (admin del evento)
 * Con bar_id agrega lo necesario para el formulario: `mios` (lo que puede enviar) y `otros` (bares abiertos y lo que recibieron).
 */
function actionTransferenciasListar_(ctx, d) {
  const bar = d.bar_id ? requireAccesoBar_(ctx, d.bar_id) : null;
  if (!bar) requireAdminEvento_(ctx, d.evento_id);
  const ev = Db.byId('Eventos', bar ? bar.evento_id : d.evento_id);
  const jornadaId = jornadaActualId_(ev);
  const bares = {};
  Db.all('Bares').forEach(function (b) { if (b.evento_id === ev.id) bares[b.id] = b; });
  const prods = {};
  Db.all('Productos').forEach(function (p) { prods[p.id] = p; });

  const lista = Db.all('Transferencias').filter(function (t) {
    return t.evento_id === ev.id && t.jornada_id === jornadaId && (!bar || t.bar_origen_id === bar.id || t.bar_destino_id === bar.id);
  }).map(function (t) {
    const o = limpio_(t);
    o.origen = (bares[t.bar_origen_id] || {}).nombre || t.bar_origen_id;
    o.destino = (bares[t.bar_destino_id] || {}).nombre || t.bar_destino_id;
    o.confirma = (bares[barQueConfirma_(t)] || {}).nombre || '';
    o.puedeConfirmar = t.estado === 'PENDIENTE' && (gestionaEvento_(ctx, ev.id) || ctx.cajeraBares.indexOf(barQueConfirma_(t)) !== -1);
    o.puedeCancelar = t.estado === 'PENDIENTE' && puedeCancelarTransferencia_(ctx, t);
    o.items = [];
    return o;
  });
  const porId = {};
  lista.forEach(function (t) { porId[t.id] = t; });
  Db.all('TransferenciaDetalle').forEach(function (x) {
    if (porId[x.transferencia_id]) porId[x.transferencia_id].items.push({ producto_id: x.producto_id, nombre: (prods[x.producto_id] || {}).nombre || x.producto_id, unidades_por_caja: Number((prods[x.producto_id] || {}).unidades_por_caja) || 1, cantidad: Number(x.cantidad) });
  });
  const out = {
    pendientes: lista.filter(function (t) { return t.estado === 'PENDIENTE'; }),
    atendidas: lista.filter(function (t) { return t.estado !== 'PENDIENTE'; })
      .sort(function (a, b) { return String(b.atendido_en).localeCompare(String(a.atendido_en)); }).slice(0, 50),
    serverTime: nowStr_()
  };
  if (bar) {
    const opciones = function (barId, restar) {
      const max = maximoSalidaBar_(barId, jornadaId, restar);
      return Object.keys(max).filter(function (pid) { return max[pid] > 0 && prods[pid]; }).map(function (pid) {
        const p = prods[pid];
        return { id: pid, nombre: p.nombre, tipo: p.tipo, unidad: p.unidad, presentacion: p.presentacion, unidades_por_caja: Number(p.unidades_por_caja) || 1, max: max[pid] };
      }).sort(function (a, b) { return String(a.nombre).localeCompare(String(b.nombre), 'es'); });
    };
    out.mios = opciones(bar.id, true);
    out.otros = Object.keys(bares).map(function (k) { return bares[k]; })
      .filter(function (b) { return b.id !== bar.id && b.estado === 'ABIERTO'; })
      .sort(function (a, b) { return Number(a.orden || 0) - Number(b.orden || 0); })
      .map(function (b) { return { id: b.id, nombre: b.nombre, productos: opciones(b.id, false) }; });
  }
  return out;
}
