/**
 * CIERRE DE BAR, REAPERTURA Y REPORTES DE VENTA
 *
 * Fórmulas: ver calcularCierre_ (consumo, merma, cortesías/cuentas, botellas completas, paquetes, sin inventario)
 * y calcularCaja_ (fondo, efectivo con desglose, tarjeta, Yappy, Móvil Pago, pagos hechos con la caja).
 * Precios: los del bar > los del evento > el precio base del producto (ver Precios.gs).
 * Costo: se guarda el costo unitario vigente al cerrar (solo lo ve el admin general).
 * Lo devuelto regresa al depósito (las abiertas como botellas parciales).
 * El bar queda CERRADO; solo el administrador general puede reabrirlo.
 */

const EPS = 1e-9;
function round2_(n) { return Math.round(Number(n) * 100) / 100; }

const TIPOS_CONSUMO = { CORTESIA: 'Cortesía', PERSONAL: 'Consumo de personal', CUENTA: 'Cuenta por cobrar' };
const DENOMINACIONES = [100, 50, 20, 10, 5, 2, 1, 0.5, 0.25, 0.1, 0.05, 0.01];

function vacio_(v) { return v === undefined || v === null || String(v).trim() === ''; }
function numOpc_(v, etiqueta, opts) { return vacio_(v) ? 0 : num_(v, etiqueta, opts || { min: 0 }); }

/** Precio de UNA unidad de inventario (para valorizar cortesías y merma). */
function precioUnitario_(p, pr) {
  if (p.tipo === 'BOTELLA') return (Number(pr.precio_trago) || 0) * (Number(p.tragos_por_botella) || 0); // por botella, a precio de trago
  if (p.tipo === 'UNIDAD') return (Number(pr.precio_unidad) || 0) / (Number(pr.unidades_por_venta) || 1);
  return Number(pr.precio_unidad) || 0;
}

/**
 * Valida y valoriza los consumos no cobrados (cortesías, consumo de personal, cuentas por cobrar).
 * consumos: [{ tipo, persona, motivo (obligatorio en CORTESIA), producto_id, cantidad, medida: 'UNIDAD'|'TRAGO'|'BOTELLA' }]
 * equiv = cuánto inventario consume (unidades, o botellas equivalentes para BOTELLA).
 */
function valorizarConsumos_(consumos, prods, precios) {
  if (!Array.isArray(consumos)) return [];
  if (consumos.length > 1000) throw new AppError('Demasiadas líneas de cortesías/cuentas.', 'VALIDATION');
  return consumos.filter(function (c) { return c && !vacio_(c.cantidad) && Number(c.cantidad) !== 0; }).map(function (c) {
    const tipo = String(c.tipo || '').toUpperCase();
    if (!TIPOS_CONSUMO[tipo]) throw new AppError('Tipo de consumo no válido: ' + c.tipo, 'VALIDATION');
    const persona = String(c.persona || '').trim().slice(0, 60);
    if (!persona) throw new AppError('Indique a quién corresponde cada cortesía o cuenta.', 'VALIDATION');
    const p = prods[c.producto_id];
    if (!p) throw new AppError('Producto no encontrado en cortesías/cuentas.', 'VALIDATION');
    const pr = precios[p.id] || {};
    let medida = String(c.medida || '').toUpperCase() || (p.tipo === 'BOTELLA' ? 'TRAGO' : 'UNIDAD');
    if (p.tipo !== 'BOTELLA') medida = 'UNIDAD';
    const motivo = tipo === 'CORTESIA'
      ? motivoObligatorio_(c.motivo, 'Escriba el motivo de la cortesía de ' + p.nombre + ' (' + persona + '). Es obligatorio.')
      : textoLibre_(c.motivo, 300);
    if (['UNIDAD', 'TRAGO', 'BOTELLA'].indexOf(medida) === -1) throw new AppError('Medida no válida.', 'VALIDATION');
    const cantidad = num_(c.cantidad, persona + ' – ' + p.nombre, { gt: 0, int: true });
    let equiv, precio;
    if (p.tipo === 'BOTELLA' && medida === 'TRAGO') {
      const tpb = Number(p.tragos_por_botella) || 1;
      equiv = round4_(cantidad / tpb);
      precio = Number(pr.precio_trago) || 0;
    } else if (p.tipo === 'BOTELLA') {
      equiv = cantidad;
      precio = vacio_(pr.precio_botella) ? precioUnitario_(p, pr) : Number(pr.precio_botella);
    } else {
      equiv = cantidad;
      precio = precioUnitario_(p, pr);
    }
    return {
      tipo: tipo, persona: persona, motivo: motivo, regalia_id: c.regalia_id || '', producto_id: p.id, nombre: p.nombre, producto_tipo: p.tipo,
      cantidad: cantidad, medida: medida, equiv: equiv, precio_unitario: round2_(precio), valor: round2_(cantidad * precio)
    };
  });
}

