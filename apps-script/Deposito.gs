/**
 * DEPÓSITO: stock, entradas (compras / inventario inicial), ajustes con motivo,
 * botellas abiertas y historial de movimientos.
 * El stock nunca se escribe directo: todo pasa por registrarMovimientos_().
 */

function puedeVerDeposito_(ctx) {
  if (!ctx.esAdmin && !ctx.adminEventos.length) {
    throw new AppError('No tiene permiso para ver el depósito.', 'FORBIDDEN');
  }
}

/** Fracción válida de una botella abierta: mayor que 0 y menor que 1. */
function fraccion_(v) {
  const f = round4_(num_(v, 'Fracción de la botella', {}));
  if (!(f > 0 && f < 1)) throw new AppError('La fracción de una botella abierta debe estar entre 0 y 1 (ej. 0.25, 0.5, 0.75).', 'VALIDATION');
  return f;
}

function actionDepositoStock_(ctx) {
  puedeVerDeposito_(ctx);
  const filas = {};
  Db.all('Deposito').forEach(function (d) { filas[d.producto_id] = d; });
  const abiertas = {};
  Db.all('BotellasAbiertas').forEach(function (b) {
    if (b.ubicacion !== 'DEPOSITO' || b.estado !== 'DISPONIBLE') return;
    (abiertas[b.producto_id] = abiertas[b.producto_id] || []).push({ id: b.id, fraccion: Number(b.fraccion), fecha: b.fecha });
  });

  const productos = Db.all('Productos').filter(function (p) { return p.tipo !== 'SERVICIO'; }).map(function (p) {
    const f = filas[p.id];
    const ab = (abiertas[p.id] || []).sort(function (a, b) { return a.fraccion - b.fraccion; });
    const cantidad = f ? Number(f.cantidad || 0) : 0;
    const abEquiv = round4_(ab.reduce(function (s, b) { return s + b.fraccion; }, 0));
    const o = {
      id: p.id, nombre: p.nombre, categoria: p.categoria, tipo: p.tipo, unidad: p.unidad,
      presentacion: p.presentacion, tragos_por_botella: p.tragos_por_botella, activo: isTrue_(p.activo),
      unidades_por_caja: Number(p.unidades_por_caja) || 1,
      cantidad: cantidad, abiertas: ab, abiertas_equiv: abEquiv, total: round4_(cantidad + abEquiv),
      actualizado_en: f ? f.actualizado_en : ''
    };
    if (ctx.esAdmin) {
      o.costo_caja = p.costo_caja;
      o.impuesto_pct = p.impuesto_pct;
      o.costo_unitario = costoUnitario_(p);
      o.valor_costo = o.costo_unitario === null ? null : round2_(o.total * o.costo_unitario);
    }
    return o;
  }).filter(function (p) { return p.activo || p.total !== 0; })
    .sort(function (a, b) { return String(a.tipo).localeCompare(b.tipo) || String(a.nombre).localeCompare(String(b.nombre), 'es'); });

  const valor = productos.reduce(function (t, p) { return t + (p.valor_costo || 0); }, 0);
  return { productos: productos, serverTime: nowStr_(), valor_costo: ctx.esAdmin ? round2_(valor) : undefined };
}

/**
 * Entrada al depósito.
 * data: { tipo: 'ENTRADA' (compra) | 'INICIAL', nota,
 *         items: [{ producto_id, cantidad (unidades) | cajas + unidades, costo_caja? }] }
 * Si viene costo_caja, actualiza el costo del producto y queda guardado en el movimiento.
 */
