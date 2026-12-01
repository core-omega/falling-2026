import * as THREE from 'three';
import { ArenaCamera } from '../environment/arena-camera.js';
import { PlanetGrid } from '../environment/planet-grid.js';
import { CourseAimGuide } from '../environment/course-aim-guide.js';
import { PlacementPreview, TrackPlacementPreview } from '../environment/placement-preview.js';
import { COURSE_STEP_SECONDS, Encounter, MAX_SHOTS, RUN_SECONDS, SHOT_SPEED, TOOL_COSTS } from '../game/encounter.js';
import { applyCourseField, applyCourseZones, battlefieldFor, sampleCourseField, windAt } from '../game/battlefields.js';
import { PLANET_OWNERS } from '../game/energy.js';
import { REAL_SECONDS_PER_GAME_YEAR } from '../game/time.js';
import { canBuildFortification, COURSE_HALF_LENGTH, firstRailHit, FORTIFICATIONS,
  inArena, SHOT_HEIGHT, SHOT_MUZZLE_OFFSET, SHOT_RADIUS, TARGET, TRACK_HEIGHT } from '../game/arena-layout.js';
import { draftTrack, hasEmitter, TRACK_TYPES, trackEnds, trackSuffix, trackWorldPoints } from '../game/track-shape.js';
import { createCourseInterface } from '../ui/course-interface.js';
import { TouchSurface } from '../ui/touch-surface.js';
import { TouchCombat } from '../ui/touch-combat.js';
import { COMPACT_VIEWPORT } from '../ui/mobile-map-panels.js';

const MOVEMENT_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD']);
const GUIDE_SEGMENTS = 40;
const GUIDE_STEPS_PER_POINT = 6;
const CAPTURE_DISPLAY_SECONDS = 3;
const AI_FIRE_COUNTDOWN_SECONDS = 5;

export class PlanetGridScene {
  constructor({ manager, skybox, planet, planetName, biome, role, economy, defenses, groundDefensesOnly = false,
    planetOwner = PLANET_OWNERS.PROTECT, defending = false, computerBumper = false, platform = null,
    autoDefend = false, difficulty, runSeconds = RUN_SECONDS, arrival = null, tutorial = null, onStrategicTick, onCapture, onFailedInvasion,
    onResolved }) {
    this.manager = manager;
    this.skybox = skybox;
    this.sourcePlanet = planet;
    this.planetName = planetName;
    this.planetOwner = planetOwner;
    this.tutorial = tutorial;
    this.battlefield = tutorial?.battlefield ?? battlefieldFor(biome);
    this.role = role;
    this.defending = defending;
    this.computerBumper = computerBumper;
    this.difficulty = difficulty;
    this.platform = platform;
    this.autoDefend = defending && (autoDefend || platform !== null);
    this.preparationRemaining = null;
    this.runSeconds = runSeconds;
    this.arrival = arrival;
    this.onStrategicTick = onStrategicTick;
    this.fortify = role === 'creator' && !defending;
    this.economy = economy;
    this.defenses = defenses;
    this.groundDefensesOnly = groundDefensesOnly;
    this.onCapture = onCapture;
    this.onFailedInvasion = onFailedInvasion;
    this.onResolved = onResolved;
    this.captureElapsed = null;
    this.firingAlertRemaining = null;
    this.selectedTool = groundDefensesOnly ? 'wall' : 'track';
    this.placementAngle = 0;
    this.wallWidth = FORTIFICATIONS.wall.width;
    this.movingItem = null;
    this.trackStrokes = [];
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.hit = new THREE.Vector3();
    this.movementKeys = new Set();
    this.cameraForward = new THREE.Vector3();
    this.movement = new THREE.Vector3();
    this.inspectorAnchor = new THREE.Vector3();
    this.handleCanvasClick = this.placeAtPointer.bind(this);
    this.handlePointerMove = (event) => {
      if (event.pointerType === 'touch') return;
      this.pointerClient = { x: event.clientX, y: event.clientY };
      this.updatePointer();
    };
    this.handlePointerLeave = () => {
      this.pointerClient = null;
      this.updatePointer();
    };
    this.handleContextMenu = (event) => {
      event.preventDefault();
      if (this.closeMenu()) return;
      if (this.fortify && this.encounter.phase === 'planning' && !this.movingItem && !this.routeStart && !this.routeTail
        && this.setPointerRay(event.clientX, event.clientY) && this.selectStructure()) return;
      this.cancelSelection();
    };
    this.handleKeyDown = (event) => {
      if (this.arrival) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('input:not([type="range"]), textarea, select, [contenteditable="true"]')) return;
      const building = this.fortify && this.encounter.phase === 'planning';
      if (building && (event.ctrlKey || event.metaKey) && event.code === 'KeyZ'
        && !event.altKey && !event.shiftKey && !event.repeat) {
        event.preventDefault();
        this.undo();
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (this.encounter?.isLive && MOVEMENT_KEYS.has(event.code)) {
        event.preventDefault();
        this.movementKeys.add(event.code);
        return;
      }
      if (event.repeat) return;
      if (this.encounter.isLive && !this.defending && event.code === 'KeyR') {
        event.preventDefault();
        this.reload();
        return;
      }
      if (this.encounter.isLive && !this.defending && event.code === 'Space') {
        event.preventDefault();
        this.jumpShot();
        return;
      }
      if (event.key === 'Escape') {
        if (this.closeMenu(true)) return;
        if (this.encounter.phase === 'rehearsal') this.encounter.stopRehearsal();
        else this.cancelSelection();
        return;
      }
      if (this.fortify && event.code === 'Space' && !target?.closest('button, summary, input')
        && !this.ui.rehearsalButton.disabled) {
        event.preventDefault();
        this.toggleRehearsal();
        return;
      }
      if (!building) return;
      const tool = this.ui.toolButtons.find(({ shortcut }) => event.key === shortcut);
      if (tool) {
        event.preventDefault();
        this.selectTool(tool.name);
      } else if (event.code === 'KeyR' && Object.hasOwn(FORTIFICATIONS, this.movingItem?.type ?? this.selectedTool)) {
        event.preventDefault();
        this.rotate(event.shiftKey ? -1 : 1);
      } else if ((event.key === 'Delete' || event.key === 'Backspace') && this.movingItem) {
        event.preventDefault();
        this.removeSelected();
      }
    };
    this.handleKeyUp = (event) => this.movementKeys.delete(event.code);
    this.handleBlur = () => {
      this.movementKeys.clear();
      this.touchControls?.release();
    };
  }

