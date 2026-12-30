/**
 * INVENTARIO POR BAR
 * - Asignación inicial: del depósito al bar (cerradas/unidades y botellas abiertas específicas).
 * - Retiro: corrección antes del cierre, del bar al depósito (no puede superar lo entregado).
 * - Lo entregado: inicial + reposiciones − retiros, por producto.
 * Asignan y retiran el administrador general y el de ese evento. La cajera consulta.
 */

/**
 * Lo entregado a un bar, por producto_id:
 * { inicial, reposicion, retiro, transferido (recibido − enviado a otros bares), cerradas, abiertas:[{id,fraccion}], abiertas_equiv, total }
 * (cantidades en unidades o botellas equivalentes; los movimientos guardan el efecto sobre el depósito,
 *  por eso se invierte el signo).
 */
function entregadoBar_(barId, jornadaId) {
  const out = {};
  if (!jornadaId) {
    const bar = Db.byId('Bares', barId);
    const ev = bar ? Db.byId('Eventos', bar.evento_id) : null;
    jornadaId = ev ? jornadaActualId_(ev) : '';
  }
  const get = function (pid) {
    return out[pid] = out[pid] || { inicial: 0, reposicion: 0, retiro: 0, transferido: 0, cerradas: 0, abiertas: [], abiertas_equiv: 0, total: 0 };
  };
  Db.all('Movimientos').forEach(function (m) {
    if (m.bar_id !== barId || TIPOS_ENTREGA.indexOf(m.tipo) === -1 || m.jornada_id !== jornadaId) return;
    const e = get(m.producto_id);
    const cant = -Number(m.cantidad || 0);
    if (m.tipo === 'ASIGNACION') e.inicial += cant;
    if (m.tipo === 'REPOSICION') e.reposicion += cant;
    if (m.tipo === 'RETIRO') e.retiro += -cant;
    if (m.tipo === 'TRANSFERENCIA_ENTRADA' || m.tipo === 'TRANSFERENCIA_SALIDA') e.transferido += cant;
    e.cerradas += -Number(m.cerradas || 0);
    e.total += cant;
  });
  Db.all('BotellasAbiertas').forEach(function (b) {
    if (b.ubicacion !== barId || b.estado !== 'ASIGNADA') return;
    const e = get(b.producto_id);
    e.abiertas.push({ id: b.id, fraccion: Number(b.fraccion) });
  });
  Object.keys(out).forEach(function (pid) {
    const e = out[pid];
    ['inicial', 'reposicion', 'retiro', 'transferido', 'cerradas', 'total'].forEach(function (k) { e[k] = round4_(e[k]); });
    e.abiertas_equiv = round4_(e.abiertas.reduce(function (s, b) { return s + b.fraccion; }, 0));
  });
  return out;
}

/** Bar abierto de un evento no finalizado; si no, error. Devuelve {bar, ev}. */
function barOperable_(barId) {
  const bar = Db.byId('Bares', barId);
  if (!bar) throw new AppError('Bar no encontrado.', 'NOT_FOUND');
  const ev = Db.byId('Eventos', bar.evento_id);
  if (!ev || ev.estado === 'FINALIZADO') throw new AppError('El evento está finalizado.', 'VALIDATION');
  if (bar.estado === 'CERRADO') throw new AppError(bar.nombre + ' está cerrado. Solo el administrador general puede reabrirlo.', 'BAR_CERRADO');
  return { bar: bar, ev: ev };
}

/**
 * Mueve inventario entre el depósito y un bar (todo o nada).
 * opts: { tipo: 'ASIGNACION'|'REPOSICION'|'RETIRO', bar, ev, items:[{producto_id, cantidad}], abiertas:[botella_id],
 *         ref_tipo, ref_id, motivo }
 * Se usa también en la Etapa 4 (despacho de solicitudes).
 */
