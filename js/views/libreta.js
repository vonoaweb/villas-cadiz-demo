/* views/libreta.js — ingresos, egresos y caja chica en una sola hoja, como en Excel.
 *
 * Lo pidió la administración de Villas Cádiz (17-dic): algo sencillo, porque
 * usan mucho Excel. Una tabla con renglones numerados: fecha, concepto, entra,
 * sale y saldo. Arriba se captura en un renglón; abajo se baja todo a Excel.
 *
 * No guarda nada aparte: lo que se captura aquí son los mismos ingresos y
 * egresos del sistema (con su folio), y lo que se captura en Cobranza o en
 * Egresos aparece aquí solo. Las cuotas de las casas se juntan por día para
 * que la hoja no se llene de renglones.
 */
window.CC = window.CC || {};
CC.vistas = CC.vistas || {};

var libretaCuenta = 'todo';   // todo | banco | caja

/** Los renglones del mes para la hoja: cuotas juntas por día y, en "Todo", sin traspasos. */
function renglonesLibreta(periodo) {
  var cuentas = libretaCuenta === 'todo' ? CC.Store.cuentas().map(function (c) { return c.id; }) : [libretaCuenta];
  var inicial = 0, filas = [];
  cuentas.forEach(function (id) {
    var e = CC.Model.estadoCuentaBanco(id, periodo);
    inicial += e.inicial;
    var cuotas = {};
    e.filas.forEach(function (m) {
      // un traspaso entre banco y caja no es ingreso ni egreso del condominio
      if (m.tipo === 'traspaso' && libretaCuenta === 'todo') return;
      if (m.tipo === 'cuota') {
        var k = m.fecha;
        if (!cuotas[k]) {
          cuotas[k] = { fecha: m.fecha, cuenta: id, concepto: '', casas: 0, entra: 0, sale: 0, tipo: 'cuota' };
          filas.push(cuotas[k]);
        }
        cuotas[k].casas++;
        cuotas[k].entra += m.entra;
        return;
      }
      var g = m.tipo === 'egreso' ? CC.Store.gasto(m.id) : null;
      filas.push({ fecha: m.fecha, cuenta: id, concepto: m.concepto, categoria: m.categoria || '', entra: m.entra, sale: m.sale, tipo: m.tipo, folio: m.folio, id: m.id,
        porFirmar: !!(g && g.porFirmar), firmadoPapel: g ? g.firmadoPapel || '' : '' });
    });
  });
  filas.forEach(function (f) {
    if (f.tipo === 'cuota') f.concepto = 'Cuotas de mantenimiento · ' + f.casas + (f.casas === 1 ? ' casa' : ' casas');
  });
  filas.sort(function (a, b) { return a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0; });
  var saldo = inicial, entra = 0, sale = 0;
  filas.forEach(function (f) {
    f.entra = Math.round(f.entra * 100) / 100;
    entra += f.entra; sale += f.sale;
    saldo = Math.round((saldo + f.entra - f.sale) * 100) / 100;
    f.saldo = saldo;
  });
  return { inicial: Math.round(inicial * 100) / 100, filas: filas, entra: Math.round(entra * 100) / 100,
    sale: Math.round(sale * 100) / 100, final: saldo };
}

function nombreCuentaCorto(id) {
  var c = CC.Store.cuenta(id);
  return c ? c.nombre : id;
}

/**
 * Abre el recibo listo para imprimir, para que lo firmen en papel en ese momento.
 * En la computadora sale el cuadro de imprimir; en el celular se abre el PDF en
 * otra pestaña (la ventana se pide al tocar el botón, si no el navegador la bloquea).
 */
