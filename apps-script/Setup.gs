/**
 * INSTALACIÓN Y DATOS DE PRUEBA
 * 1) Ejecutar setup() una vez (crea hojas, encabezados, protecciones y te agrega como admin).
 * 2) Editar los correos de prueba abajo y ejecutar seedDatosPrueba().
 */

// Cajeras de los datos de prueba: usuarios ficticios para el MODO DEMO ("Ver como").
// Para probar con cuentas reales, cámbielos por correos Gmail reales.
const SEED_CAJERA_1 = 'cajera1@demo.local';
const SEED_CAJERA_2 = 'cajera2@demo.local';

/** Menú en la hoja de cálculo. */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Inventario')
    .addItem('1. Configurar hojas', 'setup')
    .addItem('2. Cargar datos de prueba', 'seedDatosPrueba')
    .addSeparator()
    .addItem('Recalcular depósito (auditoría)', 'recalcularDeposito')
    .addItem('Aplicar cambios hechos a mano en Admins/Asignaciones', 'refrescarPermisos')
    .addItem('Autorizar informes en Google Drive', 'autorizarInformes')
    .addSeparator()
    .addItem('Preparar demo (datos de prueba + "Ver como")', 'prepararDemo')
    .addItem('Desactivar modo demo', 'desactivarDemo')
    .addToUi();
}

/** Si se edita a mano Admins, Asignaciones, Eventos o Bares, ejecutar esto para que la app lo note. */
function refrescarPermisos() {
  bumpPermisos_();
  bumpVersion_(null);
  aviso_('Listo: los usuarios verán los cambios de acceso en los próximos segundos.');
}

function setup() {
  const ss = ss_();
  ss.setSpreadsheetTimeZone(CONFIG.ZONA_HORARIA);

  Object.keys(SCHEMA).forEach(function (name) {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    const headers = SCHEMA[name];
    const lastCol = sh.getLastColumn();
    const actuales = lastCol ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String) : [];

    // Agrega columnas faltantes al final (permite migrar sin borrar datos).
    const faltantes = headers.filter(function (h) { return actuales.indexOf(h) === -1; });
    if (faltantes.length) {
      sh.getRange(1, actuales.filter(String).length + 1, 1, faltantes.length).setValues([faltantes]);
    }
    const finales = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
    sh.getRange(1, 1, 1, finales.length).setFontWeight('bold').setBackground('#1f2937').setFontColor('#ffffff');
    sh.setFrozenRows(1);
    finales.forEach(function (h, i) {
      if (!TEXT_COL_RE.test(h)) return;
      const n = sh.getLastRow() - 1;
      const valores = n > 0 && TEXTO_LIBRE_RE.test(h) ? sh.getRange(2, i + 1, n, 1).getValues() : [];
      sh.getRange(2, i + 1, sh.getMaxRows() - 1, 1).setNumberFormat('@');
      if (valores.some(function (r) { return r[0] instanceof Date; })) {
        sh.getRange(2, i + 1, n, 1).setValues(valores.map(function (r) { return [normValue_(r[0])]; }));
      }
    });
  });

  // Elimina la hoja por defecto si quedó vacía.
  ['Hoja 1', 'Hoja1', 'Sheet1'].forEach(function (n) {
    const sh = ss.getSheetByName(n);
    if (sh && sh.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(sh);
  });

  Db.flush();
  withLock_(function () {
    setConfigDefault_('nombre_empresa', 'Servicio de Bar');
    const zona = Db.byId('Config', 'zona_horaria', 'clave');
    if (zona) Db.update('Config', zona, { valor: CONFIG.ZONA_HORARIA }); else setConfigDefault_('zona_horaria', CONFIG.ZONA_HORARIA);
    setConfigDefault_('moneda', 'USD');
    setConfigDefault_('version_esquema', '1');
    setConfigDefault_('modo_demo', 'NO');

    // El dueño (quien ejecuta setup) queda como administrador general.
    const owner = normEmail_(Session.getEffectiveUser().getEmail());
    if (owner && !Db.byId('Admins', owner, 'email')) {
      Db.insert('Admins', { email: owner, nombre: 'Dueño', activo: true, agregado_por: 'setup', fecha: nowStr_() });
    }
  });

  // Los bares de eventos en curso que no tienen código de acceso reciben uno
  withLock_(function () { completarCodigos_(); });

  // Etapa 8: los eventos anteriores pasan a tener "Jornada 1"
  Db.flush();
  Db.all('Eventos').forEach(function (ev) { if (!ev.jornada_actual_id) jornadaActualId_(ev); });

  // Jornadas cuyo nombre ("Viernes 04/12") quedó convertido en fecha
  Db.all('Jornadas').forEach(function (j) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(j.nombre))) Db.update('Jornadas', j, { nombre: nombreJornada_(j.fecha, j.turno) });
  });

  protegerHojas_();
  bumpPermisos_();
  bumpVersion_(null);
  aviso_('Hojas configuradas. Usted quedó como administrador general.');
}