function actionDepositoEntrada_(ctx, d) {
  requireAdmin_(ctx);
  const tipo = d.tipo === 'INICIAL' ? 'INICIAL' : 'ENTRADA';
  const items = Array.isArray(d.items) ? d.items : [];
  if (!items.length) throw new AppError('Agregue al menos un producto.', 'VALIDATION');
  const nota = String(d.nota || '').trim();

  return withLock_(function () {
    const vistos = {};
    const cambiosCosto = [];
    const movs = items.map(function (it) {
      const p = Db.byId('Productos', it.producto_id);
      if (!p) throw new AppError('Producto no encontrado.', 'VALIDATION');
      if (!isTrue_(p.activo)) throw new AppError(p.nombre + ' está desactivado.', 'VALIDATION');
      if (vistos[p.id]) throw new AppError(p.nombre + ' aparece dos veces. Sume las cantidades en una sola línea.', 'VALIDATION');
      vistos[p.id] = true;
      if (p.tipo === 'SERVICIO') throw new AppError(p.nombre + ' no lleva inventario.', 'VALIDATION');
      const upc = Number(p.unidades_por_caja) || 1;
      const cant = (it.cajas !== undefined && it.cajas !== '') || (it.unidades !== undefined && it.unidades !== '')
        ? num_(it.cajas === undefined || it.cajas === '' ? 0 : it.cajas, 'Cajas de ' + p.nombre, { min: 0, int: true }) * upc
          + num_(it.unidades === undefined || it.unidades === '' ? 0 : it.unidades, 'Unidades de ' + p.nombre, { min: 0, int: true })
        : num_(it.cantidad, 'Cantidad de ' + p.nombre, { int: true });
      if (!(cant > 0)) throw new AppError('Indique cuántas cajas o unidades de ' + p.nombre + ' entran.', 'VALIDATION');
      let costoUnit = '';
      if (it.costo_caja !== undefined && it.costo_caja !== '' && it.costo_caja !== null) {
        const cc = num_(it.costo_caja, 'Costo por caja de ' + p.nombre, { min: 0 });
        cambiosCosto.push({ p: p, costo_caja: cc });
        costoUnit = costoUnitario_({ costo_caja: cc, impuesto_pct: p.impuesto_pct, unidades_por_caja: upc });
      } else if (costoUnitario_(p) !== null) {
        costoUnit = costoUnitario_(p);
      }
      return {
        tipo: tipo, producto_id: p.id, cerradas: cant, origen: tipo === 'INICIAL' ? 'INVENTARIO_INICIAL' : 'COMPRA',
        destino: 'DEPOSITO', ref_tipo: 'ENTRADA', motivo: nota, costo_unitario: costoUnit
      };
    });
    const ref = nextId_('ENT');
    movs.forEach(function (m) { m.ref_id = ref; });
    const rows = registrarMovimientos_(ctx, movs);
    cambiosCosto.forEach(function (c) {
      if (Number(c.p.costo_caja) !== c.costo_caja) {
        Db.update('Productos', c.p, { costo_caja: c.costo_caja, actualizado_por: ctx.email, actualizado_en: nowStr_() });
      }
    });
    return { ref: ref, movimientos: rows.length };
  });
}

/**
 * Ajuste con motivo obligatorio.
 * data.modo:
 *  'cantidad'        → { producto_id, cantidad (entero con signo: +suma / −resta), motivo }
 *  'abierta_nueva'   → { producto_id, fraccion, motivo }        agrega una botella abierta
 *  'abierta_editar'  → { botella_id, fraccion, motivo }         corrige la fracción
 *  'abierta_baja'    → { botella_id, motivo }                   la da de baja (rota, vacía, perdida)
 */
function actionDepositoAjuste_(ctx, d) {
  requireAdmin_(ctx);
  const motivo = String(d.motivo || '').trim();
  if (!motivo) throw new AppError('Indique el motivo del ajuste.', 'VALIDATION');

  return withLock_(function () {
    const now = nowStr_();
    const ref = nextId_('AJ');
    const base = { tipo: 'AJUSTE', ref_tipo: 'AJUSTE', ref_id: ref, motivo: motivo };

    if (d.modo === 'cantidad') {
      const p = Db.byId('Productos', d.producto_id);
      if (!p) throw new AppError('Producto no encontrado.', 'VALIDATION');
      const c = num_(d.cantidad, 'Cantidad', { int: true });
      if (c === 0) throw new AppError('La cantidad del ajuste no puede ser 0.', 'VALIDATION');
      registrarMovimientos_(ctx, [Object.assign({}, base, {
        producto_id: p.id, cerradas: c,
        origen: c > 0 ? 'AJUSTE' : 'DEPOSITO', destino: c > 0 ? 'DEPOSITO' : 'AJUSTE'
      })]);
      return { ref: ref };
    }

    if (d.modo === 'abierta_nueva') {
      const p = Db.byId('Productos', d.producto_id);
      if (!p) throw new AppError('Producto no encontrado.', 'VALIDATION');
      if (p.tipo !== 'BOTELLA') throw new AppError(p.nombre + ' no se controla por botella.', 'VALIDATION');
      const f = fraccion_(d.fraccion);
      const b = Db.insert('BotellasAbiertas', {
        id: nextId_('BA'), producto_id: p.id, fraccion: f, ubicacion: 'DEPOSITO', estado: 'DISPONIBLE',
        origen_cierre_id: '', fecha: now, actualizado_en: now
      });
      registrarMovimientos_(ctx, [Object.assign({}, base, {
        producto_id: p.id, fraccion: f, botella_abierta_id: b.id, origen: 'AJUSTE', destino: 'DEPOSITO'
      })]);
      return { ref: ref, botella_id: b.id };
    }

    if (d.modo === 'abierta_editar' || d.modo === 'abierta_baja') {
      const b = Db.byId('BotellasAbiertas', d.botella_id);
      if (!b || b.ubicacion !== 'DEPOSITO' || b.estado !== 'DISPONIBLE') {
        throw new AppError('Esa botella abierta ya no está disponible en el depósito.', 'VALIDATION');
      }
      const antes = Number(b.fraccion);
      const nueva = d.modo === 'abierta_baja' ? 0 : fraccion_(d.fraccion);
      const delta = round4_(nueva - antes);
      if (delta === 0) throw new AppError('La fracción no cambió.', 'VALIDATION');
      Db.update('BotellasAbiertas', b, d.modo === 'abierta_baja'
        ? { estado: 'BAJA', actualizado_en: now }
        : { fraccion: nueva, actualizado_en: now });
      registrarMovimientos_(ctx, [Object.assign({}, base, {
        producto_id: b.producto_id, fraccion: delta, botella_abierta_id: b.id,
        origen: delta > 0 ? 'AJUSTE' : 'DEPOSITO', destino: delta > 0 ? 'DEPOSITO' : 'AJUSTE'
      })]);
      return { ref: ref };
    }

    throw new AppError('Tipo de ajuste no válido.', 'VALIDATION');
  });
}

