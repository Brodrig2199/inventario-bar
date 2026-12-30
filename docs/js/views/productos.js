// Catálogo de productos (solo administrador general).
import { call } from '../api.js';
import { $, esc, render, toast, fmtMoney, fmtNum, modal, isModalOpen, confirmar } from '../ui.js';

const TAG = {
  UNIDAD: '<span class="tipo-tag">Unidad</span>',
  BOTELLA: '<span class="tipo-tag botella">Botella</span>',
  SERVICIO: '<span class="tipo-tag servicio">Sin inventario</span>'
};
const caja = p => (p.tipo !== 'SERVICIO' && p.unidades_por_caja > 1 ? ` · caja de ${p.unidades_por_caja}` : '');
const detalle = p => p.tipo === 'BOTELLA'
  ? `${esc(p.presentacion)} · ${fmtNum(p.onzas)} oz · ${fmtNum(p.oz_por_trago)} oz/trago · <strong>${fmtNum(p.tragos_por_botella)} tragos</strong>${caja(p)}`
  : `${esc(p.unidad)}${caja(p)}`;
const precioTxt = p => {
  if (p.tipo === 'BOTELLA') {
    return `${fmtMoney(p.precio_trago)} <small>por trago</small>${p.precio_botella !== '' && p.precio_botella !== undefined ? `<small>${fmtMoney(p.precio_botella)} botella</small>` : ''}`;
  }
  const upv = Number(p.unidades_por_venta) || 1;
  return upv > 1 ? `${fmtMoney(p.precio_unidad)} <small>por ${upv} ${esc(p.unidad)}s</small>` : `${fmtMoney(p.precio_unidad)} <small>por ${esc(p.unidad)}</small>`;
};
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
          <option value="SERVICIO">Sin inventario</option>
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
        <thead><tr><th>Producto</th><th>Control</th><th>Detalle</th><th class="num">Precio de venta</th><th class="num">Costo unit.</th><th></th></tr></thead>
        <tbody>
          ${lista.map(p => `
            <tr class="${p.activo ? '' : 'inactivo'}">
              <td class="td-main"><strong>${esc(p.nombre)}</strong><small>${esc(p.categoria || '—')}${p.activo ? '' : ' · desactivado'}</small></td>
              <td data-label="Control">${TAG[p.tipo] || esc(p.tipo)}</td>
              <td data-label="Detalle">${detalle(p)}</td>
              <td class="num" data-label="Precio de venta">${precioTxt(p)}</td>
              <td class="num" data-label="Costo unit.">${p.costo_unitario === null || p.costo_unitario === undefined ? '<span class="muted">—</span>' : fmtMoney(p.costo_unitario)}</td>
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

/** Cajas × empaque + sueltas; NaN si algo no es entero de 0 en adelante. */
function cantidadInicial(cajas, sueltas, upc) {
  const [c, s] = [Number(cajas || 0), Number(sueltas || 0)];
  return [c, s].every(x => Number.isInteger(x) && x >= 0) ? c * upc + s : NaN;
}

/**
 * Crear o editar un producto. opts (al crear desde el inventario inicial): { conCantidad: pide cuántas hay, varios: permite
 * "Guardar y agregar otro", eventoId: lo crea el admin de ese evento, sin costos, base: datos que se repiten, hechos: nombres ya agregados }. alGuardar(producto, cantidad)
 */
export function formProducto(p, todos, alGuardar, opts = {}) {
  const esNuevo = !p;
  let otro = false;
  p = p || { tipo: 'UNIDAD', activo: true, unidades_por_caja: 24, unidades_por_venta: 1, ...opts.base };
  const categorias = [...new Set(todos.map(x => x.categoria).filter(Boolean))].sort();
  const calc = tragosCalc(Number(p.onzas), Number(p.oz_por_trago));
  const manual = p.tipo === 'BOTELLA' && calc !== '' && Number(p.tragos_por_botella) !== calc;
  const val = k => esc(p[k] ?? '');

  modal({
    titulo: esNuevo ? 'Nuevo producto' : `Editar: ${p.nombre}`,
    ancho: 'ancho',
    html: `
      ${opts.hechos?.length ? `<p class="hint">✔ Agregados: <strong>${opts.hechos.map(esc).join(', ')}</strong></p>` : ''}
      <div class="row2">
        <label class="field"><span>Nombre</span><input name="nombre" required maxlength="80" value="${val('nombre')}" placeholder="Ej. Grey Goose Vodka"></label>
        <label class="field"><span>Categoría</span><input name="categoria" list="cats" maxlength="40" value="${val('categoria')}" placeholder="Licor, Cerveza, Sin alcohol…">
          <datalist id="cats">${categorias.map(c => `<option value="${esc(c)}">`).join('')}</datalist></label>
      </div>

      <span class="field"><span>¿Cómo se controla?</span></span>
      <div class="seg">
        <label><input type="radio" name="tipo" value="UNIDAD" ${p.tipo === 'UNIDAD' ? 'checked' : ''}>Por unidad</label>
        <label><input type="radio" name="tipo" value="BOTELLA" ${p.tipo === 'BOTELLA' ? 'checked' : ''}>Por botella (tragos)</label>
        <label><input type="radio" name="tipo" value="SERVICIO" ${p.tipo === 'SERVICIO' ? 'checked' : ''}>Sin inventario</label>
      </div>
      <p class="hint" data-sec="SERVICIO">Para cócteles preparados u otros que se venden pero no se cuentan en el depósito. La cantidad vendida se anota en el cierre.</p>

      <div data-sec="UNIDAD SERVICIO">
        <div class="row3">
          <label class="field"><span>Unidad</span><input name="unidad" maxlength="30" value="${esc(p.tipo !== 'BOTELLA' ? (p.unidad || '') : '')}" placeholder="lata, mini, botella" required></label>
          <label class="field" data-sec="UNIDAD"><span>Se vende de a</span><input name="unidades_por_venta" type="number" min="1" step="1" inputmode="numeric" value="${esc(p.unidades_por_venta || 1)}" required>
            <small>1 = sueltas · 3 = paquete de 3</small></label>
          <label class="field"><span id="lbl-precio">Precio de venta (USD)</span><input name="precio_unidad" type="number" min="0" step="0.01" inputmode="decimal" value="${val('precio_unidad')}" required></label>
        </div>
      </div>

      <div data-sec="BOTELLA">
        <label class="field"><span>Presentación</span><input name="presentacion" maxlength="40" value="${val('presentacion')}" placeholder="Ej. 750 ml, 1 litro, medio galón" required></label>
        <div class="row3">
          <label class="field"><span>Onzas por botella</span><input name="onzas" type="number" min="0.1" step="0.1" inputmode="decimal" value="${val('onzas')}" required></label>
          <label class="field"><span>Onzas por trago</span><input name="oz_por_trago" type="number" min="0.1" step="0.1" inputmode="decimal" value="${val('oz_por_trago')}" required></label>
          <label class="field"><span>Tragos por botella</span><input name="tragos_por_botella" type="number" min="1" step="1" inputmode="numeric" value="${val('tragos_por_botella')}" required></label>
        </div>
        <p class="hint" id="calc-hint"></p>
        <div class="row2">
          <label class="field"><span>Precio por trago (USD)</span><input name="precio_trago" type="number" min="0" step="0.01" inputmode="decimal" value="${val('precio_trago')}" required></label>
          <label class="field"><span>Precio botella completa (opcional)</span><input name="precio_botella" type="number" min="0" step="0.01" inputmode="decimal" value="${val('precio_botella')}" placeholder="Servicio de botella"></label>
        </div>
        <p class="hint" id="botella-hint"></p>
      </div>

      ${opts.conCantidad ? `<div data-sec="UNIDAD BOTELLA"><div class="row2"><label class="field"><span>¿Cuántas cajas hay en el depósito?</span>
        <input name="cajas_inicial" type="number" min="0" step="1" inputmode="numeric" placeholder="0"></label>
        <label class="field"><span>¿Y unidades sueltas?</span>
        <input name="cantidad_inicial" type="number" min="0" step="1" inputmode="numeric" placeholder="0"></label></div>
        <p class="hint" id="cant-hint" style="margin-top:-.4rem"></p></div>` : ''}

      <fieldset class="grupo">
        <legend>${opts.eventoId ? 'Empaque' : 'Empaque y costo <small>(solo lo ve el administrador general)</small>'}</legend>
        <div class="row3">
          <label class="field" data-sec="UNIDAD BOTELLA"><span>Unidades por caja</span><input name="unidades_por_caja" type="number" min="1" step="1" inputmode="numeric" value="${esc(p.unidades_por_caja || 1)}" required></label>
          <label class="field" ${opts.eventoId ? 'hidden' : ''}><span id="lbl-costo">Costo por caja (USD)</span><input name="costo_caja" type="number" min="0" step="0.01" inputmode="decimal" value="${val('costo_caja')}" placeholder="Opcional"></label>
          <label class="field" ${opts.eventoId ? 'hidden' : ''}><span>Impuesto (%)</span><input name="impuesto_pct" type="number" min="0" max="100" step="0.01" inputmode="decimal" value="${esc(p.impuesto_pct || 0)}" list="impuestos">
            <datalist id="impuestos"><option value="0"><option value="7"><option value="10"></datalist></label>
        </div>
        <p class="hint" id="costo-hint" ${opts.eventoId ? 'hidden' : ''}></p>
      </fieldset>`,
    submit: opts.varios ? 'Guardar y terminar' : esNuevo ? 'Crear producto' : 'Guardar cambios',
    onOpen(form) {
      if (opts.varios) {
        const fin = $('.modal-foot [type=submit]', form);
        fin.insertAdjacentHTML('beforebegin', '<button type="submit" class="btn" data-otro>Guardar y agregar otro</button>');
        fin.addEventListener('click', () => { otro = false; });
        $('[data-otro]', form).addEventListener('click', () => { otro = true; });
      }
      let tragosEditado = manual;
      const f = n => form.elements[n];
      const tipo = () => form.querySelector('[name=tipo]:checked').value;
      const aplicarTipo = () => {
        const t = tipo();
        // Mostrar/ocultar secciones; un campo queda activo solo si todas sus secciones contienen el tipo
        form.querySelectorAll('[data-sec]').forEach(sec => { sec.hidden = !sec.dataset.sec.split(' ').includes(t); });
        form.querySelectorAll('input:not([name=tipo])').forEach(i => {
          let el = i.closest('[data-sec]');
          let on = true;
          while (el) { if (el.hidden) on = false; el = el.parentElement?.closest('[data-sec]'); }
          i.disabled = !on;
        });
        $('#lbl-costo', form).textContent = t === 'SERVICIO' ? 'Costo por unidad (USD)' : 'Costo por caja (USD)';
        recalcular();
      };
      const recalcular = () => {
        const t = tipo();
        const c = tragosCalc(Number(f('onzas').value), Number(f('oz_por_trago').value));
        if (!tragosEditado && c !== '') f('tragos_por_botella').value = c;
        const tr = Number(f('tragos_por_botella').value);
        $('#calc-hint', form).innerHTML = c === ''
          ? 'Ingrese onzas y onzas por trago para calcular los tragos.'
          : `Calculado: <strong>${c} tragos</strong> (${fmtNum(f('onzas').value)} ÷ ${fmtNum(f('oz_por_trago').value)}, hacia abajo).
             ${tragosEditado && tr !== c ? `Usted lo cambió a <strong>${fmtNum(tr)}</strong>. <button type="button" class="btn-link" id="usar-calc">Usar ${c}</button>` : 'Puede editarlo si en la práctica rinde otra cantidad.'}`;
        const precio = Number(f('precio_trago').value);
        $('#botella-hint', form).innerHTML = tr && f('precio_trago').value !== ''
          ? `Vendida por tragos, una botella rinde ${fmtNum(tr)} × ${fmtMoney(precio)} = <strong>${fmtMoney(tr * precio)}</strong>` : '';
        // Costo unitario y margen
        const upc = t === 'SERVICIO' ? 1 : Math.max(1, Number(f('unidades_por_caja').value) || 1);
        const cc = f('costo_caja').value;
        const cu = cc === '' ? null : Number(cc) * (1 + (Number(f('impuesto_pct').value) || 0) / 100) / upc;
        let txt = cu === null ? 'Sin costo cargado: no se calculará la utilidad de este producto.' : `Costo unitario con impuesto: <strong>${fmtMoney(cu)}</strong>`;
        const upv = t === 'UNIDAD' ? Math.max(1, Number(f('unidades_por_venta').value) || 1) : 1;
        if (cu !== null) {
          if (t === 'BOTELLA' && tr && f('precio_trago').value !== '') txt += ` · por trago ${fmtMoney(cu / tr)} · margen por botella en tragos ${fmtMoney(tr * precio - cu)}`;
          if (t !== 'BOTELLA' && f('precio_unidad').value !== '') txt += ` · margen por venta ${fmtMoney(Number(f('precio_unidad').value) - cu * upv)}`;
        }
        $('#costo-hint', form).innerHTML = txt;
        if (opts.conCantidad) {
          f('cajas_inicial').disabled = t === 'SERVICIO' || upc <= 1;
          const n = cantidadInicial(f('cajas_inicial').disabled ? '' : f('cajas_inicial').value, f('cantidad_inicial').value, upc);
          $('#cant-hint', form).innerHTML = Number.isNaN(n) ? '<span class="neg">Escriba números enteros.</span>'
            : `Total: <strong>${fmtNum(n)}</strong> unidades o botellas cerradas (caja de ${upc}). Se guarda al arrancar el inventario.`;
        }
        $('#lbl-precio', form).textContent = t === 'UNIDAD' && upv > 1 ? `Precio del paquete de ${upv} (USD)` : 'Precio de venta (USD)';
      };
      form.addEventListener('change', e => { if (e.target.name === 'tipo') aplicarTipo(); });
      form.addEventListener('input', e => {
        if (e.target.name === 'tragos_por_botella') tragosEditado = true;
        recalcular();
      });
      form.addEventListener('click', e => {
        if (e.target.id === 'usar-calc') { tragosEditado = false; recalcular(); }
      });
      aplicarTipo();
    },
    async onSubmit(datos) {
      const { cantidad_inicial: sueltas, cajas_inicial: cajas, ...campos } = datos;
      const cantidad = cantidadInicial(cajas, sueltas, Number(datos.unidades_por_caja) || 1);
      if (Number.isNaN(cantidad)) throw new Error('Revise cuántas hay: escriba números enteros en cajas y en unidades sueltas.');
      const r = await call('productos.save', { ...campos, id: p.id, evento_id: opts.eventoId });
      toast(esNuevo ? `Producto "${r.nombre}" creado` : 'Cambios guardados', 'ok');
      alGuardar(r, cantidad);
      if (otro) {
        formProducto(null, [...todos, r], alGuardar, { ...opts, hechos: [...(opts.hechos || []), r.nombre],
          base: { tipo: r.tipo, categoria: r.categoria, unidad: r.unidad, unidades_por_caja: r.unidades_por_caja } });
      }
    }
  });
}
