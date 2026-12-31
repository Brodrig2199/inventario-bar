/**
 * INVENTARIO INICIAL DE CADA JORNADA ("con esto arrancamos")
 * El admin general o el del evento cuenta el depósito y escribe la cantidad REAL de cada producto. El stock no se pisa: la diferencia
 * con lo que decía la app se registra como movimiento (AJUSTE con motivo, o INICIAL si el producto nunca tuvo stock).
 * La cantidad contada queda guardada en InventarioInicial y desde ahí se miden las entradas y el consumo de la jornada.
 * Se puede repetir para corregir mientras la jornada no haya entregado nada a los bares. Los conteos anteriores
 * quedan en la hoja; Jornadas.inicio_id apunta al vigente.
 */

/** Conteo con el que arrancó la jornada: { id, en, nombre } o null. */
function inicioJornada_(ev, j) {
  if (j.inicio_id) return { id: j.inicio_id, en: j.inicio_en, nombre: j.inicio_nombre };
  if (Number(j.orden) === 1 && ev.inicio_id) return { id: ev.inicio_id, en: ev.inicio_en, nombre: ev.inicio_nombre };
  return null;
}

/** ¿Se movió producto a los bares desde que la jornada empezó a medirse (al abrirla, contarla o reiniciar el inventario)? */
function jornadaConEntregas_(j) {
  const desde = ventanaJornada_(j).desde;
  return Db.all('Movimientos').some(function (m) { return m.jornada_id === j.id && m.evento_id === j.evento_id && numMov_(m.id) > desde; });
}

/** Jornada pedida (del evento) o la actual. */
function jornadaInicial_(ev, jornadaId) {
  const actual = jornadaActualId_(ev);
  const j = Db.byId('Jornadas', jornadaId || actual);
  if (!j || j.evento_id !== ev.id) throw new AppError('Jornada no encontrada en este evento.', 'NOT_FOUND');
  return j;
}

/** Por qué ya no se puede contar, o '' si todavía se puede. */
function bloqueoInicial_(ev, j) {
  if (ev.estado === 'FINALIZADO') return 'El evento está finalizado.';
  if (j.id !== jornadaActualId_(ev)) return 'Esta jornada ya está cerrada.';
  if (jornadaConEntregas_(j)) {
    return 'Ya se entregó producto a los bares en esta jornada. Las correcciones las hace el administrador general en Depósito → Ajustar.';
  }
  return '';
}

/** Arrancó + entró − consumido − en bares ± otros = depósito, por producto (en unidades o botellas equivalentes). */
function balanceJornada_(ev, j) {
  const movs = Db.all('Movimientos');
  const desde = ventanaJornada_(j).desde;
  const hasta = j.estado === 'CERRADA' || ev.estado === 'FINALIZADO' ? ventanaJornada_(j).hasta : '';
  const ini = stockHasta_(movs, desde);
  const fin = stockHasta_(movs, hasta);
  const suma = function (o, pid, n) { o[pid] = round4_((o[pid] || 0) + Number(n || 0)); };
  const entradas = {}, consumido = {}, bares = {};
  movs.forEach(function (m) {
    const n = numMov_(m.id);
    if (n > desde && (hasta === '' || n <= hasta) && (m.tipo === 'INICIAL' || m.tipo === 'ENTRADA')) suma(entradas, m.producto_id, m.cantidad);
  });
  const cierres = {};
  Db.all('Cierres').forEach(function (c) { if (c.evento_id === ev.id && c.jornada_id === j.id && c.estado === 'VIGENTE') cierres[c.id] = true; });
  Db.all('CierreDetalle').forEach(function (l) { if (cierres[l.cierre_id] && l.tipo !== 'SERVICIO') suma(consumido, l.producto_id, l.consumo === '' ? l.vendido : l.consumo); });
  const esActual = j.id === jornadaActualId_(ev);
  Db.all('Bares').forEach(function (b) {
    if (!esActual || b.evento_id !== ev.id || b.estado === 'CERRADO') return;
    const ent = entregadoBar_(b.id, j.id);
    Object.keys(ent).forEach(function (pid) { suma(bares, pid, ent[pid].total); });
  });
  return Db.all('Productos').filter(function (p) {
    return p.tipo !== 'SERVICIO' && (ini[p.id] || fin[p.id] || entradas[p.id] || consumido[p.id] || bares[p.id]);
  }).map(function (p) {
    const x = { id: p.id, nombre: p.nombre, tipo: p.tipo, unidad: p.unidad, presentacion: p.presentacion, unidades_por_caja: Number(p.unidades_por_caja) || 1,
      inicial: ini[p.id] || 0, entradas: entradas[p.id] || 0, consumido: consumido[p.id] || 0, en_bares: bares[p.id] || 0, final: fin[p.id] || 0 };
    x.otros = round4_(x.final - x.inicial - x.entradas + x.consumido + x.en_bares);
    return x;
  }).sort(function (a, b) { return String(a.tipo).localeCompare(b.tipo) || String(a.nombre).localeCompare(String(b.nombre), 'es'); });
}

