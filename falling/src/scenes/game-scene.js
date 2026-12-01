import * as THREE from 'three';
import { ROLES } from '../data/roles.js';
import { ArenaStar } from '../environment/arena-star.js';
import { AVATAR_DEATH_SECONDS } from '../environment/arena-avatars.js';
import { ArenaCamera } from '../environment/arena-camera.js';
import { EnergyHarvestEffects } from '../environment/energy-harvest-effects.js';
import { InvasionMarker } from '../environment/invasion-marker.js';
import { InvasionTransition } from '../environment/invasion-transition.js';
import { PlanetGridScene } from './planet-grid-scene.js';
import { SolarSystem } from '../environment/solar-system.js';
import { PLANET_OWNER_NAMES, PLANET_OWNERS } from '../game/energy.js';
import { ArenaSession } from '../game/arena-session.js';
import { CANNON_INVASION_SECONDS } from '../game/cannon-rules.js';
import { affordableTrackRoute, claimCandidates, eligibleTrackPlanet, TRACK_START } from '../game/strategic-track.js';
import { COMPUTER_RAID_SECONDS, StrategicOpponent } from '../game/strategic-opponent.js';
import { GameTutorial } from '../game/tutorial.js';
import { captureProgress, clearCheckpoint, restoreProgress, writeCheckpoint } from '../game/campaign-save.js';
import { advanceStrategicTime } from '../game/strategic-time.js';
import { createCampaign, DEFAULT_SETTINGS, MIN_STRATEGIC_FOV, SYSTEM_ARENA_SIZE as LANDING_SURFACE_SIZE } from '../game/system-config.js';
import { FallingBackdrop } from './falling-backdrop.js';
import { StartupConsole } from '../ui/startup-console.js';
import { SystemHud } from '../ui/system-hud.js';
import { StrategicTrackHud } from '../ui/strategic-track-hud.js';
import { CannonHud, InvasionHud, PlanetCollapseHud, showOutcome } from '../ui/strategic-events.js';
import { TouchSurface } from '../ui/touch-surface.js';
import { createEnergyPanel } from '../dev/energy-panel.js';

const CONFIRM_FADE_SECONDS = 1.4;
const LANDING_SURFACE_GAP = 24;
const CAMERA_PULLBACK_DURATION = 2.8;
const SPOTLIGHT_FADE_DURATION = 1.6;
const CHECKPOINT_INTERVAL_MS = 10_000;
const MAP_CAMERA_OPTIONS = { fitPortrait: true, minFov: MIN_STRATEGIC_FOV };
const PLANET_TOUCH_RADIUS = 32;

