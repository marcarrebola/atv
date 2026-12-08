import {openDB, periodicSnapshot, readData, writes} from './database.js';
import {agendaView} from './agenda.js';
import {completionForm, detailView, patientForm, patientsView, taskForm} from './clinical-ui.js';
import {backupDue, settingsView} from './settings.js';
import {startPWA} from './pwa.js';
import {photoBlob} from './photos.js';
import {localDay} from './time.js';
import {button, byId, describeError, h, message} from './ui.js';

const viewStores = ['patients','admissions','medications','tasks','photos','settings','auditLog','metadata'];
const heading = {today:'Mi jornada',hours:'Agenda por horas',patients:'Pacientes',settings:'Ajustes'};
const urls = new Set();
let screen = 'today', today = localDay(), followsToday = true, loaded = false, generation = 0;
const context = {
  day:today, patientId:null, filters:{type:'',status:'',patientId:''},
  dbError:'', offline:'Comprobando disponibilidad',
  patient:id => context.data.patients.find(p => p.id === id),
  photo:id => context.data.photos.find(p => p.id === id),
  notify:message,
  openPatient(id,text) {
    screen = 'detail';
    context.patientId = id;
    render();
    window.scrollTo(0,0);
    if (text) message(text);
  },
  async refresh(text) {
    const request = ++generation;
    try {
      const data = await readData(viewStores);
      if (request === generation) {
        context.data = data;
        if (screen === 'detail' && !context.patient(context.patientId)) screen = 'patients';
        render();
      }
      if (text) message(text);
    } catch (error) {
      message((text ? text + ' ' : '') + 'No se pudo actualizar la vista. ' + describeError(error),true);
    }
  },
  setDay(day) {
    followsToday = day === localDay();
    context.day = day;
    render();
    byId('content').querySelector('[name=day]')?.focus();
  },
  setFilter(key,value) {
    context.filters[key] = value;
    render();
    byId('content').querySelector('[name=' + key + ']')?.focus();
  },
  avatar(patient, large = false) {
    const photo = context.photo(patient.id);
    if (!photo) return h('span',{class:'patientIcon','aria-hidden':'true'},patient.species === 'Perro' ? '🐶' : '🐱');
    const url = URL.createObjectURL(photoBlob(large ? photo.image : photo.thumbnail));
    urls.add(url);
    return h('span',{class:large ? 'patientIcon large-avatar' : 'patientIcon'},
      h('img',{src:url,alt:'Foto de ' + patient.name,loading:large ? 'eager' : 'lazy'}));
  },
  editTask:task => taskForm(context,task),
  complete:task => completionForm(context,task),
  editPatient:patient => patientForm(context,patient)
};

function render() {
  if (!loaded) return;
  for (const url of urls) URL.revokeObjectURL(url);
  urls.clear();
  const patient = screen === 'detail' ? context.patient(context.patientId) : null;
  byId('heading').textContent = patient?.name || heading[screen];
  byId('back').hidden = !patient;
  for (const nav of byId('nav').querySelectorAll('button')) {
    const active = nav.dataset.page === (patient ? 'patients' : screen);
    nav.classList.toggle('active',active);
    if (active) nav.setAttribute('aria-current','page');
    else nav.removeAttribute('aria-current');
  }
  const content = byId('content');
  const reminder = backupDue(context) && screen !== 'settings' ? h('div',{class:'reminder row between'},
    h('span',{},'Hay cambios pendientes de copia externa.'),button('Ver copias',() => navigate('settings'))) : null;
  const sections = patient ? detailView(context,patient) : ({
    today:() => agendaView(context,false), hours:() => agendaView(context,true),
    patients:() => patientsView(context), settings:() => settingsView(context)
  })[screen]();
  content.replaceChildren(...[reminder,...sections].flat(Infinity).filter(node => node instanceof Node));
  content.setAttribute('aria-busy','false');
}

function navigate(next) {
  if (!loaded) return;
  screen = next;
  context.patientId = null;
  message('');
  render();
  window.scrollTo(0,0);
}

function databaseStatus(text) {
  context.dbError = text;
  byId('db-status').hidden = !text;
  byId('db-status').textContent = text;
}

byId('nav').onclick = event => {
  const item = event.target.closest('[data-page]');
  if (item) navigate(item.dataset.page);
};
byId('back').onclick = () => navigate('patients');
startPWA(text => {
  context.offline = text;
  byId('offline').textContent = text;
  if (loaded && screen === 'settings' && !byId('modal').open) render();
},() => !byId('modal').open && writes === 0, message);

let lastSnapshotAttempt = 0;
async function maintenance() {
  if (!loaded || document.hidden || byId('modal').open || writes) return;
  const day = localDay();
  if (day !== today) {
    today = day;
    if (followsToday) context.day = day;
  }
  // Keep the selected controls usable during the periodic refresh.
  if (screen !== 'settings' && !byId('content').contains(document.activeElement)) render();
  if (Date.now() - lastSnapshotAttempt >= 3600000) {
    lastSnapshotAttempt = Date.now();
    try { await periodicSnapshot(); }
    catch (error) { message('La copia interna periódica no pudo guardarse. ' + describeError(error),true); }
  }
}

try {
  await openDB(databaseStatus);
  context.data = await readData(viewStores);
  loaded = true;
  render();
  void maintenance();
  setInterval(maintenance, 30000);
  document.addEventListener('visibilitychange',() => {
    if (!document.hidden && !byId('modal').open) {
      void context.refresh();
      void maintenance();
    }
  });
} catch (error) {
  byId('content').setAttribute('aria-busy','false');
  byId('content').replaceChildren(h('p',{},'La agenda no puede abrirse hasta que IndexedDB esté disponible.'),
    button('Volver a intentar',() => location.reload(),'primary'));
  databaseStatus(describeError(error));
}
