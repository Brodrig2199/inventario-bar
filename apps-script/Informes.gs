/**
 * GENERADOR DE INFORMES (Google Sheets en Drive, con los formatos del cliente)
 *
 * Cada informe se arma en dos pasos:
 *  1) Un "constructor" devuelve una lista de BLOQUES (datos puros, fáciles de probar):
 *       { t: 'titulo', texto } | { t: 'sub', texto } | { t: 'kv', pares: [[etiqueta, valor, formato?]] }
 *       { t: 'tabla', titulo?, enc: [...], filas: [[...]], fmt: { col: 'money'|'num'|'int'|'pct' }, totales: [col…] }
 *       { t: 'nota', texto } | { t: 'espacio' }
 *  2) escribirHoja_() los dibuja en una pestaña (valores, totales con =SUM, formatos y anchos).
 *
 * Pestañas disponibles (data.incluir):
 *  RESUMEN, BARES (hoja por bar y jornada), CONSOLIDADO (por jornada), DEPOSITO (inventario general),
 *  CUENTAS (cuentas y regalías), CAJAS (consumo por cajas por zona), RENTABILIDAD (informe final),
 *  DINERO (formulario de entrega de dinero).
 * Solo el administrador general (incluye costos).
 */

const INFORMES = {
  RESUMEN: 'Resumen',
  BARES: 'Hoja de cada bar',
  CONSOLIDADO: 'Consolidado por jornada',
  DEPOSITO: 'Inventario general del depósito',
  CUENTAS: 'Cuentas y regalías',
  CAJAS: 'Consumo por cajas',
  RENTABILIDAD: 'Informe final (rentabilidad)',
  DINERO: 'Entrega de dinero'
};
const CARPETA_INFORMES = 'Informes Inventario Bar';
const TIPO_CONSUMO_TXT = { CORTESIA: 'Cortesía', PERSONAL: 'Consumo de personal', CUENTA: 'Cuenta por cobrar' };

/* ======================= 1) Datos ======================= */

/** Reúne todo lo necesario de un evento (y opcionalmente una sola jornada). */
function datosInforme_(eventoId, jornadaId) {
  const ev = Db.byId('Eventos', eventoId);
  if (!ev) throw new AppError('Evento no encontrado.', 'NOT_FOUND');
  jornadaActualId_(ev); // asegura la migración a jornadas
  const todasJ = Db.all('Jornadas').filter(function (j) { return j.evento_id === ev.id; })
    .sort(function (a, b) { return Number(a.orden) - Number(b.orden); });
  if (jornadaId && !todasJ.some(function (j) { return j.id === jornadaId; })) throw new AppError('Jornada no encontrada en este evento.', 'NOT_FOUND');
  const jornadas = jornadaId ? todasJ.filter(function (j) { return j.id === jornadaId; }) : todasJ;
  const enJ = {};
  jornadas.forEach(function (j) { enJ[j.id] = true; });

  const prods = {};
  Db.all('Productos').forEach(function (p) { prods[p.id] = p; });
  const bares = Db.all('Bares').filter(function (b) { return b.evento_id === ev.id; })
    .sort(function (a, b) { return Number(a.orden || 0) - Number(b.orden || 0); });
  const cierres = Db.all('Cierres').filter(function (c) { return c.evento_id === ev.id && c.estado === 'VIGENTE' && enJ[c.jornada_id]; });
  const idsC = {};
  cierres.forEach(function (c) { idsC[c.id] = c; });
  const detalle = Db.all('CierreDetalle').filter(function (x) { return idsC[x.cierre_id]; });
  const consumos = Db.all('CierreConsumos').filter(function (x) { return idsC[x.cierre_id]; });
  const nombres = nombresUsuarios_();
  const cajeras = {};
  Db.all('Asignaciones').forEach(function (a) {
    if (a.evento_id === ev.id && a.rol === 'CAJERA' && isTrue_(a.activo)) {
      (cajeras[a.bar_id] = cajeras[a.bar_id] || []).push(nombres[normEmail_(a.email)] || a.email);
    }
  });
  return {
    ev: ev, jornadas: jornadas, todasJ: todasJ, prods: prods, bares: bares, cierres: cierres,
    detalle: detalle, consumos: consumos, cajeras: cajeras,
    movs: Db.all('Movimientos'),
    empresa: getConfigValue_('nombre_empresa') || 'Servicio de Bar'
  };
}

/**
 * Stock del depósito (botellas equivalentes) por producto con los movimientos hasta el número `hasta` (inclusive).
 * Sin número = todos los movimientos (stock actual).
 */
function stockHasta_(movs, hasta) {
  const s = {};
  movs.forEach(function (m) {
    if (hasta !== '' && hasta !== null && hasta !== undefined && numMov_(m.id) > Number(hasta)) return;
    s[m.producto_id] = round4_((s[m.producto_id] || 0) + Number(m.cantidad || 0));
  });
  return s;
}
/** Ventana de movimientos de una jornada: (desde, hasta]. */
function ventanaJornada_(j) {
  return { desde: j.mov_desde === '' ? 0 : Number(j.mov_desde), hasta: j.mov_hasta === '' ? '' : Number(j.mov_hasta) };
}

function cierreDe_(d, barId, jornadaId) {
  return d.cierres.find(function (c) { return c.bar_id === barId && c.jornada_id === jornadaId; }) || null;
}
function tamano_(p) { return p.tipo === 'BOTELLA' ? (p.presentacion || 'botella') : p.tipo === 'SERVICIO' ? 'servicio' : (p.unidad || ''); }
function n_(v) { return v === '' || v === null || v === undefined ? 0 : Number(v); }
function ordenProd_(prods) {
  return function (a, b) {
    const pa = prods[a] || {}, pb = prods[b] || {};
    return String(pa.categoria || '').localeCompare(String(pb.categoria || ''), 'es') || String(pa.nombre || a).localeCompare(String(pb.nombre || b), 'es');
  };
}

