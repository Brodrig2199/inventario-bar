/**
 * INVENTARIO INICIAL DEL EVENTO ("con esto arrancamos")
 * El admin general cuenta el depósito y escribe la cantidad REAL de cada producto. El stock no se pisa: la diferencia
 * con lo que decía la app se registra como movimiento (AJUSTE con motivo, o INICIAL si el producto nunca tuvo stock).
 * La cantidad contada queda guardada en InventarioInicial y desde ahí se miden las entradas y el consumo del evento.
 * Se puede repetir para corregir mientras el evento no haya entregado nada a los bares. Los conteos anteriores quedan
 * en la hoja; Eventos.inicio_id apunta al vigente.
 */

/** Por qué ya no se puede contar, o '' si todavía se puede. */
function bloqueoInicial_(ev) {
  if (ev.estado === 'FINALIZADO') return 'El evento está finalizado.';
  if (Db.all('Movimientos').some(function (m) { return m.evento_id === ev.id; })) {
    return 'Ya se entregó producto a los bares. Las correcciones se hacen en Depósito → Ajustar.';
  }
  return '';
}

/** Arrancó + entró − consumido − en bares ± otros = depósito, por producto (en unidades o botellas equivalentes). */
function balanceEvento_(ev) {
  const jornadas = Db.all('Jornadas').filter(function (j) { return j.evento_id === ev.id; })
    .sort(function (a, b) { return Number(a.orden) - Number(b.orden); });
  const movs = Db.all('Movimientos');
  const desde = ventanaJornada_(jornadas[0]).desde;
  const hasta = ev.estado === 'FINALIZADO' ? ventanaJornada_(jornadas[jornadas.length - 1]).hasta : '';
  const ini = stockHasta_(movs, desde);
  const fin = stockHasta_(movs, hasta);
  const suma = function (o, pid, n) { o[pid] = round4_((o[pid] || 0) + Number(n || 0)); };
  const entradas = {}, consumido = {}, bares = {};
  movs.forEach(function (m) {
    const n = numMov_(m.id);
    if (n > desde && (hasta === '' || n <= hasta) && (m.tipo === 'INICIAL' || m.tipo === 'ENTRADA')) suma(entradas, m.producto_id, m.cantidad);
  });
  const cierres = {};
  Db.all('Cierres').forEach(function (c) { if (c.evento_id === ev.id && c.estado === 'VIGENTE') cierres[c.id] = true; });
  Db.all('CierreDetalle').forEach(function (l) { if (cierres[l.cierre_id] && l.tipo !== 'SERVICIO') suma(consumido, l.producto_id, l.consumo === '' ? l.vendido : l.consumo); });
  const jornadaId = jornadaActualId_(ev);
  Db.all('Bares').forEach(function (b) {
    if (b.evento_id !== ev.id || b.estado === 'CERRADO') return;
    const ent = entregadoBar_(b.id, jornadaId);
    Object.keys(ent).forEach(function (pid) { suma(bares, pid, ent[pid].total); });
  });
  return Db.all('Productos').filter(function (p) {
    return p.tipo !== 'SERVICIO' && (ini[p.id] || fin[p.id] || entradas[p.id] || consumido[p.id] || bares[p.id]);
  }).map(function (p) {
    const x = { id: p.id, nombre: p.nombre, tipo: p.tipo, unidad: p.unidad, presentacion: p.presentacion,
      inicial: ini[p.id] || 0, entradas: entradas[p.id] || 0, consumido: consumido[p.id] || 0, en_bares: bares[p.id] || 0, final: fin[p.id] || 0 };
    x.otros = round4_(x.final - x.inicial - x.entradas + x.consumido + x.en_bares);
    return x;
  }).sort(function (a, b) { return String(a.tipo).localeCompare(b.tipo) || String(a.nombre).localeCompare(String(b.nombre), 'es'); });
}

/** Solo admin general. data: { evento_id } */
function actionInicialGet_(ctx, d) {
  requireAdmin_(ctx);
  const ev = Db.byId('Eventos', d.evento_id);
  if (!ev) throw new AppError('Evento no encontrado.', 'NOT_FOUND');
  jornadaActualId_(ev);
  const bloqueo = bloqueoInicial_(ev);
  return {
    evento: { id: ev.id, nombre: ev.nombre, fecha: ev.fecha, estado: ev.estado },
    confirmado: ev.inicio_id ? { id: ev.inicio_id, en: ev.inicio_en, nombre: ev.inicio_nombre } : null,
    bloqueo: bloqueo,
    productos: bloqueo ? [] : actionDepositoStock_(ctx).productos.map(function (p) {
      return { id: p.id, nombre: p.nombre, tipo: p.tipo, unidad: p.unidad, presentacion: p.presentacion, unidades_por_caja: p.unidades_por_caja,
        cantidad: p.cantidad, abiertas: p.abiertas.map(function (b) { return b.fraccion; }) };
    }),
    balance: ev.inicio_id || bloqueo ? balanceEvento_(ev) : []
  };
}

