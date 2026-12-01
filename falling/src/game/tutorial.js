import { battlefieldFor } from './battlefields.js';
import { TARGET } from './arena-layout.js';
import { PLANET_OWNERS } from './energy.js';
import { affordableTrackRoute, StrategicTrack } from './strategic-track.js';
import { CANNON_WINDOW_SECONDS } from './cannon-rules.js';

const { PROTECT, DESTROY } = PLANET_OWNERS;
const PRACTICE_CANNON_SECONDS = 10;
const SHOT_LESSONS = [
  ['shot', 'Move the mouse to aim at the green. Click to fire.', 'Tap the green to aim. Follow the orange shot guide, then tap Fire.'],
  ['volley', 'Shift-click to launch a volley of up to three shots.', 'Open Ammo and tap Volley to fire several shots together.'],
  ['jump', 'Press Space while your latest shots are in flight to make them jump.', 'Tap the large Jump button while your shots are in flight.'],
  ['reload', 'Press R to buy a round. Each reload raises the next price.', 'Open Ammo and tap Reload to buy a round. Each reload raises the next price.'],
  ['hit', 'Hit the green from the launch end. The target health bar drops on impact.']
];

function element(tag, className, text = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

export class GameTutorial {
  constructor(game, session, namePlanet) {
    this.game = game;
    this.session = session;
    this.protecting = game.selectedRole === PROTECT;
    this.cannon = null;
    this.destroyHealth = session.avatars.states[DESTROY].health;
    const bodies = game.solarSystem.bodies;
    this.trackYear = game.gameYear;
    const avatar = session.avatars.groups[game.selectedRole].position;
    const arena = session.avatars.root.position;
    const nearby = bodies.map(({ mesh }, index) => ({ index,
      distance: Math.hypot(mesh.position.x - arena.x - avatar.x, mesh.position.z - arena.z - avatar.z) }));
    nearby.sort((a, b) => a.distance - b.distance);
    const recovering = this.protecting && nearby.find(({ index }) => session.economy.planets[index].stability <= 50);
    this.planetIndex = (recovering || nearby[0]).index;
    this.planetName = namePlanet(this.planetIndex);
    if (this.protecting) {
      const planet = session.economy.planets[this.planetIndex];
      planet.inhabitants = Math.min(planet.inhabitants, planet.capacity * 0.5);
      planet.stability = planet.inhabitants / planet.capacity * 100;
    }
    this.trackBonus = 'claim';
    this.route = this.routeToBonus(this.trackBonus);
    this.shotLessons = new Set();
    this.battlefield = { ...battlefieldFor('terran'), name: 'Practice lane', bumpers: [], fields: [], zones: [],
      walls: this.protecting ? [] : [{ x: -2.8, z: 5, width: 2.5, depth: 0.38 }],
      rules: this.protecting ? 'Straight shots give you room to learn the bumper.' : 'The green is straight ahead of the tee.' };

    this.panel = element('section', 'tutorial-panel');
    this.panel.dataset.tutorialPanel = 'true';
    this.panel.dataset.role = game.selectedRole;
    this.panel.setAttribute('aria-label', 'Guided tutorial');
    const heading = element('header', 'tutorial-panel__heading');
    const title = element('h2', '', this.protecting ? 'Protect tutorial' : 'Destroy tutorial');
    this.exit = element('button', 'tutorial-panel__exit', 'Skip tutorial');
    this.exit.type = 'button';
    this.exit.addEventListener('click', () => game.finishTutorial());
    const actions = element('div', 'tutorial-panel__actions');
    this.next = element('button', 'tutorial-panel__exit');
    this.next.type = 'button';
    this.next.addEventListener('click', () => this.continueLesson());
    actions.append(this.next, this.exit);
    heading.append(title, actions);
    this.instruction = element('p', 'tutorial-panel__instruction');
    this.instruction.setAttribute('role', 'status');
    this.panel.append(heading, this.instruction);
    game.mapNotices.append(this.panel);
    this.setStep(game.manager.touchInput ? 'moveAvatar' : 'selectAvatar');
  }

  setStep(step) {
    this.step = step;
    this.panel.dataset.step = step;
    this.refresh();
  }

  refresh() {
    const cannonRoute = this.trackBonus === 'cannon';
    const touch = this.game.manager.touchInput;
    const select = touch ? 'Tap' : 'Left-click';
    const action = touch ? 'Touch and hold' : 'Right-click';
    const activate = touch ? 'Tap' : 'Click';
    const panels = this.game.hud.mobilePanels;
    const openTrack = panels.enabled && !panels.isOpen('track') ? 'Open Track in the bottom bar. ' : '';
    const openDetails = panels.enabled && !panels.isOpen('details') ? 'Open Details in the bottom bar. ' : '';
    const text = {
      selectAvatar: 'Left-click the highlighted avatar. Use the mouse wheel to zoom.',
      moveAvatar: touch ? 'Your avatar is selected. Tap the marked planet to move there.'
        : 'Right-click an open spot nearby to move your avatar.',
      movingAvatar: 'Follow the destination marker while your avatar moves.',
      plot: openTrack + activate + (cannonRoute
        ? ' each highlighted tile to reach Orbital cannon, Protect’s only way to defeat Destroy.'
        : ' each highlighted tile to lay a route to Claim.') + (touch ? '' : ' You can also use the arrow keys and Enter.'),
      tip: openTrack + activate + ' Tip first domino to ' + (cannonRoute ? 'deploy a cannon when the chain reaches Orbital cannon.' : 'claim a practice world.'),
      claiming: 'Watch the chain reach Claim. Practice dominoes fall faster than in a match.',
      select: `${select} the marked planet, ${this.planetName}.`,
      channel: openDetails + activate + ' Channel energy in the planet panel to restore stability.',
      deploy: `${action} the marked planet, ${this.planetName}, and choose ${this.protecting ? 'Defend' : 'Invade'}.`
        + (this.protecting ? '' : ' In a match, winning an invasion puts the planet under Destroy control.'),
      combat: this.protecting ? `${touch ? 'Drag the Move pad' : 'Use WASD'} to move the bumper into the center lane and deflect a shot.`
        : 'Set your starting ammo and choose Begin invasion to deploy the turret.',
      defenseReady: 'Shot deflected. Return to the map to learn how to deploy an orbital cannon.',
      weaponsReady: 'Captured planets lose stability over time. At 0% they collapse and cost Protect one health. Return to the map to practice intercepting a cannon.',
      cannonOverview: 'Protect unlocks bonuses by routing falling dominoes through marked sites. Run a sample route to deploy an orbital cannon.',
      cannonDemo: 'Watch the chain reach Orbital cannon. In a match, each domino takes half a strategic year to fall.',
      cannonWatch: 'Watch the cannon countdown above this prompt. The cannon fires automatically unless Destroy captures it first.',
      cannonIntercept: `${activate} Intercept in the cannon alert above this prompt. Reach the cannon before it fires, then capture the green.`,
      cannonCombat: 'The cannon countdown is paused during the invasion. Reduce the green’s health to zero before the invasion timer ends.',
      cannonRetry: 'The cannon fired. In a match, that costs Destroy one health. Deploy another practice cannon to try again.',
      complete: this.protecting ? this.destroyHealth === 1 ? 'Direct hit. With one starting health, this hit would win the match.'
        : `Direct hit. Each cannon shot costs Destroy one health. Land ${this.destroyHealth} hits to win.`
        : 'Planet collapse is your main way to damage Protect. Watch the map countdowns for captured planets and intercept cannons to protect your own health.'
    }[this.step];
    this.setInstruction(this.step === 'combat' && !this.protecting && this.arenaInstruction ? this.arenaInstruction : text);
    const buttonLabel = { defenseReady: 'Return to map', weaponsReady: 'Return to map',
      cannonOverview: 'Run sample track', cannonRetry: 'Try again' }[this.step];
    this.next.hidden = !buttonLabel;
    this.next.disabled = this.game.paused;
    if (buttonLabel) this.next.textContent = buttonLabel;
    this.exit.textContent = this.step === 'complete' ? 'Start match' : 'Skip tutorial';
    this.exit.disabled = this.game.paused;
  }

  setInstruction(text) {
    if (this.instruction.textContent === text) return;
    this.instruction.textContent = text;
    if (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    this.attention?.cancel();
    this.attention = this.panel.animate?.([
      { boxShadow: '0 6px 24px #0007' },
      { boxShadow: '0 0 0 2px var(--tutorial-accent), 0 0 22px var(--tutorial-accent)', offset: .22 },
      { boxShadow: '0 6px 24px #0007' }
    ], { duration: 850, easing: 'ease-out' });
  }

  continueLesson() {
    if (this.game.paused) return;
    if (this.step === 'defenseReady' || this.step === 'weaponsReady') this.game.manager.activeScene.returnToMap();
    else if (this.step === 'cannonOverview') this.startCannonDemo();
    else if (this.step === 'cannonRetry') this.deployPracticeCannon();
  }

  startCannonDemo() {
    const { strategicTrack: track, economy } = this.session;
    for (const cell of this.routeToBonus('cannon')) track.edit(cell);
    if (!track.tip(this.trackYear, economy.planets)) return;
    this.game.hud.mobilePanels.open('track');
    this.setStep('cannonDemo');
    this.game.refreshTrack();
  }

  routeToBonus(id) {
    const { strategicTrack: track } = this.session;
    return affordableTrackRoute([track.sites.find((site) => site.id === id)], track.dominoes);
  }

  prepareCannonTrack() {
    const { game } = this;
    this.session.strategicTrack = new StrategicTrack(this.trackYear, { cannonSeconds: PRACTICE_CANNON_SECONDS });
    game.trackHud.setTrack(this.session.strategicTrack);
    this.trackBonus = 'cannon';
    this.route = this.routeToBonus(this.trackBonus);
    this.setStep('plot');
  }

  deployPracticeCannon() {
    const game = this.game;
    const { avatars, cannons } = this.session;
    if (this.cannon) cannons.discard(this.cannon);
    const target = avatars.groups[DESTROY].getWorldPosition(game.cannonTarget);
    this.cannon = cannons.deploy(target, this.protecting ? PRACTICE_CANNON_SECONDS : CANNON_WINDOW_SECONDS);
    if (!this.cannon) return;
    this.setStep(this.protecting ? 'cannonWatch' : 'cannonIntercept');
  }

  allowsCannon(platform) { return this.step === 'cannonIntercept' && platform === this.cannon; }

  isPracticeCannon(platform) { return this.cannon === platform; }

  cannonHit(platform) {
    if (!this.isPracticeCannon(platform)) return false;
    if (this.protecting) {
      if (this.destroyHealth > 1) this.game.damageAvatar(DESTROY);
      this.setStep('complete');
    } else this.setStep('cannonRetry');
    return true;
  }

  cannonCaptured() { this.setStep('complete'); }

  get trackEnabled() { return this.step === 'plot' || this.step === 'tip'; }
  get nextCell() { return this.step === 'plot' ? this.route[this.session.strategicTrack.cost] : null; }

  placedDomino() {
    if (this.session.strategicTrack.cost === this.route.length) this.setStep('tip');
  }

  tip() {
    const { strategicTrack, economy } = this.session;
    if (this.step !== 'tip' || !strategicTrack.tip(this.trackYear, economy.planets)) return;
    this.setStep(this.trackBonus === 'cannon' ? 'cannonDemo' : 'claiming');
    this.game.refreshTrack();
  }

  update(delta) {
    const { selectedRole, selectedAvatarRole } = this.game;
    const { avatars } = this.session;
    const touch = this.game.manager.touchInput;
    if (!touch && this.step === 'moveAvatar' && selectedAvatarRole !== selectedRole) this.setStep('selectAvatar');
    if (this.step === 'movingAvatar' && !this.game.approach?.moveOnly && !avatars.states[selectedRole].destination) {
      const arrived = this.movementDestination
        && avatars.groups[selectedRole].position.distanceToSquared(this.movementDestination) < 1e-6;
      this.movementDestination = null;
      if (arrived) this.finishMovement();
      else this.setStep(touch || selectedAvatarRole === selectedRole ? 'moveAvatar' : 'selectAvatar');
    }
    if (this.step === 'cannonIntercept' || this.step === 'cannonWatch') this.game.advanceCannonClock(delta);
    if (this.step !== 'claiming' && this.step !== 'cannonDemo') return;
    this.trackYear += delta;
    const track = this.session.strategicTrack;
    const fallen = track.fallen;
    const falls = track.advance(this.trackYear);
    if (falls.some(({ bonus }) => bonus.id === 'claim')) {
      track.outcomes.set('claim', 'unlocked');
      this.game.transferPlanet(this.planetIndex, PROTECT);
      this.setStep('select');
      this.game.hud.mobilePanels.open(null);
    }
    if (falls.some(({ bonus }) => bonus.id === 'cannon')) {
      track.outcomes.set('cannon', 'unlocked');
      this.deployPracticeCannon();
      this.game.hud.mobilePanels.open(null);
    }
    if (track.fallen !== fallen) this.game.refreshTrack();
    else this.game.trackHud.updateClock(this.trackYear, 0, 1);
  }

  mapMarker() {
    if (this.step === 'selectAvatar') {
      return { mesh: this.session.avatars.groups[this.game.selectedRole], radius: 1.45, lift: 0.95, tutorial: true };
    }
    if (this.step === 'cannonIntercept' || this.step === 'cannonWatch') {
      return { mesh: this.cannon.model, radius: this.cannon.radius, lift: 0.85, tutorial: true };
    }
    const pickingDestination = this.step === 'moveAvatar' && this.game.manager.touchInput;
    if (!pickingDestination && !['select', 'channel', 'deploy'].includes(this.step)) return null;
    const body = this.game.solarSystem.bodies[this.planetIndex];
    return { mesh: body.mesh, radius: body.radius, lift: 0, tutorial: true };
  }

  selectAvatar(role) {
    if (this.step === 'selectAvatar' && role === this.game.selectedRole) this.setStep('moveAvatar');
  }

  moveAvatar() {
    if (this.step !== 'moveAvatar' && this.step !== 'movingAvatar') return;
    if (this.game.approach?.moveOnly) {
      this.movementDestination = null;
      this.setStep('movingAvatar');
      return;
    }
    const { selectedRole } = this.game;
    const { avatars } = this.session;
    const destination = avatars.states[selectedRole].destination;
    if (avatars.groups[selectedRole].position.distanceToSquared(destination) < 0.25) {
      this.movementDestination = null;
      this.setStep('moveAvatar');
      return;
    }
    this.movementDestination = destination;
    this.setStep('movingAvatar');
  }

  finishMovement() {
    if (this.step !== 'movingAvatar') return;
    this.setStep(this.protecting ? 'plot' : 'deploy');
    this.game.refreshTrack();
  }

  selectPlanet(index) {
    if (this.step === 'select' && index === this.planetIndex) this.setStep('channel');
  }

  allowsChannel(index) { return this.step === 'channel' && index === this.planetIndex; }
  restored() { this.setStep('deploy'); }
  allowsCourse(index, defending) { return this.step === 'deploy' && index === this.planetIndex && this.protecting === defending; }

  enterArena(platform) {
    const balances = this.session.economy.balances;
    balances[DESTROY] = Math.max(balances[DESTROY], 300);
    this.arenaInstruction = null;
    this.game.manager.uiRoot.append(this.panel);
    this.panel.classList.add('is-in-arena');
    this.setStep(platform ? 'cannonCombat' : 'combat');
  }

  recordShotLesson(lesson) { this.shotLessons.add(lesson); }

  updateArena(course) {
    if (this.step !== 'combat') return;
    if (this.protecting) {
      if (course.encounter.bumper?.remaining > 0) this.setStep('defenseReady');
      return;
    }
    if (!course.encounter.isLive && course.encounter.phase !== 'result') return;
    if (course.encounter.targetHealth < TARGET.health) this.recordShotLesson('hit');
    const next = SHOT_LESSONS.find(([lesson]) => !this.shotLessons.has(lesson));
    if (!next) this.setStep('weaponsReady');
    else {
      const instruction = this.game.manager.touchInput ? next[2] ?? next[1] : next[1];
      this.arenaInstruction = instruction;
      this.setInstruction(instruction);
    }
  }

  leaveArena() {
    this.panel.classList.remove('is-in-arena');
    this.game.mapNotices.append(this.panel);
    if (this.step === 'combat') this.setStep('deploy');
    else if (this.step === 'defenseReady') this.prepareCannonTrack();
    else if (this.step === 'weaponsReady') this.setStep('cannonOverview');
    else if (this.step === 'cannonCombat') this.setStep('cannonIntercept');
  }

  dispose() {
    this.attention?.cancel();
    this.panel.remove();
  }
}