/** Bares abiertos (de eventos sin finalizar) que tienen producto. [{ bar, ev, ent }] */
function baresConProducto_() {
  const out = [];
  Db.all('Bares').forEach(function (b) {
    const ev = Db.byId('Eventos', b.evento_id);
    if (!ev || ev.estado === 'FINALIZADO' || b.estado === 'CERRADO') return;
    const ent = entregadoBar_(b.id);
    if (Object.keys(ent).some(function (pid) { return ent[pid].cerradas > 0 || ent[pid].abiertas.length; })) out.push({ bar: b, ev: ev, ent: ent });
  });
  return out;
}

/**
 * Deja TODO el depósito en 0 para arrancar de nuevo. Solo admin general.
 * No borra nada: cada producto queda con su ajuste a 0 en el historial. Los productos, precios y eventos no cambian.
 * data: { previo: true } → solo dice qué se pondría en 0
 *       { vaciar_bares: bool, motivo? } vaciar_bares: lo que tienen los bares abiertos vuelve al depósito antes de ponerlo en 0
 * Las jornadas en curso sin producto en los bares ni cierres vuelven a pedir su inventario inicial.
 */
function actionDepositoReiniciar_(ctx, d) {
  requireAdmin_(ctx);
  if (d.previo) {
    return {
      productos: actionDepositoStock_(ctx).productos.filter(function (p) { return p.total !== 0; }).length,
      bares: baresConProducto_().map(function (x) { return { bar: x.bar.nombre, evento: x.ev.nombre }; })
    };
  }
  return withLock_(function () {
    const extra = textoLibre_(d.motivo, 200);
    const motivo = 'Reinicio del inventario en 0' + (extra ? ' · ' + extra : '');
    const ref = nextId_('REI');
    const now = nowStr_();
    const bares = d.vaciar_bares ? baresConProducto_() : [];

    // 1) Revisar todo antes de escribir
    bares.forEach(function (x) { sinTransferenciasPendientes_(x.ev.id); sinEnviosEnCamino_(x.ev.id); });

    // 2) Lo que tienen los bares vuelve al depósito (sus regalías de la jornada se anulan: ya no hay de dónde descontarlas)
    bares.forEach(function (x) {
      const jid = jornadaActualId_(x.ev);
      Db.all('Regalias').filter(function (r) { return r.bar_id === x.bar.id && r.jornada_id === jid && r.estado === 'ACTIVA'; }).forEach(function (r) {
        Db.update('Regalias', r, { estado: 'ANULADA', anulado_por: ctx.email, anulado_nombre: ctx.nombre, anulado_en: now, motivo_anulacion: motivo });
      });
      const items = [], abiertas = [];
      Object.keys(x.ent).forEach(function (pid) {
        if (x.ent[pid].cerradas > 0) items.push({ producto_id: pid, cantidad: x.ent[pid].cerradas });
        x.ent[pid].abiertas.forEach(function (b) { abiertas.push(b.id); });
      });
      moverInventarioBar_(ctx, { tipo: 'RETIRO', bar: x.bar, ev: x.ev, items: items, abiertas: abiertas, ref_tipo: 'REINICIO', ref_id: ref, motivo: motivo });
    });

    // 3) Depósito en 0: cerradas y botellas abiertas
    const movs = [];
    Db.all('Deposito').forEach(function (f) {
      const c = Number(f.cantidad || 0);
      if (c) movs.push({ tipo: 'AJUSTE', producto_id: f.producto_id, cerradas: -c, origen: 'DEPOSITO', destino: 'AJUSTE', ref_tipo: 'REINICIO', ref_id: ref, motivo: motivo });
    });
    const botellas = Db.all('BotellasAbiertas').filter(function (b) { return b.ubicacion === 'DEPOSITO' && b.estado === 'DISPONIBLE'; });
    botellas.forEach(function (b) {
      movs.push({ tipo: 'AJUSTE', producto_id: b.producto_id, fraccion: -Number(b.fraccion), botella_abierta_id: b.id, origen: 'DEPOSITO', destino: 'AJUSTE', ref_tipo: 'REINICIO', ref_id: ref, motivo: motivo });
    });
    const v = validarMovimientos_(movs);
    botellas.forEach(function (b) { Db.update('BotellasAbiertas', b, { estado: 'BAJA', actualizado_en: now }); });
    if (movs.length) escribirMovimientos_(ctx, movs, v.productos, v.nuevoSaldo);

    // 4) Las jornadas en curso arrancan de nuevo, salvo las que tienen producto en bares o cierres hechos
    const ocupados = {};
    baresConProducto_().forEach(function (x) { ocupados[x.ev.id] = true; });
    const reiniciadas = [];
    Db.all('Eventos').forEach(function (ev) {
      if (ev.estado === 'FINALIZADO') return;
      const j = Db.byId('Jornadas', jornadaActualId_(ev));
      const conCierre = Db.all('Cierres').some(function (c) { return c.jornada_id === j.id && c.estado === 'VIGENTE'; });
      if (!ocupados[ev.id] && !conCierre) {
        Db.update('Jornadas', j, { mov_desde: seqMov_(), inicio_id: '', inicio_en: '', inicio_por: '', inicio_nombre: '' });
        if (ev.inicio_id && Number(j.orden) === 1) Db.update('Eventos', ev, { inicio_id: '', inicio_en: '', inicio_por: '', inicio_nombre: '' });
        reiniciadas.push(ev.nombre + ' – ' + j.nombre);
      }
      bumpVersion_(ev.id);
    });
    bitacora_(ctx, 'INVENTARIO_REINICIADO', 'Deposito', ref, { movimientos: movs.length, bares_vaciados: bares.map(function (x) { return x.ev.nombre + ' – ' + x.bar.nombre; }), jornadas: reiniciadas, motivo: motivo });
    bumpVersion_(null);
    return { ref: ref, movimientos: movs.length, bares: bares.length, jornadas: reiniciadas };
  });
}

