// Reserves can be collected manually. Production is harvested each year.
export const ENERGY_PER_BILLION_INHABITANTS_PER_YEAR = 100;
export const POPULATION_CHANGE_FRACTION_PER_YEAR = 0.1;
export const ENERGY_PER_BILLION_CONSUMED = 100;
export const DESTROY_ENERGY_PER_YEAR = 30;
const CHANNEL_MAX_STABILITY = 20;
const CHANNEL_COST_PER_POINT = 4;
const OCCUPATION_POPULATION_FRACTION = 0.2;
export const PLANET_OWNERS = Object.freeze({ NEUTRAL: 'neutral', PROTECT: 'creator', DESTROY: 'destroyer' });
export const PLANET_OWNER_NAMES = Object.freeze({ neutral: 'Neutral', creator: 'Protect', destroyer: 'Destroy' });

export function yearsUntilCollapse(planet, decayFraction) {
  if (planet.destroyed || planet.owner !== PLANET_OWNERS.DESTROY) return null;
  const lossPerYear = planet.capacity * decayFraction;
  return lossPerYear > 0 ? planet.inhabitants / lossPerYear : null;
}

export class EnergyEconomy {
  constructor(planets, role = PLANET_OWNERS.PROTECT,
    { protectEnergy = 300, destroyEnergy = 300, decayFraction = POPULATION_CHANGE_FRACTION_PER_YEAR } = {}) {
    this.planets = [];
    for (const planet of planets) this.addPlanet(planet);
    this.balances = { creator: protectEnergy, destroyer: destroyEnergy };
    this.decayFraction = decayFraction;
    this.activeOwner = role;
  }

  get balance() {
    return this.balances[this.activeOwner];
  }

  set balance(amount) {
    this.balances[this.activeOwner] = amount;
  }

  get spendableBalance() {
    return Math.floor(this.balance + 1e-8);
  }

  addPlanet(planet) {
    const capacity = Math.max(1, planet.inhabitants, Math.round(1e9 * (planet.size ?? 1) ** 2));
    this.planets.push({
      reserve: 0,
      generated: 0,
      drained: 0,
      inhabitants: capacity,
      capacity,
      owner: PLANET_OWNERS.NEUTRAL,
      defenses: [],
      stability: 100,
      destroyed: false
    });
  }

  get availableEnergy() {
    return this.planets.reduce((total, planet) => total + planet.reserve + planet.generated, 0);
  }

  get nextCollapseInYears() {
    let next = Infinity;
    for (const planet of this.planets) {
      const years = yearsUntilCollapse(planet, this.decayFraction);
      if (years !== null) next = Math.min(next, years);
    }
    return next;
  }

  advanceYears(years) {
    if (!Number.isFinite(years) || years < 0) throw new RangeError('Invalid elapsed years.');
    this.regenerateDestroy(years);
    const events = [];
    for (const [index, planet] of this.planets.entries()) {
      if (planet.destroyed || planet.owner === PLANET_OWNERS.NEUTRAL) continue;
      const previousStability = planet.stability;
      if (planet.owner === PLANET_OWNERS.DESTROY) {
        const lossPerYear = planet.capacity * this.decayFraction;
        const consumed = planet.inhabitants <= lossPerYear * (years + 1e-9)
          ? planet.inhabitants : lossPerYear * years;
        planet.inhabitants = Math.max(0, planet.inhabitants - consumed);
        planet.drained += consumed / 1e9 * ENERGY_PER_BILLION_CONSUMED;
      } else {
        const start = planet.inhabitants;
        const growthRate = planet.capacity * POPULATION_CHANGE_FRACTION_PER_YEAR;
        const growingYears = Math.min(years, (planet.capacity - start) / growthRate);
        planet.inhabitants = Math.min(planet.capacity, start + growthRate * years);
        const populationYears = start * growingYears + growthRate * growingYears ** 2 / 2
          + planet.capacity * (years - growingYears);
        planet.generated += populationYears / 1e9 * ENERGY_PER_BILLION_INHABITANTS_PER_YEAR;
      }
      planet.stability = planet.capacity ? planet.inhabitants / planet.capacity * 100 : 0;
      if (planet.owner === PLANET_OWNERS.DESTROY && planet.inhabitants <= 0) {
        planet.destroyed = true;
        planet.reserve = 0;
        planet.generated = 0;
        events.push({ type: 'destroyed', index });
      } else if (planet.owner === PLANET_OWNERS.DESTROY
        && previousStability > 25 && planet.stability <= 25) {
        events.push({ type: 'critical', index });
      }
    }
    return events;
  }

