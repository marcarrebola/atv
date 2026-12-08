import {button, card, empty, field, h, input, muted, select} from './ui.js';
import {types, symbols} from './model.js';
import {localDay, moveDay, overdue, scheduleOrder, stamp, validDay} from './time.js';

export const taskStatus = task => ({done:'Realizada', cancelled:'Cancelada', pending:overdue(task) ? 'Vencida' : 'Pendiente'})[task.status];
export function taskCard(ctx, task, showPatient = true) {
  const p = ctx.patient(task.patientId);
  return h('article', {class:`card task-card ${task.type} ${task.status === 'done' ? 'done' : ''} ${overdue(task) ? 'late' : ''}`},
    h('div', {class:'row task-body'}, h('div', {class:'time'}, task.time || 'Sin hora'),
      h('div', {class:'grow'},
        h('small', {}, symbols[task.type], ' ', types[task.type], task.category && ' · ' + task.category),
        h('h3', {}, task.title),
        showPatient && button(`${p.name} · ${p.box ? 'Box ' + p.box : 'Sin box'}`, () => ctx.openPatient(p.id), 'text-button'),
        task.detail && h('p', {class:'detail'}, task.type === 'med' ? 'Dosis prescrita · ' : '', task.detail),
        task.route && muted('Vía · ' + task.route),
        task.notes && muted(task.notes),
        task.instructions && muted('Indicaciones · ' + task.instructions),
        task.status === 'done' && muted('Realización · ' + stamp(task.completedAt)),
        (task.result || task.unit) && muted('Resultado · ' + [task.result, task.unit].filter(Boolean).join(' ')),
        task.executionNotes && muted(task.executionNotes),
        task.reason && task.status === 'cancelled' && muted('Motivo · ' + task.reason)),
      showPatient && ctx.avatar(p)),
    h('div', {class:'row between task-actions'},
      h('span', {class:`tag state-${taskStatus(task).toLowerCase()}`}, taskStatus(task)),
      h('div', {class:'row actions-inline'},
        task.status === 'pending' && ctx.patient(task.patientId)?.activeAdmissionId === task.admissionId &&
          button('Editar', () => ctx.editTask(task), 'plain'),
        task.status !== 'cancelled' && button(task.status === 'done' ? 'Corregir' : 'Registrar',
          () => ctx.complete(task)))));
}

export function datebar(ctx) {
  return h('div', {class:'date'},
    button('‹', () => ctx.setDay(moveDay(ctx.day, -1)), null, {'aria-label':'Día anterior'}),
    input('day', ctx.day, {type:'date','aria-label':'Fecha de agenda',
      onchange:event => ctx.setDay(validDay(event.target.value) ? event.target.value : localDay())}),
    button('›', () => ctx.setDay(moveDay(ctx.day, 1)), null, {'aria-label':'Día siguiente'}),
    button('Hoy', () => ctx.setDay(localDay())));
}

export function patientCard(ctx, patient, scheduled, archived = false) {
  const pending = scheduled.filter(t => t.status === 'pending');
  const done = scheduled.filter(t => t.status === 'done').length;
  const rest = pending.filter(t => !overdue(t));
  const next = rest[0] || pending[0];
  return button([
    ctx.avatar(patient),
    h('span', {class:'grow'}, h('strong', {class:'patient-name'}, patient.name),
      h('small', {}, [patient.species, patient.box && 'Box ' + patient.box, patient.ref].filter(Boolean).join(' · ')),
      h('span', {class:'sub patient-next'}, next ? `${next.time || 'Sin hora'} · ${next.title}`
        : done ? 'Tareas de la jornada realizadas' : 'Sin tareas para este día'),
      scheduled.length && done + pending.length > 0
        ? h('span', {class:'row sub progress-line'}, h('progress', {max:done + pending.length, value:done, 'aria-label':'Progreso diario'}), `${done}/${done + pending.length}`)
        : null),
    h('span', {class:'tag'}, archived ? 'Alta' : pending.length + ' pend.')
  ], () => ctx.openPatient(patient.id), 'card row patient-card');
}

function activeFor(admissions, day) {
  return new Set(admissions.filter(a => (!a.enteredDay || a.enteredDay <= day) && (!a.dischargedDay || a.dischargedDay >= day)).map(a => a.patientId));
}

export function agendaView(ctx, byHour) {
  const {data, day, filters} = ctx;
  const admitted = activeFor(data.admissions, day);
  const tasks = data.tasks.filter(t => t.day === day).sort(scheduleOrder);
  const pending = tasks.filter(t => t.status === 'pending');
  const soon = pending.find(t => !overdue(t) && t.time);
  const active = day === localDay() ? data.patients.filter(p => p.activeAdmissionId) : data.patients.filter(p => admitted.has(p.id));
  const stats = [[active.length,'Ingresados'],[pending.length,'Pendientes'],[tasks.filter(t => t.status === 'done').length,'Realizadas']];
  const head = [datebar(ctx), h('div', {class:'summary'}, stats.map(([n, label]) => card(h('div', {class:'num'}, n), h('small', {}, label)))),
    h('div', {class:'row wrap agenda-status'}, h('span', {class:'tag state-vencida'}, pending.filter(t => overdue(t)).length + ' vencidas'),
      soon && h('span', {class:'sub'}, 'Próxima · ' + soon.time + ' · ' + ctx.patient(soon.patientId).name + ' · ' + soon.title))];
  if (!byHour) return [head, h('div', {class:'row between'}, h('h2', {}, 'Pacientes ingresados'), button('+ Paciente', () => ctx.editPatient())),
    active.length ? active.map(p => patientCard(ctx, p, tasks.filter(t => t.patientId === p.id))) : empty('No hay pacientes ingresados para esta fecha.')];
  const filter = (name, label, options) => field(label, select(name, [['','Todos'], ...options], filters[name],
    {onchange:event => ctx.setFilter(name, event.target.value)}));
  const rows = tasks.filter(t => (!filters.type || t.type === filters.type) && (!filters.patientId || t.patientId === filters.patientId)
    && (!filters.status || (filters.status === 'late' ? overdue(t) : t.status === filters.status)));
  return [head, button('+ Añadir tarea', () => ctx.editTask(), 'primary'),
    h('div', {class:'filter-grid'}, filter('type','Tipo',Object.entries(types)),
      filter('status','Estado',[['pending','Pendientes'],['done','Realizadas'],['late','Vencidas'],['cancelled','Canceladas']]),
      filter('patientId','Paciente',data.patients.map(p => [p.id, p.name]))),
    h('h2', {}, 'Plan del día'), rows.length ? rows.map(t => taskCard(ctx,t)) : empty('No hay tareas para estos filtros.')];
}
