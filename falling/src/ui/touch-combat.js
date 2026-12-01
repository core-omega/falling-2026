function button(text, label, onClick) {
  const control = document.createElement('button');
  control.type = 'button';
  control.textContent = text;
  control.setAttribute('aria-label', label);
  control.addEventListener('click', onClick);
  return control;
}

export class TouchCombat {
  constructor(root, { defending, fire, jump, reload }) {
    this.direction = { x: 0, z: 0 };
    this.movementPointer = null;
    this.panel = document.createElement('div');
    this.panel.className = 'touch-combat';
    this.panel.hidden = true;
    this.pad = document.createElement('div');
    this.pad.className = 'touch-combat__move';
    this.pad.setAttribute('role', 'group');
    this.pad.setAttribute('aria-label', defending ? 'Move bumper' : 'Move turret');
    const label = document.createElement('span');
    label.className = 'touch-combat__move-label';
    label.textContent = 'Move';
    this.knob = document.createElement('span');
    this.knob.className = 'touch-combat__knob';
    this.knob.setAttribute('aria-hidden', 'true');
    this.pad.append(label, this.knob);
    this.pad.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || this.movementPointer !== null) return;
      event.preventDefault();
      this.movementPointer = event.pointerId;
      this.pad.setPointerCapture?.(event.pointerId);
      this.pad.classList.add('is-held');
      this.steer(event);
    });
    this.pad.addEventListener('pointermove', (event) => {
      if (this.movementPointer === event.pointerId) this.steer(event);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      this.pad.addEventListener(type, (event) => {
        if (this.movementPointer === event.pointerId) this.release();
      });
    }
    this.panel.append(this.pad);
    if (!defending) {
      const actions = document.createElement('div');
      actions.className = 'touch-combat__actions';
      actions.setAttribute('role', 'group');
      actions.setAttribute('aria-label', 'Turret controls');
      this.ammo = document.createElement('details');
      this.ammo.className = 'touch-combat__ammo';
      this.ammoSummary = document.createElement('summary');
      this.ammoSummary.textContent = 'Ammo';
      const ammoActions = document.createElement('div');
      ammoActions.className = 'touch-combat__ammo-actions';
      this.volley = button('Volley', 'Fire a volley', () => {
        if (fire(true)) this.closeAmmo();
      });
      this.reload = button('Reload', 'Buy a round', reload);
      ammoActions.append(this.volley, this.reload);
      this.ammo.append(this.ammoSummary, ammoActions);
      this.fire = button('Fire', 'Fire a shot', () => {
        if (fire(false)) this.closeAmmo();
      });
      this.fire.className = 'touch-combat__fire';
      this.jump = button('Jump', 'Jump the latest shots', (event) => {
        if (!event.detail) jump();
      });
      this.jump.className = 'touch-combat__jump';
      this.jump.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        jump();
      });
      actions.append(this.ammo, this.fire, this.jump);
      this.panel.append(actions);
    }
    root.append(this.panel);
  }

  steer({ clientX, clientY }) {
    const rect = this.pad.getBoundingClientRect();
    const radius = Math.max(1, Math.min(rect.width, rect.height) * 0.32);
    const x = (clientX - rect.left - rect.width / 2) / radius;
    const z = (rect.top + rect.height / 2 - clientY) / radius;
    const length = Math.hypot(x, z);
    const scale = length > 0.16 ? Math.min(1, length) / length : 0;
    this.direction.x = x * scale;
    this.direction.z = z * scale;
    this.knob.style.transform = `translate(${this.direction.x * 17}px, ${-this.direction.z * 17}px)`;
  }

  release() {
    const pointer = this.movementPointer;
    this.movementPointer = null;
    if (pointer !== null && this.pad.hasPointerCapture?.(pointer)) this.pad.releasePointerCapture(pointer);
    this.direction.x = this.direction.z = 0;
    this.pad.classList.remove('is-held');
    this.knob.style.transform = '';
  }

  closeAmmo() {
    if (this.ammo) this.ammo.open = false;
  }

  update(visible, shots, canReload, reloadCost, canJump) {
    if (this.panel.hidden === visible) {
      this.panel.hidden = !visible;
      if (!visible) {
        this.release();
        this.closeAmmo();
      }
    }
    if (!visible || !this.fire) return;
    this.fire.disabled = shots < 1;
    this.volley.disabled = shots < 2;
    this.reload.disabled = !canReload;
    const ammo = `Ammo · ${shots}`;
    const price = `Reload · ${reloadCost}`;
    if (this.ammoSummary.textContent !== ammo) this.ammoSummary.textContent = ammo;
    if (this.reload.textContent !== price) this.reload.textContent = price;
    this.jump.classList.toggle('is-ready', canJump);
  }
}
