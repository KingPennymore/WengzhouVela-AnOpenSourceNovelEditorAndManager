const keyboardThreshold = 80;
const typingSelector = 'textarea,input:not([type]),input:is([type=text],[type=search],[type=email],[type=password],[type=tel],[type=url],[type=number]),[contenteditable=true]';
const fieldSelector = 'input:not([type=hidden]),textarea,select,[contenteditable=true]';
const focusContainers = '#dialog,#workbench-menu,.planning-sheet,.map-tools-panel,.outline-detail,.sidebar-view-body,#library,#outline,.writing-file-picker';

// Layout-height changes from native hosts and visual-viewport changes from
// overlay keyboards describe the same usable space. Use the smaller height once.
export function viewportGeometry(layoutHeight, visual, referenceHeight = layoutHeight) {
  const zoomed = Math.abs((visual?.scale || 1) - 1) > .05;
  const height = !zoomed && visual?.height > 0 ? Math.min(layoutHeight, visual.height) : layoutHeight;
  const gap = Math.max(0, layoutHeight - height);
  const top = Math.min(gap, Math.max(0, visual?.offsetTop || 0));
  return {height, top, insetBottom: gap - top, keyboard: !zoomed && referenceHeight - height > keyboardThreshold};
}

/** Visible rectangle in the same client coordinates as getBoundingClientRect(). */
export function visibleViewport(win = window) {
  const style = win.document.documentElement.style;
  const visual = win.visualViewport, measured = viewportGeometry(win.innerHeight, visual);
  const appHeight = Number.parseFloat(style.getPropertyValue('--app-height'));
  const visualTop = Number.parseFloat(style.getPropertyValue('--visual-top'));
  const height = Number.isFinite(appHeight) ? appHeight : measured.height;
  const top = Number.isFinite(visualTop) ? visualTop : measured.top;
  const width = visual?.width > 0 ? Math.min(win.innerWidth, visual.width) : win.innerWidth;
  const left = Math.min(win.innerWidth - width, Math.max(0, visual?.offsetLeft || 0));
  return {left, top, right: left + width, bottom: top + height, width, height};
}

export function bindViewport(changed) {
  let previous = '', pending = null, focusFrame = 0, timer = 0;
  let lastWidth = innerWidth, referenceHeight = innerHeight, keyboard = false;
  const canResizeForKeyboard = navigator.maxTouchPoints > 0 || matchMedia('(any-pointer: coarse)').matches;

  const revealFocus = () => {
    cancelAnimationFrame(focusFrame);
    focusFrame = requestAnimationFrame(() => {
      const field = document.activeElement;
      if (!field?.matches(fieldSelector) || !field.closest(focusContainers)) return;
      const viewport = visibleViewport();
      for (let pane = field.parentElement; pane && pane !== document.body; pane = pane.parentElement) {
        if (!/^(auto|scroll|overlay)$/.test(getComputedStyle(pane).overflowY) || pane.scrollHeight <= pane.clientHeight) continue;
        const bounds = pane.getBoundingClientRect();
        const top = Math.max(viewport.top, bounds.top), bottom = Math.min(viewport.bottom, bounds.bottom);
        if (bottom <= top) continue;
        const gutter = Math.min(12, (bottom - top) / 4);
        const rect = field.getBoundingClientRect();
        if (rect.top < top + gutter || rect.height > bottom - top - 2 * gutter) pane.scrollTop += rect.top - top - gutter;
        else if (rect.bottom > bottom - gutter) pane.scrollTop += rect.bottom - bottom + gutter;
      }
    });
  };

  const commit = () => {
    timer = 0;
    const next = pending;
    pending = null;
    if (!next || next.key === previous) return;
    previous = next.key;
    const {height, top, insetBottom, keyboard: isKeyboard} = next.value;
    keyboard = isKeyboard;
    if (window.scrollX || window.scrollY) window.scrollTo(0, 0);
    const style = document.documentElement.style;
    style.setProperty('--app-height', height + 'px');
    style.setProperty('--visual-top', top + 'px');
    style.setProperty('--visual-bottom', insetBottom + 'px');
    document.body.dataset.keyboard = String(keyboard);
    changed?.();
    window.dispatchEvent(new Event('wenzhouViewport'));
    revealFocus();
  };

  // The IME animates through a burst of heights. Coalesce those events, but
  // apply width changes immediately so orientation changes keep the app usable.
  const update = (immediate = false) => {
    const widthChanged = innerWidth !== lastWidth;
    lastWidth = innerWidth;
    const canBeNativeKeyboard = canResizeForKeyboard && (keyboard || document.activeElement?.matches(typingSelector));
    if (widthChanged || !canBeNativeKeyboard || innerHeight > referenceHeight) referenceHeight = innerHeight;
    const value = viewportGeometry(innerHeight, window.visualViewport, referenceHeight);
    const key = [innerWidth, value.height, value.top, value.insetBottom, value.keyboard].join();
    clearTimeout(timer);
    if (key === previous) {
      timer = 0;
      pending = null;
      return;
    }
    pending = {value, key};
    if (immediate || widthChanged) commit();
    else timer = setTimeout(commit, 100);
  };

  window.visualViewport?.addEventListener('resize', () => update());
  window.visualViewport?.addEventListener('scroll', () => update());
  window.addEventListener('resize', () => update());
  update(true);
  document.addEventListener('focusin', revealFocus);
}
