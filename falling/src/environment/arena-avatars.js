import * as THREE from 'three';
import { DEFAULT_AVATAR_HEALTH } from '../game/system-config.js';

const BLUE = 0x37a9ff;
const RED = 0xff3047;
const REVEAL_SECONDS = 1.5;
export const AVATAR_SPEEDS = Object.freeze({ creator: 1.5, destroyer: 2.5 });
const AVATAR_SCALE = 0.65;
const AVATAR_MARGIN = 1.0;
export const AVATAR_DEATH_SECONDS = 2.35;

export class ArenaAvatars {
  constructor(scene, center, surfaceTop, { protectHealth = DEFAULT_AVATAR_HEALTH, destroyHealth = DEFAULT_AVATAR_HEALTH } = {}) {
    this.scene = scene;
    this.elapsed = 0;
    this.geometries = [];
    this.materials = [];
    this.root = new THREE.Group();
    this.root.position.set(center.x, surfaceTop, center.z);
    this.states = {
      creator: { health: protectHealth, maxHealth: protectHealth, destination: null },
      destroyer: { health: destroyHealth, maxHealth: destroyHealth, destination: null }
    };

    const material = (color, opacity = 1) => {
      const result = new THREE.MeshBasicMaterial({
        color, transparent: opacity < 1, opacity,
        blending: opacity < 1 ? THREE.AdditiveBlending : THREE.NormalBlending,
        depthWrite: opacity === 1, toneMapped: false
      });
      this.materials.push(result);
      return result;
    };
    const mesh = (geometry, meshMaterial, parent) => {
      this.geometries.push(geometry);
      const result = new THREE.Mesh(geometry, meshMaterial);
      parent.add(result);
      return result;
    };

    this.protect = new THREE.Group();
    this.protect.position.set(-23, 0, 0);
    this.protect.scale.setScalar(AVATAR_SCALE);
    this.root.add(this.protect);
    const protectCore = mesh(new THREE.CylinderGeometry(0.72, 0.82, 2.2, 32), material(BLUE), this.protect);
    protectCore.position.y = 1.1;
    const protectGlow = mesh(new THREE.CylinderGeometry(1.05, 1.15, 2.4, 32, 1, true), material(BLUE, 0.16), this.protect);
    protectGlow.position.y = 1.1;
    this.halo = mesh(new THREE.TorusGeometry(0.9, 0.075, 10, 48), material(0xb9edff), this.protect);
    this.halo.rotation.x = Math.PI / 2;
    this.halo.position.y = 2.85;
    const haloGlow = mesh(new THREE.TorusGeometry(0.9, 0.19, 10, 48), material(BLUE, 0.2), this.protect);
    this.halo.add(haloGlow);
    const protectLight = new THREE.PointLight(BLUE, 8, 8, 2);
    protectLight.position.y = 1.5;
    this.protect.add(protectLight);

    this.destroy = new THREE.Group();
    this.destroy.position.set(23, 0, 0);
    this.destroy.scale.setScalar(AVATAR_SCALE);
    this.root.add(this.destroy);
    const destroyCore = mesh(new THREE.SphereGeometry(0.75, 32, 24), material(RED), this.destroy);
    destroyCore.position.y = 1.35;
    const destroyGlow = mesh(new THREE.SphereGeometry(1.1, 24, 16), material(RED, 0.15), this.destroy);
    destroyGlow.position.y = 1.35;
    this.cubes = new THREE.Group();
    this.cubes.position.y = 1.35;
    this.destroy.add(this.cubes);
    const cubeGeometry = new THREE.BoxGeometry(0.38, 0.38, 0.38);
    this.geometries.push(cubeGeometry);
    const cubeMaterial = material(0xffa4ad);
    for (let index = 0; index < 3; index += 1) {
      const cube = new THREE.Mesh(cubeGeometry, cubeMaterial);
      const angle = index * Math.PI * 2 / 3;
      cube.position.set(Math.cos(angle) * 1.35, 0, Math.sin(angle) * 1.35);
      this.cubes.add(cube);
    }
    const destroyLight = new THREE.PointLight(RED, 8, 8, 2);
    destroyLight.position.y = 1.35;
    this.destroy.add(destroyLight);

    this.groups = { creator: this.protect, destroyer: this.destroy };
    this.visuals = {
      creator: { core: protectCore, glow: protectGlow, light: protectLight },
      destroyer: { core: destroyCore, glow: destroyGlow, light: destroyLight }
    };
    this.debrisGeometry = new THREE.OctahedronGeometry(0.15);
    this.deathRingGeometry = new THREE.RingGeometry(0.86, 1, 56);
    this.geometries.push(this.debrisGeometry, this.deathRingGeometry);
    this.selectionRing = mesh(new THREE.RingGeometry(0.96, 1.04, 48), material(0xffffff, 0.8), this.root);
    this.selectionRing.rotation.x = -Math.PI / 2;
    this.selectionRing.position.y = 0.04;
    this.selectionRing.visible = false;
    this.selectedRole = null;

    this.targetMarker = new THREE.Group();
    this.root.add(this.targetMarker);
    const targetRing = mesh(new THREE.RingGeometry(0.55, 0.64, 48), material(0xffffff, 0.85), this.targetMarker);
    targetRing.rotation.x = -Math.PI / 2;
    targetRing.position.y = 0.05;
    const targetCenter = mesh(new THREE.CircleGeometry(0.12, 20), material(0xffffff, 0.85), this.targetMarker);
    targetCenter.rotation.x = -Math.PI / 2;
    targetCenter.position.y = 0.055;
    this.targetMaterial = targetRing.material;
    this.targetCenterMaterial = targetCenter.material;
    this.targetMarker.visible = false;
    this.targetRole = null;

    this.root.scale.setScalar(0.001);
    this.scene.add(this.root);
  }

