import biomes from '../data/biomes.json';
import { PLANET_OWNERS } from './energy.js';
import { canBuildFortification, FORTIFICATIONS } from './arena-layout.js';
import { battlefieldFor } from './battlefields.js';
import { isDifficulty } from './difficulty.js';
import { MAX_TRACK_TURN, TRACK_TYPES, trackFitsCourse, trackWorldPoints } from './track-shape.js';
import { MAX_PLANETS, MAX_SEED, MIN_STRATEGIC_FOV, SYSTEM_ARENA_SIZE } from './system-config.js';
import { DOMINO_CAPACITY, TRACK_BONUSES, TRACK_COLUMNS, TRACK_ROWS, TRACK_START } from './strategic-track.js';

const KEY = 'falling.campaign';
const VERSION = 1;
const ROLES = [PLANET_OWNERS.PROTECT, PLANET_OWNERS.DESTROY];
const OWNERS = [...ROLES, PLANET_OWNERS.NEUTRAL];
const BONUS_IDS = TRACK_BONUSES.map(({ id }) => id);

const within = (min, max) => (value) => Number.isFinite(value) && value >= min && value <= max;
const nonnegative = within(0, Infinity);
const positive = (value) => Number.isFinite(value) && value > 0;
const integer = (value, min, max) => Number.isInteger(value) && within(min, max)(value);
const cell = (value) => integer(value, 0, TRACK_COLUMNS * TRACK_ROWS - 1);
const vector = (value) => Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);
const order = (index, count) => index === null || integer(index, 0, count - 1);

function validSettings(settings) {
  return settings && integer(settings.protectHealth, 1, 12) && integer(settings.destroyHealth, 1, 12)
    && integer(settings.protectEnergy, 0, 2000) && integer(settings.destroyEnergy, 0, 2000)
    && within(0.01, 0.4)(settings.decayFraction) && integer(settings.cannonSeconds, 20, 100)
    && typeof settings.enemyAi === 'boolean'
    && (settings.difficulty === undefined || isDifficulty(settings.difficulty));
}

function validMap(map) {
  return map && typeof map.system === 'string' && map.system.length > 0 && integer(map.seed, 0, MAX_SEED)
    && nonnegative(map.year) && Array.isArray(map.planets) && integer(map.planets.length, 1, MAX_PLANETS)
    && map.planets.every((planet) => planet && Object.hasOwn(biomes, planet.type) && nonnegative(planet.inhabitants)
      && positive(planet.size) && positive(planet.orbit) && positive(planet.period) && Number.isFinite(planet.start))
    && new Set(map.planets.map(({ orbit }) => orbit)).size === map.planets.length;
}

function validDefense(item, profile) {
  if (!item) return false;
  const { type, x, z, angle = 0, width, health, turn, emits } = item;
  if (![x, z, angle].every(Number.isFinite)) return false;
  if (Object.hasOwn(FORTIFICATIONS, type)) {
    return (health == null || integer(health, 1, FORTIFICATIONS[type].health))
      && canBuildFortification(x, z, angle, type, profile, width);
  }
  return TRACK_TYPES.includes(type) && (turn === undefined || within(-MAX_TRACK_TURN, MAX_TRACK_TURN)(turn))
    && (emits === undefined || typeof emits === 'boolean') && trackFitsCourse(trackWorldPoints(item), profile);
}

function validEconomy(economy, planets) {
  return economy && ROLES.every((role) => nonnegative(economy.balances?.[role]))
    && Array.isArray(economy.planets) && economy.planets.length === planets.length
    && economy.planets.every((planet, index) => planet && OWNERS.includes(planet.owner) && typeof planet.destroyed === 'boolean'
      && ['reserve', 'generated', 'drained', 'inhabitants', 'capacity', 'stability'].every((key) => nonnegative(planet[key]))
      && Array.isArray(planet.defenses) && planet.defenses.every((item) => validDefense(item, battlefieldFor(planets[index].type))));
}

