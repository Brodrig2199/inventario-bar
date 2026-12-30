/**
 * PRODUCTOS
 * UNIDAD  : se cuentan enteros (latas, minis, botellas cerradas). Se venden de a `unidades_por_venta`
 *           (1 = sueltas; 3 = paquete de 3 por precio_unidad). Venta = ⌊vendido ÷ unidades_por_venta⌋ × precio.
 * BOTELLA : se venden en tragos. tragos_por_botella se calcula (onzas ÷ oz_por_trago, hacia abajo) y es editable.
 *           precio_botella (opcional) = precio de la botella completa (servicio de botella).
 * SERVICIO: se vende pero no lleva inventario (cóctel preparado, descorche…).
 * Empaque y costo (todos): unidades_por_caja, costo_caja, impuesto_pct → costo unitario.
 * Los costos solo los ve el administrador general.
 */

const TIPOS_PRODUCTO = ['UNIDAD', 'BOTELLA', 'SERVICIO'];
const CAMPOS_COSTO = ['costo_caja', 'impuesto_pct', 'costo_unitario'];

/** Costo unitario con impuesto, o null si no tiene costo cargado. */
function costoUnitario_(p) {
  if (p.costo_caja === '' || p.costo_caja === null || p.costo_caja === undefined) return null;
  const upc = Number(p.unidades_por_caja) || 1;
  return round4_(Number(p.costo_caja) * (1 + (Number(p.impuesto_pct) || 0) / 100) / upc);
}

/** Copia un registro sin campos internos (_row). */
function limpio_(o) {
  const out = {};
  // 'codigo' (acceso del bar) nunca sale por aquí: solo lo agrega eventos.get para los administradores del evento
  Object.keys(o).forEach(function (k) { if (k.charAt(0) !== '_' && k !== 'codigo') out[k] = o[k]; });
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

/** Producto listo para enviar. Sin ctx (o ctx admin) incluye costos. */
function productoPublico_(p, ctx) {
  const o = limpio_(p);
  o.activo = isTrue_(p.activo);
  o.unidades_por_caja = Number(p.unidades_por_caja) || 1;
  if (o.tipo === 'UNIDAD') o.unidades_por_venta = Number(p.unidades_por_venta) || 1;
  o.costo_unitario = costoUnitario_(p);
  if (ctx && !ctx.esAdmin) CAMPOS_COSTO.forEach(function (k) { delete o[k]; });
  return o;
}

function actionProductosList_(ctx, d) {
  const todos = Db.all('Productos').map(function (p) { return productoPublico_(p, ctx); });
  const lista = ctx.esAdmin && d.incluirInactivos ? todos : todos.filter(function (p) { return p.activo; });
  return lista.sort(function (a, b) {
    return String(a.tipo).localeCompare(b.tipo) || String(a.nombre).localeCompare(String(b.nombre), 'es');
  });
}

/**
 * Crear o editar. Admin general. El admin de un evento solo puede CREAR (desde el inventario inicial, data.evento_id),
 * sin costos; editar, desactivar y poner costos sigue siendo del general.
 */
function actionProductosSave_(ctx, d) {
  if (!ctx.esAdmin) {
    if (d.id || !d.evento_id) requireAdmin_(ctx);
    requireAdminEvento_(ctx, d.evento_id);
    const evento = Db.byId('Eventos', d.evento_id);
    if (!evento || evento.estado === 'FINALIZADO') throw new AppError('El evento está finalizado.', 'VALIDATION');
    d = Object.assign({}, d, { costo_caja: '', impuesto_pct: '', activo: true });
  }
  return withLock_(function () {
    const nombre = String(d.nombre || '').trim();
    if (!nombre) throw new AppError('El nombre es obligatorio.', 'VALIDATION');
    const tipo = String(d.tipo || '').toUpperCase();
    if (TIPOS_PRODUCTO.indexOf(tipo) === -1) throw new AppError('Seleccione el tipo de control: por unidad, por botella o sin inventario.', 'VALIDATION');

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

    // Empaque y costo (comunes)
    rec.unidades_por_caja = tipo === 'SERVICIO' ? 1
      : num_(d.unidades_por_caja === '' || d.unidades_por_caja === undefined ? 1 : d.unidades_por_caja, 'Unidades por caja', { gt: 0, int: true });
    rec.costo_caja = num_(d.costo_caja, tipo === 'SERVICIO' ? 'Costo' : 'Costo por caja', { min: 0, opcional: true });
    rec.impuesto_pct = num_(d.impuesto_pct === undefined || d.impuesto_pct === '' ? 0 : d.impuesto_pct, 'Impuesto (%)', { min: 0 });
    if (rec.impuesto_pct > 100) throw new AppError('El impuesto no puede ser mayor que 100 %.', 'VALIDATION');
    rec.precio_botella = '';
    rec.unidades_por_venta = '';

    if (tipo === 'UNIDAD' || tipo === 'SERVICIO') {
      rec.unidad = String(d.unidad || '').trim() || 'unidad';
      rec.precio_unidad = num_(d.precio_unidad, tipo === 'SERVICIO' ? 'Precio' : 'Precio de venta', { min: 0 });
      rec.unidades_por_venta = tipo === 'UNIDAD'
        ? num_(d.unidades_por_venta === '' || d.unidades_por_venta === undefined ? 1 : d.unidades_por_venta, 'Se vende de a', { gt: 0, int: true })
        : '';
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
      rec.precio_botella = num_(d.precio_botella, 'Precio de la botella completa', { min: 0, opcional: true });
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
    return productoPublico_(p, ctx);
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
