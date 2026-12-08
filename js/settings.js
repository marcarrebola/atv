import {change, listSnapshots, log, readSnapshot, transaction} from './database.js';
import {decodeBackup, exportBackup, inspectContainer, MAX_BACKUP, restoreBackup} from './backup.js';
import {discoverLegacy, migrateLegacy, prepareLegacy} from './migrations.js';
import {exportCatalog, importCatalog, previewCatalog, saveMedication} from './medications.js';
import {localTime, stamp, validTime} from './time.js';
import {area, button, card, describeError, dialog, download, empty, field, h, input, muted, values} from './ui.js';

const MiB = value => typeof value === 'number' ? (value / 1048576).toLocaleString('es-ES',{maximumFractionDigits:2}) + ' MiB' : 'No disponible';
const metadata = (ctx, id) => ctx.data.metadata.find(r => r.id === id);
export const preferences = ctx => ctx.data.settings.find(r => r.id === 'preferences') ?? {days:1,end:'19:00'};

export function backupDue(ctx) {
  const {days,end} = preferences(ctx);
  const changed = metadata(ctx, 'changed')?.at;
  const latest = metadata(ctx, 'external-backup');
  const age = latest ? Date.now() - new Date(latest.at) : Infinity;
  return Boolean(changed && (!latest?.changedAt || changed > latest.changedAt) && age >= days * 86400000 && localTime() >= end);
}

function medicineDialog(ctx,row) {
  dialog(row ? 'Editar medicamento' : 'Añadir medicamento', [
    field('Nombre',input('name',row?.name,{required:true})),
    row && field('Disponible en nuevas planificaciones',input('active','yes',{type:'checkbox',checked:row.active}))
  ], async form => {
    const data = values(form);
    await saveMedication(data.name,row?.id,row ? Boolean(data.active) : true);
    await ctx.refresh('Catálogo actualizado.');
  });
}

function catalogView(ctx) {
  const rows = [...ctx.data.medications].sort((a,b) => a.name.localeCompare(b.name,'es'));
  const list = h('div', {class:'catalog-list'});
  const search = input('search', '', {type:'search',placeholder:'Buscar por nombre',autocomplete:'off'});
  const paint = () => {
    const q = search.value.trim().toLocaleLowerCase('es');
    const matched = rows.filter(r => r.name.toLocaleLowerCase('es').includes(q));
    list.replaceChildren(...(matched.length ? matched.map(row => h('div', {class:'row between catalog-row'},
      h('span',{class:'grow'},row.name, !row.active && h('small',{},' · Desactivado')),
      button('Editar',() => medicineDialog(ctx,row),'plain'))) : [empty(q ? 'Sin coincidencias.' : 'El catálogo está vacío.')]));
  };
  search.oninput = paint;
  paint();
  const picker = input('catalogFile','',{type:'file',accept:'.csv,.txt,text/csv,text/plain'});
  const offerImport = (text,csv) => {
    const {names,duplicate,invalid,rejected} = previewCatalog(text,csv,rows);
    dialog('Revisar catálogo', [h('p',{},`${names.length} nuevos · ${duplicate} duplicados · ${invalid} incorrectos`),
      rejected.length && muted('Registros incorrectos · ' + rejected.slice(0,30).join(', ')),
      h('ul',{class:'preview-list'},names.map(name => h('li',{},name)))], names.length ? async () => {
      const total = await importCatalog(names);
      await ctx.refresh(`${total} medicamentos añadidos.`);
    } : null,'Confirmar importación');
  };
  picker.onchange = async () => {
    const file = picker.files[0];
    picker.value = '';
    if (!file) return;
    try {
      if (file.size > 2 * 1024 * 1024 || !/\.(csv|txt)$/i.test(file.name)) throw new Error('Selecciona un CSV o TXT UTF-8 de hasta 2 MB.');
      offerImport(await file.text(),/\.csv$/i.test(file.name));
    } catch (error) { ctx.notify(describeError(error),true); }
  };
  return card(h('h2',{},'Catálogo de medicamentos'), muted('Nombres oficiales del hospital.'),
    field('Buscar medicamento',search), list,
    h('div',{class:'row wrap'},button('+ Medicamento',() => medicineDialog(ctx)),
      button('Pegar lista',() => dialog('Pegar nombres',field('Un medicamento por línea',area('names')),
        form => offerImport(values(form).names,false),'Revisar lista')),
      button('Exportar CSV',() => download(new File([exportCatalog(rows)],'ATV-medicamentos.csv',{type:'text/csv;charset=utf-8'})))),
    field('Importar CSV o TXT',picker), muted('UTF-8. Una columna de nombres o una cabecera que identifique la columna de medicamento.'));
}

