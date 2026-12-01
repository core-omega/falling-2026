import * as THREE from 'three';
import biomes from '../data/biomes.json';
import { PLANET_OWNERS } from '../game/energy.js';
import { HOURS_PER_GAME_YEAR, REAL_SECONDS_PER_GAME_YEAR } from '../game/time.js';
import { orbitRadius as scaledOrbitRadius } from '../game/system-config.js';
import planetFragmentShader from '../shaders/planet.frag?raw';
import planetVertexShader from '../shaders/planet.vert?raw';
import stabilityFragmentShader from '../shaders/planet-stability.frag?raw';
import stabilityVertexShader from '../shaders/planet-stability.vert?raw';
import { PlanetDestruction } from './planet-destruction.js';

const PLANET_RADIUS_PER_EARTH = 0.42;
const ORBIT_RING_WIDTH = 0.055;
const ORBIT_RING_HEIGHT = 0.035;
const ORBIT_RING_OPACITY = 0.48;
const PLANET_CREATION_INTERVAL = 0.85;
const BODY_CREATION_DURATION = 1.4;
const TRANSFER_DURATION = 1.35;
const OWNER_COLORS = { neutral: 0x8d9cab, creator: 0x45afff, destroyer: 0xff4c64 };
const HALO_COLORS = { neutral: 0xd5e3e9, creator: 0x7bcaff, destroyer: 0xff8295 };
// Compress orbital motion for readability while preserving relative periods.
const ORBIT_VISUAL_SPEED = 0.15;
const SIMULATED_HOURS_PER_SECOND = HOURS_PER_GAME_YEAR / REAL_SECONDS_PER_GAME_YEAR
  * ORBIT_VISUAL_SPEED;

function validateSystem(data) {
  if (!Array.isArray(data?.planets) || data.planets.length === 0) {
    throw new Error('Solar system must contain at least one planet.');
  }
  const orbits = new Set();
  for (const [index, planet] of data.planets.entries()) {
    if (!Object.hasOwn(biomes, planet.type)
      || !planetFragmentShader.includes(`defined(BIOME_${planet.type.toUpperCase()})`)
      || !Number.isFinite(planet.size) || planet.size <= 0
      || !Number.isFinite(planet.orbit) || planet.orbit <= 0
      || !Number.isFinite(planet.period) || planet.period <= 0
      || !Number.isFinite(planet.start)
      || !Number.isFinite(planet.inhabitants) || planet.inhabitants < 0) {
      throw new Error(`Invalid solar system planet at index ${index}.`);
    }
    if (orbits.has(planet.orbit)) {
      throw new Error(`Duplicate solar system orbit at index ${index}.`);
    }
    orbits.add(planet.orbit);
  }
}

export class SolarSystem {
  constructor(scene, { systemData, center, surfaceTop, arenaSize, onPlanetCreated }) {
    validateSystem(systemData);
    this.scene = scene;
    this.center = center.clone();
    this.surfaceTop = surfaceTop;
    this.elapsed = 0;
    this.orbitalElapsed = 0;
    this.onPlanetCreated = onPlanetCreated;
    this.createdPlanetCount = 0;
    this.planetGeometry = new THREE.SphereGeometry(1, 28, 20);
    this.selectionGeometry = new THREE.SphereGeometry(1.22, 16, 10);
    this.selectionMaterial = new THREE.MeshBasicMaterial({
      color: '#409dff', wireframe: true, transparent: true, opacity: 0.8,
      depthWrite: false, toneMapped: false
    });
    this.selection = new THREE.Mesh(this.selectionGeometry, this.selectionMaterial);
    this.selection.visible = false;
    this.transferGeometry = new THREE.TorusGeometry(1, 0.04, 8, 48);
    this.transfers = [];

    const maximumOrbitAU = Math.max(...systemData.planets.map((planet) => planet.orbit));
    this.bodies = systemData.planets.map((planet, index) => {
      const orbitRadius = scaledOrbitRadius(planet.orbit, maximumOrbitAU, arenaSize);
      const ringGeometry = new THREE.RingGeometry(
        orbitRadius - ORBIT_RING_WIDTH,
        orbitRadius,
        144
      );
      const ringMaterial = new THREE.MeshBasicMaterial({
        color: OWNER_COLORS.neutral,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false
      });
      const ring = new THREE.Mesh(ringGeometry, ringMaterial);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(center.x, surfaceTop + ORBIT_RING_HEIGHT, center.z);
      ring.renderOrder = 1;
      this.scene.add(ring);

      const color = biomes[planet.type].color;
      const biomeDefine = `BIOME_${planet.type.toUpperCase()}`;
      const material = new THREE.ShaderMaterial({
        defines: { [biomeDefine]: 1 },
        uniforms: {
          uColor: { value: new THREE.Color(color) },
          uSunPosition: { value: center.clone() },
          uTime: { value: 0 },
          uOpacity: { value: 0 }
        },
        vertexShader: planetVertexShader,
        fragmentShader: planetFragmentShader,
        transparent: true,
        depthWrite: false
      });
      const mesh = new THREE.Mesh(this.planetGeometry, material);
      const radius = planet.size * PLANET_RADIUS_PER_EARTH;
      const position = planet.start;
      mesh.position.set(
        center.x + Math.cos(position) * orbitRadius,
        center.y,
        center.z + Math.sin(position) * orbitRadius
      );
      mesh.scale.setScalar(0.001);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.renderOrder = 2;
      this.scene.add(mesh);

      const connectorGeometry = new THREE.BufferGeometry();
      connectorGeometry.setAttribute(
        'position',
        new THREE.BufferAttribute(new Float32Array(6), 3)
      );
      const connectorMaterial = new THREE.LineBasicMaterial({
        color: OWNER_COLORS.neutral,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        toneMapped: false
      });
      const connector = new THREE.Line(connectorGeometry, connectorMaterial);
      connector.renderOrder = 2;
      connector.frustumCulled = false;
      this.scene.add(connector);

      return {
        data: planet,
        orbitRadius,
        radius,
        phase: planet.start,
        creationDelay: index * PLANET_CREATION_INTERVAL,
        ring,
        ringMaterial,
        mesh,
        material,
        connector,
        connectorMaterial,
        owner: PLANET_OWNERS.NEUTRAL,
        created: false
      };
    });
  }