/* ======================= 2) Constructores ======================= */

function encabezado_(d, extra) {
  const pares = [['Evento', d.ev.nombre], ['Tipo de actividad', d.ev.tipo_actividad || ''], ['Fecha', d.ev.fecha], ['Lugar', d.ev.lugar || '']];
  return [{ t: 'titulo', texto: d.empresa + ' – ' + d.ev.nombre }, { t: 'kv', pares: pares.concat(extra || []) }, { t: 'espacio' }];
}

/** RESUMEN: venta por jornada y bar. */
function informeResumen_(d) {
  const filas = [];
  d.jornadas.forEach(function (j) {
    d.bares.forEach(function (b) {
      const c = cierreDe_(d, b.id, j.id);
      if (!c) return;
      filas.push([j.nombre, b.nombre, b.zona || '', n_(c.venta_contado || c.total_venta), n_(c.venta_credito), n_(c.valor_cortesias) + n_(c.valor_personal),
        c.dinero_reportado === '' ? '' : n_(c.dinero_reportado), c.diferencia === '' ? '' : n_(c.diferencia), c.cerrado_nombre, c.cerrado_en]);
    });
  });
  const blocks = encabezado_(d, [['Generado', nowStr_()]]);
  blocks.push({
    t: 'tabla', titulo: 'Venta por jornada y bar',
    enc: ['Jornada', 'Bar', 'Zona', 'Venta de contado', 'Cuentas por cobrar', 'Cortesías y personal', 'Reportado en caja', 'Sobrante / faltante', 'Cerró', 'Fecha de cierre'],
    filas: filas, fmt: { 3: 'money', 4: 'money', 5: 'money', 6: 'money', 7: 'money' }, totales: [3, 4, 5, 6, 7]
  });
  const abiertos = [];
  d.jornadas.forEach(function (j) {
    d.bares.forEach(function (b) {
      if (!cierreDe_(d, b.id, j.id) && d.movs.some(function (m) { return m.bar_id === b.id && m.jornada_id === j.id && TIPOS_ENTREGA.indexOf(m.tipo) !== -1; })) {
        abiertos.push(b.nombre + ' (' + j.nombre + ')');
      }
    });
  });
  if (abiertos.length) blocks.push({ t: 'nota', texto: 'Bares con inventario sin cerrar (no suman venta): ' + abiertos.join(', ') });
  return blocks;
}

/** HOJA DE BAR (formato "INVENTARIO BAR X"): un bloque por bar y jornada con cierre. */
function informeBar_(d, bar, j) {
  const c = cierreDe_(d, bar.id, j.id);
  const blocks = encabezado_(d, [
    ['Bar', bar.nombre + (bar.zona ? ' (' + bar.zona + ')' : '')], ['Jornada', j.nombre],
    ['Encargado(a)', (d.cajeras[bar.id] || []).join(', ')], ['Fondo de cambio', c && c.fondo !== '' ? n_(c.fondo) : '', 'money'],
    ['Cerró', c ? c.cerrado_nombre + ' – ' + c.cerrado_en : 'SIN CIERRE']
  ]);
  if (!c) { blocks.push({ t: 'nota', texto: 'Este bar no tiene cierre en esta jornada.' }); return blocks; }
  const lineas = d.detalle.filter(function (x) { return x.cierre_id === c.id; }).sort(function (a, b) { return ordenProd_(d.prods)(a.producto_id, b.producto_id); });
  blocks.push({
    t: 'tabla', titulo: 'Inventario y venta',
    enc: ['Producto', 'Tamaño', 'Inicial', 'Reposición', 'Transferencias', 'Total en bar', 'Devuelto', 'Merma', 'Cortesías / cuentas', 'Vendido', 'Tragos / paquetes', 'Precio', 'Total'],
    filas: lineas.map(function (l) {
      const p = d.prods[l.producto_id] || {};
      const vendTxt = l.tipo === 'BOTELLA' ? (n_(l.botellas_completas) ? n_(l.botellas_completas) + ' bot. + ' : '') + n_(l.tragos_vendidos) + ' tragos'
        : n_(l.unidades_por_venta) > 1 ? n_(l.paquetes_vendidos) + ' paq. de ' + n_(l.unidades_por_venta) : '';
      return [p.nombre || l.producto_id, tamano_(p), l.tipo === 'SERVICIO' ? '' : n_(l.entregado_inicial), l.tipo === 'SERVICIO' ? '' : n_(l.entregado_reposicion), l.tipo === 'SERVICIO' ? '' : n_(l.entregado_transferencia),
        l.tipo === 'SERVICIO' ? '' : n_(l.entregado_total), l.tipo === 'SERVICIO' ? '' : n_(l.dev_total), n_(l.merma), n_(l.cortesias), n_(l.vendido), vendTxt, n_(l.precio_aplicado), n_(l.monto)];
    }),
    fmt: { 2: 'num', 3: 'num', 4: 'num', 5: 'num', 6: 'num', 7: 'num', 8: 'num', 9: 'num', 11: 'money', 12: 'money' }, totales: [12]
  });
  blocks.push({
    t: 'kv', titulo: 'Venta', pares: [
      ['Venta de contado', n_(c.venta_contado || c.total_venta), 'money'], ['Cuentas por cobrar', n_(c.venta_credito), 'money'],
      ['Cortesías', n_(c.valor_cortesias), 'money'], ['Consumo de personal', n_(c.valor_personal), 'money'], ['Merma (a precio de venta)', n_(c.valor_merma), 'money']
    ]
  });
  blocks.push({ t: 'espacio' });
  const gastos = (function () { try { return c.gastos_json ? JSON.parse(c.gastos_json) : []; } catch (e) { return []; } })();
  const caja = [['Cierre tarjeta', n_(c.tarjeta)], ['Yappy', n_(c.yappy)], ['Móvil Pago', n_(c.movil_pago)]]
    .concat(gastos.map(function (g) { return ['Pagado con la caja: ' + g.concepto, n_(g.monto)]; }))
    .concat([['Efectivo (sin el fondo)', round2_(n_(c.efectivo) - n_(c.fondo))]]);
  if (c.efectivo === '' && c.tarjeta === '' && c.dinero_reportado !== '') caja.push(['Dinero reportado', n_(c.dinero_reportado)]);
  blocks.push({ t: 'tabla', titulo: 'Cierre de caja', enc: ['Concepto', 'Monto'], filas: caja, fmt: { 1: 'money' }, totales: [1], totalTexto: 'TOTAL EN CAJA' });
  blocks.push({ t: 'kv', pares: [['Venta de contado', n_(c.venta_contado || c.total_venta), 'money'], ['SOBRANTE O FALTANTE', c.diferencia === '' ? '' : n_(c.diferencia), 'money']] });
  const cons = d.consumos.filter(function (x) { return x.cierre_id === c.id; });
  if (cons.length) {
    blocks.push({ t: 'espacio' });
    blocks.push({
      t: 'tabla', titulo: 'Cuentas y regalías de este bar', enc: ['Persona / cuenta', 'Tipo', 'Producto', 'Cantidad', 'Medida', 'Valor', 'Motivo'],
      filas: cons.map(function (x) {
        return [x.persona, TIPO_CONSUMO_TXT[x.tipo] || x.tipo, (d.prods[x.producto_id] || {}).nombre || x.producto_id, n_(x.cantidad),
          x.medida === 'TRAGO' ? 'tragos' : x.medida === 'BOTELLA' ? 'botellas' : 'unidades', n_(x.valor), x.motivo || ''];
      }),
      fmt: { 3: 'num', 5: 'money' }, totales: [5]
    });
  }
  if (c.observaciones) blocks.push({ t: 'nota', texto: 'Observaciones: ' + c.observaciones });
  return blocks;
}

