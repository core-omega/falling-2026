import { PLANET_OWNERS } from './energy.js';
import { CANNON_WINDOW_SECONDS } from './cannon-rules.js';

export const TRACK_COLUMNS = 7;
export const TRACK_ROWS = 5;
export const TRACK_START = 2 * TRACK_COLUMNS;
export const TRACK_LIMIT = 8;
export const DOMINO_CAPACITY = TRACK_LIMIT;
export const YEARS_PER_DOMINO = 0.5;

export const TRACK_BONUSES = Object.freeze([
  { id: 'claim', symbol: '⚑', name: 'Claim', summary: 'Claim a random neutral planet, or a random Destroy planet if none are neutral' },
  { id: 'reserve', symbol: '+', name: 'Reserve', summary: '+220 free energy on a planet', amount: 220, targeted: true },
  { id: 'renewal', symbol: '✦', name: 'Renewal', summary: 'Add inhabitants up to 20% of capacity', fraction: 0.2, targeted: true },
  { id: 'slipstream', symbol: '»', name: 'Slipstream', summary: '+60% Protect movement speed for two years', duration: 2, speed: 1.6 },
  { id: 'fabrication', symbol: '▣', name: 'Fabrication', summary: 'Replenish two dominoes', amount: 2 },
  { id: 'cannon', symbol: '⊕', name: 'Orbital cannon',
    summary: `Deploy a cannon that hits Destroy for 1 health after ${CANNON_WINDOW_SECONDS}s on the strategic map unless captured` }
]);

// Each layout allows a route to any pair of sites within the track limit.
const SITE_LAYOUTS = [[9, 24, 19], [10, 23, 20], [3, 22, 18], [8, 31, 26]];
const CLAIM = TRACK_BONUSES[0];
const OPENING_TYPES = ['claim', 'fabrication', 'cannon'];

function takeRandom(items, random) {
  return items.splice(Math.floor(random() * items.length), 1)[0];
}

export function eligibleTrackPlanet(planet) {
  return Boolean(planet && !planet.destroyed && planet.owner === PLANET_OWNERS.PROTECT);
}

export function claimCandidates(planets) {
  const neutral = [];
  const destroy = [];
  for (const [index, planet] of planets.entries()) {
    if (planet.destroyed) continue;
    if (planet.owner === PLANET_OWNERS.NEUTRAL) neutral.push(index);
    else if (planet.owner === PLANET_OWNERS.DESTROY) destroy.push(index);
  }
  return neutral.length ? neutral : destroy;
}

export function cellsTouch(first, second) {
  return Math.abs(first % TRACK_COLUMNS - second % TRACK_COLUMNS)
    + Math.abs(Math.floor(first / TRACK_COLUMNS) - Math.floor(second / TRACK_COLUMNS)) === 1;
}

function pathTo(start, end, used = []) {
  const seen = new Set([...used, start]);
  const queue = [{ cell: start, path: [] }];
  for (const { cell, path } of queue) {
    if (cell === end) return path;
    for (const neighbor of [cell - TRACK_COLUMNS, cell + TRACK_COLUMNS, cell - 1, cell + 1]) {
      if (neighbor < 0 || neighbor >= TRACK_COLUMNS * TRACK_ROWS || seen.has(neighbor)
        || !cellsTouch(cell, neighbor)) continue;
      seen.add(neighbor);
      queue.push({ cell: neighbor, path: [...path, neighbor] });
    }
  }
  return null;
}

export function affordableTrackRoute(sites, stock, blocked = []) {
  let best = [];
  let bestCount = 0;
  for (const first of sites) {
    const approach = pathTo(TRACK_START, first.cell, blocked);
    if (!approach || approach.length > Math.min(stock, TRACK_LIMIT)) continue;
    const routes = [approach];
    for (const second of sites) {
      if (second === first || approach.includes(second.cell)) continue;
      const extension = pathTo(first.cell, second.cell, [...blocked, TRACK_START, ...approach]);
      if (extension && approach.length + extension.length <= Math.min(stock, TRACK_LIMIT)) {
        routes.push([...approach, ...extension]);
      }
    }
    for (const route of routes) {
      const count = sites.filter(({ cell }) => route.includes(cell)).length;
      if (count > bestCount || (count === bestCount && route.length < best.length)) {
        best = route;
        bestCount = count;
      }
    }
  }
  return best;
}

export class StrategicTrack {
  constructor(year = 0, { cannonSeconds = CANNON_WINDOW_SECONDS } = {}) {
    this.route = [TRACK_START];
    this.fallen = 0;
    this.startedAt = null;
    this.targets = new Map();
    this.outcomes = new Map();
    this.layoutIndex = 0;
    this.availableBonuses = TRACK_BONUSES.map((bonus) => bonus.id === 'cannon' ? { ...bonus,
      summary: `Deploy a cannon that hits Destroy for 1 health after ${cannonSeconds}s on the strategic map unless captured`
    } : bonus);
    this.sites = SITE_LAYOUTS[0].map((cell, index) => ({
      ...this.availableBonuses.find(({ id }) => id === OPENING_TYPES[index]), cell
    }));
    this.sitesRenewed = false;
    this.dominoes = DOMINO_CAPACITY;
    this.replenishedThrough = Math.floor(year);
  }

  get phase() {
    if (this.startedAt === null) return 'draft';
    return this.fallen < this.route.length ? 'running' : 'complete';
  }

  get bonuses() {
    return this.sites.filter((bonus) => this.route.includes(bonus.cell));
  }

  get cost() {
    return this.route.length - 1;
  }

