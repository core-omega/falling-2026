import * as THREE from 'three';

const CRACK_SECONDS = 0.65;
const BLAST_SECONDS = 1.4;
const AXIS = new THREE.Vector3(0.34, 0.71, 0.53);
const CORE = new THREE.Vector3();

function fractureEdge(start, end) {
  const middle = start.clone().add(end).normalize();
  const bend = Math.sin(middle.dot(AXIS) * 25) * 0.09;
  return middle.addScaledVector(new THREE.Vector3().crossVectors(middle, AXIS).normalize(), bend).normalize();
}

function fragmentGeometry([a, b, c], pivot, direction) {
  const edge = [a, fractureEdge(a, b), b, fractureEdge(b, c), c, fractureEdge(c, a)];
  const positions = [];
  const normals = [];
  const planetPositions = [];
  const interior = [];
  const recordTriangle = (first, second, third, inner) => {
    const normal = new THREE.Vector3().subVectors(second, first)
      .cross(new THREE.Vector3().subVectors(third, first)).normalize();
    for (const point of [first, second, third]) {
      const vertexNormal = inner ? normal : point;
      positions.push(point.x - pivot.x, point.y - pivot.y, point.z - pivot.z);
      normals.push(vertexNormal.x, vertexNormal.y, vertexNormal.z);
      planetPositions.push(point.x, point.y, point.z);
      interior.push(Number(inner));
    }
  };
  for (const [index, point] of edge.entries()) {
    const next = edge[(index + 1) % edge.length];
    recordTriangle(point, next, direction, false);
    recordTriangle(next, point, CORE, true);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('aPlanetPosition', new THREE.Float32BufferAttribute(planetPositions, 3));
  geometry.setAttribute('aFractureInterior', new THREE.Float32BufferAttribute(interior, 1));
  return geometry;
}

function blastMesh(geometry, color) {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    color, transparent: true, opacity: 0, side: THREE.DoubleSide,
    depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
  }));
  mesh.visible = false;
  mesh.renderOrder = 3;
  return mesh;
}

