# ATV 2.0 · Agenda Veterinaria

Agenda local para organizar los cuidados indicados por el equipo veterinario. Incluye vistas por paciente y por horas, ingresos y altas, fotografía por paciente, catálogo de nombres, horarios independientes, registro de cambios y copias cifradas. GitHub Pages distribuye los archivos de la aplicación. Cada instalación conserva sus datos en IndexedDB.

## Probar en Windows

Desde la carpeta del proyecto, con Node.js disponible:

```powershell
node tools/serve.mjs
```

Abre [la aplicación local](http://127.0.0.1:8080/atv/) en Chrome. Para obtener un entorno independiente, usa un perfil de pruebas o inicia otro servidor con un puerto distinto. La aplicación publicada funciona con los archivos del repositorio y no requiere Node.js, instalación de paquetes ni compilación.

## Publicar en GitHub Pages

1. Crea en GitHub un repositorio público llamado `atv` para usar Pages con GitHub Free. Extrae el ZIP y sitúate en la carpeta que contiene `index.html`.
2. Sube el código al repositorio, con `index.html` y `.nojekyll` en la raíz de la rama `main`. Revisa `git status --short` y la selección antes del commit. Excluye todas las copias, catálogos privados y expedientes reales. El archivo de referencia de `legacy/` contiene el programa original.
3. En **Settings → Pages → Build and deployment**, elige **Deploy from a branch**, selecciona **main** y **/(root)** y pulsa **Save**.
4. Cuando finalice el despliegue, abre la URL indicada en **Settings → Pages**, normalmente `https://<usuario>.github.io/atv/`. Verifica que abre por HTTPS.
5. Comprueba el indicador **Preparada para funcionar sin conexión**. Después realiza las pruebas del [manual de iPhone](docs/INSTALLATION-IOS.md).

Si prefieres usar Git desde Windows, estos son los comandos para un repositorio remoto vacío. Sustituye `TU_USUARIO`.

```powershell
git init -b main
git add .
git status --short
git commit -m "Publicar ATV 2.0"
git remote add origin https://github.com/TU_USUARIO/atv.git
git push -u origin main
```

[Documentación oficial de GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

## Instalar en iPhone

1. Abre en Safari la URL HTTPS publicada.
2. Pulsa **Compartir → Añadir a pantalla de inicio**. Activa **Abrir como app web** si aparece y toca **Añadir**.
3. Abre **ATV** desde su icono con conexión. Espera al indicador de disponibilidad sin conexión.
4. Cierra ATV, activa el modo avión con la Wi‑Fi desactivada y vuelve a abrirla desde el icono. Crea una ficha de prueba y comprueba que sigue allí al cerrar y volver a abrir.
5. Si vienes de ATV v1.4, exporta su JSON desde el contexto donde se guardaron los datos e impórtalo desde **Ajustes → Copias de seguridad** en la ATV instalada.

[Guía oficial de Safari para iPhone](https://support.apple.com/es-es/guide/iphone/iphea86e5236/ios)

## Actualizar

Mantén la misma URL de publicación. Para una versión nueva, cambia el identificador de versión de la caché en `sw.js` y la versión visible de Ajustes, ejecuta `node tools/release.mjs` y publica todos los cambios juntos. El Service Worker comprueba la huella SHA‑256 de cada recurso. Cuando la app muestre **Actualizar ahora**, termina el formulario en curso y cierra las demás ventanas de ATV antes de confirmar. Los datos se mantienen en su base de datos habitual.

## Documentación

- [Auditoría de ATV v1.4](docs/AUDITORIA.md)
- [Arquitectura](docs/ARCHITECTURE.md) y [esquema de IndexedDB](docs/DATABASE.md)
- [Migración de ATV v1.4](docs/MIGRATION.md)
- [Copias y restauración](docs/BACKUP.md)
- [Instalación y pruebas en iPhone](docs/INSTALLATION-IOS.md)
- [Informe de pruebas y limitaciones](docs/TESTS.md)
- [Cambios de versión](CHANGELOG.md)
