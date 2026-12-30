/**
 * ESQUEMA Y ACCESO A HOJAS
 * Cada hoja es una tabla: fila 1 = encabezados, una fila por registro.
 */
const SCHEMA = {
  Config: ['clave', 'valor'],
  Admins: ['email', 'nombre', 'activo', 'agregado_por', 'fecha'],
  Usuarios: ['email', 'nombre', 'foto', 'primer_acceso', 'ultimo_acceso'],
  // tipo: UNIDAD (latas, minis…), BOTELLA (tragos), SERVICIO (cóctel u otro sin inventario)
  Productos: ['id', 'nombre', 'categoria', 'tipo', 'unidad', 'precio_unidad', 'presentacion', 'onzas',
    'oz_por_trago', 'tragos_por_botella', 'precio_trago', 'activo', 'actualizado_por', 'actualizado_en',
    'unidades_por_caja', 'costo_caja', 'impuesto_pct', 'unidades_por_venta', 'precio_botella'],
  // Saldo derivado: solo lo escribe el backend junto con un movimiento.
  Deposito: ['producto_id', 'producto_nombre', 'cantidad', 'abiertas_n', 'abiertas_equiv', 'actualizado_en'],
  // estado: DISPONIBLE (en depósito) | ASIGNADA (en un bar) | CONSUMIDA (contada en un cierre) | BAJA | REVERTIDA (cierre anulado)
  BotellasAbiertas: ['id', 'producto_id', 'fraccion', 'ubicacion', 'estado', 'origen_cierre_id', 'fecha', 'actualizado_en',
    'cierre_consumo_id'],
  Eventos: ['id', 'nombre', 'tipo_actividad', 'fecha', 'lugar', 'estado', 'creado_por', 'creado_en', 'jornada_actual_id',
    'inicio_id', 'inicio_en', 'inicio_por', 'inicio_nombre'],
  // Conteo del depósito con el que arranca cada JORNADA (Jornadas.inicio_id = conteo vigente).
  // Eventos.inicio_* solo queda para conteos hechos antes de que fueran por jornada (valen para la primera).
  InventarioInicial: ['conteo_id', 'evento_id', 'producto_id', 'producto_nombre', 'cantidad', 'abiertas_equiv', 'segun_app', 'diferencia',
    'contado_por', 'contado_nombre', 'contado_en', 'jornada_id'],
  // Jornadas (día/noche) de cada evento. estado: ABIERTA (la actual) | CERRADA
  // mov_desde / mov_hasta: número del último movimiento al abrir / al cerrar (para reconstruir el depósito por jornada)
  Jornadas: ['id', 'evento_id', 'nombre', 'fecha', 'turno', 'orden', 'estado', 'abierta_por', 'abierta_en', 'cerrada_por', 'cerrada_en',
    'mov_desde', 'mov_hasta', 'inicio_id', 'inicio_en', 'inicio_por', 'inicio_nombre'],
  Bares: ['id', 'evento_id', 'nombre', 'orden', 'estado', 'cierre_vigente_id', 'zona', 'codigo'],
  Asignaciones: ['id', 'evento_id', 'bar_id', 'email', 'rol', 'activo', 'asignado_por', 'asignado_en',
    'retirado_por', 'retirado_en'],
  // cantidad/cerradas/fraccion = EFECTO SOBRE EL DEPÓSITO (+ entra, − sale).
  Movimientos: ['id', 'fecha', 'tipo', 'producto_id', 'cantidad', 'cerradas', 'fraccion', 'botella_abierta_id',
    'origen', 'destino', 'evento_id', 'bar_id', 'ref_tipo', 'ref_id', 'motivo', 'usuario_email', 'usuario_nombre',
    'costo_unitario', 'jornada_id'],
  Solicitudes: ['id', 'evento_id', 'bar_id', 'estado', 'nota', 'solicitado_por', 'solicitado_nombre', 'solicitado_en',
    'atendido_por', 'atendido_nombre', 'atendido_en', 'motivo_rechazo', 'nota_despacho', 'jornada_id',
    'recibido_por', 'recibido_nombre', 'recibido_en', 'nota_recepcion'],
  SolicitudDetalle: ['solicitud_id', 'producto_id', 'cant_pedida', 'cant_despachada'],
  // Entre bares del mismo evento. iniciada: ORIGEN (envía) | DESTINO (pide). estado: PENDIENTE | RECIBIDA | RECHAZADA | CANCELADA
  Transferencias: ['id', 'evento_id', 'jornada_id', 'bar_origen_id', 'bar_destino_id', 'iniciada', 'estado', 'nota',
    'creado_por', 'creado_nombre', 'creado_en', 'atendido_por', 'atendido_nombre', 'atendido_en', 'motivo_rechazo'],
  TransferenciaDetalle: ['transferencia_id', 'producto_id', 'cantidad'],
  // Cortesías y mermas registradas por el bar durante el evento (motivo obligatorio). estado: ACTIVA | ANULADA. tipo: MERMA | vacío = regalía
  Regalias: ['id', 'evento_id', 'jornada_id', 'bar_id', 'producto_id', 'cantidad', 'medida', 'equiv', 'motivo', 'persona', 'estado',
    'registrado_por', 'registrado_nombre', 'registrado_en', 'anulado_por', 'anulado_nombre', 'anulado_en', 'motivo_anulacion', 'tipo'],
  Cierres: ['id', 'evento_id', 'bar_id', 'version', 'estado', 'total_venta', 'dinero_reportado', 'diferencia',
    'observaciones', 'cerrado_por', 'cerrado_nombre', 'cerrado_en', 'anulado_por', 'anulado_nombre', 'anulado_en',
    'motivo_anulacion', 'venta_contado', 'venta_credito', 'valor_cortesias', 'valor_personal', 'valor_merma',
    'fondo', 'efectivo', 'efectivo_desglose', 'tarjeta', 'yappy', 'movil_pago', 'gastos_json', 'gastos_total', 'jornada_id'],
  CierreDetalle: ['cierre_id', 'producto_id', 'tipo', 'entregado_inicial', 'entregado_reposicion', 'entregado_total',
    'dev_cerradas', 'dev_fracciones', 'dev_total', 'vendido', 'tragos_por_botella', 'tragos_vendidos',
    'precio_aplicado', 'monto', 'unidades_por_venta', 'paquetes_vendidos', 'unidades_sueltas',
    'costo_unitario', 'costo_total', 'consumo', 'merma', 'cortesias', 'botellas_completas', 'precio_botella',
    'entregado_transferencia'],
  // Cortesías, consumo de personal y cuentas por cobrar de cada cierre (para "Cuentas y regalías")
  CierreConsumos: ['cierre_id', 'evento_id', 'bar_id', 'tipo', 'persona', 'producto_id', 'cantidad', 'medida', 'equiv',
    'precio_unitario', 'valor', 'jornada_id', 'motivo', 'regalia_id'],
  // Precios de venta por evento (bar_id vacío) o excepción por bar. Campo vacío = usa el precio base del producto.
  PreciosEvento: ['evento_id', 'bar_id', 'producto_id', 'precio_unidad', 'unidades_por_venta', 'precio_trago',
    'precio_botella', 'actualizado_por', 'actualizado_en'],
  Bitacora: ['fecha', 'accion', 'entidad', 'entidad_id', 'detalle_json', 'usuario_email', 'usuario_nombre'],
  // Informes generados en Google Drive (Etapa 9)
  // Teléfonos/equipos con notificaciones. email = correo o codigo:BAR-xxxx; vence y sello solo para sesiones con código de bar
  Dispositivos: ['id', 'endpoint', 'email', 'nombre', 'activo', 'vence', 'sello', 'creado_en', 'actualizado_en'],
  Informes: ['id', 'evento_id', 'jornada_id', 'titulo', 'pestanas', 'archivo_id', 'url', 'creado_por', 'creado_nombre', 'creado_en']
};

