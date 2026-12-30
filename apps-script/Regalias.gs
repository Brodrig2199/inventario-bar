/**
 * REGALÍAS (CORTESÍAS) Y MERMAS REPORTADAS DURANTE EL EVENTO
 * El bar las registra en el momento, con MOTIVO OBLIGATORIO. No mueven el depósito: el producto ya está en el bar.
 * Al cerrar el bar entran solas al cierre, la regalía como "Cortesía" y la merma como "Merma": no se cuentan como venta ni como faltante.
 * Comparten la hoja Regalias (columna tipo = MERMA; vacío = regalía).
 * No se borran: si hubo un error se anulan (también con motivo) mientras el bar esté abierto.
 */

const MIN_MOTIVO = 3;

function motivoObligatorio_(v, msg) {
  const m = textoLibre_(v, 300);
  if (m.length < MIN_MOTIVO) throw new AppError(msg, 'VALIDATION');
  return m;
}

function regaliasActivas_(barId, jornadaId) {
  return Db.all('Regalias').filter(function (r) { return r.bar_id === barId && r.jornada_id === jornadaId && r.estado === 'ACTIVA'; });
}

function esMerma_(r) { return r.tipo === 'MERMA'; }

/** Mermas que reportó el bar en la jornada. */
function mermasBar_(barId, jornadaId) { return regaliasActivas_(barId, jornadaId).filter(esMerma_); }

/** Inventario que ya salió como regalía o merma, por producto (unidades o botellas equivalentes). */
function regaliasEquiv_(barId, jornadaId) {
  const out = {};
  regaliasActivas_(barId, jornadaId).forEach(function (r) { out[r.producto_id] = round4_((out[r.producto_id] || 0) + Number(r.equiv || 0)); });
  return out;
}

/** Las regalías del bar en el formato de consumos del cierre (ver valorizarConsumos_). */
function regaliasComoConsumos_(barId, jornadaId) {
  return regaliasActivas_(barId, jornadaId).filter(function (r) { return !esMerma_(r); }).map(function (r) {
    return { tipo: 'CORTESIA', persona: r.persona || 'Sin nombre', motivo: r.motivo, producto_id: r.producto_id, cantidad: Number(r.cantidad), medida: r.medida, regalia_id: r.id };
  });
}

/** data: { bar_id, producto_id, cantidad, medida: 'UNIDAD'|'TRAGO'|'BOTELLA', motivo, persona? } */
function actionRegaliasCrear_(ctx, d) { return registrarSalidaBar_(ctx, d, false); }

/** Roto, derramado, dañado… data: { bar_id, producto_id, cantidad, medida: 'UNIDAD'|'TRAGO'|'BOTELLA', motivo } */
function actionMermasCrear_(ctx, d) { return registrarSalidaBar_(ctx, d, true); }

function registrarSalidaBar_(ctx, d, merma) {
  return withLock_(function () {
    const bar = requireAccesoBar_(ctx, d.bar_id);
    const o = barOperable_(bar.id);
    const motivo = motivoObligatorio_(d.motivo, merma ? 'Escriba qué pasó con la merma. Es obligatorio.' : 'Escriba el motivo de la regalía. Es obligatorio.');
    const p = Db.byId('Productos', d.producto_id);
    if (!p) throw new AppError('Elija el producto.', 'VALIDATION');
    if (merma && p.tipo === 'SERVICIO') throw new AppError(p.nombre + ' no lleva inventario: no se reporta como merma.', 'VALIDATION');
    const medida = p.tipo !== 'BOTELLA' ? 'UNIDAD' : String(d.medida || 'TRAGO').toUpperCase();
    if (p.tipo === 'BOTELLA' && medida !== 'TRAGO' && medida !== 'BOTELLA') throw new AppError('Medida no válida.', 'VALIDATION');
    const cantidad = num_(d.cantidad, 'Cantidad de ' + p.nombre, { gt: 0, int: true });
    const equiv = medida === 'TRAGO' ? round4_(cantidad / (Number(p.tragos_por_botella) || 1)) : cantidad;
    const jornadaId = jornadaActualId_(o.ev);
    if (p.tipo !== 'SERVICIO') {
      const e = entregadoBar_(bar.id, jornadaId)[p.id];
      const queda = round4_((e ? e.total : 0) - (regaliasEquiv_(bar.id, jornadaId)[p.id] || 0));
      if (equiv > queda + EPS) {
        const n = medida === 'TRAGO' ? Math.floor(queda * (Number(p.tragos_por_botella) || 1) + EPS) + ' trago(s)' : queda + (p.tipo === 'BOTELLA' ? ' botella(s)' : '');
        throw new AppError(p.nombre + ': el bar tiene como máximo ' + n + ' según lo que recibió, sus regalías y sus mermas.', 'VALIDATION');
      }
    }
    if (merma) Db.asegurarColumna('Regalias', 'tipo');
    const r = Db.insert('Regalias', {
      id: nextId_(merma ? 'MER' : 'REG'), tipo: merma ? 'MERMA' : '', evento_id: bar.evento_id, jornada_id: jornadaId, bar_id: bar.id, producto_id: p.id, cantidad: cantidad, medida: medida, equiv: equiv,
      motivo: motivo, persona: merma ? '' : textoLibre_(d.persona, 60), estado: 'ACTIVA', registrado_por: ctx.email, registrado_nombre: ctx.nombre, registrado_en: nowStr_(),
      anulado_por: '', anulado_nombre: '', anulado_en: '', motivo_anulacion: ''
    });
    bumpVersion_(bar.evento_id);
    return { id: r.id };
  });
}

