import { FORTIFICATIONS, inArena, JUMP_GRAVITY_FACTOR, JUMP_SPEED,
  SHOT_HEIGHT, SHOT_MUZZLE_OFFSET, SHOT_RADIUS, SHOT_SPEED, TARGET } from './arena-layout.js';
import { applyCourseField, applyCourseZones, sampleCourseField, sampleCourseWall, windAt } from './battlefields.js';

const PREDICTION_STEP = 1 / 60;
const PREDICTION_SECONDS = 2.4;
const GOAL_HEIGHT = 0.84;

function collisionTester(battlefield, defenses, bumper) {
  const circles = battlefield.bumpers.map(([x, z, radius]) => ({ x, z, radius, height: 0.52 + radius }));
  if (bumper?.body) {
    const { x, y, z } = bumper.mesh.position;
    const { radius } = bumper.shell.geometry.parameters;
    circles.push({ x, z, radius, height: y + radius });
  }
  const walls = battlefield.walls.map((wall) => ({ ...wall, height: 0.9 }));
  for (const defense of defenses) {
    if (Object.hasOwn(FORTIFICATIONS, defense.type)) walls.push({ ...FORTIFICATIONS[defense.type], ...defense });
  }
  const pose = { x: 0, angle: 0 };
  return (position, time) => {
    const { x, y, z } = position;
    if (circles.some((circle) => y - SHOT_RADIUS <= circle.height
      && (x - circle.x) ** 2 + (z - circle.z) ** 2 <= (circle.radius + SHOT_RADIUS) ** 2)) return true;
    return walls.some((wall) => {
      if (y - SHOT_RADIUS > wall.height) return false;
      sampleCourseWall(wall, time, pose);
      const dx = x - pose.x;
      const dz = z - wall.z;
      const cos = Math.cos(pose.angle);
      const sin = Math.sin(pose.angle);
      return Math.abs(dx * cos - dz * sin) <= wall.width / 2 + SHOT_RADIUS
        && Math.abs(dx * sin + dz * cos) <= wall.depth / 2 + SHOT_RADIUS;
    });
  };
}

export function predictRaidShot({ origin, elapsed, battlefield, wells, windSchedule, defenses, bumper }, preset) {
  const collides = collisionTester(battlefield, defenses, bumper);
  const center = { x: 0, z: 0 };
  const directAngle = Math.atan2(origin.x - TARGET.x, origin.z - TARGET.z);

  const trace = (angle, jumpAt = null) => {
    const dx = -Math.sin(angle), dz = -Math.cos(angle);
    const position = { x: origin.x + dx * SHOT_MUZZLE_OFFSET, y: SHOT_HEIGHT, z: origin.z + dz * SHOT_MUZZLE_OFFSET };
    const velocity = { x: dx * SHOT_SPEED, y: 0, z: dz * SHOT_SPEED };
    let airborne = false;
    let jumped = false;
    for (let step = 0; step * PREDICTION_STEP < PREDICTION_SECONDS; step += 1) {
      const age = step * PREDICTION_STEP;
      const time = elapsed + age;
      if (!jumped && jumpAt !== null && age >= jumpAt) {
        velocity.y = JUMP_SPEED;
        airborne = jumped = true;
      }
      velocity.x += (windAt(windSchedule, time)?.speed ?? 0) * PREDICTION_STEP;
      for (const well of wells) {
        if (sampleCourseField(well, time, center)) applyCourseField(well, center, position, velocity, PREDICTION_STEP);
      }
      if (position.y < SHOT_HEIGHT + 0.2) applyCourseZones(battlefield.zones, position, velocity, PREDICTION_STEP);
      if (airborne) velocity.y -= 9.81 * JUMP_GRAVITY_FACTOR * PREDICTION_STEP;
      position.x += velocity.x * PREDICTION_STEP;
      position.y += velocity.y * PREDICTION_STEP;
      position.z += velocity.z * PREDICTION_STEP;
      if (airborne && position.y <= SHOT_HEIGHT) {
        position.y = SHOT_HEIGHT;
        velocity.y = 0;
        airborne = false;
      }

      if (!inArena(position.x, position.z, battlefield, SHOT_RADIUS)) break;
      if (collides(position, time + PREDICTION_STEP)) {
        return { angle, jumpAt, blockedAt: age + PREDICTION_STEP,
          score: 12 + Math.hypot(position.x, position.z - TARGET.z) * 0.25 };
      }
      if (Math.abs(position.z - TARGET.z) <= TARGET.depth / 2 + SHOT_RADIUS
        && Math.abs(position.x - TARGET.x) <= TARGET.width / 2 + SHOT_RADIUS
        && position.y <= GOAL_HEIGHT + SHOT_RADIUS) {
        return { angle, jumpAt, score: Math.abs(position.x - TARGET.x) + (jumped ? 0.18 : 0) };
      }
      if (position.z < TARGET.z - TARGET.depth / 2 - SHOT_RADIUS) break;
    }
    return { angle, jumpAt, score: 16 + Math.hypot(position.x - TARGET.x, position.z - TARGET.z) };
  };

  let best;
  for (let offset = -preset.aimSamples; offset <= preset.aimSamples; offset += 1) {
    const angle = directAngle + offset * preset.aimStep * Math.PI / 180;
    const groundShot = trace(angle);
    if (!best || groundShot.score < best.score) best = groundShot;
    if (groundShot.blockedAt === undefined) continue;
    for (const lead of preset.jumpLeads) {
      const jumpShot = trace(angle, Math.max(0.02, groundShot.blockedAt - lead));
      if (jumpShot.score < best.score) best = jumpShot;
    }
  }
  return best;
}
