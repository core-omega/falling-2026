import * as THREE from 'three';
import { JoltWorld } from '../physics/jolt-world.js';
import { arenaEdges, canBuildFortification, COURSE_HALF_LENGTH, COURSE_LENGTH, FORTIFICATIONS,
  inArena, JUMP_GRAVITY_FACTOR, JUMP_SPEED, LAUNCH_ORIGIN, SHOT_HEIGHT, SHOT_MUZZLE_OFFSET,
  SHOT_RADIUS, SHOT_SPEED, TARGET, TRACK_HEIGHT } from './arena-layout.js';
import { hasEmitter, TRACK_TYPES, trackPoints, trackStarts } from './track-shape.js';
import { applyCourseField, applyCourseZones, battlefieldFor,
  createWindSchedule, sampleCourseField, sampleCourseWall, windAt } from './battlefields.js';
import { difficultyFor, windScaleFor } from './difficulty.js';
import { predictRaidShot } from './raid-shot.js';
import { paintZone, styleBaffle, styleBumper } from '../environment/hazard-sculpture.js';
import { DefenseBumper } from './defense-bumper.js';

export const TOOL_COSTS = Object.freeze({ launcher: 12, track: 5, curveLeft: 5, curveRight: 5,
  emitter: 60, wall: 35, barricade: 50 });
export const COURSE_STEP_SECONDS = 1 / 120;
export const RUN_SECONDS = 120;
export const MAX_SHOTS = 20;
const TURRET_SPEED = 1.6;
const TURRET_MARGIN = 0.7;
export { SHOT_SPEED } from './arena-layout.js';
const SHOT_COOLDOWN = 0.3;
const SHOT_LIFETIME = 3.8;
const VOLLEY_SHOTS = 3;
const VOLLEY_SPREAD = THREE.MathUtils.degToRad(5.5);
const RELOAD_PRICE_STEP = 4;
function shardHeight(phase) {
  return phase < 3 ? 0.75 + 4.25 * phase / 3
    : phase < 4.5 ? 5 : phase < 5 ? 5 - 4.25 * (phase - 4.5) / 0.5 : 0.75;
}
// Indexed by the battlefield pattern. Zero aims directly at the green.
const RAID_ANGLES = [
  [0, -8, -34, 0, -66, 28], [0, -6, -62, 0, -72, 50], [0, -22, -64, 0, 60, -62],
  [0, -44, -76, 0, -48, 38], [0, -58, -76, 0, -60, 57], [0, -20, -40, 0, -70, 48],
  [0, -72, -76, 0, -74, 55], [0, -74, -72, 0, -76, 48]
];

export class Encounter {
  constructor(scene, onChange, battlefield = battlefieldFor('terran'),
    { defenses = [], fortify = false, bumperControl = null, buyRaidShot, raidAngles, difficulty, playSound, runSeconds = RUN_SECONDS } = {}) {
    this.scene = scene;
    this.onChange = onChange;
    this.playSound = playSound;
    this.battlefield = battlefield;
    this.runSeconds = runSeconds;
    const windScale = windScaleFor(difficulty);
    this.windSchedule = createWindSchedule(battlefield, runSeconds + SHOT_LIFETIME)
      .map((gust) => ({ ...gust, speed: gust.speed * windScale }));
    this.defenses = defenses;
    this.fortify = fortify;
    this.bumperControl = bumperControl;
    this.buyRaidShot = buyRaidShot;
    this.raidAngles = raidAngles ?? RAID_ANGLES[battlefield.pattern] ?? RAID_ANGLES[1];
    this.raidDifficulty = difficultyFor(difficulty).destroy;
    this.wallPose = { x: 0, angle: 0 };
    this.layout = fortify ? defenses.map((item) => ({ ...item })) : [];
    this.turretAngle = 0;
    this.objects = [];
    this.projectilesByBody = new Map();
    this.damageableByBody = new Map();
    this.pendingImpacts = new Map();
    this.obstacleBodies = new Set();
    this.pendingBonks = new Set();
    this.targetHealth = TARGET.health;
    this.physics = new JoltWorld();
    this.phase = 'loading';
  }

  async initialize() {
    await this.physics.initialize();
    if (this.phase === 'disposed') { this.physics.dispose(); return; }
    this.physics.onContactAdded((first, second) => {
      const firstBall = this.projectilesByBody.get(first);
      const ball = firstBall ?? this.projectilesByBody.get(second);
      if (!ball) return;
      const other = firstBall ? second : first;
      const bumper = this.bumper?.pointer;
      const hitBumper = bumper != null && other === bumper;
      if (hitBumper) this.pendingBumperHit = true;
      if (hitBumper || this.obstacleBodies.has(other)) this.pendingBonks.add(`${ball.pointer}:${other}`);
      const obstacle = this.damageableByBody.get(other);
      if (obstacle && !this.pendingImpacts.has(ball)) this.pendingImpacts.set(ball, obstacle);
    });
    this.phase = 'planning';
    this.rebuildPlan();
  }

