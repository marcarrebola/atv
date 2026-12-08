# Informe de pruebas de ATV 2.0.0

Pruebas con datos sintéticos, en Windows, desde un servidor local con la subruta `/atv/`. La verificación usó motores reales de navegador, IndexedDB y Service Worker.

| Entorno | Resultado | Alcance |
|---|---|---|
| Chrome 158.0.8127.37 | 18 comprobaciones superadas | Almacenamiento nativo de fotos como Blob, viewport táctil de 390 × 844, bloqueo del servidor y pérdida de red emulada |
| WebKit 26.5 para Windows, Playwright | 18 comprobaciones superadas | Viewport táctil equivalente, alternativa ArrayBuffer observada, arranque y escritura desde caché con el servidor inaccesible |
| Safari en iPhone 14 físico | Pendiente | Instalación, cámara, HEIC nativo, teclado, hoja Compartir, modo avión y validación de persistencia del sistema |
| GitHub Pages público | Pendiente de publicación | HTTPS, rutas relativas y configuración de la cuenta |

Se probaron:

- Creación y edición de fichas, JPEG y miniaturas, cambio y retirada de foto, formato defectuoso y guardado de ficha cuando falla la foto.
- Catálogo CSV y TXT, cabeceras, caracteres especiales, duplicados, búsqueda y selección, desactivación con historial, tres horarios con estado independiente y edición de un grupo pendiente.
- Alimentación, paseos, control sin hora, resultado con unidad, cambio de fecha, filtro, vencimiento, alta con motivo y reingreso con nuevo episodio.
- Recarga y nueva apertura con datos conservados, cambio de versión de IndexedDB y aborto de escritura ante una excepción de cuota simulada. Chrome ejercitó una solicitud de persistencia denegada de forma simulada. WebKit ejercitó la rama de API no disponible.
- Carga del manifiesto, ámbito de subruta, preparación real de caché, arranque y escritura con el servidor inaccesible. Se verificó una actualización sintética, su espera ante un formulario abierto y ante otra ventana de ATV, la retirada de la caché antigua y la conservación de IndexedDB.
- Exportación y restauración en la interfaz, copia cifrada con foto, contraseña incorrecta, contenido corrupto, validación de relaciones y migración del formato exacto de ATV v1.4 con foto, altas, tareas, catálogo y detección de duplicados.

## Repetir las pruebas

Se necesita Node.js y Playwright solo para desarrollo. En una copia del proyecto:

```powershell
npm install --no-save --no-package-lock playwright
npx playwright install chromium webkit
node tools/release.mjs --check
node tests/browser.cjs chromium
node tests/browser.cjs webkit
```

La suite abre un puerto local temporal y un contexto de navegador separado. Para usar Chrome instalado, establece `ATV_CHROME` con la ruta a su ejecutable y ejecuta la variante `chromium`. También se puede ver el informe funcional en `http://127.0.0.1:8080/atv/tests/index.html` con el servidor de desarrollo abierto en un puerto destinado a pruebas.

## Limitaciones conocidas

- El motor WebKit de escritorio permite probar el comportamiento web, pero la instalación de iOS, el teclado del sistema, el acceso a cámara y Archivos, los permisos, la hoja Compartir y el modo avión real requieren el [protocolo en iPhone](INSTALLATION-IOS.md).
- El contexto WebKit de pruebas rechazó la persistencia nativa de Blob. ATV conserva los JPEG en IndexedDB mediante ArrayBuffer en ese caso. La decodificación de HEIC depende del navegador y del archivo. Para un formato incompatible puede usarse JPEG o PNG.
- IndexedDB sigue sujeto a las políticas de cada navegador, al espacio del dispositivo y al borrado de datos. Una copia interna usa el mismo almacenamiento. La cuota estimada corresponde a todo el origen.
- El JSON antiguo permite reconstruir un único episodio inferido por paciente. La versión 1.4 no guardaba episodios anteriores ni relaciones entre las horas creadas juntas. La aplicación informa de las fotos ilegibles y de los pacientes ya existentes que se omiten.
- Los ensayos de actualización del Service Worker usan una segunda versión sintética en localhost. La instalación y el despliegue definitivos se pueden validar tras publicar el repositorio.
