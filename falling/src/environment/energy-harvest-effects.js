import * as THREE from 'three';

const COLORS = { creator: 0x67cbff, destroyer: 0xff586a };
const SAMPLE_COUNT = 28;
const PACKETS = 6;
const DURATION = 1.65;

export class EnergyHarvestEffects {
  constructor(scene) {
    this.root = new THREE.Group();
    scene.add(this.root);
    this.packetGeometry = new THREE.SphereGeometry(0.17, 12, 8);
    this.streams = [];
    this.point = new THREE.Vector3();
    this.span = new THREE.Vector3();
  }

  play(transfers, bodies, avatars, { towardPlanet = false } = {}) {
    for (const { index, owner, amount } of transfers) {
      const planet = bodies[index]?.mesh;
      const avatar = avatars[owner];
      if (!planet || !avatar || bodies[index].destroyed) continue;
      const [source, destination] = towardPlanet ? [avatar, planet] : [planet, avatar];
      const material = new THREE.LineBasicMaterial({
        color: COLORS[owner], transparent: true, depthWrite: false,
        blending: THREE.AdditiveBlending, toneMapped: false
      });
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SAMPLE_COUNT * 3), 3));
      const line = new THREE.Line(geometry, material);
      line.frustumCulled = false;
      const glow = new THREE.MeshBasicMaterial({
        color: COLORS[owner], transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
      });
      const packets = Array.from({ length: PACKETS }, () => new THREE.Mesh(this.packetGeometry, glow));
      for (const packet of packets) packet.visible = false;
      this.root.add(line, ...packets);
      const curve = new THREE.CubicBezierCurve3(new THREE.Vector3(), new THREE.Vector3(),
        new THREE.Vector3(), new THREE.Vector3());
      this.streams.push({
        source, destination, curve, line, packets, glow, age: -index * 0.065, towardPlanet,
        intensity: THREE.MathUtils.clamp(0.34 + Math.sqrt(amount) / 24, 0.34, 0.95)
      });
    }
  }

  update(delta) {
    this.streams = this.streams.filter((stream) => {
      stream.age += delta;
      const { source, destination, curve, line, packets, glow, age, intensity } = stream;
      if (age >= DURATION) {
        this.remove(stream);
        return false;
      }
      line.visible = age > 0;
      if (age <= 0) return true;
      source.getWorldPosition(curve.v0);
      destination.getWorldPosition(curve.v3);
      if (stream.towardPlanet) curve.v0.y += 0.9;
      else curve.v3.y += 0.9;
      this.span.subVectors(curve.v3, curve.v0);
      const lift = Math.min(6.8, 2.7 + this.span.length() * 0.11);
      curve.v1.copy(curve.v0).addScaledVector(this.span, 0.28);
      curve.v2.copy(curve.v0).addScaledVector(this.span, 0.72);
      curve.v1.y += lift;
      curve.v2.y += lift * 0.72;
      const envelope = Math.min(1, age / 0.25, (DURATION - age) / 0.31);
      line.material.opacity = intensity * envelope * 0.65;
      glow.opacity = intensity * envelope;
      const positions = line.geometry.attributes.position;
      for (let index = 0; index < SAMPLE_COUNT; index += 1) {
        curve.getPoint(index / (SAMPLE_COUNT - 1), this.point);
        positions.setXYZ(index, this.point.x, this.point.y, this.point.z);
      }
      positions.needsUpdate = true;
      for (const [index, packet] of packets.entries()) {
        const progress = (age - index * 0.1) / 0.99;
        packet.visible = progress >= 0 && progress <= 1;
        if (!packet.visible) continue;
        curve.getPoint(progress * progress * (3 - 2 * progress), packet.position);
        packet.scale.setScalar(0.62 + intensity * 0.82);
      }
      return true;
    });
  }

  remove({ line, packets, glow }) {
    this.root.remove(line, ...packets);
    line.geometry.dispose();
    line.material.dispose();
    glow.dispose();
  }

  clear() {
    for (const stream of this.streams) this.remove(stream);
    this.streams.length = 0;
  }

  dispose() {
    this.clear();
    this.root.removeFromParent();
    this.packetGeometry.dispose();
  }
}
