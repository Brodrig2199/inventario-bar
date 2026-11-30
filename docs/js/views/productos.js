// Catálogo de productos (solo administrador general).
import { call } from '../api.js';
import { $, esc, render, toast, fmtMoney, fmtNum, modal, isModalOpen, confirmar } from '../ui.js';

const tragosCalc = (oz, ozTrago) => (oz > 0 && ozTrago > 0 ? Math.floor(Math.round((oz / ozTrago) * 10000) / 10000) : '');

export function vistaProductos() {
  document.getElementById('ctx-label').textContent = 'Productos';
  const v = { productos: [], q: '', tipo: '', verInactivos: false };

  render(`
    <section class="page">
      <a class="back-link" href="#/admin">‹ Administración</a>
      <div class="page-head">
        <h1>Productos</h1>
        <button class="btn btn-primary" id="nuevo">+ Nuevo producto</button>
      </div>
      <div class="toolbar">
        <div class="grow"><input type="search" id="q" placeholder="Buscar por nombre o categoría" aria-label="Buscar"></div>
        <select id="tipo" aria-label="Tipo" style="width:auto">
          <option value="">Todos los tipos</option>
          <option value="UNIDAD">Por unidad</option>
          <option value="BOTELLA">Por botella</option>
        </select>
        <label class="switch"><input type="checkbox" id="inactivos"><span>Ver desactivados</span></label>
      </div>
      <div class="tabla-wrap" id="lista"><div class="tabla-vacia">Cargando…</div></div>
    </section>`);

  async function cargar() {
    try {
      v.productos = await call('productos.list', { incluirInactivos: true });
      pintar();
    } catch (e) {
      $('#lista').innerHTML = `<div class="tabla-vacia">${esc(e.message)}</div>`;
    }
  }

  function pintar() {
    const q = v.q.trim().toLowerCase();
    const lista = v.productos.filter(p =>
      (v.verInactivos || p.activo) &&
      (!v.tipo || p.tipo === v.tipo) &&
      (!q || `${p.nombre} ${p.categoria}`.toLowerCase().includes(q)));
    if (!lista.length) {
      $('#lista').innerHTML = `<div class="tabla-vacia">${v.productos.length ? 'Ningún producto coincide con el filtro.' : 'Aún no hay productos. Cree el primero.'}</div>`;
      return;
    }
    $('#lista').innerHTML = `
      <table class="tabla">
        <thead><tr><th>Producto</th><th>Control</th><th>Detalle</th><th class="num">Precio</th><th></th></tr></thead>
        <tbody>
          ${lista.map(p => `
            <tr class="${p.activo ? '' : 'inactivo'}">
              <td class="td-main"><strong>${esc(p.nombre)}</strong><small>${esc(p.categoria || '—')}${p.activo ? '' : ' · desactivado'}</small></td>
              <td data-label="Control">${p.tipo === 'BOTELLA' ? '<span class="tipo-tag botella">Botella</span>' : '<span class="tipo-tag">Unidad</span>'}</td>
              <td data-label="Detalle">${p.tipo === 'BOTELLA'
                ? `${esc(p.presentacion)} · ${fmtNum(p.onzas)} oz · ${fmtNum(p.oz_por_trago)} oz/trago · <strong>${fmtNum(p.tragos_por_botella)} tragos</strong>`
                : esc(p.unidad)}</td>
              <td class="num" data-label="Precio">${p.tipo === 'BOTELLA' ? `${fmtMoney(p.precio_trago)} <small>por trago</small>` : `${fmtMoney(p.precio_unidad)} <small>por ${esc(p.unidad)}</small>`}</td>
              <td class="acc">
                <button class="btn btn-sm" data-edit="${esc(p.id)}">Editar</button>
                <button class="btn btn-sm" data-toggle="${esc(p.id)}">${p.activo ? 'Desactivar' : 'Activar'}</button>
              </td>
            </tr>`).join('')}
        </tbody>
      </table>`;
  }

  $('#q').addEventListener('input', e => { v.q = e.target.value; pintar(); });
  $('#tipo').addEventListener('change', e => { v.tipo = e.target.value; pintar(); });
  $('#inactivos').addEventListener('change', e => { v.verInactivos = e.target.checked; pintar(); });
  $('#nuevo').addEventListener('click', () => formProducto(null, v.productos, cargar));
  $('#lista').addEventListener('click', async e => {
    const edit = e.target.closest('[data-edit]');
    const tog = e.target.closest('[data-toggle]');
    if (edit) formProducto(v.productos.find(p => p.id === edit.dataset.edit), v.productos, cargar);
    if (tog) {
      const p = v.productos.find(x => x.id === tog.dataset.toggle);
      const activar = !p.activo;
      if (!activar && !(await confirmar('Desactivar producto', `"${p.nombre}" dejará de aparecer para nuevas entradas, asignaciones y pedidos. El historial se conserva.`, { submit: 'Desactivar', peligro: true }))) return;
      try {
        await call('productos.toggle', { id: p.id, activo: activar });
        toast(activar ? 'Producto activado' : 'Producto desactivado', 'ok');
        cargar();
      } catch (err) { toast(err.message, 'err'); }
    }
  });

  cargar();
  return { refresh: c => { if (c.includes('global') && !isModalOpen()) cargar(); } };
}

