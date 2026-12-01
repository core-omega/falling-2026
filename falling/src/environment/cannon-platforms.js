import * as THREE from 'three';
import { battlefieldFor } from '../game/battlefields.js';
import { CANNON_WINDOW_SECONDS } from '../game/cannon-rules.js';

const SITES = [[0, -21], [15, -16], [23, -9], [23, 9], [15, 16], [0, 21],
  [-15, 16], [-23, 9], [-23, -9], [-15, -16]];
const THEMES = ['terran', 'ice', 'desert', 'fire', 'ocean', 'volcanic', 'gas', 'forest'];
const FLIGHT_SECONDS = 0.85;
const REMOVE_SECONDS = 0.77;
const CLOCK_EPSILON = 1e-8;
const CHARGE_SECONDS = 10;
const CHARGE_PARTICLES = 72;
const PLATFORM_RADIUS = 1.72;
const UP = new THREE.Vector3(0, 1, 0);

function createCannon(accent) {
  const model = new THREE.Group();
  const hull = new THREE.MeshStandardMaterial({ color: '#2d4a54', metalness: 0.68, roughness: 0.32 });
  const light = new THREE.MeshBasicMaterial({ color: accent, toneMapped: false });
  const edges = new THREE.LineBasicMaterial({ color: new THREE.Color(accent).lerp(new THREE.Color('#d6fff5'), 0.46),
    transparent: true, opacity: 0.72, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  const add = (geometry, material, parent = model, highlight = false) => {
    const mesh = new THREE.Mesh(geometry, material);
    if (highlight) {
      const outline = new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 24), edges);
      outline.scale.setScalar(1.014);
      outline.raycast = () => {};
      mesh.add(outline);
    }
    parent.add(mesh);
    return mesh;
  };
  add(new THREE.CylinderGeometry(1.46, PLATFORM_RADIUS, 0.31, 12), hull, model, true).position.y = 0.2;
  add(new THREE.CylinderGeometry(0.53, 0.69, 0.68, 12), hull, model, true).position.y = 0.58;
  const ringGeometry = new THREE.TorusGeometry(1.4, 0.062, 7, 24, Math.PI * 0.42);
  const tickGeometry = new THREE.BoxGeometry(0.16, 0.125, 0.37);
  const dial = new THREE.Group();
  model.add(dial);
  for (let index = 0; index < 4; index += 1) {
    const turn = index * Math.PI / 2;
    const segment = add(ringGeometry, light, dial);
    segment.rotation.set(-Math.PI / 2, 0, turn + 0.13);
    segment.position.y = 0.53;
    const tick = add(tickGeometry, hull);
    tick.position.set(Math.sin(turn) * 1.63, 0.42, Math.cos(turn) * 1.63);
    tick.rotation.y = turn;
  }
  const yaw = new THREE.Group();
  yaw.position.y = 1.07;
  model.add(yaw);
  const barrel = new THREE.Group();
  yaw.add(barrel);
  const sleeve = add(new THREE.CylinderGeometry(0.28, 0.28, 2.12, 24, 1, true), hull, barrel, true);
  sleeve.rotation.x = Math.PI / 2;
  sleeve.position.z = 1.07;
  const bore = add(new THREE.CylinderGeometry(0.19, 0.19, 1.75, 24, 1, true),
    new THREE.MeshBasicMaterial({ color: '#08131b', side: THREE.BackSide }), barrel);
  bore.rotation.x = Math.PI / 2;
  bore.position.z = 1.27;
  const muzzleRim = add(new THREE.RingGeometry(0.19, 0.29, 24), hull, barrel);
  muzzleRim.position.z = 2.13;
  const collar = add(new THREE.TorusGeometry(0.282, 0.027, 8, 24), light, barrel);
  collar.position.z = 1.99;
  const chamber = add(new THREE.CylinderGeometry(0.35, 0.35, 0.39, 18), hull, barrel, true);
  chamber.rotation.x = Math.PI / 2;
  chamber.position.z = 0.2;
  const muzzle = new THREE.Object3D();
  muzzle.position.z = 2.17;
  barrel.add(muzzle);
  const chargeGeometry = new THREE.BufferGeometry();
  chargeGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(CHARGE_PARTICLES * 3), 3));
  const charge = new THREE.Points(chargeGeometry, new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(accent).lerp(new THREE.Color('#e5fff2'), 0.66) }, level: { value: 0 } },
    vertexShader: `
      uniform float level;
      void main() {
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = mix(3.5, 7.0, level);
      }
    `,
    fragmentShader: `
      uniform vec3 color;
      uniform float level;
      void main() {
        float glow = 1.0 - smoothstep(0.08, 0.5, length(gl_PointCoord - vec2(0.5)));
        gl_FragColor = vec4(color, glow * mix(0.45, 1.0, level));
        #include <colorspace_fragment>
      }
    `,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
  }));
  charge.name = 'Cannon charge';
  charge.visible = false;
  charge.frustumCulled = false;
  charge.raycast = () => {};
  muzzle.add(charge);
  return { model, dial, yaw, barrel, muzzle, light, edges, charge };
}

