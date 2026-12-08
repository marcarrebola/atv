import {savePatient, saveTasks, setTaskStatus, symbols, transitionAdmission, types} from './model.js';
import {processPhoto, savePhoto} from './photos.js';
import {datebar, patientCard, taskCard, taskStatus} from './agenda.js';
import {localDay, scheduleOrder, stamp} from './time.js';
import {area, button, card, describeError, dialog, empty, field, h, input, muted, select, values} from './ui.js';

export function patientsView(ctx) {
  const list = ctx.data.patients;
  const rows = active => list.filter(p => Boolean(p.activeAdmissionId) === active);
  const cards = active => rows(active).map(p => patientCard(ctx, p, ctx.data.tasks.filter(t => t.patientId === p.id && t.day === ctx.day).sort(scheduleOrder), !active));
  return [button('+ Nuevo paciente', () => patientForm(ctx), 'primary'),
    h('h2', {}, 'Ingresados'), rows(true).length ? cards(true) : empty('No hay pacientes ingresados.'),
    h('h2', {}, 'Altas hospitalarias'), rows(false).length ? cards(false) : empty('No hay pacientes dados de alta.')];
}

export function detailView(ctx, patient) {
  const admissions = ctx.data.admissions.filter(a => a.patientId === patient.id)
    .sort((a,b) => (b.enteredAt || '').localeCompare(a.enteredAt || ''));
  const tasks = ctx.data.tasks.filter(t => t.patientId === patient.id).sort(scheduleOrder);
  const diary = Object.keys(types).map(type => {
    const rows = tasks.filter(t => t.day === ctx.day && t.type === type);
    return [h('h2', {}, symbols[type] + ' ' + types[type]), rows.length ? rows.map(t => taskCard(ctx,t,false)) : muted('Sin tareas programadas.')];
  });
  return [card(h('div', {class:'row patient-detail'}, ctx.avatar(patient, true), h('div', {class:'grow'},
    h('h2', {}, patient.name), muted([patient.species, patient.box ? 'Box ' + patient.box : 'Sin box', patient.ref].filter(Boolean).join(' · ')),
    patient.notes && h('p', {}, patient.notes), muted('ID interno · ' + patient.id))),
    h('div', {class:'row wrap'}, button('Editar ficha y foto', () => patientForm(ctx, patient)),
      button(patient.activeAdmissionId ? 'Dar de alta' : 'Reingresar', () => admissionForm(ctx, patient), patient.activeAdmissionId ? 'danger' : ''))),
  patient.activeAdmissionId && button('+ Añadir tarea', () => taskForm(ctx), 'primary'), datebar(ctx), diary,
  h('h2', {}, 'Historial de ingresos'),
  admissions.map(a => {
    const occurrences = tasks.filter(t => t.admissionId === a.id);
    return h('details', {class:'card'}, h('summary', {}, a.enteredAt ? 'Ingreso · ' + stamp(a.enteredAt) : 'Ingreso importado · Fecha desconocida',
      a.dischargedDay ? ' · Alta ' + (a.dischargedAt ? stamp(a.dischargedAt) : a.dischargedDay) : ' · Activo'),
    occurrences.length ? occurrences.map(t => h('div', {class:'history-row'},
      h('strong', {}, t.day + ' · ' + (t.time || 'Sin hora') + ' · ' + taskStatus(t)),
      taskCard(ctx,t,false))) : muted('Este ingreso no tiene tareas.'));
  })];
}

function admissionForm(ctx, p) {
  const active = p.activeAdmissionId;
  dialog(active ? 'Dar de alta' : 'Reingresar paciente', [
    h('p', {}, p.name + ' · ' + (p.box ? 'Box ' + p.box : 'Sin box')),
    muted(active ? 'Se archivará el ingreso y se cancelarán las tareas futuras pendientes de este ingreso.' :
      'Se abrirá un nuevo ingreso con su propia planificación. El historial seguirá disponible.'),
    active && field('Motivo de cancelación de tareas', input('reason','Alta hospitalaria',{required:true}))
  ], async form => {
    await transitionAdmission(p.id, active, values(form).reason);
    await ctx.refresh(active ? 'Alta registrada.' : 'Nuevo ingreso registrado.');
  }, active ? 'Confirmar alta' : 'Confirmar reingreso');
}

