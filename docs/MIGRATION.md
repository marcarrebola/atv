# Migrar datos de ATV v1.4

## Desde el HTML local

1. Abre `ATV_v1_4.html` en el navegador, ubicación y dispositivo donde ya aparezcan los datos. Desde **Ajustes → Copias de seguridad**, pulsa **Exportar copia JSON**.
2. Guarda el archivo `ATV-copia-AAAA-MM-DD.json` en una ubicación privada accesible desde el dispositivo de destino.
3. Abre la instalación de ATV 2.0 que vas a usar. Ve a **Ajustes → Copias de seguridad → Importar copia de ATV o JSON v1.4** y selecciona el archivo.
4. Revisa el resumen y las posibles fotos ilegibles. Confirma la importación y contrasta una ficha con foto, un alta, una tarea realizada y el catálogo con el original.
5. Exporta una copia cifrada de ATV 2.0 tras comprobar los datos. Conserva el JSON y el original hasta verificar la importación.

## Si ambas versiones comparten almacenamiento

Cuando ATV 2.0 puede leer la clave `atv-v1` del mismo origen, Ajustes muestra **Revisar datos v1.4 detectados**. La conversión es la misma que al seleccionar un JSON. ATV conserva la clave y su contenido. El visor de un archivo local, Safari y la instalación de pantalla de inicio pueden tener contextos de almacenamiento distintos. Si los datos se ven en otro contexto, usa un JSON exportado allí.

## Conversión y límites

- La versión 1.4 enlazaba cada tarea por `task.patient → patient.id`. Se conservan ambos IDs. La v1.4 no guardaba el grupo de horas ni el historial de reingresos. Se crea una planificación independiente por tarea y un ingreso inferido por paciente. Solo se toma la fecha de alta almacenada, cuando exista.
- Se conservan el estado de realización y su timestamp, la dosis textual, las notas y el resultado en texto libre. Los pendientes en o después de la fecha de un alta antigua quedan archivados con motivo.
- Se decodifican las fotos JPEG de la copia y se generan Blobs. Si una foto falla, se importa la ficha y se informa de la foto omitida. Una relación rota, IDs duplicados o campos esenciales inválidos detienen la importación antes de escribir.
- Una huella del archivo evita reimportar la misma copia. Para una copia antigua distinta, los pacientes con IDs que ya existen y los registros correspondientes se omiten, preservando los cambios hechos en ATV 2.0. El catálogo añade únicamente nombres nuevos.