  enter() {
    this.tutorial?.enterArena(this.platform);
    const canvas = this.manager.renderer.domElement;
    this.grid = new PlanetGrid(this.sourcePlanet, canvas.clientWidth || 1, canvas.clientHeight || 1, this.battlefield, this.platform);
    this.grid.healthBar.visible = !this.fortify;
    if (this.defending) this.grid.showBumperRange(this.battlefield);
    this.scene = this.grid.scene;
    this.camera = this.grid.camera;
    this.ghost = new PlacementPreview(this.scene);
    this.trackPreview = this.fortify ? new TrackPlacementPreview(this.scene) : null;
    this.aimGuide = new CourseAimGuide(this.scene, GUIDE_SEGMENTS);
    this.trajectoryPoints = Array.from({ length: GUIDE_SEGMENTS + 1 }, () => new THREE.Vector3());
    this.skyboxParent = this.skybox.mesh.parent;
    this.scene.add(this.skybox.mesh);
    this.controls = new ArenaCamera(this.camera, canvas, new THREE.Vector3(0, 1.4, -1));
    this.hiddenUi = Array.from(this.manager.uiRoot.children)
      .filter((element) => element !== this.arrival?.cover && element !== this.tutorial?.panel
        && !element.hasAttribute('data-developer-panel'))
      .map((element) => ({
      element, visibility: element.style.visibility
      }));
    for (const item of this.hiddenUi) item.element.style.visibility = 'hidden';

    this.ui = createCourseInterface(this.manager.uiRoot, {
      fortify: this.fortify, defending: this.defending, groundDefensesOnly: this.groundDefensesOnly, planetName: this.planetName,
      platform: this.platform, battlefield: this.battlefield, balance: this.economy.balance,
      controls: {
        commit: () => this.commit(), back: () => this.returnToMap(),
        collect: () => this.collectEnergy(), reload: () => this.reload(),
        select: (tool) => this.selectTool(tool), undo: () => this.undo(),
        cancel: () => this.cancelSelection(),
        rotate: (step) => this.rotate(step), remove: () => this.removeSelected(),
        resizeWall: (width) => this.resizeWall(width), changeAmmo: () => this.refresh(),
        rehearse: () => this.toggleRehearsal()
      }
    });
    this.ui.shell.inert = Boolean(this.arrival);
    this.encounter = new Encounter(this.scene, (result) => this.refresh(result), this.battlefield, {
      defenses: this.defenses, fortify: this.fortify, runSeconds: this.runSeconds,
      bumperControl: this.defending ? 'player' : this.computerBumper ? 'computer' : null,
      raidAngles: this.tutorial ? [0] : undefined,
      difficulty: this.difficulty,
      playSound: (cue) => this.manager.gameAudio.play(cue),
      buyRaidShot: (price) => this.economy.spend(price, PLANET_OWNERS.DESTROY)
    });
    if (!this.fortify) {
      this.touchControls = new TouchCombat(this.ui.shell, { defending: this.defending,
        fire: (spread) => this.fireShot(spread), jump: () => this.jumpShot(), reload: () => this.reload() });
    }
    this.touch = new TouchSurface(canvas, {
      camera: this.controls, active: this.manager.touchInput, onMode: (active) => {
        this.setTouchInput(active);
        this.refresh();
      }, onTap: (event) => this.tapCourse(event), onHold: this.fortify ? (event) => this.holdCourse(event) : null
    });
    this.setTouchInput(this.touch.active);
    this.savedItems = new Map(this.encounter.layout.map((item, index) => [item, this.defenses[index]]));
    this.message = 'Preparing physics...';
    this.refresh();
    canvas.addEventListener('click', this.handleCanvasClick);
    canvas.addEventListener('pointermove', this.handlePointerMove);
    canvas.addEventListener('pointerleave', this.handlePointerLeave);
    canvas.addEventListener('contextmenu', this.handleContextMenu);
    document.addEventListener('keydown', this.handleKeyDown);
    document.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    this.encounter.initialize().then(() => {
      this.startAutomaticDefense();
    }).catch((error) => {
      if (this.disposed) return;
      this.message = `Unable to initialize physics: ${error.message}`;
      this.refresh();
    });
    if (!this.fortify) this.manager.gameAudio.playMusic('battle');
  }

  get plannedCost() {
    if (this.defending) return 0;
    if (!this.fortify) return Number(this.ui.ammoRange.slider.value) * TOOL_COSTS.launcher;
    return this.encounter.layout.reduce((total, item) => {
      const original = this.savedItems.get(item);
      const body = original ? 0 : TOOL_COSTS[item.type === 'emitter' ? 'track' : item.type];
      const emitter = hasEmitter(item) && !hasEmitter(original ?? {}) ? TOOL_COSTS.emitter : 0;
      return total + body + emitter;
    }, 0);
  }

  get lastAdded() {
    return this.encounter.layout.findLast((item) => !this.savedItems.has(item));
  }

  get layoutChanged() {
    const layout = this.encounter.layout;
    return layout.length !== this.defenses.length || layout.some((item, index) => {
      const saved = this.defenses[index];
      return !this.savedItems.has(item)
        || ['type', 'x', 'z', 'angle', 'width', 'turn', 'emits'].some((key) => item[key] !== saved[key]);
    });
  }

  selectTool(name) {
    if (this.encounter.phase !== 'planning') return;
    this.selectedTool = name;
    this.cancelSelection();
  }

  closeMenu(restoreFocus = false) {
    if (!this.ui.menu.open) return false;
    this.ui.menu.open = false;
    if (restoreFocus) this.ui.menuSummary.focus();
    return true;
  }

  selectStructure() {
    const item = this.pickStructure(this.structureMeshes);
    if (!item) return false;
    this.movingItem = item;
    this.message = '';
    this.refresh();
    return true;
  }

