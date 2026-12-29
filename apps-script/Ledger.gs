/**
 * LIBRO DE MOVIMIENTOS (núcleo de inventario)
 * Todo cambio de stock pasa por registrarMovimientos_(). Nunca se edita el depósito a mano.
 *
 * Convención: cerradas / fraccion / cantidad = efecto sobre el DEPÓSITO
 *   +  entra al depósito (INICIAL, ENTRADA, RETIRO, DEVOLUCION, AJUSTE positivo)
 *   −  sale del depósito (ASIGNACION, REPOSICION, AJUSTE negativo)
 * Para productos por botella, cantidad = botellas equivalentes (cerradas + fracción de abiertas).
 */

// RETIRO = corrección antes del cierre: inventario que vuelve de un bar al depósito (resta de lo entregado).
const TIPOS_MOV = ['INICIAL', 'ENTRADA', 'AJUSTE', 'ASIGNACION', 'REPOSICION', 'RETIRO', 'DEVOLUCION', 'REVERSO',
  'TRANSFERENCIA_SALIDA', 'TRANSFERENCIA_ENTRADA'];
// Tipos que cuentan como "entregado al bar" (con signo invertido: lo que sale del depósito entra al bar).
// Las transferencias van en pareja (sale de un bar y entra a otro): en el depósito suman cero.
const TIPOS_ENTREGA = ['ASIGNACION', 'REPOSICION', 'RETIRO', 'TRANSFERENCIA_SALIDA', 'TRANSFERENCIA_ENTRADA'];

function round4_(n) {
  return Math.round(Number(n) * 10000) / 10000;
}

/**
 * Registra movimientos de forma atómica: valida TODO primero y luego escribe.
 * Si una botella abierta se mueve, el llamador debe actualizar BotellasAbiertas antes de llamar.
 * @param {Object} ctx  contexto del usuario (email/nombre) o null para "Sistema"
 * @param {Array} movs  [{tipo, producto_id, cerradas, fraccion, botella_abierta_id, origen, destino,
 *                        evento_id, bar_id, ref_tipo, ref_id, motivo}]
 */
function registrarMovimientos_(ctx, movs) {
  if (LOCK_DEPTH_ === 0) throw new AppError('registrarMovimientos_ debe ejecutarse dentro de withLock_.', 'ERROR');
  if (!movs || !movs.length) return [];

  const v = validarMovimientos_(movs);
  return escribirMovimientos_(ctx, movs, v.productos, v.nuevoSaldo);
}

/**
 * Valida movimientos sin escribir nada. Lanza AppError si alguno es inválido o deja stock negativo.
 * Devuelve { productos, nuevoSaldo }.
 */
function validarMovimientos_(movs) {
  const productos = {};
  Db.all('Productos').forEach(function (p) { productos[p.id] = p; });
  const depo = {};
  Db.all('Deposito').forEach(function (d) { depo[d.producto_id] = d; });

  const nuevoSaldo = {};
  movs.forEach(function (m) {
    if (TIPOS_MOV.indexOf(m.tipo) === -1) throw new AppError('Tipo de movimiento inválido: ' + m.tipo, 'VALIDATION');
    const p = productos[m.producto_id];
    if (!p) throw new AppError('Producto no existe: ' + m.producto_id, 'VALIDATION');
    if (p.tipo === 'SERVICIO') throw new AppError(p.nombre + ' no lleva inventario (se registra solo como venta en el cierre).', 'VALIDATION');
    const cerradas = Number(m.cerradas || 0);
    const fraccion = Number(m.fraccion || 0);
    if (!isFinite(cerradas) || !isFinite(fraccion)) throw new AppError('Cantidad inválida para ' + p.nombre, 'VALIDATION');
    if (cerradas !== Math.trunc(cerradas)) throw new AppError('Las unidades/botellas cerradas deben ser enteras (' + p.nombre + ').', 'VALIDATION');
    if (p.tipo === 'UNIDAD' && fraccion !== 0) throw new AppError(p.nombre + ' se controla por unidad: no admite fracciones.', 'VALIDATION');
    if (m.tipo === 'AJUSTE' && !String(m.motivo || '').trim()) throw new AppError('Todo ajuste requiere un motivo.', 'VALIDATION');
    if (cerradas === 0 && fraccion === 0) throw new AppError('Movimiento sin cantidad para ' + p.nombre, 'VALIDATION');

    const actual = m.producto_id in nuevoSaldo
      ? nuevoSaldo[m.producto_id]
      : Number(depo[m.producto_id] ? depo[m.producto_id].cantidad : 0);
    const saldo = actual + cerradas;
    if (saldo < 0) {
      throw new AppError('Stock insuficiente de ' + p.nombre + ': disponible ' + actual + ', se intenta sacar ' + (-cerradas) + '.', 'STOCK');
    }
    nuevoSaldo[m.producto_id] = saldo;
  });
  return { productos: productos, nuevoSaldo: nuevoSaldo };
}

