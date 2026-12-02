/**
 * CONFIGURACIÓN DEL FRONTEND — único archivo a editar al instalar.
 * CLIENT_ID debe ser el mismo que en apps-script/Config.gs.
 */
window.APP_CONFIG = {
  // URL del Web App de Apps Script (Implementar → Administrar implementaciones → URL que termina en /exec)
  WEBAPP_URL: 'https://script.google.com/macros/s/AKfycbzcVFc0g4UFlJ7s6dbeMaKZiBMYFhoHm7gB1Nn3lZCSge3Mb6eza_eUdI43ycXUX8O_/exec',

  // ID de cliente OAuth (tipo "Aplicación web") de Google Cloud Console
  CLIENT_ID: '1049549360873-7dpcltev0ck50k8rqpf0qtdp5j8g0f1r.apps.googleusercontent.com',

  // Solo como referencia: el frontend NUNCA accede a la hoja directamente.
  SPREADSHEET_ID: 'PEGAR_AQUI_ID_DE_LA_HOJA',

  // Intervalo del "tiempo real" (polling), en milisegundos: entre 10000 y 15000
  POLL_MS: 12000,

  // Formato regional
  LOCALE: 'es-US', // formato $1,234.50 (es-PA muestra 'USD 1,234.50')
  MONEDA: 'USD',

  NOMBRE_APP: 'Inventario Bar'
};