  removeSelected() {
    const item = this.movingItem;
    if (!item) return;
    this.movingItem = null;
    this.encounter.remove(item);
  }

  undo() {
    const last = this.lastAdded;
    if (this.encounter.phase !== 'planning' || !last) return;
    this.movingItem = null;
    this.routeStart = null;
    this.routeTail = null;
    this.message = '';
    const stroke = this.trackStrokes.findLast((items) => items.includes(last)) ?? [last];
    this.encounter.remove(...stroke);
  }

  toggleRehearsal() {
    this.movingItem = null;
    this.routeStart = null;
    this.routeTail = null;
    this.message = '';
    if (this.encounter.phase === 'rehearsal') this.encounter.stopRehearsal();
    else this.encounter.startRehearsal();
  }

  collectEnergy() {
    let amount = 0;
    this.economy.planets.forEach((planet, index) => {
      if (!planet.destroyed && planet.owner === this.role) amount += this.economy.collect(index);
    });
    this.message = `Collected ${amount.toLocaleString()} energy.`;
    this.refresh();
  }

  reload() {
    if (this.canReload && this.encounter.loadShot((price) => this.economy.spend(price))) this.tutorial?.recordShotLesson('reload');
  }

  jumpShot() {
    if (this.encounter.isLive && !this.defending && this.encounter.jumpVolley()) this.tutorial?.recordShotLesson('jump');
  }

  fireShot(spread) {
    if (this.arrival || this.defending || !this.encounter.isLive || !this.encounter.fireNext({ spread })) return false;
    this.tutorial?.recordShotLesson('shot');
    if (this.encounter.lastVolley.length > 1) this.tutorial?.recordShotLesson('volley');
    return true;
  }

  setTouchInput(active) {
    this.manager.touchInput = active;
    this.ui.shell.classList.toggle('is-touch-input', active);
    if (active) this.pointerClient = null;
    else this.touchAim = null;
    this.aimGuide.setTouch(active);
    this.updateCompactLayout();
    this.tutorial?.refresh();
  }

  updateCompactLayout() {
    const compact = this.touch.active || (globalThis.matchMedia?.(COMPACT_VIEWPORT).matches ?? false);
    this.ui.shell.classList.toggle('is-compact-course', compact);
    this.ui.conditionsToggle.hidden = !compact;
  }

  tapCourse(event) {
    if (this.arrival) return;
    if (this.fortify) {
      this.placeAtPointer(event);
    } else if (!this.defending && this.encounter.isLive && !this.closeMenu() && this.aimAtPointer(event.clientX, event.clientY)) {
      this.pointerClient = null;
      this.touchControls?.closeAmmo();
      this.touchAim ??= new THREE.Vector3();
      this.touchAim.copy(this.hit);
      this.encounter.aimTurret(this.touchAim);
      this.ui.hints.textContent = '';
      this.updateTrajectory();
    }
  }

  holdCourse(event) {
    if (this.arrival) return;
    if (this.selectedTool === 'track' && !this.movingItem
      && this.aimAtPointer(event.clientX, event.clientY) && this.trackAtPointer()) {
      this.placeAtPointer({ ...event, shiftKey: true });
    } else this.handleContextMenu(event);
  }

  resizeWall(width) {
    if (!this.movingItem) {
      this.wallWidth = width;
      this.refresh();
      return;
    }
    const { x, z, angle } = this.movingItem;
    if (canBuildFortification(x, z, angle, 'wall', this.battlefield, width)) {
      this.movingItem.width = width;
      this.encounter.rebuildPlan();
    } else {
      this.refresh();
    }
  }

  rotate(direction) {
    const type = this.movingItem?.type ?? this.selectedTool;
    const step = Math.PI / 12 * direction;
    if (this.movingItem) {
      const { x, z, width } = this.movingItem;
      const angle = (this.movingItem.angle + step) % (2 * Math.PI);
      if (!Object.hasOwn(FORTIFICATIONS, type) || canBuildFortification(x, z, angle, type, this.battlefield, width)) {
        this.movingItem.angle = angle;
        this.encounter.rebuildPlan();
      }
    } else {
      this.placementAngle = (this.placementAngle + step) % (2 * Math.PI);
    }
    this.refresh();
  }

  setPointerRay(x, y) {
    const rect = this.manager.renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    this.pointer.set((x - rect.left) / rect.width * 2 - 1,
      -(y - rect.top) / rect.height * 2 + 1);
    this.camera.updateMatrixWorld();
    this.raycaster.setFromCamera(this.pointer, this.camera);
    return true;
  }

  canPlace(point, tool, moving = false) {
    const angle = this.movingItem?.angle ?? this.placementAngle;
    return canBuildFortification(point.x, point.z, angle, tool, this.battlefield, this.structureWidth(tool))
      && (moving || this.plannedCost + TOOL_COSTS[tool] <= Math.floor(this.economy.balance));
  }

  structureWidth(type) {
    if (type !== 'wall') return FORTIFICATIONS[type]?.width;
    return this.movingItem?.width ?? this.wallWidth;
  }

  get canReload() {
    return !this.defending && this.encounter.isLive && this.encounter.shots < MAX_SHOTS
      && this.economy.spendableBalance >= this.encounter.reloadCost;
  }

  trackAtPointer(endsOnly = false) {
    const candidates = endsOnly ? this.trackEnds : this.trackItems;
    const picked = this.pickStructure(this.trackMeshes);
    if (candidates.includes(picked)) return picked;
    let nearest;
    let distance = endsOnly ? 0.9 : 0.65;
    for (const item of candidates) {
      const offset = Math.hypot(this.hit.x - item.x, this.hit.z - item.z);
      if (offset >= distance) continue;
      nearest = item;
      distance = offset;
    }
    return nearest;
  }

  pickStructure(meshes) {
    return this.raycaster.intersectObjects(meshes, false)[0]?.object.userData.planItem;
  }