function exportDialog(ctx) {
  const encrypt = input('encrypt','yes',{type:'checkbox',checked:true});
  const password = input('password','',{type:'password',minlength:10,maxlength:512,required:true,autocomplete:'new-password'});
  const confirm = input('confirm','',{type:'password',minlength:10,maxlength:512,required:true,autocomplete:'new-password'});
  const passwords = h('div',{},field('Contraseña (mínimo 10 caracteres)',password),field('Repite la contraseña',confirm),
    muted('La contraseña es imprescindible para recuperar la copia. La base de datos activa permanece en el almacenamiento local de ATV.'));
  encrypt.onchange = () => {
    passwords.hidden = !encrypt.checked;
    password.required = confirm.required = encrypt.checked;
  };
  dialog('Exportar copia completa',[field('Cifrar la copia',encrypt),passwords], async form => {
    if (encrypt.checked && password.value !== confirm.value) throw new Error('Las contraseñas deben coincidir.');
    const {file,changedAt} = await exportBackup(encrypt.checked ? password.value : '');
    const shareData = {files:[file]};
    const markSaved = async () => {
      await transaction(['metadata'],'readwrite',tx =>
        tx.put('metadata',{id:'external-backup',at:new Date().toISOString(),changedAt}));
      await ctx.refresh('Copia externa anotada.');
    };
    const actions = [button('Descargar archivo',() => download(file),'primary')];
    if (navigator.canShare?.(shareData)) actions.push(button('Compartir o guardar en Archivos',async () => {
      try { await navigator.share(shareData); }
      catch (error) { if (error.name !== 'AbortError') ctx.notify(describeError(error),true); }
    }));
    dialog('Copia preparada',[muted(file.name),...actions,
      field('Confirmo que he guardado el archivo en un lugar seguro',input('saved','yes',{type:'checkbox',required:true}))],
    markSaved,'Registrar copia guardada');
  },'Preparar archivo');
}

function summary(data) {
  return h('ul',{},[['patients','pacientes'],['admissions','ingresos'],['tasks','tareas'],
    ['medications','medicamentos'],['photos','fotografías']].map(([key,label]) => h('li',{},data[key].length + ' ' + label)));
}

function confirmRestore(ctx,data,source) {
  dialog('Confirmar restauración',[summary(data),
    h('p',{class:'warning'},'Esta copia sustituirá los datos activos de este dispositivo. ATV creará una copia interna previa.'),
    field('Confirmo el reemplazo de los datos activos',input('replace','yes',{type:'checkbox',required:true}))],async () => {
    await restoreBackup(data,source);
    await ctx.refresh('Copia restaurada.');
  },'Restaurar datos');
}

async function offerMigration(ctx,raw) {
  const prepared = await prepareLegacy(JSON.parse(raw));
  dialog('Revisar migración de ATV v1.4', [
    summary(prepared.data),
    muted('Se añadirán los pacientes nuevos y sus registros. Los pacientes que ya existan conservarán su historial actual.'),
    prepared.issues.length && h('ul',{class:'preview-list'},prepared.issues.map(issue => h('li',{},issue)))
  ], async () => {
    const {counts,existingPatients,duplicate} = await migrateLegacy(prepared);
    await ctx.refresh(duplicate ? 'Esta copia ya se había importado.' :
      `Importación guardada. ${counts.patients} pacientes, ${counts.tasks} tareas, ${counts.photos} fotos y ${counts.medications} medicamentos añadidos. ${existingPatients} pacientes existentes omitidos.`);
  },'Importar datos antiguos');
}

async function importFile(ctx,file) {
  if (file.size > MAX_BACKUP) throw new Error('El archivo supera el límite de importación de 160 MB.');
  const raw = await file.text(), container = JSON.parse(raw);
  if (Array.isArray(container?.patients)) return offerMigration(ctx,raw);
  if (inspectContainer(container)) {
    dialog('Abrir copia cifrada',[field('Contraseña',input('password','',{type:'password',required:true,autocomplete:'current-password',maxlength:512}))],
      async form => confirmRestore(ctx,await decodeBackup(container,values(form).password),'Archivo cifrado'),'Validar copia');
    return;
  }
  confirmRestore(ctx,await decodeBackup(container),'Archivo externo');
}

function backupsView(ctx) {
  const file = input('backupFile','',{type:'file',accept:'.atvbackup,.json,application/json,application/octet-stream'});
  file.onchange = async () => {
    const selected = file.files[0];
    file.value = '';
    if (selected) try { await importFile(ctx,selected); } catch (error) {ctx.notify(describeError(error),true);}
  };
  const legacy = discoverLegacy();
  return card(h('h2',{},'Copias de seguridad'),
    button('Exportar copia completa',() => exportDialog(ctx),'primary'),
    field('Importar copia de ATV o JSON v1.4',file),
    legacy.raw && button('Revisar datos v1.4 detectados',async () => {
      try { await offerMigration(ctx,legacy.raw); } catch (error) { ctx.notify(describeError(error),true); }
    }),
    !legacy.readable && muted('El navegador restringe la lectura de LocalStorage. Usa un archivo exportado de la versión antigua.'),
    muted('Las copias internas solo se conservan mientras siga disponible el almacenamiento de ATV.'),
    button('Ver copias internas',async () => {
      try {
        const snapshots = await listSnapshots();
        dialog('Copias internas',snapshots.length ? snapshots.map(s => button(stamp(s.at) + ' · ' + s.reason,async () => {
          try {
            const row = await readSnapshot(s.id);
            if (!row) throw new Error('Esta copia interna ya no está disponible.');
            confirmRestore(ctx,row.data,'Copia interna ' + s.at);
          } catch (error) { ctx.notify(describeError(error),true); }
        },'snapshot-button')) : empty('Aún no hay copias internas.'));
      } catch (error) { ctx.notify(describeError(error),true); }
    }));
}