  update(delta, protectSpeed = 1) {
    this.elapsed += delta;
    const progress = Math.min(this.elapsed / REVEAL_SECONDS, 1);
    this.root.scale.setScalar(Math.max(0.001, 1 - (1 - progress) ** 3));
    if (!this.states.creator.death) this.halo.position.y = 2.85 + Math.sin(this.elapsed * 1.5) * 0.12;
    if (!this.states.destroyer.death) {
      this.cubes.rotation.y += delta * 0.7;
      for (const cube of this.cubes.children) {
        cube.rotation.x += delta * 0.7;
        cube.rotation.z += delta * 0.5;
      }
    }
    for (const [role, state] of Object.entries(this.states)) {
      if (state.death) this.updateDeath(role, state.death, delta);
      else if (state.hit > 0) {
        state.hit = Math.max(0, state.hit - delta);
        this.visuals[role].glow.scale.setScalar(1 + state.hit * 2);
      }
      if (!state.destination) continue;
      const position = this.groups[role].position;
      const distance = position.distanceTo(state.destination);
      const step = AVATAR_SPEEDS[role] * delta * (role === 'creator' ? protectSpeed : 1);
      if (distance <= step) {
        position.copy(state.destination);
        state.destination = null;
        if (this.targetRole === role) {
          this.targetMarker.visible = false;
          this.targetRole = null;
        }
      } else {
        position.lerp(state.destination, step / distance);
      }
    }
    if (this.selectedRole) {
      const position = this.groups[this.selectedRole].position;
      this.selectionRing.position.set(position.x, 0.04, position.z);
    }
  }

  select(role) {
    if (role && this.states[role]?.health === 0) role = null;
    this.selectedRole = role;
    this.selectionRing.visible = Boolean(role);
    if (role) this.selectionRing.material.color.setHex(role === 'creator' ? BLUE : RED);
  }

  moveTo(role, worldPosition, arenaSize, mark = true) {
    if (this.elapsed < REVEAL_SECONDS || !this.states[role]?.health) return false;
    const position = this.root.worldToLocal(worldPosition.clone());
    const halfWidth = arenaSize.x / 2 - AVATAR_MARGIN;
    const halfDepth = arenaSize.z / 2 - AVATAR_MARGIN;
    if (Math.abs(position.x) > halfWidth || Math.abs(position.z) > halfDepth) return false;
    position.y = 0;
    this.states[role].destination = position;
    if (!mark) return true;
    this.targetRole = role;
    this.targetMarker.position.copy(position);
    const color = role === 'creator' ? BLUE : RED;
    this.targetMaterial.color.setHex(color);
    this.targetCenterMaterial.color.setHex(color);
    this.targetMarker.visible = true;
    return true;
  }

