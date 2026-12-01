import * as THREE from 'three';
import { TRACK_COLUMNS, TRACK_LIMIT, TRACK_ROWS, YEARS_PER_DOMINO } from '../game/strategic-track.js';
import { REAL_SECONDS_PER_GAME_YEAR } from '../game/time.js';

const CELL_SIZE = 1.08;
const FALL_SECONDS = 0.65;
const DOMINO_HEIGHT = 1.18;
const DOMINO_DEPTH = 0.13;
const COLORS = { claim: 0x50abff, reserve: 0xffcb74, renewal: 0x91eeaa, slipstream: 0x83d6ff,
  fabrication: 0xd3aaff, cannon: 0x74f4e3 };
const FALL_STEP = 1 / 240;
const FALL_ANGLES = [0];
let angle = 0;
let speed = 1.35;
// A domino pivots on its bottom edge. Integrate gravity until it reaches the floor.
for (let time = FALL_STEP; time <= FALL_SECONDS + FALL_STEP; time += FALL_STEP) {
  speed += 1.5 * 9.81 / DOMINO_HEIGHT * Math.sin(angle) * FALL_STEP;
  angle = Math.min(Math.PI * 0.48, angle + speed * FALL_STEP);
  FALL_ANGLES.push(angle);
}
const CONTACT_ANGLE = Math.asin((CELL_SIZE - DOMINO_DEPTH) / DOMINO_HEIGHT);
const CONTACT_SECONDS = FALL_ANGLES.findIndex((entry) => entry >= CONTACT_ANGLE) * FALL_STEP;
const SIMULATION_RATE = CONTACT_SECONDS / (YEARS_PER_DOMINO * REAL_SECONDS_PER_GAME_YEAR);

function positionOf(cell) {
  return new THREE.Vector3(
    (cell % TRACK_COLUMNS - (TRACK_COLUMNS - 1) / 2) * CELL_SIZE, 0,
    (Math.floor(cell / TRACK_COLUMNS) - (TRACK_ROWS - 1) / 2) * CELL_SIZE
  );
}

export class StrategicTrackBoard {
  constructor(viewport, panel) {
    this.viewport = viewport;
    this.panel = panel;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#08141d');
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 50);
    this.camera.position.set(5, 11, 12);
    this.camera.lookAt(0, 0, 0);
    this.geometries = [];
    this.materials = [];
    this.ray = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.hit = new THREE.Vector3();
    this.hover = null;
    this.focus = null;
    this.previousViewport = new THREE.Vector4();
    this.previousScissor = new THREE.Vector4();
    this.rendererSize = new THREE.Vector2();

