import { prefersTouchInput } from './touch-surface.js';

export const COMPACT_VIEWPORT = '(max-width: 760px), (max-height: 540px)';

export class MobileMapPanels {
  constructor(root) {
    this.root = root;
    this.viewport = globalThis.matchMedia?.(COMPACT_VIEWPORT);
    this.touch = prefersTouchInput();
    this.active = null;
    this.controls = document.createElement('nav');
    this.controls.className = 'mobile-map-controls';
    this.controls.setAttribute('aria-label', 'Map panels');
    this.items = new Map();
    for (const [key, label] of [
      ['system', 'System'], ['track', 'Track'], ['details', 'Details'], ['log', 'Log'], ['year', 'Year']
    ]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.addEventListener('click', () => this.open(this.active === key ? null : key));
      this.items.set(key, { button, panel: null });
      this.controls.append(button);
    }
    this.onResize = () => this.refresh();
    this.viewport?.addEventListener?.('change', this.onResize);
    root.append(this.controls);
    this.refresh();
  }

  get enabled() { return Boolean(this.touch || this.viewport?.matches); }
  isOpen(key) { return this.enabled && this.active === key; }

  setPanel(key, panel) {
    const item = this.items.get(key);
    if (item.panel === panel) return;
    item.panel = panel;
    if (panel) {
      panel.classList.add('mobile-map-panel');
      panel.id = `mobile-map-${key}`;
      item.button.setAttribute('aria-controls', panel.id);
    } else {
      item.button.removeAttribute('aria-controls');
      if (this.active === key) this.active = null;
    }
    this.refresh();
  }

  setYear(label) {
    const { button } = this.items.get('year');
    if (button.textContent !== label) button.textContent = label;
  }

  setTouch(touch) {
    if (this.touch === touch) return;
    this.touch = touch;
    this.refresh();
  }

  open(key) {
    if (!this.enabled || (key !== null && !this.items.get(key).panel) || this.active === key) return;
    this.active = key;
    this.refresh();
  }

  refresh() {
    this.controls.hidden = !this.enabled;
    this.root.classList.toggle('is-compact-map', this.enabled);
    for (const [key, { button, panel }] of this.items) {
      button.disabled = !panel;
      button.setAttribute('aria-expanded', String(this.isOpen(key)));
      if (panel) panel.dataset.mobileOpen = String(this.isOpen(key));
    }
    this.onChange?.();
  }

  dispose() {
    this.viewport?.removeEventListener?.('change', this.onResize);
    this.root.classList.remove('is-compact-map');
    this.controls.remove();
  }
}