/**
 * Cierre de caja.
 * caja: { fondo, efectivo | efectivo_desglose: {"100": n, "0.25": n…}, tarjeta, yappy, movil_pago, gastos: [{concepto, monto}] }
 * Lo reportado = (efectivo − fondo) + tarjeta + Yappy + Móvil Pago + gastos pagados con dinero de la caja.
 * Si solo viene dinero_reportado (versión anterior), se usa ese total.
 */
function calcularCaja_(caja, dineroReportado, ventaContado) {
  const out = {
    fondo: '', efectivo: '', efectivo_desglose: '', tarjeta: '', yappy: '', movil_pago: '',
    gastos: [], gastos_total: '', dinero_reportado: '', diferencia: ''
  };
  const hayCaja = caja && ['fondo', 'efectivo', 'tarjeta', 'yappy', 'movil_pago'].some(function (k) { return !vacio_(caja[k]); })
    || (caja && caja.efectivo_desglose && Object.keys(caja.efectivo_desglose).some(function (k) { return !vacio_(caja.efectivo_desglose[k]); }))
    || (caja && Array.isArray(caja.gastos) && caja.gastos.some(function (g) { return g && !vacio_(g.monto); }));
  if (!hayCaja) {
    if (!vacio_(dineroReportado)) {
      out.dinero_reportado = round2_(num_(dineroReportado, 'Dinero reportado en caja', { min: 0 }));
      out.diferencia = round2_(out.dinero_reportado - ventaContado);
    }
    return out;
  }
  let efectivo;
  const desg = {};
  if (caja.efectivo_desglose && typeof caja.efectivo_desglose === 'object') {
    let suma = 0;
    DENOMINACIONES.forEach(function (d) {
      const n = caja.efectivo_desglose[String(d)];
      if (vacio_(n)) return;
      const c = num_(n, 'Cantidad de ' + (d >= 1 ? 'billetes de $' + d : 'monedas de $' + d), { min: 0, int: true });
      if (c) { desg[String(d)] = c; suma += c * d; }
    });
    if (Object.keys(desg).length) efectivo = round2_(suma);
  }
  if (efectivo === undefined) efectivo = round2_(numOpc_(caja.efectivo, 'Efectivo'));
  out.fondo = round2_(numOpc_(caja.fondo, 'Fondo de cambio'));
  out.efectivo = efectivo;
  out.efectivo_desglose = Object.keys(desg).length ? desg : '';
  out.tarjeta = round2_(numOpc_(caja.tarjeta, 'Tarjeta'));
  out.yappy = round2_(numOpc_(caja.yappy, 'Yappy'));
  out.movil_pago = round2_(numOpc_(caja.movil_pago, 'Móvil Pago'));
  out.gastos = (Array.isArray(caja.gastos) ? caja.gastos : []).filter(function (g) { return g && !vacio_(g.monto); }).map(function (g) {
    const concepto = String(g.concepto || '').trim().slice(0, 120);
    if (!concepto) throw new AppError('Indique el concepto de cada pago hecho con dinero de la caja.', 'VALIDATION');
    return { concepto: concepto, monto: round2_(num_(g.monto, 'Monto de "' + concepto + '"', { min: 0 })) };
  });
  out.gastos_total = round2_(out.gastos.reduce(function (s, g) { return s + g.monto; }, 0));
  out.dinero_reportado = round2_(efectivo - out.fondo + out.tarjeta + out.yappy + out.movil_pago + out.gastos_total);
  out.diferencia = round2_(out.dinero_reportado - ventaContado);
  return out;
}

/**
 * Calcula un cierre sin guardar.
 * d.conteo: { producto_id: { cerradas, fracciones:[…], merma, botellas_completas, vendidos (sin inventario) } }
 * d.consumos: cortesías / consumo de personal / cuentas por cobrar que agrega el admin (ver valorizarConsumos_).
 *             Las regalías que el bar registró durante el evento se suman solas (ver Regalias.gs).
 *             Lo mismo las mermas que reportó: conteo.merma es solo lo que el admin agrega aparte.
 * d.caja: cierre de caja (ver calcularCaja_)   ·   d.dinero_reportado: total simple (compatibilidad)
 *
 *   consumo  = entregado − devuelto
 *   vendido  = consumo − merma − cortesías/personal/cuentas
 *   UNIDAD : paquetes = ⌊vendido ÷ unidades_por_venta⌋ ; venta = paquetes × precio
 *   BOTELLA: botellas completas (servicio de botella) a precio_botella; el resto en tragos = ⌊resto × tragos_por_botella⌋
 *   SIN INVENTARIO: venta = vendidos × precio
 *   venta de contado = Σ ventas ; cuentas por cobrar = venta a crédito ; cortesías y personal no son venta
 */