/** Columnas que se guardan como texto plano (evita que Sheets convierta ids/fechas). */
const TEXT_COL_RE = /^(id|.*_id|fecha|.*_en|email|.*_por|clave|dev_fracciones|.*_json|efectivo_desglose|persona|codigo|nota|nota_.*|motivo|motivo_.*|nombre|.*_nombre|lugar|zona|presentacion|endpoint|sello)$/;

/** Textos libres que Sheets pudo convertir en fecha ("Viernes 04/12") antes de guardarse como texto: setup() los repara. */
const TEXTO_LIBRE_RE = /^(nombre|.*_nombre|lugar|zona|presentacion)$/;

/** Hojas que nadie debe editar a mano (solo el sistema). */
const PROTECTED_SHEETS = ['Deposito', 'BotellasAbiertas', 'Movimientos', 'Cierres', 'CierreDetalle', 'CierreConsumos', 'Bitacora',
  'Transferencias', 'TransferenciaDetalle', 'Regalias', 'InventarioInicial', 'Dispositivos'];

class AppError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code || 'ERROR';
  }
}

function ss_() {
  if (!ss_.cached) {
    ss_.cached = CONFIG.SPREADSHEET_ID
      ? SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID)
      : SpreadsheetApp.getActiveSpreadsheet();
    if (!ss_.cached) throw new AppError('No se encontró la hoja de cálculo. Revise SPREADSHEET_ID en Config.gs.', 'CONFIG');
  }
  return ss_.cached;
}

