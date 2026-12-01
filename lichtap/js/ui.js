'use strict';
/* UI primitives: bottom sheets, dialogs, toasts, back-stack */

const Layers = {
  stack: [], // {close: fn}
  push(close) { this.stack.push({ close }); },
  pop(close) { this.stack = this.stack.filter(l => l.close !== close); },
  /* Android back button: close top-most layer. Returns true if handled. */
  back() { const l = this.stack[this.stack.length - 1]; if (!l) return false; l.close(); return true; },
};

/* Bottom sheet. body: html string. Returns {el, close}. */
function openSheet({ title, body, footer, onMount, onClose }) {
  const root = $('#layers');
  const scrim = document.createElement('div'); scrim.className = 'scrim';
  const sh = document.createElement('div'); sh.className = 'sheet';
  sh.innerHTML = `<div class="grab"></div>
    <div class="sh-hd"><h3>${title || ''}</h3><button class="icon-btn" data-close>${ic('x')}</button></div>
    <div class="sh-body">${body || ''}</div>
    ${footer ? `<div class="sh-ft">${footer}</div>` : '<div style="height:calc(14px + var(--sb))"></div>'}`;
  root.append(scrim, sh);
  let closed = false;
  const close = () => {
    if (closed) return; closed = true;
    Layers.pop(close);
    scrim.classList.remove('show'); sh.classList.remove('show');
    setTimeout(() => { scrim.remove(); sh.remove(); }, 250);
    onClose && onClose();
  };
  scrim.onclick = close;
  $('[data-close]', sh).onclick = close;
  // swipe down on the grab bar / header to close
  let y0 = null;
  const hd = $('.sh-hd', sh), grab = $('.grab', sh);
  [hd, grab].forEach(h => {
    h.addEventListener('touchstart', e => { y0 = e.touches[0].clientY; }, { passive: true });
    h.addEventListener('touchmove', e => { if (y0 == null) return; const dy = Math.max(0, e.touches[0].clientY - y0); sh.style.transition = 'none'; sh.style.transform = `translateY(${dy}px)`; }, { passive: true });
    h.addEventListener('touchend', e => { if (y0 == null) return; const dy = e.changedTouches[0].clientY - y0; sh.style.transition = ''; sh.style.transform = ''; y0 = null; if (dy > 90) close(); });
  });
  Layers.push(close);
  requestAnimationFrame(() => { scrim.classList.add('show'); sh.classList.add('show'); });
  const api = { el: sh, close };
  onMount && onMount(sh, api);
  return api;
}

/* Dialog with buttons. Resolves with the chosen button id (or null when dismissed). */
function choose(title, message, buttons) {
  return new Promise(resolve => {
    const root = $('#layers');
    const scrim = document.createElement('div'); scrim.className = 'scrim dlg';
    const dlg = document.createElement('div'); dlg.className = 'dialog';
    dlg.innerHTML = `<h3>${esc(title)}</h3>${message ? `<p>${esc(message)}</p>` : ''}
      <div class="acts">${buttons.map(b => `<button class="btn block ${b.cls || 'ghost'}" data-id="${b.id}">${esc(b.label)}</button>`).join('')}</div>`;
    root.append(scrim, dlg);
    let done = false;
    const close = (val) => {
      if (done) return; done = true;
      Layers.pop(dismiss);
      scrim.classList.remove('show'); dlg.classList.remove('show');
      setTimeout(() => { scrim.remove(); dlg.remove(); }, 200);
      resolve(val);
    };
    const dismiss = () => close(null);
    scrim.onclick = dismiss;
    $$('[data-id]', dlg).forEach(b => b.onclick = () => close(b.dataset.id));
    Layers.push(dismiss);
    requestAnimationFrame(() => { scrim.classList.add('show'); dlg.classList.add('show'); });
  });
}
async function confirmDlg(title, message, okLabel = 'Đồng ý', danger = false) {
  const r = await choose(title, message, [{ id: 'ok', label: okLabel, cls: danger ? 'danger' : 'primary' }, { id: 'no', label: 'Hủy', cls: 'ghost' }]);
  return r === 'ok';
}

let _toastT;
function toast(msg, action, onAction, ms = 3200) {
  const t = $('#toast');
  $('span', t).textContent = msg;
  const b = $('button', t);
  b.textContent = action || '';
  b.style.display = action ? '' : 'none';
  b.onclick = () => { t.classList.remove('show'); onAction && onAction(); };
  t.classList.add('show');
  clearTimeout(_toastT);
  _toastT = setTimeout(() => t.classList.remove('show'), action ? Math.max(ms, 5000) : ms);
}

/* Chip group helper: <div class="chips" data-group="type">...</div> */
function chipsHTML(group, values, selected, labels) {
  return `<div class="chips" data-group="${group}">${values.map(v => `<button type="button" class="chip ${v === selected ? 'on' : ''}" data-v="${esc(v)}">${esc(labels ? labels[v] : v)}</button>`).join('')}</div>`;
}
function bindChips(root, group, onChange) {
  const g = $(`[data-group="${group}"]`, root);
  if (!g) return () => null;
  g.addEventListener('click', e => {
    const c = e.target.closest('.chip'); if (!c) return;
    $$('.chip', g).forEach(x => x.classList.toggle('on', x === c));
    onChange && onChange(c.dataset.v);
  });
  return () => { const on = $('.chip.on', g); return on ? on.dataset.v : null; };
}
