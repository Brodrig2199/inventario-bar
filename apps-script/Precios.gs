/**
 * PRECIOS DE VENTA POR EVENTO (y excepción por bar)
 * Prioridad: precio del bar  >  precio del evento  >  precio base del producto.
 * Cada campo se hereda por separado: un campo vacío usa el nivel de abajo.
 */

const CAMPOS_PRECIO = ['precio_unidad', 'unidades_por_venta', 'precio_trago', 'precio_botella'];

/**
 * Precios efectivos para un bar (o para el evento si barId es vacío).
 * Devuelve { producto_id: { precio_unidad, unidades_por_venta, precio_trago, precio_botella, origen: {campo: 'base'|'evento'|'bar'} } }
 */
function preciosResueltos_(eventoId, barId) {
  const filas = Db.all('PreciosEvento').filter(function (r) { return r.evento_id === eventoId; });
  const ev = {};
  const bar = {};
  filas.forEach(function (r) {
    if (!r.bar_id) ev[r.producto_id] = r;
    else if (barId && r.bar_id === barId) bar[r.producto_id] = r;
  });
  const out = {};
  Db.all('Productos').forEach(function (p) {
    const x = { origen: {} };
    CAMPOS_PRECIO.forEach(function (k) {
      let v = p[k];
      let origen = 'base';
      if (ev[p.id] && ev[p.id][k] !== '' && ev[p.id][k] !== null) { v = ev[p.id][k]; origen = 'evento'; }
      if (bar[p.id] && bar[p.id][k] !== '' && bar[p.id][k] !== null) { v = bar[p.id][k]; origen = 'bar'; }
      x[k] = v === '' || v === null || v === undefined ? '' : Number(v);
      x.origen[k] = origen;
    });
    if (p.tipo === 'UNIDAD') x.unidades_por_venta = Number(x.unidades_por_venta) || 1;
    out[p.id] = x;
  });
  return out;
}

/** Lista de precios de un evento (y opcionalmente de un bar) para editar. Solo admin general. data: { evento_id, bar_id? } */
function actionPreciosGet_(ctx, d) {
  requireAdmin_(ctx);
  const ev = Db.byId('Eventos', d.evento_id);
  if (!ev) throw new AppError('Evento no encontrado.', 'NOT_FOUND');
  const barId = d.bar_id || '';
  if (barId) {
    const b = Db.byId('Bares', barId);
    if (!b || b.evento_id !== ev.id) throw new AppError('Bar no encontrado en este evento.', 'NOT_FOUND');
  }
  const propio = {};
  Db.all('PreciosEvento').forEach(function (r) {
    if (r.evento_id === ev.id && String(r.bar_id || '') === barId) propio[r.producto_id] = r;
  });
  // Lo que se hereda (sin este nivel): para el bar, el precio del evento; para el evento, el precio base.
  const heredado = barId ? preciosResueltos_(ev.id, '') : null;
  const productos = Db.all('Productos')
    .filter(function (p) { return isTrue_(p.activo); })
    .map(function (p) {
      const base = {};
      CAMPOS_PRECIO.forEach(function (k) {
        base[k] = heredado ? heredado[p.id][k] : (p[k] === '' ? '' : Number(p[k]));
      });
      if (p.tipo === 'UNIDAD') base.unidades_por_venta = Number(base.unidades_por_venta) || 1;
      const r = propio[p.id];
      const valor = {};
      CAMPOS_PRECIO.forEach(function (k) { valor[k] = r && r[k] !== '' ? Number(r[k]) : ''; });
      return { id: p.id, nombre: p.nombre, categoria: p.categoria, tipo: p.tipo, unidad: p.unidad, presentacion: p.presentacion, heredado: base, propio: valor };
    })
    .sort(function (a, b) { return String(a.tipo).localeCompare(b.tipo) || String(a.nombre).localeCompare(String(b.nombre), 'es'); });
  return { evento: { id: ev.id, nombre: ev.nombre }, bar_id: barId, productos: productos };
}

/**
 * Guarda precios de un evento o de un bar. Solo admin general.
 * data: { evento_id, bar_id?, items: [{ producto_id, precio_unidad?, unidades_por_venta?, precio_trago?, precio_botella? }] }
 * Un campo vacío quita el precio propio (vuelve a heredar).
 */
function actionPreciosSave_(ctx, d) {
  requireAdmin_(ctx);
  return withLock_(function () {
    const ev = Db.byId('Eventos', d.evento_id);
    if (!ev) throw new AppError('Evento no encontrado.', 'NOT_FOUND');
    const barId = d.bar_id || '';
    if (barId) {
      const b = Db.byId('Bares', barId);
      if (!b || b.evento_id !== ev.id) throw new AppError('Bar no encontrado en este evento.', 'NOT_FOUND');
    }
    const now = nowStr_();
    let cambios = 0;
    (d.items || []).forEach(function (it) {
      const p = Db.byId('Productos', it.producto_id);
      if (!p) throw new AppError('Producto no encontrado.', 'VALIDATION');
      const rec = {};
      CAMPOS_PRECIO.forEach(function (k) {
        const v = it[k];
        if (v === '' || v === null || v === undefined) { rec[k] = ''; return; }
        rec[k] = k === 'unidades_por_venta'
          ? num_(v, p.nombre + ': se vende de a', { gt: 0, int: true })
          : num_(v, p.nombre + ': precio', { min: 0 });
      });
      const fila = Db.all('PreciosEvento').find(function (r) {
        return r.evento_id === ev.id && String(r.bar_id || '') === barId && r.producto_id === p.id;
      });
      const vacio = CAMPOS_PRECIO.every(function (k) { return rec[k] === ''; });
      if (fila) {
        const igual = CAMPOS_PRECIO.every(function (k) { return String(fila[k]) === String(rec[k]); });
        if (igual) return;
        Db.update('PreciosEvento', fila, Object.assign(rec, { actualizado_por: ctx.email, actualizado_en: now }));
        cambios++;
      } else if (!vacio) {
        Db.insert('PreciosEvento', Object.assign({ evento_id: ev.id, bar_id: barId, producto_id: p.id, actualizado_por: ctx.email, actualizado_en: now }, rec));
        cambios++;
      }
    });
    if (cambios) {
      bitacora_(ctx, 'PRECIOS_EVENTO', 'Eventos', ev.id, { bar: barId, cambios: cambios });
      bumpVersion_(ev.id);
    }
    return { cambios: cambios };
  });
}
