/**
 * CIERRE DE BAR, REAPERTURA Y REPORTES DE VENTA
 *
 * Por producto:
 *   UNIDAD : vendido = entregado − devuelto ; paquetes = ⌊vendido ÷ unidades_por_venta⌋ ; venta = paquetes × precio
 *            (unidades_por_venta = 1 → se venden sueltas; las que no completan un paquete se informan como "sueltas")
 *   BOTELLA: devuelto = cerradas + Σ fracciones de las abiertas
 *            botellas vendidas = entregado − devuelto
 *            tragos = ⌊botellas vendidas × tragos_por_botella⌋   (redondeo hacia abajo)
 *            venta = tragos × precio_trago
 * Precios: los del bar > los del evento > el precio base del producto (ver Precios.gs).
 * Costo: se guarda el costo unitario vigente al cerrar (solo lo ve el admin general).
 * Lo devuelto regresa al depósito (las abiertas como botellas parciales).
 * El bar queda CERRADO; solo el administrador general puede reabrirlo.
 */

const EPS = 1e-9;
function round2_(n) { return Math.round(Number(n) * 100) / 100; }

/**
 * Calcula un cierre sin guardar.
 * conteo: { producto_id: { cerradas: n, fracciones: [0.5, 0.25, ...] } }  (para UNIDAD solo "cerradas" = unidades)
 */
function calcularCierre_(bar, conteo, dineroReportado) {
  conteo = conteo || {};
  const ent = entregadoBar_(bar.id);
  const prods = {};
  Db.all('Productos').forEach(function (p) { prods[p.id] = p; });
  const precios = preciosResueltos_(bar.evento_id, bar.id);

  Object.keys(conteo).forEach(function (pid) {
    const c = conteo[pid] || {};
    const algo = Number(c.cerradas || 0) || (c.fracciones || []).length;
    if (algo && !(ent[pid] && ent[pid].total > 0)) {
      throw new AppError('Se contó ' + (prods[pid] ? prods[pid].nombre : pid) + ', pero ese producto no fue entregado a este bar.', 'VALIDATION');
    }
  });

  const lineas = [];
  Object.keys(ent).forEach(function (pid) {
    const e = ent[pid];
    if (!(e.total > 0)) return;
    const p = prods[pid];
    const pr = precios[pid];
    const cu = costoUnitario_(p);
    const c = conteo[pid] || {};
    const base = {
      producto_id: pid, nombre: p.nombre, tipo: p.tipo, unidad: p.unidad, presentacion: p.presentacion,
      entregado_inicial: e.inicial, entregado_reposicion: round4_(e.reposicion - e.retiro), entregado_total: e.total
    };
    if (p.tipo === 'UNIDAD') {
      const dev = num_(c.cerradas === undefined || c.cerradas === '' ? 0 : c.cerradas, 'Devuelto de ' + p.nombre, { min: 0, int: true });
      if (dev > e.total) throw new AppError(p.nombre + ': no se puede devolver ' + dev + ', solo se entregaron ' + e.total + '.', 'VALIDATION');
      const vendido = e.total - dev;
      const precio = Number(pr.precio_unidad) || 0;
      const upv = Number(pr.unidades_por_venta) || 1;
      const paquetes = Math.floor(vendido / upv + EPS);
      lineas.push(Object.assign(base, {
        dev_cerradas: dev, dev_fracciones: [], dev_total: dev, vendido: vendido,
        tragos_por_botella: '', tragos_vendidos: '', precio_aplicado: precio, monto: round2_(paquetes * precio),
        unidades_por_venta: upv, paquetes_vendidos: paquetes, unidades_sueltas: vendido - paquetes * upv,
        costo_unitario: cu === null ? '' : cu, costo_total: cu === null ? '' : round2_(vendido * cu)
      }));
    } else {
      const cerr = num_(c.cerradas === undefined || c.cerradas === '' ? 0 : c.cerradas, 'Botellas cerradas devueltas de ' + p.nombre, { min: 0, int: true });
      const fr = (Array.isArray(c.fracciones) ? c.fracciones : []).map(function (f) {
        const x = round4_(num_(f, 'Fracción de ' + p.nombre, {}));
        if (!(x >= 0 && x < 1)) throw new AppError(p.nombre + ': cada botella abierta debe tener entre 0 y menos de 1 (ej. 0.25, 0.5, 0.75).', 'VALIDATION');
        return x;
      });
      if (cerr > e.cerradas) {
        throw new AppError(p.nombre + ': se devuelven ' + cerr + ' cerradas, pero solo se entregaron ' + e.cerradas + ' cerradas.', 'VALIDATION');
      }
      const maxAbiertas = e.cerradas - cerr + e.abiertas.length;
      if (fr.length > maxAbiertas) {
        throw new AppError(p.nombre + ': hay ' + fr.length + ' botellas abiertas contadas, pero como máximo puede haber ' + maxAbiertas + '.', 'VALIDATION');
      }
      const devTotal = round4_(cerr + fr.reduce(function (s, f) { return s + f; }, 0));
      if (devTotal > e.total + EPS) {
        throw new AppError(p.nombre + ': lo devuelto (' + devTotal + ') supera lo entregado (' + e.total + ').', 'VALIDATION');
      }
      const vendido = round4_(e.total - devTotal);
      const tpb = Number(p.tragos_por_botella) || 0;
      const tragos = Math.floor(vendido * tpb + EPS);
      const precio = Number(pr.precio_trago) || 0;
      lineas.push(Object.assign(base, {
        dev_cerradas: cerr, dev_fracciones: fr, dev_total: devTotal, vendido: vendido,
        tragos_por_botella: tpb, tragos_vendidos: tragos, precio_aplicado: precio, monto: round2_(tragos * precio),
        unidades_por_venta: '', paquetes_vendidos: '', unidades_sueltas: '',
        costo_unitario: cu === null ? '' : cu, costo_total: cu === null ? '' : round2_(vendido * cu)
      }));
    }
  });
  lineas.sort(function (a, b) { return String(a.tipo).localeCompare(b.tipo) || String(a.nombre).localeCompare(String(b.nombre), 'es'); });

  const total = round2_(lineas.reduce(function (s, l) { return s + l.monto; }, 0));
  let dinero = '';
  let diferencia = '';
  if (dineroReportado !== undefined && dineroReportado !== null && String(dineroReportado).trim() !== '') {
    dinero = round2_(num_(dineroReportado, 'Dinero reportado en caja', { min: 0 }));
    diferencia = round2_(dinero - total);
  }
  return { lineas: lineas, total_venta: total, dinero_reportado: dinero, diferencia: diferencia };
}

