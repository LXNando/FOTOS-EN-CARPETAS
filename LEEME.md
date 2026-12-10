# Fotos en Carpetas (Android y iPhone)

## iPhone: app web instalable (carpeta `web/`)
1. Abre en **Safari**: https://lxnando.github.io/FOTOS-EN-CARPETAS/
2. Toca **Compartir** (cuadro con flecha ⬆︎) › **«Agregar a pantalla de inicio»**.
3. Usa siempre la app desde ese ícono: funciona **sin internet** (incluido el escaneo) y las fotos
   quedan guardadas dentro de la app. Lo que se guarde en la pestaña de Safari NO aparece en la app instalada.
4. Respaldo: menú ⋮ › «Respaldar todo en un ZIP» y guárdalo en Archivos o iCloud de vez en cuando
   (si se borra la app de la pantalla de inicio, se borran sus fotos).

Tiene las mismas funciones que la versión Android: carpetas, fotos, notas, mover, selección múltiple,
🔍 Escanear hoja de ambiente y placa (lector de texto Tesseract.js incluido, sin internet), Excel y ZIP.
Se publica sola en GitHub Pages (rama `gh-pages`) cada vez que cambia la carpeta `web/`.

---

# Versión Android

App para celular Android que funciona **sin internet**:

- **🔍 Escanear (sin internet)**: lee el texto de la foto y crea las carpetas solo.
  - Foto de la **hoja del ambiente** → lee «CÓDIGO DEL AMBIENTE: A3-123», crea la carpeta del ambiente
    y guarda la foto en «Fotos generales» (opcional: dentro de la carpeta «UPSS …» y con las claves de la tabla).
  - Foto de la **placa/sticker del equipo** → lee «CÓDIGO: M-14» y «SERIE: 082.37 - 09», crea
    `Ambiente / M-14 / 082.37-09` (la serie respeta cada signo tal como está impresa: puntos, guiones, barras…),
    guarda ahí la foto de la placa y abre la cámara para fotografiar el equipo.
  - Siempre muestra lo leído para corregirlo antes de crear. Funciona aunque estés dentro de una clave
    o serie: ubica el ambiente solo.
- Crear carpetas y subcarpetas (sin límite de niveles).
- Entrar a una carpeta y tocar **📷 Tomar foto**: la foto se guarda directamente en esa carpeta.
- Ver las fotos a pantalla completa: deslizar para pasar, pellizcar o doble toque para hacer zoom.
- **Notas por foto**: en el visor toca «📝 Nota» para escribir una observación. Se muestra sobre la foto,
  las fotos con nota llevan un 📝 en la cuadrícula, y la nota se guarda como `.txt` con el mismo nombre
  de la foto (va incluida en los ZIP y se envía como texto al compartir).
- **Carpetas con notas resaltadas**: la carpeta que contiene directamente fotos con nota se ve en
  color naranja con la etiqueta «📝 N». Las carpetas superiores no se resaltan.
- **Mover carpetas y fotos**: mantener presionado › «📂 Mover a…» y elegir la carpeta de destino
  (se puede crear una nueva desde ahí). Para mover varias a la vez: «☑ Seleccionar varias»,
  marcar las que quieras y tocar «📂 Mover». Si ya existe algo con el mismo nombre, se renombra
  como «Nombre (2)», sin borrar nada. Las notas se mueven con su foto.
- **Exportar a Excel** (menú ⋮ o mantener presionada una carpeta): copia la lista de carpetas
  (o de fotos y notas) para pegarla directo en Excel, o crea un archivo .xlsx con dos hojas:
  «Carpetas» (N°, Nivel 1, Nivel 2…, Notas de las fotos)
  y «Fotos y notas» (una fila por foto con su carpeta, fecha y nota). Incluye título, resumen,
  encabezados fijos, filtros, colores por grupo y está lista para imprimir en horizontal.
- Mantener presionada una carpeta o foto para: renombrar, compartir, copiar a la Galería o eliminar.
- Opción **«Seguir tomando fotos»** (menú ⋮): después de cada foto se vuelve a abrir la cámara, ideal para tomar muchas seguidas.
- **«Descargar como ZIP»**: guarda una carpeta completa (con subcarpetas y fotos) en un solo archivo .zip, donde elijas: Descargas, Google Drive, etc.
- **«Enviar como ZIP»**: crea el .zip y lo envía por WhatsApp, correo, Drive, Bluetooth…
- **«Copiar a la Galería»** (Android 10+): copia las fotos al álbum `Pictures/FotoCarpetas`, respetando las mismas carpetas.

Funciona sin internet: el lector de texto (Google ML Kit) lleva su modelo dentro de la app.
Esa librería agrega el permiso de internet al APK para enviar estadísticas anónimas a Google cuando hay
conexión; la app no lo necesita para nada. No pide permiso de cámara: usa la app de cámara del teléfono.
Requiere Android 7.0 o superior.

## Dónde quedan las fotos

En la memoria del teléfono, dentro del espacio de la app:
`Android/data/com.fotocarpetas.app/files/Pictures/FotoCarpetas/<tus carpetas>`

Se pueden copiar a una computadora por cable USB. **Si desinstalas la app, Android borra esas fotos**;
antes de desinstalar, usa «Copiar a la Galería» o «Compartir».

## Cómo obtener el APK (el archivo instalable)

### Opción A — Sin computadora, con GitHub (gratis)
1. Crea una cuenta en github.com y un repositorio nuevo.
2. Sube **todo el contenido** de esta carpeta (incluida la carpeta oculta `.github`).
   Si la carpeta `.github` no se sube, en GitHub ve a *Actions › set up a workflow yourself*,
   y pega el contenido de `.github/workflows/build-apk.yml`.
3. Ve a la pestaña **Actions** → «Generar APK». Se ejecuta solo al subir los archivos (o pulsa *Run workflow*).
4. Cuando termine (unos 3–5 min), abre la ejecución y descarga **FotosEnCarpetas-apk** (viene en un .zip con `app-debug.apk` dentro).

### Opción B — Con Android Studio (computadora)
1. Instala Android Studio (gratis) y abre esta carpeta con *File › Open*.
2. Espera a que termine de sincronizar.
3. Menú *Build › Build App Bundle(s) / APK(s) › Build APK(s)*.
4. El archivo queda en `app/build/outputs/apk/debug/app-debug.apk`.

### Instalar en el celular
Copia `app-debug.apk` al teléfono, ábrelo y acepta «Permitir instalar apps de esta fuente» cuando lo pida.

## Estructura del código
- `MainActivity.java` — navegación por carpetas, crear/renombrar/eliminar, tomar fotos.
- `ViewerActivity.java` + `ZoomImageView.java` — visor con zoom y deslizamiento.
- `PhotoProvider.java` — permite que la cámara escriba la foto directo en la carpeta elegida.
- `ImageLoader.java` — miniaturas rápidas y corrección de rotación.
- `Actions.java` — compartir, copiar a la Galería, diálogos.
- `Storage.java` — manejo de archivos y carpetas.
