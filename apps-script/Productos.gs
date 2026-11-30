/**
 * PRODUCTOS
 * UNIDAD : se cuentan enteros (latas, botellas de agua, cajas). Venta = vendido × precio_unidad.
 * BOTELLA: se venden en tragos. tragos_por_botella se calcula (onzas ÷ oz_por_trago, hacia abajo) y es editable.
 */

const TIPOS_PRODUCTO = ['UNIDAD', 'BOTELLA'];

/** Copia un registro sin campos internos (_row). */
function limpio_(o) {
  const out = {};
  Object.keys(o).forEach(function (k) { if (k.charAt(0) !== '_') out[k] = o[k]; });
  return out;
}

/** Convierte y valida un número. opts: {min, gt, int, opcional} */
function num_(v, etiqueta, opts) {
  opts = opts || {};
  if ((v === '' || v === null || v === undefined) && opts.opcional) return '';
  const n = Number(String(v).replace(',', '.'));
  if (!isFinite(n) || String(v).trim() === '') throw new AppError(etiqueta + ': ingrese un número válido.', 'VALIDATION');
  if (opts.int && n !== Math.trunc(n)) throw new AppError(etiqueta + ' debe ser un número entero.', 'VALIDATION');
  if (opts.gt !== undefined && !(n > opts.gt)) throw new AppError(etiqueta + ' debe ser mayor que ' + opts.gt + '.', 'VALIDATION');
  if (opts.min !== undefined && n < opts.min) throw new AppError(etiqueta + ' no puede ser menor que ' + opts.min + '.', 'VALIDATION');
  return n;
}

function tragosCalculados_(onzas, ozTrago) {
  return Math.floor(round4_(onzas / ozTrago));
}

function productoPublico_(p) {
  const o = limpio_(p);
  o.activo = isTrue_(p.activo);
  return o;
}

function actionProductosList_(ctx, d) {
  const todos = Db.all('Productos').map(productoPublico_);
  const lista = ctx.esAdmin && d.incluirInactivos ? todos : todos.filter(function (p) { return p.activo; });
  return lista.sort(function (a, b) {
    return String(a.tipo).localeCompare(b.tipo) || String(a.nombre).localeCompare(String(b.nombre), 'es');
  });
}

function actionProductosSave_(ctx, d) {
  requireAdmin_(ctx);
  return withLock_(function () {
    const nombre = String(d.nombre || '').trim();
    if (!nombre) throw new AppError('El nombre es obligatorio.', 'VALIDATION');
    const tipo = String(d.tipo || '').toUpperCase();
    if (TIPOS_PRODUCTO.indexOf(tipo) === -1) throw new AppError('Seleccione el tipo de control: por unidad o por botella.', 'VALIDATION');

    const existente = d.id ? Db.byId('Productos', d.id) : null;
    if (d.id && !existente) throw new AppError('Producto no encontrado.', 'NOT_FOUND');

    const duplicado = Db.all('Productos').some(function (p) {
      return String(p.nombre).trim().toLowerCase() === nombre.toLowerCase() && (!existente || p.id !== existente.id);
    });
    if (duplicado) throw new AppError('Ya existe un producto llamado "' + nombre + '".', 'VALIDATION');

    if (existente && existente.tipo !== tipo) {
      const tieneMov = Db.all('Movimientos').some(function (m) { return m.producto_id === existente.id; });
      if (tieneMov) throw new AppError('No se puede cambiar el tipo de control de un producto que ya tiene movimientos. Cree un producto nuevo.', 'VALIDATION');
    }

    const rec = {
      nombre: nombre,
      categoria: String(d.categoria || '').trim(),
      tipo: tipo,
      activo: d.activo === undefined ? (existente ? isTrue_(existente.activo) : true) : !!d.activo,
      actualizado_por: ctx.email,
      actualizado_en: nowStr_()
    };

    if (tipo === 'UNIDAD') {
      rec.unidad = String(d.unidad || '').trim() || 'unidad';
      rec.precio_unidad = num_(d.precio_unidad, 'Precio por unidad', { min: 0 });
      rec.presentacion = ''; rec.onzas = ''; rec.oz_por_trago = ''; rec.tragos_por_botella = ''; rec.precio_trago = '';
    } else {
      rec.presentacion = String(d.presentacion || '').trim();
      if (!rec.presentacion) throw new AppError('Indique la presentación (ej. medio galón, 750 ml).', 'VALIDATION');
      rec.onzas = num_(d.onzas, 'Onzas por botella', { gt: 0 });
      rec.oz_por_trago = num_(d.oz_por_trago, 'Onzas por trago', { gt: 0 });
      if (rec.oz_por_trago > rec.onzas) throw new AppError('Las onzas por trago no pueden superar las onzas de la botella.', 'VALIDATION');
      rec.tragos_por_botella = (d.tragos_por_botella === '' || d.tragos_por_botella === undefined || d.tragos_por_botella === null)
        ? tragosCalculados_(rec.onzas, rec.oz_por_trago)
        : num_(d.tragos_por_botella, 'Tragos por botella', { gt: 0, int: true });
      if (rec.tragos_por_botella < 1) throw new AppError('La botella debe rendir al menos 1 trago.', 'VALIDATION');
      rec.precio_trago = num_(d.precio_trago, 'Precio por trago', { min: 0 });
      rec.unidad = 'botella';
      rec.precio_unidad = '';
    }

    let p;
    if (existente) {
      const antes = productoPublico_(existente);
      p = Db.update('Productos', existente, rec);
      bitacora_(ctx, 'PRODUCTO_EDITADO', 'Productos', p.id, { antes: antes, despues: productoPublico_(p) });
    } else {
      rec.id = nextId_('P');
      p = Db.insert('Productos', rec);
      bitacora_(ctx, 'PRODUCTO_CREADO', 'Productos', p.id, productoPublico_(p));
    }
    // Mantener el nombre en la hoja Deposito (solo informativo).
    const fila = Db.byId('Deposito', p.id, 'producto_id');
    if (fila && fila.producto_nombre !== p.nombre) Db.update('Deposito', fila, { producto_nombre: p.nombre });

    bumpVersion_(null);
    return productoPublico_(p);
  });
}

function actionProductosToggle_(ctx, d) {
  requireAdmin_(ctx);
  return withLock_(function () {
    const p = Db.byId('Productos', d.id);
    if (!p) throw new AppError('Producto no encontrado.', 'NOT_FOUND');
    const activo = !!d.activo;
    Db.update('Productos', p, { activo: activo, actualizado_por: ctx.email, actualizado_en: nowStr_() });
    bitacora_(ctx, activo ? 'PRODUCTO_ACTIVADO' : 'PRODUCTO_DESACTIVADO', 'Productos', p.id, { nombre: p.nombre });
    bumpVersion_(null);
    return productoPublico_(p);
  });
}
