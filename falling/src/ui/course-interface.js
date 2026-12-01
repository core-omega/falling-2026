import { FORTIFICATIONS, TARGET } from '../game/arena-layout.js';
import { MAX_SHOTS, TOOL_COSTS } from '../game/encounter.js';

const COURSE_TOOLS = Object.freeze([
  { name: 'track', label: 'Domino route', shortcut: '1' },
  { name: 'emitter', label: 'Shield emitter', shortcut: '2' },
  { name: 'wall', label: 'Wall', shortcut: '3' },
  { name: 'barricade', label: 'Block', shortcut: '4' }
]);

function element(tag, className, text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function action(className, label, onClick) {
  const button = element('button', className, label);
  button.type = 'button';
  button.addEventListener('click', onClick);
  return button;
}

function range(label, min, max, value, step, onInput) {
  const container = element('label', 'course-range');
  const caption = element('span', 'course-range__caption');
  const slider = element('input');
  slider.type = 'range';
  slider.min = String(min);
  slider.max = String(max);
  slider.step = String(step);
  slider.value = String(value);
  slider.setAttribute('aria-label', label);
  slider.addEventListener('input', () => onInput(Number(slider.value)));
  container.append(caption, slider);
  return { container, caption, slider };
}

export function createCourseInterface(root, { fortify, defending, groundDefensesOnly, planetName, platform, battlefield, balance, controls }) {
  const ui = {};
  ui.shell = element('div', fortify || defending ? 'course-interface is-protect' : 'course-interface is-destroy');
  ui.shell.classList.add(fortify ? 'is-fortifying' : defending ? 'is-defending' : 'is-invading');
  const conditions = element('header', 'course-conditions');
  conditions.style.setProperty('--battlefield-accent', battlefield.accent);
  conditions.setAttribute('aria-label', platform ? 'Platform conditions' : 'Planet conditions');
  const courseName = element('div', 'course-conditions__identity');
  courseName.append(
    element('p', 'course-conditions__planet', `${planetName} / ${fortify ? 'Fortify' : defending ? 'Defend' : platform ? 'Capture' : 'Invade'}`),
    element('h2', '', battlefield.name)
  );
  const conditionDetails = element('div', 'course-conditions__details');
  conditionDetails.id = 'course-condition-details';
  conditionDetails.append(element('p', 'course-conditions__rules', battlefield.rules));
  ui.conditionsToggle = action('course-conditions__toggle', 'Info', () => {
    const open = conditions.classList.toggle('is-open');
    ui.conditionsToggle.setAttribute('aria-expanded', String(open));
  });
  ui.conditionsToggle.hidden = true;
  ui.conditionsToggle.setAttribute('aria-label', 'Course conditions');
  ui.conditionsToggle.setAttribute('aria-expanded', 'false');
  ui.conditionsToggle.setAttribute('aria-controls', conditionDetails.id);
  conditions.append(courseName, ui.conditionsToggle, conditionDetails);
  if (battlefield.wind) {
    const wind = element('div', 'course-wind');
    ui.windReadout = element('p', 'course-conditions__wind');
    ui.windTiming = element('div', 'course-wind__timing');
    ui.windCountdown = element('span', 'course-wind__countdown');
    ui.windCountdown.setAttribute('role', 'timer');
    ui.windCountdown.setAttribute('aria-label', 'Time until the wind shifts');
    ui.windMeter = element('progress');
    ui.windMeter.setAttribute('aria-hidden', 'true');
    ui.windTiming.append(ui.windCountdown, ui.windMeter);
    wind.append(ui.windReadout, ui.windTiming);
    conditionDetails.append(wind);
  }
  ui.shell.append(conditions);

  const dock = element('section', 'course-dock');
  dock.setAttribute('aria-label', fortify ? 'Fortify controls' : defending ? 'Defense controls' : 'Invasion controls');
  const readout = element('div', 'course-readout');
  ui.hints = element('p', 'course-hint');
  ui.status = element('p', 'course-status');
  ui.status.setAttribute('role', 'status');
  ui.trackQuote = element('span', 'course-track-quote');
  ui.trackQuote.hidden = true;
  readout.append(ui.hints, ui.status, ui.trackQuote);

  const tray = element('div', 'course-tray');
  ui.budget = element('p', 'course-energy');
  ui.balanceValue = element('strong');
  ui.costValue = element('small');
  ui.budget.append(element('span', 'course-energy__icon'), ui.balanceValue, ui.costValue);
  const command = element('div', 'course-command');
  const commitLabel = fortify ? 'Save defenses' : defending ? 'Begin defense' : 'Begin invasion';
  ui.runButton = action('course-primary', commitLabel, controls.commit);
  command.append(ui.runButton);

  const utilities = element('details', 'course-menu');
  ui.menu = utilities;
  const summary = element('summary', '', '⋯');
  summary.setAttribute('aria-label', 'Arena actions');
  summary.title = 'Arena actions';
  ui.menuSummary = summary;
  utilities.append(summary);
  const menuItems = element('div', 'course-menu__items');
  const menuAction = (label, callback) => {
    const item = action('', label, () => {
      utilities.open = false;
      summary.focus();
      callback();
    });
    menuItems.append(item);
    return item;
  };
  if (fortify) {
    ui.undoButton = menuAction('Undo placement', controls.undo);
    menuAction('Deselect or finish route', controls.cancel).classList.add('course-touch-only');
  }
  ui.collectButton = menuAction('Collect owned energy', controls.collect);
  ui.back = menuAction('Return to arena', controls.back);
  utilities.append(menuItems);

  if (fortify) {
    const palette = element('div', 'course-palette');
    palette.setAttribute('role', 'group');
    palette.setAttribute('aria-label', 'Construction tools');
    ui.tools = element('div', 'course-build');
    const tools = groundDefensesOnly ? COURSE_TOOLS.filter(({ name }) => Object.hasOwn(FORTIFICATIONS, name)) : COURSE_TOOLS;
    ui.toolButtons = tools.map(({ name, label, shortcut }, index) => {
      const key = groundDefensesOnly ? String(index + 1) : shortcut;
      const button = action('course-tool', '', () => controls.select(name));
      button.setAttribute('aria-label', label);
      button.setAttribute('aria-keyshortcuts', key);
      button.title = `${label} (${key})`;
      button.append(element('kbd', '', key), element('span', `course-tool__icon is-${name}`));
      palette.append(button);
      return { name, label, shortcut: key, button };
    });
    ui.toolDetail = element('div', 'course-tool-detail');
    ui.toolName = element('strong');
    ui.toolCost = element('small');
    ui.toolDetail.append(ui.toolName, ui.toolCost);
    ui.wallPreset = element('div', 'course-wall-preset');
    ui.tools.append(palette, ui.toolDetail, ui.wallPreset);
    tray.append(ui.tools);

    const timing = element('div', 'course-timing');
    ui.timing = timing;
    ui.timingLabel = element('span', 'course-timing__label');
    ui.timingStatus = element('strong', 'course-timing__status');
    ui.shieldMeter = element('progress');
    ui.shieldMeter.setAttribute('aria-label', 'Shields activated');
    timing.append(ui.timingLabel, ui.timingStatus, ui.shieldMeter);
    tray.append(timing);
    ui.rehearsalButton = action('course-transport', '', controls.rehearse);
    ui.rehearsalButton.setAttribute('aria-keyshortcuts', 'Space');
    ui.rehearsalLabel = element('span');
    ui.rehearsalButton.append(element('span', 'course-transport__icon'), ui.rehearsalLabel);
    command.prepend(ui.rehearsalButton);

    ui.inspector = element('section', 'course-inspector');
    ui.inspector.setAttribute('aria-label', 'Selected structure');
    const heading = element('div', 'course-inspector__header');
    ui.inspectorTitle = element('strong');
    ui.rotateButton = action('course-icon-action', '↻', () => controls.rotate(1));
    ui.rotateButton.setAttribute('aria-label', 'Rotate structure');
    ui.rotateButton.title = 'Rotate (R)';
    ui.removeButton = action('course-icon-action is-remove', '×', controls.remove);
    ui.removeButton.setAttribute('aria-label', 'Remove structure');
    ui.removeButton.title = 'Remove (Delete)';
    heading.append(ui.inspectorTitle, ui.rotateButton, ui.removeButton);
    ui.inspector.append(heading);
    ui.wallRange = range('Wall length', 1, 6, FORTIFICATIONS.wall.width, 0.25, controls.resizeWall);
    ui.wallPreset.append(ui.wallRange.container);
    ui.shell.append(ui.inspector);
  } else {
    const scoreboard = element('section', 'course-scoreboard');
    scoreboard.setAttribute('aria-label', 'Course status');
    ui.scoreboard = scoreboard;
    ui.countdown = element('strong', 'course-scoreboard__countdown');
    ui.countdown.setAttribute('role', 'timer');
    ui.countdown.setAttribute('aria-label', 'Time remaining in the invasion');
    ui.targetReadout = element('span', 'course-scoreboard__health');
    ui.healthMeter = element('progress');
    ui.healthMeter.max = TARGET.health;
    ui.healthMeter.setAttribute('aria-label', 'Target health');
    if (platform) {
      ui.platformClock = element('span', 'course-platform-clock');
      scoreboard.append(ui.platformClock);
    }
    scoreboard.append(ui.countdown, element('span', '', 'Target health'), ui.targetReadout, ui.healthMeter);
    ui.shell.append(scoreboard);

    if (defending) {
      ui.fireCountdown = element('div', 'course-fire-alert is-countdown');
      ui.fireCountdown.hidden = true;
      ui.fireCountdown.setAttribute('role', 'timer');
      ui.fireAlert = element('div', 'course-fire-alert');
      ui.fireAlert.hidden = true;
      ui.fireAlert.setAttribute('role', 'alert');
      ui.shell.append(ui.fireCountdown, ui.fireAlert);
    } else {
      const ammo = Math.max(1, Math.min(MAX_SHOTS, Math.floor(balance / TOOL_COSTS.launcher)));
      ui.ammoRange = range('Starting ammunition', 1, MAX_SHOTS, ammo, 1, controls.changeAmmo);
      tray.append(ui.ammoRange.container);
      ui.liveHud = element('div', 'course-magazine');
      const pips = element('div', 'course-magazine__pips');
      pips.setAttribute('aria-hidden', 'true');
      ui.ammoPips = Array.from({ length: MAX_SHOTS }, () => element('i'));
      pips.append(...ui.ammoPips);
      ui.liveReadout = element('strong');
      ui.reloadButton = action('course-reload', `+ Load · ${TOOL_COSTS.launcher}`, controls.reload);
      ui.reloadButton.setAttribute('aria-keyshortcuts', 'R');
      ui.reloadButton.title = 'Load shot (R)';
      ui.liveHud.append(ui.liveReadout, pips, ui.reloadButton);
      tray.append(ui.liveHud);
    }
    ui.bumperReadout = element('p', 'course-bumper-readout');
    ui.bumperReadout.hidden = true;
    tray.append(ui.bumperReadout);

    ui.capture = element('section', 'course-capture');
    ui.capture.hidden = true;
    const announcement = element('div', 'course-capture__announcement');
    announcement.setAttribute('role', 'status');
    ui.captureTitle = element('h2', 'course-capture__title', 'Planet conquered');
    ui.captureStatus = element('p', 'course-capture__status', 'Returning to the strategic map');
    announcement.append(
      element('p', 'course-capture__planet', planetName),
      ui.captureTitle,
      ui.captureStatus
    );
    ui.captureProgress = element('progress', 'course-capture__progress');
    ui.captureProgress.setAttribute('aria-hidden', 'true');
    const returnNow = action('course-capture__return', 'Return now', controls.back);
    const card = element('div', 'course-capture__card');
    card.append(announcement, ui.captureProgress, returnNow);
    ui.capture.append(card);
    ui.shell.append(ui.capture);
  }

  tray.append(ui.budget, command, utilities);
  dock.append(readout, tray);
  ui.shell.append(dock);
  root.append(ui.shell);
  return ui;
}