function nowStr_() {
  return Utilities.formatDate(new Date(), CONFIG.ZONA_HORARIA, 'yyyy-MM-dd HH:mm:ss');
}

function todayStr_() {
  return Utilities.formatDate(new Date(), CONFIG.ZONA_HORARIA, 'yyyy-MM-dd');
}

function isTrue_(v) {
  return v === true || String(v).toUpperCase() === 'TRUE' || v === 1 || v === '1' || String(v).toUpperCase() === 'SI';
}

function normEmail_(e) {
  return String(e || '').trim().toLowerCase();
}

function normValue_(v) {
  if (v instanceof Date) {
    const fmt = (v.getHours() || v.getMinutes() || v.getSeconds()) ? 'yyyy-MM-dd HH:mm:ss' : 'yyyy-MM-dd';
    return Utilities.formatDate(v, CONFIG.ZONA_HORARIA, fmt);
  }
  return v;
}

/**
 * Acceso a tablas con caché por ejecución.
 * Los objetos devueltos traen _row (número de fila real en la hoja).
 */
const Db = {
  _rows: {},
  _headers: {},

  sheet(name) {
    const sh = ss_().getSheetByName(name);
    if (!sh) throw new AppError('Falta la hoja "' + name + '". Ejecute setup() en Apps Script.', 'CONFIG');
    return sh;
  },

  headers(name) {
    if (!this._headers[name]) {
      const sh = this.sheet(name);
      const lastCol = sh.getLastColumn();
      this._headers[name] = lastCol ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String) : [];
    }
    return this._headers[name];
  },

  all(name) {
    if (!this._rows[name]) {
      const sh = this.sheet(name);
      const headers = this.headers(name);
      const lastRow = sh.getLastRow();
      const out = [];
      if (lastRow > 1 && headers.length) {
        const values = sh.getRange(2, 1, lastRow - 1, headers.length).getValues();
        for (let i = 0; i < values.length; i++) {
          const r = values[i];
          if (r.every(function (c) { return c === '' || c === null; })) continue;
          const obj = { _row: i + 2 };
          for (let j = 0; j < headers.length; j++) obj[headers[j]] = normValue_(r[j]);
          out.push(obj);
        }
      }
      this._rows[name] = out;
    }
    return this._rows[name];
  },

  find(name, pred) {
    return this.all(name).filter(pred);
  },

  byId(name, id, key) {
    key = key || 'id';
    return this.all(name).find(function (r) { return String(r[key]) === String(id); }) || null;
  },

  _toRow(name, obj) {
    return this.headers(name).map(function (h) {
      const v = obj[h];
      return v === undefined || v === null ? '' : v;
    });
  },

  insert(name, obj) {
    return this.insertMany(name, [obj])[0];
  },

  insertMany(name, objs) {
    if (!objs.length) return [];
    const sh = this.sheet(name);
    const rows = objs.map(function (o) { return this._toRow(name, o); }, this);
    const start = sh.getLastRow() + 1;
    sh.getRange(start, 1, rows.length, rows[0].length).setValues(rows);
    const cache = this._rows[name];
    objs.forEach(function (o, i) {
      o._row = start + i;
      if (cache) cache.push(o);
    });
    return objs;
  },

  /** Actualiza un registro existente (obtenido de all/find/byId) con los campos de patch. */
  update(name, rec, patch) {
    if (!rec || !rec._row) throw new AppError('Registro inválido para actualizar en ' + name, 'ERROR');
    Object.keys(patch).forEach(function (k) { rec[k] = patch[k]; });
    const row = this._toRow(name, rec);
    this.sheet(name).getRange(rec._row, 1, 1, row.length).setValues([row]);
    return rec;
  },

  /** Agrega la columna si la hoja es de una versión anterior (así no hace falta volver a correr setup). Usar dentro de withLock_. */
  asegurarColumna(name, col) {
    const h = this.headers(name);
    if (h.indexOf(col) !== -1) return;
    this.sheet(name).getRange(1, h.length + 1, 1, 1).setValues([[col]]);
    delete this._headers[name];
    delete this._rows[name];
  },

  flush() {
    this._rows = {};
    this._headers = {};
  }
};