export function patientForm(ctx, patient) {
  const picture = Boolean(patient && ctx.photo(patient.id));
  const status = h('p', {class:'sub', role:'status'});
  const gallery = input('gallery','',{type:'file',accept:'image/*,.heic,.heif'});
  const camera = input('camera','',{type:'file',accept:'image/*',capture:'environment'});
  for (const [file, other] of [[gallery,camera],[camera,gallery]]) {
    file.addEventListener('change', () => {
      if (!file.files[0]) return;
      other.value = '';
      status.textContent = 'Foto seleccionada. Se preparará al guardar.';
    });
  }
  const {form} = dialog(patient ? 'Editar paciente' : 'Nuevo paciente', [
    field('Nombre', input('name', patient?.name, {required:true,maxlength:120})),
    field('Especie', select('species',[['Perro','Perro'],['Gato','Gato']],patient?.species || 'Perro')),
    field('Box / jaula', input('box',patient?.box,{maxlength:80})),
    field('Identificador hospitalario (opcional)', input('ref',patient?.ref,{maxlength:120})),
    field('Observaciones', area('notes',patient?.notes)),
    h('fieldset', {}, h('legend', {}, 'Fotografía (opcional)'), picture && ctx.avatar(patient,true),
      field('Elegir desde la galería', gallery), field('Usar la cámara', camera),
      picture && field('Quitar foto actual',input('removePhoto','yes',{type:'checkbox'})), status)
  ], async form => {
    const id = await savePatient(values(form), patient?.id);
    const file = gallery.files[0] || camera.files[0];
    let result = 'Ficha guardada.';
    try {
      if (file) {
        status.textContent = 'Procesando fotografía…';
        const photo = await processPhoto(file);
        status.textContent = 'Guardando fotografía…';
        await savePhoto(id, photo);
        result = 'Ficha y fotografía guardadas.';
      } else if (values(form).removePhoto) {
        await savePhoto(id, null);
        result = 'Ficha guardada y fotografía eliminada.';
      }
    } catch (error) { result = 'Ficha guardada. ' + describeError(error) + ' Puedes volver a añadir la foto desde la ficha.'; }
    await ctx.refresh();
    ctx.openPatient(id, result);
  });
  form.querySelector('[name=name]').focus();
}