/** CONSOLIDADO DE UNA JORNADA (formato "REPORTE DE VENTA CON INVENTARIO"). */
function informeConsolidado_(d, j) {
  const w = ventanaJornada_(j);
  const ini = stockHasta_(d.movs, w.desde);
  const fin = stockHasta_(d.movs, w.hasta);
  const entradas = {}, salida = {}, devuelto = {};
  d.movs.forEach(function (m) {
    const nm = numMov_(m.id);
    const dentro = nm > w.desde && (w.hasta === '' || nm <= w.hasta);
    if (dentro && ['INICIAL', 'ENTRADA'].indexOf(m.tipo) !== -1) entradas[m.producto_id] = round4_((entradas[m.producto_id] || 0) + n_(m.cantidad));
    if (m.jornada_id === j.id && m.evento_id === d.ev.id && TIPOS_ENTREGA.indexOf(m.tipo) !== -1) salida[m.producto_id] = round4_((salida[m.producto_id] || 0) - n_(m.cantidad));
    if (m.jornada_id === j.id && m.evento_id === d.ev.id && (m.tipo === 'DEVOLUCION' || m.tipo === 'REVERSO')) devuelto[m.producto_id] = round4_((devuelto[m.producto_id] || 0) + n_(m.cantidad));
  });
  const cierresJ = d.cierres.filter(function (c) { return c.jornada_id === j.id; });
  const porBar = {}, cort = {}, merma = {}, venta = {}, vendido = {};
  cierresJ.forEach(function (c) {
    d.detalle.filter(function (x) { return x.cierre_id === c.id; }).forEach(function (l) {
      (porBar[l.producto_id] = porBar[l.producto_id] || {})[c.bar_id] = n_(l.vendido);
      cort[l.producto_id] = round4_((cort[l.producto_id] || 0) + n_(l.cortesias));
      merma[l.producto_id] = round4_((merma[l.producto_id] || 0) + n_(l.merma));
      vendido[l.producto_id] = round4_((vendido[l.producto_id] || 0) + n_(l.vendido));
      venta[l.producto_id] = round2_((venta[l.producto_id] || 0) + n_(l.monto));
    });
  });
  const ids = {};
  [ini, entradas, salida, porBar].forEach(function (o) { Object.keys(o).forEach(function (k) { ids[k] = true; }); });
  const lista = Object.keys(ids).filter(function (pid) {
    return d.prods[pid] && (n_(ini[pid]) || n_(entradas[pid]) || n_(salida[pid]) || porBar[pid]);
  }).sort(ordenProd_(d.prods));
  const baresUsados = d.bares.filter(function (b) { return cierresJ.some(function (c) { return c.bar_id === b.id; }) || d.movs.some(function (m) { return m.bar_id === b.id && m.jornada_id === j.id; }); });
  const enc = ['Producto', 'Tamaño', 'Depósito al inicio', 'Entradas', 'Salida a bares', 'Devuelto', 'Otros', 'Existencia'].concat(baresUsados.map(function (b) { return b.nombre; }))
    .concat(['Cortesías / cuentas', 'Merma', 'Total vendido', 'Venta']);
  const fmt = {};
  for (let i = 2; i < enc.length - 1; i++) fmt[i] = 'num';
  fmt[enc.length - 1] = 'money';
  const blocks = encabezado_(d, [['Jornada', j.nombre], ['Desde', j.abierta_en], ['Hasta', j.cerrada_en || 'en curso']]);
  blocks.push({
    t: 'tabla', titulo: 'Venta con inventario – ' + j.nombre, enc: enc, fmt: fmt,
    filas: lista.map(function (pid) {
      const p = d.prods[pid];
      const otros = round4_(n_(fin[pid]) - n_(ini[pid]) - n_(entradas[pid]) + n_(salida[pid]) - n_(devuelto[pid]));
      return [p.nombre, tamano_(p), n_(ini[pid]), n_(entradas[pid]), n_(salida[pid]), n_(devuelto[pid]), otros, n_(fin[pid])]
        .concat(baresUsados.map(function (b) { return porBar[pid] && porBar[pid][b.id] !== undefined ? porBar[pid][b.id] : ''; }))
        .concat([n_(cort[pid]), n_(merma[pid]), n_(vendido[pid]), n_(venta[pid])]);
    }),
    totales: [enc.length - 1]
  });
  blocks.push({ t: 'nota', texto: '"Otros" = ajustes del depósito y movimientos de otros eventos durante esta jornada. Existencia = inicio + entradas − salida + devuelto + otros.' });
  const sinCierre = baresUsados.filter(function (b) { return !cierresJ.some(function (c) { return c.bar_id === b.id; }); });
  if (sinCierre.length) blocks.push({ t: 'nota', texto: 'Sin cierre en esta jornada: ' + sinCierre.map(function (b) { return b.nombre; }).join(', ') });
  return blocks;
}