function barParaCierre_(ctx, barId) {
  const bar = Db.byId('Bares', barId);
  if (!bar) throw new AppError('Bar no encontrado.', 'NOT_FOUND');
  requireAdminEvento_(ctx, bar.evento_id);
  return bar;
}

/** Vista previa (no guarda). data: { bar_id, conteo, dinero_reportado } */
function sinCostos_(ctx, lineas) {
  if (!ctx.esAdmin) lineas.forEach(function (l) { delete l.costo_unitario; delete l.costo_total; });
  return lineas;
}

function actionCierresPreview_(ctx, d) {
  const bar = barParaCierre_(ctx, d.bar_id);
  barOperable_(bar.id);
  const calc = calcularCierre_(bar, d.conteo, d.dinero_reportado);
  sinCostos_(ctx, calc.lineas);
  return calc;
}

/** Confirma el cierre. data: { bar_id, conteo, dinero_reportado, observaciones } */
function actionCierresConfirmar_(ctx, d) {
  return withLock_(function () {
    const bar = barParaCierre_(ctx, d.bar_id);
    const o = barOperable_(bar.id);
    const pend = Db.all('Solicitudes').filter(function (s) { return s.bar_id === bar.id && s.estado === 'PENDIENTE'; }).length;
    if (pend) throw new AppError(bar.nombre + ' tiene ' + pend + ' solicitud(es) pendiente(s). Despáchelas o rechácelas antes de cerrar.', 'VALIDATION');

    const calc = calcularCierre_(bar, d.conteo, d.dinero_reportado);
    const now = nowStr_();
    const cierreId = nextId_('CIE');
    const version = Db.all('Cierres').filter(function (c) { return c.bar_id === bar.id; }).length + 1;

    // Movimientos de devolución (las abiertas devueltas se convierten en botellas parciales del depósito)
    const movs = [];
    const nuevasAbiertas = [];
    const base = { tipo: 'DEVOLUCION', origen: bar.id, destino: 'DEPOSITO', evento_id: bar.evento_id, bar_id: bar.id, ref_tipo: 'CIERRE', ref_id: cierreId, motivo: 'Cierre ' + bar.nombre };
    calc.lineas.forEach(function (l) {
      if (l.dev_cerradas > 0) movs.push(Object.assign({}, base, { producto_id: l.producto_id, cerradas: l.dev_cerradas }));
      l.dev_fracciones.forEach(function (f) {
        if (!(f > 0)) return; // botella vacía: no vuelve nada
        const id = nextId_('BA');
        nuevasAbiertas.push({ id: id, producto_id: l.producto_id, fraccion: f, ubicacion: 'DEPOSITO', estado: 'DISPONIBLE', origen_cierre_id: cierreId, fecha: now, actualizado_en: now, cierre_consumo_id: '' });
        movs.push(Object.assign({}, base, { producto_id: l.producto_id, fraccion: f, botella_abierta_id: id }));
      });
    });
    const v = movs.length ? validarMovimientos_(movs) : null;

    // Las abiertas que estaban en el bar quedan contadas en este cierre
    Db.all('BotellasAbiertas').forEach(function (b) {
      if (b.ubicacion === bar.id && b.estado === 'ASIGNADA') {
        Db.update('BotellasAbiertas', b, { estado: 'CONSUMIDA', cierre_consumo_id: cierreId, actualizado_en: now });
      }
    });
    if (nuevasAbiertas.length) Db.insertMany('BotellasAbiertas', nuevasAbiertas);
    if (movs.length) escribirMovimientos_(ctx, movs, v.productos, v.nuevoSaldo);

    Db.insert('Cierres', {
      id: cierreId, evento_id: bar.evento_id, bar_id: bar.id, version: version, estado: 'VIGENTE',
      total_venta: calc.total_venta, dinero_reportado: calc.dinero_reportado, diferencia: calc.diferencia,
      observaciones: String(d.observaciones || '').trim().slice(0, 500),
      cerrado_por: ctx.email, cerrado_nombre: ctx.nombre, cerrado_en: now,
      anulado_por: '', anulado_nombre: '', anulado_en: '', motivo_anulacion: ''
    });
    Db.insertMany('CierreDetalle', calc.lineas.map(function (l) {
      return {
        cierre_id: cierreId, producto_id: l.producto_id, tipo: l.tipo,
        entregado_inicial: l.entregado_inicial, entregado_reposicion: l.entregado_reposicion, entregado_total: l.entregado_total,
        dev_cerradas: l.dev_cerradas, dev_fracciones: l.dev_fracciones.join(';'), dev_total: l.dev_total, vendido: l.vendido,
        tragos_por_botella: l.tragos_por_botella, tragos_vendidos: l.tragos_vendidos, precio_aplicado: l.precio_aplicado, monto: l.monto,
        unidades_por_venta: l.unidades_por_venta, paquetes_vendidos: l.paquetes_vendidos, unidades_sueltas: l.unidades_sueltas,
        costo_unitario: l.costo_unitario, costo_total: l.costo_total
      };
    }));
    Db.update('Bares', bar, { estado: 'CERRADO', cierre_vigente_id: cierreId });
    bitacora_(ctx, 'CIERRE', 'Bares', bar.id, {
      cierre: cierreId, version: version, evento: o.ev.nombre, bar: bar.nombre, total: calc.total_venta,
      texto: ctx.nombre + ' cerró ' + bar.nombre + ' – ' + o.ev.nombre + ' – ' + now
    });
    bumpVersion_(bar.evento_id);
    bumpPermisos_(); // el estado del bar forma parte del contexto de cada usuario
    return { id: cierreId, version: version, total_venta: calc.total_venta, diferencia: calc.diferencia };
  });
}

