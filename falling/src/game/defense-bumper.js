import * as THREE from 'three';
import { BUMPER_MIN_OFFSET, BUMPER_RANGE, inArena, SHOT_HEIGHT, SHOT_RADIUS, TARGET } from './arena-layout.js';

export const BUMPER_RECOVERY_SECONDS = 3;
const RADIUS = 0.7;
const BLUE = '#6fe7ff';
const OFFLINE = '#526576';

export class DefenseBumper {
  constructor(scene, physics, profile, obstacles) {
    this.physics = physics;
    this.profile = profile;
    this.obstacles = obstacles;
    this.body = null;
    this.pointer = null;
    this.remaining = 0;
    this.direction = new THREE.Vector3();
    this.candidate = new THREE.Vector3();
    this.offset = new THREE.Vector3();
    this.inverse = new THREE.Quaternion();
    this.mesh = new THREE.Group();
    this.mesh.position.set(1.7, SHOT_HEIGHT, TARGET.z + 4.8);
    this.shell = new THREE.Mesh(new THREE.SphereGeometry(RADIUS, 24, 14),
      new THREE.MeshStandardMaterial({ color: '#266e8e', emissive: '#1c7ea6', emissiveIntensity: 0.04 }));
    this.halo = new THREE.Mesh(new THREE.TorusGeometry(RADIUS, 0.061, 9, 32),
      new THREE.MeshBasicMaterial({ color: OFFLINE, toneMapped: false }));
    this.halo.rotation.x = -Math.PI / 2;
    this.mesh.add(this.shell, this.halo);
    scene.add(this.mesh);
    for (const depth of [4.8, 3.6, 2.5, 5.45]) {
      const z = TARGET.z + depth;
      const x = [1.7, -1.7, 0, 3, -3].find((position) => this.canStand(position, z));
      if (x === undefined) continue;
      this.mesh.position.set(x, SHOT_HEIGHT, z);
      this.activate();
      break;
    }
  }

  activate() {
    this.body = this.physics.createSphereBody({
      radius: RADIUS, position: this.mesh.position, dynamic: false, kinematic: true, restitution: 0.98
    });
    this.pointer = this.physics.bodyPointer(this.body);
    this.shell.material.emissiveIntensity = 0.65;
    this.halo.material.color.set(BLUE);
  }

  disable() {
    if (!this.body) return false;
    this.physics.removeBody(this.body);
    this.body = null;
    this.pointer = null;
    this.remaining = BUMPER_RECOVERY_SECONDS;
    this.shell.material.emissiveIntensity = 0.04;
    this.halo.material.color.set(OFFLINE);
    return true;
  }

  canStand(x, z) {
    const dx = x - TARGET.x;
    const dz = z - TARGET.z;
    if (dz < BUMPER_MIN_OFFSET || dx * dx + dz * dz > BUMPER_RANGE ** 2
      || !inArena(x, z, this.profile, RADIUS + 0.12)) return false;
    for (const item of this.obstacles) {
      const { mesh, geometry } = item;
      const { radius, width, depth } = geometry.parameters;
      if (radius !== undefined) {
        if (Math.hypot(x - mesh.position.x, z - mesh.position.z) < RADIUS + radius) return false;
        continue;
      }
      this.inverse.copy(mesh.quaternion).invert();
      this.offset.set(x - mesh.position.x, 0, z - mesh.position.z).applyQuaternion(this.inverse);
      const dx = Math.max(Math.abs(this.offset.x) - width / 2, 0);
      const dz = Math.max(Math.abs(this.offset.z) - depth / 2, 0);
      if (dx * dx + dz * dz < RADIUS * RADIUS) return false;
    }
    return true;
  }

  update(step, speed, shots) {
    if (!this.body) {
      this.remaining = Math.max(0, this.remaining - step);
      if (this.remaining > 0 || !this.canStand(this.mesh.position.x, this.mesh.position.z)) return;
      const overlapping = shots.some(({ mesh }) =>
        mesh.position.distanceToSquared(this.mesh.position) < (RADIUS + SHOT_RADIUS) ** 2);
      if (!overlapping) this.activate();
      return;
    }
    const { x, z } = this.mesh.position;
    const distance = speed * step;
    this.candidate.copy(this.mesh.position);
    if (this.canStand(x + this.direction.x * distance, z)) this.candidate.x += this.direction.x * distance;
    if (this.canStand(this.candidate.x, z + this.direction.z * distance)) this.candidate.z += this.direction.z * distance;
    this.physics.moveKinematic(this.body, this.candidate, step);
  }

  sync() {
    if (!this.body) return;
    const { position } = this.physics.getTransform(this.body);
    this.mesh.position.set(position.x, position.y, position.z);
  }

  dispose() {
    this.physics.removeBody(this.body);
    this.mesh.removeFromParent();
    for (const mesh of [this.shell, this.halo]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}
