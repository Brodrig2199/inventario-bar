/**
 * SOLICITUDES DE REPOSICIÓN (tipo comanda)
 * Cajera pide → admin del evento aprueba y envía (puede mandar menos de lo pedido) o rechaza → el bar confirma que recibió.
 * Estados: PENDIENTE → EN_CAMINO → RECIBIDA, o PENDIENTE → RECHAZADA | CANCELADA (la cajera la anula antes de que la atiendan).
 * DESPACHADA = despachos anteriores a la confirmación del bar; cuentan como terminados.
 * Lo enviado se registra como REPOSICION al aprobar: sale del depósito y suma a lo entregado al bar. Por eso el bar no se
 * puede cerrar con envíos sin confirmar.
 */
const ESTADOS_ENVIADA = ['EN_CAMINO', 'RECIBIDA', 'DESPACHADA'];

/** Envíos que un bar todavía no confirma. */
function enCaminoBar_(barId) {
  return Db.all('Solicitudes').filter(function (s) { return s.bar_id === barId && s.estado === 'EN_CAMINO'; }).length;
}

/** Para cambiar de jornada o finalizar no puede quedar mercancía sin confirmar. */
function sinEnviosEnCamino_(eventoId) {
  const n = Db.all('Solicitudes').filter(function (s) { return s.evento_id === eventoId && s.estado === 'EN_CAMINO'; }).length;
  if (n) throw new AppError('Hay ' + n + ' envío(s) en camino sin confirmar. El bar debe marcarlos como recibidos (o hágalo usted en el panel del evento).', 'VALIDATION');
}

function detalleSolicitudes_(ids) {
  const set = {};
  ids.forEach(function (id) { set[id] = []; });
  const prods = {};
  Db.all('Productos').forEach(function (p) { prods[p.id] = p; });
  Db.all('SolicitudDetalle').forEach(function (d) {
    if (!set[d.solicitud_id]) return;
    const p = prods[d.producto_id] || {};
    set[d.solicitud_id].push({
      producto_id: d.producto_id, nombre: p.nombre || d.producto_id, tipo: p.tipo, unidad: p.unidad, presentacion: p.presentacion,
      unidades_por_caja: Number(p.unidades_por_caja) || 1,
      cant_pedida: Number(d.cant_pedida), cant_despachada: d.cant_despachada === '' ? null : Number(d.cant_despachada)
    });
  });
  return set;
}

function solicitudPublica_(s, detalle, bares) {
  const o = limpio_(s);
  o.bar_nombre = bares[s.bar_id] || s.bar_id;
  o.items = detalle[s.id] || [];
  o.parcial = ESTADOS_ENVIADA.indexOf(s.estado) !== -1 && o.items.some(function (i) { return i.cant_despachada !== i.cant_pedida; });
  return o;
}

/** Cajera crea una solicitud. data: { bar_id, items:[{producto_id, cantidad}], nota } */
function actionSolicitudesCrear_(ctx, d) {
  return withLock_(function () {
    const bar = requireCajera_(ctx, d.bar_id);
    barOperable_(bar.id);
    const items = Array.isArray(d.items) ? d.items : [];
    const vistos = {};
    const lineas = [];
    items.forEach(function (it) {
      const p = Db.byId('Productos', it.producto_id);
      if (!p || !isTrue_(p.activo) || p.tipo === 'SERVICIO') throw new AppError('Producto no disponible para pedir.', 'VALIDATION');
      const c = num_(it.cantidad, 'Cantidad de ' + p.nombre, { min: 0, int: true });
      if (c === 0) return;
      if (c > 9999) throw new AppError('Cantidad demasiado alta para ' + p.nombre + '.', 'VALIDATION');
      if (vistos[p.id]) throw new AppError(p.nombre + ' aparece dos veces.', 'VALIDATION');
      vistos[p.id] = true;
      lineas.push({ producto_id: p.id, cant_pedida: c });
    });
    if (!lineas.length) throw new AppError('Agregue al menos un producto a la solicitud.', 'VALIDATION');

    const s = Db.insert('Solicitudes', {
      id: nextId_('SOL'), evento_id: bar.evento_id, bar_id: bar.id, estado: 'PENDIENTE',
      jornada_id: jornadaActualId_(Db.byId('Eventos', bar.evento_id)),
      nota: textoLibre_(d.nota, 300),
      solicitado_por: ctx.email, solicitado_nombre: ctx.nombre, solicitado_en: nowStr_(),
      atendido_por: '', atendido_nombre: '', atendido_en: '', motivo_rechazo: '', nota_despacho: ''
    });
    Db.insertMany('SolicitudDetalle', lineas.map(function (l) {
      return { solicitud_id: s.id, producto_id: l.producto_id, cant_pedida: l.cant_pedida, cant_despachada: '' };
    }));
    avisar_(ctx, { evento_id: bar.evento_id }, { titulo: bar.nombre + ' pide insumos', texto: textoItems_(lineas.map(function (l) { return { producto_id: l.producto_id, pedido: l.cant_pedida }; })) + (s.nota ? ' · ' + s.nota : ''), url: '#/evento/' + bar.evento_id, tag: s.id });
    bumpVersion_(bar.evento_id);
    return { id: s.id };
  });
}

