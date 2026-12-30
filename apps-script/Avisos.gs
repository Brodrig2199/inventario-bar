/**
 * NOTIFICACIONES EN EL TELÉFONO (Web Push), aunque la app esté cerrada.
 * Sin servicios externos que configurar: cada navegador entrega una dirección propia (endpoint) de Google, Apple, Mozilla o
 * Microsoft, y aquí se le envía un "toque" VACÍO firmado con la clave del servidor (estándar VAPID, ES256).
 * El texto nunca viaja en el toque: el teléfono lo pide a este mismo Web App con avisos.leer.
 *  - La clave se crea sola la primera vez y vive en las propiedades del script.
 *  - Quién recibe cada aviso se decide al enviarlo, con los permisos de ese momento.
 *  - Un fallo al notificar nunca afecta la operación (el pedido ya quedó guardado).
 */
const PUSH_HOSTS_RE = /^https:\/\/(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)\/[\x21-\x7e]+$/;
const MAX_DISPOSITIVOS = 10; // por persona
let AVISOS_COLA_ = [];

/* ---------- Curva P-256 (Apps Script no trae firma ES256) ---------- */
function p256_() {
  if (!p256_.c) {
    const h = function (s) { return BigInt('0x' + s); };
    p256_.c = {
      p: h('ffffffff00000001000000000000000000000000ffffffffffffffffffffffff'), n: h('ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551'),
      g: [h('6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'), h('4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5')],
      cero: BigInt(0), uno: BigInt(1), dos: BigInt(2), tres: BigInt(3)
    };
  }
  return p256_.c;
}
function modP_(a, m) { const r = a % m; return r < p256_().cero ? r + m : r; }
function invP_(a, m) {
  const c = p256_();
  let r0 = m, r1 = modP_(a, m), t0 = c.cero, t1 = c.uno;
  while (r1 !== c.cero) {
    const q = r0 / r1;
    const r2 = r0 - q * r1; r0 = r1; r1 = r2;
    const t2 = t0 - q * t1; t0 = t1; t1 = t2;
  }
  return modP_(t0, m);
}
function sumaP_(P, Q) {
  if (!P) return Q;
  if (!Q) return P;
  const c = p256_();
  let l;
  if (P[0] === Q[0]) {
    if (modP_(P[1] + Q[1], c.p) === c.cero) return null;
    l = modP_((c.tres * P[0] * P[0] - c.tres) * invP_(c.dos * P[1], c.p), c.p);
  } else l = modP_((Q[1] - P[1]) * invP_(Q[0] - P[0], c.p), c.p);
  const x = modP_(l * l - P[0] - Q[0], c.p);
  return [x, modP_(l * (P[0] - x) - P[1], c.p)];
}
function porG_(k) {
  let R = null, A = p256_().g;
  const bits = k.toString(2);
  for (let i = bits.length - 1; i >= 0; i--) { if (bits.charAt(i) === '1') R = sumaP_(R, A); A = sumaP_(A, A); }
  return R;
}
function hexDeBytes_(b) { return b.map(function (x) { return ('0' + ((x + 256) % 256).toString(16)).slice(-2); }).join(''); }
/** BigInt → 32 bytes con signo, como los usa Utilities. */
function bytes32_(n) {
  const h = ('0'.repeat(64) + n.toString(16)).slice(-64);
  const out = [];
  for (let i = 0; i < 64; i += 2) { const v = parseInt(h.substr(i, 2), 16); out.push(v > 127 ? v - 256 : v); }
  return out;
}
function b64u_(x) { return Utilities.base64EncodeWebSafe(x).replace(/=+$/, ''); }
function sha256_(s) { return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s); }

/** Firma ES256 (r‖s). El número secreto k sale de HMAC(clave, mensaje): no depende de un generador al azar. */
function firmarEs256_(texto, d) {
  const c = p256_();
  const hash = sha256_(texto);
  const z = BigInt('0x' + hexDeBytes_(hash));
  for (let i = 0; i < 100; i++) {
    const k = BigInt('0x' + hexDeBytes_(Utilities.computeHmacSha256Signature(hash.concat([i]), bytes32_(d))));
    if (k === c.cero || k >= c.n) continue;
    const r = modP_(porG_(k)[0], c.n);
    const s = modP_(invP_(k, c.n) * (z + r * d), c.n);
    if (r !== c.cero && s !== c.cero) return bytes32_(r).concat(bytes32_(s));
  }
  throw new Error('No se pudo firmar la notificación.');
}

/** { d, publica } La clave se genera una sola vez; cambiarla obligaría a activar de nuevo cada teléfono. */
function clavePush_() {
  const props = PropertiesService.getScriptProperties();
  let priv = props.getProperty('push_privada'), pub = props.getProperty('push_publica');
  if (!priv || !pub) {
    withLock_(function () {
      priv = props.getProperty('push_privada'); pub = props.getProperty('push_publica');
      if (priv && pub) return;
      const c = p256_();
      let d;
      do {
        d = BigInt('0x' + hexDeBytes_(sha256_([1, 2, 3, 4].map(function () { return Utilities.getUuid(); }).join('|'))));
      } while (d === c.cero || d >= c.n);
      const Q = porG_(d);
      priv = d.toString(16);
      pub = b64u_([4].concat(bytes32_(Q[0]), bytes32_(Q[1])));
      props.setProperty('push_privada', priv);
      props.setProperty('push_publica', pub);
    });
  }
  return { d: BigInt('0x' + priv), publica: pub };
}