/* ---------- Candado y secuencias ---------- */

let LOCK_DEPTH_ = 0;

/** Ejecuta fn con el candado global. Reentrante dentro de la misma ejecución. */
function withLock_(fn) {
  if (LOCK_DEPTH_ > 0) return fn();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(CONFIG.LOCK_TIMEOUT_MS)) {
    throw new AppError('El sistema está ocupado con otra operación. Intente de nuevo en unos segundos.', 'BUSY');
  }
  LOCK_DEPTH_++;
  try {
    Db.flush(); // leer datos frescos una vez que tenemos el candado
    return fn();
  } finally {
    SpreadsheetApp.flush();
    LOCK_DEPTH_--;
    lock.releaseLock();
  }
}

/** Genera ids correlativos: nextId_('EV') → EV-0001 */
function nextId_(prefix) {
  return withLock_(function () {
    const props = PropertiesService.getScriptProperties();
    const key = 'seq:' + prefix;
    const n = Number(props.getProperty(key) || 0) + 1;
    props.setProperty(key, String(n));
    return prefix + '-' + ('000' + n).slice(-Math.max(4, String(n).length));
  });
}

/* ---------- Versiones para polling ---------- */

/** Marca un cambio. Sin eventoId solo sube la versión global (permisos, productos, depósito). */
function bumpVersion_(eventoId) {
  const props = PropertiesService.getScriptProperties();
  const g = Number(props.getProperty('v:global') || 0) + 1;
  const upd = { 'v:global': String(g) };
  if (eventoId) upd['v:' + eventoId] = String(Number(props.getProperty('v:' + eventoId) || 0) + 1);
  props.setProperties(upd);
}

/** Cambios que afectan permisos (admins, asignaciones, eventos, bares) invalidan el caché de contextos. */
function bumpPermisos_() {
  const props = PropertiesService.getScriptProperties();
  props.setProperty('v:permisos', String(Number(props.getProperty('v:permisos') || 0) + 1));
}

/* ---------- Bitácora ---------- */

function bitacora_(ctx, accion, entidad, entidadId, detalle) {
  Db.insert('Bitacora', {
    fecha: nowStr_(),
    accion: accion,
    entidad: entidad,
    entidad_id: entidadId || '',
    detalle_json: (function () {
      const det = ctx && ctx.demo ? Object.assign({}, detalle || {}, { modo_demo_operado_por: ctx.demo.real }) : detalle;
      return det ? JSON.stringify(det) : '';
    })(),
    usuario_email: ctx ? ctx.email : 'sistema',
    usuario_nombre: ctx ? ctx.nombre : 'Sistema'
  });
}