function validTrack(track, count) {
  return track && Array.isArray(track.route) && track.route[0] === TRACK_START
    && track.route.length <= DOMINO_CAPACITY + 1 && track.route.every(cell)
    && integer(track.fallen, 0, track.route.length) && (track.startedAt === null || nonnegative(track.startedAt))
    && Array.isArray(track.sites) && track.sites.length === 3 && track.sites.every((site) => site && cell(site.cell) && BONUS_IDS.includes(site.id))
    && Array.isArray(track.targets) && track.targets.every((pair) => Array.isArray(pair)
      && BONUS_IDS.includes(pair[0]) && order(pair[1], count))
    && Array.isArray(track.outcomes) && track.outcomes.every((pair) => Array.isArray(pair)
      && BONUS_IDS.includes(pair[0]) && ['unlocked', 'missed'].includes(pair[1]))
    && integer(track.layoutIndex, 0, 3) && typeof track.sitesRenewed === 'boolean'
    && integer(track.dominoes, 0, DOMINO_CAPACITY) && nonnegative(track.replenishedThrough);
}

function validCheckpoint(save) {
  if (!save || save.version !== VERSION || typeof save.id !== 'string' || !ROLES.includes(save.role)
    || !validMap(save.campaign?.systemData) || !validSettings(save.campaign.settings)) return false;
  const count = save.campaign.systemData.planets.length;
  const { state } = save;
  return state && nonnegative(state.year) && nonnegative(state.orbitalElapsed)
    && (state.paused === undefined || typeof state.paused === 'boolean')
    && validEconomy(state.economy, save.campaign.systemData.planets) && validTrack(state.track, count)
    && ROLES.every((role, index) => {
      const avatar = state.avatars?.[role];
      const max = index === 0 ? save.campaign.settings.protectHealth : save.campaign.settings.destroyHealth;
      return avatar && integer(avatar.health, 1, max) && vector(avatar.position)
        && (avatar.destination === null || vector(avatar.destination));
    }) && integer(state.cannons?.serial, 0, Number.MAX_SAFE_INTEGER) && Array.isArray(state.cannons.platforms)
    && state.cannons.platforms.every((platform) => platform && ['armed', 'queued'].includes(platform.status)
      && integer(platform.id, 1, state.cannons.serial) && integer(platform.site, 0, 99) && nonnegative(platform.remaining))
    && nonnegative(state.transit?.until) && positive(state.transit.speed)
    && order(state.approach?.index ?? null, count) && order(state.selectedPlanet, count)
    && (state.selectedAvatar === null || ROLES.includes(state.selectedAvatar))
    && state.opponent && ['elapsed', 'nextRaidAt', 'nextPatrolAt', 'nextFortifyAt'].every((key) => nonnegative(state.opponent[key]))
    && ['lastPlanet', 'planetOrder'].every((key) => order(state.opponent[key], count))
    && Array.isArray(state.opponent.attempted) && state.opponent.attempted.every(Number.isInteger)
    && Number.isFinite(state.camera?.angle) && within(MIN_STRATEGIC_FOV, 60)(state.camera.fov);
}

export function readCheckpoint() {
  try {
    const save = JSON.parse(globalThis.localStorage.getItem(KEY));
    return validCheckpoint(save) ? save : null;
  } catch {
    return null;
  }
}

export function writeCheckpoint(save, replace) {
  try {
    if (!replace && readCheckpoint()?.id !== save.id) return false;
    const checkpoint = { ...save, version: VERSION };
    if (!validCheckpoint(checkpoint)) return false;
    globalThis.localStorage.setItem(KEY, JSON.stringify(checkpoint));
    return true;
  } catch {
    return false;
  }
}

export function clearCheckpoint(id) {
  try {
    if (readCheckpoint()?.id === id) globalThis.localStorage.removeItem(KEY);
  } catch {
    // Storage may be disabled.
  }
}

