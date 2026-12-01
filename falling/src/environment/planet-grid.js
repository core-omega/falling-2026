import * as THREE from 'three';
import { arenaBounds, arenaSides, BUMPER_MIN_OFFSET, BUMPER_RANGE, COURSE_HALF_LENGTH, COURSE_LENGTH, COURSE_WIDTH,
  inArena, LAUNCH_ORIGIN, TARGET } from '../game/arena-layout.js';

export class PlanetGrid {
  constructor(sourcePlanet, width, height, battlefield, platform = null) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#080e1a');
    this.camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 200);
    this.camera.position.set(0, 43, 48);
    this.camera.lookAt(0, 1.4, -1);
    this.geometries = [];
    this.materials = [];
    const [left, right] = arenaSides(battlefield);
    const outline = [...right, ...left.reverse()];
    const shape = new THREE.Shape(outline.map(({ x, z }) => new THREE.Vector2(x, -z)));
    const floorGeometry = new THREE.ShapeGeometry(shape);
    const hullGeometry = new THREE.ExtrudeGeometry(shape, { depth: 0.5, bevelEnabled: false });
    const hullMaterial = new THREE.MeshStandardMaterial({
      color: battlefield.ground, emissive: battlefield.accent, emissiveIntensity: 0.08, roughness: 0.82
    });
    const hull = new THREE.Mesh(hullGeometry, hullMaterial);
    hull.rotation.x = -Math.PI / 2;
    hull.position.y = -0.55;
    this.scene.add(hull);
    this.geometries.push(hullGeometry);
    this.materials.push(hullMaterial);
    this.floorMaterial = new THREE.ShaderMaterial({
      uniforms: {
        ground: { value: new THREE.Color(battlefield.ground) },
        accent: { value: new THREE.Color(battlefield.accent) },
        turf: { value: new THREE.Color(battlefield.turf) },
        laneBounds: { value: Array.from({ length: COURSE_LENGTH + 1 }, (_, index) =>
          new THREE.Vector2(...arenaBounds(index - COURSE_HALF_LENGTH, battlefield))) },
        pattern: { value: battlefield.pattern },
        time: { value: 0 }
      },
      vertexShader: `
        varying vec2 fieldUv;
        void main() {
          fieldUv = position.xy / vec2(20.0, 40.0) + 0.5;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 ground;
        uniform vec3 accent;
        uniform vec3 turf;
        uniform vec2 laneBounds[41];
        uniform int pattern;
        uniform float time;
        varying vec2 fieldUv;
        void main() {
          vec2 p = (fieldUv - 0.5) * vec2(20.0, 40.0);
          float grain = fract(sin(dot(floor(p * 20.0), vec2(127.1, 311.7))) * 43758.5453);
          float mark;
          if (pattern == 0) {
            mark = pow(0.5 + 0.5 * sin(p.x * 2.0 + sin(p.y * 0.45) * 2.0), 9.0);
          } else if (pattern == 1) {
            vec2 plate = abs(fract(p / 2.0) - 0.5);
            mark = smoothstep(0.46, 0.49, max(plate.x, plate.y));
          } else if (pattern == 2) {
            mark = 0.5 + 0.5 * sin(p.x * 0.8 + p.y * 1.7 + sin(p.x * 0.5) - time * 0.7);
          } else if (pattern == 3 || pattern == 6) {
            float seam = abs(sin(p.x * 0.9 + p.y * 0.55 + sin(p.y * 2.0)));
            mark = (1.0 - smoothstep(0.025, 0.13, seam)) * (0.7 + 0.3 * sin(p.y + time * 2.0));
          } else if (pattern == 4) {
            mark = pow(0.5 + 0.5 * sin(p.y * 2.2 + sin(p.x * 1.1 + time) * 1.8 + time * 1.2), 5.0);
          } else if (pattern == 5) {
            mark = pow(0.5 + 0.5 * sin(p.x * 3.4 - p.y * 2.7 + sin(p.y)), 18.0);
          } else {
            mark = 0.5 + 0.5 * sin(p.y * 1.7 + sin(p.x * 0.55 - time * 0.7) * 2.0);
          }
          float courseDepth = clamp(20.0 - p.y, 0.0, 40.0);
          int slice = min(int(courseDepth), 39);
          vec2 edges = mix(laneBounds[slice], laneBounds[slice + 1], courseDepth - float(slice));
          float bend = (edges.x + edges.y) * 0.5;
          float laneWidth = max(1.5, (edges.y - edges.x) * 0.34);
          float fairway = 1.0 - smoothstep(laneWidth - 0.2, laneWidth + 0.16, abs(p.x - bend));
          float mowing = step(0.5, fract(p.y / 4.5));
          float green = 1.0 - smoothstep(0.87, 1.0, length(vec2(p.x / 4.6, (p.y - 17.8) / 3.8)));
          float tee = 1.0 - smoothstep(0.88, 1.0, length(vec2(p.x / 2.5, (p.y + 17.0) / 2.35)));
          vec3 color = mix(ground, turf * (0.86 + mowing * 0.19), fairway * 0.9);
          color = mix(color, mix(turf, vec3(0.068, 0.22, 0.069), 0.55) * 1.23, max(green, tee));
          color = mix(color, accent, mark * 0.11 + grain * 0.017);
          gl_FragColor = vec4(color, 1.0);
          #include <colorspace_fragment>
        }
      `
    });
    const floor = new THREE.Mesh(floorGeometry, this.floorMaterial);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.035;
    this.scene.add(floor);
    this.geometries.push(floorGeometry);
    this.materials.push(this.floorMaterial);
    const rimGeometry = new THREE.BufferGeometry().setFromPoints(
      outline.map(({ x, z }) => new THREE.Vector3(x, 0.07, z))
    );
    const rimMaterial = new THREE.LineBasicMaterial({ color: battlefield.accent });
    this.scene.add(new THREE.LineLoop(rimGeometry, rimMaterial));
    this.geometries.push(rimGeometry);
    this.materials.push(rimMaterial);

    this.createGreen();
    this.placementTiles = [];
    const placementGeometry = new THREE.PlaneGeometry(0.84, 0.84);
    const placementMaterial = new THREE.MeshBasicMaterial({
      color: '#64e8bd', transparent: true, opacity: 0.16,
      depthWrite: false, side: THREE.DoubleSide
    });
    this.placementMaterial = placementMaterial;
    this.elapsed = 0;
    this.geometries.push(placementGeometry);
    this.materials.push(placementMaterial);
    for (let row = 0; row < COURSE_LENGTH; row += 1) {
      for (let column = 0; column < COURSE_WIDTH; column += 1) {
        const x = column - (COURSE_WIDTH - 1) / 2;
        const z = row - (COURSE_LENGTH - 1) / 2;
        if (!inArena(x, z, battlefield, 0.45)) continue;
        const placement = new THREE.Mesh(placementGeometry, placementMaterial);
        placement.position.set(x, 0.035, z);
        placement.rotation.x = -Math.PI / 2;
        placement.visible = false;
        this.scene.add(placement);
        this.placementTiles.push(placement);
      }
    }
    if (battlefield.wind) {
      const windGeometry = new THREE.BufferGeometry();
      this.windStreaks = Array.from({ length: 30 }, (_, index) => ({
        x: Math.sin(index * 14.41) * 9, z: -15 + (index * 7.29) % 30
      }));
      windGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.windStreaks.length * 6), 3));
      const windMaterial = new THREE.LineBasicMaterial({
        color: battlefield.accent, transparent: true, depthWrite: false
      });
      this.windLines = new THREE.LineSegments(windGeometry, windMaterial);
      this.windLines.frustumCulled = false;
      this.scene.add(this.windLines);
      this.geometries.push(windGeometry);
      this.materials.push(windMaterial);
      this.windProfile = battlefield;
    }

    if (platform) {
      this.subject = platform.model.clone(true);
      this.subject.getObjectByName('Cannon charge')?.removeFromParent();
      this.subject.traverse((child) => {
        if (!child.isMesh && !child.isLineSegments) return;
        child.geometry = child.geometry.clone();
        child.material = child.material.clone();
        this.geometries.push(child.geometry);
        this.materials.push(child.material);
      });
      this.subject.position.set(0, 6, -32);
      this.subject.scale.setScalar(3.15);
    } else {
      const planetMaterial = sourcePlanet.material.clone();
      planetMaterial.uniforms.uOpacity.value = 1;
      planetMaterial.uniforms.uSunPosition.value.set(-12, 14, 10);
      this.materials.push(planetMaterial);
      this.planet = new THREE.Mesh(sourcePlanet.geometry, planetMaterial);
      this.planet.position.set(0, 13, -34);
      this.planet.scale.setScalar(5.5);
      this.subject = this.planet;
    }
    this.scene.add(this.subject);
    this.scene.add(new THREE.HemisphereLight(0xc4dcff, 0x142033, 2));
    const light = new THREE.DirectionalLight(0xffffff, 2);
    light.position.set(-5, 12, 8);
    this.scene.add(light);
  }

  addMesh(geometry, material, parent = this.scene) {
    this.geometries.push(geometry);
    this.materials.push(material);
    const mesh = new THREE.Mesh(geometry, material);
    parent.add(mesh);
    return mesh;
  }

  createGreen() {
    const trim = new THREE.MeshBasicMaterial({ color: '#f2ebb1' });
    this.targetTile = this.addMesh(new THREE.BoxGeometry(TARGET.width, 0.065, TARGET.depth),
      new THREE.MeshStandardMaterial({ color: '#359f63', emissive: '#35bd78',
        emissiveIntensity: 0.3, roughness: 0.72 }));
    this.targetTile.position.set(TARGET.x, 0.025, TARGET.z);
    const cup = this.addMesh(new THREE.CircleGeometry(0.46, 32),
      new THREE.MeshBasicMaterial({ color: '#111a16' }));
    cup.position.set(TARGET.x, 0.061, TARGET.z);
    cup.rotation.x = -Math.PI / 2;
    const pole = this.addMesh(new THREE.CylinderGeometry(0.035, 0.035, 2.1, 8), trim);
    pole.position.set(TARGET.x, 1.07, TARGET.z);
    const pennant = new THREE.Shape([
      new THREE.Vector2(0, 0), new THREE.Vector2(1.1, 0.24), new THREE.Vector2(0, 0.52)
    ]);
    const flag = this.addMesh(new THREE.ShapeGeometry(pennant),
      new THREE.MeshBasicMaterial({ color: '#ffd15b', side: THREE.DoubleSide }));
    flag.position.set(TARGET.x, 1.6, TARGET.z);
    const tee = this.addMesh(new THREE.RingGeometry(0.7, 0.82, 32), trim);
    tee.rotation.x = -Math.PI / 2;
    tee.position.set(LAUNCH_ORIGIN.x, 0.05, LAUNCH_ORIGIN.z);
    this.healthBar = new THREE.Group();
    this.healthBar.position.set(TARGET.x, 2.65, TARGET.z);
    this.scene.add(this.healthBar);
    this.addMesh(new THREE.PlaneGeometry(2.3, 0.23), new THREE.MeshBasicMaterial({ color: '#121c19' }), this.healthBar);
    this.healthFill = this.addMesh(new THREE.PlaneGeometry(2.16, 0.12),
      new THREE.MeshBasicMaterial({ color: '#a6ee78' }), this.healthBar);
    this.healthFill.position.z = 0.01;
  }

  showBumperRange(battlefield) {
    const points = [];
    const segments = 96;
    const pointAt = (index) => {
      const angle = index / segments * Math.PI * 2;
      return new THREE.Vector3(TARGET.x + Math.cos(angle) * BUMPER_RANGE, 0.095,
        TARGET.z + Math.sin(angle) * BUMPER_RANGE);
    };
    const inside = (point) => point.z >= TARGET.z + BUMPER_MIN_OFFSET && inArena(point.x, point.z, battlefield, 0.15);
    for (let index = 0; index < segments; index += 2) {
      const first = pointAt(index);
      const last = pointAt(index + 1);
      if (inside(first) && inside(last)) points.push(first, last);
    }
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    const material = new THREE.LineBasicMaterial({ color: '#92eaff', transparent: true, opacity: 0.75,
      depthWrite: false, toneMapped: false });
    this.geometries.push(geometry);
    this.materials.push(material);
    this.scene.add(new THREE.LineSegments(geometry, material));
  }

  setTargetHealth(health) {
    const ratio = health / TARGET.health;
    this.healthFill.visible = ratio > 0;
    this.healthFill.scale.x = ratio;
    this.healthFill.position.x = (ratio - 1) * 1.08;
    this.healthFill.material.color.set(ratio > 0.4 ? '#a6ee78' : '#ff7a5c');
    this.targetTile.material.color.set(ratio > 0 ? '#359f63' : '#50372c');
    this.targetTile.material.emissiveIntensity = ratio > 0 ? 0.3 : 0.05;
  }

  showCapture() {
    const ring = this.addMesh(new THREE.RingGeometry(0.94, 1, 64), new THREE.MeshBasicMaterial({
      color: '#ff4c64', transparent: true, opacity: 0.92, depthWrite: false, toneMapped: false
    }));
    ring.position.copy(this.subject.position);
    ring.quaternion.copy(this.camera.quaternion);
    ring.scale.setScalar(5.9);
    this.capture = { ring, age: 0 };
  }

  showPlacementAreas(isValid) {
    for (const tile of this.placementTiles) {
      tile.visible = Boolean(isValid && isValid(tile.position));
    }
  }

  update(delta, wind = 0) {
    this.elapsed += delta;
    this.floorMaterial.uniforms.time.value = this.elapsed;
    this.placementMaterial.opacity = 0.13 + Math.sin(this.elapsed * 2) * 0.035;
    this.healthBar.quaternion.copy(this.camera.quaternion);
    this.subject.rotation.y += delta * 0.1;
    if (this.planet) this.planet.material.uniforms.uTime.value += delta;
    if (this.capture?.ring.visible) {
      const capture = this.capture;
      capture.age += delta;
      const progress = Math.min(1, capture.age / 1.15);
      capture.ring.quaternion.copy(this.camera.quaternion);
      capture.ring.scale.setScalar(5.9 + progress * 6.8);
      capture.ring.material.opacity = 0.92 * (1 - progress);
      capture.ring.visible = progress < 1;
    }
    if (this.windLines) this.updateWind(delta, wind);
  }

  updateWind(delta, wind) {
    this.windLines.material.opacity = Math.min(0.65, Math.abs(wind) * 0.028);
    const positions = this.windLines.geometry.attributes.position;
    for (const [index, streak] of this.windStreaks.entries()) {
      streak.x = THREE.MathUtils.euclideanModulo(streak.x + wind * delta * 0.48 + 10, 20) - 10;
      const end = streak.x + wind * 0.065;
      const visible = inArena(streak.x, streak.z, this.windProfile, 0.22)
        && inArena(end, streak.z, this.windProfile, 0.22);
      positions.setXYZ(index * 2, streak.x, 0.16 + (index % 3) * 0.19, streak.z);
      positions.setXYZ(index * 2 + 1, visible ? end : streak.x, 0.16 + (index % 3) * 0.19, streak.z);
    }
    positions.needsUpdate = true;
  }

  resize(width, height) {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  dispose() {
    for (const geometry of this.geometries) geometry.dispose();
    for (const material of this.materials) material.dispose();
  }
}
