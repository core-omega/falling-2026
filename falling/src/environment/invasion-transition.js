import * as THREE from 'three';

const APPROACH_SECONDS = 1.05;
const REVEAL_SECONDS = 0.55;

export class InvasionTransition {
  constructor(root, camera, subject, radius) {
    this.camera = camera;
    this.from = camera.position.clone();
    this.fromRotation = camera.quaternion.clone();
    const focus = subject.getWorldPosition(new THREE.Vector3());
    const offset = this.from.clone().sub(focus).normalize().multiplyScalar(Math.max(1.5, radius * 3.7));
    this.to = focus.clone().add(offset);
    this.toRotation = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(this.to, focus, camera.up));
    this.reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    this.approachAge = 0;
    this.revealAge = 0;
    this.cover = document.createElement('div');
    this.cover.className = 'invasion-transition';
    this.cover.setAttribute('aria-hidden', 'true');
    this.cover.style.opacity = '0';
    this.controls = Array.from(root.children, (element) => ({ element, inert: element.inert }));
    for (const { element } of this.controls) element.inert = true;
    root.append(this.cover);
  }

  approachMapTarget(delta) {
    this.approachAge += delta;
    const duration = this.reducedMotion ? 0.25 : APPROACH_SECONDS;
    const progress = Math.min(1, (this.approachAge + 1e-8) / duration);
    if (!this.reducedMotion) {
      const motion = THREE.MathUtils.smoothstep(progress, 0, 1);
      this.camera.position.lerpVectors(this.from, this.to, motion);
      this.camera.quaternion.slerpQuaternions(this.fromRotation, this.toRotation, motion);
    }
    this.cover.style.opacity = String(THREE.MathUtils.smoothstep(progress, 0.22, 1));
    return progress === 1;
  }

  revealArena(delta) {
    this.revealAge += delta;
    const duration = this.reducedMotion ? 0.2 : REVEAL_SECONDS;
    const progress = Math.min(1, (this.revealAge + 1e-8) / duration);
    this.cover.style.opacity = String(1 - THREE.MathUtils.smoothstep(progress, 0, 1));
    if (progress < 1) return false;
    this.cover.remove();
    this.restoreControls();
    return true;
  }

  restoreMap() {
    this.camera.position.copy(this.from);
    this.camera.quaternion.copy(this.fromRotation);
    this.cover.remove();
    this.restoreControls();
  }

  restoreControls() {
    for (const { element, inert } of this.controls) element.inert = inert;
    this.controls.length = 0;
  }
}