/** Reabre un bar cerrado. Solo admin general. Revierte lo devuelto al depósito. data: { bar_id, motivo } */
function actionCierresReabrir_(ctx, d) {
  requireAdmin_(ctx);
  return withLock_(function () {
    const bar = Db.byId('Bares', d.bar_id);
    if (!bar) throw new AppError('Bar no encontrado.', 'NOT_FOUND');
    if (bar.estado !== 'CERRADO') throw new AppError(bar.nombre + ' no está cerrado.', 'VALIDATION');
    const ev = Db.byId('Eventos', bar.evento_id);
    if (ev.estado === 'FINALIZADO') throw new AppError('El evento está finalizado. Cámbielo a Activo antes de reabrir un bar.', 'VALIDATION');
    const motivo = String(d.motivo || '').trim();
    if (!motivo) throw new AppError('Indique el motivo de la reapertura.', 'VALIDATION');
    const cierre = Db.byId('Cierres', bar.cierre_vigente_id);
    if (!cierre || cierre.estado !== 'VIGENTE') throw new AppError('No se encontró el cierre vigente de este bar.', 'ERROR');

    const prods = {};
    Db.all('Productos').forEach(function (p) { prods[p.id] = p; });
    const now = nowStr_();
    const devoluciones = Db.all('Movimientos').filter(function (m) { return m.ref_id === cierre.id && m.tipo === 'DEVOLUCION'; });
    const botellasCreadas = [];
    const reversos = devoluciones.map(function (m) {
      if (m.botella_abierta_id) {
        const b = Db.byId('BotellasAbiertas', m.botella_abierta_id);
        if (!b || b.ubicacion !== 'DEPOSITO' || b.estado !== 'DISPONIBLE') {
          throw new AppError('No se puede reabrir: una botella abierta de ' + (prods[m.producto_id] || {}).nombre +
            ' devuelta en este cierre ya fue usada o ajustada. Retírela o corrija ese movimiento primero.', 'VALIDATION');
        }
        botellasCreadas.push(b);
      }
      return {
        tipo: 'REVERSO', producto_id: m.producto_id, cerradas: -Number(m.cerradas || 0), fraccion: -Number(m.fraccion || 0),
        botella_abierta_id: m.botella_abierta_id, origen: 'DEPOSITO', destino: bar.id, evento_id: bar.evento_id, bar_id: bar.id,
        ref_tipo: 'REAPERTURA', ref_id: cierre.id, motivo: motivo
      };
    });
    let v = null;
    if (reversos.length) {
      try {
        v = validarMovimientos_(reversos);
      } catch (e) {
        if (e.code === 'STOCK') throw new AppError('No se puede reabrir: parte de lo devuelto en el cierre ya salió del depósito. ' + e.message, 'STOCK');
        throw e;
      }
    }
    botellasCreadas.forEach(function (b) { Db.update('BotellasAbiertas', b, { estado: 'REVERTIDA', actualizado_en: now }); });
    // Las abiertas que el cierre dio por contadas vuelven a estar en el bar
    Db.all('BotellasAbiertas').forEach(function (b) {
      if (b.cierre_consumo_id === cierre.id) Db.update('BotellasAbiertas', b, { estado: 'ASIGNADA', cierre_consumo_id: '', actualizado_en: now });
    });
    if (reversos.length) escribirMovimientos_(ctx, reversos, v.productos, v.nuevoSaldo);

    Db.update('Cierres', cierre, { estado: 'ANULADO', anulado_por: ctx.email, anulado_nombre: ctx.nombre, anulado_en: now, motivo_anulacion: motivo });
    Db.update('Bares', bar, { estado: 'ABIERTO', cierre_vigente_id: '' });
    bitacora_(ctx, 'REAPERTURA', 'Bares', bar.id, {
      cierre_anulado: cierre.id, motivo: motivo,
      texto: ctx.nombre + ' reabrió ' + bar.nombre + ' – ' + ev.nombre + ' – ' + now
    });
    bumpVersion_(bar.evento_id);
    bumpPermisos_();
    return { ok: true };
  });
}

