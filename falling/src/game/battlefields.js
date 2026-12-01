// Outline rows are [z, left x, right x], from the green to the tee.
// Bumpers are [x, z, radius]; fields are [x, z, radius, pull, drift, pulse period].
const battlefields = {
  forest: {
    name: 'Forest Green', ground: '#112d22', accent: '#76d991', obstacle: '#50784a', pattern: 0,
    turf: '#417543',
    rules: 'Mushroom bumpers; Swinging walls; Spore clouds',
    outline: [[-20, -3.5, 3.5], [-17, -6.1, 6.7], [-12, -5.3, 9.4], [-6, -3.8, 8.2],
      [0, -7, 6.1], [6, -9.7, 5], [12, -7, 5.2], [17, -4.3, 4.3], [20, -2.7, 2.7]],
    bumpers: [[-5.4, 5.1, 1.25], [1.2, -3.8, 0.85], [5.6, -10.4, 1.25]],
    walls: [
      { x: 2.8, z: 3.5, width: 2.9, depth: 0.4, sweep: 1.15, sway: 0.75 },
      { x: -2.3, z: -8.2, width: 2, depth: 0.36, sweep: 0.46, sway: 0.55 }
    ],
    fields: [[-3.6, 0, 3.4, 8, 0.7]]
  },
  terran: {
    name: 'Mediocre Indoors', ground: '#142e40', accent: '#73c6ef', obstacle: '#6d9ab3', pattern: 1,
    turf: '#345f6c',
    rules: 'Spinning turnstile; Sliding gate',
    outline: [[-20, -3.7, 3.7], [-16, -7.7, 7.7], [-9, -7.7, 7.7], [-5, -4.7, 4.7],
      [3, -4.7, 4.7], [7, -8.5, 8.5], [12, -8.5, 8.5], [17, -4.5, 4.5], [20, -2.7, 2.7]],
    bumpers: [[-5.4, 8.3, 0.9], [5.4, 8.3, 0.9]],
    walls: [
      { x: 0, z: 0.4, width: 5.4, depth: 0.33, turnRate: 1.2 },
      { x: 0, z: -11.4, width: 3.8, depth: 0.4, sweep: 3.1, angle: 0.15 }
    ],
    fields: []
  },
  desert: {
    name: 'Deserted Hills', ground: '#482b18', accent: '#ffcb81', obstacle: '#cd914b', pattern: 2,
    turf: '#88774c',
    rules: 'Crosswinds; Sand traps; Obstacles',
    outline: [[-20, -3.6, 3.8], [-16, -5.8, 6.9], [-10, -3.4, 8.8], [-3, -2.8, 10],
      [4, -4, 9.7], [10, -6.2, 7.5], [17, -4.5, 4.2], [20, -2.8, 2.7]],
    bumpers: [[0.3, 3.7, 1.28], [6.4, -7, 1.3]],
    walls: [{ x: 2.8, z: -4.4, width: 2.9, depth: 0.52, angle: -0.67 }],
    fields: [],
    zones: [
      { type: 'sand', x: -0.3, z: -7.6, halfWidth: 1.7, halfLength: 4.1, drag: 2.9 },
      { type: 'sand', x: 5.8, z: 4.8, halfWidth: 2.1, halfLength: 3.8, drag: 2.9 }
    ],
    wind: 15, windDuration: [6, 12]
  },
  fire: {
    name: 'Cinder Hollow', ground: '#321111', accent: '#ff8865', obstacle: '#dd6541', pattern: 3,
    turf: '#734433',
    rules: 'Narrow pass; Heat vents',
    outline: [[-20, -3.5, 3.5], [-16, -7.6, 6.8], [-10, -8.3, 6], [-4, -4.6, 4.4],
      [-1, -2.8, 3.2], [2, -2.8, 3.2], [7, -6.7, 8], [13, -6.4, 6.8], [20, -2.8, 2.8]],
    bumpers: [[-5.2, -10.6, 1.05], [4.3, 8.6, 1.05]],
    walls: [{ x: 0.5, z: -7.8, width: 3.1, depth: 0.38, sweep: 1.25, sway: 0.84 }],
    fields: [[-2.1, 6.4, 3.4, -52, 0.25, 3.8], [1.5, -7, 3.4, -47, 0.35, 4.7]]
  },
  ocean: {
    name: 'Oceanic Open', ground: '#0b3139', accent: '#51dfeb', obstacle: '#398f9e', pattern: 4,
    turf: '#276770',
    rules: 'Currents; Crosswinds',
    outline: [[-20, -3.5, 3.6], [-17, -6, 5.1], [-12, -8.8, 2.4], [-7, -8.3, 3.4],
      [-2, -5.4, 5.2], [4, -3.3, 8.9], [9, -3.7, 9.2], [15, -5.9, 6.2], [20, -2.8, 2.8]],
    bumpers: [[4.7, 6.2, 0.8], [-5.7, -8.6, 1]],
    walls: [{ x: -0.9, z: -12, width: 2.5, depth: 0.37, angle: -0.42, sweep: 0.85 }],
    fields: [[0.5, -3.5, 3.5, 22, 1.4]],
    zones: [
      { type: 'current', x: 1.5, z: 8.5, halfWidth: 3, halfLength: 3.5, flow: [17, -4] },
      { type: 'current', x: -2.9, z: -9.2, halfWidth: 2.15, halfLength: 3.9, flow: [-16, -7] }
    ],
    wind: 19, windDuration: [5, 10]
  },
  ice: {
    name: 'Glacier\'s Rest', ground: '#1a394d', accent: '#c2f1ff', obstacle: '#94c8e1', pattern: 5,
    turf: '#548595',
    rules: 'Ice fins; Falling shards',
    outline: [[-20, -4.5, 4.5], [-15, -6.7, 7.1], [-10, -9.8, 6.8], [-5, -8.2, 9.6],
      [0, -9.8, 8.1], [5, -8.1, 9.8], [11, -9.4, 7.1], [17, -4.4, 4.4], [20, -2.8, 2.8]],
    bumpers: [[-6.2, 4.4, 0.8], [6, -5.6, 0.92]],
    walls: [
      { x: -1.8, z: 5.5, width: 4.8, depth: 0.27, angle: -0.72 },
      { x: 2.6, z: -0.9, width: 4.5, depth: 0.27, angle: 0.72 },
      { x: -2.7, z: -7.7, width: 3.9, depth: 0.27, angle: -0.62 }
    ],
    fallingShards: [
      { x: 1.2, z: 9, phase: 0 },
      { x: -1.5, z: 1.8, phase: 2 },
      { x: 1.4, z: -5, phase: 4 }
    ],
    fields: [], bounce: 1
  },
  volcanic: {
    name: 'Thermal Wastes', ground: '#281c30', accent: '#ffa37e', obstacle: '#926278', pattern: 6,
    turf: '#63545c',
    rules: 'Obstacles; Thermal vent',
    outline: [[-20, -3.8, 3.8], [-16, -5.8, 5.8], [-12, -4.2, 4.2], [-7, -8.1, 7.7],
      [-2, -10, 10], [5, -9.6, 9.6], [10, -7.2, 7], [14, -4.6, 4.6], [20, -2.9, 2.9]],
    bumpers: [[-6.1, 1.2, 1.25], [6.3, -3.5, 1.22]],
    walls: [
      { x: -2.1, z: -2, width: 2.3, depth: 3.3, angle: 0.39 },
      { x: 2.4, z: 2.6, width: 2.5, depth: 3.2, angle: -0.42 }
    ],
    fields: [[0, 0.5, 4.4, -35, 0.3]]
  },
  gas: {
    name: 'Giant\'s Hole', ground: '#38233c', accent: '#e1a0f4', obstacle: '#ad79ba', pattern: 7,
    turf: '#724d7d',
    rules: 'Rotating walls; Crosswinds; Gravity shifts',
    outline: [[-20, -3.8, 3.8], [-16, -5.7, 7.2], [-10, -3.8, 9.3], [-4, -7.4, 5.7],
      [2, -9.7, 4.5], [8, -7.1, 7.4], [13, -5, 8.2], [17, -4.3, 4.3], [20, -2.7, 2.7]],
    bumpers: [],
    walls: [
      { x: -2.4, z: 2.6, width: 4.4, depth: 0.33, angle: 0.42, turnRate: 1.35 },
      { x: 3.1, z: -10.3, width: 4.7, depth: 0.33, angle: -0.47, turnRate: -1.72 }
    ],
    fields: [[1.1, 6.3, 4.5, 32, 1.65], [-1.3, -5.3, 3.6, 36, 1.25]],
    wind: 24, windDuration: [4, 9]
  }
};

