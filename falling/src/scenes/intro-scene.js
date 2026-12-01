import * as THREE from 'three';
import introMarkup from '../ui/intro.html?raw';
import { Domino } from '../elements/domino.js';
import { JoltWorld } from '../physics/jolt-world.js';
import { PhysicsPoseInterpolator } from '../physics/physics-pose-interpolator.js';
import { Skybox } from '../environment/skybox.js';
import { MenuScene } from './menu-scene.js';

const FIXED_STEP = 1 / 60;
const CREDIT_FADE_EARLY_SECONDS = 2;
const SPOTLIGHT_FOLLOW_RESPONSE = 3;
const DOMINO_COUNT = 23;
const DOMINO_SPACING = 0.44;
const FIRST_DOMINO_X = -4.6;
const PLATFORM_SIZE = Object.freeze({ x: 10.4, y: 0.4, z: 2.8 });
const PLATFORM_POSITION = Object.freeze({ x: 0, y: -0.2, z: 0 });

function smoothstep(start, end, value) {
  const t = THREE.MathUtils.clamp((value - start) / (end - start), 0, 1);
  return t * t * (3 - 2 * t);
}

function getDominoAngle(domino) {
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(domino.mesh.quaternion);
  return Math.acos(THREE.MathUtils.clamp(up.y, -1, 1));
}