/** Admin general o del evento. data: { evento_id, jornada_id? (vacío = la actual) } */
function actionInicialGet_(ctx, d) {
  requireAdminEvento_(ctx, d.evento_id);
  const ev = Db.byId('Eventos', d.evento_id);
  if (!ev) throw new AppError('Evento no encontrado.', 'NOT_FOUND');
  const j = jornadaInicial_(ev, d.jornada_id);
  const bloqueo = bloqueoInicial_(ev, j);
  const conteo = inicioJornada_(ev, j);
  return {
    jornada: { id: j.id, nombre: j.nombre, cerrada: j.estado === 'CERRADA' || ev.estado === 'FINALIZADO' },
    evento: { id: ev.id, nombre: ev.nombre, fecha: ev.fecha, estado: ev.estado },
    confirmado: conteo,
    bloqueo: bloqueo,
    productos: bloqueo ? [] : actionDepositoStock_(ctx).productos.map(function (p) {
      return { id: p.id, nombre: p.nombre, categoria: p.categoria, tipo: p.tipo, unidad: p.unidad, presentacion: p.presentacion, unidades_por_caja: p.unidades_por_caja,
        cantidad: p.cantidad, abiertas: p.abiertas.map(function (b) { return b.fraccion; }) };
    }),
    balance: conteo || bloqueo || !gestionaEvento_(ctx, ev.id) ? balanceJornada_(ev, j) : []
  };
}

/**
 * Guarda el conteo y arranca la jornada actual con él. Admin general o del evento.
 * data: { evento_id, jornada_id?, nota?, items: [{ producto_id, sistema (lo que mostraba la pantalla), cantidad (lo contado) }] }
 * Un producto que no venga en items queda como está. Las botellas abiertas se corrigen en Depósito.
 */
function actionInicialConfirmar_(ctx, d) {
  requireGestion_(ctx, d.evento_id);
  return withLock_(function () {
    const ev = Db.byId('Eventos', d.evento_id);
    if (!ev) throw new AppError('Evento no encontrado.', 'NOT_FOUND');
    if (Db.headers('Jornadas').indexOf('inicio_id') === -1 || Db.headers('InventarioInicial').indexOf('jornada_id') === -1) throw new AppError('Faltan columnas del inventario inicial por jornada. Ejecute setup() en Apps Script.', 'CONFIG');
    const j = jornadaInicial_(ev, d.jornada_id);
    const bloqueo = bloqueoInicial_(ev, j);
    if (bloqueo) throw new AppError(bloqueo, 'VALIDATION');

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
        ref_tipo: 'CONTEO_INICIAL', ref_id: id, motivo: 'Conteo inicial – ' + ev.nombre + ' – ' + j.nombre + (nota ? ' · ' + nota : ''), costo_unitario: costo === null ? '' : costo
      });
    });
    registrarMovimientos_(ctx, movs);

    const now = nowStr_();
    Db.insertMany('InventarioInicial', Object.keys(antes).map(function (pid) {
      const a = antes[pid];
      const c = contado[pid] === undefined ? a.cantidad : contado[pid];
      return { conteo_id: id, evento_id: ev.id, producto_id: pid, producto_nombre: a.nombre, cantidad: c, abiertas_equiv: a.abiertas_equiv, segun_app: a.cantidad,
        diferencia: c - a.cantidad, contado_por: ctx.email, contado_nombre: ctx.nombre, contado_en: now, jornada_id: j.id };
    }));
    const correccion = !!inicioJornada_(ev, j);
    // La jornada empieza a medirse aquí: lo anterior (compras previas, este ajuste) forma parte del inicial
    Db.update('Jornadas', j, { mov_desde: seqMov_(), inicio_id: id, inicio_en: now, inicio_por: ctx.email, inicio_nombre: ctx.nombre });
    bitacora_(ctx, correccion ? 'INVENTARIO_INICIAL_CORREGIDO' : 'INVENTARIO_INICIAL', 'Jornadas', j.id, { evento: ev.nombre, jornada: j.nombre, conteo: id, diferencias: movs.length, nota: nota });
    bumpVersion_(ev.id);
    return { id: id, diferencias: movs.length };
  });
}
