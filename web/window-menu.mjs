import {icon} from './icons.mjs';
import {t} from './i18n.mjs';
import {overlayViewport,clampOverlay as clamp} from './overlay-layout.mjs';
const isVisible = element => element?.isConnected && element.getClientRects().length > 0;

export function createWindowMenu({document, closeChoices, closeTransient, fallbackFocus}) {
  const view = document.defaultView;
  const menu = document.createElement('dialog');
  menu.id = 'workbench-menu';
  menu.setAttribute('aria-labelledby', 'workbench-menu-title');
  menu.innerHTML = `<div class="workbench-menu-surface">
    <header class="workbench-menu-heading"><h2 id="workbench-menu-title"></h2>
    <button type="button" class="workbench-menu-close">${icon('close')}</button></header>
    <form class="workbench-menu-body"></form>
  </div>`;
  const surface = menu.firstElementChild;
  const title = menu.querySelector('h2');
  const closeButton = menu.querySelector('.workbench-menu-close');
  const body = menu.querySelector('form');
  document.body.append(menu);
  const handset = view.matchMedia('(pointer: coarse)');
  let current = null;
  let frame = 0;
  let backdropPress = false;

  function close({restore = true} = {}) {
    if (!current) return false;
    const {returnFocus} = current;
    current = null;
    backdropPress = false;
    view.cancelAnimationFrame(frame);
    frame = 0;
    closeChoices();
    menu.close();
    body.replaceChildren();
    if (restore) {
      const target = returnFocus();
      (isVisible(target) ? target : fallbackFocus())?.focus({preventScroll:true});
    }
    return true;
  }

  function position() {
    frame = 0;
    if (!current) return;
    if (!current.valid()) {
      close({restore:false});
      return;
    }
    const anchor = current.anchor();
    if (!isVisible(anchor?.element) && !current.sheet) {
      close({restore:false});
      return;
    }
    const rect = overlayViewport(document, current.sheet ? 8 : 12);
    const width = Math.max(0, Math.min(current.sheet ? 520 : 304, rect.right - rect.left));
    const height = Math.max(0, rect.bottom - rect.top);
    menu.style.width = `${width}px`;
    menu.style.setProperty('--workbench-menu-height', `${height}px`);
    const desired = surface.getBoundingClientRect().height;
    if (current.sheet) {
      menu.style.left = `${rect.left + (rect.right - rect.left - width) / 2}px`;
      menu.style.top = `${Math.max(rect.top, rect.bottom - desired)}px`;
      return;
    }
    const box = anchor.element.getBoundingClientRect();
    const same = current.origin?.element === anchor.element;
    const x = same ? clamp(box.left + current.x, box.left, box.right) : anchor.x;
    const top = same && current.y !== null ? clamp(box.top + current.y, box.top, box.bottom) : box.top;
    const bottom = same && current.y !== null ? top : box.bottom;
    const gap = 6;
    const above = Math.max(0, clamp(top, rect.top, rect.bottom) - rect.top - gap);
    const below = Math.max(0, rect.bottom - clamp(bottom, rect.top, rect.bottom) - gap);
    const down = below >= desired || below >= above;
    const room = down ? below : above;
    const limit = room >= 120 ? room : height;
    menu.style.setProperty('--workbench-menu-height', `${limit}px`);
    const actual = surface.getBoundingClientRect().height;
    menu.style.left = `${clamp(x, rect.left, rect.right - width)}px`;
    menu.style.top = `${clamp(down ? bottom + gap : top - gap - actual, rect.top, rect.bottom - actual)}px`;
  }

  function update() {
    if (current && !frame) frame = view.requestAnimationFrame(position);
  }

  function open({caption, html, origin, anchor, valid, returnFocus}) {
    close({restore:false});
    closeChoices();
    closeTransient();
    const sheet = view.innerWidth <= 600 || (handset.matches && Math.min(view.screen.width, view.screen.height) < 600);
    const target = origin ?? anchor();
    if (!sheet && !isVisible(target?.element)) return null;
    const box = target?.element.getBoundingClientRect();
    current = {
      origin:target, anchor, valid, returnFocus, sheet,
      x:box ? target.x - box.left : 0,
      y:box && origin && origin.y !== box.bottom ? origin.y - box.top : null,
    };
    menu.dataset.presentation = sheet ? 'sheet' : 'popover';
    title.textContent = caption;
    closeButton.setAttribute('aria-label', t('关闭'));
    body.innerHTML = html;
    if (sheet) menu.showModal();
    else menu.show();
    position();
    if (!current) return null;
    (body.querySelector('button:not([disabled])') || closeButton).focus({preventScroll:true});
    return body;
  }

  closeButton.onclick = () => close();
  menu.addEventListener('cancel', event => {
    event.preventDefault();
    close();
  });
  menu.addEventListener('toggle', update, true);
  const onBackdrop = event => {
    if (!current?.sheet || event.target !== menu) return false;
    const rect = menu.getBoundingClientRect();
    return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
  };
  menu.addEventListener('pointerdown', event => {backdropPress = onBackdrop(event);});
  menu.addEventListener('pointercancel', () => {backdropPress = false;});
  menu.addEventListener('click', event => {
    const dismiss = backdropPress && onBackdrop(event);
    backdropPress = false;
    if (dismiss) close();
  });
  document.addEventListener('pointerdown', event => {
    if (current && !current.sheet && !menu.contains(event.target)) close({restore:false});
  }, true);
  document.addEventListener('focusin', event => {
    if (current && !current.sheet && !menu.contains(event.target)) close({restore:false});
  });
  document.addEventListener('keydown', event => {
    if (!current || event.defaultPrevented || event.isComposing || event.key !== 'Escape') return;
    if (menu.querySelector('.app-choice-menu')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    close();
  }, true);
  document.addEventListener('scroll', event => {
    if (current && !menu.contains(event.target)) update();
  }, true);
  view.addEventListener('resize', update);
  view.addEventListener('wenzhouViewport', () => {
    if (!current) return;
    view.cancelAnimationFrame(frame);
    position();
  });
  return {open, close, update, isOpen:() => !!current};
}