/**
 * Lista solicitudes.
 * data: { bar_id } (cajera de ese bar o admin del evento) | { evento_id } (admin del evento)
 *       estado? , limite? (atendidas más recientes; las pendientes y las que van en camino siempre vienen todas)
 * Para admins incluye `deposito`: stock disponible por producto y botellas abiertas (para decidir el despacho).
 */
function actionSolicitudesListar_(ctx, d) {
  let filtro;
  let esAdminEv;
  let eventoId;
  if (d.bar_id) {
    const bar = requireAccesoBar_(ctx, d.bar_id);
    esAdminEv = esAdminEvento_(ctx, bar.evento_id);
    eventoId = bar.evento_id;
    filtro = function (s) { return s.bar_id === bar.id; };
  } else {
    requireAdminEvento_(ctx, d.evento_id);
    esAdminEv = true;
    eventoId = d.evento_id;
    filtro = function (s) { return s.evento_id === d.evento_id; };
  }
  // Las atendidas se muestran solo de la jornada actual
  const jActual = jornadaActualId_(Db.byId('Eventos', eventoId));
  const limite = Math.min(Number(d.limite) || 30, 200);
  const todas = Db.all('Solicitudes').filter(filtro);
  const pendientes = todas.filter(function (s) { return s.estado === 'PENDIENTE'; });
  const enCamino = todas.filter(function (s) { return s.estado === 'EN_CAMINO'; });
  const ultima = function (s) { return String(s.recibido_en || s.atendido_en || s.solicitado_en); };
  const atendidas = todas.filter(function (s) { return s.estado !== 'PENDIENTE' && s.estado !== 'EN_CAMINO' && s.jornada_id === jActual; })
    .sort(function (a, b) { return ultima(b).localeCompare(ultima(a)); })
    .slice(0, limite);
  const lista = pendientes.concat(enCamino, atendidas);
  const detalle = detalleSolicitudes_(lista.map(function (s) { return s.id; }));
  const bares = {};
  Db.all('Bares').forEach(function (b) { bares[b.id] = b.nombre; });

  const out = {
    pendientes: pendientes.sort(function (a, b) { return String(a.solicitado_en).localeCompare(String(b.solicitado_en)); })
      .map(function (s) { return solicitudPublica_(s, detalle, bares); }),
    en_camino: enCamino.sort(function (a, b) { return String(a.atendido_en).localeCompare(String(b.atendido_en)); })
      .map(function (s) { return solicitudPublica_(s, detalle, bares); }),
    atendidas: atendidas.map(function (s) { return solicitudPublica_(s, detalle, bares); }),
    serverTime: nowStr_()
  };
  if (esAdminEv) {
    const dep = {};
    Db.all('Deposito').forEach(function (r) { dep[r.producto_id] = { cantidad: Number(r.cantidad || 0), abiertas: [] }; });
    Db.all('BotellasAbiertas').forEach(function (b) {
      if (b.ubicacion !== 'DEPOSITO' || b.estado !== 'DISPONIBLE') return;
      (dep[b.producto_id] = dep[b.producto_id] || { cantidad: 0, abiertas: [] }).abiertas.push({ id: b.id, fraccion: Number(b.fraccion) });
    });
    out.deposito = dep;
  }
  return out;
}

/** Cantidad de pendientes por evento (para avisos en el inicio). */
function actionSolicitudesResumen_(ctx) {
  const visibles = {};
  ctx.eventos.forEach(function (e) { if (esAdminEvento_(ctx, e.id)) visibles[e.id] = 0; });
  Db.all('Solicitudes').forEach(function (s) {
    if (s.estado === 'PENDIENTE' && s.evento_id in visibles) visibles[s.evento_id]++;
  });
  return visibles;
}

function solicitudPendiente_(id) {
  const s = Db.byId('Solicitudes', id);
  if (!s) throw new AppError('Solicitud no encontrada.', 'NOT_FOUND');
  if (s.estado !== 'PENDIENTE') {
    throw new AppError('Esta solicitud ya fue ' + (ESTADOS_ENVIADA.indexOf(s.estado) !== -1 ? 'despachada' : s.estado.toLowerCase()) + (s.atendido_nombre ? ' por ' + s.atendido_nombre : '') + '.', 'YA_ATENDIDA');
  }
  return s;
}

/**
 * Aprobar y enviar. data: { id, items:[{producto_id, cantidad}], abiertas:[botella_id], nota }
 * Las cantidades pueden diferir de lo pedido (incluso 0 en alguna línea).
 */