  add(type, position, angle = 0, width = FORTIFICATIONS[type]?.width) {
    if (!this.fortify || this.phase !== 'planning'
      || (!TRACK_TYPES.includes(type) && !Object.hasOwn(FORTIFICATIONS, type))) return false;
    if (Object.hasOwn(FORTIFICATIONS, type)
      && !canBuildFortification(position.x, position.z, angle, type, this.battlefield, width)) return false;
    this.layout.push({ type, x: position.x, z: position.z, angle, width });
    this.rebuildPlan();
    return true;
  }

  addTrack(items) {
    if (!this.fortify || this.phase !== 'planning' || items.length === 0) return false;
    this.layout.push(...items);
    this.rebuildPlan();
    return true;
  }

  remove(...items) {
    if (this.phase !== 'planning') return false;
    const remaining = this.layout.filter((item) => !items.includes(item));
    if (remaining.length === this.layout.length) return false;
    this.layout = remaining;
    this.rebuildPlan();
    return true;
  }

  move(item, position) {
    if (this.phase !== 'planning' || !this.layout.includes(item)) return false;
    if (Object.hasOwn(FORTIFICATIONS, item.type)
      && !canBuildFortification(position.x, position.z, item.angle, item.type, this.battlefield, item.width)) return false;
    item.x = position.x;
    item.z = position.z;
    this.rebuildPlan();
    return true;
  }

