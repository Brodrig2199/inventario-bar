/**
 * CONFIGURACIÓN DEL BACKEND
 * Debe coincidir con docs/config.js (mismo CLIENT_ID).
 */
const CONFIG = {
  // ID de cliente OAuth (tipo "Aplicación web") creado en Google Cloud Console.
  CLIENT_ID: '1049549360873-7dpcltev0ck50k8rqpf0qtdp5j8g0f1r.apps.googleusercontent.com',

  // ID de la hoja de cálculo. Vacío = usa la hoja a la que está vinculado este script.
  SPREADSHEET_ID: '',

  // Dirección pública del sitio (identifica al remitente de las notificaciones ante Google/Apple/Mozilla).
  SITIO_URL: 'https://inventario-bar.onrender.com',

  // true = el administrador de un evento solo consulta: no despacha, no asigna, no cierra ni cambia nada (eso lo hace el general).
  // false = vuelve a manejar sus eventos. Después de cambiarlo hay que publicar una versión nueva.
  ADMIN_EVENTO_SOLO_CONSULTA: true,

  // Zona horaria para registrar fechas legibles en las hojas.
  ZONA_HORARIA: 'America/Panama',

  // Segundos máximos que una petición espera el candado antes de responder "ocupado".
  LOCK_TIMEOUT_MS: 20000,

  // Segundos que se cachea el contexto de permisos de un usuario (se invalida al cambiar asignaciones).
  CTX_CACHE_SEG: 300
};
