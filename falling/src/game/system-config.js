import biomes from '../data/biomes.json';
import { CANNON_WINDOW_SECONDS } from './cannon-rules.js';
import { POPULATION_CHANGE_FRACTION_PER_YEAR } from './energy.js';
import { DEFAULT_DIFFICULTY } from './difficulty.js';

export const MAX_SEED = 0xffffffff;
export const MAX_PLANETS = 16;
export const DEFAULT_PLANET_COUNT = 8;
export const DEFAULT_AVATAR_HEALTH = 3;
export const MIN_STRATEGIC_FOV = 14;
export const SYSTEM_ARENA_SIZE = Object.freeze({ x: 60, y: 0.16, z: 48 });
export const DEFAULT_SETTINGS = Object.freeze({ protectEnergy: 300, destroyEnergy: 300,
  protectHealth: DEFAULT_AVATAR_HEALTH, destroyHealth: DEFAULT_AVATAR_HEALTH,
  decayFraction: POPULATION_CHANGE_FRACTION_PER_YEAR, cannonSeconds: CANNON_WINDOW_SECONDS,
  enemyAi: true, difficulty: DEFAULT_DIFFICULTY });
const AU_KM = 149597870.7;
const SOLAR_GM = 1.32712440018e11;
const MIN_ORBIT = 0.3;
const MAX_ORBIT = 12;
const BIOMES = Object.entries(biomes);

function seededRandom(seed) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function orbitGap(orbit) {
  const inner = Math.max(0, (200 - orbit) / 170);
  return Math.ceil(10 + 10 * inner - 1e-9);
}

function generateOrbits(count, random) {
  if (count === 1) return [1];
  const outer = MAX_ORBIT * 100;
  const ceilings = Array(count).fill(outer);
  for (let index = count - 2; index >= 0; index -= 1) {
    let closest = ceilings[index + 1] - 1;
    while (closest + orbitGap(closest) > ceilings[index + 1]) closest -= 1;
    ceilings[index] = closest;
  }
  const span = Math.log(MAX_ORBIT / MIN_ORBIT) / (count - 1);
  const variation = Math.min(0.07, span * 0.2);
  const orbits = [MIN_ORBIT * 100];
  for (let index = 1; index < count; index += 1) {
    const jitter = index === count - 1 ? 0 : (random() * 2 - 1) * variation;
    const wanted = Math.round(MIN_ORBIT * Math.exp(span * index + jitter) * 100);
    const previous = orbits.at(-1);
    orbits.push(Math.max(previous + orbitGap(previous), Math.min(wanted, ceilings[index])));
  }
  return orbits.map((orbit) => orbit / 100);
}

function chooseBiome(orbit, random) {
  const inner = orbit <= 1;
  const fraction = inner ? Math.log(orbit / MIN_ORBIT) / Math.log(1 / MIN_ORBIT) : Math.log(orbit) / Math.log(MAX_ORBIT);
  const start = inner ? 0 : 1;
  const weights = BIOMES.map(([, { distance_weights: weights }]) => weights[start] * (1 - fraction) + weights[start + 1] * fraction);
  let pick = random() * weights.reduce((total, weight) => total + weight, 0);
  const index = weights.findIndex((weight) => (pick -= weight) < 0);
  return BIOMES[index < 0 ? BIOMES.length - 1 : index];
}

export function generateSystem(count, seed = Math.floor(Math.random() * (MAX_SEED + 1))) {
  if (!Number.isInteger(count) || count < 1 || count > MAX_PLANETS) throw new RangeError('Invalid planet count.');
  if (!Number.isInteger(seed) || seed < 0 || seed > MAX_SEED) throw new RangeError('Invalid system seed.');
  const random = seededRandom(seed);
  const planets = generateOrbits(count, random).map((orbit) => {
    const [type, biome] = chooseBiome(orbit, random);
    const distance = Math.log(orbit / MIN_ORBIT) / Math.log(MAX_ORBIT / MIN_ORBIT);
    const noise = Math.sqrt(-2 * Math.log(Math.max(random(), Number.EPSILON))) * Math.cos(2 * Math.PI * random());
    const size = Math.round(Math.max(0.6, Math.min(0.9 + 1.1 * distance, 0.7 + 0.4 * distance + noise * 0.3)) * 100) / 100;
    return { type, size, orbit,
      period: 2 * Math.PI * Math.sqrt((orbit * AU_KM) ** 3 / SOLAR_GM) / 3600,
      start: 2 * Math.PI * random(), inhabitants: Math.round(biome.population_per_earth_surface * size ** 2) };
  });
  return { system: `Sector ${seed.toString(16).toUpperCase().padStart(8, '0')}`, year: 0, seed, planets };
}

export function createCampaign() {
  return { systemData: generateSystem(DEFAULT_PLANET_COUNT), settings: DEFAULT_SETTINGS, seedInput: '' };
}

export function orbitRadius(orbit, maximumOrbit, arenaSize = SYSTEM_ARENA_SIZE) {
  const innerRadius = 2.6;
  return innerRadius + orbit / maximumOrbit * (Math.min(arenaSize.x, arenaSize.z) * 0.4 - innerRadius);
}
