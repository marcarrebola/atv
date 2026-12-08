# Copias de seguridad

## Guardado y copias internas

ATV guarda los cambios confirmados en IndexedDB. Comprueba periódicamente si corresponde crear una copia interna y la crea como máximo una vez cada 24 horas cuando hay cambios. También crea una captura antes de importar un catálogo, migrar, sustituir o quitar una foto, o restaurar. Conserva hasta tres capturas en el dispositivo. Para volver a una de ellas, abre **Ajustes → Copias de seguridad → Ver copias internas** y revisa el contenido.

## Guardar una copia externa

1. Abre **Ajustes → Copias de seguridad → Exportar copia completa**.
2. Deja marcada la opción **Cifrar la copia** y elige una contraseña de al menos diez caracteres. Conserva la contraseña en un lugar seguro. Es imprescindible para restaurar el archivo.
3. Pulsa **Preparar archivo**. Usa **Compartir o guardar en Archivos** cuando aparezca o **Descargar archivo**. El nombre tiene la forma `ATV_BACKUP_2026-12-08_1432.atvbackup`.
4. Comprueba que el archivo está en la ubicación elegida y confirma **Registrar copia guardada**. ATV utiliza esa confirmación para el recordatorio.

El recordatorio predeterminado se muestra desde las 19:00 si hay cambios y ha pasado un día desde la última copia confirmada. La hora y el intervalo se ajustan en la aplicación. La creación del archivo externo requiere la intervención del usuario.

## Restaurar

Abre **Ajustes → Copias de seguridad → Importar copia de ATV o JSON v1.4**. Selecciona la copia en **Archivos**, introduce la contraseña si corresponde y revisa el resumen. Una restauración confirmada reemplaza todo el estado activo en una sola transacción que guarda una captura previa. La contraseña incorrecta, la copia dañada o la falta de cuota dejan los datos anteriores disponibles.

## Formato

El archivo UTF‑8 es un contenedor JSON con `format: ATV_BACKUP`, `version: 1`, `schema: 1`, `encrypted` y `contents`. El contenido claro empaqueta `payload` como cadena JSON y `checksum` como SHA‑256 en Base64. Incluye todos los almacenes de datos persistentes y ambos JPEG de cada paciente en Base64. Las copias internas no se empaquetan recursivamente.

El modo cifrado usa AES‑256‑GCM de Web Crypto, un IV independiente de 12 bytes, salt aleatorio de 16 bytes y PBKDF2‑SHA‑256 con 600.000 iteraciones. El encabezado de formato se autentica como dato asociado. La etiqueta GCM viaja con el cifrado en `contents`. El SHA‑256 de una copia sin contraseña detecta corrupción accidental y carece de autenticación frente a modificaciones deliberadas.

La aplicación mantiene la base activa en el almacenamiento del navegador. La pérdida del dispositivo, el borrado de IndexedDB y la eliminación de la instalación pueden afectar también a las copias internas. Mantén una copia externa comprobada. La importación y exportación admiten archivos de hasta 160 MiB. La memoria disponible puede imponer límites inferiores según el dispositivo.