  update(delta, orbitalDelta = delta) {
    this.elapsed += delta;
    this.orbitalElapsed += orbitalDelta;
    for (const body of this.bodies) {
      const angle = this.orbitalAngle(body);
      if (body.destroyed) {
        body.destruction.update(delta, angle);
        continue;
      }
      const creationProgress = THREE.MathUtils.clamp(
        (this.elapsed - body.creationDelay) / BODY_CREATION_DURATION,
        0,
        1
      );
      const easedProgress = 1 - ((1 - creationProgress) ** 3);
      body.ringMaterial.opacity = ORBIT_RING_OPACITY * easedProgress;
      body.mesh.scale.setScalar(Math.max(0.001, body.radius * easedProgress));
      body.material.uniforms.uTime.value = this.elapsed;
      body.material.uniforms.uOpacity.value = easedProgress;

      const x = this.center.x + Math.cos(angle) * body.orbitRadius;
      const z = this.center.z + Math.sin(angle) * body.orbitRadius;
      body.mesh.position.set(
        x,
        this.center.y,
        z
      );

      const connectorPositions = body.connector.geometry.attributes.position;
      connectorPositions.setXYZ(0, x, this.center.y - body.radius * easedProgress, z);
      connectorPositions.setXYZ(
        1,
        x,
        body.ring.position.y + 0.01,
        z
      );
      connectorPositions.needsUpdate = true;
      body.connectorMaterial.opacity = 0.62 * easedProgress;

      if (creationProgress >= 1 && !body.created) {
        body.created = true;
        this.createdPlanetCount += 1;
        this.onPlanetCreated?.(this.createdPlanetCount, body.data);
      }
    }
    this.updateTransfers(delta);
  }

  orbitalAngle(body) {
    return body.phase + this.orbitalElapsed * Math.PI * 2 * SIMULATED_HOURS_PER_SECOND / body.data.period;
  }

  syncStabilityHalos(planets) {
    for (const [index, body] of this.bodies.entries()) {
      const planet = planets[index];
      if (!body.created || body.destroyed || !planet || planet.destroyed) {
        if (body.stabilityHalo) body.stabilityHalo.visible = false;
        continue;
      }
      const halo = body.stabilityHalo ??= this.createStabilityHalo(body.mesh);
      halo.visible = true;
      halo.material.uniforms.uStability.value = THREE.MathUtils.clamp(planet.stability / 100, 0, 1);
      halo.material.uniforms.uColor.value.setHex(HALO_COLORS[planet.owner]);
    }
  }

  createStabilityHalo(planetMesh) {
    this.stabilityHaloGeometry ??= new THREE.RingGeometry(0.8, 1, 64);
    const material = new THREE.ShaderMaterial({
      uniforms: { uStability: { value: 1 }, uColor: { value: new THREE.Color() } },
      vertexShader: stabilityVertexShader,
      fragmentShader: stabilityFragmentShader,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false
    });
    const halo = new THREE.Mesh(this.stabilityHaloGeometry, material);
    halo.scale.setScalar(1.62);
    halo.renderOrder = 3;
    halo.frustumCulled = false;
    planetMesh.add(halo);
    return halo;
  }