  regenerateDestroy(years) {
    this.balances[PLANET_OWNERS.DESTROY] += DESTROY_ENERGY_PER_YEAR * years;
  }

  harvestYear() {
    const transfers = [];
    for (const [index, planet] of this.planets.entries()) {
      const drained = planet.drained;
      this.balances[PLANET_OWNERS.DESTROY] += drained;
      planet.drained = 0;
      if (planet.destroyed || planet.owner === PLANET_OWNERS.NEUTRAL) continue;
      const generated = Math.floor(planet.generated);
      planet.generated -= generated;
      this.balances[planet.owner] += generated;
      transfers.push({
        index, owner: planet.owner,
        amount: generated + (planet.owner === PLANET_OWNERS.DESTROY ? drained : 0)
      });
    }
    return transfers;
  }

  setOwner(index, owner) {
    const planet = this.planets[index];
    if (!planet || planet.destroyed) throw new RangeError('Unknown or destroyed planet.');
    if (!Object.values(PLANET_OWNERS).includes(owner)) throw new RangeError('Invalid owner.');
    planet.owner = owner;
    if (owner === PLANET_OWNERS.DESTROY && planet.inhabitants === 0 && planet.capacity > 0) {
      planet.inhabitants = planet.capacity * OCCUPATION_POPULATION_FRACTION;
      planet.stability = planet.inhabitants / planet.capacity * 100;
    }
  }

  stabilityChannelQuote(index) {
    const planet = this.planets[index];
    if (!planet || planet.destroyed || planet.owner !== PLANET_OWNERS.PROTECT || !planet.capacity) return null;
    const points = Math.min(CHANNEL_MAX_STABILITY, 100 * (planet.capacity - planet.inhabitants) / planet.capacity);
    if (points <= 1e-8) return null;
    return { points, cost: Math.ceil(points * CHANNEL_COST_PER_POINT - 1e-8) };
  }

  channelStability(index) {
    const quote = this.stabilityChannelQuote(index);
    if (this.activeOwner !== PLANET_OWNERS.PROTECT || !quote || !this.spend(quote.cost)) return null;
    const planet = this.planets[index];
    planet.inhabitants = Math.min(planet.capacity, planet.inhabitants + planet.capacity * quote.points / 100);
    planet.stability = planet.inhabitants / planet.capacity * 100;
    return quote;
  }

  collect(index) {
    const planet = this.planets[index];
    if (!planet || planet.destroyed) throw new RangeError('Unknown or destroyed planet.');
    if (planet.owner === PLANET_OWNERS.NEUTRAL) return 0;
    const amount = Math.floor(planet.reserve + planet.generated);
    const fromReserve = Math.min(planet.reserve, amount);
    planet.reserve -= fromReserve;
    planet.generated -= amount - fromReserve;
    this.balances[planet.owner] += amount;
    return amount;
  }

  spend(amount, owner = this.activeOwner) {
    if (!Number.isSafeInteger(amount) || amount < 0) {
      throw new RangeError('Energy cost must be a non-negative integer.');
    }
    if (!Object.hasOwn(this.balances, owner)) throw new RangeError('Unknown energy wallet.');
    if (amount > this.balances[owner] + 1e-8) return false;
    this.balances[owner] = Math.max(0, this.balances[owner] - amount);
    return true;
  }
}