  box(size, position, color, dynamic = false, visible = true, angle = 0, kinematic = false, restitution = 0.01) {
    const geometry = new THREE.BoxGeometry(size.x, size.y, size.z);
    const material = new THREE.MeshStandardMaterial({ color, roughness: 0.55 });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(position);
    const rotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), angle);
    mesh.quaternion.copy(rotation);
    mesh.visible = visible;
    this.scene.add(mesh);
    const body = this.physics.createBoxBody({ size, position, rotation, dynamic, kinematic, restitution });
    this.objects.push({ mesh, body, geometry, material });
    return { mesh, body };
  }

  clear() {
    this.bumper?.dispose();
    this.bumper = null;
    this.pendingBumperHit = false;
    this.bumperObstacles = new Set();
    if (this.launcher) {
      this.disposeVisual(this.launcherBarrel);
      this.disposeVisual(this.launcher);
      this.launcher = null;
    }
    this.projectilesByBody.clear();
    this.damageableByBody.clear();
    this.pendingImpacts.clear();
    this.obstacleBodies.clear();
    this.pendingBonks.clear();
    for (const item of this.objects) {
      this.physics.removeBody(item.body);
      this.scene.remove(item.mesh);
      if (item.indicator) {
        item.indicator.geometry.dispose();
        item.indicator.material.dispose();
      }
      for (const visual of item.visuals ?? []) {
        visual.geometry.dispose();
        visual.material.dispose();
      }
      if (item.tracer) this.disposeVisual(item.tracer);
      item.geometry.dispose();
      item.material.dispose();
    }
    this.objects = [];
    this.balls = [];
    this.chains = [];
    this.drops = [];
    this.shields = [];
    this.movingWalls = [];
    this.fallingShards = [];
    for (const item of this.hazardVisuals ?? []) {
      this.scene.remove(item.mesh);
      item.geometry.dispose();
      item.material.dispose();
    }
    this.hazardVisuals = [];
    for (const effect of this.effects ?? []) this.disposeVisual(effect.mesh);
    this.effects = [];
  }

  createTrack(plan) {
    const { x, z, angle = 0, type, turn } = plan;
    const chain = [];
    const points = trackPoints(type, turn);
    const point = (y, local) => new THREE.Vector3(local.x, y, local.z)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), angle).add(new THREE.Vector3(x, 0, z));
    const support = this.box({ x: 0.8, y: 0.12, z: 1.05 }, point(TRACK_HEIGHT, new THREE.Vector3()), '#35617e', false, true, angle);
    const supportItem = this.objects[this.objects.length - 1];
    const postGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, -TRACK_HEIGHT + 0.05, 0), new THREE.Vector3(0, 0, 0)
    ]);
    const postMaterial = new THREE.LineBasicMaterial({ color: '#81d8fa', transparent: true, opacity: 0.8, depthTest: false });
    const post = new THREE.Line(postGeometry, postMaterial);
    support.mesh.add(post);
    supportItem.visuals = [post];
    const emitter = hasEmitter(plan);
    if (emitter) {
      const indicator = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12),
        new THREE.MeshBasicMaterial({ color: '#6df5ff' }));
      indicator.position.copy(points[3].position);
      indicator.position.y = -0.22;
      support.mesh.add(indicator);
      supportItem.indicator = indicator;
    }
    for (const trackPoint of points) {
      chain.push(this.box({ x: 0.35, y: 0.6, z: 0.08 },
        point(TRACK_HEIGHT + 0.37, trackPoint.position), '#a9d8ff', true, true, angle + trackPoint.angle));
    }
    this.chains.push({ plan, chain, dropPoint: point(TRACK_HEIGHT - 0.22, points[3].position), activated: false,
      angle: angle + points[0].angle, emitter });
  }

  createHazards() {
    const { obstacle, bumpers, walls, fields, zones = [], bounce = 0.95 } = this.battlefield;
    for (const [start, end] of arenaEdges(this.battlefield)) {
      const dx = end.x - start.x;
      const dz = end.z - start.z;
      const center = new THREE.Vector3((start.x + end.x) / 2, 0.38, (start.z + end.z) / 2);
      this.box({ x: 0.22, y: 0.76, z: Math.hypot(dx, dz) + 0.08 }, center,
        obstacle, false, true, Math.atan2(dx, dz), false, bounce);
    }
    for (const [x, z, radius] of bumpers) {
      const bumper = this.sphere(radius, new THREE.Vector3(x, 0.52, z), obstacle, false, null, bounce);
      this.bumperObstacles.add(bumper);
      bumper.visuals = styleBumper(bumper.mesh, radius, this.battlefield);
    }
    this.hazardVisuals = [];
    for (const zone of zones) {
      for (const mesh of paintZone(zone)) {
        this.scene.add(mesh);
        this.hazardVisuals.push({ mesh, geometry: mesh.geometry, material: mesh.material });
      }
    }
    this.wells = fields.map(([x, z, radius, strength, drift, pulse], index) => {
      const geometry = new THREE.RingGeometry(radius * 0.94, radius, 64);
      const material = new THREE.MeshBasicMaterial({ color: strength < 0 ? '#ff8763' : '#bda0ff',
        transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(x, 0.05, z);
      this.scene.add(mesh);
      this.hazardVisuals.push({ mesh, geometry, material });
      const vortex = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.26, 0.07, 5, 12),
        new THREE.MeshBasicMaterial({ color: strength < 0 ? '#ffbe78' : '#ceadff' }));
      vortex.position.set(x, 0.43, z);
      this.scene.add(vortex);
      this.hazardVisuals.push({ mesh: vortex, geometry: vortex.geometry, material: vortex.material });
      return { mesh, vortex, x, z, radius, strength, drift, index, pulse };
    });
    this.movingWalls = [];
    for (const plan of walls) {
      const { x, z, width, depth, angle = 0, sweep = 0, sway = 0, turnRate = 0 } = plan;
      const moving = Boolean(sweep || sway || turnRate);
      const wall = this.box({ x: width, y: 0.9, z: depth }, new THREE.Vector3(x, 0.45, z),
        obstacle, false, true, angle, moving, bounce);
      const item = this.objects.at(-1);
      item.visuals = styleBaffle(wall.mesh, plan, this.battlefield);
      this.bumperObstacles.add(item);
      if (moving) this.movingWalls.push({ body: wall.body, x, z, angle, sweep, sway, turnRate });
    }
    for (const shard of this.battlefield.fallingShards ?? []) {
      const marker = new THREE.Mesh(new THREE.RingGeometry(0.7, 0.85, 32),
        new THREE.MeshBasicMaterial({ color: '#c2f1ff', transparent: true, opacity: 0.7, side: THREE.DoubleSide }));
      marker.rotation.x = -Math.PI / 2;
      marker.position.set(shard.x, 0.04, shard.z);
      this.scene.add(marker);
      this.hazardVisuals.push({ mesh: marker, geometry: marker.geometry, material: marker.material });
      const body = this.box({ x: 1.1, y: 1.5, z: 1.1 }, new THREE.Vector3(shard.x, shardHeight(shard.phase), shard.z),
        obstacle, false, true, Math.PI / 4, true, bounce);
      const item = this.objects.at(-1);
      item.geometry.dispose();
      item.geometry = new THREE.OctahedronGeometry(0.8);
      body.mesh.geometry = item.geometry;
      body.mesh.scale.y = 1.35;
      this.bumperObstacles.add(item);
      this.fallingShards.push({ ...shard, body: body.body, marker });
    }
  }

  sphere(radius, position, color, dynamic, velocity = null, restitution) {
    const geometry = new THREE.SphereGeometry(radius, 20, 14);
    const material = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: dynamic ? 0.4 : 1,
      transparent: !dynamic, opacity: dynamic ? 1 : 0.5 });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(position);
    this.scene.add(mesh);
    const body = this.physics.createSphereBody({ radius, position, velocity, dynamic, restitution });
    const item = { mesh, body, geometry, material };
    this.objects.push(item);
    return item;
  }

  registerDamageable(item, health, target = false) {
    item.pointer = this.physics.bodyPointer(item.body);
    item.health = health;
    item.target = target;
    this.damageableByBody.set(item.pointer, item);
  }

  createFortification(plan) {
    const { height, depth, health, width } = FORTIFICATIONS[plan.type];
    const span = plan.width ?? width;
    const color = plan.type === 'wall' ? '#5e8991' : '#887c6d';
    this.box({ x: span, y: height, z: depth },
      new THREE.Vector3(plan.x, height / 2, plan.z), color, false, true, plan.angle);
    const item = this.objects.at(-1);
    this.bumperObstacles.add(item);
    this.registerDamageable(item, plan.health ?? health);
    item.visuals = Array.from({ length: health }, (_, index) => {
      const segment = new THREE.Mesh(new THREE.BoxGeometry(span / health * 0.78, 0.045, depth * 0.57),
        new THREE.MeshBasicMaterial({ color: index < item.health ? '#a8ffcd' : '#483630' }));
      segment.position.set((index + 0.5) * span / health - span / 2, height / 2 + 0.025, 0);
      item.mesh.add(segment);
      return segment;
    });
  }

  resolveImpacts() {
    let changed = false;
    // Destroy bodies only after the physics step has completed.
    for (const [ball, obstacle] of this.pendingImpacts) {
      if (obstacle.health === 0 || !this.projectilesByBody.has(ball.pointer)) continue;
      obstacle.health -= 1;
      if (obstacle.target) {
        this.targetHealth = obstacle.health;
        this.playSound?.('score');
        changed = true;
      } else {
        const plan = obstacle.mesh.userData.planItem;
        plan.health = obstacle.health;
        if (plan.health === 0) {
          const index = this.defenses.indexOf(plan);
          if (index >= 0) this.defenses.splice(index, 1);
        }
        obstacle.visuals[obstacle.health].material.color.set('#483630');
        obstacle.material.color.lerp(new THREE.Color('#5f3c30'), 0.35);
      }
      this.flash(ball.mesh.position, obstacle.target ? '#ff764d' : '#ffcd8c',
        obstacle.health === 0 ? 0.7 : 0.35, obstacle.health === 0 ? 2.1 : 0.95);
      this.removeObject(ball);
      this.balls.splice(this.balls.indexOf(ball), 1);
      if (obstacle.health === 0) this.removeObject(obstacle);
    }
    this.pendingImpacts.clear();
    if (changed) this.onChange();
  }

  removeObject(item) {
    this.bumperObstacles.delete(item);
    this.obstacleBodies.delete(this.physics.bodyPointer(item.body));
    if (item.pointer !== undefined) {
      this.projectilesByBody.delete(item.pointer);
      this.damageableByBody.delete(item.pointer);
    }
    this.physics.removeBody(item.body);
    this.scene.remove(item.mesh);
    item.geometry.dispose();
    item.material.dispose();
    if (item.tracer) this.disposeVisual(item.tracer);
    for (const visual of item.visuals ?? []) this.disposeVisual(visual);
    this.objects.splice(this.objects.indexOf(item), 1);
  }

  createLauncher() {
    this.launcher = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.58, 0.24, 24),
      new THREE.MeshStandardMaterial({ color: '#e14d57', metalness: 0.45, roughness: 0.35 }));
    this.launcher.position.set(LAUNCH_ORIGIN.x, 0.12, LAUNCH_ORIGIN.z);
    this.launcher.rotation.y = this.turretAngle;
    this.launcherBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.21, 0.84, 16),
      new THREE.MeshStandardMaterial({ color: '#ffe0c9', emissive: '#892927', emissiveIntensity: 0.35 }));
    this.launcherBarrel.rotation.x = -Math.PI / 2;
    this.launcherBarrel.position.set(0, SHOT_HEIGHT - 0.12, -0.28);
    this.launcher.add(this.launcherBarrel);
    this.scene.add(this.launcher);
  }

  aimTurret(point) {
    if (!this.launcher) return;
    const dx = this.launcher.position.x - point.x;
    const dz = this.launcher.position.z - point.z;
    if (Math.hypot(dx, dz) < 0.35) return;
    this.turretAngle = Math.atan2(dx, dz);
    this.launcher.rotation.y = this.turretAngle;
  }

  moveTurret(direction, delta) {
    if (!this.isLive) return;
    const position = this.launcher.position;
    const distance = TURRET_SPEED * delta;
    const x = THREE.MathUtils.clamp(position.x + direction.x * distance, -3.6, 3.6);
    const z = THREE.MathUtils.clamp(position.z + direction.z * distance, 13.6, 19.2);
    if (inArena(x, position.z, this.battlefield, TURRET_MARGIN)) position.x = x;
    if (inArena(position.x, z, this.battlefield, TURRET_MARGIN)) position.z = z;
  }

  fireProjectile(x, z, angle = 0, lane = 0) {
    const geometry = new THREE.SphereGeometry(SHOT_RADIUS, 16, 12);
    const material = new THREE.MeshBasicMaterial({ color: '#fff1c4' });
    const mesh = new THREE.Mesh(geometry, material);
    const direction = new THREE.Vector3(0, 0, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), angle);
    const position = new THREE.Vector3(x, SHOT_HEIGHT, z).addScaledVector(direction, SHOT_MUZZLE_OFFSET);
    position.x -= direction.z * lane;
    position.z += direction.x * lane;
    mesh.position.copy(position);
    this.scene.add(mesh);
    const tracer = new THREE.Mesh(new THREE.ConeGeometry(0.095, 0.7, 10),
      new THREE.MeshBasicMaterial({ color: '#ff6334', opacity: 0.65, transparent: true,
        depthWrite: false, blending: THREE.AdditiveBlending }));
    tracer.position.copy(position);
    this.scene.add(tracer);
    const ball = { mesh, geometry, material, tracer,
      direction, age: 0, speed: SHOT_SPEED };
    this.setProjectileBody(ball, direction.clone().multiplyScalar(SHOT_SPEED));
    this.objects.push(ball);
    this.balls.push(ball);
    this.flash(position, '#ffe58c', 0.18, 0.82);
    return ball;
  }

  setProjectileBody(ball, velocity, airborne = false) {
    if (ball.body) {
      this.projectilesByBody.delete(ball.pointer);
      this.physics.removeBody(ball.body);
    }
    ball.body = this.physics.createSphereBody({ radius: SHOT_RADIUS, position: ball.mesh.position,
      velocity, restitution: 0.98, planar: !airborne, gravityFactor: airborne ? JUMP_GRAVITY_FACTOR : undefined });
    ball.pointer = this.physics.bodyPointer(ball.body);
    ball.airborne = airborne;
    this.projectilesByBody.set(ball.pointer, ball);
  }

  jumpVolley() {
    if (!this.isLive) return false;
    let jumped = false;
    for (const ball of this.lastVolley) {
      if (ball.jumped || this.projectilesByBody.get(ball.pointer) !== ball) continue;
      const velocity = ball.body.GetLinearVelocity();
      this.setProjectileBody(ball, new THREE.Vector3(velocity.GetX(), JUMP_SPEED, velocity.GetZ()), true);
      ball.jumped = true;
      this.flash(ball.mesh.position, '#ffc36e', 0.24, 0.74);
      jumped = true;
    }
    return jumped;
  }

  get canJump() {
    return this.isLive && this.lastVolley.some((ball) => !ball.jumped && this.projectilesByBody.get(ball.pointer) === ball);
  }

  disposeVisual(mesh) {
    mesh.removeFromParent();
    mesh.geometry.dispose();
    mesh.material.dispose();
  }

  flash(position, color, duration, radius) {
    const mesh = new THREE.Mesh(new THREE.RingGeometry(0.78, 1, 28),
      new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false,
        side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(position.x, Math.max(0.08, position.y), position.z);
    mesh.scale.setScalar(0.15);
    this.scene.add(mesh);
    this.effects.push({ mesh, duration, radius, age: 0 });
  }

  updateEffects(delta) {
    for (const effect of this.effects) {
      effect.age += delta;
      const progress = Math.min(1, effect.age / effect.duration);
      effect.mesh.scale.setScalar(0.15 + effect.radius * progress);
      effect.mesh.material.opacity = 1 - progress;
    }
    this.effects = this.effects.filter((effect) => {
      if (effect.age < effect.duration) return true;
      this.disposeVisual(effect.mesh);
      return false;
    });
  }

  setup(items) {
    this.balls = [];
    this.lastVolley = [];
    this.chains = [];
    this.drops = [];
    this.shields = [];
    const ground = this.box({ x: 22, y: 0.2, z: COURSE_LENGTH + 2 }, new THREE.Vector3(0, -0.11, 0), '#172332', false, false);
    this.createHazards();
    this.box({ x: TARGET.width, y: 0.84, z: TARGET.depth },
      new THREE.Vector3(TARGET.x, 0.42, TARGET.z), '#8fffc2', false, false);
    this.registerDamageable(this.objects.at(-1), TARGET.health, true);
    if (!this.fortify && (this.isLive || this.bumperControl === 'player')) this.createLauncher();
    for (const item of items) {
      const firstObject = this.objects.length;
      if (TRACK_TYPES.includes(item.type)) {
        this.createTrack(item);
      } else if (Object.hasOwn(FORTIFICATIONS, item.type)) {
        this.createFortification(item);
      }
      for (const object of this.objects.slice(firstObject)) object.mesh.userData.planItem = item;
    }
    for (const item of this.objects) {
      if (item.body !== ground.body && !item.target) this.obstacleBodies.add(this.physics.bodyPointer(item.body));
    }
  }

  rebuildPlan(keepRehearsal = false) {
    if (!keepRehearsal) this.rehearsal = null;
    this.clear();
    this.targetHealth = TARGET.health;
    this.setup(this.fortify ? this.layout : this.defenses);
    this.onChange();
  }

  run(shots, { raidShotDelay = 1.1 } = {}) {
    const minimum = this.bumperControl === 'player' ? 0 : 1;
    if (this.fortify || this.phase !== 'planning' || !Number.isInteger(shots) || shots < minimum || shots > MAX_SHOTS) return false;
    this.clear();
    this.phase = 'running';
    this.shots = shots;
    this.reloadPurchases = 0;
    this.setup(this.defenses);
    if (this.bumperControl) this.bumper = new DefenseBumper(this.scene, this.physics, this.battlefield, this.bumperObstacles);
    this.targetHealth = TARGET.health;
    this.lastShot = -SHOT_COOLDOWN;
    this.resetSimulation();
    this.nextRaidShot = raidShotDelay;
    this.nextRaidJump = null;
    this.raidIndex = 0;
    this.onChange();
    return true;
  }

  resetSimulation() {
    this.runElapsed = 0;
    this.accumulator = 0;
    this.trackTriggered = false;
  }

  startRehearsal() {
    if (!this.fortify || this.phase !== 'planning' || !this.chains.length) return false;
    this.phase = 'rehearsal';
    this.rehearsal = { lastActivation: 0, shieldTimes: [], emitterCount: this.chains.filter((chain) => chain.emitter).length };
    this.resetSimulation();
    this.triggerTrack();
    this.onChange();
    return true;
  }

  stopRehearsal() {
    if (this.phase !== 'rehearsal') return;
    this.phase = 'planning';
    this.rebuildPlan(true);
  }

  get isLive() {
    return this.phase === 'running';
  }

  get roundClock() {
    return this.runElapsed ?? 0;
  }

  get windTime() {
    return this.phase === 'planning' || this.phase === 'loading' ? 0 : this.runElapsed;
  }

  get canFire() {
    return this.isLive && this.shots > 0
      && this.runElapsed - this.lastShot >= SHOT_COOLDOWN && this.roundClock < this.runSeconds - 0.5;
  }

  fireNext({ spread = false } = {}) {
    if (!this.canFire) return false;
    const count = spread ? Math.min(VOLLEY_SHOTS, this.shots) : 1;
    this.shots -= count;
    this.lastShot = this.runElapsed;
    const { x, z } = this.launcher.position;
    this.lastVolley = Array.from({ length: count }, (_, index) => {
      const lane = index - (count - 1) / 2;
      return this.fireProjectile(x, z, this.turretAngle - lane * VOLLEY_SPREAD, lane * 0.42);
    });
    this.playSound?.('shoot');
    this.triggerTrack();
    this.onChange();
    return true;
  }

  get reloadCost() {
    return TOOL_COSTS.launcher + (this.reloadPurchases ?? 0) * RELOAD_PRICE_STEP;
  }

  loadShot(purchase) {
    if (!this.isLive || this.shots >= MAX_SHOTS) return false;
    if (purchase && !purchase(this.reloadCost)) return false;
    this.reloadPurchases += 1;
    this.shots += 1;
    this.onChange();
    return true;
  }

  triggerTrack() {
    if (this.trackTriggered || !this.chains.length) return;
    this.trackTriggered = true;
    const starts = new Set(trackStarts(this.chains.map((chain) => chain.plan)));
    for (const first of this.chains) {
      if (!starts.has(first.plan)) continue;
      this.physics.setAngularVelocity(first.chain[0].body,
        -4 * Math.cos(first.angle), 0, 4 * Math.sin(first.angle));
    }
  }

  addShield(point, radius = 0.98) {
    const position = new THREE.Vector3(point.x, SHOT_HEIGHT, point.z);
    const item = this.sphere(radius, position, '#38cfff', false);
    this.obstacleBodies.add(this.physics.bodyPointer(item.body));
    this.shields.push({ item, remaining: 1 });
    this.flash(point, '#82eaff', 0.35, radius);
  }

  updateRaid() {
    if (this.nextRaidJump !== null) {
      if (this.runElapsed < this.nextRaidJump) return;
      this.jumpVolley();
      this.nextRaidJump = null;
    }
    if (this.runElapsed < this.nextRaidShot || this.roundClock >= this.runSeconds - 0.5) return;
    const { shotIntervals, aimSamples, volleyEvery } = this.raidDifficulty;
    const wantsVolley = volleyEvery > 0 && (this.raidIndex + 1) % volleyEvery === 0;
    const desiredShots = wantsVolley ? VOLLEY_SHOTS : 1;
    while (this.shots < desiredShots && this.buyRaidShot) {
      if (!this.loadShot(this.buyRaidShot)) break;
    }
    if (!this.shots) {
      this.nextRaidShot = this.runElapsed + 0.8;
      return;
    }
    const shot = aimSamples > 0 ? predictRaidShot({
      origin: this.launcher.position, elapsed: this.runElapsed, battlefield: this.battlefield,
      wells: this.wells, windSchedule: this.windSchedule, defenses: this.defenses, bumper: this.bumper
    }, this.raidDifficulty) : null;
    if (shot) {
      this.turretAngle = shot.angle;
      this.launcher.rotation.y = shot.angle;
    } else this.aimEasyRaid();
    if (!this.fireNext({ spread: wantsVolley })) return;
    this.nextRaidJump = shot?.jumpAt != null ? this.runElapsed + shot.jumpAt : null;
    this.nextRaidShot = this.runElapsed + shotIntervals[this.raidIndex % shotIntervals.length];
    this.raidIndex += 1;
  }

  aimEasyRaid() {
    const degrees = this.raidAngles[this.raidIndex % this.raidAngles.length];
    if (degrees === 0) {
      const travel = (this.launcher.position.z - TARGET.z) / SHOT_SPEED;
      let windOffset = 0;
      for (let time = 0; time < travel; time += 0.05) {
        windOffset += (windAt(this.windSchedule, this.runElapsed + time)?.speed ?? 0) * 0.05 * (travel - time);
      }
      this.aimTurret({ x: TARGET.x - windOffset, z: TARGET.z });
    } else {
      this.turretAngle = THREE.MathUtils.degToRad(degrees);
      this.launcher.rotation.y = this.turretAngle;
    }
  }

  steerComputerBumper() {
    const position = this.bumper.mesh.position;
    let destination = 1.7;
    let nearest = 0.65;
    for (const shot of this.balls) {
      const velocity = shot.body.GetLinearVelocity();
      if (velocity.GetZ() > -3) continue;
      const crossing = (position.z - shot.mesh.position.z) / velocity.GetZ();
      if (crossing <= 0 || crossing >= nearest) continue;
      const x = shot.mesh.position.x + velocity.GetX() * crossing;
      if (Math.abs(x) > 4.5) continue;
      destination = x;
      nearest = crossing;
    }
    this.bumper.direction.set(THREE.MathUtils.clamp((destination - position.x) * 4, -1, 1), 0, 0);
  }

  update(delta) {
    this.updateEffects(delta);
    const rehearsing = this.phase === 'rehearsal';
    if (!this.isLive && !rehearsing) return;
    const remaining = this.runSeconds - this.runElapsed;
    this.accumulator = Math.min(this.accumulator + delta, remaining);
    while (this.runElapsed < this.runSeconds - 1e-8 && !this.roundDecided) {
      const step = Math.min(COURSE_STEP_SECONDS, this.runSeconds - this.runElapsed);
      if (this.accumulator + 1e-8 < step) break;
      if (this.bumperControl === 'player') this.updateRaid();
      if (this.bumper) {
        if (this.bumperControl === 'computer') this.steerComputerBumper();
        this.bumper.update(step, this.bumperControl === 'player' ? 9 : 6, this.balls);
      }
      for (const well of this.wells) {
        well.active = sampleCourseField(well, this.runElapsed, well.mesh.position);
        well.vortex.position.x = well.mesh.position.x;
        well.vortex.position.z = well.mesh.position.z;
        well.vortex.rotation.set(this.runElapsed * 2, this.runElapsed * 1.5, well.index);
        well.mesh.material.opacity = well.active ? 0.55 + Math.sin(this.runElapsed * 4 + well.index) * 0.18 : 0.16;
        well.vortex.scale.setScalar(well.active ? 1 : 0.4);
      }
      for (const wall of this.movingWalls) {
        sampleCourseWall(wall, this.runElapsed, this.wallPose);
        this.physics.moveKinematic(wall.body, new THREE.Vector3(this.wallPose.x, 0.45, wall.z), step, this.wallPose.angle);
      }
      for (const shard of this.fallingShards) {
        const phase = (this.runElapsed + shard.phase) % 6;
        // The shard rises slowly, pauses overhead, then drops and rests briefly.
        const height = shardHeight(phase);
        shard.marker.material.opacity = phase >= 3 && phase < 5 ? 0.4 + 0.5 * Math.abs(Math.sin(phase * 10)) : 0.3;
        this.physics.moveKinematic(shard.body, new THREE.Vector3(shard.x, height, shard.z), step, Math.PI / 4);
      }
      const wind = windAt(this.windSchedule, this.runElapsed)?.speed ?? 0;
      for (const ball of this.balls) {
        const velocity = ball.body.GetLinearVelocity();
        const next = new THREE.Vector3(velocity.GetX() + wind * step, velocity.GetY(), velocity.GetZ());
        for (const well of this.wells) {
          if (well.active) applyCourseField(well, well.mesh.position, ball.mesh.position, next, step);
        }
        if (ball.mesh.position.y < SHOT_HEIGHT + 0.2) applyCourseZones(this.battlefield.zones, ball.mesh.position, next, step);
        this.physics.setLinearVelocity(ball.body, next);
      }
      this.physics.step(step);
      this.pendingBonks.forEach(() => this.playSound?.('bonk'));
      this.pendingBonks.clear();
      this.runElapsed += step;
      this.accumulator = Math.max(0, this.accumulator - step);
      this.bumper?.sync();
      if (this.pendingBumperHit && this.bumper?.disable()) this.flash(this.bumper.mesh.position, '#7de7ff', 0.45, 1.6);
      this.pendingBumperHit = false;
      for (const item of this.objects) {
        const transform = this.physics.getTransform(item.body);
        item.mesh.position.set(transform.position.x, transform.position.y, transform.position.z);
        item.mesh.quaternion.set(transform.rotation.x, transform.rotation.y, transform.rotation.z, transform.rotation.w);
      }
      for (const chain of this.chains) {
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(chain.chain[3].mesh.quaternion);
        if (!chain.activated && up.y < 0.8) {
          chain.activated = true;
          if (rehearsing) this.rehearsal.lastActivation = this.runElapsed;
          if (chain.emitter) {
            const drop = this.sphere(0.12, chain.dropPoint, '#a5efff', true, new THREE.Vector3());
            drop.startHeight = chain.dropPoint.y;
            this.drops.push(drop);
          }
        }
      }
      for (const drop of [...this.drops]) {
        const height = drop.mesh.position.y;
        const struckObstacle = drop.startHeight - height > 0.15
          && drop.body.GetLinearVelocity().GetY() >= -0.18;
        if (height > 0.16 && !struckObstacle) continue;
        const position = drop.mesh.position.clone();
        this.removeObject(drop);
        this.drops.splice(this.drops.indexOf(drop), 1);
        this.addShield(position);
        if (rehearsing) this.rehearsal.shieldTimes.push(this.runElapsed);
      }
      for (const shield of [...this.shields]) {
        shield.remaining -= step;
        shield.item.material.opacity = Math.min(0.55, shield.remaining * 2.5);
        if (shield.remaining > 0) continue;
        this.removeObject(shield.item);
        this.shields.splice(this.shields.indexOf(shield), 1);
      }
      this.updateProjectiles(step);
      this.resolveImpacts();
    }
    if (rehearsing) {
      const resting = this.drops.length === 0 && this.shields.length === 0;
      const settled = this.chains.every((chain) => chain.activated) || this.runElapsed - this.rehearsal.lastActivation > 3.5;
      if ((resting && settled) || this.runElapsed >= this.runSeconds - COURSE_STEP_SECONDS) this.stopRehearsal();
      return;
    }
    if (this.roundClock >= this.runSeconds - 1e-8 || this.roundDecided) {
      if (this.roundClock >= this.runSeconds - 1e-8) this.runElapsed = this.runSeconds;
      this.phase = 'result';
      this.onChange({ targetHealth: this.targetHealth });
    }
  }

  get roundDecided() {
    return this.targetHealth === 0;
  }

  updateProjectiles(step) {
    const up = new THREE.Vector3(0, 1, 0);
    for (const ball of [...this.balls]) {
      const now = ball.mesh.position;
      const velocity = ball.body.GetLinearVelocity();
      const direction = new THREE.Vector3(velocity.GetX(), velocity.GetY(), velocity.GetZ());
      if (ball.airborne && now.y <= SHOT_HEIGHT && direction.y < 0) {
        now.y = SHOT_HEIGHT;
        direction.y = 0;
        this.setProjectileBody(ball, direction);
      }
      ball.speed = direction.length();
      direction.normalize();
      if (direction.dot(ball.direction) < 0.8 && ball.speed > 4) {
        this.flash(now, this.battlefield.accent, 0.22, 0.85);
      }
      ball.direction.copy(direction);
      ball.tracer.position.copy(now).addScaledVector(direction, -0.38);
      ball.tracer.quaternion.setFromUnitVectors(up, direction);
      ball.tracer.scale.y = THREE.MathUtils.clamp(ball.speed / 15, 0.3, 2);
      ball.age += step;
      if (Math.abs(now.x) > 11 || Math.abs(now.z) > COURSE_HALF_LENGTH + 1 || ball.age >= SHOT_LIFETIME) {
        this.removeObject(ball);
        this.balls.splice(this.balls.indexOf(ball), 1);
      }
    }
  }

  dispose() {
    this.phase = 'disposed';
    if (this.physics.bodyInterface) this.clear();
    this.physics.dispose();
  }
}
