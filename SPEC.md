# SPEC — Backend Google Sheets para Topografía VIDUSA

## Fase 1 — Propuesta

El HTML de Topografía (`index.html`) deja de usar `localStorage` y pasa a usar un
Google Sheet real como base de datos, vía Google Apps Script como API — mismo
patrón que la app 8Ds (`Desktop\8Ds`: Apps Script bound a un Spreadsheet,
publicado como Web App).

Se agregan/conectan 3 hojas:
- **INCIDENCIAS** — las solicitudes que crea Obra.
- **USUARIOS** — login y altas (admin da de alta, o autoregistro Obra/Topógrafo
  con correo `@vidusa`).
- **MOVIMIENTOS** — historial de ediciones que Obra hace sobre incidencias ya
  creadas, visible **solo** para Admin.

**Restricciones duras:**
- Apps Script es el único backend (sin Node/Express).
- Deploy: Execute as "Me" → Anyone (igual que 8Ds).
- El diseño/UX del `index.html` ya aprobado no cambia — solo cambia el origen
  y destino de los datos (de `localStorage` a `fetch` contra la Web App).
- Repo: `OscarEg1337/topografia-vidusa` (privado).

**No-objetivos de esta fase:** no se toca Vercel, no se agregan roles/campos
nuevos, no se migra a Supabase.

**Contexto:** producción real (folios e incidencias reales), passwords en
texto plano en el Sheet — igual nivel de riesgo aceptado que en 8Ds.

## Fase 2 — Diseño

### Arquitectura

```
Navegador (index.html)
     │  fetch GET  (leer incidencias + usuarios + movimientos)
     │  fetch POST (_method: AUTH | ADD_USER | ADD_INCIDENCIA | UPDATE_INCIDENCIA
     │              | CAMBIAR_ESTATUS | DELETE_INCIDENCIA | LOG_MOVIMIENTO)
     ▼
Google Apps Script Web App (Code.gs)
     │  SpreadsheetApp
     ▼
Google Sheet "topografia-vidusa-db" (vive en Drive)
     ├── Hoja INCIDENCIAS
     ├── Hoja USUARIOS
     └── Hoja MOVIMIENTOS
```

### Árbol final del proyecto

```
Topografia/
├── index.html              — UI ya aprobada; sus funciones de persistencia
│                              (loadRecs/saveRecs/loadUsers/saveUsers/
│                              loadMovimientos/saveMovimientos, doLogin,
│                              crearUsuario, crearCuentaPropia, guardarIncidencia,
│                              actualizarIncidencia, cambiarEstatus, eliminarRec,
│                              renderUsuarios, renderMovimientos,
│                              renderDash/renderMias/renderCola/renderTodas)
│                              dejan de usar localStorage y hacen fetch() a la
│                              URL de la Web App.
├── apps-script/
│   └── Code.gs              — Backend único: crea las 3 hojas si no existen
│                               (con headers y admin sembrado), doGet (regresa
│                               incidencias+usuarios+movimientos), doPost
│                               (AUTH, ADD_USER, ADD_INCIDENCIA,
│                               UPDATE_INCIDENCIA, CAMBIAR_ESTATUS,
│                               DELETE_INCIDENCIA, LOG_MOVIMIENTO).
└── README-DEPLOY.md         — Pasos para crear el Spreadsheet, pegar Code.gs,
                                publicarlo como Web App, y pegar la URL en
                                index.html.
```

### Columnas por hoja

| INCIDENCIAS | USUARIOS | MOVIMIENTOS |
|---|---|---|
| ID, Folio, Fraccionamiento, TipoProyecto, Manzana, Calle, Cajon, DescSolicitud, DescActividad, Comentarios, MotivoCancelacion, Solicitante, FechaCreacion, FechaLimite, Estatus, TopografoAsignado | Nombre, Correo, Password, Rol | Fecha, Folio, Usuario, Campo, ValorAnterior, ValorNuevo |

## Fase 3 — Fases de construcción

1. **Backend Code.gs** — script que crea las 3 hojas (si no existen) y expone
   `doGet`/`doPost`.
   *Checkpoint:* al abrir la URL de la Web App en el navegador, regresa JSON
   con las 3 listas (vacías al inicio, con el admin sembrado en USUARIOS).

2. **Login y usuarios conectados** — `loadUsers/saveUsers/doLogin/crearUsuario/
   crearCuentaPropia` dejan de usar `localStorage` y hablan con la Web App.
   *Checkpoint:* inicias sesión con `admin@vidusa.com` (sembrado desde el
   Sheet) y creas un usuario nuevo que aparece como fila en la hoja USUARIOS.