  setPlanetOwner(index, owner, { animate = true } = {}) {
    const body = this.bodies[index];
    if (!body?.created || body.destroyed || body.owner === owner) return;
    body.owner = owner;
    this.cancelTransfer(body);
    const color = new THREE.Color(OWNER_COLORS[owner]);
    if (!animate) {
      body.ringMaterial.color.copy(color);
      body.connectorMaterial.color.copy(color);
      return;
    }
    const rings = [-Math.PI / 2, -0.39].map((pitch) => {
      const ring = new THREE.Mesh(this.transferGeometry, new THREE.MeshBasicMaterial({
        color, opacity: 0, transparent: true, depthWrite: false,
        blending: THREE.AdditiveBlending, toneMapped: false
      }));
      ring.rotation.x = pitch;
      ring.position.copy(body.mesh.position);
      this.scene.add(ring);
      return ring;
    });
    const transfer = { body, rings, color, oldColor: body.ringMaterial.color.clone(), age: 0 };
    body.transfer = transfer;
    this.transfers.push(transfer);
  }

  syncPlanetOwnership(planets) {
    for (const [index, { owner }] of planets.entries()) {
      this.setPlanetOwner(index, owner, { animate: false });
    }
  }

  updateTransfers(delta) {
    this.transfers = this.transfers.filter((transfer) => {
      const { body, rings, color, oldColor } = transfer;
      transfer.age += delta;
      const fraction = Math.min(1, transfer.age / 0.64);
      body.ringMaterial.color.lerpColors(oldColor, color, fraction);
      body.connectorMaterial.color.copy(body.ringMaterial.color);
      for (const [index, ring] of rings.entries()) {
        const progress = THREE.MathUtils.clamp((transfer.age - index * 0.16) / (TRANSFER_DURATION - 0.16), 0, 1);
        ring.position.copy(body.mesh.position);
        ring.scale.setScalar(Math.max(body.radius, 0.56) * (1 + 3.9 * progress));
        ring.material.opacity = Math.min(1, progress * 12) * (1 - progress) ** 2 * 0.94;
      }
      if (transfer.age < TRANSFER_DURATION) return true;
      this.removeTransfer(transfer);
      return false;
    });
  }

  cancelTransfer(body) {
    const transfer = body.transfer;
    if (!transfer) return;
    this.transfers = this.transfers.filter((active) => active !== transfer);
    this.removeTransfer(transfer);
  }

  removeTransfer({ body, rings }) {
    for (const ring of rings) {
      ring.removeFromParent();
      ring.material.dispose();
    }
    body.transfer = null;
  }

  destroyPlanet(index, onBlast) {
    const body = this.bodies[index];
    if (!body || !body.created || body.destroyed) return;
    this.cancelTransfer(body);
    body.destruction = new PlanetDestruction(this.scene, body, this.center, this.surfaceTop, this.orbitalAngle(body), onBlast);
    body.destroyed = true;
    body.mesh.visible = false;
    if (body.stabilityHalo) body.stabilityHalo.visible = false;
    body.ring.visible = false;
    body.connector.visible = false;
    if (this.selection.parent === body.mesh) {
      this.selection.removeFromParent();
      this.selection.visible = false;
    }
  }

  selectPlanet(index, owner) {
    const body = this.bodies[index];
    this.selection.removeFromParent();
    this.selection.visible = Boolean(body?.created && !body.destroyed);
    if (!this.selection.visible) return;
    this.selectionMaterial.color.setHex(OWNER_COLORS[owner]);
    body.mesh.add(this.selection);
  }

  dispose() {
    for (const transfer of this.transfers) this.removeTransfer(transfer);
    this.transfers.length = 0;
    this.transferGeometry.dispose();
    for (const body of this.bodies) {
      body.destruction?.dispose();
      this.scene.remove(body.ring, body.mesh, body.connector);
      body.ring.geometry.dispose();
      body.ringMaterial.dispose();
      body.connector.geometry.dispose();
      body.connectorMaterial.dispose();
      body.material.dispose();
      body.stabilityHalo?.material.dispose();
    }
    this.planetGeometry.dispose();
    this.stabilityHaloGeometry?.dispose();
    this.selection.removeFromParent();
    this.selectionGeometry.dispose();
    this.selectionMaterial.dispose();
  }
}
