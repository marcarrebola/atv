# Base de datos local

Nombre estable `ATV_Agenda_Veterinaria_DB`. Versión de esquema 1. Todos los almacenes usan `id` como clave primaria.

| Almacén | Registro | Índices |
|---|---|---|
| patients | Identidad, especie, referencia opcional, box, notas y puntero al ingreso activo | Clave primaria |
| admissions | Paciente, fecha civil e instante de ingreso y alta. Los instantes desconocidos se guardan como nulos | patientId |
| medications | Nombre, clave normalizada y estado activo | key único |
| schedules | Paciente, ingreso, instante de creación y valores originales con sus horarios | admissionId |
| tasks | Paciente, ingreso, planificación, fecha, hora, contenido de esa ocurrencia, resultado, estado e instante real | day, patientId, admissionId, scheduleId |
| photos | ID del paciente, JPEG principal y miniatura como Blob. Si el motor rechaza Blob/File, se guardan los mismos JPEG como ArrayBuffer | Clave primaria |
| settings | Intervalo y hora del aviso de copia | Clave primaria |
| auditLog | Operación, instante, referencias y cambios relevantes | Clave primaria |
| backupSnapshots | Capturas internas del estado de los demás almacenes | Clave primaria |
| metadata | Último cambio, última exportación confirmada y huellas de migración | Clave primaria |

Una planificación tiene una o varias ocurrencias. Cada ocurrencia copia el nombre prescrito, título, detalle e indicaciones para conservarlos aunque cambie el catálogo. Las ediciones en grupo actúan sobre las ocurrencias pendientes. El alta cierra el ingreso, conserva la ficha y marca las tareas futuras pendientes como canceladas con motivo. Los estados de realización tienen su propia transacción y una corrección registrada.

La capa de datos confirma las escrituras con `transaction.oncomplete`. Las transacciones de restauración y migración incluyen la captura previa. La versión de la base se cambia mediante `onupgradeneeded` con migraciones incrementales. Si otra ventana bloquea una actualización de esquema, ATV solicita cerrar las otras ventanas. Ante un cambio de versión, la conexión anterior se cierra.

El registro local está sujeto a las copias y restauraciones. Permite consultar operaciones y detalles registrados sin autenticar a un profesional.
