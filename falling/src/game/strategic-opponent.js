import * as THREE from 'three';
import { AVATAR_SPEEDS } from '../environment/arena-avatars.js';
import { canBuildFortification, FORTIFICATIONS } from './arena-layout.js';
import { battlefieldFor } from './battlefields.js';
import { difficultyFor } from './difficulty.js';
import { TOOL_COSTS } from './encounter.js';
import { PLANET_OWNERS } from './energy.js';

const { PROTECT, DESTROY, NEUTRAL } = PLANET_OWNERS;
export const COMPUTER_RAID_SECONDS = 45;
const FIRST_RAID = 26;
const RAID_INTERVAL = 65;
const APPROACH_LEAD = 12;
const RAID_BUDGET = TOOL_COSTS.launcher * 6;
const CANNON_RESPONSE = 4;
const DEFENSE_PLACEMENTS = [
  { type: 'wall', x: 1.15, z: -13.8, angle: 0.51, width: FORTIFICATIONS.wall.width },
  { type: 'wall', x: -1.1, z: -10.7, angle: -0.42, width: 3 },
  { type: 'barricade', x: 0, z: -15.5, angle: 0, width: FORTIFICATIONS.barricade.width },
  { type: 'wall', x: 0.6, z: -7.6, angle: 0.55, width: 2.5 }
];

export class StrategicOpponent {
  constructor(game, planetName) {
    this.game = game;
    this.planetName = planetName;
    this.protectDifficulty = difficultyFor(game.settings.difficulty).protect;
    this.targetPosition = new THREE.Vector3();
    this.avatarPosition = new THREE.Vector3();
    this.reset();
  }

  reset() {
    this.role = this.game.selectedRole === PROTECT ? DESTROY : PROTECT;
    this.elapsed = 0;
    this.nextRaidAt = FIRST_RAID;
    this.nextPatrolAt = 0;
    this.nextFortifyAt = 0;
    this.lastPlanet = null;
    this.planetOrder = null;
    this.cannonOrder = null;
    this.attemptedCannons = new WeakSet();
  }

  update(delta) {
    this.elapsed += delta;
    this.game.avatars.groups[this.role].getWorldPosition(this.avatarPosition);
    if (this.role === DESTROY) this.updateDestroy();
    else this.updateProtect();
  }

  distance(mesh) {
    mesh.getWorldPosition(this.targetPosition);
    return Math.hypot(this.targetPosition.x - this.avatarPosition.x, this.targetPosition.z - this.avatarPosition.z);
  }

  pursue(mesh, radius) {
    if (this.distance(mesh) <= radius + 1.5) {
      this.game.avatars.stop(this.role);
      return true;
    }
    this.game.moveNear(mesh, radius, this.role, false);
    return false;
  }

  choosePlanet(accept, penalty) {
    let choice = null;
    let closest = Infinity;
    for (const [index, planet] of this.game.economy.planets.entries()) {
      if (planet.destroyed || !accept(planet)) continue;
      const body = this.game.solarSystem.bodies[index];
      if (!body.created || body.destroyed) continue;
      const cost = this.distance(body.mesh) + penalty(planet, index);
      if (cost >= closest) continue;
      choice = index;
      closest = cost;
    }
    return choice;
  }

  interceptCannon() {
    const { cannons, avatars } = this.game;
    let target = null;
    for (const platform of cannons.entries) {
      if (platform.status !== 'armed' || this.attemptedCannons.has(platform)
        || platform.remaining > cannons.windowSeconds - CANNON_RESPONSE) continue;
      const travel = Math.max(0, this.distance(platform.model) - platform.radius - 1.5) / AVATAR_SPEEDS.destroyer;
      if (platform.remaining <= travel + 2 || (target && target.remaining <= platform.remaining)) continue;
      target = platform;
    }
    if (!target) {
      if (this.cannonOrder) avatars.stop(DESTROY);
      this.cannonOrder = null;
      return false;
    }
    this.cannonOrder = target;
    if (this.pursue(target.model, target.radius)) {
      this.cannonOrder = null;
      this.attemptedCannons.add(target);
      this.game.openCannonCourse(target, true);
    }
    return true;
  }