/** Suma de detalle por producto en todo el alcance. */
function consumoPorProducto_(d) {
  const x = {};
  d.detalle.forEach(function (l) {
    const r = x[l.producto_id] = x[l.producto_id] || { vendido: 0, merma: 0, cortesias: 0, consumo: 0, monto: 0, costo: 0, sinCosto: false, porJornada: {}, porZona: {} };
    const c = d.cierres.find(function (cc) { return cc.id === l.cierre_id; });
    const consumo = l.consumo === '' ? n_(l.vendido) : n_(l.consumo);
    r.vendido = round4_(r.vendido + n_(l.vendido));
    r.merma = round4_(r.merma + n_(l.merma));
    r.cortesias = round4_(r.cortesias + n_(l.cortesias));
    r.consumo = round4_(r.consumo + consumo);
    r.monto = round2_(r.monto + n_(l.monto));
    if (l.costo_total === '' || l.costo_total === null || l.costo_total === undefined) r.sinCosto = true; else r.costo = round2_(r.costo + n_(l.costo_total));
    r.porJornada[c.jornada_id] = round4_((r.porJornada[c.jornada_id] || 0) + n_(l.vendido));
    const bar = d.bares.find(function (b) { return b.id === c.bar_id; }) || {};
    const zona = bar.zona || 'Sin zona';
    r.porZona[zona] = round4_((r.porZona[zona] || 0) + consumo);
  });
  return x;
}

/** INVENTARIO GENERAL DEL DEPÓSITO (formato "INV DEPOSITO INVENTARIO GENERAL"). */
function informeDeposito_(d) {
  const prim = d.jornadas[0];
  const ult = d.jornadas[d.jornadas.length - 1];
  const conteo = prim ? inicioJornada_(d.ev, prim) : null;
  const inicio = conteo ? conteo.en + ' (conteo de ' + conteo.nombre + ')' : prim ? prim.abierta_en : '';
  // Lo que entró al depósito dentro del alcance del informe
  const w = { desde: prim ? ventanaJornada_(prim).desde : 0, hasta: ult ? ventanaJornada_(ult).hasta : '' };
  const entro = {}, ajustes = {};
  d.movs.forEach(function (m) {
    const nm = numMov_(m.id);
    if ((m.tipo === 'INICIAL' || m.tipo === 'ENTRADA') && nm > w.desde && (w.hasta === '' || nm <= w.hasta)) entro[m.producto_id] = round4_((entro[m.producto_id] || 0) + n_(m.cantidad));
    if (m.tipo === 'AJUSTE' && nm > w.desde && (w.hasta === '' || nm <= w.hasta)) ajustes[m.producto_id] = round4_((ajustes[m.producto_id] || 0) + n_(m.cantidad));
  });
  const ini = stockHasta_(d.movs, prim ? ventanaJornada_(prim).desde : 0);
  const fin = stockHasta_(d.movs, ult ? ventanaJornada_(ult).hasta : '');
  const cons = consumoPorProducto_(d);
  const ids = Object.keys(d.prods).filter(function (pid) { return d.prods[pid].tipo !== 'SERVICIO' && (n_(ini[pid]) || cons[pid] || n_(fin[pid]) || entro[pid] || ajustes[pid]); }).sort(ordenProd_(d.prods));
  const enc = ['Producto', 'Tamaño', 'Empaque', 'Cajas iniciales', 'Unidades iniciales', 'Entradas', 'Ajustes y conteos'].concat(d.jornadas.map(function (j) { return 'Venta ' + j.nombre; }))
    .concat(['Mermas y cortesías', 'Total vendido', 'Total consumido', 'Inventario final', 'Precio de costo', 'Total a pagar']);
  const fmt = {};
  for (let i = 2; i < enc.length; i++) fmt[i] = 'num';
  fmt[enc.length - 2] = 'money'; fmt[enc.length - 1] = 'money';
  const blocks = encabezado_(d, [['Inventario inicial al', inicio || '—'], ['Inventario final al', ult && ult.cerrada_en ? ult.cerrada_en : 'ahora (' + nowStr_() + ')']]);
  blocks.push({
    t: 'tabla', titulo: 'Inventario general del depósito', enc: enc, fmt: fmt,
    filas: ids.map(function (pid) {
      const p = d.prods[pid];
      const upc = n_(p.unidades_por_caja) || 1;
      const c = cons[pid] || { vendido: 0, merma: 0, cortesias: 0, consumo: 0, porJornada: {} };
      const cu = costoUnitario_(p);
      return [p.nombre, tamano_(p), upc, round2_(n_(ini[pid]) / upc), n_(ini[pid]), n_(entro[pid]), n_(ajustes[pid])]
        .concat(d.jornadas.map(function (j) { return n_(c.porJornada[j.id]); }))
        .concat([round4_(c.merma + c.cortesias), c.vendido, c.consumo, n_(fin[pid]), cu === null ? '' : cu, cu === null ? '' : round2_(c.consumo * cu)]);
    }),
    totales: [enc.length - 1]
  });
  blocks.push({ t: 'nota', texto: '"Total a pagar" = todo lo consumido (vendido + merma + cortesías/cuentas) × precio de costo unitario con impuesto.' });
  return blocks;
}

