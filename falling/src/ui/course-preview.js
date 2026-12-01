import { arenaSides, COURSE_LENGTH, COURSE_WIDTH, FORTIFICATIONS, LAUNCH_ORIGIN, TARGET } from '../game/arena-layout.js';
import { hasEmitter, TRACK_TYPES, trackWorldPoints } from '../game/track-shape.js';

const DEFENSE_COLOR = '#8fd7ff';

function trace(context, points) {
  const [first, ...rest] = points;
  context.beginPath();
  context.moveTo(first.x, first.z);
  for (const point of rest) context.lineTo(point.x, point.z);
}

function disk(context, x, z, radius, fill, stroke) {
  context.beginPath();
  context.arc(x, z, radius, 0, Math.PI * 2);
  if (fill) {
    context.fillStyle = fill;
    context.fill();
  }
  if (stroke) {
    context.strokeStyle = stroke;
    context.stroke();
  }
}

function barrier(context, { x, z, angle = 0, width, depth }, fill, stroke) {
  context.save();
  context.translate(x, z);
  context.rotate(-angle);
  context.fillStyle = fill;
  context.fillRect(-width / 2, -depth / 2, width, depth);
  context.strokeStyle = stroke;
  context.strokeRect(-width / 2, -depth / 2, width, depth);
  context.restore();
}

function drawCourse(context, canvas, profile, defenses) {
  const { width, height } = canvas;
  const scale = Math.min((width - 34) / COURSE_LENGTH, (height - 20) / COURSE_WIDTH);
  const [left, right] = arenaSides(profile);
  const outline = [...right, ...left.slice().reverse()];

  context.setTransform(1, 0, 0, 1, 0, 0);
  context.fillStyle = '#091318';
  context.fillRect(0, 0, width, height);
  // The tee is on the left and the green is on the right. Dimensions remain in course units.
  context.setTransform(0, scale, -scale, 0, width / 2, height / 2);
  context.lineWidth = 0.12;
  context.lineJoin = 'round';
  context.lineCap = 'round';

  trace(context, outline);
  context.closePath();
  context.fillStyle = profile.ground;
  context.fill();
  context.save();
  context.clip();

  const fairway = (side, fraction) => side.map((point, index) => ({
    x: point.x + (right[index].x - left[index].x) * fraction,
    z: point.z
  }));
  trace(context, [...fairway(right, -0.17), ...fairway(left, 0.17).reverse()]);
  context.closePath();
  context.fillStyle = profile.turf;
  context.fill();
  context.strokeStyle = '#e6ffff20';
  for (let z = -18; z <= 18; z += 3) {
    trace(context, [{ x: -COURSE_WIDTH / 2, z }, { x: COURSE_WIDTH / 2, z }]);
    context.stroke();
  }

  for (const { type, x, z, halfWidth, halfLength } of profile.zones ?? []) {
    context.beginPath();
    context.ellipse(x, z, halfWidth, halfLength, 0, 0, Math.PI * 2);
    context.fillStyle = type === 'sand' ? '#ffc9795c' : '#7cddff55';
    context.fill();
  }
  context.setLineDash([0.46, 0.28]);
  for (const [x, z, radius, pull] of profile.fields) {
    disk(context, x, z, radius, '#12172c38', pull < 0 ? '#ffb490' : '#d6baff');
  }
  for (const { x, z, sweep } of profile.walls) {
    if (!sweep) continue;
    context.strokeStyle = profile.accent;
    trace(context, [{ x: x - sweep, z }, { x: x + sweep, z }]);
    context.stroke();
  }
  context.setLineDash([]);

  for (const wall of profile.walls) {
    barrier(context, { ...wall, depth: Math.max(wall.depth, 0.36) }, profile.obstacle, profile.accent);
  }
  for (const [x, z, radius] of profile.bumpers) disk(context, x, z, radius, profile.obstacle, profile.accent);
  for (const { x, z } of profile.fallingShards ?? []) disk(context, x, z, 0.8, '#c2f1ff55', profile.accent);
  for (const item of defenses) {
    if (Object.hasOwn(FORTIFICATIONS, item.type)) {
      const { width, depth } = FORTIFICATIONS[item.type];
      barrier(context, { ...item, width: item.width ?? width, depth: Math.max(depth, 0.34) }, '#326080', DEFENSE_COLOR);
    } else if (TRACK_TYPES.includes(item.type)) {
      const points = trackWorldPoints(item).map(({ position }) => position);
      trace(context, points);
      context.strokeStyle = DEFENSE_COLOR;
      context.stroke();
      if (hasEmitter(item)) disk(context, points[3].x, points[3].z, 0.33, DEFENSE_COLOR);
    }
  }

  disk(context, TARGET.x, TARGET.z, 1.08, '#193d2e', '#aefbc0');
  disk(context, TARGET.x, TARGET.z, 0.35, '#aefbc0');
  const { x, z } = LAUNCH_ORIGIN;
  trace(context, [{ x, z: z - 1.06 }, { x: x + 0.76, z: z + 0.68 }, { x: x - 0.76, z: z + 0.68 }]);
  context.closePath();
  context.fillStyle = '#ff9d92';
  context.fill();
  context.restore();

  trace(context, outline);
  context.closePath();
  context.strokeStyle = profile.accent;
  context.stroke();
}

export class CoursePreview {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'planet-status__preview';
    this.canvas.width = 560;
    this.canvas.height = 238;
    this.canvas.setAttribute('role', 'img');
    this.context = this.canvas.getContext('2d');
  }

  update(profile, defenses) {
    const layout = JSON.stringify(defenses);
    if (this.profile === profile && this.layout === layout) return;
    this.profile = profile;
    this.layout = layout;
    const structures = defenses.length === 1 ? '1 saved defense' : `${defenses.length} saved defenses`;
    this.canvas.setAttribute('aria-label', `${profile.name} overhead preview. Launch on the left, target on the right. ${structures}.`);
    if (this.context) drawCourse(this.context, this.canvas, profile, defenses);
  }
}