  updateDestroy() {
    if (this.interceptCannon()) return;
    const { avatars, economy, solarSystem } = this.game;
    const target = economy.planets[this.planetOrder];
    if (this.planetOrder !== null && (!target || target.destroyed || target.owner === DESTROY)) {
      this.planetOrder = null;
      avatars.stop(DESTROY);
    }
    if (this.elapsed < this.nextRaidAt - APPROACH_LEAD) return;
    if (this.planetOrder === null) {
      this.planetOrder = this.choosePlanet((planet) => planet.owner !== DESTROY, (planet, index) =>
        planet.stability * 0.09 + (planet.owner === PROTECT ? 3 : 0) + (index === this.lastPlanet ? 25 : 0));
      if (this.planetOrder === null) return;
    }
    const index = this.planetOrder;
    const body = solarSystem.bodies[index];
    if (!this.pursue(body.mesh, body.radius) || this.elapsed < this.nextRaidAt || economy.balances[DESTROY] < RAID_BUDGET) return;
    this.planetOrder = null;
    this.lastPlanet = index;
    this.nextRaidAt = this.elapsed + RAID_INTERVAL;
    this.game.openPlanetGrid(index, true, { computerRaid: true });
  }

  updateProtect() {
    const { approach, economy, solarSystem, avatars } = this.game;
    const protecting = economy.planets.some((planet) => !planet.destroyed && planet.owner === PROTECT);
    const threat = approach && !approach.moveOnly ? economy.planets[approach.index] : null;
    const threatened = threat && !threat.destroyed && threat.owner === PROTECT ? approach.index : null;
    if (threatened !== null) this.planetOrder = threatened;
    const target = economy.planets[this.planetOrder];
    if (this.planetOrder !== null && (!target || target.destroyed || target.owner === DESTROY
      || (protecting && target.owner !== PROTECT))) {
      this.planetOrder = null;
      this.nextPatrolAt = this.elapsed;
      avatars.stop(PROTECT);
    }
    if (this.planetOrder === null && this.elapsed >= this.nextPatrolAt) {
      const patrolOwner = protecting ? PROTECT : NEUTRAL;
      this.planetOrder = this.choosePlanet((planet) => planet.owner === patrolOwner, (planet, index) =>
        Math.min(planet.defenses.length, this.protectDifficulty.defensesPerPlanet) * 12
        + (index === this.lastPlanet ? 18 : 0));
    }
    if (this.planetOrder === null) return;
    const index = this.planetOrder;
    const body = solarSystem.bodies[index];
    if (!this.pursue(body.mesh, body.radius)) return;
    this.lastPlanet = index;
    this.planetOrder = null;
    this.nextPatrolAt = this.elapsed + this.protectDifficulty.patrolPause;
    if (economy.planets[index].owner === PROTECT) {
      if (economy.planets[index].reserve >= 1) economy.collect(index);
      this.fortify(index, body.data.type);
    }
  }

  fortify(index, biome) {
    const { economy, startupConsole } = this.game;
    const planet = economy.planets[index];
    const { defensesPerPlanet, fortifyInterval } = this.protectDifficulty;
    if (planet.defenses.length >= defensesPerPlanet || this.elapsed < this.nextFortifyAt) return;
    const profile = battlefieldFor(biome);
    const side = index % 2 ? -1 : 1;
    const placements = defensesPerPlanet === 1 ? DEFENSE_PLACEMENTS.slice(0, 1) : DEFENSE_PLACEMENTS;
    const placement = placements.find(({ type, x, z, angle, width }) =>
      TOOL_COSTS[type] <= economy.balances[PROTECT]
      && canBuildFortification(x * side, z, angle * side, type, profile, width)
      && !planet.defenses.some((item) => Math.hypot(item.x - x * side, item.z - z) < 1.5));
    if (!placement || !economy.spend(TOOL_COSTS[placement.type], PROTECT)) return;
    planet.defenses.push({ ...placement, x: placement.x * side, angle: placement.angle * side });
    this.nextFortifyAt = this.elapsed + fortifyInterval;
    startupConsole.log(`Protect built a ${placement.type} on ${this.planetName(index)}.`, { channel: 'Defense' });
  }
}