/** Escribe movimientos ya validados y actualiza el saldo del depósito. */
function escribirMovimientos_(ctx, movs, productos, nuevoSaldo) {
  const fecha = nowStr_();
  const jornadas = {};
  const jornadaDe = function (evId) {
    if (!evId) return '';
    if (!(evId in jornadas)) { const ev = Db.byId('Eventos', evId); jornadas[evId] = ev ? jornadaActualId_(ev) : ''; }
    return jornadas[evId];
  };
  const rows = movs.map(function (m) {
    const cerradas = Number(m.cerradas || 0);
    const fraccion = round4_(m.fraccion || 0);
    return {
      id: nextId_('MOV'),
      fecha: fecha,
      tipo: m.tipo,
      producto_id: m.producto_id,
      cantidad: round4_(cerradas + fraccion),
      cerradas: cerradas,
      fraccion: fraccion,
      botella_abierta_id: m.botella_abierta_id || '',
      origen: m.origen || '',
      destino: m.destino || '',
      evento_id: m.evento_id || '',
      bar_id: m.bar_id || '',
      ref_tipo: m.ref_tipo || '',
      ref_id: m.ref_id || '',
      motivo: m.motivo || '',
      usuario_email: ctx ? ctx.email : 'sistema',
      usuario_nombre: ctx ? ctx.nombre : 'Sistema',
      costo_unitario: m.costo_unitario === undefined ? '' : m.costo_unitario,
      jornada_id: m.jornada_id || jornadaDe(m.evento_id)
    };
  });
  Db.insertMany('Movimientos', rows);

  // Actualizar saldos del depósito (cerradas) y recalcular abiertas desde BotellasAbiertas
  Object.keys(nuevoSaldo).forEach(function (pid) {
    actualizarFilaDeposito_(productos[pid], nuevoSaldo[pid]);
  });

  bumpVersion_(movs[0].evento_id || null);
  return rows;
}

/** Escribe la fila del depósito de un producto (crea la fila si no existe). */
function actualizarFilaDeposito_(producto, cantidad) {
  const abiertas = Db.all('BotellasAbiertas').filter(function (b) {
    return b.producto_id === producto.id && b.ubicacion === 'DEPOSITO' && b.estado === 'DISPONIBLE';
  });
  const fila = {
    producto_nombre: producto.nombre,
    cantidad: cantidad,
    abiertas_n: abiertas.length,
    abiertas_equiv: round4_(abiertas.reduce(function (s, b) { return s + Number(b.fraccion || 0); }, 0)),
    actualizado_en: nowStr_()
  };
  const existente = Db.byId('Deposito', producto.id, 'producto_id');
  if (existente) {
    Db.update('Deposito', existente, fila);
  } else {
    fila.producto_id = producto.id;
    Db.insert('Deposito', fila);
  }
}

/**
 * Reconstruye la hoja Deposito a partir de Movimientos y BotellasAbiertas.
 * Sirve para auditar: si el resultado difiere de lo que había, algo se editó a mano.
 * Ejecutar desde el menú "Inventario" de la hoja.
 */
function recalcularDeposito() {
  return withLock_(function () {
    const saldo = {};
    Db.all('Movimientos').forEach(function (m) {
      saldo[m.producto_id] = (saldo[m.producto_id] || 0) + Number(m.cerradas || 0);
    });
    const diferencias = [];
    Db.all('Productos').forEach(function (p) {
      const calc = saldo[p.id] || 0;
      const fila = Db.byId('Deposito', p.id, 'producto_id');
      const antes = fila ? Number(fila.cantidad || 0) : 0;
      if (antes !== calc) diferencias.push(p.nombre + ': hoja ' + antes + ' → calculado ' + calc);
      if (fila || calc !== 0) actualizarFilaDeposito_(p, calc);
    });
    bumpVersion_(null);
    const msg = diferencias.length ? 'Se corrigieron diferencias:\n' + diferencias.join('\n') : 'El depósito cuadra con los movimientos.';
    bitacora_(null, 'RECALCULAR_DEPOSITO', 'Deposito', '', { diferencias: diferencias });
    aviso_(msg);
    return msg;
  });
}
