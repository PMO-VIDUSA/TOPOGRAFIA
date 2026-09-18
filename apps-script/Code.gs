// TOPOGRAFÍA VIDUSA — Backend (Google Apps Script Web App)
// Deploy: Implementar → Nueva implementación → Aplicación web
//         Ejecutar como: Yo | Quién tiene acceso: Cualquier usuario

var SHEET_INCIDENCIAS = 'INCIDENCIAS';
var SHEET_USUARIOS    = 'USUARIOS';
var SHEET_MOVIMIENTOS = 'MOVIMIENTOS';

// Claves internas — las usa la API para leer/escribir JSON. NO renombrar
// (romper esto desalinea el contrato con index.html). Para cambiar cómo se
// ve la columna en el Sheet, edita SHEET_HEADERS_INCIDENCIAS de abajo.
var HEADERS_INCIDENCIAS = [
  'ID', 'Folio', 'Fraccionamiento', 'TipoProyecto', 'Manzana', 'Calle', 'Cajon',
  'DescSolicitud', 'DescActividad', 'Comentarios', 'MotivoCancelacion',
  'Solicitante', 'FechaCreacion', 'FechaLimite', 'Estatus', 'TopografoAsignado',
  'Solucion', 'Calificacion', 'FechaActividad', 'FechaRequerida', 'Programado',
  'Semana', 'ViviendaTrazada', 'FechaContestado'
];

// Texto visible en la fila de encabezado del Google Sheet — mismo orden y
// misma longitud que HEADERS_INCIDENCIAS (posición i = misma columna).
var SHEET_HEADERS_INCIDENCIAS = [
  'ID de lista de compr.', 'Folio', 'Nombre del Proyecto', 'TipoProyecto', 'Manzana', 'Calle',
  'Cajón (metros lineales)',
  'DescSolicitud', 'DescActividad', 'Comentarios', 'MotivoCancelacion',
  'Solicitante', 'FechaCreacion', 'FechaLimite', 'Estatus', 'TopografoAsignado',
  'Solucion', 'Calificacion', 'FechaActividad', 'FechaRequerida', 'Programado',
  'Semana', 'ViviendaTrazada', 'FechaContestado'
];

var HEADERS_USUARIOS = ['Nombre', 'Correo', 'Password', 'Rol'];

var HEADERS_MOVIMIENTOS = ['Fecha', 'Folio', 'Usuario', 'Campo', 'ValorAnterior', 'ValorNuevo'];

var DEFAULT_ADMIN = ['Administrador', 'admin@vidusa.com', 'admin123', 'admin'];

// ── Sheet helpers ─────────────────────────────────────────────────
function getOrCreateSheet_(name, headers) {
  var ss    = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.appendRow(headers);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function getIncidenciasSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_INCIDENCIAS);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_INCIDENCIAS);
    sheet.getRange(1, 1, 1, SHEET_HEADERS_INCIDENCIAS.length).setValues([SHEET_HEADERS_INCIDENCIAS]);
    sheet.setFrozenRows(1);
    return sheet;
  }
  // Solo reescribe el encabezado (fila 1) si de verdad cambió — evita una
  // escritura innecesaria en cada lectura (doGet se llama muy seguido).
  var actual = sheet.getRange(1, 1, 1, SHEET_HEADERS_INCIDENCIAS.length).getValues()[0];
  var distinto = actual.some(function(v, i) { return v !== SHEET_HEADERS_INCIDENCIAS[i]; });
  if (distinto) {
    sheet.getRange(1, 1, 1, SHEET_HEADERS_INCIDENCIAS.length).setValues([SHEET_HEADERS_INCIDENCIAS]);
  }
  return sheet;
}

function getUsuariosSheet() {
  var sheet = getOrCreateSheet_(SHEET_USUARIOS, HEADERS_USUARIOS);
  if (sheet.getLastRow() < 2) {
    sheet.appendRow(DEFAULT_ADMIN);
  }
  return sheet;
}

function getMovimientosSheet() {
  return getOrCreateSheet_(SHEET_MOVIMIENTOS, HEADERS_MOVIMIENTOS);
}

