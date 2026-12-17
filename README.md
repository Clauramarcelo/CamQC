# Cámara QC – Control de Calidad

App web para celular que toma fotos de control de calidad y graba encima de cada foto:

- **Fecha y hora** de la toma (y el día de la semana)
- **Labor / ubicación** (opcional)
- **Descripción** (opcional, con botones rápidos: Slump, Pull test, Swellex, Shotcrete, etc.)
- **Anotaciones a mano**: lápiz, flecha, círculo, rectángulo y texto, en 6 colores y 3 grosores, con deshacer

Funciona **sin señal** (en mina) una vez que la abriste con internet al menos una vez.

## Funciones de la cámara
- Pantalla de inicio con la serpiente (uróboros)
- Visor a pantalla completa con fecha y hora en vivo
- **Flash** (botón del rayo, cambia entre 3 modos): apagado → **A** (se prende la luz solo al tomar la foto) → **LUZ** (linterna siempre encendida). En iPhone necesita iOS 17.4 o más reciente.
- Botón **HD**: abre la cámara propia del teléfono (flash real, HDR y máxima resolución). Después de tomar la foto vuelve a la app para anotar y grabar la fecha y la hora.
- Cuadrícula y temporizador 3 s / 10 s
- Zoom 1×, 2×, 3×… (si el celular lo permite) y cambio a cámara frontal
- Galería con búsqueda por fecha, labor o descripción
- Compartir (WhatsApp, guardar en Fotos, etc.), descargar una foto o **todas en un ZIP** con un `registro_fotos.csv` (se abre en Excel)

## Subirla a GitHub Pages
1. Crea un repositorio nuevo en GitHub (por ejemplo `camara-qc`).
2. Sube **todos** los archivos de esta carpeta (incluida la carpeta `icons`) a la raíz del repositorio.
3. Ve a **Settings → Pages**, en *Source* elige **Deploy from a branch**, rama `main`, carpeta `/ (root)` y guarda.
4. En 1–2 minutos tendrás el enlace: `https://TU-USUARIO.github.io/camara-qc/`

## Instalarla en el celular
- **Android (Chrome):** abre el enlace → menú ⋮ → **Instalar app** / *Agregar a pantalla principal*.
- **iPhone (Safari):** abre el enlace → botón Compartir → **Agregar a inicio**.
- La primera vez acepta el permiso de cámara.

## Guardar en la galería (Fotos)
- Al guardar una foto (con la casilla *Guardar también en la galería* marcada) aparece el botón **Guardar en Fotos**.
  - **iPhone:** se abre el menú Compartir → toca **Guardar imagen**. Una web no puede guardar en Fotos sin ese toque: es una regla de Apple.
  - **Android:** la foto se descarga y aparece en la galería (carpeta Descargas).
- En la galería de la app, **Pasar a Fotos** envía varias a la vez (hasta 40; usa el buscador para filtrar por fecha).

## Importante
- Además de la galería del teléfono, las fotos quedan guardadas **dentro de la app**. Para respaldarlas todas juntas usa **Descargar ZIP**.
- Si borras los datos del navegador o desinstalas la app, se borran las fotos que no hayas descargado.
- La cámara en vivo necesita `https://` (GitHub Pages ya lo tiene). Si la cámara no abre, la app ofrece usar la cámara normal del teléfono.
- Si modificas algún archivo, sube el número de `camara-qc-v2` (por ejemplo a `camara-qc-v3`) en `sw.js` para que los celulares descarguen la nueva versión.