function romanNumeral(number) {
  const symbols = [
    [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'],
    [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'],
    [5, 'V'], [4, 'IV'], [1, 'I']
  ];
  let result = '';
  for (const [value, symbol] of symbols) {
    while (number >= value) {
      result += symbol;
      number -= value;
    }
  }
  return result;
}

export class GameScene {
  constructor(state) {
    const { systemData, settings } = state.campaign ?? createCampaign();
    this.systemData = systemData;
    this.settings = { ...DEFAULT_SETTINGS, ...settings };
    this.planetName = (index) => `${systemData.system} ${romanNumeral(index + 1)}`;
    this.manager = state.manager;
    this.scene = state.scene;
    this.camera = state.camera;
    this.skybox = state.skybox;
    this.world = state.world;
    this.dominoes = state.dominoes;
    this.disposeVisuals = state.disposeVisuals;
    this.selectedRole = state.selectedRole;
    this.tutorialRequested = Boolean(state.tutorialEnabled);
    this.tutorial = null;
    this.developerMode = Boolean(state.developerMode);
    this.computerEnabled = !this.developerMode && this.settings.enemyAi;
    this.resumeCheckpoint = state.checkpoint;
    this.campaignId = state.checkpoint?.id ?? (globalThis.crypto?.randomUUID?.() ?? (Date.now() + '-' + Math.random()));
    this.replaceCheckpoint = !state.checkpoint;
    this.nextCheckpointAt = 0;
    this.onPageHidden = () => {
      if (this.manager.activeScene === this) this.checkpoint();
    };
    this.onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') this.onPageHidden();
    };
    this.backdrop = state.backdrop ?? new FallingBackdrop(state);
    this.cameraFocus = this.backdrop.cameraFocus;
    this.spotlight = this.backdrop.spotlight;

    this.confirmFadeRemaining = CONFIRM_FADE_SECONDS;
    this.landingSurface = null;
    this.landingSurfaceGeometry = null;
    this.landingSurfaceMaterial = null;
    this.landingSurfaceTop = null;
    this.dominoBounds = new THREE.Box3();
    this.arenaStar = null;
    this.solarSystem = null;
    this.cameraPullback = null;
    this.arenaCamera = null;
    this.spotlightFade = null;
    this.phase = 'confirmFade';
    this.startupConsole = null;
    this.hud = null;
    this.campaignSession = new ArenaSession({ role: this.selectedRole, year: systemData.year, settings: this.settings });
    this.practiceSession = null;
    this.transitBoost = { until: 0, speed: 1 };
    this.gameYear = systemData.year;
    this.lastClockTime = null;
    this.paused = false;
    this.selectedPlanetIndex = null;
    this.selectedAvatarRole = null;
    this.selectionRaycaster = new THREE.Raycaster();
    this.selectionPointer = new THREE.Vector2();
    this.projectedPlanet = new THREE.Vector3();
    this.arenaPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.arenaHit = new THREE.Vector3();
    this.selectionDisplayElapsed = 0;
    this.handlePlanetClick = this.selectPlanetAtPointer.bind(this);
    this.handleArenaContextMenu = this.onArenaContextMenu.bind(this);
    this.approach = null;
    this.cannonApproach = null;
    this.pendingCourse = null;
    this.courseTransition = null;
    this.courseMapCamera = null;
    this.transitionRaid = null;
    this.outcome = null;
    this.cannonTarget = new THREE.Vector3();
    this.handleOutsideMenu = (event) => {
      if (this.planetMenu && !this.planetMenu.contains(event.target)) this.closePlanetMenu();
    };
    this.handleMenuKey = (event) => {
      if (event.key === 'Escape') this.closePlanetMenu();
      if ((event.code !== 'Space' && event.key !== ' ') || event.defaultPrevented
        || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('button, input, select, textarea, summary, [contenteditable], [role="button"]')) return;
      event.preventDefault();
      if (!event.repeat) this.togglePause();
    };
  }

  enter() {
    if (this.developerMode || this.resumeCheckpoint) this.enterReadyArena();
  }

  get session() { return this.practiceSession ?? this.campaignSession; }
  get economy() { return this.session.economy; }
  get strategicTrack() { return this.session.strategicTrack; }
  get avatars() { return this.session.avatars; }
  get cannons() { return this.session.cannons; }

  enterReadyArena() {
    this.beginLanding(0);
    const focus = this.landingSurface.position.clone();
    focus.y = this.landingSurfaceTop + 0.5;
    this.cameraPullback = { targetFocus: focus };
    this.arenaCamera = new ArenaCamera(this.camera, this.manager.renderer.domElement, focus, MAP_CAMERA_OPTIONS);
    this.arenaStar = new ArenaStar(this.scene, {
      x: this.landingSurface.position.x,
      z: this.landingSurface.position.z,
      surfaceTop: this.landingSurfaceTop,
      color: ROLES[this.selectedRole].starColor
    });
    this.arenaStar.update(3);
    this.phase = 'systemReveal';
    this.startupConsole = new StartupConsole(this.manager.uiRoot, this.selectedRole, () => {});
    this.startupConsole.finishConsoleClear();
    this.hud = new SystemHud(this.manager.uiRoot, this.systemData, () => {}, this.settings);
    this.createSolarSystem();
    this.solarSystem.update(20, 0);
    this.avatars.update(2);
    this.manager.gameAudio.playMusic('map');
    if (this.resumeCheckpoint) {
      restoreProgress(this, this.resumeCheckpoint.state);
      this.resumeCheckpoint = null;
      this.lastClockTime = performance.now();
      this.nextCheckpointAt = this.lastClockTime + CHECKPOINT_INTERVAL_MS;
      this.startupConsole.log('Saved match restored.');
      if (!this.paused) this.updateCannonVisuals(0);
      this.updateInvasionIndicators(0);
    }
    if (!this.developerMode) return;
    this.developerPanel = createEnergyPanel(this.manager.uiRoot, this.economy, () => {
      this.refreshSystemOverview();
      this.manager.activeScene?.refresh?.();
    }, (button) => {
      this.avatars.stop(this.selectedRole);
      this.approach = null;
      this.cannonApproach = null;
      this.closePlanetMenu();
      this.selectedRole = this.selectedRole === 'creator' ? 'destroyer' : 'creator';
      this.configureOpponent(this.computerEnabled);
      this.economy.activeOwner = this.selectedRole;
      this.refreshSystemOverview();
      this.selectedAvatarRole = this.selectedRole;
      this.selectedPlanetIndex = null;
      this.solarSystem.selectPlanet(null, null);
      this.avatars.select(this.selectedRole);
      this.showAvatar(this.selectedRole);
      this.refreshTrack();
      button.textContent = this.selectedRole === 'creator' ? 'Switch to Destroy' : 'Switch to Protect';
    }, (enabled) => this.configureOpponent(enabled));
    this.developerRoleButton = this.developerPanel.querySelector('[data-switch-role]');
    this.developerOpponentButton = this.developerPanel.querySelector('[data-toggle-opponent]');
    this.developerRoleButton.textContent = this.selectedRole === 'creator' ? 'Switch to Destroy' : 'Switch to Protect';
  }

  update(delta) {
    if (this.paused) {
      this.arenaCamera?.update();
      this.updateInvasionIndicators(0);
      return;
    }
    this.backdrop.update(delta);
    if (this.pendingCourse) {
      this.updateCourseEntry(delta);
      return;
    }
    if (this.outcome) {
      this.avatars.update(delta);
      this.solarSystem.update(delta, 0);
      this.updateCannonVisuals(delta);
      this.updateOutcome(delta);
      this.startupConsole?.update(delta);
      return;
    }
    if (this.phase === 'confirmFade') {
      this.confirmFadeRemaining -= delta;
      if (this.confirmFadeRemaining <= 0) this.beginLanding();
      return;
    }

    this.updateLandingCamera(delta);
    this.arenaCamera?.update();
    this.updateSpotlightFade(delta);
    this.arenaStar?.update(delta);
    this.avatars?.update(delta, this.gameYear < this.transitBoost.until ? this.transitBoost.speed : 1);
    if (this.solarSystem) {
      const now = performance.now();
      const realDelta = Math.max(0, (now - this.lastClockTime) / 1000);
      this.lastClockTime = now;
      const practicing = this.tutorialRequested || this.tutorial;
      if (practicing) {
        this.tutorial?.update(delta);
        this.updateCannonVisuals(delta);
      } else this.advanceStrategicMap(realDelta);
      this.solarSystem.update(delta, practicing || this.outcome ? 0 : realDelta);
      this.harvestEffects?.update(delta);
      if (!this.outcome) {
        if (now >= this.nextCheckpointAt) this.checkpoint(now);
        this.updateApproach();
        if (!this.pendingCourse && this.manager.activeScene === this) this.updateCannonApproach();
        if (!practicing && !this.tutorial && !this.pendingCourse && this.manager.activeScene === this && this.computerEnabled
          && this.solarSystem.createdPlanetCount === this.systemData.planets.length) this.opponent.update(realDelta);
        if (!this.pendingCourse) this.updateInvasionIndicators(delta);
      }
    }
    if (this.phase === 'starReveal' && this.arenaStar.hasAppeared) {
      this.phase = 'console';
      this.startupConsole = new StartupConsole(this.manager.uiRoot, this.selectedRole, () => {
        this.phase = 'hudReveal';
        this.hud = new SystemHud(this.manager.uiRoot, this.systemData, () => {
          this.phase = 'systemReveal';
          this.createSolarSystem();
          this.manager.introMusic.playInitialization();
        }, this.settings);
      });
    }
    this.startupConsole?.update(delta);
  }

  beginLanding(surfaceTopOverride = null) {
    this.phase = 'landing';
    this.manager.uiRoot.replaceChildren();
    this.manager.uiRoot.classList.remove('is-confirmed');
    this.manager.uiRoot.inert = false;

    const finalDomino = this.dominoes[this.dominoes.length - 1];
    const surfaceTop = surfaceTopOverride ?? finalDomino.mesh.position.y - LANDING_SURFACE_GAP;
    this.landingSurfaceTop = surfaceTop;
    const surfacePosition = new THREE.Vector3(
      finalDomino.mesh.position.x,
      surfaceTop - LANDING_SURFACE_SIZE.y / 2,
      finalDomino.mesh.position.z
    );
    this.landingSurfaceGeometry = new THREE.BoxGeometry(
      LANDING_SURFACE_SIZE.x,
      LANDING_SURFACE_SIZE.y,
      LANDING_SURFACE_SIZE.z
    );
    this.landingSurfaceMaterial = new THREE.MeshPhysicalMaterial({
      color: '#d8e8f7',
      roughness: 0.08,
      metalness: 0,
      ior: 1.45,
      transmission: 0.82,
      thickness: LANDING_SURFACE_SIZE.y,
      clearcoat: 1,
      clearcoatRoughness: 0.04,
      envMap: this.skybox.environmentMap,
      envMapIntensity: 1.5
    });
    this.landingSurface = new THREE.Mesh(
      this.landingSurfaceGeometry,
      this.landingSurfaceMaterial
    );
    this.landingSurface.position.copy(surfacePosition);
    this.landingSurface.receiveShadow = true;
    this.landingSurface.castShadow = true;
    this.scene.add(this.landingSurface);

    this.world.createBoxBody({
      size: LANDING_SURFACE_SIZE,
      position: surfacePosition,
      rotation: new THREE.Quaternion(),
      dynamic: false,
      friction: 0.82
    });

    this.backdrop.cameraPositionLocked = true;
  }

  updateLandingCamera(delta) {
    if (this.arenaCamera) return;
    const finalDomino = this.dominoes[this.dominoes.length - 1];
    if (this.landingSurface && !this.cameraPullback) {
      this.dominoBounds.setFromObject(finalDomino.mesh);
      const panel = this.landingSurface.position;
      const reachedPanel = this.dominoBounds.min.y <= this.landingSurfaceTop + 0.03
        && this.dominoBounds.max.y >= this.landingSurfaceTop - 0.03
        && this.dominoBounds.max.x >= panel.x - LANDING_SURFACE_SIZE.x / 2
        && this.dominoBounds.min.x <= panel.x + LANDING_SURFACE_SIZE.x / 2
        && this.dominoBounds.max.z >= panel.z - LANDING_SURFACE_SIZE.z / 2
        && this.dominoBounds.min.z <= panel.z + LANDING_SURFACE_SIZE.z / 2;

      if (reachedPanel) {
        this.phase = 'starReveal';
        this.manager.gameAudio.playMusic('map', this.manager.introMusic.playImpact());
        this.arenaStar = new ArenaStar(this.scene, {
          x: this.landingSurface.position.x,
          z: this.landingSurface.position.z,
          surfaceTop: this.landingSurfaceTop,
          color: ROLES[this.selectedRole].starColor
        });
        const targetFocus = this.landingSurface.position.clone();
        targetFocus.y = this.landingSurfaceTop + 0.5;
        const targetPosition = targetFocus.clone().add(new THREE.Vector3(36, 51, 36));
        this.cameraPullback = {
          elapsed: 0,
          startFocus: this.cameraFocus.clone(),
          targetFocus,
          startPosition: this.camera.position.clone(),
          targetPosition,
          startFov: this.camera.fov
        };
        this.spotlightFade = {
          elapsed: 0,
          startIntensity: this.spotlight.intensity
        };
      }
    }

    if (!this.cameraPullback) return;
    this.cameraPullback.elapsed = Math.min(
      this.cameraPullback.elapsed + delta,
      CAMERA_PULLBACK_DURATION
    );
    const progress = this.cameraPullback.elapsed / CAMERA_PULLBACK_DURATION;
    const easedProgress = progress * progress * (3 - 2 * progress);
    this.cameraFocus.lerpVectors(
      this.cameraPullback.startFocus,
      this.cameraPullback.targetFocus,
      easedProgress
    );
    this.camera.position.lerpVectors(
      this.cameraPullback.startPosition,
      this.cameraPullback.targetPosition,
      easedProgress
    );
    this.camera.fov = THREE.MathUtils.lerp(
      this.cameraPullback.startFov,
      38,
      easedProgress
    );
    this.camera.lookAt(this.cameraFocus);
    this.camera.updateProjectionMatrix();
    if (progress >= 1) {
      this.arenaCamera = new ArenaCamera(
        this.camera,
        this.manager.renderer.domElement,
        this.cameraPullback.targetFocus,
        MAP_CAMERA_OPTIONS
      );
    }
  }

  updateSpotlightFade(delta) {
    if (!this.spotlightFade) return;
    this.spotlightFade.elapsed = Math.min(
      this.spotlightFade.elapsed + delta,
      SPOTLIGHT_FADE_DURATION
    );
    const progress = this.spotlightFade.elapsed / SPOTLIGHT_FADE_DURATION;
    const easedProgress = progress * progress * (3 - 2 * progress);
    this.spotlight.intensity = THREE.MathUtils.lerp(
      this.spotlightFade.startIntensity,
      0,
      easedProgress
    );
  }

  createSolarSystem() {
    this.lastClockTime = performance.now();
    this.hud.enablePause(() => this.togglePause());
    this.campaignSession.mount(this.scene, this.landingSurface.position, this.landingSurfaceTop, this.settings);
    this.opponent = new StrategicOpponent(this, this.planetName);
    this.harvestEffects = new EnergyHarvestEffects(this.scene);
    this.mapNotices = document.createElement('div');
    this.mapNotices.className = 'map-notices';
    this.manager.uiRoot.append(this.mapNotices);
    const countdowns = document.createElement('div');
    countdowns.className = 'map-countdowns';
    this.mapNotices.append(countdowns);
    this.cannonHud = new CannonHud(countdowns, (platform) => this.orderCannonAssault(platform));
    this.collapseHud = new PlanetCollapseHud(countdowns, this.planetName);
    this.invasionMarker = new InvasionMarker(this.scene, this.landingSurfaceTop);
    this.invasionHud = new InvasionHud(this.mapNotices);
    this.trackHud = new StrategicTrackHud(this.manager.uiRoot, {
      track: this.strategicTrack,
      touchInput: this.manager.touchInput,
      planetName: this.planetName,
      onCell: (cell) => {
        if (this.paused || this.selectedRole !== PLANET_OWNERS.PROTECT || this.tutorialRequested
          || (this.tutorial && cell !== this.tutorial.nextCell)) return;
        if (this.strategicTrack.edit(cell)) {
          this.tutorial?.placedDomino();
          this.refreshTrack();
        }
      },
      onTarget: (bonus, index) => {
        if (this.paused || this.selectedRole !== PLANET_OWNERS.PROTECT || this.tutorial || this.tutorialRequested) return;
        this.strategicTrack.target(bonus, index, this.economy.planets);
        this.refreshTrack();
      },
      onTip: () => {
        if (this.selectedRole === PLANET_OWNERS.PROTECT) this.tipTrack();
      },
      onRearm: () => {
        if (!this.paused && this.selectedRole === PLANET_OWNERS.PROTECT && !this.tutorial && this.strategicTrack.rearm()) this.refreshTrack();
      }
    });
    const { mobilePanels } = this.hud;
    mobilePanels.setPanel('track', this.trackHud.panel);
    mobilePanels.setPanel('log', this.startupConsole.consoleWindow);
    mobilePanels.onChange = () => {
      this.refreshSystemOverview();
      this.tutorial?.refresh();
    };
    this.refreshTrack();
    this.solarSystem = new SolarSystem(this.scene, {
      systemData: this.systemData,
      center: this.arenaStar.mesh.position,
      surfaceTop: this.landingSurfaceTop,
      arenaSize: LANDING_SURFACE_SIZE,
      onPlanetCreated: (count, planet) => {
        this.campaignSession.economy.addPlanet(planet);
        this.refreshSystemOverview();
        if (count === this.systemData.planets.length && !this.resumeCheckpoint) {
          this.startupConsole.log(`${this.systemData.system} mapped · ${count} ${count === 1 ? 'world' : 'worlds'} online.`);
          const guidance = this.selectedRole === PLANET_OWNERS.PROTECT
            ? 'Route dominoes through Claim to gain your first world.'
            : this.manager.touchInput ? 'Tap a world to move there. Touch and hold to stage an invasion.'
              : 'Right-click a world to stage an invasion.';
          this.startupConsole.log(guidance);
          if (this.tutorialRequested) {
            this.beginTutorial();
          } else if (this.computerEnabled && this.selectedRole === PLANET_OWNERS.DESTROY) this.planComputerTrack();
        }
        this.refreshTrack();
      }
    });
    this.addInputListeners();
    if (!this.developerMode) {
      window.addEventListener('pagehide', this.onPageHidden);
      document.addEventListener('visibilitychange', this.onVisibilityChange);
    }
  }

  checkpoint(now = performance.now()) {
    if (this.developerMode || this.outcome || this.tutorial || this.tutorialRequested || this.resumeCheckpoint
      || this.pendingCourse || (!this.arenaCamera && !this.courseMapCamera)
      || this.solarSystem?.createdPlanetCount !== this.systemData.planets.length) return;
    const state = captureProgress(this);
    const campaign = { systemData: this.systemData, settings: this.settings };
    if (writeCheckpoint({ id: this.campaignId, role: this.selectedRole, campaign, state }, this.replaceCheckpoint)) {
      this.replaceCheckpoint = false;
    }
    this.nextCheckpointAt = now + CHECKPOINT_INTERVAL_MS;
  }

  togglePause() {
    if (!this.solarSystem || this.outcome || this.courseTransition || this.manager.activeScene !== this) return;
    this.setPaused(!this.paused);
    this.checkpoint();
  }

  setPaused(paused) {
    this.paused = paused;
    if (paused) this.manager.gameAudio.setCannonCharge(null);
    this.lastClockTime = performance.now();
    this.hud.setPaused(paused);
    this.closePlanetMenu();
    this.refreshTrack();
    this.refreshSelectedPlanet();
    this.tutorial?.refresh();
    this.cannonHud.update(this.cannons.entries, this.selectedRole === PLANET_OWNERS.DESTROY, paused);
  }

  refreshTrack() {
    this.strategicTrack.removeUnavailableReserve(this.economy.planets);
    const tutorial = this.tutorial;
    this.trackHud?.update(tutorial?.trackYear ?? this.gameYear, this.economy.planets,
      this.selectedRole === PLANET_OWNERS.PROTECT && !this.tutorialRequested && (!tutorial || tutorial.trackEnabled),
      this.transitBoost.until, { paused: this.paused, ...(tutorial && { guide: tutorial.nextCell, secondsPerYear: 1 }) });
  }

  refreshSystemOverview() {
    this.hud.updateOverview(this.gameYear, this.economy, this.avatars.states);
    this.solarSystem?.syncStabilityHalos(this.economy.planets);
    this.collapseHud.update(this.economy.planets, this.economy.decayFraction);
  }

  tipTrack() {
    if (this.paused || this.tutorialRequested) return;
    if (this.tutorial) {
      this.tutorial.tip();
      return;
    }
    if (this.strategicTrack.tip(this.gameYear, this.economy.planets)) {
      const cost = this.strategicTrack.cost;
      this.startupConsole.log(`Track started · ${cost} ${cost === 1 ? 'domino' : 'dominoes'} committed.`, { channel: 'Track' });
      this.refreshTrack();
    }
  }

  configureOpponent(enabled) {
    this.avatars.stop(this.opponent.role);
    this.computerEnabled = enabled;
    this.opponent.reset();
    if (enabled && this.selectedRole === PLANET_OWNERS.DESTROY) this.planComputerTrack();
  }

  planComputerTrack() {
    const planets = this.economy.planets;
    const track = this.strategicTrack;
    if (track.phase === 'running') return;
    track.removeUnavailableReserve(planets);
    if (!track.sitesRenewed && track.canTip(planets)) {
      this.tipTrack();
      return;
    }
    const targets = new Map();
    const blocked = [];
    const sites = track.sites.filter((bonus) => {
      if (bonus.id === 'claim' && claimCandidates(planets).length === 0) {
        blocked.push(bonus.cell);
        return false;
      }
      if (!bonus.targeted) return true;
      const index = planets.findIndex(eligibleTrackPlanet);
      if (index < 0) {
        blocked.push(bonus.cell);
        return false;
      }
      targets.set(bonus.id, index);
      return true;
    });
    const preferred = affordableTrackRoute(sites, track.dominoes, blocked);
    const priority = sites.find(({ id }) => id === (planets.some(eligibleTrackPlanet) ? 'cannon' : 'claim'));
    const priorityRoute = priority && !preferred.includes(priority.cell)
      ? affordableTrackRoute([priority], track.dominoes, blocked) : [];
    const route = priorityRoute.length ? priorityRoute : preferred;
    if (!route.length) return;
    if (track.phase === 'complete') track.rearm();
    track.edit(TRACK_START);
    for (const cell of route) track.edit(cell);
    for (const bonus of track.bonuses.filter(({ targeted }) => targeted)) {
      track.target(bonus.id, targets.get(bonus.id), planets);
    }
    this.tipTrack();
  }

  applyTrackBonus({ bonus, year, planetIndex }) {
    if (bonus.id === 'cannon') {
      const target = this.avatars.groups.destroyer.getWorldPosition(this.cannonTarget);
      const platform = this.cannons.deploy(target);
      this.strategicTrack.outcomes.set(bonus.id, platform ? 'unlocked' : 'missed');
      this.startupConsole.log(platform ? `${platform.name} deployed · ${platform.remaining}s to intercept.`
        : 'Orbital cannon missed · all platform sites are occupied.', { channel: 'Cannon', notable: true });
      return;
    }
    if (bonus.id === 'claim') {
      const candidates = claimCandidates(this.economy.planets);
      this.strategicTrack.outcomes.set(bonus.id, candidates.length ? 'unlocked' : 'missed');
      if (candidates.length) {
        const index = candidates[Math.floor(Math.random() * candidates.length)];
        this.transferPlanet(index, PLANET_OWNERS.PROTECT);
      } else {
        this.startupConsole.log('Claim missed · Protect holds every surviving world.', { channel: 'Track' });
      }
      return;
    }
    const planet = this.economy.planets[planetIndex];
    const lockedOut = bonus.targeted && !eligibleTrackPlanet(planet);
    this.strategicTrack.outcomes.set(bonus.id, lockedOut ? 'missed' : 'unlocked');
    if (lockedOut) {
      this.startupConsole.log(`${bonus.name} missed · ${this.planetName(planetIndex)} no longer held by Protect.`,
        { channel: 'Track', notable: true });
    } else if (bonus.id === 'reserve') {
      planet.reserve += bonus.amount;
      this.startupConsole.log(`${this.planetName(planetIndex)} gained ${bonus.amount} reserve energy.`, { channel: 'Track' });
    } else if (bonus.id === 'renewal') {
      const restored = Math.min(planet.capacity - planet.inhabitants, Math.floor(planet.capacity * bonus.fraction));
      planet.inhabitants += restored;
      planet.stability = planet.inhabitants / planet.capacity * 100;
      this.startupConsole.log(`${this.planetName(planetIndex)} restored ${Math.floor(restored).toLocaleString()} inhabitants.`,
        { channel: 'Track' });
    } else if (bonus.id === 'fabrication') {
      const added = this.strategicTrack.addDominoes(bonus.amount);
      if (added) this.startupConsole.log(`Fabrication returned ${added} ${added === 1 ? 'domino' : 'dominoes'}.`, { channel: 'Track' });
    } else {
      this.transitBoost = { until: year + bonus.duration, speed: bonus.speed };
      this.startupConsole.log(`Protect movement boosted for ${bonus.duration} years.`, { channel: 'Track' });
    }
  }

  setSelectionRay(event) {
    const rect = this.manager.renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    this.selectionPointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1
    );
    this.selectionRaycaster.setFromCamera(this.selectionPointer, this.camera);
    return rect;
  }

  getPlanetHit() {
    const bodies = this.solarSystem.bodies;
    const meshes = bodies.filter((body) => body.created && !body.destroyed).map((body) => body.mesh);
    return this.selectionRaycaster.intersectObjects(meshes, false)[0];
  }

  getTouchPlanetIndex(rect, hit) {
    let closest = -1;
    let bestDistance = PLANET_TOUCH_RADIUS ** 2;
    for (const [index, body] of this.solarSystem.bodies.entries()) {
      if (!body.created || body.destroyed) continue;
      const { x, y, z } = body.mesh.getWorldPosition(this.projectedPlanet).project(this.camera);
      if (Math.abs(x) > 1 || Math.abs(y) > 1 || Math.abs(z) > 1) continue;
      const dx = (x - this.selectionPointer.x) * rect.width / 2;
      const dy = (y - this.selectionPointer.y) * rect.height / 2;
      const distance = dx ** 2 + dy ** 2;
      if (distance < bestDistance) {
        closest = index;
        bestDistance = distance;
      }
    }
    if (closest !== -1 || !hit) return closest;
    return this.solarSystem.bodies.findIndex((body) => body.mesh === hit.object);
  }

  selectPlanetAtPointer(event) {
    this.closePlanetMenu();
    if (!this.solarSystem || !this.setSelectionRay(event)) return;
    const planetHit = this.getPlanetHit();
    if (this.selectAvatarAtRay(planetHit?.distance)) return true;
    if (!planetHit) return;
    const index = this.solarSystem.bodies.findIndex((body) => body.mesh === planetHit.object);
    return this.focusPlanet(index);
  }

  selectAvatarAtRay(planetDistance = Infinity) {
    const avatarHits = Object.entries(this.avatars.groups).flatMap(([role, group]) =>
      this.selectionRaycaster.intersectObject(group, true).map((hit) => ({ role, distance: hit.distance }))
    ).sort((a, b) => a.distance - b.distance);
    const avatarHit = avatarHits[0];
    if (!avatarHit || avatarHit.distance >= planetDistance) return false;
    this.selectedPlanetIndex = null;
    this.solarSystem.selectPlanet(null, null);
    this.focusAvatar(avatarHit.role);
    this.tutorial?.selectAvatar(avatarHit.role);
    return true;
  }

  focusAvatar(role) {
    this.selectedAvatarRole = role;
    this.avatars.select(role);
    if (role && this.selectedPlanetIndex === null) this.showAvatar(role);
  }

  focusPlanet(index, keepOwnAvatar = false) {
    const planet = this.economy.planets[index];
    if (!planet || planet.destroyed) return false;
    this.selectedPlanetIndex = index;
    this.focusAvatar(keepOwnAvatar ? this.selectedRole : null);
    this.tutorial?.selectPlanet(index);
    this.refreshSelectedPlanet();
    return true;
  }

  tapArena(event) {
    this.closePlanetMenu();
    if (!this.solarSystem || this.outcome || this.courseTransition) return;
    const rect = this.setSelectionRay(event);
    if (!rect) return;
    const index = this.getTouchPlanetIndex(rect, this.getPlanetHit());
    if (index === -1) {
      this.selectAvatarAtRay();
      return;
    }
    if (!this.focusPlanet(index, true) || this.paused) return;
    this.cannonApproach = null;
    this.approach = { index, moveOnly: true };
    this.tutorial?.selectAvatar(this.selectedRole);
    this.tutorial?.moveAvatar();
    this.updateApproach();
  }

  onArenaContextMenu(event) {
    event.preventDefault();
    this.closePlanetMenu();
    if (this.paused || !this.solarSystem || this.outcome || this.courseTransition) return;
    const rect = this.setSelectionRay(event);
    if (!rect) return;
    const touch = event.pointerType === 'touch' || this.touch?.active;
    const hit = this.getPlanetHit();
    const cannonHit = this.selectedRole === PLANET_OWNERS.DESTROY ? this.cannons.hit(this.selectionRaycaster) : null;
    if (cannonHit && (!hit || cannonHit.distance < hit.distance)) {
      this.orderCannonAssault(cannonHit.platform);
      return;
    }
    const index = touch ? this.getTouchPlanetIndex(rect, hit)
      : this.solarSystem.bodies.findIndex((body) => body.mesh === hit?.object);
    if (index !== -1) {
      if (touch) this.focusPlanet(index, true);
      this.openPlanetMenu(index, event.clientX, event.clientY, touch);
      return;
    }
    if (touch || this.selectedAvatarRole !== this.selectedRole) return;
    this.approach = null;
    this.cannonApproach = null;
    this.arenaPlane.constant = -this.landingSurfaceTop;
    if (this.selectionRaycaster.ray.intersectPlane(this.arenaPlane, this.arenaHit)
      && this.avatars.moveTo(this.selectedRole, this.arenaHit, LANDING_SURFACE_SIZE)) {
      this.tutorial?.moveAvatar();
    }
  }

  openPlanetMenu(index, x, y, touch = false) {
    const body = this.solarSystem.bodies[index];
    const protecting = this.selectedRole === PLANET_OWNERS.PROTECT;
    if (!body || body.destroyed || !body.created || this.tutorialRequested
      || (this.tutorial && !this.tutorial.allowsCourse(index, protecting))) return;
    const menu = document.createElement('div');
    menu.className = 'cosmos-context-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', `${this.planetName(index)} actions`);
    const action = document.createElement('button');
    action.type = 'button';
    action.setAttribute('role', 'menuitem');
    action.textContent = this.selectedRole === 'destroyer' ? 'Invade' : 'Fortify';
    const owner = this.economy.planets[index].owner;
    if (this.selectedRole === PLANET_OWNERS.PROTECT && owner !== PLANET_OWNERS.PROTECT) {
      action.disabled = true;
      action.textContent = owner === PLANET_OWNERS.NEUTRAL ? 'Claim via the domino track' : 'Fortify · Protect territory only';
    } else if (this.selectedRole === PLANET_OWNERS.DESTROY && owner === PLANET_OWNERS.DESTROY) {
      action.disabled = true;
      action.textContent = 'Under Destroy control';
    }
    action.addEventListener('click', () => {
      if (!body.destroyed) {
        this.cannonApproach = null;
        this.approach = { index };
      }
      this.closePlanetMenu();
    });
    action.hidden = Boolean(this.tutorial && protecting);
    menu.append(action);
    let defaultAction = action;
    if (this.selectedRole === PLANET_OWNERS.PROTECT && owner === PLANET_OWNERS.PROTECT) {
      const defend = document.createElement('button');
      defend.type = 'button';
      defend.setAttribute('role', 'menuitem');
      defend.textContent = 'Defend';
      defend.addEventListener('click', () => {
        if (!body.destroyed) {
          this.approach = { index, defending: true };
        }
        this.closePlanetMenu();
      });
      menu.append(defend);
      if (action.hidden) defaultAction = defend;
    }
    if (!touch) {
      const move = document.createElement('button');
      move.type = 'button';
      move.setAttribute('role', 'menuitem');
      move.textContent = 'Move near';
      move.addEventListener('click', () => {
        this.approach = null;
        this.cannonApproach = null;
        if (!body.destroyed) this.moveNearPlanet(body);
        this.closePlanetMenu();
      });
      menu.append(move);
      if (defaultAction.disabled) defaultAction = move;
    }
    this.manager.uiRoot.appendChild(menu);
    this.planetMenu = menu;
    const width = menu.offsetWidth;
    const height = menu.offsetHeight;
    menu.style.left = `${Math.max(0, Math.min(x, window.innerWidth - width))}px`;
    menu.style.top = `${Math.max(0, Math.min(y, window.innerHeight - height))}px`;
    if (defaultAction.disabled) menu.tabIndex = -1;
    (defaultAction.disabled ? menu : defaultAction).focus();
  }

  updateApproach() {
    const approach = this.approach;
    if (!approach) return;
    const { index, defending, moveOnly } = approach;
    const body = this.solarSystem.bodies[index];
    if (!body || body.destroyed) {
      this.approach = null;
      this.avatars.stop(this.selectedRole);
      return;
    }
    const planetPosition = body.mesh.getWorldPosition(new THREE.Vector3());
    const avatarPosition = this.avatars.groups[this.selectedRole].getWorldPosition(new THREE.Vector3());
    const distance = Math.hypot(planetPosition.x - avatarPosition.x, planetPosition.z - avatarPosition.z);
    if (distance <= body.radius + 1.5) {
      this.approach = null;
      this.avatars.stop(this.selectedRole);
      if (moveOnly) this.tutorial?.finishMovement();
      else this.openPlanetGrid(index, defending);
      return;
    }
    this.moveNearPlanet(body);
  }

  openPlanetGrid(index, defending = false, { computerRaid = false } = {}) {
    const planet = this.economy.planets[index];
    const protecting = this.selectedRole === PLANET_OWNERS.PROTECT;
    const tutorial = this.tutorial;
    if (this.paused || this.outcome || this.courseTransition || !planet || planet.destroyed || planet.owner === PLANET_OWNERS.DESTROY
      || (defending && !protecting) || this.tutorialRequested || (tutorial && !tutorial.allowsCourse(index, defending))) return;
    if (protecting && planet.owner !== PLANET_OWNERS.PROTECT && !(defending && computerRaid)) return;
    const body = this.solarSystem.bodies[index];
    this.queueCourse(body.mesh, body.radius, {
      planet: body.mesh,
      biome: this.systemData.planets[index].type,
      planetName: this.planetName(index),
      role: this.selectedRole,
      economy: this.economy,
      defenses: planet.defenses,
      groundDefensesOnly: protecting,
      defending,
      tutorial,
      autoDefend: computerRaid || Boolean(tutorial && defending),
      runSeconds: computerRaid || tutorial ? COMPUTER_RAID_SECONDS : undefined,
      computerBumper: this.settings.enemyAi && !protecting && planet.owner === PLANET_OWNERS.PROTECT,
      planetOwner: planet.owner,
      onStrategicTick: protecting && !defending ? (delta, elapsed) => this.tickCannonsWhileFortifying(delta, elapsed) : null,
      onCapture: (owner) => {
        if (tutorial) return;
        this.transferPlanet(index, owner);
        this.selectedPlanetIndex = index;
        this.focusAvatar(this.manager.touchInput ? this.selectedRole : null);
      }
    });
  }

  orderCannonAssault(platform) {
    if (this.paused || this.outcome || this.selectedRole !== PLANET_OWNERS.DESTROY || platform.status !== 'armed'
      || (this.tutorial && !this.tutorial.allowsCannon(platform))) return;
    this.closePlanetMenu();
    this.approach = null;
    this.cannonApproach = platform;
    this.moveNear(platform.model, platform.radius, PLANET_OWNERS.DESTROY);
  }

  updateCannonApproach() {
    const platform = this.cannonApproach;
    if (!platform) return;
    if (platform.status !== 'armed') {
      this.cannonApproach = null;
      this.avatars.stop(PLANET_OWNERS.DESTROY);
      return;
    }
    const avatar = this.avatars.groups.destroyer.getWorldPosition(this.cannonTarget);
    const distance = Math.hypot(platform.model.position.x - avatar.x, platform.model.position.z - avatar.z);
    if (distance > platform.radius + 1.5) {
      this.moveNear(platform.model, platform.radius, PLANET_OWNERS.DESTROY);
      return;
    }
    this.cannonApproach = null;
    this.avatars.stop(PLANET_OWNERS.DESTROY);
    this.openCannonCourse(platform, false);
  }

  openCannonCourse(platform, defending) {
    const tutorial = this.tutorial;
    if (this.paused || this.outcome || this.courseTransition || platform.status !== 'armed'
      || (tutorial && !tutorial.allowsCannon(platform))) return;
    this.queueCourse(platform.model, platform.radius, {
      planetName: platform.name,
      biome: platform.biome,
      role: this.selectedRole,
      economy: this.economy,
      defenses: [],
      defending,
      computerBumper: this.settings.enemyAi && !defending && !tutorial,
      platform,
      tutorial,
      runSeconds: CANNON_INVASION_SECONDS,
      onCapture: () => {
        if (!this.cannons.capture(platform)) return;
        if (tutorial) tutorial.cannonCaptured();
        else this.startupConsole.log(`${platform.name} captured and disarmed.`, { channel: 'Cannon', notable: true });
      }
    });
  }

  queueCourse(subject, radius, options) {
    if (this.arenaCamera) this.courseMapCamera = { angle: this.arenaCamera.angle, fov: this.camera.fov };
    this.checkpoint();
    this.hud.mobilePanels.open(null);
    this.closePlanetMenu();
    this.courseTransition = new InvasionTransition(this.manager.uiRoot, this.camera, subject, radius);
    this.pendingCourse = new PlanetGridScene({
      ...options, manager: this.manager, skybox: this.skybox, arrival: this.courseTransition,
      difficulty: options.tutorial ? undefined : this.settings.difficulty,
      onResolved: () => this.checkpoint(),
      onFailedInvasion: (title, detail) => {
        if (options.tutorial) return;
        this.invasionHud.reportResult(options.planetName, title, detail);
        this.startupConsole.log(`${title} · ${options.planetName}.`, { channel: 'Raid', notable: true });
      }
    });
    if (options.defending || this.selectedRole === PLANET_OWNERS.DESTROY) {
      this.transitionRaid = { mesh: subject, radius, lift: options.platform ? 0.85 : 0,
        title: 'Entering invasion arena', detail: options.planetName };
      if (!options.tutorial) this.startupConsole.log(options.platform ? `Interception staged at ${options.planetName}.`
        : `Invasion staged at ${options.planetName}.`, { channel: 'Raid' });
    }
    this.updateInvasionIndicators(0, this.transitionRaid);
  }

  updateCourseEntry(delta) {
    const arrived = this.courseTransition.approachMapTarget(delta);
    this.updateInvasionIndicators(delta, this.transitionRaid);
    if (!arrived) return;
    const course = this.pendingCourse;
    this.pendingCourse = null;
    this.manager.pushScene(course);
  }

  invasionOnMap() {
    const incoming = this.selectedRole === PLANET_OWNERS.PROTECT;
    if (incoming && !this.computerEnabled) return null;
    const platform = incoming ? this.opponent.cannonOrder : this.cannonApproach;
    if (platform?.status === 'armed') {
      return { mesh: platform.model, radius: platform.radius, lift: 0.85,
        title: incoming ? 'Incoming cannon raid' : 'Intercepting cannon', detail: platform.name };
    }
    const invasion = this.approach?.moveOnly ? null : this.approach;
    const index = incoming ? this.opponent.planetOrder : invasion?.index;
    if (!Number.isInteger(index)) return null;
    const body = this.solarSystem.bodies[index];
    if (!body?.created || body.destroyed) return null;
    return { mesh: body.mesh, radius: body.radius, lift: 0,
      title: incoming ? 'Incoming invasion' : 'Invasion underway', detail: this.planetName(index) };
  }

  updateInvasionIndicators(delta, raid = this.invasionOnMap()) {
    this.invasionMarker.update(delta, this.camera, this.avatars.groups.destroyer, raid ?? this.tutorial?.mapMarker());
    this.invasionHud.update(delta, raid);
  }

  updateCannonVisuals(delta) {
    this.stepCannonFlight(delta);
    this.refreshCannonHud();
  }

  stepCannonFlight(delta) {
    const audio = this.manager.gameAudio;
    const target = this.avatars.groups.destroyer.getWorldPosition(this.cannonTarget);
    target.y += 0.88;
    this.cannons.update(delta, target, this.outcome ? null : (platform) => {
      if (this.outcome) return;
      audio.play('impact');
      if (this.tutorial?.cannonHit(platform)) return;
      const health = this.damageAvatar(PLANET_OWNERS.DESTROY);
      this.startupConsole.log(`${platform.name} hit Destroy · ${health}/${this.avatars.states.destroyer.maxHealth} health left.`,
        { channel: 'Cannon', notable: true });
      this.checkOutcome();
    }, () => audio.play('cannon'));
  }

  refreshCannonHud() {
    this.manager.gameAudio.setCannonCharge(this.outcome ? null : this.cannons.chargeProgress);
    if (!this.outcome) this.cannonHud.update(this.cannons.entries, this.selectedRole === PLANET_OWNERS.DESTROY);
  }

  advanceCannonClock(delta) {
    this.cannons.advanceClock(delta, (platform) => {
      if (!this.tutorial?.isPracticeCannon(platform)) {
        this.startupConsole.log(`${platform.name} firing · interception window closed.`, { channel: 'Cannon', notable: true });
      }
    });
    const pending = this.cannons.entries.filter(({ status }) => status === 'queued' || status === 'firing').length;
    return pending >= this.avatars.states.destroyer.health;
  }

  tickCannonsWhileFortifying(delta, elapsed) {
    if (this.advanceCannonClock(elapsed)) return true;
    this.updateCannonVisuals(delta);
    return false;
  }

  damageAvatar(role) {
    const health = this.avatars.damage(role);
    this.refreshSystemOverview();
    if (this.selectedAvatarRole === role && this.selectedPlanetIndex === null) this.showAvatar(role);
    return health;
  }

  showAvatar(role) {
    const { health, maxHealth } = this.avatars.states[role];
    this.hud.showAvatar(role, health, this.selectedRole === role, maxHealth, this.touch?.active);
  }

  checkOutcome() {
    if (this.outcome) return true;
    const { creator, destroyer } = this.avatars.states;
    const allDestroyed = this.economy.planets.length === this.systemData.planets.length
      && this.economy.planets.every((planet) => planet.destroyed);
    if (allDestroyed) this.finishGame(PLANET_OWNERS.DESTROY, 'planets');
    else if (!creator.health) this.finishGame(PLANET_OWNERS.DESTROY, 'avatar');
    else if (!destroyer.health) this.finishGame(PLANET_OWNERS.PROTECT, 'avatar');
    return Boolean(this.outcome);
  }

  finishGame(winner, reason) {
    this.manager.gameAudio.stopMusic();
    this.manager.gameAudio.setCannonCharge(null);
    if (!this.developerMode) clearCheckpoint(this.campaignId);
    this.approach = null;
    this.cannonApproach = null;
    this.closePlanetMenu();
    this.removeInputListeners();
    this.arenaCamera?.dispose();
    this.arenaCamera = null;
    for (const role of Object.keys(this.avatars.states)) this.avatars.stop(role);
    this.avatars.select(null);
    this.solarSystem.selectPlanet(null, null);
    for (const element of this.manager.uiRoot.children) element.inert = true;
    this.cannonHud.dispose();
    this.collapseHud.dispose();
    this.invasionHud.dispose();
    this.invasionMarker.update(0, this.camera, this.avatars.groups.destroyer, null);

    const defeated = winner === PLANET_OWNERS.DESTROY ? PLANET_OWNERS.PROTECT : PLANET_OWNERS.DESTROY;
    const death = this.avatars.states[defeated].death;
    const outcome = { winner, reason, age: 0, delay: death ? AVATAR_DEATH_SECONDS : 1.65 };
    if (death) {
      const focus = this.avatars.groups[defeated].getWorldPosition(new THREE.Vector3());
      focus.y += 1.1;
      const from = this.camera.position.clone();
      const to = from.clone().sub(focus).setY(0).normalize().multiplyScalar(8.5).add(focus);
      to.y += 6;
      const rotation = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(to, focus, this.camera.up));
      outcome.camera = { from, to, rotation, initialRotation: this.camera.quaternion.clone() };
    }
    this.outcome = outcome;
    this.manager.gameAudio.play(winner === this.selectedRole ? 'victory' : 'defeat');
  }

  updateOutcome(delta) {
    const outcome = this.outcome;
    outcome.age += delta;
    if (outcome.camera) {
      const { from, to, rotation, initialRotation } = outcome.camera;
      const progress = THREE.MathUtils.smoothstep(outcome.age, 0, 1.28);
      this.camera.position.lerpVectors(from, to, progress);
      this.camera.quaternion.slerpQuaternions(initialRotation, rotation, progress);
    }
    if (outcome.age >= outcome.delay && !outcome.screen) {
      outcome.screen = showOutcome(this.manager.uiRoot, outcome.winner, this.selectedRole, outcome.reason, this.systemData.system);
    }
  }

  transferPlanet(index, owner) {
    if (this.economy.planets[index].owner === owner) return;
    this.economy.setOwner(index, owner);
    this.solarSystem.setPlanetOwner(index, owner);
    this.refreshSystemOverview();
    if (!this.tutorial) this.startupConsole.log(`${PLANET_OWNER_NAMES[owner]} gained control of ${this.planetName(index)}.`,
      { channel: 'Control', notable: true });
    if (this.selectedPlanetIndex === index) this.refreshSelectedPlanet();
    this.refreshTrack();
  }

  suspend() {
    this.manager.gameAudio.setCannonCharge(null);
    if (this.developerRoleButton) this.developerRoleButton.hidden = true;
    if (this.developerOpponentButton) this.developerOpponentButton.hidden = true;
    this.arenaCamera?.dispose();
    this.arenaCamera = null;
    this.removeInputListeners();
    this.closePlanetMenu();
  }

  resume() {
    this.manager.gameAudio.playMusic('map');
    if (this.developerRoleButton) this.developerRoleButton.hidden = false;
    if (this.developerOpponentButton) this.developerOpponentButton.hidden = false;
    this.courseTransition?.restoreMap();
    this.courseTransition = null;
    this.transitionRaid = null;
    this.arenaCamera = new ArenaCamera(
      this.camera, this.manager.renderer.domElement, this.cameraPullback.targetFocus, MAP_CAMERA_OPTIONS
    );
    this.addInputListeners();
    this.lastClockTime = performance.now();
    this.refreshSystemOverview();
    this.refreshTrack();
    this.updateInvasionIndicators(0);
    if (this.selectedPlanetIndex !== null) this.refreshSelectedPlanet();
    this.checkpoint();
  }

  addInputListeners() {
    const canvas = this.manager.renderer.domElement;
    this.touch = new TouchSurface(canvas, {
      camera: this.arenaCamera, active: this.manager.touchInput, onMode: (enabled) => this.setTouchInput(enabled),
      onTap: (event) => this.tapArena(event), onHold: (event) => this.onArenaContextMenu(event)
    });
    this.setTouchInput(this.touch.active);
    canvas.addEventListener('click', this.handlePlanetClick);
    canvas.addEventListener('contextmenu', this.handleArenaContextMenu);
    document.addEventListener('pointerdown', this.handleOutsideMenu);
    document.addEventListener('keydown', this.handleMenuKey);
  }

  removeInputListeners() {
    this.touch?.dispose();
    this.touch = null;
    this.manager.renderer.domElement.removeEventListener('click', this.handlePlanetClick);
    this.manager.renderer.domElement.removeEventListener('contextmenu', this.handleArenaContextMenu);
    document.removeEventListener('pointerdown', this.handleOutsideMenu);
    document.removeEventListener('keydown', this.handleMenuKey);
  }

  setTouchInput(enabled) {
    this.manager.touchInput = enabled;
    this.hud.setTouchInput(enabled);
    if (enabled) {
      this.focusAvatar(this.selectedRole);
      this.tutorial?.selectAvatar(this.selectedRole);
    } else if (this.selectedPlanetIndex !== null) {
      this.focusAvatar(null);
    } else if (this.selectedAvatarRole) {
      this.showAvatar(this.selectedAvatarRole);
    }
    this.tutorial?.refresh();
  }

  moveNearPlanet(body) {
    this.moveNear(body.mesh, body.radius, this.selectedRole);
  }

  moveNear(mesh, radius, role, mark = true) {
    const target = mesh.getWorldPosition(new THREE.Vector3());
    const avatar = this.avatars.groups[role].getWorldPosition(new THREE.Vector3());
    const direction = avatar.sub(target);
    direction.y = 0;
    if (direction.lengthSq() < 0.0001) direction.set(1, 0, 0);
    direction.normalize().multiplyScalar(radius + 1.2);
    target.add(direction);
    target.x = THREE.MathUtils.clamp(target.x, this.landingSurface.position.x - LANDING_SURFACE_SIZE.x / 2 + 1,
      this.landingSurface.position.x + LANDING_SURFACE_SIZE.x / 2 - 1);
    target.z = THREE.MathUtils.clamp(target.z, this.landingSurface.position.z - LANDING_SURFACE_SIZE.z / 2 + 1,
      this.landingSurface.position.z + LANDING_SURFACE_SIZE.z / 2 - 1);
    target.y = this.landingSurfaceTop;
    this.avatars.moveTo(role, target, LANDING_SURFACE_SIZE, mark);
  }

  closePlanetMenu() {
    this.planetMenu?.remove();
    this.planetMenu = null;
  }

  refreshSelectedPlanet() {
    if (this.selectedPlanetIndex === null) return;
    const index = this.selectedPlanetIndex;
    const planet = this.economy.planets[index];
    if (!planet || planet.destroyed) {
      this.selectedPlanetIndex = null;
      this.hud.clearPlanet();
      if (this.selectedAvatarRole) this.showAvatar(this.selectedAvatarRole);
      return;
    }
    this.solarSystem.selectPlanet(index, planet.owner);
    let channel = null;
    if (this.selectedRole === PLANET_OWNERS.PROTECT && planet.owner === PLANET_OWNERS.PROTECT) {
      const quote = this.economy.stabilityChannelQuote(index);
      channel = { quote, affordable: quote && this.economy.spendableBalance >= quote.cost,
        available: !this.paused && (!this.tutorial || this.tutorial.allowsChannel(index)), onActivate: () => this.channelStability(index) };
    }
    this.hud.showPlanet(this.planetName(index), this.systemData.planets[index], planet, channel, this.economy.decayFraction);
  }

  channelStability(index) {
    if (this.paused || this.outcome || this.courseTransition || (this.tutorial && !this.tutorial.allowsChannel(index))) return;
    const restored = this.economy.channelStability(index);
    if (!restored) return;
    this.harvestEffects.play([{ index, owner: PLANET_OWNERS.PROTECT, amount: restored.cost }],
      this.solarSystem.bodies, this.avatars.groups, { towardPlanet: true });
    if (this.tutorial) this.tutorial.restored();
    else this.startupConsole.log(`${this.planetName(index)} restored · +${Number(restored.points.toFixed(1))} stability.`,
      { channel: 'Protect' });
    this.refreshSystemOverview();
    this.refreshSelectedPlanet();
  }

  beginTutorial() {
    const planets = this.solarSystem.bodies.map(({ data }) => data);
    this.practiceSession = new ArenaSession({ role: this.selectedRole, year: this.gameYear, planets });
    this.practiceSession.mount(this.scene, this.landingSurface.position, this.landingSurfaceTop, this.settings);
    this.practiceSession.avatars.update(2);
    this.campaignSession.root.visible = false;
    this.tutorialRequested = false;
    this.tutorial = new GameTutorial(this, this.practiceSession, this.planetName);
    this.trackHud.setTrack(this.strategicTrack);
    this.solarSystem.syncPlanetOwnership(this.economy.planets);
    this.selectedPlanetIndex = null;
    this.solarSystem.selectPlanet(null, null);
    this.hud.clearPlanet();
    this.focusAvatar(this.touch?.active ? this.selectedRole : null);
    this.refreshSystemOverview();
  }

  finishTutorial() {
    const tutorial = this.tutorial;
    if (this.paused || !tutorial) return;
    if (this.manager.activeScene?.tutorial === tutorial && this.manager.activeScene !== this) this.manager.popScene();
    this.pendingCourse = null;
    this.courseTransition?.restoreMap();
    this.courseTransition = null;
    this.transitionRaid = null;
    this.approach = null;
    this.cannonApproach = null;
    this.closePlanetMenu();
    this.tutorial = null;
    tutorial.dispose();
    this.practiceSession.dispose();
    this.practiceSession = null;
    this.campaignSession.root.visible = true;
    this.trackHud.setTrack(this.strategicTrack);
    this.solarSystem.syncPlanetOwnership(this.economy.planets);
    this.updateCannonVisuals(0);
    this.selectedPlanetIndex = null;
    this.solarSystem.selectPlanet(null, null);
    this.hud.clearPlanet();
    this.focusAvatar(this.touch?.active ? this.selectedRole : null);
    this.lastClockTime = performance.now();
    this.refreshSystemOverview();
    this.refreshTrack();
    this.updateInvasionIndicators(0);
    if (this.computerEnabled && this.selectedRole === PLANET_OWNERS.DESTROY) this.planComputerTrack();
    this.checkpoint();
  }

  handlePopulationEvents(events) {
    for (const event of events) {
      const name = this.planetName(event.index);
      if (event.type === 'destroyed') {
        this.closePlanetMenu();
        this.solarSystem.destroyPlanet(event.index, () => this.manager.gameAudio.play('collapse'));
        const role = PLANET_OWNERS.PROTECT;
        const previousHealth = this.avatars.states[role].health;
        const health = this.damageAvatar(role);
        const damage = health < previousHealth ? ` Protect ${health}/${this.avatars.states[role].maxHealth} HP.` : '';
        this.startupConsole.log(`${name} destroyed.${damage}`, { channel: 'Alert', notable: true });
      } else if (!this.economy.planets[event.index].destroyed) {
        this.startupConsole.log(`${name} reached critical stability.`, { channel: 'Alert', notable: true });
      }
    }
  }

  advanceStrategicMap(realDelta) {
    const { strategicTrack: track, economy, cannons } = this;
    const previouslyFallen = track.fallen;
    const previousStock = track.dominoes;
    let collapsed = false;
    let selectedPlanetChanged = false;
    const { harvest, harvestCount, payouts } = advanceStrategicTime({
      year: this.gameYear, seconds: realDelta, economy, track, cannons
    }, {
      onYear: (year) => { this.gameYear = year; },
      onPopulation: (events) => {
        this.handlePopulationEvents(events);
        selectedPlanetChanged ||= events.some(({ index }) => index === this.selectedPlanetIndex);
        const destroyed = events.some(({ type }) => type === 'destroyed');
        collapsed ||= destroyed;
        return destroyed && this.checkOutcome();
      },
      onCannons: (seconds) => {
        this.advanceCannonClock(seconds);
        this.stepCannonFlight(seconds);
        return Boolean(this.outcome);
      },
      onBonus: (fall) => {
        this.applyTrackBonus(fall);
        selectedPlanetChanged ||= fall.planetIndex === this.selectedPlanetIndex;
      }
    });
    if (this.outcome) return;
    this.refreshCannonHud();
    if (harvest) this.harvestEffects?.play(harvest, this.solarSystem.bodies, this.avatars.groups);
    const summary = Object.entries(payouts)
      .map(([role, amount]) => [role, Math.floor(amount + 1e-8)])
      .filter(([, amount]) => amount > 0)
      .map(([role, amount]) => `${PLANET_OWNER_NAMES[role]} +${amount.toLocaleString()}`);
    if (summary.length) {
      const year = Math.floor(this.gameYear + 1e-9);
      this.startupConsole.log(`${harvestCount > 1 ? 'Through year' : 'Year'} ${year} · ${summary.join(' · ')} energy`, { channel: 'Harvest' });
    }
    this.refreshSystemOverview();
    this.selectionDisplayElapsed += realDelta;
    if (selectedPlanetChanged || this.selectionDisplayElapsed >= 0.25) {
      this.selectionDisplayElapsed = 0;
      this.refreshSelectedPlanet();
    }
    if (this.checkOutcome()) return;
    const renewed = track.renewSites(this.economy.planets);
    if (renewed) this.startupConsole.log('New bonus sites are available.', { channel: 'Track' });
    const trackChanged = previouslyFallen !== track.fallen || previousStock !== track.dominoes || renewed;
    if (trackChanged && (track.sitesRenewed || (track.phase === 'complete' && track.dominoes >= track.cost))
      && this.computerEnabled && this.selectedRole === PLANET_OWNERS.DESTROY) {
      this.planComputerTrack();
    }
    if (trackChanged || collapsed) {
      this.refreshTrack();
    } else {
      this.trackHud?.updateClock(this.gameYear, this.transitBoost.until);
    }
  }

  resize(width, height) {
    this.backdrop.resize(width, height);
  }

  renderOverlay(renderer) {
    const panels = this.hud?.mobilePanels;
    if (!this.outcome?.screen && (!panels?.enabled || panels.isOpen('track'))) {
      this.trackHud?.render(renderer, this.tutorial?.trackYear ?? this.gameYear);
    }
  }

  dispose({ preserveScene, preservePhysics }) {
    if (this.cannons) this.manager.gameAudio.setCannonCharge(null);
    window.removeEventListener('pagehide', this.onPageHidden);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.courseTransition?.restoreMap();
    this.arenaCamera?.dispose();
    this.removeInputListeners();
    this.closePlanetMenu();
    if (!preservePhysics) this.world.dispose();
    if (!preserveScene) {
      if (this.landingSurface) {
        this.scene.remove(this.landingSurface);
        this.landingSurfaceGeometry.dispose();
        this.landingSurfaceMaterial.dispose();
      }
      this.solarSystem?.dispose();
      this.practiceSession?.dispose();
      this.campaignSession.dispose();
      this.cannonHud?.dispose();
      this.collapseHud?.dispose();
      this.invasionHud?.dispose();
      this.invasionMarker?.dispose();
      this.arenaStar?.dispose();
      this.startupConsole?.dispose();
      this.hud?.dispose();
      this.trackHud?.dispose();
      this.harvestEffects?.dispose();
      this.tutorial?.dispose();
      this.developerPanel?.remove();
      this.disposeVisuals();
      this.manager.uiRoot.replaceChildren();
    }
  }
}