function actionSolicitudesDespachar_(ctx, d) {
  return withLock_(function () {
    const s = solicitudPendiente_(d.id);
    requireAdminEvento_(ctx, s.evento_id);
    if (Db.headers('Solicitudes').indexOf('recibido_en') === -1) throw new AppError('Faltan columnas en Solicitudes. Ejecute setup() en Apps Script.', 'CONFIG');
    const o = barOperable_(s.bar_id);
    const lineas = Db.all('SolicitudDetalle').filter(function (x) { return x.solicitud_id === s.id; });
    const cant = {};
    (d.items || []).forEach(function (it) { cant[it.producto_id] = it.cantidad; });
    Object.keys(cant).forEach(function (pid) {
      if (!lineas.some(function (l) { return l.producto_id === pid; })) throw new AppError('Producto que no está en la solicitud.', 'VALIDATION');
    });
    const items = lineas.map(function (l) {
      const v = cant[l.producto_id] === undefined ? l.cant_pedida : cant[l.producto_id];
      return { producto_id: l.producto_id, cantidad: v === '' ? 0 : v };
    });

    // Mueve inventario (valida stock; todo o nada). Lanza si no hay nada que despachar.
    moverInventarioBar_(ctx, {
      tipo: 'REPOSICION', bar: o.bar, ev: o.ev, items: items, abiertas: d.abiertas || [],
      ref_tipo: 'SOLICITUD', ref_id: s.id, motivo: String(d.nota || '').trim()
    });

    lineas.forEach(function (l) {
      const it = items.find(function (i) { return i.producto_id === l.producto_id; });
      Db.update('SolicitudDetalle', l, { cant_despachada: Number(it.cantidad) });
    });
    Db.update('Solicitudes', s, {
      estado: 'EN_CAMINO', atendido_por: ctx.email, atendido_nombre: ctx.nombre, atendido_en: nowStr_(),
      nota_despacho: String(d.nota || '').trim().slice(0, 300)
    });
    avisar_(ctx, { bar_id: s.bar_id }, { titulo: '🚚 Va en camino a ' + o.bar.nombre, texto: textoItems_(lineas.map(function (l) { return { producto_id: l.producto_id, pedido: Number(l.cant_pedida), enviado: Number(l.cant_despachada) }; })) + '. Confirme cuando le llegue.', url: '#/bar/' + s.bar_id, tag: s.id });
    bumpVersion_(s.evento_id);
    return { id: s.id, estado: 'EN_CAMINO' };
  });
}

/**
 * El bar confirma que recibió el envío (el admin del evento puede hacerlo por él). No mueve inventario.
 * data: { id, nota? }  nota = algo que no llegó bien; la ve el administrador.
 */
function actionSolicitudesRecibir_(ctx, d) {
  return withLock_(function () {
    const s = Db.byId('Solicitudes', d.id);
    if (!s) throw new AppError('Solicitud no encontrada.', 'NOT_FOUND');
    requireAccesoBar_(ctx, s.bar_id);
    if (s.estado === 'RECIBIDA') throw new AppError('Este envío ya lo confirmó ' + s.recibido_nombre + '.', 'YA_ATENDIDA');
    if (s.estado !== 'EN_CAMINO') throw new AppError('Esta solicitud no está en camino.', 'VALIDATION');
    Db.update('Solicitudes', s, {
      estado: 'RECIBIDA', recibido_por: ctx.email, recibido_nombre: ctx.nombre, recibido_en: nowStr_(), nota_recepcion: textoLibre_(d.nota, 300)
    });
    avisar_(ctx, { evento_id: s.evento_id }, { titulo: '✔ ' + Db.byId('Bares', s.bar_id).nombre + ' recibió la mercancía', texto: s.nota_recepcion ? 'Ojo: ' + s.nota_recepcion : 'Confirmó ' + ctx.nombre + '.', url: '#/evento/' + s.evento_id, tag: s.id });
    bumpVersion_(s.evento_id);
    return { id: s.id, estado: 'RECIBIDA' };
  });
}

/** data: { id, motivo } */
function actionSolicitudesRechazar_(ctx, d) {
  return withLock_(function () {
    const s = solicitudPendiente_(d.id);
    requireAdminEvento_(ctx, s.evento_id);
    Db.update('Solicitudes', s, {
      estado: 'RECHAZADA', atendido_por: ctx.email, atendido_nombre: ctx.nombre, atendido_en: nowStr_(),
      motivo_rechazo: String(d.motivo || '').trim().slice(0, 300)
    });
    avisar_(ctx, { bar_id: s.bar_id }, { titulo: '✖ Pedido rechazado', texto: s.motivo_rechazo || 'Hable con el administrador del evento.', url: '#/bar/' + s.bar_id + '/solicitudes', tag: s.id });
    bumpVersion_(s.evento_id);
    return { id: s.id, estado: 'RECHAZADA' };
  });
}

/** La cajera anula su propia solicitud mientras sigue pendiente. */
function actionSolicitudesCancelar_(ctx, d) {
  return withLock_(function () {
    const s = solicitudPendiente_(d.id);
    requireCajera_(ctx, s.bar_id);
    Db.update('Solicitudes', s, {
      estado: 'CANCELADA', atendido_por: ctx.email, atendido_nombre: ctx.nombre, atendido_en: nowStr_()
    });
    bumpVersion_(s.evento_id);
    return { id: s.id, estado: 'CANCELADA' };
  });
}
