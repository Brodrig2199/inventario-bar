// Administradores generales (acceso total).
import { call } from '../api.js';
import { $, esc, render, toast, fmtFecha, confirmar, conBoton, isModalOpen } from '../ui.js';

export function vistaAdmins() {
  document.getElementById('ctx-label').textContent = 'Administradores';
  render(`
    <section class="page">
      <a class="back-link" href="#/admin">‹ Administración</a>
      <h1>Administradores generales</h1>
      <p class="muted">Tienen acceso total: depósito, productos, eventos, personal y reaperturas. El personal de cada evento (admins de evento y cajeras) se asigna dentro de cada evento.</p>
      <form class="add-email card" id="add">
        <input type="email" name="email" placeholder="correo@gmail.com" required aria-label="Correo del nuevo administrador">
        <button class="btn btn-primary" type="submit">Agregar administrador</button>
      </form>
      <div class="tabla-wrap" id="lista"><div class="tabla-vacia">Cargando…</div></div>
    </section>`);

  async function cargar() {
    try {
      const admins = (await call('admins.list')).filter(a => a.activo);
      $('#lista').innerHTML = `
        <table class="tabla">
          <thead><tr><th>Administrador</th><th>Desde</th><th></th></tr></thead>
          <tbody>${admins.map(a => `
            <tr>
              <td class="td-main"><strong>${esc(a.nombre || a.email)}</strong><small>${esc(a.email)}${a.esYo ? ' · usted' : ''}</small></td>
              <td data-label="Desde">${esc(fmtFecha(a.fecha, { conAnio: true }))}</td>
              <td class="acc">${a.esYo ? '' : `<button class="btn btn-sm" data-quitar="${esc(a.email)}">Quitar</button>`}</td>
            </tr>`).join('')}</tbody>
        </table>`;
    } catch (e) { $('#lista').innerHTML = `<div class="tabla-vacia">${esc(e.message)}</div>`; }
  }

  $('#add').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target;
    await conBoton(f.querySelector('button'), async () => {
      try {
        await call('admins.add', { email: f.email.value });
        toast(`${f.email.value} ahora es administrador`, 'ok');
        f.reset();
        cargar();
      } catch (err) { toast(err.message, 'err'); }
    });
  });
  $('#lista').addEventListener('click', async e => {
    const b = e.target.closest('[data-quitar]');
    if (!b) return;
    if (!(await confirmar('Quitar administrador', `${b.dataset.quitar} perderá el acceso de administrador general.`, { submit: 'Quitar', peligro: true }))) return;
    try { await call('admins.remove', { email: b.dataset.quitar }); toast('Administrador quitado', 'ok'); cargar(); } catch (err) { toast(err.message, 'err'); }
  });

  cargar();
  return { refresh: c => { if (!isModalOpen() && c.includes('permisos')) cargar(); } };
}