function cierreConDetalle_(c, prods) {
  const o = limpio_(c);
  o.lineas = Db.all('CierreDetalle').filter(function (dd) { return dd.cierre_id === c.id; }).map(function (dd) {
    const x = limpio_(dd);
    const p = prods[dd.producto_id] || {};
    x.nombre = p.nombre || dd.producto_id;
    x.unidad = p.unidad;
    x.presentacion = p.presentacion;
    x.dev_fracciones = String(dd.dev_fracciones || '').split(';').filter(String).map(Number);
    return x;
  });
  return o;
}

/** Cierre vigente + historial de versiones de un bar. Admins del evento. data: { bar_id } */
function actionCierresGet_(ctx, d) {
  const bar = barParaCierre_(ctx, d.bar_id);
  const ev = Db.byId('Eventos', bar.evento_id);
  const prods = {};
  Db.all('Productos').forEach(function (p) { prods[p.id] = p; });
  const todos = Db.all('Cierres').filter(function (c) { return c.bar_id === bar.id; })
    .sort(function (a, b) { return Number(b.version) - Number(a.version); });
  const pend = Db.all('Solicitudes').filter(function (s) { return s.bar_id === bar.id && s.estado === 'PENDIENTE'; }).length;
  return {
    bar: limpio_(bar),
    evento: { id: ev.id, nombre: ev.nombre, fecha: ev.fecha, estado: ev.estado },
    vigente: bar.cierre_vigente_id ? (function (c) { sinCostos_(ctx, c.lineas); return c; })(cierreConDetalle_(Db.byId('Cierres', bar.cierre_vigente_id), prods)) : null,
    precios: (function (pr) { Object.keys(pr).forEach(function (k) { delete pr[k].origen; }); return pr; })(preciosResueltos_(bar.evento_id, bar.id)),
    historial: todos.map(function (c) { return limpio_(c); }),
    solicitudes_pendientes: pend,
    puedeReabrir: ctx.esAdmin
  };
}

