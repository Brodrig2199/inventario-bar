/**
 * CONFIGURACIÓN DEL FRONTEND — único archivo a editar al instalar.
 * CLIENT_ID debe ser el mismo que en apps-script/Config.gs.
 */
window.APP_CONFIG = {
  // URL del Web App de Apps Script (Implementar → Administrar implementaciones → URL que termina en /exec)
  WEBAPP_URL: 'https://script.google.com/macros/s/PEGAR_AQUI_ID_DE_IMPLEMENTACION/exec',

  // ID de cliente OAuth (tipo "Aplicación web") de Google Cloud Console
  CLIENT_ID: 'PEGAR_AQUI_TU_CLIENT_ID.apps.googleusercontent.com',

  // Solo como referencia: el frontend NUNCA accede a la hoja directamente.
  SPREADSHEET_ID: 'PEGAR_AQUI_ID_DE_LA_HOJA',

  // Intervalo del "tiempo real" (polling), en milisegundos: entre 10000 y 15000
  POLL_MS: 12000,

  // Formato regional
  LOCALE: 'es-PR',
  MONEDA: 'USD',

  NOMBRE_APP: 'Inventario Bar'
};