// ── Response / lectura helpers ──────────────────────────────────────
function jsonOut(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

function sheetToObjects_(sheet, headers) {
  var lr = sheet.getLastRow();
  if (lr < 2) return [];
  var values = sheet.getRange(2, 1, lr - 1, headers.length).getValues();
  var tz = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
  return values.map(function(row) {
    var obj = {};
    for (var i = 0; i < headers.length; i++) {
      var v = row[i];
      obj[headers[i]] = v instanceof Date
        ? Utilities.formatDate(v, tz, "yyyy-MM-dd'T'HH:mm:ss")
        : (v === null || v === undefined ? '' : String(v));
    }
    return obj;
  }).filter(function(obj) { return obj[headers[0]] !== ''; });
}

// ── doGet — regresa incidencias + usuarios (sin password) + movimientos ──
function doGet(e) {
  try {
    var incidencias = sheetToObjects_(getIncidenciasSheet(), HEADERS_INCIDENCIAS);
    var usuarios = sheetToObjects_(getUsuariosSheet(), HEADERS_USUARIOS)
      .map(function(u) { return { Nombre: u.Nombre, Correo: u.Correo, Rol: u.Rol }; });
    var movimientos = sheetToObjects_(getMovimientosSheet(), HEADERS_MOVIMIENTOS);

    return jsonOut({ status: 'ok', incidencias: incidencias, usuarios: usuarios, movimientos: movimientos });
  } catch (err) {
    return jsonOut({ status: 'error', message: err.message });
  }
}

// ── doPost — AUTH | ADD_USER | ADD_INCIDENCIA | UPDATE_INCIDENCIA
//             | CAMBIAR_ESTATUS | DELETE_INCIDENCIA | LOG_MOVIMIENTO ──
function doPost(e) {
  var body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return jsonOut({ status: 'error', message: 'JSON inválido' });
  }

  var method = body._method ? String(body._method).toUpperCase() : '';

  if (method === 'AUTH') {
    try {
      var correo = String(body.correo || '').trim().toLowerCase();
      var pass   = String(body.password || '');
      var sheet  = getUsuariosSheet();
      var lr     = sheet.getLastRow();
      if (lr < 2) return jsonOut({ status: 'error', message: 'Sin usuarios registrados' });

      var rows = sheet.getRange(2, 1, lr - 1, HEADERS_USUARIOS.length).getValues();
      for (var i = 0; i < rows.length; i++) {
        var row = rows[i];
        if (String(row[1]).trim().toLowerCase() !== correo) continue;
        if (String(row[2]) !== pass) {
          return jsonOut({ status: 'error', message: 'Correo o contraseña incorrectos' });
        }
        return jsonOut({
          status: 'ok',
          user: { nombre: String(row[0]), correo: String(row[1]).trim(), rol: String(row[3]) }
        });
      }
      return jsonOut({ status: 'error', message: 'Correo o contraseña incorrectos' });
    } catch (err) {
      return jsonOut({ status: 'error', message: err.message });
    }
  }

  if (method === 'ADD_USER') {
    try {
      var nombre = String(body.nombre || '').trim();
      var correoNuevo = String(body.correo || '').trim();
      var passNuevo = String(body.password || '');
      var rol = String(body.rol || '').trim().toLowerCase();

      if (!nombre || !correoNuevo || !passNuevo || !rol) {
        return jsonOut({ status: 'error', message: 'Todos los campos son requeridos' });
      }
      var validRoles = ['admin', 'topografo', 'obra'];
      if (validRoles.indexOf(rol) === -1) {
        return jsonOut({ status: 'error', message: 'Rol inválido. Usa admin, topografo u obra' });
      }

      var usheet = getUsuariosSheet();
      var ulr = usheet.getLastRow();
      if (ulr >= 2) {
        var existentes = usheet.getRange(2, 1, ulr - 1, HEADERS_USUARIOS.length).getValues();
        for (var i = 0; i < existentes.length; i++) {
          if (String(existentes[i][1]).trim().toLowerCase() === correoNuevo.toLowerCase()) {
            return jsonOut({ status: 'error', message: 'Ya existe una cuenta con ese correo' });
          }
        }
      }

      usheet.appendRow([nombre, correoNuevo, passNuevo, rol]);
      return jsonOut({ status: 'ok', message: 'Usuario creado', user: { nombre: nombre, correo: correoNuevo, rol: rol } });
    } catch (err) {
      return jsonOut({ status: 'error', message: err.message });
    }
  }

  if (method === 'CAMBIAR_PASSWORD') {
    try {
      var correoObjetivo = String(body.correo || '').trim().toLowerCase();
      var passNueva = String(body.password || '');
      if (!correoObjetivo || !passNueva) {
        return jsonOut({ status: 'error', message: 'Correo y nueva contraseña son requeridos' });
      }

      var psheet = getUsuariosSheet();
      var plr = psheet.getLastRow();
      if (plr < 2) return jsonOut({ status: 'error', message: 'Sin usuarios registrados' });

      var pcorreos = psheet.getRange(2, 1, plr - 1, HEADERS_USUARIOS.length).getValues();
      for (var j = 0; j < pcorreos.length; j++) {
        if (String(pcorreos[j][1]).trim().toLowerCase() === correoObjetivo) {
          var colPassword = HEADERS_USUARIOS.indexOf('Password') + 1;
          psheet.getRange(j + 2, colPassword).setValue(passNueva);
          return jsonOut({ status: 'ok', message: 'Contraseña actualizada' });
        }
      }
      return jsonOut({ status: 'error', message: 'No se encontró ese correo' });
    } catch (err) {
      return jsonOut({ status: 'error', message: err.message });
    }
  }

  if (method === 'ADD_INCIDENCIA' || method === 'UPDATE_INCIDENCIA' ||
      method === 'CAMBIAR_ESTATUS' || method === 'DELETE_INCIDENCIA') {
    try {
      var sheet = getIncidenciasSheet();

      if (method === 'ADD_INCIDENCIA') {
        if (!body.ID) return jsonOut({ status: 'error', message: 'ID requerido' });
        var newRow = HEADERS_INCIDENCIAS.map(function(h) { return body[h] !== undefined ? body[h] : ''; });
        sheet.appendRow(newRow);
        return jsonOut({ status: 'ok', action: 'created', id: body.ID });
      }

      var rowNum = findRowById_(sheet, body.ID);
      if (rowNum === -1) return jsonOut({ status: 'error', message: 'No encontrado: ' + body.ID });

      if (method === 'UPDATE_INCIDENCIA') {
        var updRow = HEADERS_INCIDENCIAS.map(function(h) { return body[h] !== undefined ? body[h] : ''; });
        sheet.getRange(rowNum, 1, 1, HEADERS_INCIDENCIAS.length).setValues([updRow]);
        return jsonOut({ status: 'ok', action: 'updated', id: body.ID });
      }

      if (method === 'CAMBIAR_ESTATUS') {
        var colEstatus = HEADERS_INCIDENCIAS.indexOf('Estatus') + 1;
        var colTopo = HEADERS_INCIDENCIAS.indexOf('TopografoAsignado') + 1;
        var colSolucion = HEADERS_INCIDENCIAS.indexOf('Solucion') + 1;
        var colFechaContestado = HEADERS_INCIDENCIAS.indexOf('FechaContestado') + 1;
        sheet.getRange(rowNum, colEstatus).setValue(body.Estatus || '');
        if (body.TopografoAsignado !== undefined) {
          sheet.getRange(rowNum, colTopo).setValue(body.TopografoAsignado);
        }
        if (body.Solucion !== undefined) {
          sheet.getRange(rowNum, colSolucion).setValue(body.Solucion);
        }
        if (body.FechaContestado !== undefined) {
          sheet.getRange(rowNum, colFechaContestado).setValue(body.FechaContestado);
        }
        return jsonOut({ status: 'ok', action: 'estatus_actualizado', id: body.ID });
      }

      if (method === 'DELETE_INCIDENCIA') {
        sheet.deleteRow(rowNum);
        return jsonOut({ status: 'ok', action: 'deleted', id: body.ID });
      }
    } catch (err) {
      return jsonOut({ status: 'error', message: err.message });
    }
  }

  if (method === 'LOG_MOVIMIENTO') {
    try {
      var msheet = getMovimientosSheet();
      var newMov = HEADERS_MOVIMIENTOS.map(function(h) { return body[h] !== undefined ? body[h] : ''; });
      msheet.appendRow(newMov);
      return jsonOut({ status: 'ok', action: 'movimiento_registrado' });
    } catch (err) {
      return jsonOut({ status: 'error', message: err.message });
    }
  }

  // Registra varios cambios de una sola vez (una edición con N campos
  // modificados) en un solo viaje de red, en vez de N POSTs seguidos.
  if (method === 'LOG_MOVIMIENTOS') {
    try {
      var mmsheet = getMovimientosSheet();
      var cambios = body.cambios || [];
      if (cambios.length) {
        var rows = cambios.map(function(c) {
          return [c.Fecha || new Date().toISOString(), c.Folio, c.Usuario, c.Campo, c.ValorAnterior, c.ValorNuevo];
        });
        mmsheet.getRange(mmsheet.getLastRow() + 1, 1, rows.length, HEADERS_MOVIMIENTOS.length).setValues(rows);
      }
      return jsonOut({ status: 'ok', action: 'movimientos_registrados', count: cambios.length });
    } catch (err) {
      return jsonOut({ status: 'error', message: err.message });
    }
  }

  return jsonOut({ status: 'error', message: 'Método desconocido: ' + method });
}

function findRowById_(sheet, id) {
  var lr = sheet.getLastRow();
  if (lr < 2) return -1;
  var ids = sheet.getRange(2, 1, lr - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) return i + 2;
  }
  return -1;
}