function imprimirRecibo(promesa, ventana) {
  return promesa.then(function (r) {
    var url = URL.createObjectURL(r.doc.archivo(r.nombre));
    if (ventana) { ventana.location.href = url; return r; }
    var viejo = document.getElementById('marcoImprimir');
    if (viejo) viejo.remove();
    var marco = document.createElement('iframe');
    marco.id = 'marcoImprimir';
    marco.title = 'Recibo para imprimir';
    marco.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none';
    marco.onload = function () {
      setTimeout(function () {
        try { marco.contentWindow.focus(); marco.contentWindow.print(); }
        catch (e) { r.doc.descargar(r.nombre); CC.ui.toast('No se pudo abrir para imprimir; se descargó el recibo', 'warn'); }
      }, 350);
    };
    marco.src = url;
    document.body.appendChild(marco);
    return r;
  }).catch(function (err) {
    if (ventana) ventana.close();
    CC.ui.toast((err && err.message) || 'No se pudo hacer el recibo', 'crit');
  });
}

function esCelular() {
  return window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
}

/** Ya firmaron el recibo en papel: se le toma foto (si quieren) y se guarda con el egreso. */
function yaFirmo(gastoId) {
  var g = CC.Store.gasto(gastoId);
  if (!g) return;
  var fol = 'E-' + String(g.folioE || 0).padStart(4, '0');
  var foto = null;
  CC.ui.modal('Recibo ' + fol + ' firmado',
    '<p class="field__hint" style="margin-bottom:12px">Tómale foto al recibo ya firmado y se guarda junto con el egreso. ' +
    'Si no hay cámara a la mano, guárdalo sin foto: el papel firmado se archiva como siempre.</p>' +
    '<label class="dropfoto" for="fFoto">' + CC.ui.icono('recibos') + '<span>Tomar foto del recibo firmado</span><small>opcional</small></label>' +
    '<input type="file" id="fFoto" accept="image/*" capture="environment" hidden><div id="fPrev"></div>' +
    '<div class="formactions"><button type="button" class="btn btn--ghost" id="fCerrar">Cerrar</button>' +
    '<button type="button" class="btn" id="fOk">Ya firmó, guardar</button></div>',
    function (cuerpo) {
      var q = function (id) { return cuerpo.querySelector('#' + id); };
      q('fCerrar').onclick = CC.ui.cerrarModal;
      q('fFoto').onchange = function () {
        var f = q('fFoto').files && q('fFoto').files[0];
        if (!f) return;
        CC.Archivos.comprimir(f, 1400, 0.72).then(function (d) {
          foto = d;
          q('fPrev').innerHTML = '<img src="' + d + '" alt="Recibo firmado" style="max-width:100%;max-height:260px;border-radius:8px;margin-top:10px;display:block">';
        }, function () { CC.ui.toast('No se pudo leer la foto', 'crit'); });
      };
      q('fOk').onclick = function () {
        q('fOk').disabled = true;
        (foto ? CC.Archivos.guardar(foto, 'foto') : Promise.resolve(null)).then(function (fotoId) {
          var cambios = { porFirmar: false, firmadoPapel: CC.per.hoyISO() };
          if (fotoId) cambios.fotoId = fotoId;
          CC.Store.actualizarGasto(g.id, cambios);
          CC.ui.cerrarModal();
          CC.ui.toast('Recibo ' + fol + ' firmado y guardado' + (foto && !fotoId ? ', pero la foto no se pudo guardar' : ''), foto && !fotoId ? 'warn' : 'good');
          CC.redibujar();
        });
      };
    });
}

/** La categoría del egreso: la que se parezca al concepto, o "Otros gastos". */
function categoriaDe(concepto) {
  var limpio = function (x) { return String(x).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); };
  var t = limpio(concepto);
  var palabras = t.split(/[^a-z0-9]+/).filter(Boolean);
  var cat = CC.Store.categorias().filter(function (c) {
    var n = limpio(c.nombre);
    if (t.indexOf(n) >= 0 || n.indexOf(t) >= 0) return true;
    // "jardinero" es Jardinería, "vigilante" es Vigilancia: se compara el principio de cada palabra
    return n.split(/[^a-z0-9]+/).some(function (w) {
      return w.length >= 5 && palabras.some(function (p) { return p.slice(0, 5) === w.slice(0, 5); });
    });
  })[0];
  return cat ? cat.nombre : 'Otros gastos';
}

