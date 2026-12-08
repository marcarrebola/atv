const pad = value => String(value).padStart(2, '0');
export function localDay(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
export const localTime = (date = new Date()) => `${pad(date.getHours())}:${pad(date.getMinutes())}`;
export function moveDay(day, offset) {
  const date = new Date(day + 'T12:00');
  date.setDate(date.getDate() + offset);
  return localDay(date);
}
export const validDay = day => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day)
  && localDay(new Date(day + 'T12:00')) === day;
export const validTime = time => typeof time === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time);
export const stamp = at => at ? new Date(at).toLocaleString('es-ES', {dateStyle:'short', timeStyle:'short'}) : 'Sin fecha registrada';
export const scheduleOrder = (a, b) => a.day.localeCompare(b.day) || (a.time || '99:99').localeCompare(b.time || '99:99');
export function overdue(task, now = new Date()) {
  if (task.status !== 'pending') return false;
  const day = localDay(now);
  return task.day < day || (task.day === day && task.time && task.time < localTime(now));
}
