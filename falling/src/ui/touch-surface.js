const DRAG_THRESHOLD = 8;
const HOLD_MS = 450;
const COMPAT_CLICK_MS = 750;
const CAPTURE = { capture: true };

export function prefersTouchInput() {
  return globalThis.matchMedia?.('(pointer: coarse)').matches ?? (globalThis.navigator?.maxTouchPoints > 0);
}

function point(event) {
  return { clientX: event.clientX, clientY: event.clientY, button: 0, pointerType: 'touch', preventDefault() {} };
}

// A touch press is delivered once, independently of the browser's synthesized mouse events.
export class TouchSurface {
  constructor(canvas, { camera, active, onMode, onTap, onHold }) {
    this.canvas = canvas;
    this.camera = camera;
    this.active = active ?? prefersTouchInput();
    this.onTap = onTap;
    this.onHold = onHold;
    this.contacts = new Map();
    this.handlers = {
      pointerdown: (event) => {
        const touch = event.pointerType === 'touch';
        if (this.active !== touch && (touch || event.pointerType === 'mouse')) {
          this.active = touch;
          onMode?.(touch);
        }
        if (touch) this.start(event);
      },
      pointermove: (event) => this.move(event),
      pointerup: (event) => this.end(event, true),
      pointercancel: (event) => this.end(event, false),
      lostpointercapture: (event) => this.end(event, false),
      click: (event) => this.suppressMouseEvent(event),
      contextmenu: (event) => this.suppressMouseEvent(event)
    };
    for (const [name, handler] of Object.entries(this.handlers)) canvas.addEventListener(name, handler, CAPTURE);
  }

  start(event) {
    event.preventDefault();
    const position = point(event);
    this.canvas.setPointerCapture?.(event.pointerId);
    this.contacts.set(event.pointerId, position);
    if (this.contacts.size > 1) {
      this.gesture.consumed = true;
      clearTimeout(this.hold);
      return;
    }
    this.gesture = { start: position, consumed: false };
    if (this.onHold) {
      this.hold = setTimeout(() => {
        this.gesture.consumed = true;
        this.onHold(this.gesture.start);
      }, HOLD_MS);
    }
  }

  move(event) {
    const previous = this.contacts.get(event.pointerId);
    if (!previous) return;
    const current = point(event);
    this.contacts.set(event.pointerId, current);
    if (this.contacts.size >= 2) {
      const other = [...this.contacts].find(([id]) => id !== event.pointerId)[1];
      const before = Math.hypot(previous.clientX - other.clientX, previous.clientY - other.clientY);
      const after = Math.hypot(current.clientX - other.clientX, current.clientY - other.clientY);
      if (before > 1 && after > 1) this.camera.zoomBy(30 * Math.log(before / after));
      return;
    }
    const { start, consumed } = this.gesture;
    const delta = current.clientX - start.clientX;
    if (!consumed && Math.hypot(delta, current.clientY - start.clientY) < DRAG_THRESHOLD) return;
    clearTimeout(this.hold);
    this.gesture.consumed = true;
    this.camera.orbitBy(consumed ? current.clientX - previous.clientX : delta);
  }

  end(event, tap) {
    if (!this.contacts.delete(event.pointerId)) return;
    clearTimeout(this.hold);
    this.lastTouch = { ...point(event), time: performance.now() };
    if (this.contacts.size) return;
    const { consumed } = this.gesture;
    this.gesture = null;
    if (tap && !consumed) this.onTap(point(event));
  }

  suppressMouseEvent(event) {
    const last = this.lastTouch;
    const syntheticTouch = event.pointerType === 'touch' || event.sourceCapabilities?.firesTouchEvents
      || (!event.pointerType && (this.contacts.size > 0 || (last && performance.now() - last.time < COMPAT_CLICK_MS
        && Math.hypot(event.clientX - last.clientX, event.clientY - last.clientY) < DRAG_THRESHOLD * 2)));
    if (syntheticTouch) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }

  dispose() {
    clearTimeout(this.hold);
    for (const [name, handler] of Object.entries(this.handlers)) this.canvas.removeEventListener(name, handler, CAPTURE);
    for (const id of this.contacts.keys()) {
      if (this.canvas.hasPointerCapture?.(id)) this.canvas.releasePointerCapture(id);
    }
    this.contacts.clear();
  }
}