  currentDraft() {
    const limit = Math.floor((this.economy.balance - this.plannedCost) / TOOL_COSTS.track);
    const cached = this.trackDraft;
    if (cached && cached.start === this.routeStart && cached.tail === this.routeTail && cached.tracks === this.trackItems
      && cached.limit === limit && cached.target.distanceToSquared(this.hit) < 0.0025) return cached.items;
    const items = draftTrack(this.routeStart, this.routeTail, this.hit, this.trackItems, this.battlefield, limit);
    this.trackDraft = { start: this.routeStart, tail: this.routeTail, tracks: this.trackItems, limit, target: this.hit.clone(), items };
    return items;
  }

  updateTrackPreview() {
    if (this.selectedTool === 'emitter') {
      const track = this.trackAtPointer();
      const marker = track && trackWorldPoints(track).at(-1).position.setY(TRACK_HEIGHT + 0.04);
      this.trackPreview.show([], marker, !track || hasEmitter(track) || this.canAddEmitter(track));
    } else if (this.routeStart || this.routeTail) {
      const draft = this.currentDraft();
      const anchor = this.routeTail ? trackWorldPoints(this.routeTail).at(-1).position.setY(TRACK_HEIGHT + 0.04) : this.routeStart;
      this.trackPreview.show(draft, anchor, draft.length > 0);
      this.ui.trackQuote.hidden = draft.length === 0;
      const quote = `+${draft.length} segments · ${draft.length * TOOL_COSTS.track} energy`;
      if (this.ui.trackQuote.textContent !== quote) this.ui.trackQuote.textContent = quote;
    } else {
      const tail = this.trackAtPointer(true);
      const marker = tail ? trackWorldPoints(tail).at(-1).position.setY(TRACK_HEIGHT + 0.04) : this.hit.clone().setY(0.08);
      this.trackPreview.show([], marker, Boolean(tail) || inArena(this.hit.x, this.hit.z, this.battlefield, 0.48));
    }
  }

  canAddEmitter(track) {
    const cost = hasEmitter(this.savedItems.get(track) ?? {}) ? 0 : TOOL_COSTS.emitter;
    return this.plannedCost + cost <= Math.floor(this.economy.balance);
  }

  updatePointer() {
    this.ui.trackQuote.hidden = true;
    if (!this.pointerClient || !this.aimAtPointer(this.pointerClient.x, this.pointerClient.y)) {
      this.ghost.hide();
      this.trackPreview?.show([], this.routeStart);
      return;
    }
    if (!this.fortify) {
      if (!this.defending && (this.encounter.phase === 'planning' || this.encounter.isLive)) this.encounter.aimTurret(this.hit);
      return;
    }
    if (this.encounter.phase !== 'planning') {
      this.ghost.hide();
      this.trackPreview.show([], null);
      return;
    }
    const type = this.movingItem?.type ?? this.selectedTool;
    if (type === 'track' || type === 'emitter') {
      this.ghost.hide();
      this.updateTrackPreview();
      return;
    }
    this.trackPreview.show([], null);
    const angle = this.movingItem?.angle ?? this.placementAngle;
    this.ghost.show(type, this.hit, angle,
      this.canPlace(this.hit, type, Boolean(this.movingItem)), this.structureWidth(type));
  }

  aimAtPointer(x, y) {
    return this.setPointerRay(x, y) && this.raycaster.ray.intersectPlane(this.ground, this.hit);
  }

  cancelSelection() {
    if (!this.fortify || this.encounter?.phase !== 'planning') return;
    this.movingItem = null;
    this.routeStart = null;
    this.routeTail = null;
    this.message = '';
    this.refresh();
  }

  updateTrajectory() {
    const encounter = this.encounter;
    const visible = !this.defending && encounter.isLive && encounter.shots > 0;
    this.aimGuide.show(visible, this.touchAim);
    if (!visible) return;
    const angle = encounter.turretAngle;
    const { x, z } = encounter.launcher.position;
    const gust = windAt(encounter.windSchedule, encounter.windTime);
    const changingConditions = Boolean(gust || encounter.wells.length);
    const time = changingConditions ? Math.max(gust?.start ?? 0, Math.floor(encounter.windTime * 12) / 12) : 0;
    if (this.trajectoryAngle === angle && this.trajectoryX === x && this.trajectoryZ === z && this.trajectoryTime === time) return;
    this.trajectoryAngle = angle;
    this.trajectoryX = x;
    this.trajectoryZ = z;
    this.trajectoryTime = time;
    const direction = new THREE.Vector3(0, 0, -1).applyAxisAngle(
      new THREE.Vector3(0, 1, 0), angle
    );
    const start = new THREE.Vector3(x, SHOT_HEIGHT, z);
    if (changingConditions || this.battlefield.zones?.length) {
      start.addScaledVector(direction, SHOT_MUZZLE_OFFSET);
      this.updateFieldGuide(start, direction, time);
      return;
    }
    const rail = firstRailHit(start, direction, this.battlefield);
    const railDistance = rail?.distance ?? Infinity;
    const exitZ = direction.z > 0 ? COURSE_HALF_LENGTH : -COURSE_HALF_LENGTH;
    const farDistance = Math.abs(direction.z) < 1e-6 ? Infinity : (exitZ - start.z) / direction.z;
    const banks = railDistance < farDistance;
    const end = start.clone().addScaledVector(direction, Math.min(railDistance, farDistance));
    const bankEnd = end.clone();
    if (banks) {
      direction.reflect(new THREE.Vector3(rail.normalX, 0, rail.normalZ));
      const nextRail = firstRailHit(end, direction, this.battlefield);
      const endZ = direction.z > 0 ? COURSE_HALF_LENGTH : -COURSE_HALF_LENGTH;
      const exitDistance = Math.abs(direction.z) < 1e-6 ? Infinity : (endZ - end.z) / direction.z;
      bankEnd.addScaledVector(direction, Math.min(nextRail?.distance ?? Infinity, exitDistance, 24));
    }
    this.trajectoryPoints[0].copy(start);
    this.trajectoryPoints[1].copy(end);
    this.trajectoryPoints[2].copy(bankEnd);
    this.aimGuide.setPath(this.trajectoryPoints, banks ? 3 : 2);
  }