function formProducto(p, todos, alGuardar) {
  const esNuevo = !p;
  p = p || { tipo: 'UNIDAD', activo: true };
  const categorias = [...new Set(todos.map(x => x.categoria).filter(Boolean))].sort();
  const calc = tragosCalc(Number(p.onzas), Number(p.oz_por_trago));
  const manual = p.tipo === 'BOTELLA' && calc !== '' && Number(p.tragos_por_botella) !== calc;

  modal({
    titulo: esNuevo ? 'Nuevo producto' : `Editar: ${p.nombre}`,
    html: `
      <label class="field"><span>Nombre</span><input name="nombre" required maxlength="80" value="${esc(p.nombre || '')}" placeholder="Ej. Ron Bacardí"></label>
      <label class="field"><span>Categoría</span><input name="categoria" list="cats" maxlength="40" value="${esc(p.categoria || '')}" placeholder="Ej. Licor, Cerveza, Sin alcohol">
        <datalist id="cats">${categorias.map(c => `<option value="${esc(c)}">`).join('')}</datalist></label>

      <span class="field"><span>¿Cómo se controla?</span></span>
      <div class="seg">
        <label><input type="radio" name="tipo" value="UNIDAD" ${p.tipo === 'UNIDAD' ? 'checked' : ''}>Por unidad</label>
        <label><input type="radio" name="tipo" value="BOTELLA" ${p.tipo === 'BOTELLA' ? 'checked' : ''}>Por botella (tragos)</label>
      </div>

      <div data-sec="UNIDAD">
        <div class="row2">
          <label class="field"><span>Unidad</span><input name="unidad" maxlength="30" value="${esc(p.unidad && p.tipo === 'UNIDAD' ? p.unidad : '')}" placeholder="lata, botella, caja" required></label>
          <label class="field"><span>Precio por unidad (USD)</span><input name="precio_unidad" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(p.precio_unidad ?? '')}" required></label>
        </div>
      </div>

      <div data-sec="BOTELLA">
        <label class="field"><span>Presentación</span><input name="presentacion" maxlength="40" value="${esc(p.presentacion || '')}" placeholder="Ej. Medio galón, 750 ml, 1 litro" required></label>
        <div class="row3">
          <label class="field"><span>Onzas por botella</span><input name="onzas" type="number" min="0.1" step="0.1" inputmode="decimal" value="${esc(p.onzas ?? '')}" required></label>
          <label class="field"><span>Onzas por trago</span><input name="oz_por_trago" type="number" min="0.1" step="0.1" inputmode="decimal" value="${esc(p.oz_por_trago ?? '')}" required></label>
          <label class="field"><span>Tragos por botella</span><input name="tragos_por_botella" type="number" min="1" step="1" inputmode="numeric" value="${esc(p.tragos_por_botella ?? '')}" required></label>
        </div>
        <p class="hint" id="calc-hint"></p>
        <label class="field"><span>Precio por trago (USD)</span><input name="precio_trago" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(p.precio_trago ?? '')}" required></label>
        <p class="hint" id="botella-hint"></p>
      </div>`,
    submit: esNuevo ? 'Crear producto' : 'Guardar cambios',
    onOpen(form) {
      let tragosEditado = manual;
      const f = n => form.elements[n];
      const aplicarTipo = () => {
        const tipo = form.querySelector('[name=tipo]:checked').value;
        form.querySelectorAll('[data-sec]').forEach(sec => {
          const on = sec.dataset.sec === tipo;
          sec.hidden = !on;
          sec.querySelectorAll('input').forEach(i => { i.disabled = !on; });
        });
      };
      const recalcular = () => {
        const c = tragosCalc(Number(f('onzas').value), Number(f('oz_por_trago').value));
        if (!tragosEditado && c !== '') f('tragos_por_botella').value = c;
        const t = Number(f('tragos_por_botella').value);
        $('#calc-hint', form).innerHTML = c === ''
          ? 'Ingrese onzas y onzas por trago para calcular los tragos.'
          : `Calculado: <strong>${c} tragos</strong> (${fmtNum(f('onzas').value)} ÷ ${fmtNum(f('oz_por_trago').value)}, hacia abajo).
             ${tragosEditado && t !== c ? `Usted lo cambió a <strong>${fmtNum(t)}</strong>. <button type="button" class="btn-link" id="usar-calc">Usar ${c}</button>` : 'Puede editarlo si en la práctica rinde otra cantidad.'}`;
        const precio = Number(f('precio_trago').value);
        $('#botella-hint', form).innerHTML = t && precio >= 0 && f('precio_trago').value !== ''
          ? `Una botella completa = ${fmtNum(t)} tragos × ${fmtMoney(precio)} = <strong>${fmtMoney(t * precio)}</strong>`
          : '';
      };
      form.addEventListener('change', e => { if (e.target.name === 'tipo') aplicarTipo(); });
      form.addEventListener('input', e => {
        if (e.target.name === 'tragos_por_botella') tragosEditado = true;
        if (['onzas', 'oz_por_trago', 'tragos_por_botella', 'precio_trago'].includes(e.target.name)) recalcular();
      });
      form.addEventListener('click', e => {
        if (e.target.id === 'usar-calc') { tragosEditado = false; recalcular(); }
      });
      aplicarTipo();
      recalcular();
    },
    async onSubmit(datos) {
      const r = await call('productos.save', { ...datos, id: p.id });
      toast(esNuevo ? `Producto "${r.nombre}" creado` : 'Cambios guardados', 'ok');
      alGuardar();
    }
  });
}
