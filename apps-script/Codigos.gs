/**
 * ACCESO CON CÓDIGO DE BAR
 * Alternativa al correo de Google para las cajeras: el bar tiene un código (de entrada, su nombre: "BAR 1") y quien lo
 * escribe, junto con su nombre, entra como cajera de ESE bar y de ningún otro.
 *
 * Seguridad:
 *  - Los códigos simples (BAR 1) se adivinan: cualquiera con el enlace podría entrar a ese bar. Sirven para probar;
 *    para un evento real el admin puede poner otro o generar uno al azar.
 *  - El código lo cambia o quita solo el administrador general. Lo ven él y los administradores de ese evento.
 *  - La sesión es un token firmado por el servidor (HMAC). La firma incluye el código vigente: al cambiarlo o
 *    quitarlo, todas las sesiones abiertas con el código anterior dejan de servir.
 *  - Nunca da permisos de administrador: el contexto se arma en buildContext_ solo con ese bar.
 *  - Hay un límite global de intentos fallidos.
 *  - Todo queda registrado como "María (Bar 1)" / codigo:BAR-0001.
 */

// Sin vocales ni caracteres que se confundan (0/O, 1/I/L). Así tampoco se forman palabras ni fechas.
const ALFABETO_CODIGO = 'BCDFGHJKMNPQRSTVWXYZ23456789';
const LARGO_CODIGO = 6;      // de los generados al azar
const MIN_CODIGO = 3;
const MAX_CODIGO = 12;
const HORAS_SESION_CODIGO = 16;
const MAX_FALLOS_CODIGO = 100; // en 10 minutos, entre todos
const CODIGO_QUITADO = '-';    // el admin lo quitó a propósito: setup() no vuelve a crearlo

/** "Bar 1", "bar-1" y "BAR1" son el mismo código. */
function normCodigo_(c) { return String(c || '').normalize('NFD').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
/** Código vigente del bar o '' si no tiene. */
function codigoDe_(bar) { return bar ? normCodigo_(bar.codigo) : ''; }

/** Texto escrito por una persona: sin espacios de más, con tope de largo y sin que Sheets lo tome como fórmula. */
function textoLibre_(s, max) {
  return String(s === undefined || s === null ? '' : s).replace(/\s+/g, ' ').trim().replace(/^[=+\-@\s]+/, '').slice(0, max || 300);
}

/** Códigos en uso en eventos sin finalizar: { codigo: bar_id }. Los de eventos finalizados se pueden repetir. */
function codigosEnUso_() {
  const vivos = {};
  Db.all('Eventos').forEach(function (e) { if (e.estado !== 'FINALIZADO') vivos[e.id] = true; });
  const usados = {};
  Db.all('Bares').forEach(function (b) { if (vivos[b.evento_id] && codigoDe_(b)) usados[codigoDe_(b)] = b.id; });
  return usados;
}

/** Código inicial de un bar: su propio nombre (Bar 1 → BAR1). Si otro evento en curso ya lo usa, uno al azar. */
function codigoInicial_(nombre) {
  const c = normCodigo_(nombre).slice(0, MAX_CODIGO);
  return c.length >= MIN_CODIGO && !codigosEnUso_()[c] ? c : nuevoCodigo_();
}

/** Al reactivar un evento finalizado, sus códigos pueden estar ya en uso en otro: esos bares reciben uno nuevo. */
function resolverCodigosRepetidos_(eventoId) {
  const usados = codigosEnUso_();
  Db.all('Bares').forEach(function (b) {
    if (b.evento_id === eventoId && codigoDe_(b) && usados[codigoDe_(b)]) Db.update('Bares', b, { codigo: nuevoCodigo_() });
  });
}

function nuevoCodigo_() {
  const usados = codigosEnUso_();
  for (let intento = 0; intento < 50; intento++) {
    const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid());
    let c = '';
    for (let i = 0; i < LARGO_CODIGO; i++) c += ALFABETO_CODIGO.charAt(((bytes[i] + 256) % 256) % ALFABETO_CODIGO.length);
    if (!usados[c]) return c;
  }
  throw new AppError('No se pudo generar el código. Intente de nuevo.', 'ERROR');
}

/** Pone código a los bares de eventos sin finalizar que todavía no tienen. Devuelve cuántos creó. */
function completarCodigos_() {
  const vivos = {};
  Db.all('Eventos').forEach(function (e) { if (e.estado !== 'FINALIZADO') vivos[e.id] = true; });
  let n = 0;
  Db.all('Bares').forEach(function (b) {
    if (!vivos[b.evento_id] || String(b.codigo || '').trim()) return;
    Db.update('Bares', b, { codigo: codigoInicial_(b.nombre) });
    n++;
  });
  return n;
}

function secretoCodigo_() {
  const props = PropertiesService.getScriptProperties();
  const s = props.getProperty('codigo_secreto');
  if (s) return s;
  return withLock_(function () {
    const otra = props.getProperty('codigo_secreto');
    if (otra) return otra;
    const nuevo = Utilities.getUuid() + Utilities.getUuid();
    props.setProperty('codigo_secreto', nuevo);
    return nuevo;
  });
}

function firmaCodigo_(payload, codigo) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(payload + '|' + codigo, secretoCodigo_())).replace(/=+$/, '');
}

function esTokenCodigo_(token) { return typeof token === 'string' && token.indexOf('bar.') === 0; }