  updateFieldGuide(position, direction, time) {
    const step = COURSE_STEP_SECONDS;
    const velocity = direction.multiplyScalar(SHOT_SPEED);
    const center = new THREE.Vector3();
    const { wells, windSchedule } = this.encounter;
    this.trajectoryPoints[0].copy(position);
    let count = 1;
    for (let index = 0; index < GUIDE_SEGMENTS * GUIDE_STEPS_PER_POINT; index += 1) {
      const elapsed = time + index * step;
      velocity.x += (windAt(windSchedule, elapsed)?.speed ?? 0) * step;
      for (const well of wells) {
        if (sampleCourseField(well, elapsed, center)) applyCourseField(well, center, position, velocity, step);
      }
      applyCourseZones(this.battlefield.zones, position, velocity, step);
      position.addScaledVector(velocity, step);
      if (!inArena(position.x, position.z, this.battlefield, SHOT_RADIUS)) break;
      if ((index + 1) % GUIDE_STEPS_PER_POINT === 0) this.trajectoryPoints[count++].copy(position);
    }
    this.aimGuide.setPath(this.trajectoryPoints, count);
  }

  placeAtPointer(event) {
    if (this.arrival || event.button !== 0 || this.closeMenu()) return;
    if (!this.fortify) {
      if (!this.defending && this.encounter.isLive && this.aimAtPointer(event.clientX, event.clientY)) {
        this.encounter.aimTurret(this.hit);
        this.fireShot(event.shiftKey);
      }
      return;
    }
    if (this.encounter.phase !== 'planning') return;
    if (!this.aimAtPointer(event.clientX, event.clientY)) return;
    if (!this.movingItem && this.selectedTool === 'track') {
      if (event.shiftKey) {
        const track = this.trackAtPointer();
        if (track) {
          const removed = trackSuffix(this.trackItems, track);
          this.routeStart = null;
          this.routeTail = null;
          this.message = removed.length === 1 ? 'Removed one domino segment.' : 'Trimmed ' + removed.length + ' connected segments.';
          this.encounter.remove(...removed);
        }
        return;
      }
      this.placeTrack();
      return;
    }
    if (!this.movingItem && this.selectedTool === 'emitter') {
      this.toggleEmitter();
      return;
    }
    if (!this.movingItem && this.selectStructure()) return;
    const tool = this.movingItem?.type ?? this.selectedTool;
    if (!this.canPlace(this.hit, tool, Boolean(this.movingItem))) {
      this.message = this.plannedCost + TOOL_COSTS[tool] > Math.floor(this.economy.balance) && !this.movingItem
        ? 'Not enough stored energy. Collect from owned planets or remove a structure.'
        : 'Choose a highlighted area for this structure.';
      this.refresh();
      return;
    }
    if (this.movingItem) {
      const item = this.movingItem;
      this.movingItem = null;
      this.message = 'Structure moved.';
      this.encounter.move(item, this.hit);
      return;
    }
    this.message = '';
    this.encounter.add(tool, this.hit, this.placementAngle, this.structureWidth(tool));
  }

  placeTrack() {
    if (!this.routeStart && !this.routeTail) {
      this.routeTail = this.trackAtPointer(true);
      if (!this.routeTail && inArena(this.hit.x, this.hit.z, this.battlefield, 0.48)) {
        this.routeStart = this.hit.clone().setY(0.08);
      }
      this.message = this.routeStart || this.routeTail ? '' : 'Start a route inside the course.';
      this.refresh();
      return;
    }
    const draft = this.currentDraft();
    if (draft.length === 0) {
      this.message = this.plannedCost + TOOL_COSTS.track > this.economy.balance
        ? 'Not enough energy for another segment.' : 'Aim farther ahead or around the existing track.';
      this.refresh();
      return;
    }
    this.trackStrokes.push(draft);
    this.routeStart = null;
    this.routeTail = draft.at(-1);
    this.message = '';
    this.encounter.addTrack(draft);
  }

  toggleEmitter() {
    const track = this.trackAtPointer();
    if (!track || (!hasEmitter(track) && !this.canAddEmitter(track))) {
      this.message = track ? 'Not enough energy for a shield emitter.' : 'Click a domino segment to attach a shield emitter.';
      this.refresh();
      return;
    }
    const original = this.savedItems.get(track);
    track.emits = !hasEmitter(track);
    if (track.emits === hasEmitter(original ?? { type: track.type }) && original?.emits === undefined) delete track.emits;
    this.message = hasEmitter(track) ? 'Shield emitter attached.' : 'Shield emitter removed.';
    this.encounter.rebuildPlan();
  }

  commit() {
    if (this.arrival || this.encounter.phase !== 'planning' || (this.fortify && !this.layoutChanged)) return;
    if (this.defending) {
      if (this.autoDefend && this.preparationRemaining !== 0) return;
      this.encounter.run(0, { raidShotDelay: this.autoDefend ? 0 : undefined });
      return;
    }
    if (!this.economy.spend(this.plannedCost)) {
      this.message = 'Not enough stored energy.';
      this.refresh();
      return;
    }
    if (this.fortify) {
      this.defenses.splice(0, this.defenses.length, ...this.encounter.layout);
      this.manager.popScene();
      return;
    }
    this.message = '';
    this.encounter.run(Number(this.ui.ammoRange.slider.value));
  }

  startAutomaticDefense() {
    if (this.arrival || this.disposed || !this.autoDefend || this.preparationRemaining !== null
      || this.encounter.phase !== 'planning' || (this.platform && this.platform.status !== 'armed')) return;
    this.preparationRemaining = AI_FIRE_COUNTDOWN_SECONDS;
    this.updatePreparation(0);
  }

  updatePreparation(delta) {
    this.preparationRemaining = Math.max(0, this.preparationRemaining - delta);
    const seconds = Math.ceil(this.preparationRemaining - 1e-8);
    const countdown = this.ui.fireCountdown;
    countdown.hidden = seconds === 0;
    if (seconds > 0) {
      const text = `Destroy fires in ${seconds}`;
      if (countdown.textContent !== text) countdown.textContent = text;
      return;
    }
    this.preparationRemaining = 0;
    this.commit();
  }