/**
 * Reporte de ventas a partir de los cierres VIGENTES.
 * data: { evento_id?, desde?, hasta? (fecha del evento, yyyy-MM-dd) }
 * Admin general: todos los eventos. Admin de evento: solo sus eventos.
 */
function actionReportesVentas_(ctx, d) {
  if (!ctx.esAdmin && !ctx.adminEventos.length) throw new AppError('No tiene acceso a los reportes.', 'FORBIDDEN');
  if (d.evento_id) requireAdminEvento_(ctx, d.evento_id);
  const eventos = {};
  Db.all('Eventos').forEach(function (e) {
    if (!ctx.esAdmin && ctx.adminEventos.indexOf(e.id) === -1) return;
    if (d.evento_id && e.id !== d.evento_id) return;
    if (d.desde && String(e.fecha) < d.desde) return;
    if (d.hasta && String(e.fecha) > d.hasta) return;
    eventos[e.id] = e;
  });
  const prods = {};
  Db.all('Productos').forEach(function (p) { prods[p.id] = p; });
  const bares = Db.all('Bares').filter(function (b) { return eventos[b.evento_id]; });
  const barNombre = {};
  const barZona = {};
  bares.forEach(function (b) { barNombre[b.id] = b.nombre; barZona[b.id] = b.zona || ''; });

  const cierres = Db.all('Cierres').filter(function (c) { return c.estado === 'VIGENTE' && eventos[c.evento_id]; });
  const ids = {};
  cierres.forEach(function (c) { ids[c.id] = c; });

  const porProducto = {};
  Db.all('CierreDetalle').forEach(function (dd) {
    if (!ids[dd.cierre_id]) return;
    const p = prods[dd.producto_id] || { nombre: dd.producto_id };
    const x = porProducto[dd.producto_id] = porProducto[dd.producto_id] ||
      { producto_id: dd.producto_id, nombre: p.nombre, tipo: dd.tipo, unidad: p.unidad, entregado: 0, devuelto: 0, vendido: 0, tragos: 0, monto: 0, costo: 0, sin_costo: false };
    x.entregado = round4_(x.entregado + Number(dd.entregado_total || 0));
    x.devuelto = round4_(x.devuelto + Number(dd.dev_total || 0));
    x.vendido = round4_(x.vendido + Number(dd.vendido || 0));
    x.tragos += Number(dd.tragos_vendidos || 0);
    x.monto = round2_(x.monto + Number(dd.monto || 0));
    if (dd.costo_total === '' || dd.costo_total === null || dd.costo_total === undefined) x.sin_costo = true;
    else x.costo = round2_(x.costo + Number(dd.costo_total));
  });
  Object.keys(porProducto).forEach(function (k) {
    const x = porProducto[k];
    if (ctx.esAdmin) x.utilidad = round2_(x.monto - x.costo);
    else { delete x.costo; delete x.sin_costo; }
  });

  const porBar = cierres.map(function (c) {
    return {
      cierre_id: c.id, evento_id: c.evento_id, evento: eventos[c.evento_id].nombre, bar_id: c.bar_id, bar: barNombre[c.bar_id] || c.bar_id,
      zona: barZona[c.bar_id] || '',
      version: c.version, total_venta: Number(c.total_venta || 0),
      dinero_reportado: c.dinero_reportado === '' ? null : Number(c.dinero_reportado),
      diferencia: c.diferencia === '' ? null : Number(c.diferencia),
      cerrado_nombre: c.cerrado_nombre, cerrado_en: c.cerrado_en
    };
  }).sort(function (a, b) { return a.evento.localeCompare(b.evento) || a.bar.localeCompare(b.bar, 'es', { numeric: true }); });

  const porEvento = Object.keys(eventos).map(function (id) {
    const e = eventos[id];
    const bs = bares.filter(function (b) { return b.evento_id === id; });
    const cs = porBar.filter(function (x) { return x.evento_id === id; });
    const conDinero = cs.filter(function (x) { return x.dinero_reportado !== null; });
    return {
      evento_id: id, evento: e.nombre, fecha: e.fecha, estado: e.estado,
      bares: bs.length, bares_cerrados: cs.length,
      total_venta: round2_(cs.reduce(function (s, x) { return s + x.total_venta; }, 0)),
      dinero_reportado: conDinero.length ? round2_(conDinero.reduce(function (s, x) { return s + x.dinero_reportado; }, 0)) : null,
      diferencia: conDinero.length ? round2_(conDinero.reduce(function (s, x) { return s + x.diferencia; }, 0)) : null
    };
  }).sort(function (a, b) { return String(b.fecha).localeCompare(String(a.fecha)); });

  const lista = Object.keys(porProducto).map(function (k) { return porProducto[k]; })
    .sort(function (a, b) { return b.monto - a.monto; });
  const costoTotal = ctx.esAdmin ? round2_(lista.reduce(function (t, x) { return t + x.costo; }, 0)) : undefined;
  return {
    totales: {
      costo: costoTotal,
      utilidad: ctx.esAdmin ? round2_(porBar.reduce(function (s, x) { return s + x.total_venta; }, 0) - costoTotal) : undefined,
      total_venta: round2_(porBar.reduce(function (s, x) { return s + x.total_venta; }, 0)),
      bares_cerrados: porBar.length,
      bares_abiertos: bares.filter(function (b) { return b.estado !== 'CERRADO'; }).length,
      dinero_reportado: round2_(porBar.reduce(function (s, x) { return s + (x.dinero_reportado || 0); }, 0)),
      diferencia: round2_(porBar.reduce(function (s, x) { return s + (x.diferencia || 0); }, 0))
    },
    porEvento: porEvento,
    porBar: porBar,
    porZona: (function () {
      const z = {};
      porBar.forEach(function (b) {
        const k = b.zona || 'Sin zona';
        const x = z[k] = z[k] || { zona: k, bares_cerrados: 0, total_venta: 0 };
        x.bares_cerrados++;
        x.total_venta = round2_(x.total_venta + b.total_venta);
      });
      return Object.keys(z).sort().map(function (k) { return z[k]; });
    })(),
    porProducto: lista
  };
}
