# Auditoría de ATV v1.4

Se revisaron el HTML, los estilos y todo el script del archivo original. La copia exacta se conserva en `legacy/`.

| Área | Comportamiento observado y decisión |
|---|---|
| Jornada | Vista por pacientes y por horas, navegación civil, contador y ficha con cuatro categorías. Las tareas sin hora se colocan al final. Se conserva ese orden y se añaden filtros, progreso y estado vencido explícito. |
| Pacientes | Nombre, especie, box, referencia hospitalaria única (se autogenera si falta), notas y foto. El alta solo establece `archived` y `dischargeDate`. Reingresar borra la fecha y puede volver a mostrar tareas previstas para el ingreso anterior. La nueva versión separa cada ingreso y registra cancelaciones. |
| Tareas | `task.patient` referencia `patient.id`. Las horas múltiples se guardan como filas independientes sin identificador de grupo. El tipo es `med`, `food`, `walk` o `task`. Se guardan título, detalle, día local, hora opcional en controles, notas, resultado y timestamp ISO de realización. Se permite editar y eliminar pendientes, confirmar realización y reabrir. Se conserva el historial de las correcciones y cancelaciones. |
| Catálogo | `meds` contiene nombres. La v1.4 admite edición global, importación de una columna y vista previa editable. La primera fila puede ser cabecera. La v2 conserva la importación y añade edición individual, búsqueda, exportación y desactivación. |
| Persistencia | `atv-v1` contiene un JSON con `patients`, `meds` y `tasks`. `atv-v1test` es un marcador temporal de prueba. Varios manejadores muestran cambios en memoria aunque falle la escritura. La restauración sustituye los datos y la validación permite IDs duplicados, fechas inválidas y estados inconsistentes. |
| Fotos e iOS | Primero crea un Data URL, después prueba una URL de objeto y genera JPEG de hasta 240 px. La conversión duplica memoria y el JSON completo se reescribe con Base64. HEIC depende del decodificador disponible. El archivo local abierto en un visor depende de sus permisos y su contexto de almacenamiento. Se pasa a HTTPS, Canvas asíncrono y Blob separado. |
| Formularios y eventos | La validación y el guardado son desiguales según el formulario. La tarjeta de paciente simula un botón sin manejar la activación por teclado. Se usan botones nativos, etiquetas asociadas y errores en el diálogo. |

El JSON no contiene episodios anteriores borrados ni una fecha de ingreso. Se importa un episodio inferido por paciente y una planificación por tarea, sin inventar relaciones de grupo, horas de alta ni reingresos. Se conserva el texto de resultado sin reinterpretarlo.
