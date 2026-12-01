export const COURSE_WIDTH = 20;
export const COURSE_LENGTH = 40;
export const COURSE_HALF_LENGTH = COURSE_LENGTH / 2;
export const TARGET = Object.freeze({ x: 0, z: -18, width: 2, depth: 1.7, health: 5 });
export const BUMPER_RANGE = 6;
export const BUMPER_MIN_OFFSET = 2.1;
export const LAUNCH_ORIGIN = Object.freeze({ x: 0, z: 17 });
export const SHOT_HEIGHT = 0.46;
export const SHOT_RADIUS = 0.17;
export const SHOT_MUZZLE_OFFSET = 0.76;
export const SHOT_SPEED = 26;
export const JUMP_SPEED = 8.75;
export const JUMP_GRAVITY_FACTOR = 3.4;
export const TRACK_HEIGHT = 2.6;
export const FORTIFICATIONS = Object.freeze({
  wall: { width: 2.5, height: 0.9, depth: 0.26, health: 2 },
  barricade: { width: 1.1, height: 1.15, depth: 1.1, health: 3 }
});

// Each side starts at the green and ends at the narrower tee.
export function arenaSides(profile) {
  return [1, 2].map((side) => profile.outline.map((row) => ({ x: row[side], z: row[0] })));
}

export function arenaEdges(profile) {
  return arenaSides(profile).flatMap((side) => side.slice(1).map((end, index) => [side[index], end]));
}

export function firstRailHit(origin, direction, profile) {
  let nearest = null;
  for (const [start, end] of arenaEdges(profile)) {
    const dx = end.x - start.x;
    const dz = end.z - start.z;
    const determinant = direction.x * dz - direction.z * dx;
    if (Math.abs(determinant) < 1e-6) continue;
    const x = start.x - origin.x;
    const z = start.z - origin.z;
    const distance = (x * dz - z * dx) / determinant;
    const fraction = (x * direction.z - z * direction.x) / determinant;
    if (distance <= 0.02 || fraction < 0 || fraction > 1 || (nearest && distance >= nearest.distance)) continue;
    const length = Math.hypot(dx, dz);
    nearest = { distance, normalX: dz / length, normalZ: -dx / length };
  }
  return nearest;
}

export function inArena(x, z, profile, margin = 0) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  if (z < -COURSE_HALF_LENGTH + margin || z > COURSE_HALF_LENGTH - margin) return false;
  const [left, right] = arenaBounds(z, profile);
  return x >= left + margin && x <= right - margin;
}

export function arenaBounds(z, { outline }) {
  const index = outline.findIndex(([depth]) => depth >= z);
  if (index <= 0) return (index === 0 ? outline[0] : outline.at(-1)).slice(1);
  const [start, left, right] = outline[index - 1];
  const [end, endLeft, endRight] = outline[index];
  const progress = (z - start) / (end - start);
  return [left + (endLeft - left) * progress, right + (endRight - right) * progress];
}

export function canBuildFortification(x, z, angle, type, profile, width = FORTIFICATIONS[type].width) {
  const { depth } = FORTIFICATIONS[type];
  if (!Number.isFinite(width) || width < 1 || width > 6) return false;
  const margin = 0.14;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const corners = [[-1, -1], [-1, 1], [1, 1], [1, -1]].map(([side, end]) => {
    const dx = side * width / 2;
    const dz = end * depth / 2;
    return { x: x + dx * cos + dz * sin, z: z - dx * sin + dz * cos };
  });
  if (!corners.every((corner) => corner.z >= TARGET.z + 1.5 && corner.z <= 13.5
    && inArena(corner.x, corner.z, profile, margin))) return false;
  // Also check where each edge crosses a change in the course outline.
  return corners.every((start, index) => {
    const end = corners[(index + 1) % corners.length];
    return profile.outline.every(([depth, left, right]) => {
      if (depth <= Math.min(start.z, end.z) || depth >= Math.max(start.z, end.z)) return true;
      const span = start.x + (end.x - start.x) * (depth - start.z) / (end.z - start.z);
      return span >= left + margin && span <= right - margin;
    });
  });
}