  get nextDominoYear() {
    return this.dominoes < DOMINO_CAPACITY ? this.replenishedThrough + 1 : null;
  }

  get nextYear() {
    return this.phase === 'running' ? this.startedAt + this.fallen * YEARS_PER_DOMINO : null;
  }

  saveState() {
    const { route, fallen, startedAt, targets, outcomes, layoutIndex, sites, sitesRenewed, dominoes, replenishedThrough } = this;
    return { route, fallen, startedAt, targets: [...targets], outcomes: [...outcomes], layoutIndex,
      sites: sites.map(({ id, cell }) => ({ id, cell })), sitesRenewed, dominoes, replenishedThrough };
  }

  restoreState({ route, fallen, startedAt, targets, outcomes, layoutIndex, sites, sitesRenewed, dominoes, replenishedThrough }) {
    Object.assign(this, { route, fallen, startedAt, layoutIndex, sitesRenewed, dominoes, replenishedThrough });
    this.targets = new Map(targets);
    this.outcomes = new Map(outcomes);
    this.sites = sites.map(({ id, cell }) => ({ ...this.availableBonuses.find((bonus) => bonus.id === id), cell }));
  }

  edit(cell) {
    if (this.phase !== 'draft' || !Number.isInteger(cell) || cell < 0 || cell >= TRACK_COLUMNS * TRACK_ROWS) return false;
    const index = this.route.indexOf(cell);
    if (index === this.route.length - 1) return false;
    if (index >= 0) {
      this.route.length = index + 1;
      return true;
    }
    if (this.route.length > TRACK_LIMIT || !cellsTouch(this.route.at(-1), cell)) return false;
    this.route.push(cell);
    return true;
  }

  target(id, index, planets) {
    const bonus = this.bonuses.find((site) => site.targeted && site.id === id);
    if (this.phase !== 'draft' || !bonus) return false;
    if (index === null) return this.targets.delete(id);
    if (!Number.isInteger(index) || !eligibleTrackPlanet(planets[index])) return false;
    this.targets.set(id, index);
    return true;
  }

  canTip(planets) {
    const bonuses = this.bonuses;
    return this.phase !== 'running' && this.dominoes >= this.cost && bonuses.length > 0
      && bonuses.every((bonus) => bonus.id === 'claim' ? claimCandidates(planets).length > 0
        : !bonus.targeted || eligibleTrackPlanet(planets[this.targets.get(bonus.id)]));
  }

  tip(year, planets) {
    this.replenish(year);
    if (!this.canTip(planets)) return false;
    this.dominoes -= this.cost;
    this.outcomes.clear();
    this.sitesRenewed = false;
    this.startedAt = year;
    this.fallen = 1;
    return true;
  }

  rearm() {
    if (this.phase !== 'complete') return false;
    this.startedAt = null;
    this.fallen = 0;
    this.outcomes.clear();
    this.sitesRenewed = false;
    return true;
  }

  replenish(year) {
    const wholeYear = Math.floor(year + 1e-9);
    const produced = wholeYear - this.replenishedThrough;
    if (produced <= 0) return;
    this.addDominoes(produced);
    this.replenishedThrough = wholeYear;
  }

  addDominoes(amount) {
    const added = Math.min(DOMINO_CAPACITY - this.dominoes, amount);
    this.dominoes += added;
    return added;
  }

  removeUnavailableReserve(planets) {
    if (this.phase === 'running' || planets.some(eligibleTrackPlanet)) return;
    const index = this.sites.findIndex(({ id }) => id === 'reserve');
    if (index < 0) return;
    const replacement = this.availableBonuses.find((bonus) => !bonus.targeted && bonus !== CLAIM
      && !this.sites.some(({ id }) => id === bonus.id));
    this.sites[index] = { ...replacement, cell: this.sites[index].cell };
    this.targets.delete('reserve');
  }

  renewSites(planets, random = Math.random) {
    if (this.phase !== 'complete' || this.sitesRenewed
      || ![...this.outcomes.values()].includes('unlocked')) return false;
    this.layoutIndex = (this.layoutIndex + 1 + Math.floor(random() * (SITE_LAYOUTS.length - 1))) % SITE_LAYOUTS.length;
    const previous = this.sites.map(({ id }) => id);
    const types = claimCandidates(planets).length ? [CLAIM] : [];
    const allowReserve = planets.some(eligibleTrackPlanet);
    const pool = this.availableBonuses.filter(({ id }) => id !== 'claim' && (allowReserve || id !== 'reserve'));
    const introduced = takeRandom(pool.filter(({ id }) => !previous.includes(id)), random);
    types.push(introduced);
    const unused = pool.filter(({ id }) => id !== introduced.id);
    while (types.length < SITE_LAYOUTS[this.layoutIndex].length) types.push(takeRandom(unused, random));
    this.sites = SITE_LAYOUTS[this.layoutIndex].map((cell) => ({ ...takeRandom(types, random), cell }));
    this.route = [TRACK_START];
    this.targets.clear();
    this.startedAt = null;
    this.fallen = 0;
    this.sitesRenewed = true;
    return true;
  }

  advance(year) {
    this.replenish(year);
    const bonuses = [];
    while (this.nextYear !== null && year + 1e-9 >= this.nextYear) {
      const bonus = this.sites.find(({ cell }) => cell === this.route[this.fallen]);
      if (bonus) bonuses.push({ bonus, year: this.nextYear, planetIndex: this.targets.get(bonus.id) });
      this.fallen += 1;
    }
    return bonuses;
  }
}