/** CUENTAS Y REGALÍAS: resumen por persona y detalle. */
function informeCuentas_(d) {
  const blocks = encabezado_(d, [['Jornadas', d.jornadas.map(function (j) { return j.nombre; }).join(', ')]]);
  const res = {};
  d.consumos.forEach(function (x) {
    const k = x.tipo + '|' + String(x.persona).trim().toLowerCase();
    const r = res[k] = res[k] || { persona: x.persona, tipo: x.tipo, valor: 0 };
    r.valor = round2_(r.valor + n_(x.valor));
  });
  const resumen = Object.keys(res).map(function (k) { return res[k]; }).sort(function (a, b) { return a.tipo.localeCompare(b.tipo) || b.valor - a.valor; });
  blocks.push({ t: 'tabla', titulo: 'Resumen por persona / cuenta', enc: ['Persona / cuenta', 'Tipo', 'Valor'], filas: resumen.map(function (r) { return [r.persona, TIPO_CONSUMO_TXT[r.tipo] || r.tipo, r.valor]; }), fmt: { 2: 'money' }, totales: [2] });
  blocks.push({ t: 'espacio' });
  const jn = {};
  d.todasJ.forEach(function (j) { jn[j.id] = j.nombre; });
  const bn = {};
  d.bares.forEach(function (b) { bn[b.id] = b.nombre; });
  blocks.push({
    t: 'tabla', titulo: 'Detalle', enc: ['Persona / cuenta', 'Tipo', 'Jornada', 'Bar', 'Producto', 'Cantidad', 'Medida', 'Precio', 'Valor', 'Motivo'],
    filas: d.consumos.slice().sort(function (a, b) { return String(a.persona).localeCompare(String(b.persona), 'es'); }).map(function (x) {
      return [x.persona, TIPO_CONSUMO_TXT[x.tipo] || x.tipo, jn[x.jornada_id] || '', bn[x.bar_id] || '', (d.prods[x.producto_id] || {}).nombre || x.producto_id,
        n_(x.cantidad), x.medida === 'TRAGO' ? 'tragos' : x.medida === 'BOTELLA' ? 'botellas' : 'unidades', n_(x.precio_unitario), n_(x.valor), x.motivo || ''];
    }),
    fmt: { 5: 'num', 7: 'money', 8: 'money' }, totales: [8]
  });
  return blocks;
}

/** CONSUMO POR CAJAS POR ZONA (formato "CONSUMO POR CAJAS"). */
function informeCajas_(d) {
  const cons = consumoPorProducto_(d);
  const zonas = {};
  Object.keys(cons).forEach(function (pid) { Object.keys(cons[pid].porZona).forEach(function (z) { zonas[z] = true; }); });
  const zl = Object.keys(zonas).sort();
  const enc = ['Producto', 'Tamaño', 'Empaque'];
  zl.forEach(function (z) { enc.push(z + ' (unid.)', z + ' (cajas)'); });
  enc.push('Total unidades', 'Total cajas', 'Costo por caja', 'Costo total');
  const fmt = {};
  for (let i = 2; i < enc.length; i++) fmt[i] = 'num';
  fmt[enc.length - 2] = 'money'; fmt[enc.length - 1] = 'money';
  const ids = Object.keys(cons).filter(function (pid) { return d.prods[pid] && d.prods[pid].tipo !== 'SERVICIO'; }).sort(ordenProd_(d.prods));
  const blocks = encabezado_(d, []);
  blocks.push({
    t: 'tabla', titulo: 'Consumo por cajas (vendido + merma + cortesías)', enc: enc, fmt: fmt,
    filas: ids.map(function (pid) {
      const p = d.prods[pid];
      const upc = n_(p.unidades_por_caja) || 1;
      const fila = [p.nombre, tamano_(p), upc];
      zl.forEach(function (z) { const u = n_(cons[pid].porZona[z]); fila.push(u, round2_(u / upc)); });
      const costoCaja = p.costo_caja === '' ? '' : round2_(n_(p.costo_caja) * (1 + n_(p.impuesto_pct) / 100));
      fila.push(cons[pid].consumo, round2_(cons[pid].consumo / upc), costoCaja, costoCaja === '' ? '' : round2_(cons[pid].consumo / upc * costoCaja));
      return fila;
    }),
    totales: [enc.length - 1]
  });
  blocks.push({ t: 'nota', texto: 'Costo por caja incluye el impuesto. Para botellas, la unidad es la botella (las fracciones se suman).' });
  return blocks;
}