export function captureProgress(game) {
  const { opponent } = game;
  const { economy, avatars, cannons, strategicTrack } = game.campaignSession;
  const { elapsed, nextRaidAt, nextFortifyAt, nextPatrolAt, lastPlanet, planetOrder, cannonOrder } = opponent;
  return {
    year: game.gameYear, orbitalElapsed: game.solarSystem.orbitalElapsed, paused: game.paused,
    economy: { balances: economy.balances, planets: economy.planets },
    track: strategicTrack.saveState(), cannons: cannons.saveState(),
    avatars: Object.fromEntries(ROLES.map((role) => {
      const { health, destination } = avatars.states[role];
      return [role, { health, position: avatars.groups[role].position.toArray(), destination: destination?.toArray() ?? null }];
    })),
    opponent: { elapsed, nextRaidAt, nextFortifyAt, nextPatrolAt, lastPlanet, planetOrder, cannon: cannonOrder?.id ?? null,
      attempted: cannons.entries.filter((platform) => opponent.attemptedCannons.has(platform)).map(({ id }) => id) },
    transit: game.transitBoost, approach: game.approach, cannonApproach: game.cannonApproach?.id ?? null,
    selectedPlanet: game.selectedPlanetIndex, selectedAvatar: game.selectedAvatarRole,
    camera: game.arenaCamera ? { angle: game.arenaCamera.angle, fov: game.camera.fov } : game.courseMapCamera
  };
}

export function restoreProgress(game, state) {
  const { opponent, solarSystem } = game;
  const { economy, avatars, cannons, strategicTrack } = game.campaignSession;
  game.gameYear = state.year;
  game.transitBoost = state.transit;
  economy.balances = state.economy.balances;
  economy.planets = state.economy.planets;
  strategicTrack.restoreState(state.track);
  solarSystem.update(0, state.orbitalElapsed);
  for (const [index, { owner, destroyed }] of economy.planets.entries()) {
    solarSystem.setPlanetOwner(index, owner, { animate: false });
    if (!destroyed) {
      economy.setOwner(index, owner);
      continue;
    }
    solarSystem.destroyPlanet(index);
    const body = solarSystem.bodies[index];
    body.destruction.update(4, solarSystem.orbitalAngle(body));
  }
  cannons.restoreState(state.cannons);
  const platform = (id) => cannons.entries.find((entry) => entry.id === id) ?? null;
  for (const role of ROLES) {
    const { health, position, destination } = state.avatars[role];
    const group = avatars.groups[role];
    avatars.states[role].health = health;
    group.position.fromArray(position);
    if (destination) {
      const point = avatars.root.localToWorld(group.position.clone().fromArray(destination));
      avatars.moveTo(role, point, SYSTEM_ARENA_SIZE, role === game.selectedRole);
    }
  }
  const { elapsed, nextRaidAt, nextFortifyAt, nextPatrolAt, lastPlanet, planetOrder, cannon, attempted } = state.opponent;
  Object.assign(opponent, { elapsed, nextRaidAt, nextFortifyAt, nextPatrolAt, lastPlanet, planetOrder, cannonOrder: platform(cannon) });
  for (const entry of cannons.entries) {
    if (attempted.includes(entry.id)) opponent.attemptedCannons.add(entry);
  }
  game.approach = state.approach;
  game.cannonApproach = platform(state.cannonApproach);
  game.selectedPlanetIndex = state.selectedPlanet;
  game.selectedAvatarRole = state.selectedAvatar;
  avatars.select(state.selectedAvatar);
  game.arenaCamera.angle = state.camera.angle;
  game.camera.fov = state.camera.fov;
  game.camera.updateProjectionMatrix();
  game.arenaCamera.update();
  game.refreshSystemOverview();
  game.setPaused(state.paused ?? false);
  game.setTouchInput(game.touch.active);
}
