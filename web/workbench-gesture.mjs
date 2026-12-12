const minimumDuration = 250;
const maximumDuration = 1500;
const maximumSamples = 256;
const bandDepth = 22;
const bandInset = 12;
const sideInset = 28;

function gestureSensitivity(value) {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0.5;
}

/** Recognize a forward stroke with two genuine, separated changes of lateral direction. */
export function recognizeWorkbenchGesture(points, {orientation, side, width, height, duration, sensitivity} = {}) {
  if (!Number.isFinite(duration) || duration < minimumDuration || duration > maximumDuration ||
      !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0 ||
      !['portrait', 'landscape'].includes(orientation) || !['leading', 'trailing'].includes(side) ||
      points.length < 4 || points.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y))) return false;

  const vertical = orientation === 'portrait';
  const mainAxis = vertical ? 'y' : 'x';
  const crossAxis = vertical ? 'x' : 'y';
  const sign = side === 'leading' ? 1 : -1;
  const level = gestureSensitivity(sensitivity);
  const netProgress = (points.at(-1)[mainAxis] - points[0][mainAxis]) * sign;
  const mainSpan = vertical ? height : width;
  const crossSpan = vertical ? width : height;
  const crossAmplitude = Math.max(20, crossSpan * (0.12 - 0.04 * level));
  const legAmplitude = crossAmplitude * 0.62;
  const legProgress = Math.max(10, netProgress * 0.07);
  if (netProgress < Math.max(64, mainSpan * (0.4 - 0.1 * level))) return false;

  let retreat = 0;
  for (let i = 1; i < points.length; i++) {
    retreat += Math.max(0, (points[i - 1][mainAxis] - points[i][mainAxis]) * sign);
  }
  if (retreat > Math.max(20, netProgress * 0.25)) return false;

  let anchor = points[0], extreme = anchor, direction = 0;
  let consecutive = 0, minCross = Infinity, maxCross = -Infinity;
  function finishLeg() {
    if ((extreme[mainAxis] - anchor[mainAxis]) * sign < legProgress) {
      consecutive = 0;
      minCross = Infinity;
      maxCross = -Infinity;
      return false;
    }
    consecutive++;
    minCross = Math.min(minCross, anchor[crossAxis], extreme[crossAxis]);
    maxCross = Math.max(maxCross, anchor[crossAxis], extreme[crossAxis]);
    return consecutive >= 3 && maxCross - minCross >= crossAmplitude;
  }
  for (const point of points.slice(1)) {
    if (!direction) {
      const shift = point[crossAxis] - anchor[crossAxis];
      if (Math.abs(shift) >= legAmplitude) {
        direction = Math.sign(shift);
        extreme = point;
      }
      continue;
    }
    const advance = (point[crossAxis] - extreme[crossAxis]) * direction;
    if (advance > 0) {
      extreme = point;
    } else if (-advance >= legAmplitude) {
      if (finishLeg()) return true;
      anchor = extreme;
      extreme = point;
      direction *= -1;
    }
  }
  return direction !== 0 && finishLeg();
}

function touchCapable(win) {
  return win.navigator.maxTouchPoints > 0 || win.matchMedia('(any-pointer: coarse)').matches;
}

function physicalOrientation(win) {
  if (!touchCapable(win)) return null;
  const type = win.screen.orientation?.type;
  if (type?.startsWith('portrait')) return 'portrait';
  if (type?.startsWith('landscape')) return 'landscape';
  if (Number.isFinite(win.orientation)) return Math.abs(win.orientation) === 90 ? 'landscape' : 'portrait';
  return null;
}

