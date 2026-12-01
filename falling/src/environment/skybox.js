import * as THREE from 'three';
import vertexShader from '../shaders/skybox.vert?raw';
import fragmentShader from '../shaders/skybox.frag?raw';

const ENVIRONMENT_MAP_SIZE = 256;
const ENVIRONMENT_UPDATE_INTERVAL = 0.5;

export class Skybox {
  constructor(scene, camera) {
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 }
      },
      vertexShader,
      fragmentShader,
      side: THREE.BackSide,
      depthTest: false,
      depthWrite: false
    });
    this.mesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      this.material
    );
    this.mesh.scale.setScalar(camera.far * 0.75);
    this.mesh.renderOrder = -1;
    this.mesh.frustumCulled = false;
    this.mesh.position.copy(camera.position);
    scene.add(this.mesh);

    this.environmentRenderTarget = new THREE.WebGLCubeRenderTarget(ENVIRONMENT_MAP_SIZE, {
      type: THREE.HalfFloatType,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter
    });
    this.environmentCamera = new THREE.CubeCamera(
      0.1,
      camera.far,
      this.environmentRenderTarget
    );
    this.environmentMap = this.environmentRenderTarget.texture;
    this.environmentScene = new THREE.Scene();
    this.environmentSkybox = this.mesh.clone();
    this.environmentSkybox.position.set(0, 0, 0);
    this.environmentScene.add(this.environmentSkybox);
    this.environmentUpdateElapsed = ENVIRONMENT_UPDATE_INTERVAL;
  }

  update(camera, delta, renderer) {
    this.mesh.position.copy(camera.position);
    this.material.uniforms.uTime.value += delta;
    this.environmentUpdateElapsed += delta;
    if (this.environmentUpdateElapsed >= ENVIRONMENT_UPDATE_INTERVAL) {
      this.environmentUpdateElapsed -= ENVIRONMENT_UPDATE_INTERVAL;
      this.environmentCamera.update(renderer, this.environmentScene);
    }
  }

  dispose() {
    this.mesh.removeFromParent();
    this.environmentSkybox.removeFromParent();
    this.environmentRenderTarget.dispose();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
