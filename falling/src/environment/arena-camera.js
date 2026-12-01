import * as THREE from 'three';

const MIN_FOV = 26;
const MAX_FOV = 52;
const ORBIT_RADIANS_PER_PIXEL = 0.006;
const ZOOM_RATE = 0.025;

// The position follows a horizontal circle; zoom changes the field of view.
export class ArenaCamera {
  constructor(camera, canvas, focus, { fitPortrait = false, minFov = MIN_FOV } = {}) {
    this.camera = camera;
    this.canvas = canvas;
    this.focus = focus.clone();
    this.fitPortrait = fitPortrait;
    this.minFov = minFov;
    const offset = camera.position.clone().sub(focus);
    this.radius = Math.hypot(offset.x, offset.z);
    this.height = offset.y;
    this.angle = Math.atan2(offset.z, offset.x);
    this.drag = null;

    this.onPointerDown = (event) => {
      if (event.button !== 1 || this.drag) return;
      event.preventDefault();
      this.drag = { id: event.pointerId, x: event.clientX };
      this.canvas.setPointerCapture(event.pointerId);
    };
    this.onPointerMove = (event) => {
      if (!this.drag || event.pointerId !== this.drag.id) return;
      this.orbitBy(event.clientX - this.drag.x);
      this.drag.x = event.clientX;
    };
    this.onPointerEnd = (event) => {
      if (this.drag?.id !== event.pointerId) return;
      this.drag = null;
      if (this.canvas.hasPointerCapture(event.pointerId)) this.canvas.releasePointerCapture(event.pointerId);
    };
    this.onWheel = (event) => {
      event.preventDefault();
      const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1);
      this.zoomBy(pixels * ZOOM_RATE);
    };
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerEnd);
    canvas.addEventListener('pointercancel', this.onPointerEnd);
    canvas.addEventListener('lostpointercapture', this.onPointerEnd);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
  }

  orbitBy(pixels) { this.angle -= pixels * ORBIT_RADIANS_PER_PIXEL; }

  zoomBy(degrees) {
    this.camera.fov = THREE.MathUtils.clamp(this.camera.fov + degrees, this.minFov, MAX_FOV);
    this.camera.updateProjectionMatrix();
  }

  update() {
    const zoom = this.fitPortrait ? Math.min(1, this.camera.aspect / 0.85) : 1;
    if (this.camera.zoom !== zoom) {
      this.camera.zoom = zoom;
      this.camera.updateProjectionMatrix();
    }
    this.camera.position.set(
      this.focus.x + Math.cos(this.angle) * this.radius,
      this.focus.y + this.height,
      this.focus.z + Math.sin(this.angle) * this.radius
    );
    this.camera.lookAt(this.focus);
  }

  dispose() {
    if (this.drag && this.canvas.hasPointerCapture(this.drag.id)) {
      this.canvas.releasePointerCapture(this.drag.id);
    }
    this.drag = null;
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerup', this.onPointerEnd);
    this.canvas.removeEventListener('pointercancel', this.onPointerEnd);
    this.canvas.removeEventListener('lostpointercapture', this.onPointerEnd);
    this.canvas.removeEventListener('wheel', this.onWheel);
  }
}
