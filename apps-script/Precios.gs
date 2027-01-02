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

/**
 * Corrige los cierres VIGENTES de un evento que se hicieron con un precio equivocado: los recalcula con los precios actuales.
 * Solo toca dinero (precio, venta, valor de cortesías/cuentas/merma y diferencia de caja). No toca cantidades, depósito ni lo reportado en caja.
 * Solo admin general. Sirve aunque el evento esté finalizado o la jornada haya pasado.
 * data: { evento_id, aplicar?: bool, producto_ids?: [], motivo?, esperado?: [totales "después" que mostró la pantalla] }
 * Sin aplicar: devuelve qué productos cambiarían.
 */
function actionPreciosCorregir_(ctx, d) {
  requireAdmin_(ctx);
  if (!d.aplicar) return correccionPrecios_(d.evento_id, null).resumen;
  return withLock_(function () {
    const ids = Array.isArray(d.producto_ids) ? d.producto_ids : [];
    if (!ids.length) throw new AppError('Elija al menos un producto.', 'VALIDATION');
    const motivo = motivoObligatorio_(d.motivo, 'Escriba por qué se corrige.');
    const x = correccionPrecios_(d.evento_id, ids);
    if (!x.cierres.length) throw new AppError('Esos cierres ya tienen el precio actual. No hay nada que corregir.', 'VALIDATION');
    if (d.esperado !== undefined && round2_(d.esperado) !== x.resumen.venta_despues) {
      throw new AppError('Algo cambió mientras usted revisaba. Cierre esta ventana y vuelva a abrirla.', 'VALIDATION');
    }
    x.lineas.forEach(function (c) { Db.update('CierreDetalle', c.fila, c.patch); });
    x.consumos.forEach(function (c) { Db.update('CierreConsumos', c.fila, c.patch); });
    x.cierres.forEach(function (c) { Db.update('Cierres', c.fila, c.patch); });
    bitacora_(ctx, 'PRECIO_CORREGIDO', 'Eventos', d.evento_id, {
      motivo: motivo, venta_antes: x.resumen.venta_antes, venta_despues: x.resumen.venta_despues,
      productos: x.resumen.productos.map(function (p) { return { id: p.id, nombre: p.nombre, antes: p.antes, despues: p.despues }; }),
      cierres: x.resumen.cierres.map(function (c) { return { id: c.id, antes: c.venta_antes, despues: c.venta_despues }; })
    });
    bumpVersion_(d.evento_id);
    return x.resumen;
  });
}