  updateCombatMovement(delta) {
    if (!this.encounter.isLive) return;
    const touch = this.touchControls?.direction;
    const x = Number(this.movementKeys.has('KeyD')) - Number(this.movementKeys.has('KeyA')) + (touch?.x ?? 0);
    const z = Number(this.movementKeys.has('KeyW')) - Number(this.movementKeys.has('KeyS')) + (touch?.z ?? 0);
    if (x === 0 && z === 0) {
      if (this.defending) this.encounter.bumper.direction.set(0, 0, 0);
      return;
    }
    this.camera.getWorldDirection(this.cameraForward);
    this.cameraForward.y = 0;
    this.cameraForward.normalize();
    const { x: fx, z: fz } = this.cameraForward;
    this.movement.set(fx * z - fz * x, 0, fz * z + fx * x).clampLength(0, 1);
    if (this.defending) this.encounter.bumper.direction.copy(this.movement);
    else {
      this.encounter.moveTurret(this.movement, delta);
      if (this.touchAim) this.encounter.aimTurret(this.touchAim);
    }
  }

  updateCountdown(seconds) {
    const rounded = Math.max(0, Math.ceil(seconds - 1e-8));
    const text = `${Math.floor(rounded / 60)}:${String(rounded % 60).padStart(2, '0')}`;
    if (this.ui.countdown.textContent !== text) this.ui.countdown.textContent = text;
    this.ui.scoreboard.classList.toggle('is-urgent', rounded <= 15 && this.encounter.isLive);
  }

  updateTiming() {
    const { phase, rehearsal, runElapsed } = this.encounter;
    const ui = this.ui;
    ui.timing.hidden = !rehearsal;
    if (!rehearsal) return;
    const { shieldTimes, emitterCount } = rehearsal;
    const events = shieldTimes.slice(-5).map((time) => time.toFixed(1) + 's').join(' · ');
    const label = phase === 'rehearsal' ? `Rehearsal · ${runElapsed.toFixed(1)}s` : 'Rehearsal result';
    if (ui.timingLabel.textContent !== label) ui.timingLabel.textContent = label;
    const text = `${shieldTimes.length}/${emitterCount} shields${events ? ' at ' + events : ''}`;
    if (ui.timingStatus.textContent !== text) ui.timingStatus.textContent = text;
    ui.shieldMeter.max = Math.max(1, emitterCount);
    ui.shieldMeter.value = shieldTimes.length;
  }

  updateWind(delta) {
    const { windSchedule, windTime, phase } = this.encounter;
    const gust = windAt(windSchedule, windTime);
    if (gust) {
      const ui = this.ui;
      const direction = gust.speed < 0 ? '←' : '→';
      const reading = `Crosswind ${direction} ${Math.abs(gust.speed)} u/s`;
      if (ui.windReadout.textContent !== reading) ui.windReadout.textContent = reading;
      ui.windTiming.hidden = phase === 'result';
      const remaining = Math.max(0, gust.end - windTime);
      const label = windTime === 0 && (phase === 'planning' || phase === 'loading') ? 'First shift in' : 'Shifts in';
      const countdown = `${label} ${(Math.ceil(remaining * 10) / 10).toFixed(1)}s`;
      if (ui.windCountdown.textContent !== countdown) ui.windCountdown.textContent = countdown;
      ui.windMeter.max = gust.end - gust.start;
      ui.windMeter.value = remaining;
      ui.windTiming.classList.toggle('is-imminent', remaining <= 1);
    }
    this.grid.update(delta, gust?.speed ?? 0);
  }

  refresh(result) {
    if (!this.encounter) return;
    const ui = this.ui;
    const { phase, isLive } = this.encounter;
    const planning = phase === 'planning';
    if (planning && this.message === 'Preparing physics...') this.message = '';
    if (result && this.captureElapsed === null) {
      const destroyed = result.targetHealth === 0;
      if (destroyed) {
        this.grid.showCapture();
        this.showBattleResult(this.tutorial ? 'Practice target cleared' : this.platform ? 'Cannon captured' : 'Planet conquered');
        this.onCapture(PLANET_OWNERS.DESTROY);
      } else {
        const title = this.defending ? 'Invasion repelled' : this.platform ? 'Cannon capture failed' : 'Invasion failed';
        const detail = this.invasionFailureDetail;
        this.showBattleResult(title, detail);
        this.onFailedInvasion?.(title, detail);
      }
      this.onResolved?.();
      this.message = '';
      this.movementKeys.clear();
    }
    ui.shell.dataset.phase = phase;
    const balance = this.economy.spendableBalance;
    if (this.fortify) this.refreshBuild(planning);
    else this.refreshInvasion(planning, balance);
    const cost = planning ? this.plannedCost : 0;
    ui.balanceValue.textContent = balance.toLocaleString() + ' energy';
    ui.costValue.textContent = cost > 0 ? '\u2212' + cost.toLocaleString() + (this.fortify ? ' to build' : ' to load') : '';
    ui.status.textContent = this.message;
    ui.collectButton.hidden = !planning;
    ui.back.hidden = this.autoDefend && phase !== 'loading';
    ui.runButton.disabled = !planning || cost > balance;
    ui.back.textContent = this.fortify && this.layoutChanged ? 'Leave without saving'
      : isLive ? (this.defending ? 'Leave defense' : 'Leave invasion') : 'Return to arena';
    this.manager.renderer.domElement.classList.toggle('is-turret-aiming', isLive && !this.defending);
    this.updatePointer();
    this.updateTrajectory();
    this.updateWind(0);
  }