function setConfigDefault_(clave, valor) {
  if (!Db.byId('Config', clave, 'clave')) Db.insert('Config', { clave: clave, valor: valor });
}

/** Las hojas de inventario solo las edita el dueño/sistema (el script corre como el dueño). */
function protegerHojas_() {
  const ss = ss_();
  PROTECTED_SHEETS.forEach(function (name) {
    const sh = ss.getSheetByName(name);
    if (!sh) return;
    if (sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).length) return;
    const p = sh.protect().setDescription('Solo el sistema escribe aquí. No editar a mano.');
    p.removeEditors(p.getEditors());
    if (p.canDomainEdit()) p.setDomainEdit(false);
  });
}

/**
 * Datos de prueba: 6 productos, stock inicial, 1 evento, 2 bares, 2 cajeras
 * y una asignación inicial a cada bar. Se puede ejecutar una sola vez.
 */
function seedDatosPrueba() {
  withLock_(function () {
    if (Db.all('Eventos').some(function (e) { return e.nombre === 'Evento de Prueba'; })) {
      throw new Error('Los datos de prueba ya fueron cargados.');
    }
    const owner = normEmail_(Session.getEffectiveUser().getEmail());
    const sys = { email: owner, nombre: 'Datos de prueba' };
    const now = nowStr_();

    // --- Productos ---
    const prods = [
      { nombre: 'Cerveza (lata)', categoria: 'Cerveza', tipo: 'UNIDAD', unidad: 'lata', precio_unidad: 4, unidades_por_caja: 24, costo_caja: 18 },
      { nombre: 'Agua', categoria: 'Sin alcohol', tipo: 'UNIDAD', unidad: 'botella', precio_unidad: 2, unidades_por_caja: 24, costo_caja: 7.2 },
      { nombre: 'Refresco (lata)', categoria: 'Sin alcohol', tipo: 'UNIDAD', unidad: 'lata', precio_unidad: 2, unidades_por_caja: 24, costo_caja: 17 },
      { nombre: 'Ron', categoria: 'Licor', tipo: 'BOTELLA', presentacion: 'Medio galón', onzas: 64, oz_por_trago: 3, tragos_por_botella: 24, precio_trago: 5, precio_botella: 100, unidades_por_caja: 6, costo_caja: 150, impuesto_pct: 10 },
      { nombre: 'Whisky', categoria: 'Licor', tipo: 'BOTELLA', presentacion: '750 ml', onzas: 25.4, oz_por_trago: 1.5, tragos_por_botella: 16, precio_trago: 8, precio_botella: 110, unidades_por_caja: 12, costo_caja: 438, impuesto_pct: 10 },
      { nombre: 'Vodka', categoria: 'Licor', tipo: 'BOTELLA', presentacion: '1 litro', onzas: 33.8, oz_por_trago: 1.5, tragos_por_botella: 22, precio_trago: 6, unidades_por_caja: 12, costo_caja: 250, impuesto_pct: 10 }
    ].map(function (p) {
      return Object.assign({
        id: nextId_('P'), unidad: '', precio_unidad: '', presentacion: '', onzas: '', oz_por_trago: '',
        tragos_por_botella: '', precio_trago: '', precio_botella: '', unidades_por_caja: 1, costo_caja: '', impuesto_pct: 0,
        unidades_por_venta: p.tipo === 'UNIDAD' ? 1 : '', activo: true, actualizado_por: owner, actualizado_en: now
      }, p);
    });
    Db.insertMany('Productos', prods);
    // Un cóctel sin inventario (se anota cuántos se vendieron en el cierre)
    Db.insert('Productos', { id: nextId_('P'), nombre: 'Cóctel de la casa', categoria: 'Cócteles', tipo: 'SERVICIO', unidad: 'cóctel', precio_unidad: 10,
      presentacion: '', onzas: '', oz_por_trago: '', tragos_por_botella: '', precio_trago: '', precio_botella: '', unidades_por_caja: 1,
      costo_caja: 2.5, impuesto_pct: 0, unidades_por_venta: '', activo: true, actualizado_por: owner, actualizado_en: now });
    const P = {};
    prods.forEach(function (p) { P[p.nombre.split(' ')[0]] = p.id; });

    // --- Inventario inicial del depósito ---
    const inicial = { Cerveza: 240, Agua: 120, Refresco: 120, Ron: 10, Whisky: 12, Vodka: 8 };
    registrarMovimientos_(sys, Object.keys(inicial).map(function (k) {
      return { tipo: 'INICIAL', producto_id: P[k], cerradas: inicial[k], destino: 'DEPOSITO', motivo: 'Datos de prueba' };
    }));

    // Una botella de ron abierta a la mitad en el depósito (para probar parciales).
    const abierta = { id: nextId_('BA'), producto_id: P.Ron, fraccion: 0.5, ubicacion: 'DEPOSITO', estado: 'DISPONIBLE', origen_cierre_id: '', fecha: now, actualizado_en: now };
    Db.insert('BotellasAbiertas', abierta);
    registrarMovimientos_(sys, [{
      tipo: 'INICIAL', producto_id: P.Ron, fraccion: 0.5, botella_abierta_id: abierta.id,
      destino: 'DEPOSITO', motivo: 'Botella abierta de prueba'
    }]);

    // --- Evento, bares y personal ---
    const ev = { id: nextId_('EV'), nombre: 'Evento de Prueba', tipo_actividad: 'Boda', fecha: todayStr_(), lugar: 'Salón de prueba', estado: 'ACTIVO', creado_por: owner, creado_en: now };
    Db.insert('Eventos', ev);
    const bar1 = { id: nextId_('BAR'), evento_id: ev.id, nombre: 'Bar 1', orden: 1, estado: 'ABIERTO', cierre_vigente_id: '', codigo: codigoInicial_('Bar 1') };
    const bar2 = { id: nextId_('BAR'), evento_id: ev.id, nombre: 'Bar 2', orden: 2, estado: 'ABIERTO', cierre_vigente_id: '', codigo: codigoInicial_('Bar 2') };
    Db.insertMany('Bares', [bar1, bar2]);

    const asig = function (barId, email, rol) {
      return { id: nextId_('AS'), evento_id: ev.id, bar_id: barId, email: email, rol: rol, activo: true, asignado_por: owner, asignado_en: now, retirado_por: '', retirado_en: '' };
    };
    Db.insertMany('Asignaciones', [
      asig('', owner, 'ADMIN_EVENTO'),
      asig(bar1.id, normEmail_(SEED_CAJERA_1), 'CAJERA'),
      asig(bar2.id, normEmail_(SEED_CAJERA_2), 'CAJERA')
    ]);

    // --- Asignación inicial a los bares ---
    const asignar = function (bar, items) {
      return Object.keys(items).map(function (k) {
        return { tipo: 'ASIGNACION', producto_id: P[k], cerradas: -items[k], origen: 'DEPOSITO', destino: bar.id, evento_id: ev.id, bar_id: bar.id, motivo: 'Asignación inicial de prueba' };
      });
    };
    registrarMovimientos_(sys, asignar(bar1, { Cerveza: 48, Agua: 24, Ron: 2, Whisky: 2 }));
    registrarMovimientos_(sys, asignar(bar2, { Cerveza: 48, Refresco: 24, Ron: 2, Vodka: 2 }));

    bitacora_(sys, 'SEED', 'Sistema', '', { evento: ev.id });
  });
  bumpPermisos_();
  aviso_('Datos de prueba cargados: 1 evento, 2 bares, 2 cajeras (' + SEED_CAJERA_1 + ', ' + SEED_CAJERA_2 + ').');
}

/**
 * Aviso que NO detiene la ejecución: queda en el "Registro de ejecución" del editor y aparece como
 * notificación abajo a la derecha en la hoja de cálculo (si está abierta).
 * (Antes usaba un cuadro con "Aceptar": si se ejecutaba desde el editor, el cuadro quedaba esperando
 *  en la pestaña de la hoja y la función terminaba por "tiempo máximo de ejecución".)
 */
function aviso_(msg) {
  console.log(msg);
  try { ss_().toast(msg, 'Inventario Bar', 15); } catch (e) { /* sin hoja abierta */ }
}
