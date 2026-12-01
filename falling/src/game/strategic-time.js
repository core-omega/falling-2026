import { REAL_SECONDS_PER_GAME_YEAR } from './time.js';
import { PLANET_OWNERS } from './energy.js';

const YEAR_EPSILON = 1e-9;

export function advanceStrategicTime({ year, seconds, economy, track, cannons }, events) {
  const end = year + seconds / REAL_SECONDS_PER_GAME_YEAR;
  let nextHarvest = Math.floor(year + YEAR_EPSILON) + 1;
  let harvest;
  let harvestCount = 0;
  const payouts = { [PLANET_OWNERS.PROTECT]: 0, [PLANET_OWNERS.DESTROY]: 0 };

  do {
    // Resolve earlier deadlines first. At the same time, resolve collapse and
    // cannon impacts before the annual harvest and any new track bonus.
    const next = Math.max(year, Math.min(end, nextHarvest, track.nextYear ?? Infinity,
      year + economy.nextCollapseInYears, year + cannons.nextEventInSeconds / REAL_SECONDS_PER_GAME_YEAR));
    const elapsed = next - year;
    year = next;
    events.onYear(year);

    if (events.onPopulation(economy.advanceYears(elapsed))) break;
    if (events.onCannons(elapsed * REAL_SECONDS_PER_GAME_YEAR)) break;

    if (year + YEAR_EPSILON >= nextHarvest) {
      const before = { ...economy.balances };
      harvest = economy.harvestYear();
      for (const role of Object.keys(payouts)) payouts[role] += economy.balances[role] - before[role];
      harvestCount += 1;
      nextHarvest += 1;
    }
    for (const bonus of track.advance(year)) events.onBonus(bonus);
  } while (year < end);

  return { harvest, harvestCount, payouts };
}
