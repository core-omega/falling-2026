import * as THREE from 'three';

const FIXED_STEP = 1 / 60;
const MENU_TIME_SCALE = 0.2;
const CAMERA_FOLLOW_RESPONSE = 8;
const CAMERA_POSITION_RESPONSE = 8;
const CAMERA_LOOKAHEAD_SECONDS = 0.13;

export class FallingBackdrop {
  constructor({
    camera,
    cameraFocus,
    world,
    poseInterpolator,
    accumulator,
    dominoes,
    spotlight
  }) {
    this.camera = camera;
    this.cameraFocus = cameraFocus;
    this.world = world;
    this.poseInterpolator = poseInterpolator;
    this.accumulator = accumulator;
    this.dominoes = dominoes;
    this.spotlight = spotlight;
    this.cameraTarget = new THREE.Vector3();
    this.cameraVelocity = new THREE.Vector3();
    this.desiredCameraPosition = new THREE.Vector3();
    this.spotlightOffset = new THREE.Vector3(-0.4, 4.5, 0.9);
    this.desiredSpotlightPosition = new THREE.Vector3();
    this.cameraOffset = this.camera.position.clone().sub(this.cameraFocus);
    this.timeScale = MENU_TIME_SCALE;
    this.cameraPositionLocked = false;
  }

  update(delta) {
    this.accumulator += delta;
    while (this.accumulator >= FIXED_STEP) {
      this.poseInterpolator.beginStep();
      this.world.step(FIXED_STEP * this.timeScale);
      this.poseInterpolator.captureStep(this.world);
      this.accumulator -= FIXED_STEP;
    }
    this.poseInterpolator.apply(this.accumulator / FIXED_STEP);
    this.syncCameraAndSpotlight(delta);
  }

  syncCameraAndSpotlight(delta) {
    const finalDomino = this.dominoes[this.dominoes.length - 1];
    const focus = finalDomino.mesh.position;
    const velocity = finalDomino.body.GetLinearVelocity();
    this.cameraVelocity.set(
      velocity.GetX(),
      velocity.GetY(),
      velocity.GetZ()
    );
    this.cameraTarget.copy(focus).addScaledVector(
      this.cameraVelocity,
      this.timeScale * CAMERA_LOOKAHEAD_SECONDS
    );
    this.cameraFocus.lerp(
      this.cameraTarget,
      1 - Math.exp(-delta * CAMERA_FOLLOW_RESPONSE)
    );
    if (!this.cameraPositionLocked) {
      this.desiredCameraPosition.copy(this.cameraFocus).add(this.cameraOffset);
      this.camera.position.lerp(
        this.desiredCameraPosition,
        1 - Math.exp(-delta * CAMERA_POSITION_RESPONSE)
      );
    }
    this.camera.lookAt(this.cameraFocus);

    const response = 1 - Math.exp(-delta * 2.4);
    this.spotlight.target.position.lerp(focus, response);
    this.desiredSpotlightPosition.copy(focus).add(this.spotlightOffset);
    this.spotlight.position.lerp(this.desiredSpotlightPosition, response);
  }

  resize(width, height) {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }
}