export class IntroScene {
  constructor(manager) {
    this.manager = manager;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x000000);
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 120);
    const chainCenterX = FIRST_DOMINO_X + ((DOMINO_COUNT - 1) * DOMINO_SPACING) / 2;
    this.cameraFocus = new THREE.Vector3(
      chainCenterX,
      Domino.DEFAULTS.size.y / 2,
      0
    );
    this.camera.position.set(chainCenterX, 7.2, 20);
    this.camera.lookAt(this.cameraFocus);
    this.skybox = new Skybox(this.scene, this.camera);
    this.spotlightOffset = new THREE.Vector3(-0.4, 4.5, 0.9);
    this.desiredSpotlightPosition = new THREE.Vector3();
    this.cameraOffset = new THREE.Vector3();
    this.desiredCameraPosition = new THREE.Vector3();
    this.world = new JoltWorld();
    this.poseInterpolator = null;
    this.dominoes = [];
    this.meshes = [];
    this.geometries = [];
    this.materials = [];
    this.platform = null;
    this.platformBody = null;
    this.platformGeometry = null;
    this.platformMaterial = null;
    this.dominoMaterial = null;
    this.introSetRemoved = false;
    this.introSetRemovalTimer = null;
    this.uiRoot = manager.uiRoot;
    this.elapsed = 0;
    this.accumulator = 0;
    this.timeScale = 1;
    this.simulationStarted = false;
    this.handleTipClick = this.startSimulation.bind(this);
    this.frontierIndex = 0;
    this.finalFallStartedAt = null;
    this.transitionStarted = false;
    this.spotlight = null;
    this.spotlightTarget = null;
    this.visualsDisposed = false;
  }

  async enter() {
    this.manager.introMusic.preload();
    this.createStage();
    await this.world.initialize();
    this.createPhysicsBodies();
    this.poseInterpolator = new PhysicsPoseInterpolator(this.world, this.dominoes);
    this.poseInterpolator.apply(0);
    this.uiRoot.innerHTML = introMarkup;
    this.creditElement = this.uiRoot.querySelector('.intro-credit');
    this.titleElement = this.uiRoot.querySelector('.falling-title');
    this.menuElement = this.uiRoot.querySelector('.menu-options');
    this.tipButton = this.uiRoot.querySelector('.tip-button');
    this.tipButton.addEventListener('click', this.handleTipClick);
  }

  startSimulation() {
    if (this.simulationStarted) return;
    this.simulationStarted = true;
    this.manager.introMusic.start();
    this.tipButton.disabled = true;
    this.tipButton.classList.add('is-hidden');
  }

  createStage() {
    const hemisphere = new THREE.HemisphereLight(0xc8d7e8, 0x090d14, 0.18);
    this.scene.add(hemisphere);

    const keyLight = new THREE.DirectionalLight(0xdce9fa, 0.08);
    keyLight.position.set(-5, 9, 6);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.left = -12;
    keyLight.shadow.camera.right = 12;
    keyLight.shadow.camera.top = 10;
    keyLight.shadow.camera.bottom = -8;
    this.scene.add(keyLight);

    const platformMaterial = new THREE.MeshStandardMaterial({
      color: '#28313c',
      roughness: 0.55,
      metalness: 0.24
    });
    this.platformMaterial = platformMaterial;
    const dominoMaterial = new THREE.MeshStandardMaterial({
      color: '#c4ccd5',
      roughness: 0.34,
      metalness: 0.12
    });
    this.dominoMaterial = dominoMaterial;
    const finalMaterial = new THREE.MeshPhysicalMaterial({
      color: '#e1e9f2',
      emissive: '#000000',
      emissiveIntensity: 0,
      roughness: 0.04,
      metalness: 0,
      ior: 1.52,
      transmission: 1,
      thickness: 0.9,
      attenuationColor: '#65738a',
      attenuationDistance: 2,
      clearcoat: 1,
      clearcoatRoughness: 0.02,
      envMap: this.skybox.environmentMap,
      envMapIntensity: 3
    });
    this.materials.push(platformMaterial, dominoMaterial, finalMaterial);

    const platformGeometry = new THREE.BoxGeometry(
      PLATFORM_SIZE.x,
      PLATFORM_SIZE.y,
      PLATFORM_SIZE.z
    );
    const platform = new THREE.Mesh(platformGeometry, platformMaterial);
    this.platform = platform;
    this.platformGeometry = platformGeometry;
    platform.position.set(
      PLATFORM_POSITION.x,
      PLATFORM_POSITION.y,
      PLATFORM_POSITION.z
    );
    platform.receiveShadow = true;
    platform.castShadow = true;
    this.scene.add(platform);
    this.meshes.push(platform);
    this.geometries.push(platformGeometry);

    const dominoGeometry = new THREE.BoxGeometry(
      Domino.DEFAULTS.size.x,
      Domino.DEFAULTS.size.y,
      Domino.DEFAULTS.size.z
    );
    this.geometries.push(dominoGeometry);
    for (let index = 0; index < DOMINO_COUNT; index += 1) {
      const domino = new Domino({
        position: new THREE.Vector3(
          FIRST_DOMINO_X + index * DOMINO_SPACING,
          Domino.DEFAULTS.size.y / 2,
          0
        ),
        chainId: 'intro',
        chainIndex: index
      });
      domino.mesh = new THREE.Mesh(
        dominoGeometry,
        index === DOMINO_COUNT - 1 ? finalMaterial : dominoMaterial
      );
      domino.mesh.position.copy(domino.pose.position);
      domino.mesh.quaternion.copy(domino.pose.rotation);
      domino.mesh.castShadow = true;
      domino.mesh.receiveShadow = true;
      this.scene.add(domino.mesh);
      this.meshes.push(domino.mesh);
      this.dominoes.push(domino);
    }

    this.spotlight = new THREE.SpotLight(0xffd49a, 22, 30, Math.PI / 9, 0.38, 1.4);
    const firstPosition = this.dominoes[0].mesh.position;
    this.spotlight.position.set(
      firstPosition.x - 0.4,
      firstPosition.y + 4.5,
      firstPosition.z + 0.9
    );
    this.spotlight.castShadow = true;
    this.spotlight.shadow.mapSize.set(1024, 1024);
    this.spotlightTarget = new THREE.Object3D();
    this.spotlightTarget.position.copy(firstPosition);
    this.scene.add(this.spotlight, this.spotlightTarget);
    this.spotlight.target = this.spotlightTarget;
  }

  createPhysicsBodies() {
    const identity = new THREE.Quaternion();
    this.platformBody = this.world.createBoxBody({
      size: PLATFORM_SIZE,
      position: PLATFORM_POSITION,
      rotation: identity,
      dynamic: false,
      friction: 0.82
    });
    for (const domino of this.dominoes) {
      domino.body = this.world.createBoxBody({
        size: domino.size,
        position: domino.pose.position,
        rotation: domino.pose.rotation,
        dynamic: true,
        friction: domino.friction,
        angularVelocity: domino.chainIndex === 0
          ? { x: 0, y: 0, z: -4.5 }
          : undefined,
        linearDamping: domino.chainIndex === DOMINO_COUNT - 1
          ? 0
          : domino.linearDamping,
        angularDamping: domino.chainIndex === DOMINO_COUNT - 1
          ? 0
          : domino.angularDamping
      });
    }
  }

  update(delta) {
    if (!this.simulationStarted) return;
    this.elapsed += delta;
    if (this.finalFallStartedAt !== null) {
      this.timeScale = THREE.MathUtils.damp(this.timeScale, 0.2, 2.2, delta);
    }

    this.accumulator += delta;
    while (this.accumulator >= FIXED_STEP) {
      this.poseInterpolator.beginStep();
      this.world.step(FIXED_STEP * this.timeScale);
      this.poseInterpolator.captureStep(this.world);
      this.accumulator -= FIXED_STEP;
    }

    this.syncDominoes(this.accumulator / FIXED_STEP);
    this.updateCamera(delta);
    this.updateOverlay();
    this.updateSpotlight(delta);
    this.maybeTransitionToMenu();
  }

  syncDominoes(alpha) {
    this.poseInterpolator.apply(alpha);
    for (const domino of this.dominoes) {
      if (getDominoAngle(domino) > 0.2) {
        this.frontierIndex = Math.max(this.frontierIndex, domino.chainIndex);
      }
    }

    const finalDomino = this.dominoes[this.dominoes.length - 1];
    if (this.finalFallStartedAt === null && getDominoAngle(finalDomino) > 0.16) {
      this.finalFallStartedAt = this.elapsed;
    }
  }

  updateCamera(delta) {
    const finalDomino = this.dominoes[this.dominoes.length - 1];
    const finalFocus = this.finalFallStartedAt !== null;
    const focusDomino = finalFocus
      ? finalDomino
      : this.dominoes[Math.min(this.frontierIndex, this.dominoes.length - 2)];
    const targetFocus = focusDomino.mesh.position;
    const closeup = finalFocus
      ? smoothstep(0, 1.6, this.elapsed - this.finalFallStartedAt)
      : 0;
    this.cameraFocus.lerp(
      targetFocus,
      1 - Math.exp(-delta * (finalFocus ? 1.7 : 1.25))
    );
    this.cameraOffset.set(
      0,
      THREE.MathUtils.lerp(3.8, 1.6, closeup),
      THREE.MathUtils.lerp(10.5, 4.5, closeup)
    );
    this.desiredCameraPosition.copy(this.cameraFocus).add(this.cameraOffset);
    this.camera.position.lerp(
      this.desiredCameraPosition,
      1 - Math.exp(-delta * 1.8)
    );
    this.camera.lookAt(this.cameraFocus);
    this.camera.fov = THREE.MathUtils.lerp(42, 30, closeup);
    this.camera.updateProjectionMatrix();
  }

  updateOverlay() {
    const creditIn = smoothstep(0.55, 1.3, this.elapsed);
    const creditOut = this.finalFallStartedAt === null
      ? 1
      : 1 - smoothstep(
        0.15,
        1.1,
        this.elapsed - this.finalFallStartedAt + CREDIT_FADE_EARLY_SECONDS
      );
    this.creditElement.style.opacity = String(creditIn * creditOut);

    if (this.finalFallStartedAt === null) return;
    const finalPhaseTime = this.elapsed - this.finalFallStartedAt;
    const titleOpacity = smoothstep(0.35, 1.2, finalPhaseTime);
    this.titleElement.style.opacity = String(titleOpacity);
    this.menuElement.style.opacity = String(smoothstep(1.0, 2.0, finalPhaseTime));
  }

  updateSpotlight(delta) {
    const targetDomino = this.finalFallStartedAt === null
      ? this.dominoes[Math.min(this.frontierIndex, this.dominoes.length - 2)]
      : this.dominoes[this.dominoes.length - 1];
    const target = targetDomino.mesh.position;
    const desiredPosition = this.desiredSpotlightPosition.copy(target).add(this.spotlightOffset);
    const response = 1 - Math.exp(-delta * SPOTLIGHT_FOLLOW_RESPONSE);
    this.spotlightTarget.position.lerp(target, response);
    this.spotlight.position.lerp(desiredPosition, response);
    const targetIntensity = this.finalFallStartedAt === null ? 22 : 38;
    this.spotlight.intensity = THREE.MathUtils.damp(
      this.spotlight.intensity,
      targetIntensity,
      2.1,
      delta
    );
  }

  maybeTransitionToMenu() {
    if (this.transitionStarted || this.finalFallStartedAt === null) return;
    const finalDomino = this.dominoes[this.dominoes.length - 1];
    if (finalDomino.mesh.position.y > -1.8
      || this.elapsed - this.finalFallStartedAt < 1.8) return;

    this.transitionStarted = true;
    this.manager.transitionTo(new MenuScene({
      manager: this.manager,
      scene: this.scene,
      camera: this.camera,
      cameraFocus: this.cameraFocus,
      skybox: this.skybox,
      world: this.world,
      poseInterpolator: this.poseInterpolator,
      accumulator: this.accumulator,
      dominoes: this.dominoes,
      spotlight: this.spotlight,
      scheduleIntroSetRemoval: (delay) => this.scheduleIntroSetRemoval(delay),
      disposeVisuals: () => this.disposeVisuals()
    }));
  }

  scheduleIntroSetRemoval(delay) {
    if (this.introSetRemoved || this.introSetRemovalTimer !== null) return;
    this.introSetRemovalTimer = window.setTimeout(() => {
      this.introSetRemovalTimer = null;
      this.removeIntroSet();
    }, delay);
  }

  removeIntroSet() {
    if (this.introSetRemoved) return;
    this.introSetRemoved = true;

    const finalDomino = this.dominoes[this.dominoes.length - 1];
    const removedDominoes = this.dominoes.slice(0, -1);
    const removedMeshes = new Set([
      this.platform,
      ...removedDominoes.map((domino) => domino.mesh)
    ]);
    for (const domino of removedDominoes) {
      this.world.removeBody(domino.body);
      this.scene.remove(domino.mesh);
    }
    this.dominoes.splice(0, removedDominoes.length);
    this.poseInterpolator.samples = this.poseInterpolator.samples.filter(
      (sample) => sample.body === finalDomino
    );
    const retainedMeshes = this.meshes.filter((mesh) => !removedMeshes.has(mesh));
    this.meshes.splice(0, this.meshes.length, ...retainedMeshes);

    this.world.removeBody(this.platformBody);
    this.scene.remove(this.platform);
    this.platformGeometry.dispose();
    this.platformMaterial.dispose();
    this.dominoMaterial.dispose();
    this.geometries.splice(
      this.geometries.indexOf(this.platformGeometry),
      1
    );
    this.materials.splice(this.materials.indexOf(this.platformMaterial), 1);
    this.materials.splice(this.materials.indexOf(this.dominoMaterial), 1);
    this.platform = null;
    this.platformBody = null;
    this.platformGeometry = null;
    this.platformMaterial = null;
    this.dominoMaterial = null;
  }

  resize(width, height) {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  disposeVisuals() {
    if (this.visualsDisposed) return;
    this.visualsDisposed = true;
    if (this.introSetRemovalTimer !== null) {
      window.clearTimeout(this.introSetRemovalTimer);
      this.introSetRemovalTimer = null;
    }
    this.skybox.dispose();
    for (const mesh of this.meshes) this.scene.remove(mesh);
    this.scene.clear();
    for (const geometry of this.geometries) geometry.dispose();
    for (const material of this.materials) material.dispose();
  }

  dispose({ preserveScene, preservePhysics }) {
    this.tipButton?.removeEventListener('click', this.handleTipClick);
    if (!preservePhysics) this.world.dispose();
    if (!preserveScene) this.disposeVisuals();
  }
}