/** INFORME FINAL / RENTABILIDAD (formato "INFORME FINAL" de Piso 21). */
function informeRentabilidad_(d) {
  const cons = consumoPorProducto_(d);
  const ids = Object.keys(cons).sort(ordenProd_(d.prods));
  const blocks = encabezado_(d, [['Jornadas', d.jornadas.map(function (j) { return j.nombre; }).join(', ')]]);
  const filas = ids.map(function (pid) {
    const p = d.prods[pid] || { nombre: pid };
    const c = cons[pid];
    const upc = n_(p.unidades_por_caja) || 1;
    return [p.nombre, tamano_(p), upc, round2_(c.consumo / upc), p.costo_caja === '' ? '' : n_(p.costo_caja), n_(p.impuesto_pct) / 100,
      costoUnitario_(p) === null ? '' : costoUnitario_(p), c.consumo, c.vendido, c.sinCosto ? '' : c.costo, c.monto,
      c.sinCosto ? '' : round2_(c.monto - c.costo), c.sinCosto || !c.monto ? '' : round4_((c.monto - c.costo) / c.monto)];
  });
  blocks.push({
    t: 'tabla', titulo: 'Rentabilidad por producto',
    enc: ['Producto', 'Tamaño', 'Empaque', 'Cajas consumidas', 'Precio por caja', 'Impuesto', 'Costo unitario', 'Unidades consumidas', 'Unidades vendidas', 'Costo de la venta', 'Venta total', 'Utilidad', 'Margen'],
    filas: filas, fmt: { 2: 'num', 3: 'num', 4: 'money', 5: 'pct', 6: 'money', 7: 'num', 8: 'num', 9: 'money', 10: 'money', 11: 'money', 12: 'pct' }, totales: [9, 10, 11]
  });
  const venta = d.cierres.reduce(function (s, c) { return s + n_(c.total_venta); }, 0);
  const costo = ids.reduce(function (s, pid) { return s + cons[pid].costo; }, 0);
  blocks.push({ t: 'espacio' });
  blocks.push({
    t: 'kv', titulo: 'Totales', pares: [
      ['Venta total (contado + crédito)', round2_(venta), 'money'], ['Costo de lo consumido', round2_(costo), 'money'],
      ['Utilidad bruta', round2_(venta - costo), 'money'], ['Cortesías y personal (a precio de venta)', round2_(d.cierres.reduce(function (s, c) { return s + n_(c.valor_cortesias) + n_(c.valor_personal); }, 0)), 'money']
    ]
  });
  if (ids.some(function (pid) { return cons[pid].sinCosto; })) {
    blocks.push({ t: 'nota', texto: 'Hay productos sin costo cargado: su costo y utilidad quedan en blanco y no suman al total.' });
  }
  return blocks;
}

/** FORMULARIO DE ENTREGA DE DINERO: una sección por bar y jornada con cierre. */
function informeDinero_(d) {
  const blocks = [{ t: 'titulo', texto: 'FORMULARIO ENTREGA DE DINERO' }, { t: 'sub', texto: d.empresa + ' – ' + d.ev.nombre }];
  d.jornadas.forEach(function (j) {
    d.bares.forEach(function (b) {
      const c = cierreDe_(d, b.id, j.id);
      if (!c) return;
      blocks.push({ t: 'espacio' });
      blocks.push({ t: 'kv', titulo: b.nombre + ' – ' + j.nombre, pares: [['Evento', d.ev.nombre], ['Fecha', j.fecha], ['Lugar', d.ev.lugar || ''], ['Bar', b.nombre],
        ['Cajero(a)', (d.cajeras[b.id] || []).join(', ')], ['Fondo de cambio', c.fondo === '' ? '' : n_(c.fondo), 'money']] });
      const desg = (function () { try { return c.efectivo_desglose ? JSON.parse(c.efectivo_desglose) : {}; } catch (e) { return {}; } })();
      if (Object.keys(desg).length) {
        blocks.push({
          t: 'tabla', titulo: 'Desglose del dinero', enc: ['Denominación', 'Tipo', 'Cantidad', 'Monto'], fmt: { 0: 'money', 2: 'int', 3: 'money' }, totales: [3],
          filas: Object.keys(desg).sort(function (a, b) { return Number(b) - Number(a); }).map(function (k) {
            return [Number(k), Number(k) >= 1 ? 'Billete' : 'Moneda', n_(desg[k]), round2_(Number(k) * n_(desg[k]))];
          })
        });
      }
      const gastos = (function () { try { return c.gastos_json ? JSON.parse(c.gastos_json) : []; } catch (e) { return []; } })();
      if (gastos.length) blocks.push({ t: 'tabla', titulo: 'Comprobantes de pago pagados en efectivo', enc: ['Descripción del pago', 'Monto'], filas: gastos.map(function (g) { return [g.concepto, n_(g.monto)]; }), fmt: { 1: 'money' }, totales: [1] });
      const efectivo = round2_(n_(c.efectivo) - n_(c.fondo));
      const depositado = round2_(efectivo + n_(c.tarjeta) + n_(c.yappy) + n_(c.movil_pago));
      blocks.push({
        t: 'kv', titulo: 'Conciliación del dinero', pares: [
          ['Total de dinero en efectivo (sin fondo)', efectivo, 'money'], ['Total de dinero en tarjetas', n_(c.tarjeta), 'money'], ['Total de dinero en Yappy', n_(c.yappy), 'money'],
          ['Total de dinero en Móvil Pago', n_(c.movil_pago), 'money'], ['Total dinero depositado (igual al slip)', depositado, 'money'],
          ['Total comprobantes de pago en efectivo', n_(c.gastos_total), 'money'], ['TOTAL RECIBIDO (INGRESO)', round2_(depositado + n_(c.gastos_total)), 'money'],
          ['Venta de contado según inventario', n_(c.venta_contado || c.total_venta), 'money'], ['Sobrante o faltante', c.diferencia === '' ? '' : n_(c.diferencia), 'money']
        ]
      });
    });
  });
  if (blocks.length === 2) blocks.push({ t: 'nota', texto: 'No hay cierres en el alcance elegido.' });
  return blocks;
}