function updateCharge(platform) {
  const { charge, remaining, age, status } = platform;
  charge.visible = status === 'armed' && remaining <= CHARGE_SECONDS;
  if (!charge.visible) return;
  const level = 1 - remaining / CHARGE_SECONDS;
  const count = Math.floor(8 + (CHARGE_PARTICLES - 8) * level ** 1.35);
  const points = charge.geometry.attributes.position;
  for (let index = 0; index < count; index += 1) {
    const travel = 1 - ((index * 0.618034 + age * (0.52 + level * 0.68)) % 1);
    const angle = index * 2.39996 + age * 2.4 + travel * 4.8;
    const radius = 0.05 + travel * (0.85 + level * 0.73);
    points.setXYZ(index, Math.cos(angle) * radius, Math.sin(angle) * radius, travel * 2.15);
  }
  points.needsUpdate = true;
  charge.geometry.setDrawRange(0, count);
  charge.material.uniforms.level.value = level;
}

export class CannonPlatforms {
  constructor(scene, center, surfaceTop, windowSeconds = CANNON_WINDOW_SECONDS) {
    this.scene = scene;
    this.center = center;
    this.surfaceTop = surfaceTop;
    this.windowSeconds = windowSeconds;
    this.entries = [];
    this.serial = 0;
    this.shotGeometry = new THREE.SphereGeometry(1, 12, 8);
    this.shotMaterial = new THREE.MeshBasicMaterial({ color: '#c8fffb', toneMapped: false });
    this.direction = new THREE.Vector3();
  }

  deploy(target, windowSeconds = this.windowSeconds) {
    let site;
    let bestDistance = Infinity;
    for (const candidate of SITES) {
      if (this.entries.some((platform) => platform.site === candidate)) continue;
      const [x, z] = candidate;
      const distance = Math.abs(Math.hypot(this.center.x + x - target.x, this.center.z + z - target.z) - 18);
      if (distance >= bestDistance) continue;
      bestDistance = distance;
      site = candidate;
    }
    if (!site) return null;
    return this.deployAt(site, ++this.serial, windowSeconds, windowSeconds);
  }

  deployAt(site, id, remaining, chargeDuration = this.windowSeconds) {
    const biome = THEMES[(id - 1) % THEMES.length];
    const profile = battlefieldFor(biome);
    const cannon = createCannon(profile.accent);
    cannon.model.position.set(this.center.x + site[0], this.surfaceTop, this.center.z + site[1]);
    cannon.model.scale.setScalar(0.05);
    this.scene.add(cannon.model);
    const platform = { ...cannon, id, name: `Cannon ${id}`, biome, profile, site, radius: PLATFORM_RADIUS,
      status: 'armed', remaining, chargeDuration, age: 0 };
    this.entries.push(platform);
    return platform;
  }

  saveState() {
    const platforms = this.entries.filter(({ status }) => ['armed', 'queued', 'firing'].includes(status));
    return { serial: this.serial, platforms: platforms.map(({ id, site, status, remaining }) => ({
      id, site: SITES.indexOf(site), status: status === 'armed' ? 'armed' : 'queued', remaining
    })) };
  }

  restoreState({ serial, platforms }) {
    this.serial = serial;
    for (const { id, site, status, remaining } of platforms) {
      if (!SITES[site]) continue;
      const platform = this.deployAt(SITES[site], id, remaining);
      platform.status = status;
      platform.age = 0.5;
      platform.model.scale.setScalar(1);
    }
  }

  advanceClock(delta, onExpire) {
    for (const platform of this.entries) {
      if (platform.status !== 'armed') continue;
      platform.remaining = Math.max(0, platform.remaining - delta);
      if (platform.remaining <= CLOCK_EPSILON) {
        platform.remaining = 0;
        platform.status = 'queued';
        onExpire?.(platform);
      }
    }
  }