function storageView(ctx) {
  const status = h('dl',{class:'storage-grid'});
  const request = button('Solicitar almacenamiento persistente',async () => {
    try {
      const granted = await navigator.storage.persist();
      await paint();
      ctx.notify(granted ? 'Almacenamiento persistente concedido.' : 'El navegador no ha concedido almacenamiento persistente.');
    } catch { ctx.notify('El navegador no pudo tramitar la solicitud de persistencia.',true); }
  },null,{disabled:!navigator.storage?.persist});
  async function paint() {
    const checked = await Promise.allSettled([navigator.storage?.persisted?.(), navigator.storage?.estimate?.()]);
    const persisted = checked[0].value;
    const estimate = checked[1].value;
    const rows = [
      ['IndexedDB',ctx.dbError ? ctx.dbError : 'Disponible · lectura verificada'],
      ['Solicitud de persistencia', navigator.storage?.persist ? 'Disponible' : 'No disponible'],
      ['Persistencia concedida', persisted === true ? 'Sí' : persisted === false ? 'No' : 'Sin verificar'],
      ['Espacio utilizado en el origen',MiB(estimate?.usage)],['Cuota estimada del origen',MiB(estimate?.quota)],
      ['Espacio estimado restante',MiB(estimate?.quota == null || estimate?.usage == null ? undefined : estimate.quota - estimate.usage)],
      ['Pacientes',ctx.data.patients.length],['Fotografías',ctx.data.photos.length],
      ['Fotos en formato de compatibilidad',ctx.data.photos.filter(row => row.image instanceof ArrayBuffer).length],
      ['Medicamentos',ctx.data.medications.length],['Tareas',ctx.data.tasks.length],
      ['Última copia externa confirmada',metadata(ctx,'external-backup') ? stamp(metadata(ctx,'external-backup').at) : 'Sin registro'],
      ['Arranque sin conexión',ctx.offline], ['Versión','2.0.1']
    ];
    status.replaceChildren(...rows.flatMap(([label,value]) => [h('dt',{},label),h('dd',{},value)]));
  }
  void paint();
  return card(h('h2',{},'Almacenamiento y seguridad'),status,request,
    h('p',{class:'warning'},'El dispositivo puede perder datos al borrar el almacenamiento de ATV, eliminar la app o cambiar de dispositivo. Conserva una copia externa.'));
}

export function settingsView(ctx) {
  const {days,end} = preferences(ctx);
  return [catalogView(ctx),backupsView(ctx),storageView(ctx),card(h('h2',{},'Recordatorio de copia'),
    muted('El aviso se muestra al final de la jornada si hay cambios y la última copia confirmada supera el intervalo.'),
    button('Configurar recordatorio',() => dialog('Recordatorio de copia',[
      field('Intervalo en días',input('days',days,{type:'number',min:1,max:365,required:true})),
      field('Fin de jornada',input('end',end,{type:'time',required:true}))
    ],async form => {
      const next = values(form);
      if (!validTime(next.end)) throw new Error('Introduce una hora válida.');
      await change(['settings'],async tx => {
        await tx.put('settings',{id:'preferences',days:Number(next.days),end:next.end});
        await log(tx,'Cambiar recordatorio');
      });
      await ctx.refresh('Recordatorio guardado.');
    }))),
  card(h('h2',{},'Cambios recientes'),ctx.data.auditLog.length
    ? h('ul',{class:'preview-list'},[...ctx.data.auditLog].sort((a,b) => b.at.localeCompare(a.at)).slice(0,30)
      .map(row => h('li',{}, stamp(row.at) + ' · ' + row.action,
        row.details?.correction && muted('Motivo · ' + row.details.correction),
        row.details?.before && row.details?.after && row.action === 'Editar tarea' && muted(
          [row.details.before.day,row.details.before.time,row.details.before.detail].filter(Boolean).join(' · ') + ' → ' +
          [row.details.after.day,row.details.after.time,row.details.after.detail].filter(Boolean).join(' · ')))))
    : muted('Todavía no hay cambios registrados.'),
  muted('Registro local editable mediante la restauración de copias. ATV acompaña al registro clínico oficial del hospital.'))];
}
