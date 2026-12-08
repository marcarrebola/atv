import {change, log, uid} from './database.js';
import {localDay, localTime, validDay, validTime} from './time.js';

export const types = {med: 'Medicación', food: 'Alimentación', walk: 'Paseo', task: 'Tarea / control'};
export const symbols = {med: '💊', food: '🥣', walk: '🦮', task: '📋'};
export const keyFor = name => name.trim().normalize('NFC').replace(/\s+/g, ' ').toLocaleLowerCase('es');
const revisionOf = row => row.revision || row.updatedAt;
export const clean = (value, limit = 4000) => {
  if (typeof value !== 'string' || value.length > limit) throw new Error('Hay un campo de texto inválido o demasiado largo.');
  return value.trim();
};

export async function savePatient(fields, id) {
  const name = clean(fields.name, 120);
  const ref = clean(fields.ref, 120);
  if (!name || !['Perro', 'Gato'].includes(fields.species)) throw new Error('Introduce un nombre y una especie.');
  return change(['patients', 'admissions'], async tx => {
    const previous = id ? await tx.get('patients', id) : null;
    if (id && !previous) throw new Error('El paciente ya no está disponible.');
    if (ref && (await tx.all('patients')).some(p => p.id !== id && p.ref && keyFor(p.ref) === keyFor(ref))) {
      throw new Error('Ya existe un paciente con ese identificador hospitalario.');
    }
    const at = new Date();
    const patient = {id: id || uid(), name, species: fields.species, ref, box: clean(fields.box, 80),
      notes: clean(fields.notes), activeAdmissionId: previous?.activeAdmissionId || (id ? null : uid())};
    await tx.put('patients', patient);
    if (!id) await tx.add('admissions', {id: patient.activeAdmissionId, patientId: patient.id, enteredAt: at.toISOString(),
      enteredDay: localDay(at), dischargedAt: null, dischargedDay: null});
    await log(tx, id ? 'Editar paciente' : 'Crear paciente', {patientId: patient.id});
    return patient.id;
  });
}

export function transitionAdmission(patientId, admissionId, reason = '') {
  const dischargeReason = clean(reason) || 'Alta hospitalaria';
  return change(['patients', 'admissions', 'tasks'], async tx => {
    const patient = await tx.get('patients', patientId);
    if (!patient || patient.activeAdmissionId !== admissionId) throw new Error('El ingreso cambió. Vuelve a abrir la ficha.');
    const now = new Date(), at = now.toISOString(), day = localDay(now);
    if (admissionId) {
      const admission = await tx.get('admissions', admissionId);
      await tx.put('admissions', {...admission, dischargedAt: at, dischargedDay: day});
      await tx.put('patients', {...patient, activeAdmissionId: null});
      for (const task of await tx.all('tasks', 'admissionId', admissionId)) {
        if (task.status !== 'pending' || task.day < day || (task.day === day && task.time && task.time < localTime(now))) continue;
        await tx.put('tasks', {...task, status:'cancelled', cancelledAt:at, updatedAt:at, revision:uid(), reason:dischargeReason});
        await log(tx, 'Cancelar por alta', {taskId:task.id,reason:dischargeReason});
      }
      await log(tx, 'Alta hospitalaria', {patientId,admissionId,reason:dischargeReason});
      return;
    }
    const newId = uid();
    await tx.add('admissions', {id: newId, patientId, enteredAt: at, enteredDay: day, dischargedAt: null, dischargedDay: null});
    await tx.put('patients', {...patient, activeAdmissionId: newId});
    await log(tx, 'Reingresar paciente', {patientId, admissionId: newId});
  });
}