3. **Incidencias conectadas** — `loadRecs/saveRecs/guardarIncidencia/
   actualizarIncidencia/cambiarEstatus/eliminarRec` hablan con la Web App.
   *Checkpoint:* Obra crea una incidencia y aparece como fila nueva en
   INCIDENCIAS; Topógrafo la marca "En proceso" y se refleja en la hoja.

4. **Movimientos conectados** — `loadMovimientos/saveMovimientos/
   registrarMovimientos` hablan con la Web App.
   *Checkpoint:* Obra edita una incidencia existente, aparece fila en
   MOVIMIENTOS, y Admin la ve en la página "Movimientos".

5. **Manejo de errores de red** — loaders/toasts si el `fetch` falla.
   *Checkpoint:* si se corta la conexión, la app avisa con un toast en vez de
   quedarse en blanco.

6. **README-DEPLOY.md** — pasos exactos de despliegue.
   *Checkpoint:* alguien nuevo sigue el README y logra desplegar su propia
   copia sin preguntar nada.

## Fase 4 — Subtareas

**Fase 1 — Backend Code.gs** *(apps-script/Code.gs)*
1. Constantes: nombres de hoja + arrays de headers para INCIDENCIAS/USUARIOS/MOVIMIENTOS.
2. `getIncidenciasSheet()/getUsuariosSheet()/getMovimientosSheet()`: crean hoja+headers si no existen; USUARIOS se siembra con `admin@vidusa.com / admin123 / Administrador / admin`.
3. `doGet(e)`: regresa `{incidencias, usuarios (sin password), movimientos}` en JSON.
4. `doPost` rama `AUTH`: valida correo+password contra USUARIOS, regresa `{correo,nombre,rol}` o error.
5. `doPost` rama `ADD_USER`: valida rol (admin/topografo/obra), correo único, agrega fila.
6. `doPost` ramas `ADD_INCIDENCIA / UPDATE_INCIDENCIA / CAMBIAR_ESTATUS / DELETE_INCIDENCIA` sobre INCIDENCIAS (busca por ID).
7. `doPost` rama `LOG_MOVIMIENTO`: agrega fila a MOVIMIENTOS.
8. Publicar como Web App (Execute as Me → Anyone), verificar que la URL responde GET/POST desde el navegador.

**Fase 2 — Login/usuarios conectados** *(index.html)*
1. Constante `API_URL` (placeholder hasta tener la URL real del deploy).
2. `apiListUsuarios()` / `apiCrearUsuario(payload)` — reemplazan `loadUsers/saveUsers`.
3. `doLogin()` async contra `AUTH`, con manejo de error.
4. `crearUsuario()` (Admin) y `crearCuentaPropia()` (autoregistro) usan `apiCrearUsuario()`.
5. `renderUsuarios()` usa `apiListUsuarios()`.

**Fase 3 — Incidencias conectadas** *(index.html)*
1. `apiListIncidencias() / apiCrearIncidencia() / apiActualizarIncidencia() / apiCambiarEstatus() / apiEliminarIncidencia()`.
2. `guardarIncidencia()` usa crear/actualizar según `editingId`.
3. `cambiarEstatus()` / `eliminarRec()` usan las funciones API.
4. `renderDash/renderMias/renderCola/renderTodas` consumen datos reales vía `apiListIncidencias()`.

**Fase 4 — Movimientos conectados** *(index.html)*
1. `apiListMovimientos() / apiLogMovimiento()`.
2. `registrarMovimientos()` usa `apiLogMovimiento()`.
3. `renderMovimientos()` usa `apiListMovimientos()`.

**Fase 5 — Errores de red** *(post-MVP, index.html)*
1. Helper central `apiFetch()` con try/catch → toast de error.
2. Estado de "cargando" en tablas mientras responde el fetch inicial.

**Fase 6 — README-DEPLOY.md** *(post-MVP)*
1. Pasos: crear Spreadsheet → Apps Script → pegar Code.gs → Implementar como Web App → copiar URL → pegarla en `API_URL` → commit.

## Fase 5 — Corte de MVP

- **[MVP]** Fase 1 — Backend Code.gs
- **[MVP]** Fase 2 — Login/usuarios conectados
- **[MVP]** Fase 3 — Incidencias conectadas
- **[MVP]** Fase 4 — Movimientos conectados
- **[Post-MVP]** Fase 5 — Manejo de errores de red
- **[Post-MVP]** Fase 6 — README-DEPLOY.md

El MVP termina después de la Fase 4: backend + login/usuarios + incidencias +
movimientos funcionando de punta a punta contra Google Sheets.
