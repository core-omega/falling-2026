import { cellsTouch, DOMINO_CAPACITY, eligibleTrackPlanet, TRACK_BONUSES, TRACK_COLUMNS, TRACK_LIMIT, TRACK_ROWS,
  TRACK_START, YEARS_PER_DOMINO } from '../game/strategic-track.js';
import { REAL_SECONDS_PER_GAME_YEAR } from '../game/time.js';
import { StrategicTrackBoard } from '../environment/strategic-track-board.js';

function element(tag, className, text = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

export class StrategicTrackHud {
  constructor(root, { track, planetName, onCell, onTarget, onTip, onRearm, touchInput = false }) {
    this.track = track;
    this.touchInput = touchInput;
    this.planetName = planetName;
    this.focusedCell = TRACK_START;
    this.panel = element('section', 'strategic-track');
    const header = element('div', 'strategic-track__heading');
    const title = element('h2', 'strategic-track__title', 'Domino track');
    this.panel.setAttribute('aria-label', title.textContent);
    const stock = element('div', 'strategic-track__stock');
    this.stock = element('strong', 'strategic-track__stock-count');
    this.recharge = element('small', 'strategic-track__recharge');
    stock.append(this.stock, this.recharge);
    header.append(title, stock);
    this.status = element('p', 'strategic-track__status');
    const board = element('div', 'strategic-track__board');
    board.setAttribute('role', 'group');
    board.setAttribute('aria-label', 'Domino placement board');
    this.board = new StrategicTrackBoard(board, this.panel);
    board.addEventListener('pointermove', (event) => {
      const cell = this.board.cellAt(event.clientX, event.clientY);
      this.board.hover = cell;
      board.style.cursor = cell === null ? '' : 'pointer';
    });
    board.addEventListener('pointerleave', () => { this.board.hover = null; });
    board.addEventListener('click', (event) => {
      if (this.cells.some(({ button }) => button === event.target)) return;
      const cell = this.board.cellAt(event.clientX, event.clientY);
      if (cell !== null) onCell(cell);
    });
    this.cells = Array.from({ length: TRACK_COLUMNS * TRACK_ROWS }, (_, index) => {
      const button = element('button', 'strategic-track__cell');
      button.type = 'button';
      button.addEventListener('click', () => onCell(index));
      button.addEventListener('focus', () => this.focusCell(index, false));
      button.addEventListener('blur', () => { this.board.focus = null; });
      button.addEventListener('keydown', (event) => this.onKey(event, index));
      board.append(button);
      return { button };
    });
    this.bonusViews = track.sites.map((bonus, index) => {
      const card = element('div', 'strategic-track__bonus');
      const label = element('strong', 'strategic-track__bonus-name');
      const detail = element('small', 'strategic-track__bonus-detail');
      const timing = element('small', 'strategic-track__bonus-time');
      const select = element('select', 'strategic-track__target');
      select.addEventListener('change', () => onTarget(this.track.sites[index].id, select.value === '' ? null : Number(select.value)));
      card.append(label, detail, timing, select);
      return { bonus, card, label, detail, timing, select };
    });
    const perks = element('div', 'strategic-track__bonuses');
    perks.append(...this.bonusViews.map((view) => view.card));
    const footer = element('div', 'strategic-track__footer');
    this.clock = element('span', 'strategic-track__clock');
    this.clock.setAttribute('role', 'timer');
    this.boost = element('span', 'strategic-track__boost');
    this.tipButton = element('button', 'strategic-track__tip', 'Tip first domino');
    this.tipButton.type = 'button';
    this.tipButton.addEventListener('click', onTip);
    this.editButton = element('button', 'strategic-track__edit', 'Edit route');
    this.editButton.type = 'button';
    this.editButton.addEventListener('click', onRearm);
    footer.append(this.clock, this.boost, this.editButton, this.tipButton);
    this.panel.append(header, this.status, board, perks, footer);
    root.append(this.panel);
  }

  setTrack(track) {
    this.track = track;
    this.focusedCell = TRACK_START;
    this.board.resetLayout();
  }

  focusCell(index, focus = true) {
    if (this.cells[index].button.disabled) return;
    this.cells[this.focusedCell].button.tabIndex = -1;
    this.focusedCell = index;
    this.board.focus = index;
    this.cells[index].button.tabIndex = 0;
    if (focus) this.cells[index].button.focus();
  }

  onKey(event, index) {
    const offsets = { ArrowUp: -TRACK_COLUMNS, ArrowDown: TRACK_COLUMNS, ArrowLeft: -1, ArrowRight: 1 };
    if (!Object.hasOwn(offsets, event.key)) return;
    const target = index + offsets[event.key];
    if (target < 0 || target >= this.cells.length || !cellsTouch(index, target)) return;
    event.preventDefault();
    this.focusCell(target);
  }

  update(year, planets, canEdit, transitUntil, { guide = null, secondsPerYear = REAL_SECONDS_PER_GAME_YEAR, paused = false } = {}) {
    const { phase, route, fallen, outcomes, targets, startedAt, sites, sitesRenewed } = this.track;
    const editing = canEdit && phase === 'draft' && !paused;
    const visibleRoute = canEdit || phase !== 'draft' ? route : [TRACK_START];
    this.status.textContent = editing
      ? `${this.track.cost}/${TRACK_LIMIT} laid · ${this.touchInput ? 'Tap' : 'Click'} an adjacent cell to extend the route, or a domino to trim it.`
      : { draft: 'Protect has not tipped a track.', running: 'One domino falls every half year.',
        complete: canEdit ? 'Track finished. Run it again or edit the route.' : 'Protect’s track has finished.' }[phase];
    if (sitesRenewed) {
      const earned = TRACK_BONUSES.filter(({ id }) => outcomes.get(id) === 'unlocked').map(({ name }) => name);
      if (this.track.cost === 0) this.status.textContent = `Board cleared · ${earned.join(', ')} unlocked. New sites are ready.`;
    }
    if (paused) this.status.textContent = 'Strategic clock paused.';
    const sitesByCell = new Map(sites.map((site) => [site.cell, site]));
    const nextCells = new Set();
    for (const [index, view] of this.cells.entries()) {
      const bonus = sitesByCell.get(index);
      const order = visibleRoute.indexOf(index);
      const available = editing && order < 0 && visibleRoute.length <= TRACK_LIMIT && cellsTouch(visibleRoute.at(-1), index)
        && (guide === null || guide === index);
      if (available) nextCells.add(index);
      view.button.disabled = !editing;
      view.button.tabIndex = editing && index === this.focusedCell ? 0 : -1;
      const label = bonus?.name ?? (index === TRACK_START ? 'Start' : '');
      const cell = `Row ${Math.floor(index / TRACK_COLUMNS) + 1}, column ${index % TRACK_COLUMNS + 1}`;
      const state = available ? ' · available' : order < 0 ? '' : order < fallen ? ' · fallen' : ' · laid';
      view.button.setAttribute('aria-label', `${cell}${label ? ' · ' + label : ''}${state}`);
    }
    for (const [index, view] of this.bonusViews.entries()) {
      const bonus = sites[index];
      view.bonus = bonus;
      const { card, label, detail, timing, select } = view;
      label.textContent = `${bonus.symbol}  ${bonus.name}`;
      detail.textContent = bonus.summary;
      const order = sitesRenewed && !canEdit ? -1 : visibleRoute.indexOf(bonus.cell);
      const outcome = sitesRenewed ? undefined : outcomes.get(bonus.id);
      card.dataset.state = outcome ?? (order < 0 ? 'untouched' : 'planned');
      card.dataset.bonus = bonus.id;
      const date = order * YEARS_PER_DOMINO;
      const target = targets.get(bonus.id);
      const destination = bonus.targeted && target !== undefined ? ` · ${this.planetName(target)}` : '';
      timing.textContent = order < 0 ? ''
        : outcome ? `${outcome === 'unlocked' ? 'Unlocked' : 'Missed'}${destination}`
          : phase === 'draft' || sitesRenewed ? `+${date} years` : `Year ${Number((startedAt + date).toFixed(1))}${destination}`;
      select.hidden = !bonus.targeted || !editing || order < 0;
      if (select.hidden) continue;
      select.setAttribute('aria-label', `${bonus.name} target planet`);
      const placeholder = element('option', '', 'Choose a Protect planet');
      placeholder.value = '';
      select.replaceChildren(placeholder);
      for (const [index, planet] of planets.entries()) {
        if (!eligibleTrackPlanet(planet)) continue;
        const option = element('option', '', this.planetName(index));
        option.value = String(index);
        select.append(option);
      }
      select.value = eligibleTrackPlanet(planets[target]) ? String(target) : '';
    }
    this.tipButton.hidden = !canEdit || phase === 'running';
    this.tipButton.disabled = paused || !this.track.canTip(planets);
    this.editButton.hidden = !canEdit || phase !== 'complete';
    this.editButton.disabled = paused;
    const tipLabel = phase === 'complete' ? 'Run again' : 'Tip first domino';
    this.tipButton.textContent = this.track.cost ? `${tipLabel} · ${this.track.cost} dominoes` : tipLabel;
    this.tipButton.title = this.track.bonuses.length === 0 ? 'Route through at least one bonus site'
      : this.track.dominoes < this.track.cost ? 'Wait for more dominoes to replenish'
        : 'Spend one domino per segment and run the track';
    this.board.setLayout({ route: [...visibleRoute], sites, startedAt, next: nextCells, editing }, year);
    this.updateClock(year, transitUntil, secondsPerYear);
  }

  updateClock(year, transitUntil, secondsPerYear = REAL_SECONDS_PER_GAME_YEAR) {
    const next = this.track.nextYear;
    const seconds = (remaining) => Math.max(0, Math.ceil(remaining * secondsPerYear - 1e-8));
    const text = next === null ? '' : `Next fall in ${seconds(next - year)}s`;
    if (this.clock.textContent !== text) this.clock.textContent = text;
    const stock = `Dominoes ${this.track.dominoes}/${DOMINO_CAPACITY}`;
    if (this.stock.textContent !== stock) this.stock.textContent = stock;
    const nextDomino = this.track.nextDominoYear;
    const recharge = nextDomino === null ? 'One per year' : `+1 in ${seconds(nextDomino - year)}s`;
    if (this.recharge.textContent !== recharge) this.recharge.textContent = recharge;
    const boost = transitUntil > year ? `Slipstream active · ${seconds(transitUntil - year)}s` : '';
    if (this.boost.textContent !== boost) this.boost.textContent = boost;
  }

  dispose() {
    this.board.dispose();
    this.panel.remove();
  }

  render(renderer, year) {
    this.board.render(renderer, year);
  }
}