export class PlanetDestruction {
  constructor(scene, body, center, surfaceTop, angle, onBlast) {
    this.center = center;
    this.surfaceTop = surfaceTop;
    this.radius = body.radius;
    this.orbitRadius = body.orbitRadius;
    this.age = 0;
    this.onBlast = onBlast;
    this.burstAngle = null;
    this.root = new THREE.Group();
    scene.add(this.root);

    this.material = body.material.clone();
    this.material.defines.FRACTURED_PLANET = 1;
    this.material.uniforms.uFractureHeat = { value: 0 };
    this.material.uniforms.uOpacity.value = 1;
    this.material.transparent = false;
    this.material.depthWrite = true;

    const radial = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
    const tangent = new THREE.Vector3(-radial.z, 0, radial.x);
    const spread = Math.max(1.45, this.radius * 4.1);
    const tilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.57, body.phase, 0.28));
    const template = new THREE.IcosahedronGeometry(1, 0);
    const vertices = template.attributes.position;
    this.fragments = [];
    for (let index = 0; index < vertices.count; index += 3) {
      const corners = [0, 1, 2].map((offset) =>
        new THREE.Vector3().fromBufferAttribute(vertices, index + offset).normalize().applyQuaternion(tilt));
      const pivot = corners[0].clone().add(corners[1]).add(corners[2]).multiplyScalar(0.22);
      const direction = pivot.clone().normalize();
      const mesh = new THREE.Mesh(fragmentGeometry(corners, pivot, direction), this.material);
      mesh.scale.setScalar(this.radius);
      this.root.add(mesh);

      const radialOffset = Math.max(-this.orbitRadius * 0.26, direction.dot(radial) * spread);
      this.fragments.push({
        mesh, pivot, direction, radialOffset,
        arc: direction.dot(tangent) * spread * 1.4 / this.orbitRadius,
        lift: direction.y * Math.min(1.18, Math.max(0.68, this.radius * 2.6)),
        orbitalRate: (this.orbitRadius / (this.orbitRadius + radialOffset)) ** 1.5,
        spinAxis: new THREE.Vector3().crossVectors(direction, AXIS).normalize(),
        spinRate: 0.55 + (index % 7) * 0.14
      });
    }
    template.dispose();

    this.wave = blastMesh(new THREE.RingGeometry(0.94, 1, 80), '#ffc594');
    this.wave.rotation.x = -Math.PI / 2;
    this.echo = blastMesh(new THREE.RingGeometry(0.965, 1, 72), '#ff7551');
    this.echo.rotation.x = -Math.PI / 2;
    this.flash = blastMesh(new THREE.SphereGeometry(1, 20, 12), '#fff2d1');
    this.blast = [this.wave, this.echo, this.flash];
    this.root.add(...this.blast);
    this.update(0, angle);
  }

  update(delta, angle) {
    this.age += delta;
    this.material.uniforms.uTime.value += delta;
    const crack = Math.min(1, this.age / CRACK_SECONDS);
    const burst = Math.max(0, this.age - CRACK_SECONDS);
    if (this.burstAngle === null && crack === 1) {
      this.burstAngle = angle;
      const x = this.center.x + Math.cos(angle) * this.orbitRadius;
      const z = this.center.z + Math.sin(angle) * this.orbitRadius;
      this.wave.position.set(x, this.surfaceTop + 0.085, z);
      this.echo.position.set(x, this.center.y, z);
      this.flash.position.copy(this.echo.position);
      this.onBlast?.();
    }

    if (this.blast.length && crack === 1) {
      if (burst < BLAST_SECONDS) this.updateBlast(burst / BLAST_SECONDS);
      else this.disposeBlast();
    }
    this.material.uniforms.uFractureHeat.value = crack ** 2 * Math.exp(-burst * 1.7);

    const spread = 1 - Math.exp(-burst * 2.6);
    const orbitalTravel = angle - (this.burstAngle ?? angle);
    for (const fragment of this.fragments) {
      const { mesh, pivot, direction, radialOffset, arc, lift, orbitalRate, spinAxis, spinRate } = fragment;
      const radius = this.orbitRadius + radialOffset * spread;
      const phase = angle + (arc + orbitalTravel * (orbitalRate - 1)) * spread;
      mesh.position.set(
        this.center.x + Math.cos(phase) * radius,
        this.center.y + lift * spread * Math.cos(phase - (this.burstAngle ?? angle)),
        this.center.z + Math.sin(phase) * radius
      );
      mesh.position.addScaledVector(pivot, this.radius * (1 - spread));
      mesh.position.addScaledVector(direction, this.radius * 0.32 * crack ** 3 * (1 - spread));
      mesh.quaternion.setFromAxisAngle(spinAxis, (burst * spinRate) % (Math.PI * 2));
    }
  }

  updateBlast(progress) {
    const travel = 1 - (1 - progress) ** 2;
    const radius = this.radius + travel * Math.max(3.5, this.radius * 8.2);
    this.wave.visible = true;
    this.wave.scale.setScalar(radius);
    this.wave.material.opacity = (1 - progress) ** 1.7 * 0.94;
    this.echo.visible = true;
    this.echo.scale.setScalar(radius * 0.79);
    this.echo.material.opacity = (1 - progress) ** 2 * 0.7;
    this.flash.visible = progress < 0.36;
    this.flash.scale.setScalar(this.radius * (1.65 + progress * 5));
    this.flash.material.opacity = Math.max(0, 1 - progress / 0.36) ** 2 * 0.75;
  }

  disposeBlast() {
    for (const mesh of this.blast) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.blast.length = 0;
  }

  dispose() {
    this.disposeBlast();
    for (const { mesh } of this.fragments) mesh.geometry.dispose();
    this.material.dispose();
    this.root.removeFromParent();
  }
}
