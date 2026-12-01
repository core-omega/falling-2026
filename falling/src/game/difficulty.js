export const DEFAULT_DIFFICULTY = 'easy';

const DIFFICULTIES = {
  easy: {
    protect: { patrolPause: 8, fortifyInterval: 20, defensesPerPlanet: 1 },
    destroy: { shotIntervals: [3.8, 6], aimStep: 0, aimSamples: 0, volleyEvery: 0, jumpLeads: [] }
  },
  medium: {
    protect: { patrolPause: 4, fortifyInterval: 11, defensesPerPlanet: 2 },
    destroy: { shotIntervals: [2.6, 3.5], aimStep: 2, aimSamples: 7, volleyEvery: 4, jumpLeads: [0.2] }
  },
  hard: {
    protect: { patrolPause: 2, fortifyInterval: 6, defensesPerPlanet: 3 },
    destroy: { shotIntervals: [1.7, 2.3], aimStep: 1, aimSamples: 14, volleyEvery: 3, jumpLeads: [0.15, 0.2, 0.28] }
  }
};

export function isDifficulty(value) {
  return typeof value === 'string' && Object.hasOwn(DIFFICULTIES, value);
}

export function difficultyFor(value) {
  return DIFFICULTIES[isDifficulty(value) ? value : DEFAULT_DIFFICULTY];
}

export function windScaleFor(value) {
  return (isDifficulty(value) ? value : DEFAULT_DIFFICULTY) === 'easy' ? 0.5 : 1;
}