function cabeceraVapid_(endpoint) {
  const origen = endpoint.match(/^https:\/\/[^\/]+/)[0];
  const clave = clavePush_();
  const cache = CacheService.getScriptCache();
  const key = 'vapid:' + origen;
  let jwt = cache.get(key);
  if (!jwt) {
    const cuerpo = b64u_(JSON.stringify({ typ: 'JWT', alg: 'ES256' })) + '.' +
      b64u_(JSON.stringify({ aud: origen, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: CONFIG.SITIO_URL }));
    jwt = cuerpo + '.' + b64u_(firmarEs256_(cuerpo, clave.d));
    cache.put(key, jwt, 6 * 3600);
  }
  return 'vapid t=' + jwt + ', k=' + clave.publica;
}

/* ---------- Dispositivos ---------- */

function hayDispositivos_() { return !!ss_().getSheetByName('Dispositivos'); }
function dispositivo_(endpoint) {
  return endpoint && hayDispositivos_() ? Db.all('Dispositivos').find(function (x) { return x.endpoint === endpoint; }) || null : null;
}
/** Sello del código del bar: si el código cambia, los teléfonos que entraron con el anterior dejan de recibir. */
function selloCodigo_(barId) {
  const codigo = codigoDe_(Db.byId('Bares', barId));
  return codigo ? firmaCodigo_('dispositivo|' + barId, codigo) : '';
}

/** Clave pública que el navegador necesita para activar las notificaciones. */
function actionAvisosClave_() { return { clave: clavePush_().publica }; }

/** Este teléfono recibirá los avisos de la sesión actual. data: { endpoint } */
function actionAvisosActivar_(ctx, d, ident) {
  const endpoint = String(d.endpoint || '');
  if (endpoint.length > 1000 || !PUSH_HOSTS_RE.test(endpoint)) throw new AppError('Este navegador no permite notificaciones de la app.', 'VALIDATION');
  if (!hayDispositivos_()) throw new AppError('Falta la hoja "Dispositivos". Ejecute setup() en Apps Script.', 'CONFIG');
  const datos = {
    email: ctx.email, nombre: ctx.nombre, activo: true,
    vence: ident && ident.codigoBar ? ident.exp : '', sello: ident && ident.codigoBar ? selloCodigo_(ident.codigoBar) : ''
  };
  const igual = function (r) { return r && isTrue_(r.activo) && r.email === datos.email && r.nombre === datos.nombre && String(r.vence) === String(datos.vence) && r.sello === datos.sello; };
  if (igual(dispositivo_(endpoint))) return { ok: true };
  return withLock_(function () {
    const now = nowStr_();
    const r = dispositivo_(endpoint);
    if (r) Db.update('Dispositivos', r, Object.assign(datos, { actualizado_en: now }));
    else Db.insert('Dispositivos', Object.assign({ id: nextId_('DIS'), endpoint: endpoint, creado_en: now, actualizado_en: now }, datos));
    Db.all('Dispositivos').filter(function (x) { return x.email === ctx.email && isTrue_(x.activo); })
      .sort(function (a, b) { return String(b.actualizado_en).localeCompare(String(a.actualizado_en)) || b._row - a._row; })
      .slice(MAX_DISPOSITIVOS).forEach(function (x) { Db.update('Dispositivos', x, { activo: false }); });
    return { ok: true };
  });
}

/** Sin sesión: quien conoce el endpoint (secreto del propio navegador) puede darlo de baja. data: { endpoint } */
function actionAvisosQuitar_(d) {
  const e = String((d && d.endpoint) || '');
  if (dispositivo_(e)) withLock_(function () { const r = dispositivo_(e); if (r && isTrue_(r.activo)) Db.update('Dispositivos', r, { activo: false }); });
  return { ok: true };
}

/** Sin sesión: el teléfono recoge el texto de sus avisos al recibir el toque. data: { endpoint } */
function actionAvisosLeer_(d) {
  const r = dispositivo_(String((d && d.endpoint) || ''));
  if (!r || !isTrue_(r.activo)) return { avisos: [] };
  const cache = CacheService.getScriptCache();
  const avisos = JSON.parse(cache.get('aviso:' + r.id) || '[]');
  if (avisos.length) cache.put('aviso:' + r.id, '[]', 60);
  return { avisos: avisos };
}