  refreshBuild(planning) {
    const ui = this.ui;
    const rehearsing = this.encounter.phase === 'rehearsal';
    this.trackItems = this.encounter.layout.filter((item) => TRACK_TYPES.includes(item.type));
    this.trackEnds = trackEnds(this.trackItems);
    this.trackMeshes = [];
    this.structureMeshes = [];
    for (const { mesh, material } of this.encounter.objects) {
      const item = mesh.userData.planItem;
      if (!item || !mesh.visible) continue;
      (TRACK_TYPES.includes(item.type) ? this.trackMeshes : this.structureMeshes).push(mesh);
      if (planning) material.emissive.setHex(item === this.movingItem ? 0x255050 : 0);
    }
    this.scene.updateMatrixWorld();
    ui.tools.hidden = !planning;
    ui.undoButton.hidden = !planning || !this.lastAdded;
    ui.runButton.hidden = !planning || !this.layoutChanged;
    ui.rehearsalButton.disabled = !rehearsing && (!planning || this.trackItems.length === 0);
    ui.rehearsalButton.hidden = ui.rehearsalButton.disabled;
    ui.rehearsalButton.classList.toggle('is-playing', rehearsing);
    ui.rehearsalLabel.textContent = rehearsing ? 'Stop' : 'Preview timing';
    ui.rehearsalButton.title = rehearsing ? 'Stop preview (Esc)' : 'Preview timing (Space)';
    for (const { name, button, label } of ui.toolButtons) {
      const active = name === this.selectedTool;
      button.setAttribute('aria-pressed', String(active));
      if (!active) continue;
      ui.toolName.textContent = label;
      ui.toolCost.textContent = name === 'track' ? TOOL_COSTS.track + ' / segment' : TOOL_COSTS[name] + ' energy';
    }

    const editing = planning && Boolean(this.movingItem);
    const tool = this.movingItem?.type ?? this.selectedTool;
    ui.inspector.hidden = !editing;
    ui.wallPreset.hidden = !planning || editing || tool !== 'wall';
    const wallRange = ui.wallRange;
    const wallParent = editing ? ui.inspector : ui.wallPreset;
    if (wallRange.container.parentNode !== wallParent) wallParent.append(wallRange.container);
    wallRange.container.hidden = tool !== 'wall';
    wallRange.slider.value = String(this.structureWidth('wall'));
    wallRange.caption.textContent = 'Length ' + wallRange.slider.value;
    if (editing) {
      const angle = Math.round(this.movingItem.angle * 180 / Math.PI);
      ui.inspectorTitle.textContent = (tool === 'wall' ? 'Wall' : 'Block') + '  /  ' + angle + '\u00b0';
      this.positionInspector();
    }
    if (rehearsing) ui.hints.textContent = 'Shields last one second. Time starts at the first invasion shot.';
    else if (!planning) ui.hints.textContent = '';
    else if (editing) ui.hints.textContent = this.touch.active ? 'Tap terrain to move · Use the rotate control to turn'
      : 'Click terrain to move \u00b7 R rotate \u00b7 Esc deselect';
    else if (tool === 'track') ui.hints.textContent = this.routeStart || this.routeTail
      ? (this.touch.active ? 'Tap to lay the route · Use the menu to finish' : 'Click to lay the route \u00b7 Esc to finish')
      : (this.touch.active ? 'Tap a start or route end · Hold a segment to trim' : 'Click a start or route end \u00b7 Shift-click to trim');
    else if (tool === 'emitter') ui.hints.textContent = `${this.touch.active ? 'Tap' : 'Click'} a domino segment to attach or remove an emitter`;
    else ui.hints.textContent = this.touch.active ? 'Tap to place · Touch and hold a structure to edit'
      : 'Click to place \u00b7 R rotate \u00b7 Right-click a structure to edit';
    this.grid.showPlacementAreas(planning && Object.hasOwn(FORTIFICATIONS, tool)
      ? (point) => this.canPlace(point, tool, editing) : null);
    this.updateTiming();
  }

  refreshInvasion(planning, balance) {
    const ui = this.ui;
    const { isLive, phase, targetHealth, shots, roundClock } = this.encounter;
    this.grid.setTargetHealth(targetHealth);
    ui.healthMeter.value = targetHealth;
    ui.targetReadout.textContent = targetHealth + '/' + TARGET.health;
    this.updateCountdown(this.runSeconds - (planning || phase === 'loading' ? 0 : roundClock));
    ui.runButton.hidden = !planning || this.autoDefend;
    this.updateBumperHud();
    this.updatePlatformClock();
    this.updateTouchCombat();
    if (this.defending) {
      ui.hints.textContent = isLive ? (this.touch.active ? 'Drag the Move pad to steer the bumper.'
        : 'WASD to drive inside the marked arc. A hit knocks the bumper offline.')
        : planning ? 'Use the bumper to intercept shots within the marked arc.' : '';
      return;
    }
    const ammo = ui.ammoRange;
    ammo.slider.max = String(Math.max(1, Math.min(MAX_SHOTS, Math.floor(balance / TOOL_COSTS.launcher))));
    ammo.caption.textContent = `Starting ammo / ${ammo.slider.value} ${ammo.slider.value === '1' ? 'shot' : 'shots'}`;
    ammo.container.hidden = !planning;
    ui.liveHud.hidden = !isLive;
    if (isLive) {
      ui.liveReadout.textContent = `${shots} ${shots === 1 ? 'shot' : 'shots'}`;
      for (const [index, pip] of ui.ammoPips.entries()) pip.classList.toggle('is-loaded', index < shots);
      ui.reloadButton.textContent = `+ Load · ${this.encounter.reloadCost}`;
      ui.reloadButton.disabled = !this.canReload;
    }
    ui.hints.textContent = isLive ? (this.touch.active ? (this.touchAim ? '' : 'Tap the course to aim')
      : 'Click fire · Shift-click volley · Space jump · WASD move · R reload')
      : planning ? (this.platform ? 'Destroy the green before the invasion clock runs out.'
        : 'Choose how many rounds to load before entering the course') : '';
  }

  updateTouchCombat() {
    const { isLive, shots, reloadCost, canJump } = this.encounter;
    this.touchControls?.update(this.touch.active && isLive, shots, !this.defending && this.canReload, reloadCost, canJump);
  }

  updatePlatformClock() {
    if (!this.platform) return;
    const captured = this.platform.status === 'captured';
    const text = captured ? 'Cannon disarmed' : `Cannon paused · ${Math.ceil(this.platform.remaining)}s left`;
    if (this.ui.platformClock.textContent !== text) this.ui.platformClock.textContent = text;
    this.ui.countdown.hidden = captured;
  }

  updateFiringAlert(delta) {
    if (!this.defending) return;
    const alert = this.ui.fireAlert;
    if (this.firingAlertRemaining === null && this.encounter.raidIndex > 0) {
      this.firingAlertRemaining = 2.8;
      alert.hidden = false;
      alert.textContent = 'Destroy is firing';
    } else if (this.firingAlertRemaining > 0) {
      this.firingAlertRemaining = Math.max(0, this.firingAlertRemaining - delta);
      alert.hidden = !this.encounter.isLive || this.firingAlertRemaining === 0;
    }
  }

