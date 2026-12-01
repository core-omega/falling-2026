import { PLANET_OWNER_NAMES, PLANET_OWNERS, yearsUntilCollapse } from '../game/energy.js';
import { REAL_SECONDS_PER_GAME_YEAR } from '../game/time.js';

function element(tag, className, text = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function countdownCard(label) {
  const card = element('article', 'cannon-alert');
  const marker = element('span', 'cannon-alert__marker');
  marker.setAttribute('aria-hidden', 'true');
  const name = element('strong', 'cannon-alert__name', label);
  const time = element('span', 'cannon-alert__time');
  card.append(marker, name, time);
  return { card, time };
}

export class CannonHud {
  constructor(root, onOrder) {
    this.panel = element('section', 'cannon-alerts');
    this.panel.setAttribute('aria-label', 'Orbital cannons');
    this.panel.hidden = true;
    this.rows = new Map();
    this.onOrder = onOrder;
    root.append(this.panel);
  }

  update(platforms, isDestroy, paused = false) {
    const visible = platforms.filter(({ status }) => status === 'armed' || status === 'queued' || status === 'firing');
    for (const [platform, { card }] of this.rows) {
      if (visible.includes(platform)) continue;
      card.remove();
      this.rows.delete(platform);
    }
    for (const platform of visible) {
      if (!this.rows.has(platform)) {
        const { card, time } = countdownCard(platform.name);
        const order = element('button', 'cannon-alert__order', 'Intercept');
        order.type = 'button';
        order.setAttribute('aria-label', `Intercept ${platform.name}`);
        order.addEventListener('click', () => this.onOrder(platform));
        card.append(order);
        this.rows.set(platform, { card, time, order });
        this.panel.append(card);
      }
      const { card, time, order } = this.rows.get(platform);
      const armed = platform.status === 'armed';
      const text = armed ? `Fires in ${Math.ceil(platform.remaining)}s` : 'Firing';
      if (time.textContent !== text) time.textContent = text;
      card.classList.toggle('is-imminent', platform.remaining <= 8);
      order.hidden = !isDestroy || !armed;
      order.disabled = paused;
    }
    this.panel.hidden = visible.length === 0;
  }

  dispose() {
    this.panel.remove();
    this.rows.clear();
  }
}

export class PlanetCollapseHud {
  constructor(root, planetName) {
    this.panel = element('section', 'cannon-alerts planet-collapse-alerts');
    this.panel.setAttribute('aria-label', 'Planet collapse countdowns');
    this.panel.hidden = true;
    this.rows = new Map();
    this.planetName = planetName;
    root.append(this.panel);
  }

  update(planets, decayFraction) {
    for (const [index, { card }] of this.rows) {
      if (index < planets.length) continue;
      card.remove();
      this.rows.delete(index);
    }
    for (const [index, planet] of planets.entries()) {
      const years = yearsUntilCollapse(planet, decayFraction);
      if (years === null) {
        this.rows.get(index)?.card.remove();
        this.rows.delete(index);
        continue;
      }
      if (!this.rows.has(index)) {
        const row = countdownCard(this.planetName(index));
        this.rows.set(index, row);
        this.panel.append(row.card);
      }
      const seconds = Math.max(1, Math.ceil(years * REAL_SECONDS_PER_GAME_YEAR - 1e-8));
      const { card, time } = this.rows.get(index);
      const text = `Collapses in ${seconds}s`;
      if (time.textContent !== text) time.textContent = text;
      card.classList.toggle('is-imminent', seconds <= 8);
    }
    this.panel.hidden = this.rows.size === 0;
  }

  dispose() {
    this.panel.remove();
    this.rows.clear();
  }
}

export class InvasionHud {
  constructor(root) {
    this.panel = element('section', 'invasion-status');
    this.panel.setAttribute('role', 'status');
    this.panel.hidden = true;
    this.title = element('strong', 'invasion-status__title');
    this.detail = element('span', 'invasion-status__detail');
    this.panel.append(this.title, this.detail);
    root.append(this.panel);
  }

  reportResult(name, title, detail) {
    this.result = { title, detail: `${name} · ${detail}`, remaining: 4.5 };
  }

  update(delta, raid) {
    if (this.result) {
      this.result.remaining -= delta;
      if (this.result.remaining <= 0) this.result = null;
    }
    const status = this.result ?? raid;
    this.panel.hidden = !status;
    if (!status) return;
    this.panel.classList.toggle('is-result', Boolean(this.result));
    if (this.title.textContent !== status.title) this.title.textContent = status.title;
    if (this.detail.textContent !== status.detail) this.detail.textContent = status.detail;
  }

  dispose() {
    this.panel.remove();
  }
}

export function showOutcome(root, winner, player, reason, systemName = 'Sigma Crucis') {
  const overlay = element('section', 'game-outcome');
  overlay.dataset.winner = winner;
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'game-outcome-title');
  const panel = element('div', 'game-outcome__panel');
  const result = element('p', 'game-outcome__result', winner === player ? 'Victory' : 'Defeat');
  const title = element('h1', '', `${PLANET_OWNER_NAMES[winner]} wins`);
  title.id = 'game-outcome-title';
  const summary = element('p', 'game-outcome__summary', reason === 'planets'
    ? `Every planet in ${systemName} has been destroyed.`
    : `${PLANET_OWNER_NAMES[winner === PLANET_OWNERS.PROTECT ? PLANET_OWNERS.DESTROY : PLANET_OWNERS.PROTECT]}’s avatar has fallen.`);
  const replay = element('button', 'game-outcome__replay', 'Play again');
  replay.type = 'button';
  replay.addEventListener('click', () => window.location.reload());
  panel.append(result, title, summary, replay);
  overlay.append(panel);
  root.append(overlay);
  replay.focus();
  return overlay;
}