export function battlefieldFor(type) {
  return Object.hasOwn(battlefields, type) ? battlefields[type] : battlefields.terran;
}

export function createWindSchedule(battlefield, duration, random = Math.random) {
  const maxSpeed = battlefield.wind;
  if (!maxSpeed) return [];
  const [minDuration, maxDuration] = battlefield.windDuration;
  const speeds = Array.from({ length: maxSpeed * 2 + 1 }, (_, index) => index - maxSpeed)
    .filter((speed) => Math.abs(speed) >= Math.ceil(maxSpeed / 3));
  const schedule = [];
  let start = 0;
  let previous = 0;
  while (start < duration) {
    const choices = speeds.filter((speed) => Math.abs(speed - previous) >= 3);
    const speed = choices[Math.floor(random() * choices.length)];
    const end = start + minDuration + random() * (maxDuration - minDuration);
    schedule.push({ start, end, speed });
    start = end;
    previous = speed;
  }
  return schedule;
}

export function windAt(schedule, elapsed) {
  return schedule.find((gust) => elapsed < gust.end) ?? schedule.at(-1);
}

export const COURSE_HAZARD_RATE = 2 * Math.PI / 12;

export function sampleCourseWall(wall, elapsed, pose) {
  const { x, angle = 0, sweep = 0, sway = 0, turnRate = 0 } = wall;
  pose.x = x + Math.sin(elapsed * COURSE_HAZARD_RATE * 4) * sweep;
  pose.angle = angle + elapsed * turnRate + Math.sin(elapsed * COURSE_HAZARD_RATE * 5) * sway;
}