  updateBumperHud() {
    if (!this.ui.bumperReadout) return;
    const bumper = this.encounter.bumper;
    const status = this.ui.bumperReadout;
    status.hidden = !this.encounter.isLive || !bumper;
    if (status.hidden) return;
    const text = bumper.body ? 'Bumper online'
      : bumper.remaining > 0 ? `Bumper offline · ${(Math.ceil(bumper.remaining * 10) / 10).toFixed(1)}s`
        : 'Bumper rearming';
    if (status.textContent !== text) status.textContent = text;
    status.classList.toggle('is-offline', !bumper.body);
  }

  showBattleResult(title, failedDetail = '') {
    const ui = this.ui;
    this.captureElapsed = 0;
    ui.captureTitle.textContent = title;
    ui.captureStatus.textContent = failedDetail ? `${failedDetail} Returning to the strategic map.` : 'Returning to the strategic map';
    ui.capture.classList.toggle('is-defended', Boolean(failedDetail) && this.defending);
    ui.capture.classList.toggle('is-failed', Boolean(failedDetail) && !this.defending);
    ui.captureProgress.max = CAPTURE_DISPLAY_SECONDS;
    ui.captureProgress.value = 0;
    ui.capture.hidden = false;
  }

  positionInspector() {
    if (!this.movingItem) return;
    const rect = this.manager.renderer.domElement.getBoundingClientRect();
    const { x, z, type } = this.movingItem;
    this.camera.updateMatrixWorld();
    const anchor = this.inspectorAnchor.set(x, FORTIFICATIONS[type].height, z).project(this.camera);
    const inspector = this.ui.inspector;
    const visible = Math.abs(anchor.x) <= 1 && Math.abs(anchor.y) <= 1 && anchor.z <= 1;
    inspector.hidden = !visible;
    if (!visible) return;
    const screenX = rect.left + (anchor.x + 1) * rect.width / 2;
    const screenY = rect.top + (1 - anchor.y) * rect.height / 2;
    const gutter = Math.min(104, rect.width / 2);
    inspector.style.left = THREE.MathUtils.clamp(screenX, rect.left + gutter, rect.left + rect.width - gutter) + 'px';
    inspector.style.top = Math.max(rect.top + 112, screenY - 12) + 'px';
  }

  returnToMap() {
    if (this.disposed) return;
    if (!this.defending && this.encounter.isLive) {
      this.onFailedInvasion?.(this.platform ? 'Cannon assault withdrawn' : 'Invasion withdrawn', this.invasionFailureDetail);
    }
    this.tutorial?.leaveArena();
    this.manager.popScene();
  }

  get invasionFailureDetail() {
    if (this.platform) return 'The cannon remains armed.';
    return this.planetOwner === PLANET_OWNERS.NEUTRAL ? 'The planet remains neutral.' : 'Protect retains control.';
  }

  update(delta, clockDelta = delta) {
    if (this.arrival) {
      if (this.arrival.revealArena(delta)) {
        this.arrival = null;
        this.ui.shell.inert = false;
        this.startAutomaticDefense();
      }
      return;
    }
    if (this.onStrategicTick?.(delta, clockDelta)) {
      this.returnToMap();
      return;
    }
    this.updatePlatformClock();
    if (this.captureElapsed !== null) {
      this.captureElapsed += delta;
      if (this.captureElapsed >= CAPTURE_DISPLAY_SECONDS - 1e-8) {
        this.returnToMap();
        return;
      }
      this.ui.captureProgress.value = this.captureElapsed;
      this.ui.capture.classList.toggle('is-departing', this.captureElapsed >= CAPTURE_DISPLAY_SECONDS - 0.3);
    }
    this.controls.update();
    if (this.preparationRemaining > 0) {
      this.updatePreparation(delta);
      this.updateWind(delta);
      return;
    }
    this.updateCombatMovement(delta);
    this.positionInspector();
    if (this.pointerClient) this.updatePointer();
    if (this.encounter.isLive) {
      const elapsed = Math.min(delta, this.runSeconds - this.encounter.roundClock);
      this.economy.regenerateDestroy(elapsed / REAL_SECONDS_PER_GAME_YEAR);
    }
    this.encounter.update(delta);
    this.tutorial?.updateArena(this);
    this.updateFiringAlert(delta);
    this.updateWind(delta);
    if (this.encounter.phase === 'rehearsal') this.updateTiming();
    if (this.encounter.isLive) {
      this.updateCountdown(this.runSeconds - this.encounter.roundClock);
      if (!this.defending) {
        const text = this.economy.spendableBalance.toLocaleString() + ' energy';
        if (this.ui.balanceValue.textContent !== text) this.ui.balanceValue.textContent = text;
        this.ui.reloadButton.disabled = !this.canReload;
      }
      this.updateBumperHud();
      this.updateTouchCombat();
    }
    this.updateTrajectory();
    this.ghost.update(delta);
  }

  resize(width, height) {
    this.grid.resize(width, height);
    this.updateCompactLayout();
  }

  dispose() {
    this.disposed = true;
    this.touch?.dispose();
    this.touchControls?.release();
    this.arrival?.cover.remove();
    this.manager.renderer.domElement.classList.remove('is-turret-aiming');
    this.manager.renderer.domElement.removeEventListener('click', this.handleCanvasClick);
    this.manager.renderer.domElement.removeEventListener('pointermove', this.handlePointerMove);
    this.manager.renderer.domElement.removeEventListener('pointerleave', this.handlePointerLeave);
    this.manager.renderer.domElement.removeEventListener('contextmenu', this.handleContextMenu);
    document.removeEventListener('keydown', this.handleKeyDown);
    document.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    this.encounter?.dispose();
    this.ghost?.dispose();
    this.trackPreview?.dispose();
    this.aimGuide?.dispose();
    this.ui?.shell.remove();
    this.controls?.dispose();
    if (this.skyboxParent) this.skyboxParent.add(this.skybox.mesh);
    for (const item of this.hiddenUi ?? []) item.element.style.visibility = item.visibility;
    this.grid?.dispose();
  }
}
