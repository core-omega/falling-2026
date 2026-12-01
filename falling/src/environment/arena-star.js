import * as THREE from 'three';
import starVertexShader from '../shaders/star.vert?raw';
import starFragmentShader from '../shaders/star.frag?raw';

const STAR_RADIUS = 1.8;
const STAR_RISE_SECONDS = 2.2;
const STAR_LIGHT_INTENSITY = 24;

export class ArenaStar {
  constructor(scene, { x, z, surfaceTop, color }) {
    this.scene = scene;
    this.elapsed = 0;
    this.startPosition = new THREE.Vector3(x, surfaceTop - STAR_RADIUS * 0.55, z);
    this.endPosition = new THREE.Vector3(x, surfaceTop + STAR_RADIUS, z);

    this.geometry = new THREE.SphereGeometry(STAR_RADIUS, 64, 48);
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(color) }
      },
      vertexShader: starVertexShader,
      fragmentShader: starFragmentShader,
      toneMapped: false
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.position.copy(this.startPosition);
    this.mesh.scale.setScalar(0.08);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;

    this.light = new THREE.PointLight(color, 0, 38, 2);
    this.light.position.copy(this.startPosition);
    this.scene.add(this.mesh, this.light);
  }

  update(delta) {
    this.elapsed = Math.min(this.elapsed + delta, STAR_RISE_SECONDS);
    const progress = this.elapsed / STAR_RISE_SECONDS;
    const eased = 1 - ((1 - progress) ** 3);

    this.mesh.position.lerpVectors(this.startPosition, this.endPosition, eased);
    this.mesh.scale.setScalar(THREE.MathUtils.lerp(0.08, 1, eased));
    this.mesh.rotation.y += delta * 0.12;
    this.mesh.rotation.z += delta * 0.035;
    this.material.uniforms.uTime.value += delta;
    this.light.position.copy(this.mesh.position);
    this.light.intensity = STAR_LIGHT_INTENSITY * eased;
  }

  get hasAppeared() {
    return this.elapsed >= STAR_RISE_SECONDS;
  }

  dispose() {
    this.scene.remove(this.mesh, this.light);
    this.geometry.dispose();
    this.material.dispose();
  }
}
