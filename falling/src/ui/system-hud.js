import { battlefieldFor } from '../game/battlefields.js';
import { windScaleFor } from '../game/difficulty.js';
import { PLANET_OWNER_NAMES, PLANET_OWNERS, POPULATION_CHANGE_FRACTION_PER_YEAR, yearsUntilCollapse } from '../game/energy.js';
import { CoursePreview } from './course-preview.js';
import { MobileMapPanels } from './mobile-map-panels.js';

const POPULATION_SUFFIXES = Object.freeze([
  { suffix: 'T', divisor: 1e12 },
  { suffix: 'B', divisor: 1e9 },
  { suffix: 'M', divisor: 1e6 },
  { suffix: 'K', divisor: 1e3 }
]);

function formatPopulation(value) {
  const population = Math.max(0, Number(value) || 0);
  const scale = POPULATION_SUFFIXES.find(({ divisor }) => population >= divisor);
  if (!scale) return Math.round(population).toLocaleString();
  return `${(population / scale.divisor).toFixed(2)} ${scale.suffix}`;
}

function element(tag, className, text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function stabilityTrend(planet, decayFraction) {
  const years = yearsUntilCollapse(planet, decayFraction);
  if (years !== null) {
    return years >= 0.1 ? `Collapse in ${years.toFixed(1)} years` : 'Collapse imminent';
  }
  if (planet.owner === PLANET_OWNERS.PROTECT) return planet.inhabitants < planet.capacity ? 'Repopulating' : 'At capacity';
  return planet.inhabitants ? 'Population steady' : 'Uninhabited';
}

function courseConditions(profile, difficulty) {
  const conditions = [];
  if (profile.wind) conditions.push(`Crosswind up to ${profile.wind * windScaleFor(difficulty)} u/s`);
  if (profile.fallingShards?.length) conditions.push('Falling shards');
  if (profile.walls.some(({ sweep, sway, turnRate }) => sweep || sway || turnRate)) conditions.push('Moving barriers');
  if (profile.fields.length) conditions.push('Force fields');
  if (profile.zones?.some(({ type }) => type === 'sand')) conditions.push('Sand traps');
  if (profile.zones?.some(({ type }) => type === 'current')) conditions.push('Currents');
  return conditions.join(' · ');
}

export class SystemHud {
  constructor(root, system, onReady, { protectHealth = 3, destroyHealth = 3, difficulty } = {}) {
    this.root = root;
    this.system = system;
    this.onReady = onReady;
    this.difficulty = difficulty;
    this.systemCounterValues = {};
    this.mobilePanels = new MobileMapPanels(root);
    this.create(protectHealth, destroyHealth);
  }

  create(protectHealth, destroyHealth) {
    const status = document.createElement('section');
    this.status = status;
    status.className = 'cosmos-hud cosmos-hud--status';
    status.setAttribute('aria-label', `${this.system.system} system status`);
    const header = document.createElement('header');
    header.className = 'cosmos-hud__header';
    const systemName = document.createElement('h2');
    systemName.className = 'cosmos-hud__title';
    systemName.textContent = this.system.system;
    header.append(systemName);
    const counter = (parent, key, labelText, valueText = '0') => {
      const item = document.createElement('div');
      item.className = 'cosmos-hud__metric';
      item.dataset.counter = key;
      const label = document.createElement('span');
      label.textContent = labelText;
      const value = document.createElement('strong');
      value.textContent = valueText;
      item.append(label, value);
      parent.append(item);
      this.systemCounterValues[key] = value;
    };
    const economy = document.createElement('div');
    economy.className = 'cosmos-hud__details';
    counter(economy, 'balance', 'Your stored energy');
    counter(economy, 'available', 'Energy to collect');
    counter(economy, 'inhabitants', 'Inhabitants');
    counter(economy, 'living', 'Living planets', `0/${this.system.planets.length}`);

    const control = document.createElement('div');
    control.className = 'cosmos-hud__ownership';
    control.setAttribute('role', 'group');
    control.setAttribute('aria-label', 'Planet control');
    counter(control, 'creator', 'Protect');
    counter(control, 'destroyer', 'Destroy');
    counter(control, 'neutral', 'Neutral');
    counter(control, 'lost', 'Lost');

    const health = document.createElement('div');
    health.className = 'cosmos-hud__details cosmos-hud__health';
    counter(health, 'protectHealth', 'Protect health', `${protectHealth}/${protectHealth}`);
    counter(health, 'destroyHealth', 'Destroy health', `${destroyHealth}/${destroyHealth}`);
    status.append(header, economy, control, health);
    const yearClock = element('section', 'cosmos-hud cosmos-year');
    yearClock.setAttribute('aria-label', 'Strategic clock');
    const elapsed = element('div', 'cosmos-year__dial');
    elapsed.setAttribute('role', 'progressbar');
    elapsed.setAttribute('aria-label', 'Current year elapsed');
    elapsed.setAttribute('aria-valuemin', '0');
    elapsed.setAttribute('aria-valuemax', '100');
    const readout = element('div', 'cosmos-year__readout');
    const year = element('strong', 'cosmos-year__value');
    const progress = element('span', 'cosmos-year__progress');
    progress.setAttribute('aria-hidden', 'true');
    readout.append(year, progress);
    const toggle = element('button', 'cosmos-year__toggle');
    toggle.type = 'button';
    toggle.disabled = true;
    toggle.setAttribute('aria-keyshortcuts', 'Space');
    yearClock.append(elapsed, readout, toggle);
    this.yearClock = { panel: yearClock, elapsed, year, progress, toggle };
    this.setPaused(false);
    this.updateYear(this.system.year);
    this.touchHint = document.createElement('p');
    this.touchHint.className = 'map-touch-hint';
    this.touchHint.textContent = 'Tap a planet to move · Hold for actions · Drag to orbit · Pinch to zoom';
    this.touchHint.hidden = true;
    status.append(this.touchHint);
    this.root.append(status, yearClock);
    this.mobilePanels.setPanel('system', status);
    this.mobilePanels.setPanel('year', yearClock);
    this.handleAnimationEnd = (event) => {
      if (event.target === status && event.animationName === 'cosmos-hud-fade-in') {
        status.removeEventListener('animationend', this.handleAnimationEnd);
        this.onReady();
      }
    };
    status.addEventListener('animationend', this.handleAnimationEnd);
  }

  updateOverview(year, economy, avatars) {
    this.updateYear(year);
    const counts = { creator: 0, destroyer: 0, neutral: 0, lost: 0 };
    let population = 0;
    let available = 0;
    for (const planet of economy.planets) {
      counts[planet.destroyed ? 'lost' : planet.owner] += 1;
      if (planet.destroyed) continue;
      population += planet.inhabitants;
      if (planet.owner === economy.activeOwner) available += Math.floor(planet.reserve + planet.generated);
    }
    const values = {
      ...counts,
      balance: economy.spendableBalance.toLocaleString(),
      available: available.toLocaleString(),
      inhabitants: formatPopulation(population),
      living: `${economy.planets.length - counts.lost}/${this.system.planets.length}`,
      protectHealth: `${avatars.creator.health}/${avatars.creator.maxHealth}`,
      destroyHealth: `${avatars.destroyer.health}/${avatars.destroyer.maxHealth}`
    };
    for (const [key, value] of Object.entries(values)) {
      const counter = this.systemCounterValues[key];
      const text = String(value);
      if (counter.textContent !== text) counter.textContent = text;
    }
  }

  updateYear(year) {
    const { panel, elapsed, year: label, progress, currentYear } = this.yearClock;
    const current = Math.floor(year + 1e-9);
    this.yearClock.currentYear = current;
    if (currentYear !== undefined && current > currentYear) {
      this.yearClock.pulse?.cancel();
      this.yearClock.pulse = panel.animate?.([
        { offset: 0 },
        { offset: 0.25, boxShadow: '0 0 0 1px #a1f5d9, 0 0 23px #72dbb878', filter: 'brightness(1.16)' },
        { offset: 1 }
      ], { duration: 720, easing: 'ease-out' });
    }
    const fraction = Math.max(0, year - current);
    const percentage = Math.min(99, Math.floor(fraction * 100 + 1e-8));
    const title = `Year ${current.toLocaleString()}`;
    const reading = `${percentage}% elapsed`;
    if (label.textContent !== title) label.textContent = title;
    this.mobilePanels.setYear(title);
    if (progress.textContent !== reading) {
      progress.textContent = reading;
      elapsed.setAttribute('aria-valuenow', String(percentage));
    }
    elapsed.style.setProperty('--year-elapsed', `${(fraction * 100).toFixed(2)}%`);
  }

  enablePause(onToggle) {
    this.yearClock.toggle.disabled = false;
    this.yearClock.toggle.addEventListener('click', onToggle);
  }

  setPaused(paused) {
    const { panel, toggle } = this.yearClock;
    panel.dataset.paused = String(paused);
    const label = paused ? 'Resume strategic simulation' : 'Pause strategic simulation';
    toggle.setAttribute('aria-label', label);
    toggle.title = label + ' (Space)';
  }

  createPlanetPanel() {
    this.clearPlanet(true);
    const panel = element('section', 'cosmos-hud cosmos-hud--planet planet-status');
    panel.setAttribute('aria-label', 'Selected planet');
    const heading = element('header', 'planet-status__heading');
    const identity = element('div');
    const title = element('h2', 'planet-status__title');
    const biome = element('span', 'planet-status__biome');
    const owner = element('span', 'planet-status__owner');
    identity.append(title, biome);
    heading.append(identity, owner);

    const telemetry = element('div', 'planet-status__telemetry');
    const stabilityHeader = element('div', 'planet-status__stability');
    const stability = element('strong');
    const trend = element('span');
    stabilityHeader.append(stability, trend);
    const meter = element('meter');
    meter.max = 100;
    meter.setAttribute('aria-label', 'Planet stability');
    const metrics = element('dl', 'planet-status__metrics');
    const values = {};
    for (const [key, label] of [['population', 'Inhabitants / capacity'], ['reserve', 'Energy reserves'],
      ['harvest', 'Pending harvest']]) {
      const metric = element('div');
      values[key] = element('dd');
      metric.append(element('dt', '', label), values[key]);
      metrics.append(metric);
    }
    const channelButton = element('button', 'planet-status__channel');
    channelButton.type = 'button';
    channelButton.addEventListener('click', () => this.planetFields?.channel?.onActivate());
    telemetry.append(stabilityHeader, meter, metrics, channelButton);

    const course = element('figure', 'planet-status__course');
    const courseHeading = element('figcaption', 'planet-status__course-heading');
    const courseName = element('strong');
    const defenses = element('span');
    courseHeading.append(courseName, defenses);
    const conditions = element('p', 'planet-status__conditions');
    const legend = element('div', 'planet-status__legend');
    const defenseKey = element('span', 'is-defense', 'Saved defense');
    legend.append(element('span', 'is-launch', 'Launch'), element('span', 'is-target', 'Target'), defenseKey);
    const preview = new CoursePreview();
    course.append(courseHeading, preview.canvas, legend, conditions);

    panel.append(heading, telemetry, course);
    this.root.append(panel);
    this.planetPanel = panel;
    this.mobilePanels.setPanel('details', panel);
    this.planetFields = { title, biome, owner, stability, trend, meter, values, courseName,
      defenses, conditions, defenseKey, preview, channelButton };
  }

  showPlanet(name, data, planet, channel = null, decayFraction = POPULATION_CHANGE_FRACTION_PER_YEAR) {
    if (!this.planetFields) this.createPlanetPanel();
    const fields = this.planetFields;
    const profile = battlefieldFor(data.type);
    const count = planet.defenses.length;
    const pendingHarvest = planet.owner === PLANET_OWNERS.DESTROY ? planet.drained : planet.generated;
    const text = [
      [fields.title, name], [fields.biome, `${data.type} world`], [fields.owner, PLANET_OWNER_NAMES[planet.owner]],
      [fields.stability, `${planet.stability.toFixed(1)}% stability`], [fields.trend, stabilityTrend(planet, decayFraction)],
      [fields.values.population, `${formatPopulation(planet.inhabitants)} / ${formatPopulation(planet.capacity)}`],
      [fields.values.reserve, Math.floor(planet.reserve).toLocaleString()],
      [fields.values.harvest, Math.floor(pendingHarvest).toLocaleString()],
      [fields.courseName, profile.name], [fields.defenses, `${count} ${count === 1 ? 'defense' : 'defenses'}`],
      [fields.conditions, courseConditions(profile, this.difficulty)]
    ];
    for (const [node, value] of text) {
      if (node.textContent !== value) node.textContent = value;
    }
    this.planetPanel.dataset.owner = planet.owner;
    this.planetPanel.dataset.condition = planet.owner === PLANET_OWNERS.DESTROY && planet.stability <= 25 ? 'critical' : '';
    fields.meter.value = planet.stability;
    fields.channel = channel;
    fields.channelButton.hidden = !channel;
    if (channel) {
      const { quote, affordable, available } = channel;
      fields.channelButton.disabled = !quote || !affordable || !available;
      fields.channelButton.textContent = quote ? `Channel ${quote.cost} energy · +${Number(quote.points.toFixed(1))} stability`
        : 'Stability at capacity';
      fields.channelButton.title = quote && !affordable ? 'Not enough stored energy' : '';
    }
    fields.defenseKey.hidden = count === 0;
    fields.preview.update(profile, planet.defenses);
  }

  clearPlanet(replacing = false) {
    this.planetPanel?.remove();
    this.planetPanel = null;
    this.planetFields = null;
    if (!replacing) this.mobilePanels.setPanel('details', null);
  }

  setTouchInput(enabled) {
    this.touchHint.hidden = !enabled;
    this.mobilePanels.setTouch(enabled);
  }

  showAvatar(role, health, isPlayer, maxHealth, touch = false) {
    this.clearPlanet(true);
    this.planetPanel = document.createElement('section');
    this.planetPanel.className = 'cosmos-hud cosmos-hud--planet';
    this.planetPanel.setAttribute('aria-label', 'Selected avatar');
    const title = document.createElement('h2');
    title.className = 'cosmos-hud__title';
    title.textContent = `${role === 'creator' ? 'Protect' : 'Destroy'} avatar`;
    const label = document.createElement('p');
    label.textContent = isPlayer ? (touch ? 'Your avatar · tap a planet to move there'
      : 'Your avatar · right-click the arena to move') : 'Opponent avatar';
    const healthRow = document.createElement('div');
    healthRow.className = `cosmos-avatar-health cosmos-avatar-health--${role}`;
    healthRow.setAttribute('aria-label', `Health: ${health} of ${maxHealth}`);
    for (let index = 0; index < maxHealth; index += 1) {
      const box = document.createElement('span');
      box.className = `cosmos-avatar-health__box${index >= health ? ' is-empty' : ''}`;
      box.setAttribute('aria-hidden', 'true');
      healthRow.appendChild(box);
    }
    this.planetPanel.append(title, label, healthRow);
    this.root.appendChild(this.planetPanel);
    this.mobilePanels.setPanel('details', this.planetPanel);
  }

  dispose() {
    this.mobilePanels.onChange = null;
    this.clearPlanet();
    this.status.removeEventListener('animationend', this.handleAnimationEnd);
    this.status.remove();
    this.touchHint.remove();
    this.yearClock.pulse?.cancel();
    this.yearClock.panel.remove();
    this.mobilePanels.dispose();
  }
}