  get nextEventInSeconds() {
    let next = Infinity;
    for (const { status, remaining, age } of this.entries) {
      if (status === 'queued') return 0;
      if (status === 'armed') next = Math.min(next, remaining);
      if (status === 'firing') next = Math.min(next, FLIGHT_SECONDS - age);
      if (status === 'captured' || status === 'spent') next = Math.min(next, REMOVE_SECONDS - age);
    }
    return Math.max(0, next);
  }

  get chargeProgress() {
    let progress = null;
    for (const platform of this.entries) {
      if (platform.status !== 'armed') continue;
      const level = THREE.MathUtils.clamp(1 - platform.remaining / platform.chargeDuration, 0, 1);
      if (progress === null || level > progress) progress = level;
    }
    return progress;
  }

  capture(platform) {
    if (!this.entries.includes(platform) || platform.status !== 'armed') return false;
    platform.status = 'captured';
    platform.age = 0;
    platform.light.color.set('#ff6478');
    platform.edges.color.set('#ff99a6');
    platform.charge.visible = false;
    return true;
  }

  hit(raycaster) {
    let nearest;
    for (const platform of this.entries) {
      if (platform.status !== 'armed') continue;
      platform.model.updateMatrixWorld(true);
      const hit = raycaster.intersectObject(platform.model, true)[0];
      if (hit && (!nearest || hit.distance < nearest.distance)) nearest = { platform, distance: hit.distance };
    }
    return nearest;
  }

  update(delta, target, onImpact, onFire) {
    for (const platform of this.entries) {
      const { model, dial, yaw, barrel, muzzle } = platform;
      platform.age += delta;
      const { status, age } = platform;
      updateCharge(platform);
      if (status === 'armed' || status === 'queued' || status === 'firing') {
        yaw.lookAt(target);
        dial.rotation.y += delta * 0.32;
      }
      if (status === 'armed') {
        model.scale.setScalar(Math.min(1, 0.05 + age * 2));
        dial.visible = platform.remaining > 6 || Math.floor(platform.remaining * 7) % 2 === 0;
      } else if (status === 'queued' && onImpact) {
        model.scale.setScalar(1);
        dial.visible = true;
        platform.status = 'firing';
        platform.age = 0;
        platform.shot = new THREE.Mesh(this.shotGeometry, this.shotMaterial);
        platform.shot.scale.set(0.19, 0.98, 0.19);
        platform.origin = muzzle.getWorldPosition(new THREE.Vector3());
        platform.shot.position.copy(platform.origin);
        this.scene.add(platform.shot);
        onFire?.();
      } else if (status === 'firing') {
        const progress = age >= FLIGHT_SECONDS - CLOCK_EPSILON ? 1 : age / FLIGHT_SECONDS;
        barrel.position.z = -0.38 * (1 - progress);
        platform.shot.position.lerpVectors(platform.origin, target, progress);
        this.direction.subVectors(target, platform.origin).normalize();
        platform.shot.quaternion.setFromUnitVectors(UP, this.direction);
        if (progress < 1) continue;
        platform.shot.removeFromParent();
        platform.shot = null;
        platform.status = 'spent';
        platform.age = 0;
        onImpact?.(platform);
      } else if (status === 'captured' || status === 'spent') {
        model.scale.setScalar(Math.max(0.001, 1 - age * 1.3));
      }
    }
    this.entries = this.entries.filter((platform) => {
      if ((platform.status !== 'captured' && platform.status !== 'spent') || platform.age < REMOVE_SECONDS - CLOCK_EPSILON) return true;
      this.remove(platform);
      return false;
    });
  }

  remove(platform) {
    platform.shot?.removeFromParent();
    platform.model.removeFromParent();
    const resources = new Set();
    platform.model.traverse((object) => {
      if (object.isMesh || object.isLineSegments || object.isPoints) resources.add(object.geometry).add(object.material);
    });
    for (const resource of resources) resource.dispose();
  }

  dispose() {
    for (const platform of this.entries) this.remove(platform);
    this.entries.length = 0;
    this.shotGeometry.dispose();
    this.shotMaterial.dispose();
  }

  discard(platform) {
    const index = this.entries.indexOf(platform);
    if (index < 0) return;
    this.entries.splice(index, 1);
    this.remove(platform);
  }
}
