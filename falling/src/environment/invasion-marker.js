import * as THREE from 'three';

export class InvasionMarker {
  constructor(scene, surfaceTop) {
    this.surfaceTop = surfaceTop;
    this.root = new THREE.Group();
    scene.add(this.root);
    this.root.visible = false;
    this.target = new THREE.Vector3();
    this.source = new THREE.Vector3();
    this.elapsed = 0;

    const ringGeometry = new THREE.RingGeometry(0.92, 1, 64);
    this.ring = new THREE.Mesh(ringGeometry, new THREE.MeshBasicMaterial({ color: '#ff6a84', transparent: true,
      opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    this.root.add(this.ring);

    const route = new THREE.BufferGeometry();
    route.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    route.setAttribute('lineDistance', new THREE.BufferAttribute(new Float32Array(2), 1));
    this.route = new THREE.Line(route, new THREE.LineDashedMaterial({ color: '#ff7b91', dashSize: 0.46, gapSize: 0.26,
      transparent: true, opacity: 0.65, depthWrite: false, toneMapped: false }));
    this.route.frustumCulled = false;
    this.root.add(this.route);
  }

  update(delta, camera, avatar, raid) {
    this.root.visible = Boolean(raid);
    if (!raid) return;
    this.route.visible = !raid.tutorial;
    this.ring.material.color.set(raid.tutorial ? '#9df9e6' : '#ff6a84');
    this.elapsed += delta;
    avatar.getWorldPosition(this.source);
    raid.mesh.getWorldPosition(this.target);
    this.ring.position.copy(this.target);
    this.ring.position.y += raid.lift;
    this.ring.quaternion.copy(camera.quaternion);
    this.ring.scale.setScalar(Math.max(1.05, raid.radius * 1.35) * (1 + 0.1 * Math.sin(this.elapsed * 4)));
    this.ring.material.opacity = 0.8 + 0.16 * Math.sin(this.elapsed * 4);
    if (raid.tutorial) return;

    const positions = this.route.geometry.attributes.position;
    const distances = this.route.geometry.attributes.lineDistance;
    positions.setXYZ(0, this.source.x, this.surfaceTop + 0.12, this.source.z);
    positions.setXYZ(1, this.target.x, this.surfaceTop + 0.12, this.target.z);
    distances.setX(1, Math.hypot(this.source.x - this.target.x, this.source.z - this.target.z));
    positions.needsUpdate = true;
    distances.needsUpdate = true;
  }

  dispose() {
    this.root.removeFromParent();
    for (const visual of [this.ring, this.route]) {
      visual.geometry.dispose();
      visual.material.dispose();
    }
  }
}