/**
 * Guarda el conteo y arranca el evento con él. Solo admin general.
 * data: { evento_id, nota?, items: [{ producto_id, sistema (lo que mostraba la pantalla), cantidad (lo contado) }] }
 * Un producto que no venga en items queda como está. Las botellas abiertas se corrigen en Depósito.
 */
function actionInicialConfirmar_(ctx, d) {
  requireAdmin_(ctx);
  return withLock_(function () {
    const ev = Db.byId('Eventos', d.evento_id);
    if (!ev) throw new AppError('Evento no encontrado.', 'NOT_FOUND');
    if (Db.headers('Eventos').indexOf('inicio_id') === -1) throw new AppError('Falta la columna "inicio_id" en Eventos. Ejecute setup() en Apps Script.', 'CONFIG');
    Db.sheet('InventarioInicial'); // si falta la hoja, avisar antes de mover nada
    const bloqueo = bloqueoInicial_(ev);
    if (bloqueo) throw new AppError(bloqueo, 'VALIDATION');
    jornadaActualId_(ev);

    const conMovs = {};
    Db.all('Movimientos').forEach(function (m) { conMovs[m.producto_id] = true; });
    const antes = {};
    actionDepositoStock_(ctx).productos.forEach(function (p) { antes[p.id] = p; });
    const contado = {};
    const id = nextId_('CNT');
    const nota = textoLibre_(d.nota, 200);
    const movs = [];
    (Array.isArray(d.items) ? d.items : []).forEach(function (it) {
      const p = Db.byId('Productos', it.producto_id);
      if (!p || !antes[p.id]) throw new AppError('Producto no válido en el conteo. Actualice la pantalla.', 'VALIDATION');
      if (contado[p.id] !== undefined) throw new AppError(p.nombre + ' aparece dos veces.', 'VALIDATION');
      const c = num_(it.cantidad, 'Cantidad de ' + p.nombre, { min: 0, int: true });
      if (Number(it.sistema) !== antes[p.id].cantidad) {
        throw new AppError('El depósito cambió mientras contaba (' + p.nombre + ': ahora la app dice ' + antes[p.id].cantidad + '). Actualice la pantalla y revise.', 'STOCK_CAMBIO');
      }
      contado[p.id] = c;
      const dif = c - antes[p.id].cantidad;
      if (!dif) return;
      const costo = costoUnitario_(p);
      movs.push({
        tipo: conMovs[p.id] ? 'AJUSTE' : 'INICIAL', producto_id: p.id, cerradas: dif, origen: dif > 0 ? 'CONTEO_INICIAL' : 'DEPOSITO', destino: dif > 0 ? 'DEPOSITO' : 'CONTEO_INICIAL',
        ref_tipo: 'CONTEO_INICIAL', ref_id: id, motivo: 'Conteo inicial – ' + ev.nombre + (nota ? ' · ' + nota : ''), costo_unitario: costo === null ? '' : costo
      });
    });
    registrarMovimientos_(ctx, movs);

    const now = nowStr_();
    Db.insertMany('InventarioInicial', Object.keys(antes).map(function (pid) {
      const a = antes[pid];
      const c = contado[pid] === undefined ? a.cantidad : contado[pid];
      return { conteo_id: id, evento_id: ev.id, producto_id: pid, producto_nombre: a.nombre, cantidad: c, abiertas_equiv: a.abiertas_equiv, segun_app: a.cantidad,
        diferencia: c - a.cantidad, contado_por: ctx.email, contado_nombre: ctx.nombre, contado_en: now };
    }));
    // El evento empieza a medirse aquí: lo anterior (compras previas, este ajuste) forma parte del inicial
    const seq = seqMov_();
    Db.all('Jornadas').forEach(function (j) {
      if (j.evento_id === ev.id) Db.update('Jornadas', j, j.estado === 'CERRADA' ? { mov_desde: seq, mov_hasta: seq } : { mov_desde: seq });
    });
    const correccion = !!ev.inicio_id;
    Db.update('Eventos', ev, { inicio_id: id, inicio_en: now, inicio_por: ctx.email, inicio_nombre: ctx.nombre });
    bitacora_(ctx, correccion ? 'INVENTARIO_INICIAL_CORREGIDO' : 'INVENTARIO_INICIAL', 'Eventos', ev.id, { conteo: id, diferencias: movs.length, nota: nota });
    bumpVersion_(ev.id);
    return { id: id, diferencias: movs.length };
  });
}