/** Manda una notificación de prueba a este teléfono. data: { endpoint } */
function actionAvisosProbar_(ctx, d) {
  const r = dispositivo_(String(d.endpoint || ''));
  if (!r || r.email !== ctx.email || !isTrue_(r.activo)) throw new AppError('Este equipo no tiene las notificaciones activadas.', 'VALIDATION');
  const codigos = tocar_([{ disp: r, aviso: { titulo: '🔔 Notificaciones activadas', texto: 'Así le avisaremos en este equipo.', url: '', tag: 'prueba' } }]);
  if (!(codigos[0] >= 200 && codigos[0] < 300)) throw new AppError('El servicio de notificaciones respondió ' + codigos[0] + '. Desactívelas y actívelas de nuevo.', 'PUSH');
  return { ok: true };
}

/* ---------- Envío ---------- */

/** Encola un aviso; se envía al terminar la acción (fuera del candado). para: { evento_id } (sus administradores) | { bar_id } */
function avisar_(ctx, para, aviso) { AVISOS_COLA_.push({ de: ctx.email, para: para, aviso: aviso }); }

function destinatarios_(para) {
  const s = {};
  const activo = function (a) { return isTrue_(a.activo); };
  if (para.bar_id) {
    s['codigo:' + para.bar_id] = true;
    Db.all('Asignaciones').forEach(function (a) { if (activo(a) && a.rol === 'CAJERA' && a.bar_id === para.bar_id) s[normEmail_(a.email)] = true; });
  } else {
    Db.all('Admins').forEach(function (a) { if (activo(a)) s[normEmail_(a.email)] = true; });
    Db.all('Asignaciones').forEach(function (a) { if (activo(a) && a.rol === 'ADMIN_EVENTO' && a.evento_id === para.evento_id) s[normEmail_(a.email)] = true; });
  }
  return s;
}

/** Envía lo encolado. Se llama desde doPost; nunca lanza. */
function enviarAvisos_() {
  const cola = AVISOS_COLA_;
  AVISOS_COLA_ = [];
  if (!cola.length) return;
  try {
    if (!hayDispositivos_()) return;
    const ahora = Date.now() / 1000;
    const demo = demoActivo_();
    const disps = Db.all('Dispositivos').filter(function (r) {
      if (!isTrue_(r.activo) || !PUSH_HOSTS_RE.test(r.endpoint)) return false;
      if (esEmailDemo_(r.email) && !demo) return false;
      if (r.email.indexOf('codigo:') !== 0) return true;
      return Number(r.vence) > ahora && r.sello && r.sello === selloCodigo_(r.email.slice(7));
    });
    const envios = [];
    cola.forEach(function (c) {
      const dest = destinatarios_(c.para);
      disps.forEach(function (r) { if (dest[r.email] && r.email !== c.de) envios.push({ disp: r, aviso: c.aviso }); });
    });
    if (envios.length) tocar_(envios);
  } catch (e) { console.error('Notificaciones: ' + (e && e.stack ? e.stack : e)); }
}

/** Guarda el texto para que el teléfono lo recoja y le manda el toque. Devuelve los códigos HTTP. */
function tocar_(envios) {
  const cache = CacheService.getScriptCache();
  const porDisp = {};
  envios.forEach(function (x) { (porDisp[x.disp.id] = porDisp[x.disp.id] || { disp: x.disp, avisos: [] }).avisos.push(x.aviso); });
  const lista = Object.keys(porDisp).map(function (id) { return porDisp[id]; });
  const reqs = lista.map(function (x) {
    const key = 'aviso:' + x.disp.id;
    cache.put(key, JSON.stringify(JSON.parse(cache.get(key) || '[]').concat(x.avisos).slice(-5)), 6 * 3600);
    return { url: x.disp.endpoint, method: 'post', muteHttpExceptions: true, followRedirects: false,
      headers: { Authorization: cabeceraVapid_(x.disp.endpoint), TTL: '14400', Urgency: 'high' } };
  });
  const codigos = UrlFetchApp.fetchAll(reqs).map(function (r) { return r.getResponseCode(); });
  const muertos = lista.filter(function (x, i) { return codigos[i] === 404 || codigos[i] === 410; });
  if (muertos.length) withLock_(function () {
    muertos.forEach(function (x) { const r = dispositivo_(x.disp.endpoint); if (r) Db.update('Dispositivos', r, { activo: false }); });
  });
  codigos.forEach(function (c, i) { if (c >= 300 && c !== 404 && c !== 410) console.error('Notificación rechazada (' + c + ') para ' + lista[i].disp.id); });
  return codigos;
}

/** "Soda 120 de 240, Agua 12" */
function textoItems_(lineas) {
  const n = {};
  Db.all('Productos').forEach(function (p) { n[p.id] = p.nombre; });
  const t = lineas.filter(function (l) { return l.enviado === undefined || l.enviado > 0; }).map(function (l) {
    return (n[l.producto_id] || l.producto_id) + ' ' + (l.enviado === undefined ? l.pedido : l.enviado + (l.enviado < l.pedido ? ' de ' + l.pedido : ''));
  });
  return t.slice(0, 4).join(', ') + (t.length > 4 ? ' y ' + (t.length - 4) + ' más' : '');
}
