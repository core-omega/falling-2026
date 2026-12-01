import * as THREE from 'three';
import { FORTIFICATIONS, TRACK_HEIGHT } from '../game/arena-layout.js';
import { MAX_TRACK_DRAFT, trackWorldPoints } from '../game/track-shape.js';

export class PlacementPreview {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.material = new THREE.MeshBasicMaterial({
      color: '#6fffc1', transparent: true, opacity: 0.48,
      depthWrite: false, side: THREE.DoubleSide
    });
    this.geometries = [];
    this.type = null;
    this.elapsed = 0;
    this.root.visible = false;
    scene.add(this.root);
  }

  addBox(x, y, z, px, py, pz) {
    const geometry = new THREE.BoxGeometry(x, y, z);
    this.geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, this.material);
    mesh.position.set(px, py, pz);
    this.root.add(mesh);
  }

  setType(type) {
    if (this.type === type) return;
    this.root.clear();
    for (const geometry of this.geometries) geometry.dispose();
    this.geometries = [];
    this.type = type;
    if (Object.hasOwn(FORTIFICATIONS, type)) {
      const { width, height, depth } = FORTIFICATIONS[type];
      this.addBox(width, height, depth, 0, height / 2, 0);
    }
  }

  show(type, point, angle, valid, width) {
    this.setType(type);
    this.root.position.set(point.x, 0.03, point.z);
    this.root.rotation.y = angle;
    this.root.scale.x = width ? width / FORTIFICATIONS[type].width : 1;
    this.material.color.set(valid ? '#6fffc1' : '#ff6472');
    this.root.visible = true;
  }

  update(delta) {
    this.elapsed += delta;
    this.material.opacity = 0.42 + Math.sin(this.elapsed * 3) * 0.08;
  }

  hide() { this.root.visible = false; }

  dispose() {
    this.scene.remove(this.root);
    for (const geometry of this.geometries) geometry.dispose();
    this.material.dispose();
  }
}

export class TrackPlacementPreview {
  constructor(scene) {
    this.dominoes = new THREE.InstancedMesh(new THREE.BoxGeometry(0.35, 0.6, 0.08),
      new THREE.MeshBasicMaterial({ color: '#9affdd', transparent: true, opacity: 0.63, depthWrite: false }),
      MAX_TRACK_DRAFT * 4);
    this.dominoes.frustumCulled = false;
    this.dominoes.count = 0;
    this.marker = new THREE.Mesh(new THREE.RingGeometry(0.31, 0.42, 24),
      new THREE.MeshBasicMaterial({ color: '#9affdd', side: THREE.DoubleSide, depthTest: false }));
    this.marker.rotation.x = -Math.PI / 2;
    this.marker.renderOrder = 5;
    this.marker.visible = false;
    this.pose = new THREE.Object3D();
    scene.add(this.dominoes, this.marker);
  }

  show(items, marker, valid = true) {
    if (this.items !== items) {
      this.items = items;
      let index = 0;
      for (const item of items) {
        for (const { position, angle } of trackWorldPoints(item)) {
          this.pose.position.set(position.x, TRACK_HEIGHT + 0.37, position.z);
          this.pose.rotation.y = angle;
          this.pose.updateMatrix();
          this.dominoes.setMatrixAt(index++, this.pose.matrix);
        }
      }
      this.dominoes.count = index;
      if (index > 0) this.dominoes.instanceMatrix.needsUpdate = true;
    }
    this.marker.visible = Boolean(marker);
    if (marker) {
      this.marker.position.set(marker.x, marker.y, marker.z);
      this.marker.material.color.set(valid ? '#9affdd' : '#ff796e');
    }
  }

  dispose() {
    this.dominoes.dispose();
    for (const mesh of [this.dominoes, this.marker]) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}