    const slab = this.mesh(new THREE.BoxGeometry(TRACK_COLUMNS * CELL_SIZE + 0.27, 0.32, TRACK_ROWS * CELL_SIZE + 0.27),
      new THREE.MeshStandardMaterial({ color: '#233743', roughness: 0.65 }));
    slab.position.y = -0.23;
    const cellGeometry = new THREE.BoxGeometry(CELL_SIZE - 0.04, 0.12, CELL_SIZE - 0.04);
    this.cells = Array.from({ length: TRACK_COLUMNS * TRACK_ROWS }, (_, index) => {
      const cell = this.mesh(cellGeometry, new THREE.MeshStandardMaterial({ color: '#18303b', roughness: 0.8 }));
      cell.position.copy(positionOf(index)).setY(-0.06);
      return cell;
    });
    const markerGeometry = new THREE.TorusGeometry(0.31, 0.039, 8, 24);
    this.markers = Array.from({ length: 3 }, () => {
      const marker = this.mesh(markerGeometry, new THREE.MeshBasicMaterial({ toneMapped: false }));
      marker.rotation.x = -Math.PI / 2;
      return marker;
    });
    const plate = new THREE.BoxGeometry(0.32, DOMINO_HEIGHT, DOMINO_DEPTH);
    const porcelain = new THREE.MeshStandardMaterial({ color: '#c0ead8', roughness: 0.3, metalness: 0.08 });
    const inset = new THREE.MeshStandardMaterial({ color: '#16332e', roughness: 0.65 });
    const pip = new THREE.SphereGeometry(0.033, 8, 6);
    const divider = new THREE.BoxGeometry(0.28, 0.014, 0.012);
    this.dominoes = Array.from({ length: TRACK_LIMIT + 1 }, () => {
      const base = new THREE.Group();
      const hinge = new THREE.Group();
      hinge.position.z = DOMINO_DEPTH / 2;
      base.add(hinge);
      this.scene.add(base);
      const body = this.mesh(plate, porcelain, hinge);
      body.position.set(0, DOMINO_HEIGHT / 2, -hinge.position.z);
      for (const face of [-1, 1]) {
        const stripe = this.mesh(divider, inset, hinge);
        stripe.position.set(0, DOMINO_HEIGHT / 2, face * 0.067 - hinge.position.z);
        for (const [x, y] of [[-0.065, 0.79], [0.062, 0.98], [0, 0.27]]) {
          const dot = this.mesh(pip, inset, hinge);
          dot.position.set(x, y, face * 0.068 - hinge.position.z);
          dot.scale.z = 0.24;
        }
      }
      base.visible = false;
      return { base, hinge };
    });
    const tieGeometry = new THREE.BoxGeometry(0.045, 0.028, CELL_SIZE);
    const tieMaterial = new THREE.MeshBasicMaterial({ color: '#64b69b' });
    this.links = Array.from({ length: TRACK_LIMIT }, () => this.mesh(tieGeometry, tieMaterial));
    const key = new THREE.DirectionalLight('#e0fff2', 2.3);
    key.position.set(0, 8, 4);
    this.scene.add(key, new THREE.HemisphereLight('#cfedff', '#263b50', 1.4));
  }

  mesh(geometry, material, parent = this.scene) {
    if (!this.geometries.includes(geometry)) this.geometries.push(geometry);
    if (!this.materials.includes(material)) this.materials.push(material);
    const mesh = new THREE.Mesh(geometry, material);
    parent.add(mesh);
    return mesh;
  }

  resetLayout() {
    this.layout = null;
    this.pending = null;
    this.hover = null;
    this.focus = null;
  }

  setLayout(layout, year) {
    if (this.layout?.startedAt != null && layout.startedAt !== this.layout.startedAt && !this.pending) {
      const last = this.layout.startedAt + (this.layout.route.length - 1) * YEARS_PER_DOMINO;
      if (year >= last && year <= last + FALL_SECONDS / REAL_SECONDS_PER_GAME_YEAR) {
        this.clearAt = last + FALL_SECONDS / REAL_SECONDS_PER_GAME_YEAR;
        this.pending = layout;
        return;
      }
    }
    if (this.pending && year < this.clearAt && layout.route.length <= 1) {
      this.pending = layout;
      return;
    }
    this.pending = null;
    this.applyLayout(layout);
  }

  applyLayout(layout) {
    this.layout = layout;
    const { route, sites } = layout;
    for (const [index, marker] of this.markers.entries()) {
      const site = sites[index];
      marker.position.copy(positionOf(site.cell)).setY(0.037);
      marker.material.color.setHex(COLORS[site.id]);
    }
    for (const [index, domino] of this.dominoes.entries()) {
      const cell = route[index];
      domino.base.visible = cell !== undefined;
      if (cell === undefined) continue;
      const position = positionOf(cell);
      const direction = index < route.length - 1
        ? positionOf(route[index + 1]).sub(position)
        : index > 0 ? position.clone().sub(positionOf(route[index - 1])) : new THREE.Vector3(1, 0, 0);
      domino.base.position.copy(position);
      domino.base.rotation.y = Math.atan2(direction.x, direction.z);
      const link = this.links[index];
      if (link && index < route.length - 1) {
        link.position.copy(position).addScaledVector(direction, 0.5).setY(0.014);
        link.rotation.y = domino.base.rotation.y;
      }
    }
    this.links.forEach((link, index) => { link.visible = index < route.length - 1; });
  }

  setCamera(width, height) {
    const aspect = width / height;
    const halfHeight = Math.max(2.95, 4.85 / aspect);
    this.camera.left = -halfHeight * aspect;
    this.camera.right = halfHeight * aspect;
    this.camera.top = halfHeight;
    this.camera.bottom = -halfHeight;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }

  cellAt(clientX, clientY) {
    if (this.pending || !this.layout?.editing) return null;
    const rect = this.viewport.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    this.setCamera(rect.width, rect.height);
    this.pointer.set((clientX - rect.left) / rect.width * 2 - 1, 1 - (clientY - rect.top) / rect.height * 2);
    this.ray.setFromCamera(this.pointer, this.camera);
    if (!this.ray.ray.intersectPlane(this.floor, this.hit)) return null;
    const column = Math.floor(this.hit.x / CELL_SIZE + TRACK_COLUMNS / 2);
    const row = Math.floor(this.hit.z / CELL_SIZE + TRACK_ROWS / 2);
    if (column < 0 || column >= TRACK_COLUMNS || row < 0 || row >= TRACK_ROWS) return null;
    return row * TRACK_COLUMNS + column;
  }

  update(year) {
    if (this.pending && year >= this.clearAt) {
      this.applyLayout(this.pending);
      this.pending = null;
    }
    if (!this.layout) return;
    const { route, next, startedAt, editing } = this.layout;
    this.cells.forEach((cell, index) => {
      const focus = editing && index === (this.hover ?? this.focus);
      cell.material.color.setHex(focus ? 0x438475 : next.has(index) ? 0x275648 : route.includes(index) ? 0x253e4a : 0x172d39);
    });
    for (const [index, domino] of this.dominoes.entries()) {
      if (!domino.base.visible) continue;
      // Stretch each swing to reach its neighbor at the next strategic tick.
      // The final piece has no successor and settles at normal speed.
      const rate = index < route.length - 1 ? SIMULATION_RATE : 1;
      const seconds = startedAt === null ? 0 : (year - startedAt - index * YEARS_PER_DOMINO) * REAL_SECONDS_PER_GAME_YEAR * rate;
      const step = THREE.MathUtils.clamp(Math.floor(seconds / FALL_STEP), 0, FALL_ANGLES.length - 1);
      domino.hinge.rotation.x = FALL_ANGLES[step];
    }
  }

  render(renderer, year) {
    if (!this.layout || this.panel.style.visibility === 'hidden') return;
    const rect = this.viewport.getBoundingClientRect();
    const panel = this.panel.getBoundingClientRect();
    const canvas = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height || !canvas.width || !canvas.height) return;
    const left = Math.max(panel.left, rect.left, canvas.left);
    const top = Math.max(panel.top, rect.top, canvas.top);
    const right = Math.min(panel.right, rect.right, canvas.right);
    const bottom = Math.min(panel.bottom, rect.bottom, canvas.bottom);
    if (right <= left || bottom <= top) return;
    this.update(year);
    this.setCamera(rect.width, rect.height);
    renderer.getSize(this.rendererSize);
    const scaleX = this.rendererSize.x / canvas.width;
    const scaleY = this.rendererSize.y / canvas.height;
    renderer.getViewport(this.previousViewport);
    renderer.getScissor(this.previousScissor);
    const scissorsEnabled = renderer.getScissorTest();
    renderer.setViewport((rect.left - canvas.left) * scaleX, (canvas.bottom - rect.bottom) * scaleY, rect.width * scaleX, rect.height * scaleY);
    renderer.setScissor((left - canvas.left) * scaleX, (canvas.bottom - bottom) * scaleY, (right - left) * scaleX, (bottom - top) * scaleY);
    renderer.setScissorTest(true);
    try {
      renderer.render(this.scene, this.camera);
    } finally {
      renderer.setViewport(this.previousViewport);
      renderer.setScissor(this.previousScissor);
      renderer.setScissorTest(scissorsEnabled);
    }
  }

  dispose() {
    for (const geometry of this.geometries) geometry.dispose();
    for (const material of this.materials) material.dispose();
  }
}
