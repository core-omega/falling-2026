import * as THREE from 'three';
import { createDemo } from './demos/index.js';
import { PhysicsWorld } from './physics-world.js';
import { DominoScene } from './domino-scene.js';
import { DominoMusic } from './domino-music.js';

export class DominoGame {
  constructor() {
    this.root = document.querySelector('#canvas-root');
    this.view = new DominoScene(this.root);
    this.music = new DominoMusic();
    this.loading = document.querySelector('#loading');
    this.startButton = document.querySelector('#start');
    this.resetButton = document.querySelector('#reset');
    this.engineSelect = document.querySelector('#physics-engine');
    this.layoutSelect = document.querySelector('#layout-select');
    this.statusLabel = document.querySelector('#status');
    this.counter = document.querySelector('#counter');
    this.counterTotal = document.querySelector('#counter-total');
    this.layoutDescription = document.querySelector('#layout-description');
    this.cpuValue = document.querySelector('#cpu-value');
    this.cpuFill = document.querySelector('#cpu-fill');

    this.dominoes = [];
    this.layoutSurfaces = [];
    this.pivots = [];
    this.balls = [];
    this.starters = [];
    this.ground = null;
    this.cameraConfig = null;
    this.layoutDescriptionText = '';
    this.physics = null;
    this.activeEngine = 'jolt';
    this.activeLayout = 'line';
    this.physicsReady = false;
    this.engineChangeInProgress = false;
    this.isRunning = false;
    this.fallenCount = 0;
    this.accumulator = 0;
    this.previousTime = 0;
    this.physicsCpuMilliseconds = 0;
    this.cpuSampleStartedAt = 0;
    this.animationFrame = 0;

    this.animate = this.animate.bind(this);
    this.resize = this.resize.bind(this);
    this.startButton.disabled = true;
    this.resetButton.disabled = true;
    this.engineSelect.disabled = true;
    this.layoutSelect.disabled = true;
    this.startButton.addEventListener('click', () => this.startChain());
    this.resetButton.addEventListener('click', () => this.resetChain());
    this.engineSelect.addEventListener('change', () => this.changeSimulation());
    this.layoutSelect.addEventListener('change', () => this.changeSimulation());
    window.addEventListener('resize', this.resize);
    window.addEventListener('beforeunload', () => this.dispose());
  }

  setStatus(message) {
    this.statusLabel.textContent = message;
  }

  updateCounter() {
    this.counter.textContent = String(this.fallenCount).padStart(3, '0');
  }

  resetCpuEstimate() {
    this.physicsCpuMilliseconds = 0;
    this.cpuSampleStartedAt = performance.now();
    this.cpuValue.textContent = 'IDLE';
    this.cpuFill.style.width = '0%';
  }

  updateCpuEstimate(now) {
    if (!this.isRunning) {
      if (this.cpuValue.textContent !== 'IDLE') this.resetCpuEstimate();
      return;
    }

    const sampleDuration = now - this.cpuSampleStartedAt;
    if (sampleDuration < 500) return;

    const utilization = Math.min(100, (this.physicsCpuMilliseconds / sampleDuration) * 100);
    this.cpuValue.textContent = `~${Math.round(utilization)}%`;
    this.cpuFill.style.width = `${utilization}%`;
    this.physicsCpuMilliseconds = 0;
    this.cpuSampleStartedAt = now;
  }

  resetChain() {
    if (!this.physicsReady) return;

    for (const domino of this.dominoes) {
      this.physics.setTransform(domino.body, domino.pose.position, domino.pose.rotation);
      domino.fallen = false;
    }
    for (const pivot of this.pivots) {
      this.physics.setTransform(pivot.body, pivot.pose.position, pivot.pose.rotation);
    }
    for (const ball of this.balls) {
      this.physics.setTransform(ball.body, ball.pose.position, ball.pose.rotation);
    }

    this.isRunning = false;
    this.music.stop();
    this.fallenCount = 0;
    this.updateCounter();
    this.resetCpuEstimate();
    this.startButton.disabled = false;
    this.setStatus('Ready to topple');
  }

