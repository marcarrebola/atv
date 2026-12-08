# Arquitectura

`index.html` contiene la estructura accesible. `css/styles.css` usa azul claro como color principal y conserva las tarjetas blancas, la barra inferior y las señales por categoría de ATV v1.4. Añade margen de áreas seguras, tamaños táctiles y estados con texto. Los ajustes y formularios usan controles nativos, fuentes del sistema y navegación sin dependencias externas.

| Módulo | Responsabilidad |
|---|---|
| `app`, `agenda`, `clinical-ui`, `settings`, `ui` | Vistas, navegación, formularios, filtros, confirmaciones, mensajes y apariencia accesible. Los valores del usuario se insertan como texto mediante DOM. |
| `database`, `model`, `time` | Acceso transaccional, reglas de ingresos y ocurrencias, trazabilidad y fechas civiles. |
| `photos`, `medications` | Procesamiento local de fotos y catálogo de nombres. |
| `backup`, `migrations` | Validación, conversión, exportación, cifrado, restauración y migración. |
| `pwa`, `sw.js`, manifest | Instalación, precarga verificada y actualización explícita. |

El Service Worker solo intercepta recursos incluidos en su lista de precarga y la navegación a la portada de su ámbito. Usa una caché por versión y ámbito. Rechaza una instalación si las huellas SHA‑256 difieren y, al activar, retira únicamente cachés de ATV del mismo ámbito. La primera visita necesita conexión y la instalación solo queda verificada cuando el Service Worker controla la página y comprueba todos los recursos. Para actualizar, la página comprueba formularios abiertos y escrituras locales. El nuevo Service Worker pide cerrar otras ventanas del ámbito antes de activarse.

Las imágenes se decodifican con `Image` y se convierten a JPEG con Canvas. El lado mayor tiene hasta 896 px en ficha y 144 px en miniatura. Los datos EXIF quedan fuera de la imagen generada por Canvas. Las URLs de objeto se liberan tras procesar la foto y al reemplazar la vista. Los formularios permiten elegir galería o cámara según el navegador. Si una foto falla, la ficha ya guardada sigue disponible para añadirla o cambiarla posteriormente.

El formato normal de persistencia de imágenes es Blob en IndexedDB. Cuando el motor devuelve el error específico de preparación de Blob/File conocido en WebKit, ATV reintenta la transacción con los mismos JPEG como ArrayBuffer en IndexedDB. El acceso visual y la exportación reconstruyen los Blob a partir de esos bytes. Ajustes identifica cuántas fotografías usan esa representación. [Incidencia de IndexedDB en WebKit](https://bugs.webkit.org/show_bug.cgi?id=188438)

La planificación almacena día y hora civiles. La navegación opera desde el mediodía local y se ajusta al cambiar de jornada si estaba seleccionada la fecha actual. Las realizaciones, correcciones y altas nuevas guardan un instante ISO. Una hora que se repita durante un cambio de hora de invierno sigue siendo una hora civil, con un estado por tarea y un instante separado al realizarla. Para un turno que cruza medianoche, programa cada tarea en su fecha correspondiente.

Los recursos y los datos clínicos están separados. Los datos se introducen en formularios locales, viven en IndexedDB y entran o salen mediante archivos seleccionados por el usuario. La política CSP restringe código, estilos, imágenes y conexiones a los orígenes y tipos requeridos. El alojamiento público entrega los archivos estáticos. El almacenamiento del navegador depende del origen, por lo que el subdirectorio sirve para el ámbito de la PWA y no constituye una frontera de privacidad entre scripts del mismo origen.