CC.vistas.libreta = {
  titulo: 'Ingresos y egresos',
  sub: function () { return 'Lo que entra, lo que sale y lo que queda, como en Excel'; },
  acciones: function () {
    return [{ texto: 'Bajar a Excel', icono: 'reportes', clase: 'btn', accion: 'exportar' }];
  },

  render: function (ctx) {
    var esc = CC.ui.esc, m2 = CC.fmt.money2;
    var r = renglonesLibreta(ctx.periodo);
    var todo = libretaCuenta === 'todo';
    var out = [];

    out.push('<div class="libreta__tabs chips noprint">' + [['todo', 'Todo'], ['banco', 'Banco'], ['caja', 'Caja chica']].map(function (t) {
      return '<button type="button" class="chip' + (libretaCuenta === t[0] ? ' is-on' : '') + '" data-libcuenta="' + t[0] + '">' + t[1] + '</button>';
    }).join('') + '</div>');

    out.push(CC.ui.stats([
      { lab: 'Entró en ' + CC.fmt.periodo(ctx.periodo), val: m2(r.entra), tono: 'good' },
      { lab: 'Salió', val: m2(r.sale), tono: 'crit' },
      { lab: todo ? 'Queda (banco + caja chica)' : 'Queda en ' + nombreCuentaCorto(libretaCuenta), val: m2(r.final) }
    ]));

    var hoy = CC.per.de(CC.per.hoyISO()) === ctx.periodo ? CC.per.hoyISO() : ctx.periodo + '-01';
    var cols = todo ? 8 : 7;
    var n = 0;
    out.push('<div class="hoja"><table><thead><tr><th class="hoja__n"></th><th>Fecha</th><th>Folio</th><th>Concepto</th>' +
      (todo ? '<th>Cuenta</th>' : '') + '<th class="r">Entra</th><th class="r">Sale</th><th class="r">Saldo</th></tr></thead><tbody>' +
      // renglón para capturar, como el primero de una hoja en blanco
      '<tr class="hoja__captura noprint"><td class="hoja__n">+</td>' +
      '<td><input class="hoja__in" id="lFecha" type="date" value="' + esc(hoy) + '"></td>' +
      '<td class="hoja__auto">automático</td>' +
      '<td><div class="hoja__dos"><input class="hoja__in" id="lConcepto" placeholder="Concepto: jardinería, garrafones, renta de la casa club…" autocomplete="off" list="lConceptos">' +
      '<input class="hoja__in" id="lQuien" placeholder="¿Quién paga o a quién?" autocomplete="off"></div>' +
      '<datalist id="lConceptos">' + CC.Store.categorias().map(function (c) { return '<option value="' + esc(c.nombre) + '">'; }).join('') + '</datalist></td>' +
      (todo ? '<td><select class="hoja__in" id="lCuenta">' + CC.Store.cuentas().map(function (c) {
        return '<option value="' + esc(c.id) + '"' + (c.id === 'caja' ? ' selected' : '') + '>' + esc(c.nombre) + '</option>';
      }).join('') + '</select></td>' : '') +
      '<td><input class="hoja__in r" id="lEntra" type="number" min="0" step="0.01" placeholder="0.00"></td>' +
      '<td><input class="hoja__in r" id="lSale" type="number" min="0" step="0.01" placeholder="0.00"></td>' +
      '<td class="r"><button type="button" class="btn btn--sm" id="lAgregar">Agregar</button></td></tr>' +
      '<tr class="hoja__ini"><td class="hoja__n">' + (++n) + '</td><td></td><td></td><td>Saldo al empezar el mes</td>' + (todo ? '<td></td>' : '') +
      '<td></td><td></td><td class="r">' + esc(m2(r.inicial)) + '</td></tr>' +
      r.filas.map(function (f) {
        return '<tr' + (f.tipo === 'traspaso' ? ' class="hoja__tras"' : '') + '><td class="hoja__n">' + (++n) + '</td>' +
          '<td class="mono">' + esc(CC.fmt.fechaCorta(f.fecha)) + '</td>' +
          '<td>' + (f.folio && f.id ? '<button type="button" class="hoja__folio" data-recibo="' + esc(f.tipo + '|' + f.id) + '" title="Bajar el recibo ' + esc(f.folio) + '">' + esc(f.folio) + '</button>'
            : f.tipo === 'cuota' ? '<a class="hoja__folio hoja__folio--link" href="#/cobranza" title="Cada casa tiene su recibo en Cobranza">P-…</a>' : '') + '</td>' +
          '<td>' + esc(f.concepto) + (f.categoria ? ' <span class="muted">· ' + esc(f.categoria) + '</span>' : '') +
          (f.porFirmar ? ' <span class="hoja__firma"><span class="pill pill--warn">Falta firma</span>' +
            '<button type="button" class="btn btn--sm btn--soft noprint" data-yafirmo="' + esc(f.id) + '">Ya firmó</button></span>'
            : f.firmadoPapel ? ' <span class="hoja__firmado" title="Firmado el ' + esc(CC.fmt.fechaCorta(f.firmadoPapel)) + '">✓ firmado</span>' : '') + '</td>' +
          (todo ? '<td class="muted">' + esc(nombreCuentaCorto(f.cuenta)) + '</td>' : '') +
          '<td class="r hoja__entra">' + (f.entra ? esc(m2(f.entra)) : '') + '</td>' +
          '<td class="r hoja__sale">' + (f.sale ? esc(m2(f.sale)) : '') + '</td>' +
          '<td class="r">' + esc(m2(f.saldo)) + '</td></tr>';
      }).join('') +
      (r.filas.length ? '' : '<tr><td class="hoja__n">' + (++n) + '</td><td colspan="' + (cols - 1) + '" class="muted">Sin movimientos este mes</td></tr>') +
      '</tbody><tfoot><tr><td class="hoja__n"></td><td></td><td></td><td>Total del mes</td>' + (todo ? '<td></td>' : '') +
      '<td class="r">' + esc(m2(r.entra)) + '</td><td class="r">' + esc(m2(r.sale)) + '</td><td class="r">' + esc(m2(r.final)) + '</td></tr></tfoot>' +
      '</table></div>');

    out.push('<p class="field__hint libreta__nota">Las cuotas de las casas se suman solas desde Cobranza. ' +
      (todo ? 'Los traspasos entre el banco y la caja chica no cuentan como ingreso ni egreso. ' : '') +
      'Cada renglón que se agrega saca solo su recibo foliado para imprimir (I- si entra, E- si sale). En los egresos, cuando lo firmen, toca «Ya firmó». ' +
      'Toca el folio para volver a bajar el recibo.</p>');
    return out.join('');
  },

  montar: function (raiz, ctx) {
    raiz.querySelectorAll('[data-libcuenta]').forEach(function (b) {
      b.onclick = function () { libretaCuenta = b.getAttribute('data-libcuenta'); CC.redibujar(); };
    });
    raiz.querySelectorAll('[data-recibo]').forEach(function (b) {
      b.onclick = function () {
        var p = b.getAttribute('data-recibo').split('|');
        var C = CC.Comprobantes;
        var doc = p[0] === 'egreso' ? C.reciboEgreso(p[1]) : p[0] === 'ingreso' ? C.reciboIngreso(p[1])
          : p[0] === 'traspaso' ? C.polizaTraspaso(p[1]) : C.reciboPago(p[1]);
        C.descargar(doc);
      };
    });
    raiz.querySelectorAll('[data-yafirmo]').forEach(function (b) {
      b.onclick = function () { yaFirmo(b.getAttribute('data-yafirmo')); };
    });
    var q = function (id) { return raiz.querySelector('#' + id); };
    // Escribir en Entra borra Sale y al revés: un renglón es una cosa o la otra
    q('lEntra').oninput = function () { if (q('lEntra').value) q('lSale').value = ''; };
    q('lSale').oninput = function () { if (q('lSale').value) q('lEntra').value = ''; };
    raiz.querySelectorAll('.hoja__captura .hoja__in').forEach(function (inp) {
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); q('lAgregar').click(); } });
    });
    q('lAgregar').onclick = function () {
      var fecha = q('lFecha').value || CC.per.hoyISO();
      var concepto = q('lConcepto').value.trim();
      var entra = Number(q('lEntra').value) || 0, sale = Number(q('lSale').value) || 0;
      var cuenta = q('lCuenta') ? q('lCuenta').value : libretaCuenta;
      if (!concepto) { CC.ui.toast('Escribe el concepto', 'crit'); q('lConcepto').focus(); return; }
      if (!(entra > 0) && !(sale > 0)) { CC.ui.toast('Pon cuánto entra o cuánto sale', 'crit'); q('lEntra').focus(); return; }
      if (sale > 0 && cuenta === 'caja' && sale > CC.Model.saldoCuenta('caja') + 0.005) {
        CC.ui.toast('En la caja chica solo hay ' + CC.fmt.money2(CC.Model.saldoCuenta('caja')) + '. Ponlo en Banco o haz un traspaso.', 'crit');
        return;
      }
      // en el celular la pestaña del recibo se abre ya, mientras se toca el botón
      var ventana = esCelular() ? window.open('', '_blank') : null;
      var quien = CC.Sesion.usuario() ? CC.Sesion.usuario().nombre : 'Administración';
      var nombre = q('lQuien').value.trim();
      try {
        if (sale > 0) {
          var g = CC.Store.agregarGasto({
            periodo: CC.per.de(fecha), fecha: fecha, fechaPago: fecha, categoria: categoriaDe(concepto), concepto: concepto,
            proveedor: nombre, autorizo: quien, monto: sale, metodo: cuenta === 'caja' ? 'Efectivo' : 'Transferencia', cuenta: cuenta,
            referencia: '', estado: 'pagado', nota: 'Capturado en Ingresos y egresos', recibo: false, identificacion: '',
            porFirmar: true
          });
          imprimirRecibo(CC.Comprobantes.reciboEgreso(g.id), ventana);
          CC.ui.toast('Egreso E-' + String(g.folioE).padStart(4, '0') + ' agregado: imprime el recibo para que lo firmen', 'good');
        } else {
          var i = CC.Store.agregarIngreso({
            fecha: fecha, concepto: concepto, nombre: nombre, unidadId: null, monto: entra,
            metodo: cuenta === 'caja' ? 'Efectivo' : 'Transferencia', cuenta: cuenta, referencia: '', categoria: concepto
          });
          imprimirRecibo(CC.Comprobantes.reciboIngreso(i.id), ventana);
          CC.ui.toast('Ingreso I-' + String(i.folio).padStart(4, '0') + ' agregado; recibo listo para imprimir', 'good');
        }
      } catch (err) {
        if (ventana) ventana.close();
        CC.ui.toast(err && err.message ? err.message : 'No se pudo guardar', 'crit');
      }
    };
  },

  exportar: function (ctx) {
    var r = renglonesLibreta(ctx.periodo);
    var nombre = { todo: 'Ingresos y egresos', banco: 'Banco', caja: 'Caja chica' }[libretaCuenta];
    CC.ui.descargarCSV(nombre + ' ' + CC.fmt.periodo(ctx.periodo), ['Fecha', 'Folio', 'Concepto', 'Categoría', 'Cuenta', 'Entra', 'Sale', 'Saldo'],
      [['', '', 'Saldo al empezar el mes', '', '', '', '', r.inicial]].concat(r.filas.map(function (f) {
        return [f.fecha, f.folio || '', f.concepto, f.categoria || '', nombreCuentaCorto(f.cuenta), f.entra || '', f.sale || '', f.saldo];
      }), [['', '', 'Total del mes', '', '', r.entra, r.sale, r.final]]));
  }
};