/**
 * Historial de movimientos (más recientes primero).
 * data: { producto_id?, tipo?, evento_id?, bar_id?, desde?, hasta? (yyyy-MM-dd), limite? }
 */
function actionMovimientosList_(ctx, d) {
  requireAdmin_(ctx);
  const limite = Math.min(Number(d.limite) || 200, 1000);
  const prods = {};
  Db.all('Productos').forEach(function (p) { prods[p.id] = p; });
  const bares = {};
  Db.all('Bares').forEach(function (b) { bares[b.id] = b.nombre; });

  const out = [];
  const movs = Db.all('Movimientos');
  for (let i = movs.length - 1; i >= 0 && out.length < limite; i--) {
    const m = movs[i];
    if (d.producto_id && m.producto_id !== d.producto_id) continue;
    if (d.tipo && m.tipo !== d.tipo) continue;
    if (d.evento_id && m.evento_id !== d.evento_id) continue;
    if (d.bar_id && m.bar_id !== d.bar_id) continue;
    if (d.desde && String(m.fecha).slice(0, 10) < d.desde) continue;
    if (d.hasta && String(m.fecha).slice(0, 10) > d.hasta) continue;
    const o = limpio_(m);
    o.producto_nombre = prods[m.producto_id] ? prods[m.producto_id].nombre : m.producto_id;
    o.producto_tipo = prods[m.producto_id] ? prods[m.producto_id].tipo : '';
    o.unidades_por_caja = Number((prods[m.producto_id] || {}).unidades_por_caja) || 1;
    o.origen_nombre = bares[m.origen] || m.origen;
    o.destino_nombre = bares[m.destino] || m.destino;
    out.push(o);
  }
  return out;
}