  startChain() {
    if (this.isRunning || this.dominoes.length === 0 || !this.physicsReady) return;

    try {
      this.music.start();
    } catch (error) {
      console.error('Unable to start domino music.', error);
    }

    this.isRunning = true;
    this.physicsCpuMilliseconds = 0;
    this.cpuSampleStartedAt = performance.now();
    this.cpuValue.textContent = '~0%';
    this.cpuFill.style.width = '0%';
    const angle = -20 * Math.PI / 180;
    const localTip = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 0, 1),
      angle
    );

    for (const domino of this.starters) {
      const position = domino.pose.position.clone();
      position.y = domino.pose.position.y - domino.size.y / 2
        + domino.size.x / 2 * Math.abs(Math.sin(angle))
        + domino.size.y / 2 * Math.cos(angle);
      const rotation = domino.pose.rotation.clone().multiply(localTip);
      this.physics.setTransform(domino.body, position, rotation);
      const angularVelocity = new THREE.Vector3(0, 0, -2)
        .applyQuaternion(domino.pose.rotation);
      this.physics.setAngularVelocity(domino.body, angularVelocity);
    }
    this.startButton.disabled = true;
    this.setStatus('Chain in motion');
  }

  resize() {
    this.view.resize();
  }

  updateDominoMeshes() {
    const up = new THREE.Vector3(0, 1, 0);

    for (const domino of this.dominoes) {
      this.view.syncMesh(domino.mesh, domino.body, this.physics);
      up.set(0, 1, 0).applyQuaternion(domino.mesh.quaternion);

      if (!domino.fallen && up.y < Math.cos(domino.toppleAngleRadians)) {
        domino.fallen = true;
        this.fallenCount += 1;
      }
    }

    for (const pivot of this.pivots) {
      this.view.syncMesh(pivot.mesh, pivot.body, this.physics);
    }
    for (const ball of this.balls) {
      this.view.syncMesh(ball.mesh, ball.body, this.physics);
    }

    this.updateCounter();
    if (this.isRunning && this.fallenCount === this.dominoes.length) {
      this.setStatus('All dominoes toppled');
    }
  }

  animate(time) {
    this.animationFrame = window.requestAnimationFrame(this.animate);
    const elapsed = this.previousTime === 0
      ? 0
      : Math.min((time - this.previousTime) / 1000, 0.1);
    this.previousTime = time;
    if (this.isRunning) {
      this.accumulator += elapsed;

      while (this.accumulator >= PhysicsWorld.FIXED_STEP) {
        const stepStartedAt = performance.now();
        this.physics.step();
        this.physicsCpuMilliseconds += performance.now() - stepStartedAt;
        this.accumulator -= PhysicsWorld.FIXED_STEP;
      }
      const impacts = this.physics.consumeDominoImpacts();
      if (impacts.length > 0) this.music.registerStrikes(impacts);
    } else {
      this.accumulator = 0;
    }

    this.updateDominoMeshes();
    this.updateCpuEstimate(time);
    this.view.render();
  }

  updateLayoutPresentation() {
    this.view.setLayoutPresentation(this.ground, this.cameraConfig);
    this.counterTotal.textContent = `/ ${this.dominoes.length}`;
    this.layoutDescription.textContent = this.layoutDescriptionText;
  }

  setLayout(layout) {
    this.view.clearLayout();
    const demo = createDemo(layout);
    this.activeLayout = layout;
    this.dominoes = demo.dominoes;
    this.layoutSurfaces = demo.surfaces;
    this.pivots = demo.pivots;
    this.balls = demo.balls;
    this.starters = demo.starters;
    this.ground = demo.ground;
    this.cameraConfig = demo.camera;
    this.layoutDescriptionText = demo.description;

    for (const domino of this.dominoes) this.view.createDomino(domino);
    for (const pivot of this.pivots) this.view.createPivotVisual(pivot);
    for (const ball of this.balls) this.view.createBall(ball);
    for (const surface of this.layoutSurfaces) {
      this.view.createSurface(surface);
    }
    this.updateLayoutPresentation();
  }

  async createPhysics(engine) {
    const nextPhysics = new PhysicsWorld({
      engine,
      ground: this.ground,
      surfaces: this.layoutSurfaces,
      dominoes: this.dominoes,
      pivots: this.pivots,
      balls: this.balls
    });
    try {
      await nextPhysics.initialize();
      this.physics = nextPhysics;
      this.physicsReady = true;
    } catch (error) {
      nextPhysics.dispose();
      throw error;
    }
  }

  disposePhysics() {
    this.physicsReady = false;
    this.music.stop();
    if (this.physics) {
      this.physics.dispose();
      this.physics = null;
    }
  }

  resetRunState() {
    this.isRunning = false;
    this.fallenCount = 0;
    for (const domino of this.dominoes) domino.fallen = false;
    this.updateCounter();
    this.resetCpuEstimate();
    this.updateDominoMeshes();
    this.setStatus('Ready to topple');
  }

  async changeSimulation() {
    const nextEngine = this.engineSelect.value;
    const nextLayout = this.layoutSelect.value;
    if (this.engineChangeInProgress
      || (nextEngine === this.activeEngine
        && nextLayout === this.activeLayout
        && this.physicsReady)) return;

    const previousEngine = this.activeEngine;
    const previousLayout = this.activeLayout;
    this.engineChangeInProgress = true;
    this.engineSelect.disabled = true;
    this.layoutSelect.disabled = true;
    this.startButton.disabled = true;
    this.resetButton.disabled = true;
    window.cancelAnimationFrame(this.animationFrame);
    this.animationFrame = 0;
    this.setStatus('Rebuilding simulation');
    this.disposePhysics();

    try {
      this.activeEngine = nextEngine;
      if (nextLayout !== this.activeLayout) this.setLayout(nextLayout);
      await this.createPhysics(this.activeEngine);
      this.resetRunState();
    } catch (error) {
      console.error(`Unable to apply ${nextLayout} layout with ${nextEngine}.`, error);
      this.disposePhysics();
      this.activeEngine = previousEngine;
      if (this.activeLayout !== previousLayout) this.setLayout(previousLayout);
      this.engineSelect.value = previousEngine;
      this.layoutSelect.value = previousLayout;
      try {
        await this.createPhysics(previousEngine);
        this.resetRunState();
        this.setStatus('Couldn’t apply selection; restored previous simulation');
      } catch (restoreError) {
        console.error(`Unable to restore ${previousEngine}.`, restoreError);
        this.loading.textContent = 'Couldn’t load the physics engine. Check the browser console for details.';
        this.loading.classList.remove('is-hidden');
        this.setStatus('Couldn’t load the physics engine');
      }
    } finally {
      this.engineChangeInProgress = false;
      this.engineSelect.disabled = false;
      this.layoutSelect.disabled = false;
      this.startButton.disabled = !this.physicsReady;
      this.resetButton.disabled = !this.physicsReady;
      if (this.physicsReady) {
        this.accumulator = 0;
        this.previousTime = 0;
        this.animationFrame = window.requestAnimationFrame(this.animate);
      }
    }
  }

  async initialize() {
    this.setLayout(this.activeLayout);
    await this.createPhysics(this.activeEngine);
    this.loading.classList.add('is-hidden');
    this.engineSelect.disabled = false;
    this.layoutSelect.disabled = false;
    this.startButton.disabled = false;
    this.resetButton.disabled = false;
    this.resize();
    this.previousTime = 0;
    this.animationFrame = window.requestAnimationFrame(this.animate);
  }

  reportInitializationError(error) {
    console.error('Unable to initialize the domino simulation.', error);
    this.loading.textContent = 'Couldn’t load the physics engine. Check the browser console for details.';
    this.setStatus('Couldn’t load the physics engine');
  }

  dispose() {
    window.cancelAnimationFrame(this.animationFrame);
    window.removeEventListener('resize', this.resize);
    this.view.dispose();
    this.disposePhysics();
  }
}