/** Calcula la corrección sin guardar. ids = null: todos los productos cuyo precio no coincide. */
function correccionPrecios_(eventoId, ids) {
  const ev = Db.byId('Eventos', eventoId);
  if (!ev) throw new AppError('Evento no encontrado.', 'NOT_FOUND');
  const prods = {}, bares = {}, jornadas = {}, resueltos = {};
  Db.all('Productos').forEach(function (p) { prods[p.id] = p; });
  Db.all('Bares').forEach(function (b) { bares[b.id] = b.nombre; });
  Db.all('Jornadas').forEach(function (j) { jornadas[j.id] = j.nombre; });
  const num = function (v) { return Number(v) || 0; };
  const entra = function (pid) { return prods[pid] && (!ids || ids.indexOf(pid) !== -1); };
  const texto = function (x) {
    return { precio: x.precio, de_a: x.upv > 1 ? x.upv : 1, botella: x.bot === '' ? null : x.bot };
  };
  const out = { lineas: [], consumos: [], cierres: [] };
  const porProd = {};
  const producto = function (pid, antes, despues) {
    return porProd[pid] = porProd[pid] || { id: pid, nombre: prods[pid].nombre, tipo: prods[pid].tipo, antes: [], despues: [], diferencia: 0 };
  };
  const anotar = function (lista, x) { if (!lista.some(function (y) { return JSON.stringify(y) === JSON.stringify(x); })) lista.push(x); };
  const resumenCierres = [];
  const total = function (c) { return num(c.total_venta); };

  const cierres = Db.all('Cierres').filter(function (c) { return c.evento_id === ev.id && c.estado === 'VIGENTE'; });
  cierres.forEach(function (c) {
    const precios = resueltos[c.bar_id] = resueltos[c.bar_id] || preciosResueltos_(ev.id, c.bar_id);
    let contado = 0, merma = num(c.valor_merma), cambio = false;
    const suma = { CUENTA: 0, CORTESIA: 0, PERSONAL: 0 };

    Db.all('CierreDetalle').forEach(function (l) {
      if (l.cierre_id !== c.id) return;
      let monto = num(l.monto);
      if (entra(l.producto_id)) {
        const pr = precios[l.producto_id];
        const bc = num(l.botellas_completas);
        const viejo = { precio: num(l.precio_aplicado), upv: num(l.unidades_por_venta) || 1, bot: vacio_(l.precio_botella) ? '' : num(l.precio_botella) };
        const nuevo = { precio: num(l.tipo === 'BOTELLA' ? pr.precio_trago : pr.precio_unidad), upv: l.tipo === 'UNIDAD' ? num(pr.unidades_por_venta) || 1 : 1,
          bot: l.tipo !== 'BOTELLA' ? '' : vacio_(pr.precio_botella) ? (bc ? viejo.bot : '') : num(pr.precio_botella) };
        // El precio de botella completa solo importa si se vendió alguna
        if (nuevo.precio !== viejo.precio || nuevo.upv !== viejo.upv || (bc && nuevo.bot !== viejo.bot)) {
          const patch = { precio_aplicado: nuevo.precio };
          if (l.tipo === 'UNIDAD') {
            const paq = Math.floor(num(l.vendido) / nuevo.upv + EPS);
            patch.unidades_por_venta = nuevo.upv;
            patch.paquetes_vendidos = paq;
            patch.unidades_sueltas = num(l.vendido) - paq * nuevo.upv;
            patch.monto = round2_(paq * nuevo.precio);
          } else if (l.tipo === 'BOTELLA') {
            patch.precio_botella = nuevo.bot;
            patch.monto = round2_(num(l.tragos_vendidos) * nuevo.precio + bc * num(nuevo.bot));
          } else patch.monto = round2_(num(l.vendido) * nuevo.precio);
          const unidad = function (x) { return l.tipo === 'BOTELLA' ? x.precio * num(l.tragos_por_botella) : x.precio / x.upv; };
          if (l.tipo !== 'SERVICIO') merma = round2_(merma + round2_(num(l.merma) * unidad(nuevo)) - round2_(num(l.merma) * unidad(viejo)));
          const r = producto(l.producto_id);
          anotar(r.antes, texto(viejo));
          anotar(r.despues, texto(nuevo));
          r.diferencia = round2_(r.diferencia + patch.monto - monto);
          monto = patch.monto;
          cambio = true;
          out.lineas.push({ fila: l, patch: patch });
        }
      }
      contado = round2_(contado + monto);
    });

    Db.all('CierreConsumos').forEach(function (k) {
      if (k.cierre_id !== c.id) return;
      let valor = num(k.valor);
      if (entra(k.producto_id)) {
        const p = prods[k.producto_id], pr = precios[k.producto_id];
        const precio = k.medida === 'TRAGO' ? num(pr.precio_trago)
          : k.medida === 'BOTELLA' && !vacio_(pr.precio_botella) ? num(pr.precio_botella) : precioUnitario_(p, pr);
        const nuevoValor = round2_(num(k.cantidad) * precio);
        if (round2_(precio) !== num(k.precio_unitario) || nuevoValor !== valor) {
          const r = producto(k.producto_id);
          // Solo se dio o se fio, sin venta: el precio anterior sale de aquí
          if (!r.antes.length) {
            anotar(r.antes, { precio: num(k.precio_unitario), de_a: 1, botella: null });
            anotar(r.despues, { precio: round2_(precio), de_a: 1, botella: null });
          }
          if (k.tipo === 'CUENTA') r.diferencia = round2_(r.diferencia + nuevoValor - valor);
          valor = nuevoValor;
          cambio = true;
          out.consumos.push({ fila: k, patch: { precio_unitario: round2_(precio), valor: nuevoValor } });
        }
      }
      suma[k.tipo] = round2_((suma[k.tipo] || 0) + valor);
    });

    if (!cambio) return;
    const patch = {
      venta_contado: contado, venta_credito: suma.CUENTA, total_venta: round2_(contado + suma.CUENTA),
      valor_cortesias: suma.CORTESIA, valor_personal: suma.PERSONAL, valor_merma: merma,
      diferencia: vacio_(c.dinero_reportado) ? '' : round2_(num(c.dinero_reportado) - contado)
    };
    out.cierres.push({ fila: c, patch: patch });
    resumenCierres.push({
      id: c.id, bar: bares[c.bar_id] || c.bar_id, jornada: jornadas[c.jornada_id] || '', venta_antes: total(c), venta_despues: patch.total_venta,
      diferencia_antes: vacio_(c.diferencia) ? null : num(c.diferencia), diferencia_despues: patch.diferencia === '' ? null : patch.diferencia
    });
  });

  const antes = round2_(cierres.reduce(function (s, c) { return s + total(c); }, 0));
  out.resumen = {
    evento: ev.nombre, n_cierres: cierres.length, venta_antes: antes,
    venta_despues: round2_(antes + resumenCierres.reduce(function (s, c) { return s + c.venta_despues - c.venta_antes; }, 0)),
    productos: Object.keys(porProd).map(function (k) { return porProd[k]; }).sort(function (a, b) { return String(a.nombre).localeCompare(String(b.nombre), 'es'); }),
    cierres: resumenCierres.sort(function (a, b) { return a.bar.localeCompare(b.bar, 'es', { numeric: true }); })
  };
  return out;
}