/** Arma la lista de pestanas a generar: [{ nombre, blocks }]. */
function construirInforme_(d, incluir) {
  const sel = {};
  (incluir && incluir.length ? incluir : Object.keys(INFORMES)).forEach(function (k) { sel[String(k).toUpperCase()] = true; });
  const pestanas = [];
  const usados = {};
  const nombre = function (n) {
    let s = String(n).replace(/[\[\]\*\?\/\\:]/g, '-').slice(0, 90);
    let k = s, i = 2;
    while (usados[k.toLowerCase()]) k = s + ' (' + (i++) + ')';
    usados[k.toLowerCase()] = true;
    return k;
  };
  if (sel.RESUMEN) pestanas.push({ nombre: nombre('Resumen'), blocks: informeResumen_(d) });
  if (sel.CONSOLIDADO) d.jornadas.forEach(function (j) { pestanas.push({ nombre: nombre('Consolidado ' + j.nombre), blocks: informeConsolidado_(d, j) }); });
  if (sel.BARES) {
    d.jornadas.forEach(function (j) {
      d.bares.forEach(function (b) {
        if (cierreDe_(d, b.id, j.id)) pestanas.push({ nombre: nombre(b.nombre + (d.todasJ.length > 1 ? ' – ' + j.nombre : '')), blocks: informeBar_(d, b, j) });
      });
    });
  }
  if (sel.DEPOSITO) pestanas.push({ nombre: nombre('Inventario depósito'), blocks: informeDeposito_(d) });
  if (sel.CUENTAS) pestanas.push({ nombre: nombre('Cuentas y regalías'), blocks: informeCuentas_(d) });
  if (sel.CAJAS) pestanas.push({ nombre: nombre('Consumo por cajas'), blocks: informeCajas_(d) });
  if (sel.RENTABILIDAD) pestanas.push({ nombre: nombre('Informe final'), blocks: informeRentabilidad_(d) });
  if (sel.DINERO) pestanas.push({ nombre: nombre('Entrega de dinero'), blocks: informeDinero_(d) });
  if (!pestanas.length) throw new AppError('Elija al menos un informe.', 'VALIDATION');
  return pestanas;
}

/* ======================= 3) Escritura en Google Sheets ======================= */

const FORMATOS_NUM = { money: '"$"#,##0.00;-"$"#,##0.00', num: '#,##0.##', int: '0', pct: '0.0%' };
const COLOR_TITULO = '#1f2937';
const COLOR_ENC = '#b45309';
const COLOR_TOTAL = '#fef3c7';