export function bindWorkbenchGesture(layout, {onGesture, onOrientationChange = () => {}}) {
  const doc = layout.ownerDocument, win = doc.defaultView;
  const bands = ['leading', 'trailing'].map(side => {
    const band = doc.createElement('div');
    band.dataset.workbenchGesture = side;
    band.setAttribute('aria-hidden', 'true');
    Object.assign(band.style, {position: 'absolute', zIndex: '3', touchAction: 'none', userSelect: 'none'});
    band.hidden = true;
    const grip = doc.createElement('i');
    Object.assign(grip.style, {display: 'block', background: 'var(--muted)', borderRadius: 'var(--radius-full)', opacity: '.38', pointerEvents: 'none'});
    band.append(grip);
    layout.append(band);
    return {band, grip, side};
  });
  const fallback = () => win.matchMedia('(orientation: portrait)').matches ? 'portrait' : 'landscape';
  let orientation = physicalOrientation(win) || fallback();
  let lastWidth = win.innerWidth;
  let options = {enabled: false, sensitivity: 0.5, leading: true, trailing: true};
  let trace = null, timeout = null;

  function clear() {
    if (!trace) return;
    const {band, pointerId} = trace;
    trace = null;
    win.clearTimeout(timeout);
    timeout = null;
    if (band.hasPointerCapture(pointerId)) band.releasePointerCapture(pointerId);
  }

  function showBands() {
    const width = layout.clientWidth, height = layout.clientHeight;
    const vertical = orientation === 'portrait';
    const usable = options.enabled && doc.body.dataset.keyboard !== 'true' && touchCapable(win) &&
      width >= 160 && height >= 160 && Math.min(width, height) < 700;
    for (const {band, grip, side} of bands) {
      const startedAtLeading = side === 'leading';
      band.hidden = !usable || !options[side];
      band.style.display = band.hidden ? 'none' : 'grid';
      band.style.placeItems = 'center';
      band.style.left = vertical ? '50%' : startedAtLeading ? sideInset + 'px' : 'auto';
      band.style.right = vertical || startedAtLeading ? 'auto' : sideInset + 'px';
      band.style.top = vertical ? startedAtLeading ? bandInset + 'px' : 'auto' : '50%';
      band.style.bottom = vertical && !startedAtLeading ? bandInset + 'px' : 'auto';
      band.style.width = vertical ? 'min(84px, 26%)' : bandDepth + 'px';
      band.style.height = vertical ? bandDepth + 'px' : 'min(84px, 26%)';
      band.style.transform = vertical ? 'translateX(-50%)' : 'translateY(-50%)';
      grip.style.width = vertical ? '30px' : '3px';
      grip.style.height = vertical ? '3px' : '30px';
      if (band.hidden && trace?.band === band) clear();
    }
  }

  function refresh(force = false) {
    // Editors that resize for the software keyboard can change the viewport aspect
    // ratio without rotating the device. Keep a width-stable fallback in that case.
    const physical = physicalOrientation(win);
    const next = physical || (force || !touchCapable(win) || win.innerWidth !== lastWidth ? fallback() : orientation);
    lastWidth = win.innerWidth;
    if (next !== orientation) {
      clear();
      orientation = next;
      onOrientationChange(next);
    }
    showBands();
  }

  function cancelMultitouch(event) {
    if (trace && event.pointerType === 'touch' && event.pointerId !== trace.pointerId) clear();
  }

  function addPoint(event) {
    const points = trace.points, point = {x: event.clientX, y: event.clientY};
    const last = points.at(-1);
    if (point.x === last.x && point.y === last.y) return;
    if (points.length >= maximumSamples) trace.points = points.filter((_point, index) => index % 2 === 0);
    trace.points.push(point);
  }

  for (const {band, side} of bands) {
    band.addEventListener('pointerdown', event => {
      if (band.hidden || event.pointerType !== 'touch' || !event.isPrimary || event.button !== 0) return;
      const {width, height} = layout.getBoundingClientRect();
      clear();
      band.setPointerCapture(event.pointerId);
      trace = {band, side, orientation, width, height, pointerId: event.pointerId,
        start: event.timeStamp, points: [{x: event.clientX, y: event.clientY}]};
      timeout = win.setTimeout(clear, maximumDuration + 50);
    });
    band.addEventListener('pointermove', event => {
      if (trace?.pointerId === event.pointerId) addPoint(event);
    }, {passive: true});
    band.addEventListener('pointerup', event => {
      if (trace?.pointerId !== event.pointerId) return;
      addPoint(event);
      const finished = trace;
      clear();
      const recognized = recognizeWorkbenchGesture(finished.points, {...finished,
        sensitivity: options.sensitivity, duration: event.timeStamp - finished.start});
      if (recognized) onGesture(side);
    });
    for (const type of ['pointercancel', 'lostpointercapture']) {
      band.addEventListener(type, event => {
        if (trace?.pointerId === event.pointerId) clear();
      });
    }
  }

  const resize = () => refresh();
  const rotate = () => refresh(true);
  const observer = new win.ResizeObserver(resize);
  observer.observe(layout);
  win.addEventListener('resize', resize);
  win.addEventListener('wenzhouViewport', resize);
  win.addEventListener('orientationchange', rotate);
  win.screen.orientation?.addEventListener('change', rotate);
  win.addEventListener('pointerdown', cancelMultitouch, {capture: true, passive: true});
  return {
    update({enabled, sensitivity, leading = true, trailing = true}) {
      options = {enabled, sensitivity: gestureSensitivity(sensitivity), leading, trailing};
      refresh();
    },
    orientation: () => orientation,
    destroy() {
      clear();
      observer.disconnect();
      win.removeEventListener('resize', resize);
      win.removeEventListener('wenzhouViewport', resize);
      win.removeEventListener('orientationchange', rotate);
      win.screen.orientation?.removeEventListener('change', rotate);
      win.removeEventListener('pointerdown', cancelMultitouch, true);
      for (const {band} of bands) band.remove();
    },
  };
}