  stop(role) {
    if (!this.states[role]) return;
    this.states[role].destination = null;
    if (this.targetRole === role) {
      this.targetMarker.visible = false;
      this.targetRole = null;
    }
  }

  damage(role, amount = 1) {
    const state = this.states[role];
    if (!state.health) return 0;
    state.health = Math.max(0, state.health - amount);
    if (state.health === 0) this.beginDeath(role);
    else state.hit = 0.38;
    return state.health;
  }

  beginDeath(role) {
    this.stop(role);
    if (this.selectedRole === role) this.select(null);
    const protecting = role === 'creator';
    const material = new THREE.MeshBasicMaterial({ color: protecting ? 0x8cdcff : 0xff785a,
      transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    this.materials.push(material);
    const ring = new THREE.Mesh(this.deathRingGeometry, material);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.075;
    this.groups[role].add(ring);
    const particles = Array.from({ length: 13 }, (_, index) => {
      const shard = new THREE.Mesh(this.debrisGeometry, material);
      const angle = index * 2.399963;
      const speed = 0.9 + (index % 5) * 0.39;
      const velocity = new THREE.Vector3(Math.cos(angle) * speed, 0.8 + index % 4 * 0.44, Math.sin(angle) * speed);
      this.groups[role].add(shard);
      return { shard, velocity };
    });
    this.states[role].death = { age: 0, ring, particles, material };
  }

  updateDeath(role, death, delta) {
    death.age = Math.min(AVATAR_DEATH_SECONDS, death.age + delta);
    const progress = death.age / AVATAR_DEATH_SECONDS;
    const { core, glow, light } = this.visuals[role];
    const protecting = role === 'creator';
    const collapse = Math.min(1, progress / (protecting ? 0.64 : 0.36));
    const coreScale = protecting ? 1 - collapse : 1 - collapse + Math.sin(collapse * Math.PI) * 1.32;
    core.scale.setScalar(Math.max(0.001, coreScale));
    glow.scale.setScalar(Math.max(0.001, coreScale * (1 + collapse)));
    light.intensity = 8 * coreScale;
    if (protecting) {
      core.position.y = 1.1 * (1 - collapse);
      glow.position.y = core.position.y;
      this.halo.position.y = 2.85 + progress * 2.4;
      this.halo.scale.setScalar(Math.max(0.001, (1 - progress) * (1 + progress * 4)));
      this.halo.rotation.z = progress * 0.9;
    } else {
      this.cubes.rotation.y += delta * (1.5 + 5 * (1 - progress));
      this.cubes.position.y = 1.35 + Math.sin(progress * Math.PI) * 1.4;
      this.cubes.scale.setScalar((1 + progress * 6) * (1 - progress));
      for (const cube of this.cubes.children) cube.scale.setScalar(1 - progress);
    }
    const burst = THREE.MathUtils.clamp((progress - 0.16) / 0.84, 0, 1);
    death.material.opacity = Math.sin(Math.PI * burst) * (1 - burst * 0.55);
    death.ring.scale.setScalar(0.6 + burst * (protecting ? 3.8 : 5.6));
    for (const { shard, velocity } of death.particles) {
      const spread = burst * (protecting ? 0.94 : 1.85);
      shard.position.set(velocity.x * spread, (protecting ? 1.6 : 1.15) + velocity.y * burst
        - (protecting ? 0 : burst ** 2 * 1.6), velocity.z * spread);
      shard.rotation.y += delta * 3.1;
    }
    if (progress >= 1) this.groups[role].visible = false;
  }

  dispose() {
    this.scene.remove(this.root);
    for (const geometry of this.geometries) geometry.dispose();
    for (const item of this.materials) item.dispose();
  }
}