function calcularCierre_(bar, d) {
  d = d || {};
  const conteo = d.conteo || {};
  const jornadaId = jornadaActualId_(Db.byId('Eventos', bar.evento_id));
  const ent = entregadoBar_(bar.id, jornadaId);
  const prods = {};
  Db.all('Productos').forEach(function (p) { prods[p.id] = p; });
  const precios = preciosResueltos_(bar.evento_id, bar.id);
  const regalias = regaliasComoConsumos_(bar.id, jornadaId);
  // Si el bar registró o anuló una regalía mientras el admin revisaba, tiene que volver a revisar
  if (Array.isArray(d.regalias_vistas) && d.regalias_vistas.join(',') !== regalias.map(function (r) { return r.regalia_id; }).join(',')) {
    throw new AppError('El bar registró o anuló una regalía mientras usted revisaba. Vuelva a revisar el cierre.', 'REGALIAS_CAMBIARON');
  }
  const mermas = mermasBar_(bar.id, jornadaId);
  if (Array.isArray(d.mermas_vistas) && d.mermas_vistas.join(',') !== mermas.map(function (r) { return r.id; }).join(',')) {
    throw new AppError('El bar reportó o anuló una merma mientras usted revisaba. Vuelva a revisar el cierre.', 'REGALIAS_CAMBIARON');
  }
  const mermaBar = {};
  mermas.forEach(function (r) { mermaBar[r.producto_id] = round4_((mermaBar[r.producto_id] || 0) + Number(r.equiv || 0)); });
  const manuales = (Array.isArray(d.consumos) ? d.consumos : []).map(function (c) { return c ? Object.assign({}, c, { regalia_id: '' }) : c; });
  const consumos = valorizarConsumos_(regalias.concat(manuales), prods, precios);
  const consumidoPor = {};
  consumos.forEach(function (c) { consumidoPor[c.producto_id] = round4_((consumidoPor[c.producto_id] || 0) + c.equiv); });

  Object.keys(conteo).forEach(function (pid) {
    const c = conteo[pid] || {};
    const p = prods[pid];
    if (p && p.tipo === 'SERVICIO') return;
    const algo = Number(c.cerradas || 0) || (c.fracciones || []).length || Number(c.merma || 0) || Number(c.botellas_completas || 0);
    if (algo && !(ent[pid] && ent[pid].total > 0)) {
      throw new AppError('Se contó ' + (p ? p.nombre : pid) + ', pero ese producto no fue entregado a este bar.', 'VALIDATION');
    }
  });
  Object.keys(consumidoPor).forEach(function (pid) {
    if (prods[pid].tipo !== 'SERVICIO' && !(ent[pid] && ent[pid].total > 0)) {
      throw new AppError('Hay cortesías/cuentas de ' + prods[pid].nombre + ', pero ese producto no fue entregado a este bar.', 'VALIDATION');
    }
  });

  Object.keys(mermaBar).forEach(function (pid) {
    if (!(ent[pid] && ent[pid].total > 0)) {
      throw new AppError('El bar reportó merma de ' + (prods[pid] || {}).nombre + ', pero ya no tiene ese producto. Anule la merma o devuélvale el producto.', 'VALIDATION');
    }
  });

  const lineas = [];
  const conCosto = function (l, p, consumo) {
    const cu = costoUnitario_(p);
    l.costo_unitario = cu === null ? '' : cu;
    l.costo_total = cu === null ? '' : round2_(consumo * cu);
    return l;
  };

  Object.keys(ent).forEach(function (pid) {
    const e = ent[pid];
    if (!(e.total > 0)) return;
    const p = prods[pid];
    const pr = precios[pid];
    const c = conteo[pid] || {};
    const cort = consumidoPor[pid] || 0;
    const base = {
      producto_id: pid, nombre: p.nombre, tipo: p.tipo, unidad: p.unidad, presentacion: p.presentacion, unidades_por_caja: Number(p.unidades_por_caja) || 1,
      entregado_inicial: e.inicial, entregado_reposicion: round4_(e.reposicion - e.retiro),
      entregado_transferencia: e.transferido, entregado_total: e.total
    };
    if (p.tipo === 'UNIDAD') {
      const dev = num_(vacio_(c.cerradas) ? 0 : c.cerradas, 'Devuelto de ' + p.nombre, { min: 0, int: true });
      if (dev > e.total) throw new AppError(p.nombre + ': no se puede devolver ' + dev + ', solo se entregaron ' + e.total + '.', 'VALIDATION');
      const merma = num_(vacio_(c.merma) ? 0 : c.merma, 'Merma de ' + p.nombre, { min: 0, int: true }) + (mermaBar[pid] || 0);
      const consumo = e.total - dev;
      const vendido = consumo - merma - cort;
      if (vendido < 0) {
        throw new AppError(p.nombre + ': merma (' + merma + ') + cortesías/cuentas (' + cort + ') superan lo consumido (' + consumo + ').', 'VALIDATION');
      }
      const precio = Number(pr.precio_unidad) || 0;
      const upv = Number(pr.unidades_por_venta) || 1;
      const paquetes = Math.floor(vendido / upv + EPS);
      lineas.push(conCosto(Object.assign(base, {
        dev_cerradas: dev, dev_fracciones: [], dev_total: dev, consumo: consumo, merma: merma, cortesias: cort, vendido: vendido,
        tragos_por_botella: '', tragos_vendidos: '', botellas_completas: '', precio_botella: '',
        precio_aplicado: precio, monto: round2_(paquetes * precio),
        unidades_por_venta: upv, paquetes_vendidos: paquetes, unidades_sueltas: vendido - paquetes * upv,
        valor_merma: round2_(merma * precioUnitario_(p, pr))
      }), p, consumo));
    } else {
      const cerr = num_(vacio_(c.cerradas) ? 0 : c.cerradas, 'Botellas cerradas devueltas de ' + p.nombre, { min: 0, int: true });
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
      const merma = round4_(num_(vacio_(c.merma) ? 0 : c.merma, 'Merma de ' + p.nombre, { min: 0 }) + (mermaBar[pid] || 0));
      const consumo = round4_(e.total - devTotal);
      const vendido = round4_(consumo - merma - cort);
      if (vendido < -EPS) {
        throw new AppError(p.nombre + ': merma (' + merma + ') + cortesías/cuentas (' + cort + ' bot.) superan lo consumido (' + consumo + ' bot.).', 'VALIDATION');
      }
      const tpb = Number(p.tragos_por_botella) || 0;
      const bc = num_(vacio_(c.botellas_completas) ? 0 : c.botellas_completas, 'Botellas completas vendidas de ' + p.nombre, { min: 0, int: true });
      if (bc > Math.floor(Math.max(0, vendido) + EPS)) {
        throw new AppError(p.nombre + ': se indican ' + bc + ' botellas completas vendidas, pero solo se vendieron ' + Math.max(0, vendido) + ' botellas.', 'VALIDATION');
      }
      if (bc > 0 && vacio_(pr.precio_botella)) {
        throw new AppError(p.nombre + ' no tiene precio de botella completa. Cárguelo en el producto o en los precios del evento.', 'VALIDATION');
      }
      const resto = Math.max(0, round4_(vendido - bc));
      const tragos = Math.floor(resto * tpb + EPS);
      const precio = Number(pr.precio_trago) || 0;
      const precioBot = vacio_(pr.precio_botella) ? '' : Number(pr.precio_botella);
      lineas.push(conCosto(Object.assign(base, {
        dev_cerradas: cerr, dev_fracciones: fr, dev_total: devTotal, consumo: consumo, merma: merma, cortesias: cort, vendido: Math.max(0, vendido),
        tragos_por_botella: tpb, tragos_vendidos: tragos, botellas_completas: bc, precio_botella: precioBot,
        precio_aplicado: precio, monto: round2_(tragos * precio + bc * (precioBot || 0)),
        unidades_por_venta: '', paquetes_vendidos: '', unidades_sueltas: '',
        valor_merma: round2_(merma * precioUnitario_(p, pr))
      }), p, consumo));
    }
  });

  // Productos sin inventario (cóctel…): solo cantidad vendida
  Object.keys(conteo).forEach(function (pid) {
    const p = prods[pid];
    if (!p || p.tipo !== 'SERVICIO') return;
    const vend = num_(vacio_(conteo[pid].vendidos) ? 0 : conteo[pid].vendidos, 'Vendidos de ' + p.nombre, { min: 0, int: true });
    const cort = consumidoPor[pid] || 0;
    if (!vend && !cort) return;
    const precio = Number(precios[pid].precio_unidad) || 0;
    lineas.push(conCosto({
      producto_id: pid, nombre: p.nombre, tipo: p.tipo, unidad: p.unidad, presentacion: '',
      entregado_inicial: '', entregado_reposicion: '', entregado_transferencia: '', entregado_total: '',
      dev_cerradas: '', dev_fracciones: [], dev_total: '', consumo: vend + cort, merma: 0, cortesias: cort, vendido: vend,
      tragos_por_botella: '', tragos_vendidos: '', botellas_completas: '', precio_botella: '',
      precio_aplicado: precio, monto: round2_(vend * precio),
      unidades_por_venta: '', paquetes_vendidos: '', unidades_sueltas: '', valor_merma: 0
    }, p, vend + cort));
  });
  lineas.sort(function (a, b) { return String(a.tipo).localeCompare(b.tipo) || String(a.nombre).localeCompare(String(b.nombre), 'es'); });

  const suma = function (arr, k) { return round2_(arr.reduce(function (s, x) { return s + (Number(x[k]) || 0); }, 0)); };
  const ventaContado = suma(lineas, 'monto');
  const porTipo = function (t) { return suma(consumos.filter(function (c) { return c.tipo === t; }), 'valor'); };
  const ventaCredito = porTipo('CUENTA');
  const caja = calcularCaja_(d.caja, d.dinero_reportado, ventaContado);
  return {
    lineas: lineas,
    mermas_ids: mermas.map(function (r) { return r.id; }),
    consumos: consumos,
    venta_contado: ventaContado,
    venta_credito: ventaCredito,
    total_venta: round2_(ventaContado + ventaCredito),
    valor_cortesias: porTipo('CORTESIA'),
    valor_personal: porTipo('PERSONAL'),
    valor_merma: suma(lineas, 'valor_merma'),
    caja: caja,
    dinero_reportado: caja.dinero_reportado,
    diferencia: caja.diferencia
  };
}