function moverInventarioBar_(ctx, opts) {
  const salida = opts.tipo !== 'RETIRO'; // sale del depósito hacia el bar
  const bar = opts.bar;
  const maxRetiro = salida ? null : maximoSalidaBar_(bar.id, jornadaActualId_(opts.ev), true);
  const vistos = {};
  const movs = [];

  (opts.items || []).forEach(function (it) {
    const p = Db.byId('Productos', it.producto_id);
    if (!p) throw new AppError('Producto no encontrado.', 'VALIDATION');
    const c = num_(it.cantidad === '' || it.cantidad === undefined ? 0 : it.cantidad, 'Cantidad de ' + p.nombre, { min: 0, int: true });
    if (c === 0) return;
    if (vistos[p.id]) throw new AppError(p.nombre + ' aparece dos veces.', 'VALIDATION');
    vistos[p.id] = true;
    if (salida && !isTrue_(p.activo)) throw new AppError(p.nombre + ' está desactivado.', 'VALIDATION');
    if (!salida) {
      const disp = maxRetiro[p.id] || 0;
      if (c > disp) throw new AppError('No se puede retirar ' + c + ' de ' + p.nombre + ': el bar tiene como máximo ' + disp + (p.tipo === 'BOTELLA' ? ' cerradas.' : '.'), 'VALIDATION');
    }
    movs.push({
      tipo: opts.tipo, producto_id: p.id, cerradas: salida ? -c : c,
      origen: salida ? 'DEPOSITO' : bar.id, destino: salida ? bar.id : 'DEPOSITO',
      evento_id: bar.evento_id, bar_id: bar.id, ref_tipo: opts.ref_tipo, ref_id: opts.ref_id, motivo: opts.motivo || ''
    });
  });

  const botellas = [];
  (opts.abiertas || []).forEach(function (id) {
    const b = Db.byId('BotellasAbiertas', id);
    const ok = b && (salida
      ? (b.ubicacion === 'DEPOSITO' && b.estado === 'DISPONIBLE')
      : (b.ubicacion === bar.id && b.estado === 'ASIGNADA'));
    if (!ok) throw new AppError('Una de las botellas abiertas seleccionadas ya no está disponible. Actualice la pantalla.', 'VALIDATION');
    if (botellas.indexOf(b) !== -1) throw new AppError('Botella abierta repetida.', 'VALIDATION');
    botellas.push(b);
    const f = Number(b.fraccion);
    movs.push({
      tipo: opts.tipo, producto_id: b.producto_id, fraccion: salida ? -f : f, botella_abierta_id: b.id,
      origen: salida ? 'DEPOSITO' : bar.id, destino: salida ? bar.id : 'DEPOSITO',
      evento_id: bar.evento_id, bar_id: bar.id, ref_tipo: opts.ref_tipo, ref_id: opts.ref_id, motivo: opts.motivo || ''
    });
  });

  if (!movs.length) throw new AppError('Indique al menos una cantidad o una botella abierta.', 'VALIDATION');

  // 1) Validar stock (sin escribir), 2) mover botellas abiertas, 3) escribir movimientos.
  const v = validarMovimientos_(movs);
  const now = nowStr_();
  botellas.forEach(function (b) {
    Db.update('BotellasAbiertas', b, salida
      ? { ubicacion: bar.id, estado: 'ASIGNADA', actualizado_en: now }
      : { ubicacion: 'DEPOSITO', estado: 'DISPONIBLE', actualizado_en: now });
  });
  return escribirMovimientos_(ctx, movs, v.productos, v.nuevoSaldo);
}

/**
 * Asignar (o retirar) inventario de un bar. Admin general o del evento del bar.
 * data: { bar_id, modo: 'asignar'|'retirar', items:[{producto_id, cantidad}], abiertas:[botella_id], nota }
 */
function actionInventarioAsignar_(ctx, d) {
  const b = Db.byId('Bares', d.bar_id);
  if (!b) { requireAdmin_(ctx); throw new AppError('Bar no encontrado.', 'NOT_FOUND'); }
  requireAdminEvento_(ctx, b.evento_id);
  return withLock_(function () {
    const o = barOperable_(d.bar_id);
    const retirar = d.modo === 'retirar';
    const nota = String(d.nota || '').trim();
    if (retirar && !nota) throw new AppError('Indique el motivo del retiro.', 'VALIDATION');
    const ref = nextId_(retirar ? 'RET' : 'ASG');
    const rows = moverInventarioBar_(ctx, {
      tipo: retirar ? 'RETIRO' : 'ASIGNACION', bar: o.bar, ev: o.ev,
      items: d.items, abiertas: d.abiertas, ref_tipo: retirar ? 'RETIRO' : 'ASIGNACION', ref_id: ref, motivo: nota
    });
    return { ref: ref, movimientos: rows.length };
  });
}

/** Lo entregado a un bar + historial de entregas. Admin del evento o cajera del bar. */
function actionInventarioBar_(ctx, d) {
  const bar = requireAccesoBar_(ctx, d.bar_id);
  const ev = Db.byId('Eventos', bar.evento_id);
  const jornada = Db.byId('Jornadas', jornadaActualId_(ev));
  const ent = entregadoBar_(bar.id, jornada.id);
  const prods = {};
  Db.all('Productos').forEach(function (p) { prods[p.id] = p; });

  const productos = Object.keys(ent).map(function (pid) {
    const p = prods[pid] || { nombre: pid };
    return Object.assign({
      id: pid, nombre: p.nombre, tipo: p.tipo, unidad: p.unidad, presentacion: p.presentacion,
      tragos_por_botella: p.tragos_por_botella, unidades_por_caja: Number(p.unidades_por_caja) || 1
    }, ent[pid]);
  }).filter(function (p) { return p.total !== 0 || p.inicial !== 0 || p.reposicion !== 0 || p.transferido !== 0; })
    .sort(function (a, b) { return String(a.tipo).localeCompare(b.tipo) || String(a.nombre).localeCompare(String(b.nombre), 'es'); });

  // Historial agrupado por operación (ref_id)
  const grupos = {};
  const orden = [];
  Db.all('Movimientos').forEach(function (m) {
    if (m.bar_id !== bar.id || TIPOS_ENTREGA.indexOf(m.tipo) === -1 || m.jornada_id !== jornada.id) return;
    const key = m.ref_id || m.id;
    if (!grupos[key]) {
      grupos[key] = { ref: key, tipo: m.tipo, fecha: m.fecha, usuario: m.usuario_nombre, motivo: m.motivo, items: [] };
      orden.push(key);
    }
    grupos[key].items.push({
      producto: prods[m.producto_id] ? prods[m.producto_id].nombre : m.producto_id,
      cantidad: round4_(-Number(m.cantidad)), abierta: !!m.botella_abierta_id,
      unidades_por_caja: Number((prods[m.producto_id] || {}).unidades_por_caja) || 1
    });
  });

  return {
    bar: limpio_(bar),
    evento: { id: ev.id, nombre: ev.nombre, fecha: ev.fecha, estado: ev.estado },
    jornada: { id: jornada.id, nombre: jornada.nombre },
    productos: productos,
    historial: orden.reverse().map(function (k) { return grupos[k]; })
  };
}