const taskLabels = {
  med:['Medicamento','Dosis prescrita'], food:['Tipo de alimento','Cantidad indicada'],
  walk:['Tipo de paseo','Duración prevista (opcional)'], task:['Nombre del control o tarea','Descripción']
};
export function taskForm(ctx, existing) {
  const active = ctx.data.patients.filter(p => p.activeAdmissionId);
  if (!active.length) { ctx.notify('Ingresa a un paciente antes de crear tareas.', true); return; }
  const subject = existing?.patientId || ctx.patientId || active[0].id;
  const patient = select('patientId', active.map(p => [p.id, p.name + (p.box ? ' · Box ' + p.box : '')]), subject, {required:true});
  if (existing) patient.disabled = true;
  const type = select('type',Object.entries(types),existing?.type || 'med');
  const dynamic = h('div');
  const times = h('div');
  const addTime = (time = '') => {
    const control = input('time',time,{type:'time','aria-label':'Hora programada',required:type.value !== 'task'});
    const row = h('div',{class:'time-row'},control);
    if (!existing) row.append(button('Quitar', () => {
      if (times.children.length > 1) row.remove();
      else control.value = '';
    }, null, {'aria-label':'Quitar hora programada'}));
    times.append(row);
    return control;
  };
  addTime(existing?.time);
  const medicationRows = ctx.data.medications.filter(m => m.active).sort((a,b) => a.name.localeCompare(b.name,'es'));
  function showFields() {
    const k = type.value, previous = k === existing?.type ? existing : {};
    for (const control of times.querySelectorAll('input')) control.required = k !== 'task';
    const [titleLabel, detailLabel] = taskLabels[k];
    let subjectFields = field(titleLabel,input('title',previous.title,{required:true}));
    if (k === 'med') {
      const current = medicationRows.find(m => m.name === previous.title);
      const old = previous.title && !current;
      const choice = select('medicationId',[], '', {required:true});
      const search = input('medSearch','',{type:'search',placeholder:'Buscar por nombre',autocomplete:'off'});
      const refill = () => {
        const selected = choice.value || current?.id || (old ? 'previous' : '');
        choice.replaceChildren(h('option',{value:''},'Seleccionar medicamento'),
          ...(old ? [h('option',{value:'previous'},previous.title + ' · Historial')] : []),
          ...medicationRows.filter(m => m.id === selected || m.name.toLocaleLowerCase('es').includes(search.value.trim().toLocaleLowerCase('es')))
            .map(m => h('option',{value:m.id},m.name)));
        choice.value = selected;
      };
      refill();
      search.oninput = refill;
      subjectFields = [field('Buscar medicamento',search), field(titleLabel,choice),
        !medicationRows.length && !old && muted('Añade los nombres de los medicamentos en Ajustes.')];
    }
    dynamic.replaceChildren(...[subjectFields, field(detailLabel,input('detail',previous.detail,{required:k === 'med',maxlength:4000})),
      k === 'med' && field('Vía de administración (opcional)',input('route',previous.route)),
      k === 'task' && field('Categoría (opcional)',input('category',previous.category))].flat().filter(Boolean));
  }
  type.onchange = showFields;
  showFields();
  const acceptDuplicate = input('acceptDuplicate','yes',{type:'checkbox'});
  const duplicateField = field('Confirmo que quiero conservar ambos registros',acceptDuplicate);
  duplicateField.hidden = true;
  const related = existing && ctx.data.tasks.filter(t => t.scheduleId === existing.scheduleId && t.status === 'pending').length > 1;
  dialog(existing ? 'Editar tarea' : 'Añadir tarea', [
    field('Paciente',patient), field('Tipo de tarea',type), dynamic,
    field('Fecha',input('day',existing?.day || ctx.day,{type:'date',required:true})),
    h('fieldset',{},h('legend',{},'Horarios del día'),times,
      !existing && button('+ Añadir otra hora',() => addTime().focus()),
      muted('Para un control sin horario, deja una sola hora vacía.')),
    field('Observaciones',area('notes',existing?.notes)), field('Indicaciones adicionales',area('instructions',existing?.instructions)),
    related && field('Aplicar edición',select('scope',[['single','Solo esta tarea'],['pending','Todas las tareas pendientes de esta planificación']],'single')),
    related && muted('Al editar el grupo, se aplica la fecha y el contenido a las tareas pendientes. Solo cambia la hora de la tarea abierta.'),
    duplicateField, existing && button('Cancelar tarea pendiente', () => cancelTask(ctx,existing), 'danger')
  ], async (form, showError) => {
    const fields = values(form);
    const scheduled = new FormData(form).getAll('time');
    fields.patientId = existing?.patientId || fields.patientId;
    if (fields.type === 'med') {
      fields.title = fields.medicationId === 'previous' ? existing.title : medicationRows.find(m => m.id === fields.medicationId)?.name || '';
    }
    try {
      await saveTasks(fields, scheduled, existing, fields.scope === 'pending', Boolean(fields.acceptDuplicate));
    } catch (error) {
      if (error.name !== 'DuplicateTask') throw error;
      duplicateField.hidden = false;
      showError(error.message);
      acceptDuplicate.focus();
      return false;
    }
    await ctx.refresh(existing ? 'Tarea actualizada.' : 'Tareas guardadas: ' + scheduled.length + '.');
  });
  const form = document.querySelector('#modal form');
  form.addEventListener('input', event => {
    if (event.target !== acceptDuplicate) {
      duplicateField.hidden = true;
      acceptDuplicate.checked = false;
    }
  });
}

function taskIdentity(ctx, t) {
  const p = ctx.patient(t.patientId);
  return card(h('h3', {}, p.name + ' · ' + (p.box ? 'Box ' + p.box : 'Sin box')),
    p.ref && muted(p.ref), h('p', {}, t.title), t.detail && h('p', {}, t.type === 'med' ? 'Dosis prescrita · ' : '', t.detail),
    muted(t.day + ' · ' + (t.time || 'Sin hora')));
}

function cancelTask(ctx, task) {
  dialog('Cancelar tarea pendiente', [taskIdentity(ctx,task), field('Motivo',input('reason','',{required:true}))],
    async form => {
      await setTaskStatus(task.id,task,'cancelled',values(form));
      await ctx.refresh('Tarea cancelada. El motivo se conserva en el historial.');
    }, 'Confirmar cancelación');
}

export function completionForm(ctx, task) {
  const correcting = task.status === 'done';
  dialog(correcting ? 'Corregir realización' : 'Registrar realización', [taskIdentity(ctx,task),
    correcting ? field('Motivo de la corrección',input('reason','',{required:true})) :
      [task.type === 'task' && field('Resultado observado (opcional)',input('result')),
        task.type === 'task' && field('Unidad (opcional)',input('unit')),
        field('Observaciones de realización (opcional)',area('executionNotes'))],
    field(correcting ? 'Confirmo la reapertura de esta tarea' : 'Confirmo la realización en el paciente indicado',
      input('confirmed','yes',{type:'checkbox',required:true}))
  ], async form => {
    await setTaskStatus(task.id,task,correcting ? 'pending' : 'done',values(form));
    await ctx.refresh(correcting ? 'Tarea reabierta. La corrección quedó registrada.' : 'Realización guardada.');
  }, correcting ? 'Reabrir tarea' : 'Confirmar realización');
}
