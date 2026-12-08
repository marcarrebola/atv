export const byId = id => document.getElementById(id);
export function h(tag, attributes = {}, ...items) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined || value === null || value === false) continue;
    if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else node.setAttribute(name, value === true ? '' : value);
  }
  for (const value of items.flat(Infinity)) {
    if (value !== undefined && value !== null && value !== false) node.append(value instanceof Node ? value : String(value));
  }
  return node;
}

export const button = (label, action, css, attr = {}) =>
  h('button', {type:'button', class:css, onclick:action, ...attr}, label);
export const card = (...children) => h('section', {class:'card'}, ...children);
export const empty = message => h('p', {class:'empty'}, message);
export const muted = message => h('p', {class:'muted sub'}, message);
export const select = (name, options, value, attr = {}) => {
  const result = h('select', {name, ...attr}, options.map(([key, label]) => h('option', {value:key}, label)));
  result.value = value;
  return result;
};
let fieldNumber = 0;
export function field(label, control) {
  const labelId = 'field-label-' + ++fieldNumber;
  control.setAttribute('aria-labelledby',labelId);
  return h('label',{},h('span',{id:labelId},label),control);
}
export const input = (name, value = '', attr = {}) => h('input', {name, value, maxlength:160, ...attr});
export const area = (name, value = '') => h('textarea', {name, maxlength:4000}, value);
export const values = form => Object.fromEntries(new FormData(form));

export function message(text, isError = false) {
  const node = byId('notice');
  node.hidden = !text;
  node.className = isError ? 'warning' : 'success';
  node.textContent = text;
}

export const describeError = error => {
  if (error?.name === 'QuotaExceededError') return 'El dispositivo no permite guardar más datos. Libera espacio y vuelve a intentarlo.';
  if (error?.name === 'AbortError' || error?.name === 'InvalidStateError') return 'La operación no terminó. Comprueba el almacenamiento y vuelve a intentarlo.';
  if (error instanceof SyntaxError) return 'El archivo no contiene un JSON válido.';
  return error?.message || 'No se pudo completar la operación. Vuelve a intentarlo.';
};

const modal = () => byId('modal');
export function dialog(title, children, submit, label = 'Guardar') {
  const box = modal();
  const error = h('p', {class:'warning', role:'alert', hidden:true});
  const save = h('button', {type:'submit', class:'primary'}, label);
  const close = button('Cerrar', () => box.close());
  const form = h('form', {},
    h('div', {class:'row between'}, h('h2', {id:'modal-heading'}, title), close),
    children, error, submit ? h('div', {class:'actions'}, button('Cancelar', () => box.close()), save) : null);
  const setError = text => { error.hidden = !text; error.textContent = text; };
  form.addEventListener('invalid', () => setError('Revisa los campos obligatorios y sus valores.'), true);
  box.oncancel = event => { if (save.disabled) event.preventDefault(); };
  form.onsubmit = async event => {
    event.preventDefault();
    if (!submit || save.disabled) return;
    setError('');
    for (const b of form.querySelectorAll('button')) b.disabled = true;
    save.textContent = 'Procesando…';
    try {
      if (await submit(form, setError) !== false && box.firstChild === form) box.close();
    } catch (e) { setError(describeError(e)); }
    finally {
      for (const b of form.querySelectorAll('button')) b.disabled = false;
      save.textContent = label;
    }
  };
  box.replaceChildren(form);
  if (!box.open) box.showModal();
  else close.focus();
  return {form, close:() => box.close(), setError};
}

export function download(file) {
  const url = URL.createObjectURL(file);
  const link = h('a', {href:url, download:file.name});
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