export function sampleCourseField(field, elapsed, center) {
  const { x, z, drift, pulse, index } = field;
  center.x = x + Math.sin(elapsed * COURSE_HAZARD_RATE * 3 + index) * drift;
  center.z = z + Math.sin(elapsed * COURSE_HAZARD_RATE * 2) * drift * 0.45;
  return !pulse || (elapsed + index * 1.8) % pulse < pulse * 0.52;
}

export function applyCourseField(field, center, position, velocity, delta) {
  const dx = center.x - position.x;
  const dz = center.z - position.z;
  const distanceSq = dx * dx + dz * dz;
  if (distanceSq >= field.radius ** 2) return;
  const strength = field.strength * delta / (distanceSq + 1);
  velocity.x += dx * strength;
  velocity.z += dz * strength;
}

export function applyCourseZones(zones, position, velocity, delta) {
  for (const zone of zones ?? []) {
    const x = (position.x - zone.x) / zone.halfWidth;
    const z = (position.z - zone.z) / zone.halfLength;
    if (x * x + z * z > 1) continue;
    if (zone.drag) {
      const damping = 1 - zone.drag * delta;
      velocity.x *= damping;
      velocity.z *= damping;
    }
    if (zone.flow) {
      velocity.x += zone.flow[0] * delta;
      velocity.z += zone.flow[1] * delta;
    }
  }
}