/** Corrige un error: la regalía o merma queda ANULADA (no se borra) y ya no cuenta en el cierre. data: { id, motivo } */
function actionRegaliasAnular_(ctx, d) {
  return withLock_(function () {
    const r = Db.byId('Regalias', d.id);
    if (!r) throw new AppError('Registro no encontrado.', 'NOT_FOUND');
    const bar = requireAccesoBar_(ctx, r.bar_id);
    const o = barOperable_(bar.id);
    if (r.estado !== 'ACTIVA') throw new AppError('Este registro ya fue anulado.', 'VALIDATION');
    if (r.jornada_id !== jornadaActualId_(o.ev)) throw new AppError('Este registro es de una jornada anterior.', 'VALIDATION');
    const motivo = motivoObligatorio_(d.motivo, 'Escriba por qué se anula.');
    Db.update('Regalias', r, { estado: 'ANULADA', anulado_por: ctx.email, anulado_nombre: ctx.nombre, anulado_en: nowStr_(), motivo_anulacion: motivo });
    bumpVersion_(bar.evento_id);
    return { id: r.id };
  });
}

/** Regalías y mermas de la jornada actual. data: { bar_id } (cajera o admin) | { evento_id } (admin del evento). */
function actionRegaliasListar_(ctx, d) {
  const bar = d.bar_id ? requireAccesoBar_(ctx, d.bar_id) : null;
  if (!bar) requireAdminEvento_(ctx, d.evento_id);
  const ev = Db.byId('Eventos', bar ? bar.evento_id : d.evento_id);
  const jornadaId = jornadaActualId_(ev);
  const prods = {};
  Db.all('Productos').forEach(function (p) { prods[p.id] = p; });
  const bares = {};
  Db.all('Bares').forEach(function (b) { bares[b.id] = b.nombre; });
  const todas = Db.all('Regalias').filter(function (r) {
    return r.evento_id === ev.id && r.jornada_id === jornadaId && (!bar || r.bar_id === bar.id);
  }).map(function (r) {
    const o = limpio_(r);
    o.nombre = (prods[r.producto_id] || {}).nombre || r.producto_id;
    o.bar_nombre = bares[r.bar_id] || r.bar_id;
    return o;
  }).reverse();
  const lista = todas.filter(function (r) { return !esMerma_(r); }), mermas = todas.filter(esMerma_);
  const out = { mermas: mermas, mermas_activas: mermas.filter(function (r) { return r.estado === 'ACTIVA'; }).length, regalias: lista, activas: lista.filter(function (r) { return r.estado === 'ACTIVA'; }).length, serverTime: nowStr_() };
  if (bar) {
    // Productos que se pueden regalar: lo recibido y los que no llevan inventario
    const ent = entregadoBar_(bar.id, jornadaId);
    out.productos = Object.keys(prods).map(function (k) { return prods[k]; }).filter(function (p) {
      return (p.tipo === 'SERVICIO' && isTrue_(p.activo)) || (ent[p.id] && ent[p.id].total > 0);
    }).map(function (p) { return { id: p.id, nombre: p.nombre, tipo: p.tipo, unidad: p.unidad, presentacion: p.presentacion }; })
      .sort(function (a, b) { return String(a.nombre).localeCompare(String(b.nombre), 'es'); });
  }
  return out;
}