function colLetra_(n) {
  let s = '';
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

/** Escribe los bloques en una pestaña. Devuelve la cantidad de filas usadas. */
function escribirHoja_(sh, blocks) {
  let r = 1;
  let maxCols = 2;
  blocks.forEach(function (b) {
    if (b.t === 'titulo' || b.t === 'sub') {
      sh.getRange(r, 1).setValue(b.texto).setFontWeight('bold').setFontSize(b.t === 'titulo' ? 14 : 11).setFontColor(COLOR_TITULO);
      r++;
    } else if (b.t === 'nota') {
      sh.getRange(r, 1).setValue(b.texto).setFontStyle('italic').setFontColor('#6b7280');
      r++;
    } else if (b.t === 'espacio') {
      r++;
    } else if (b.t === 'kv') {
      if (b.titulo) { sh.getRange(r, 1).setValue(b.titulo).setFontWeight('bold'); r++; }
      if (b.pares.length) {
        sh.getRange(r, 1, b.pares.length, 2).setValues(b.pares.map(function (p) { return [p[0], p[1] === undefined || p[1] === null ? '' : p[1]]; }));
        sh.getRange(r, 1, b.pares.length, 1).setFontWeight('bold');
        b.pares.forEach(function (p, i) { if (p[2]) sh.getRange(r + i, 2).setNumberFormat(FORMATOS_NUM[p[2]]); });
        sh.getRange(r, 2, b.pares.length, 1).setHorizontalAlignment('left');
        r += b.pares.length;
      }
    } else if (b.t === 'tabla') {
      const nc = b.enc.length;
      maxCols = Math.max(maxCols, nc);
      if (b.titulo) { sh.getRange(r, 1).setValue(b.titulo).setFontWeight('bold').setFontSize(11); r++; }
      sh.getRange(r, 1, 1, nc).setValues([b.enc]).setFontWeight('bold').setBackground(COLOR_ENC).setFontColor('#ffffff').setWrap(true).setVerticalAlignment('middle');
      const r0 = r + 1;
      const filas = b.filas.map(function (f) {
        const x = f.slice(0, nc);
        while (x.length < nc) x.push('');
        return x.map(function (v) { return v === undefined || v === null ? '' : v; });
      });
      if (filas.length) {
        sh.getRange(r0, 1, filas.length, nc).setValues(filas);
        Object.keys(b.fmt || {}).forEach(function (c) { sh.getRange(r0, Number(c) + 1, filas.length, 1).setNumberFormat(FORMATOS_NUM[b.fmt[c]]); });
      } else {
        sh.getRange(r0, 1).setValue('(sin datos)').setFontStyle('italic');
      }
      const nf = Math.max(filas.length, 1);
      let rt = r0 + nf;
      if (b.totales && b.totales.length && filas.length) {
        const tot = [];
        for (let c = 0; c < nc; c++) tot.push('');
        tot[0] = b.totalTexto || 'TOTAL';
        b.totales.forEach(function (c) {
          const L = colLetra_(c + 1);
          tot[c] = '=SUM(' + L + r0 + ':' + L + (r0 + filas.length - 1) + ')';
        });
        sh.getRange(rt, 1, 1, nc).setValues([tot]).setFontWeight('bold').setBackground(COLOR_TOTAL);
        b.totales.forEach(function (c) { sh.getRange(rt, c + 1).setNumberFormat(FORMATOS_NUM[(b.fmt || {})[c] || 'num']); });
        rt++;
      }
      sh.getRange(r, 1, rt - r, nc).setBorder(true, true, true, true, true, true, '#d1d5db', SpreadsheetApp.BorderStyle.SOLID);
      r = rt;
    }
  });
  sh.setColumnWidth(1, 260);
  for (let c = 2; c <= maxCols; c++) sh.setColumnWidth(c, 115);
  sh.setHiddenGridlines(true);
  return r - 1;
}

function carpetaInformes_() {
  const it = DriveApp.getFoldersByName(CARPETA_INFORMES);
  return it.hasNext() ? it.next() : DriveApp.createFolder(CARPETA_INFORMES);
}

/**
 * Genera el informe. Solo admin general.
 * data: { evento_id, jornada_id?, incluir: ['RESUMEN','BARES',...] }
 * Crea un Google Sheets en la carpeta "Informes Inventario Bar" y lo comparte con quien lo pidió (si no es el dueño).
 */
function actionInformesGenerar_(ctx, d) {
  requireAdmin_(ctx);
  const datos = datosInforme_(d.evento_id, d.jornada_id || '');
  const pestanas = construirInforme_(datos, d.incluir);
  const alcance = d.jornada_id ? datos.jornadas[0].nombre : 'todas las jornadas';
  const titulo = 'Informe – ' + datos.ev.nombre + ' – ' + alcance + ' – ' + nowStr_().slice(0, 16).replace(':', 'h');
  const ss = SpreadsheetApp.create(titulo);
  ss.setSpreadsheetTimeZone(CONFIG.ZONA_HORARIA);
  const primera = ss.getSheets()[0];
  pestanas.forEach(function (p, i) {
    const sh = i === 0 ? primera : ss.insertSheet();
    sh.setName(p.nombre);
    escribirHoja_(sh, p.blocks);
  });
  const archivo = DriveApp.getFileById(ss.getId());
  archivo.moveTo(carpetaInformes_());
  const dueno = normEmail_(Session.getEffectiveUser().getEmail());
  if (ctx.email !== dueno) {
    try { archivo.addEditor(ctx.email); } catch (e) { console.warn('No se pudo compartir el informe: ' + e); }
  }
  const url = ss.getUrl();
  const rec = withLock_(function () {
    return Db.insert('Informes', {
      id: nextId_('INF'), evento_id: datos.ev.id, jornada_id: d.jornada_id || '', titulo: titulo,
      pestanas: pestanas.map(function (p) { return p.nombre; }).join(' | '), archivo_id: ss.getId(), url: url,
      creado_por: ctx.email, creado_nombre: ctx.nombre, creado_en: nowStr_()
    });
  });
  bitacora_(ctx, 'INFORME', 'Eventos', datos.ev.id, { informe: rec.id, pestanas: pestanas.length });
  return {
    id: rec.id, titulo: titulo, url: url,
    xlsx: 'https://docs.google.com/spreadsheets/d/' + ss.getId() + '/export?format=xlsx',
    pestanas: pestanas.map(function (p) { return p.nombre; })
  };
}

/** Informes generados antes (más recientes primero). Solo admin general. data: { evento_id? } */
function actionInformesList_(ctx, d) {
  requireAdmin_(ctx);
  const ev = {};
  Db.all('Eventos').forEach(function (e) { ev[e.id] = e.nombre; });
  return Db.all('Informes')
    .filter(function (x) { return !d.evento_id || x.evento_id === d.evento_id; })
    .map(function (x) {
      const o = limpio_(x);
      o.evento = ev[x.evento_id] || x.evento_id;
      o.xlsx = 'https://docs.google.com/spreadsheets/d/' + x.archivo_id + '/export?format=xlsx';
      return o;
    })
    .sort(function (a, b) { return String(b.creado_en).localeCompare(String(a.creado_en)) || numMov_(b.id) - numMov_(a.id); })
    .slice(0, 100);
}

/** Ejecutar una vez desde el editor si Google pide permiso de Drive para los informes. */
function autorizarInformes() {
  const f = carpetaInformes_();
  aviso_('Listo: los informes se guardarán en la carpeta "' + f.getName() + '" de su Google Drive.');
}