/**
 * Entrar con código (única acción que no pide sesión). data: { codigo, nombre }
 * Devuelve { token } para usar igual que el token de Google.
 */
function actionCodigoEntrar_(d) {
  const nombre = String((d && d.nombre) || '').replace(/[^A-Za-zÀ-ÖØ-öø-ÿ0-9 .'-]/g, '').replace(/\s+/g, ' ').replace(/^[^A-Za-zÀ-ÖØ-öø-ÿ]+/, '').trim().slice(0, 40);
  if (nombre.length < 2) throw new AppError('Escriba su nombre: queda en el registro de lo que haga.', 'VALIDATION');
  const cache = CacheService.getScriptCache();
  const fallos = Number(cache.get('codigo:fallos') || 0);
  if (fallos >= MAX_FALLOS_CODIGO) throw new AppError('Demasiados intentos con códigos incorrectos. Espere unos minutos.', 'CODIGO');

  const codigo = normCodigo_(d.codigo);
  const barId = codigo.length >= MIN_CODIGO ? codigosEnUso_()[codigo] : null;
  const bar = barId ? Db.byId('Bares', barId) : null;
  if (!bar) {
    cache.put('codigo:fallos', String(fallos + 1), 600);
    throw new AppError('Código incorrecto. Revíselo o pídaselo al administrador.', 'CODIGO');
  }
  const ev = Db.byId('Eventos', bar.evento_id);

  const payload = Utilities.base64EncodeWebSafe(JSON.stringify({
    b: bar.id, n: nombre, exp: Math.floor(Date.now() / 1000) + HORAS_SESION_CODIGO * 3600
  }), Utilities.Charset.UTF_8);
  withLock_(function () {
    bitacora_({ email: 'codigo:' + bar.id, nombre: nombre + ' (' + bar.nombre + ')' }, 'ENTRADA_CODIGO', 'Bares', bar.id, { evento: ev.nombre, bar: bar.nombre });
  });
  return { token: 'bar.' + payload + '.' + firmaCodigo_(payload, codigo), bar: bar.nombre, evento: ev.nombre };
}

/** Valida un token de código y devuelve la identidad {email, name, picture, exp, codigoBar}. */
function verificarTokenCodigo_(token) {
  const mal = function (msg) { return new AppError(msg || 'Sesión no válida. Entre de nuevo con el código del bar.', 'AUTH'); };
  const partes = token.split('.');
  if (partes.length !== 3) throw mal();
  const cache = CacheService.getScriptCache();
  const vPerm = PropertiesService.getScriptProperties().getProperty('v:permisos') || '0';
  const key = 'tokb:' + vPerm + ':' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token));
  const ahora = Math.floor(Date.now() / 1000);
  const hit = cache.get(key);
  if (hit) {
    const g = JSON.parse(hit);
    if (g.exp > ahora) return g;
  }
  let p;
  try {
    p = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(partes[1])).getDataAsString('UTF-8'));
  } catch (e) { throw mal(); }
  const bar = Db.byId('Bares', p.b);
  const codigo = codigoDe_(bar);
  if (!codigo || firmaCodigo_(partes[1], codigo) !== partes[2]) throw mal('El código de este bar cambió. Pida el código nuevo al administrador.');
  if (!(Number(p.exp) > ahora)) throw mal('Su sesión terminó. Entre de nuevo con el código del bar.');
  const ident = { email: 'codigo:' + bar.id, name: p.n + ' (' + bar.nombre + ')', picture: '', exp: Number(p.exp), codigoBar: bar.id };
  cache.put(key, JSON.stringify(ident), CONFIG.CTX_CACHE_SEG);
  return ident;
}

/** Cambia o quita el código de un bar. Solo admin general. data: { bar_id, codigo? (vacío = al azar), quitar?: bool } */
function actionBaresCodigo_(ctx, d) {
  requireAdmin_(ctx);
  return withLock_(function () {
    const bar = Db.byId('Bares', d.bar_id);
    if (!bar) throw new AppError('Bar no encontrado.', 'NOT_FOUND');
    if (Db.headers('Bares').indexOf('codigo') === -1) throw new AppError('Falta la columna "codigo" en Bares. Ejecute setup() en Apps Script.', 'CONFIG');
    const tenia = !!codigoDe_(bar);
    const pedido = normCodigo_(d.codigo);
    if (!d.quitar && String(d.codigo || '').trim()) {
      if (pedido.length < MIN_CODIGO || pedido.length > MAX_CODIGO) throw new AppError('El código debe tener de ' + MIN_CODIGO + ' a ' + MAX_CODIGO + ' letras o números.', 'VALIDATION');
      const dueno = codigosEnUso_()[pedido];
      if (dueno && dueno !== bar.id) throw new AppError('Ese código ya lo usa otro bar de un evento en curso. Elija otro.', 'VALIDATION');
    }
    const codigo = d.quitar ? CODIGO_QUITADO : pedido || nuevoCodigo_();
    Db.update('Bares', bar, { codigo: codigo });
    // El código nunca se escribe en la bitácora
    bitacora_(ctx, d.quitar ? 'CODIGO_QUITADO' : tenia ? 'CODIGO_CAMBIADO' : 'CODIGO_CREADO', 'Bares', bar.id, { bar: bar.nombre });
    cambioPermisos_(bar.evento_id);
    return { bar_id: bar.id, codigo: codigoDe_(bar) };
  });
}