function matches(a, b) {
  return a.patientId === b.patientId && a.day === b.day && a.time === b.time && a.type === b.type
    && keyFor(a.title) === keyFor(b.title) && a.status !== 'cancelled';
}
export function saveTasks(fields, times, existing, editPending, acceptDuplicates) {
  const {type, day} = fields;
  const values = {type, title: clean(fields.title, 160), day};
  for (const name of ['detail', 'notes', 'instructions', 'route', 'category']) values[name] = clean(fields[name] || '');
  if (!Object.hasOwn(types, type) || !values.title || !validDay(day) || (type === 'med' && !values.detail)) {
    throw new Error('Completa el título, la fecha y la dosis prescrita cuando corresponda.');
  }
  if (!times.length || times.some(time => !(validTime(time) || (type === 'task' && times.length === 1 && time === '')))) {
    throw new Error('Completa todas las horas. Un control puede tener una única hora en blanco.');
  }
  if (new Set(times).size !== times.length) throw new Error('Elimina los horarios repetidos.');
  return change(['patients', 'admissions', 'medications', 'schedules', 'tasks'], async tx => {
    const selected = existing ? await tx.get('tasks', existing.id) : null;
    if (existing && (!selected || selected.status !== 'pending' || revisionOf(selected) !== revisionOf(existing))) {
      throw new Error('La tarea cambió. Cierra el formulario y vuelve a abrirla.');
    }
    const patient = await tx.get('patients', fields.patientId);
    if (!patient?.activeAdmissionId || (selected && patient.activeAdmissionId !== selected.admissionId)) {
      throw new Error('Selecciona un ingreso activo. Las tareas de ingresos cerrados se consultan en el historial.');
    }
    const medicine = fields.medicationId ? await tx.get('medications', fields.medicationId) : null;
    if (type === 'med' && !medicine?.active && !(selected?.type === 'med' && selected.title === values.title)) {
      throw new Error('Selecciona un medicamento activo del catálogo.');
    }
    if (type === 'med' && medicine?.active) values.title = medicine.name;
    const admission = await tx.get('admissions', patient.activeAdmissionId);
    if (!admission || (admission.enteredDay && day < admission.enteredDay)) {
      throw new Error('La fecha es anterior al ingreso activo.');
    }
    const scheduleId = selected?.scheduleId || uid();
    const at = new Date().toISOString();
    let rows;
    if (selected) {
      const siblings = editPending ? await tx.all('tasks', 'scheduleId', scheduleId) : [selected];
      rows = siblings.filter(t => t.status === 'pending').map(t => ({...t, ...values,
        time: t.id === selected.id ? times[0] : t.time, updatedAt: at, revision: uid()}));
    } else {
      rows = times.map(time => ({...values, time, id: uid(), patientId: patient.id, admissionId: patient.activeAdmissionId,
        scheduleId, status: 'pending', completedAt: null, result: '', unit: '', executionNotes: '', updatedAt: at, revision: uid()}));
    }
    const candidates = new Map((await Promise.all([...new Set(rows.map(t => t.day))].map(d => tx.all('tasks', 'day', d))))
      .flat().filter(t => !rows.some(row => row.id === t.id)).map(t => [t.id, t]));
    const possibleDuplicate = rows.some((t, i) => [...candidates.values(), ...rows.slice(0, i)].some(other => matches(t, other)));
    if (possibleDuplicate && !acceptDuplicates) {
      const error = new Error('Ya hay una tarea similar para el mismo paciente, día y hora. Revisa antes de guardar.');
      error.name = 'DuplicateTask';
      throw error;
    }
    if (!selected) await tx.add('schedules', {id: scheduleId, patientId: patient.id, admissionId: patient.activeAdmissionId,
      createdAt: at, original: {...values, times: [...times]}});
    for (const task of rows) {
      const before = selected ? await tx.get('tasks', task.id) : null;
      await tx.put('tasks', task);
      await log(tx, before ? 'Editar tarea' : 'Crear tarea', {taskId: task.id, scheduleId,
        ...(before ? {before: {day: before.day, time: before.time, detail: before.detail},
          after: {day: task.day, time: task.time, detail: task.detail}} : {})});
    }
  });
}

export function setTaskStatus(id, expected, next, fields = {}) {
  return change(['tasks', 'admissions'], async tx => {
    const task = await tx.get('tasks', id);
    if (!task || revisionOf(task) !== revisionOf(expected) || task.status !== expected.status) throw new Error('La tarea cambió. Actualiza la vista.');
    if (!((task.status === 'pending' && ['done', 'cancelled'].includes(next)) ||
      (task.status === 'done' && next === 'pending'))) throw new Error('El cambio de estado no está disponible.');
    const at = new Date().toISOString();
    const changes = {status: next, updatedAt: at, revision: uid()};
    if (next === 'done') {
      changes.completedAt = at;
      for (const name of ['result', 'unit', 'executionNotes']) changes[name] = clean(fields[name] || '');
    } else if (next === 'pending') {
      changes.completedAt = null;
      changes.result = changes.unit = changes.executionNotes = '';
    } else {
      changes.cancelledAt = at;
      changes.reason = clean(fields.reason || 'Cancelación manual');
    }
    await tx.put('tasks', {...task, ...changes});
    await log(tx, {done: 'Realizar tarea', pending: 'Corregir realización', cancelled: 'Cancelar tarea'}[next], {
      taskId: id, before: {status: task.status, completedAt: task.completedAt, result: task.result,
        unit: task.unit, executionNotes: task.executionNotes}, after: changes, correction: clean(fields.reason || '')
    });
  });
}