/** Cierra el propio bar o un administrador del evento. Reabrir sigue siendo solo del admin general. */
function barParaCierre_(ctx, barId) { return requireOperarBar_(ctx, barId); }

/** Quita costos para quien no es admin general. */
function sinCostos_(ctx, lineas) {
  if (!ctx.esAdmin) lineas.forEach(function (l) { delete l.costo_unitario; delete l.costo_total; });
  return lineas;
}

function actionCierresPreview_(ctx, d) {
  const bar = barParaCierre_(ctx, d.bar_id);
  barOperable_(bar.id);
  const calc = calcularCierre_(bar, d);
  sinCostos_(ctx, calc.lineas);
  return calc;
}

/** Confirma el cierre. data: { bar_id, conteo, consumos, caja, dinero_reportado, observaciones } */
function actionCierresConfirmar_(ctx, d) {
  return withLock_(function () {
    const bar = barParaCierre_(ctx, d.bar_id);
    const o = barOperable_(bar.id);
    const pend = Db.all('Solicitudes').filter(function (s) { return s.bar_id === bar.id && s.estado === 'PENDIENTE'; }).length;
    if (pend) throw new AppError(bar.nombre + ' tiene ' + pend + ' solicitud(es) pendiente(s). Despáchelas o rechácelas antes de cerrar.', 'VALIDATION');

    const camino = enCaminoBar_(bar.id);
    if (camino) throw new AppError(bar.nombre + ' tiene ' + camino + ' envío(s) en camino sin confirmar. Márquelos como recibidos antes de cerrar.', 'VALIDATION');

    const trf = transferenciasPendientes_(bar.id);
    if (trf) throw new AppError(bar.nombre + ' tiene ' + trf + ' transferencia(s) con otro bar sin confirmar. Confírmelas o rechácelas antes de cerrar.', 'VALIDATION');

    const calc = calcularCierre_(bar, d);
    const now = nowStr_();
    const cierreId = nextId_('CIE');
    const jornadaId = jornadaActualId_(o.ev);
    const version = Db.all('Cierres').filter(function (c) { return c.bar_id === bar.id && c.jornada_id === jornadaId; }).length + 1;

    // Movimientos de devolución (las abiertas devueltas se convierten en botellas parciales del depósito)
    const movs = [];
    const nuevasAbiertas = [];
    const base = { tipo: 'DEVOLUCION', origen: bar.id, destino: 'DEPOSITO', evento_id: bar.evento_id, bar_id: bar.id, ref_tipo: 'CIERRE', ref_id: cierreId, motivo: 'Cierre ' + bar.nombre };
    calc.lineas.forEach(function (l) {
      if (l.dev_cerradas > 0) movs.push(Object.assign({}, base, { producto_id: l.producto_id, cerradas: l.dev_cerradas }));
      (l.dev_fracciones || []).forEach(function (f) {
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

    const cj = calc.caja;
    Db.insert('Cierres', {
      id: cierreId, evento_id: bar.evento_id, bar_id: bar.id, version: version, estado: 'VIGENTE',
      total_venta: calc.total_venta, dinero_reportado: calc.dinero_reportado, diferencia: calc.diferencia,
      venta_contado: calc.venta_contado, venta_credito: calc.venta_credito, valor_cortesias: calc.valor_cortesias,
      valor_personal: calc.valor_personal, valor_merma: calc.valor_merma,
      fondo: cj.fondo, efectivo: cj.efectivo, efectivo_desglose: cj.efectivo_desglose ? JSON.stringify(cj.efectivo_desglose) : '',
      tarjeta: cj.tarjeta, yappy: cj.yappy, movil_pago: cj.movil_pago,
      gastos_json: cj.gastos.length ? JSON.stringify(cj.gastos) : '', gastos_total: cj.gastos_total, jornada_id: jornadaId,
      observaciones: String(d.observaciones || '').trim().slice(0, 500),
      cerrado_por: ctx.email, cerrado_nombre: ctx.nombre, cerrado_en: now,
      anulado_por: '', anulado_nombre: '', anulado_en: '', motivo_anulacion: ''
    });
    Db.insertMany('CierreDetalle', calc.lineas.map(function (l) {
      return {
        cierre_id: cierreId, producto_id: l.producto_id, tipo: l.tipo,
        entregado_inicial: l.entregado_inicial, entregado_reposicion: l.entregado_reposicion, entregado_total: l.entregado_total,
        entregado_transferencia: l.entregado_transferencia,
        dev_cerradas: l.dev_cerradas, dev_fracciones: (l.dev_fracciones || []).join(';'), dev_total: l.dev_total, vendido: l.vendido,
        consumo: l.consumo, merma: l.merma, cortesias: l.cortesias, botellas_completas: l.botellas_completas, precio_botella: l.precio_botella,
        tragos_por_botella: l.tragos_por_botella, tragos_vendidos: l.tragos_vendidos, precio_aplicado: l.precio_aplicado, monto: l.monto,
        unidades_por_venta: l.unidades_por_venta, paquetes_vendidos: l.paquetes_vendidos, unidades_sueltas: l.unidades_sueltas,
        costo_unitario: l.costo_unitario, costo_total: l.costo_total
      };
    }));
    if (calc.consumos.length) {
      Db.insertMany('CierreConsumos', calc.consumos.map(function (c) {
        return {
          cierre_id: cierreId, evento_id: bar.evento_id, bar_id: bar.id, tipo: c.tipo, persona: c.persona, producto_id: c.producto_id,
          cantidad: c.cantidad, medida: c.medida, equiv: c.equiv, precio_unitario: c.precio_unitario, valor: c.valor, jornada_id: jornadaId,
          motivo: c.motivo, regalia_id: c.regalia_id
        };
      }));
    }
    Db.update('Bares', bar, { estado: 'CERRADO', cierre_vigente_id: cierreId });
    const jNombre = (Db.byId('Jornadas', jornadaId) || {}).nombre || '';
    bitacora_(ctx, 'CIERRE', 'Bares', bar.id, {
      cierre: cierreId, version: version, evento: o.ev.nombre, bar: bar.nombre, jornada: jNombre, total: calc.total_venta,
      texto: ctx.nombre + ' cerró ' + bar.nombre + ' – ' + o.ev.nombre + (jNombre ? ' (' + jNombre + ')' : '') + ' – ' + now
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
  const json = function (v, def) { try { return v ? JSON.parse(v) : def; } catch (e) { return def; } };
  o.efectivo_desglose = json(c.efectivo_desglose, null);
  o.gastos = json(c.gastos_json, []);
  delete o.gastos_json;
  o.consumos = Db.all('CierreConsumos').filter(function (x) { return x.cierre_id === c.id; }).map(function (x) {
    const r = limpio_(x);
    r.nombre = (prods[x.producto_id] || {}).nombre || x.producto_id;
    return r;
  });
  // Lo que volvió al depósito, leído del libro de movimientos (no del conteo): es la prueba de la devolución
  const dev = {};
  Db.all('Movimientos').forEach(function (m) {
    if (m.ref_id !== c.id || m.tipo !== 'DEVOLUCION') return;
    const x = dev[m.producto_id] = dev[m.producto_id] || { nombre: (prods[m.producto_id] || {}).nombre || m.producto_id, cerradas: 0, abiertas: [],
      unidades_por_caja: Number((prods[m.producto_id] || {}).unidades_por_caja) || 1 };
    if (m.botella_abierta_id) x.abiertas.push(Number(m.fraccion)); else x.cerradas += Number(m.cerradas || 0);
  });
  o.devolucion = Object.keys(dev).map(function (k) { return dev[k]; }).sort(function (a, b) { return String(a.nombre).localeCompare(String(b.nombre), 'es'); });
  o.lineas = Db.all('CierreDetalle').filter(function (dd) { return dd.cierre_id === c.id; }).map(function (dd) {
    const x = limpio_(dd);
    const p = prods[dd.producto_id] || {};
    x.nombre = p.nombre || dd.producto_id;
    x.unidad = p.unidad;
    x.presentacion = p.presentacion;
    x.unidades_por_caja = Number(p.unidades_por_caja) || 1;
    x.dev_fracciones = String(dd.dev_fracciones || '').split(';').filter(String).map(Number);
    return x;
  });
  return o;
}

/**
 * Cierre vigente + historial de versiones de un bar. Admins del evento, o el propio bar (solo la jornada actual).
 * data: { bar_id, jornada_id? }  (sin jornada = la actual; con una jornada anterior = solo consulta)
 */
function actionCierresGet_(ctx, d) {
  const bar = requireAccesoBar_(ctx, d.bar_id);
  const ev = Db.byId('Eventos', bar.evento_id);
  const actual = jornadaActualId_(ev);
  const jornadaId = d.jornada_id || actual;
  const esActual = jornadaId === actual;
  const esAdminAqui = esAdminEvento_(ctx, ev.id); // ve todas las jornadas
  if (!esActual && !esAdminAqui) throw new AppError('El bar solo puede ver el cierre de la jornada actual.', 'FORBIDDEN');
  const prods = {};
  Db.all('Productos').forEach(function (p) { prods[p.id] = p; });
  const delBar = Db.all('Cierres').filter(function (c) { return c.bar_id === bar.id; });
  const todos = delBar.filter(function (c) { return c.jornada_id === jornadaId; })
    .sort(function (a, b) { return Number(b.version) - Number(a.version); });
  const conCierre = {};
  delBar.forEach(function (c) { if (c.estado === 'VIGENTE') conCierre[c.jornada_id] = Number(c.total_venta || 0); });
  const jornadas = Db.all('Jornadas').filter(function (j) { return j.evento_id === ev.id && (esAdminAqui || j.id === actual); })
    .sort(function (a, b) { return Number(a.orden) - Number(b.orden); })
    .map(function (j) { return { id: j.id, nombre: j.nombre, actual: j.id === actual, total_venta: j.id in conCierre ? conCierre[j.id] : null }; });
  const vigenteRow = esActual
    ? (bar.cierre_vigente_id ? Db.byId('Cierres', bar.cierre_vigente_id) : null)
    : todos.find(function (c) { return c.estado === 'VIGENTE'; }) || null;
  const pend = Db.all('Solicitudes').filter(function (s) { return s.bar_id === bar.id && s.estado === 'PENDIENTE'; }).length;
  const barOut = limpio_(bar);
  if (!esActual) barOut.estado = vigenteRow ? 'CERRADO' : 'SIN_CIERRE';
  return {
    bar: barOut,
    evento: { id: ev.id, nombre: ev.nombre, fecha: ev.fecha, estado: ev.estado },
    jornada: (function (j) { return j ? { id: j.id, nombre: j.nombre, actual: esActual } : null; })(Db.byId('Jornadas', jornadaId)),
    jornadas: jornadas,
    vigente: vigenteRow ? (function (c) { sinCostos_(ctx, c.lineas); return c; })(cierreConDetalle_(vigenteRow, prods)) : null,
    precios: (function (pr) { Object.keys(pr).forEach(function (k) { delete pr[k].origen; }); return pr; })(preciosResueltos_(bar.evento_id, bar.id)),
    historial: todos.map(function (c) { return limpio_(c); }),
    solicitudes_pendientes: pend,
    envios_en_camino: esActual ? enCaminoBar_(bar.id) : 0,
    transferencias_pendientes: esActual ? transferenciasPendientes_(bar.id) : 0,
    regalias: esActual && bar.estado !== 'CERRADO'
      ? regaliasComoConsumos_(bar.id, jornadaId).map(function (r) { r.nombre = (prods[r.producto_id] || {}).nombre || r.producto_id; return r; }) : [],
    mermas: mermasBar_(bar.id, jornadaId).map(function (r) {
      return { id: r.id, producto_id: r.producto_id, nombre: (prods[r.producto_id] || {}).nombre || r.producto_id, cantidad: Number(r.cantidad), medida: r.medida,
        equiv: Number(r.equiv), motivo: r.motivo, registrado_nombre: r.registrado_nombre, registrado_en: r.registrado_en };
    }),
    puedeCerrar: ctx.cajeraBares.indexOf(bar.id) !== -1 || gestionaEvento_(ctx, ev.id),
    puedeReabrir: ctx.esAdmin && esActual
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

  const jornadasAll = {};
  Db.all('Jornadas').forEach(function (j) { jornadasAll[j.id] = j; });
  const cierres = Db.all('Cierres').filter(function (c) {
    return c.estado === 'VIGENTE' && eventos[c.evento_id] && (!d.jornada_id || c.jornada_id === d.jornada_id);
  });
  const ids = {};
  cierres.forEach(function (c) { ids[c.id] = c; });
  const numC = function (k) { return round2_(cierres.reduce(function (s, c) { return s + (Number(c[k]) || 0); }, 0)); };

  // Cuentas y regalías: por tipo y persona
  const personas = {};
  Db.all('CierreConsumos').forEach(function (x) {
    if (!ids[x.cierre_id]) return;
    const k = x.tipo + '|' + String(x.persona).trim().toLowerCase();
    const r = personas[k] = personas[k] || { tipo: x.tipo, persona: x.persona, valor: 0, items: {} };
    r.valor = round2_(r.valor + Number(x.valor || 0));
    const nom = (prods[x.producto_id] || {}).nombre || x.producto_id;
    const ik = nom + (x.medida === 'TRAGO' ? ' (tragos)' : x.medida === 'BOTELLA' ? ' (botellas)' : '');
    r.items[ik] = (r.items[ik] || 0) + Number(x.cantidad || 0);
  });
  const porPersona = Object.keys(personas).map(function (k) {
    const r = personas[k];
    return { tipo: r.tipo, persona: r.persona, valor: r.valor, items: Object.keys(r.items).map(function (n) { return { nombre: n, cantidad: r.items[n] }; }) };
  }).sort(function (a, b) { return a.tipo.localeCompare(b.tipo) || b.valor - a.valor; });

  const porProducto = {};
  Db.all('CierreDetalle').forEach(function (dd) {
    if (!ids[dd.cierre_id]) return;
    const p = prods[dd.producto_id] || { nombre: dd.producto_id };
    const x = porProducto[dd.producto_id] = porProducto[dd.producto_id] ||
      { producto_id: dd.producto_id, nombre: p.nombre, tipo: dd.tipo, unidad: p.unidad, unidades_por_caja: Number(p.unidades_por_caja) || 1, entregado: 0, devuelto: 0, merma: 0, cortesias: 0, vendido: 0, botellas_completas: 0, tragos: 0, monto: 0, costo: 0, sin_costo: false };
    x.entregado = round4_(x.entregado + Number(dd.entregado_total || 0));
    x.devuelto = round4_(x.devuelto + Number(dd.dev_total || 0));
    x.vendido = round4_(x.vendido + Number(dd.vendido || 0));
    x.merma = round4_(x.merma + Number(dd.merma || 0));
    x.cortesias = round4_(x.cortesias + Number(dd.cortesias || 0));
    x.botellas_completas += Number(dd.botellas_completas || 0);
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
      jornada_id: c.jornada_id || '', jornada: (jornadasAll[c.jornada_id] || {}).nombre || '',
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
      venta_contado: numC('venta_contado'),
      venta_credito: numC('venta_credito'),
      valor_cortesias: numC('valor_cortesias'),
      valor_personal: numC('valor_personal'),
      valor_merma: numC('valor_merma'),
      tarjeta: numC('tarjeta'),
      yappy: numC('yappy'),
      movil_pago: numC('movil_pago'),
      gastos: numC('gastos_total'),
      bares_cerrados: porBar.length,
      bares_abiertos: bares.filter(function (b) { return b.estado !== 'CERRADO'; }).length,
      dinero_reportado: round2_(porBar.reduce(function (s, x) { return s + (x.dinero_reportado || 0); }, 0)),
      diferencia: round2_(porBar.reduce(function (s, x) { return s + (x.diferencia || 0); }, 0))
    },
    porEvento: porEvento,
    porBar: porBar,
    porPersona: porPersona,
    porJornada: (function () {
      const z = {};
      porBar.forEach(function (b) {
        const k = b.jornada_id || '-';
        const j = jornadasAll[b.jornada_id] || {};
        const x = z[k] = z[k] || { jornada_id: b.jornada_id, jornada: j.nombre || '—', evento: b.evento, fecha: j.fecha || '', turno: j.turno || '', orden: Number(j.orden) || 0, bares_cerrados: 0, total_venta: 0 };
        x.bares_cerrados++;
        x.total_venta = round2_(x.total_venta + b.total_venta);
      });
      return Object.keys(z).map(function (k) { return z[k]; })
        .sort(function (a, b) { return a.evento.localeCompare(b.evento) || a.orden - b.orden; });
    })(),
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
