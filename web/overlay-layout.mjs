import {visibleViewport} from './viewport.mjs';

export const clampOverlay = (value, min, max) => Math.min(Math.max(min, max), Math.max(min, value));

export function overlayViewport(document, margin = 12) {
  const view = document.defaultView;
  const viewport = visibleViewport(view);
  const style = view.getComputedStyle(document.documentElement);
  const inset = side => Number.parseFloat(style.getPropertyValue(`--safe-${side}`)) || 0;
  return {
    left: Math.max(inset('left'), viewport.left) + margin,
    right: Math.min(view.innerWidth - inset('right'), viewport.right) - margin,
    top: Math.max(inset('top'), viewport.top) + margin,
    bottom: Math.min(view.innerHeight - inset('bottom'), viewport.bottom) - margin,
  };
}
