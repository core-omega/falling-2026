import * as THREE from 'three';
import { IntroScene } from './scenes/intro-scene.js';
import { IntroMusic } from './audio/intro-music.js';
import { GameAudio } from './audio/game-audio.js';

export class SceneManager {
  constructor(canvasRoot, uiRoot) {
    this.canvasRoot = canvasRoot;
    this.uiRoot = uiRoot;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = true;
    this.canvasRoot.appendChild(this.renderer.domElement);
    this.introMusic = new IntroMusic();
    this.gameAudio = new GameAudio(uiRoot);

    this.activeScene = null;
    this.suspendedScenes = [];
    this.animationFrame = 0;
    this.previousTime = 0;
    this.animate = this.animate.bind(this);
    this.resize = this.resize.bind(this);
    window.addEventListener('resize', this.resize);
  }

  async start() {
    const requestedRole = new URLSearchParams(window.location.search).get('dev');
    const roles = { create: 'creator', protect: 'creator', creator: 'creator', destroy: 'destroyer', destroyer: 'destroyer' };
    let scene;
    if (import.meta.env.DEV && Object.hasOwn(roles, requestedRole)) {
      const { createReadyArena } = await import('./scenes/ready-arena.js');
      scene = await createReadyArena(this, roles[requestedRole], { developerMode: true });
    } else {
      scene = new IntroScene(this);
    }
    this.activeScene = scene;
    await scene.enter();
    this.resize();
    this.previousTime = 0;
    this.animationFrame = window.requestAnimationFrame(this.animate);
  }

  transitionTo(scene) {
    const previousScene = this.activeScene;
    this.activeScene = scene;
    previousScene.dispose({
      preserveScene: previousScene.scene === scene.scene,
      preservePhysics: previousScene.world === scene.world
    });
    scene.enter();
  }

  pushScene(scene) {
    const previousScene = this.activeScene;
    previousScene.suspend();
    this.suspendedScenes.push(previousScene);
    this.activeScene = scene;
    scene.enter();
    this.resize();
  }

  popScene() {
    if (this.suspendedScenes.length === 0) return;
    this.activeScene.dispose();
    this.activeScene = this.suspendedScenes.pop();
    this.activeScene.resume();
    this.resize();
  }

  animate(time) {
    this.animationFrame = window.requestAnimationFrame(this.animate);
    const realElapsed = this.previousTime === 0 ? 0 : (time - this.previousTime) / 1000;
    const elapsed = Math.min(realElapsed, 0.05);
    this.previousTime = time;

    const scene = this.activeScene;
    if (!scene) return;
    scene.update(elapsed, realElapsed);
    const currentScene = this.activeScene;
    if (!currentScene) return;
    currentScene.skybox.update(currentScene.camera, elapsed, this.renderer);
    this.renderer.render(currentScene.scene, currentScene.camera);
    currentScene.renderOverlay?.(this.renderer);
  }

  resize() {
    const width = this.canvasRoot.clientWidth;
    const height = this.canvasRoot.clientHeight;
    if (!width || !height) return;
    this.renderer.setSize(width, height);
    if (this.activeScene) this.activeScene.resize(width, height);
  }

  dispose() {
    window.cancelAnimationFrame(this.animationFrame);
    window.removeEventListener('resize', this.resize);
    if (this.activeScene) {
      this.activeScene.dispose({ preserveScene: false, preservePhysics: false });
      this.activeScene = null;
    }
    for (const scene of this.suspendedScenes.reverse()) {
      scene.dispose({ preserveScene: false, preservePhysics: false });
    }
    this.suspendedScenes = [];
    this.renderer.dispose();
    this.introMusic.dispose();
    this.gameAudio.dispose();
  }
}
