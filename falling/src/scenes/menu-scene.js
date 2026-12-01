import menuMarkup from '../ui/menu.html?raw';
import { FallingBackdrop } from './falling-backdrop.js';
import { RoleSelectionScene } from './role-selection-scene.js';
import { createCampaign } from '../game/system-config.js';
import { SystemSetup } from '../ui/system-setup.js';
import { readCheckpoint } from '../game/campaign-save.js';

const ROLE_SELECTION_DELAY_MS = 1400;
const INTRO_SET_CLEANUP_DELAY_MS = 6000;

export class MenuScene {
  constructor(state) {
    this.manager = state.manager;
    this.scene = state.scene;
    this.camera = state.camera;
    this.skybox = state.skybox;
    this.world = state.world;
    this.dominoes = state.dominoes;
    this.disposeVisuals = state.disposeVisuals;
    this.scheduleIntroSetRemoval = state.scheduleIntroSetRemoval;
    this.backdrop = new FallingBackdrop(state);
    this.campaign = createCampaign();
    this.isStarting = false;
    this.roleSelectionTimer = null;
  }

  enter() {
    this.scheduleIntroSetRemoval?.(INTRO_SET_CLEANUP_DELAY_MS);
    this.manager.uiRoot.innerHTML = menuMarkup;
    this.menuElement = this.manager.uiRoot.querySelector('.menu-options');
    this.titleElement = this.manager.uiRoot.querySelector('.falling-title');
    this.titleElement.style.opacity = '1';
    this.menuElement.style.opacity = '1';
    this.disclosureButton = this.manager.uiRoot.querySelector('.ai-disclosure-button');
    this.disclosureDialog = this.manager.uiRoot.querySelector('.ai-disclosure-dialog');
    this.disclosureCloseButton = this.manager.uiRoot.querySelector('.ai-disclosure-close');
    this.startButton = this.manager.uiRoot.querySelector('.menu-start');
    this.continueButton = this.manager.uiRoot.querySelector('.menu-continue');
    this.menuStatus = this.manager.uiRoot.querySelector('.menu-status');
    this.systemButton = this.manager.uiRoot.querySelector('.menu-system');
    this.systemSetup = new SystemSetup(this.manager.uiRoot.querySelector('.system-setup-dialog'), (campaign) => {
      this.campaign = campaign;
    });

    this.openDisclosure = () => this.disclosureDialog.showModal();
    this.closeDisclosure = () => this.disclosureDialog.close();
    this.handleStartClick = () => this.beginStart();
    this.handleContinueClick = () => this.continueMatch();
    this.handleSaveChange = () => this.updateContinue();
    this.openSystemSetup = () => this.systemSetup.open(this.campaign);

    this.disclosureButton.addEventListener('click', this.openDisclosure);
    this.disclosureCloseButton.addEventListener('click', this.closeDisclosure);
    this.startButton.addEventListener('click', this.handleStartClick);
    this.continueButton.addEventListener('click', this.handleContinueClick);
    this.systemButton.addEventListener('click', this.openSystemSetup);
    window.addEventListener('storage', this.handleSaveChange);
    this.updateContinue();
  }

  updateContinue() {
    this.continueButton.disabled = this.isStarting || !readCheckpoint();
  }

  setMenuBusy(busy) {
    this.isStarting = busy;
    for (const button of [this.startButton, this.disclosureButton, this.systemButton]) button.disabled = busy;
    this.updateContinue();
  }

  fadeMenu() {
    this.titleElement.style.opacity = '0';
    this.menuElement.classList.add('is-fading-out');
    this.menuElement.style.removeProperty('opacity');
    this.disclosureButton.classList.add('is-fading-out');
  }

  beginStart() {
    if (this.isStarting) return;
    this.setMenuBusy(true);
    this.fadeMenu();
    this.roleSelectionTimer = window.setTimeout(() => {
      this.roleSelectionTimer = null;
      this.manager.transitionTo(new RoleSelectionScene({
        manager: this.manager,
        scene: this.scene,
        camera: this.camera,
        skybox: this.skybox,
        world: this.world,
        dominoes: this.dominoes,
        disposeVisuals: this.disposeVisuals,
        backdrop: this.backdrop,
        campaign: this.campaign
      }));
    }, ROLE_SELECTION_DELAY_MS);
  }

  async continueMatch() {
    if (this.isStarting) return;
    const checkpoint = readCheckpoint();
    if (!checkpoint) {
      this.updateContinue();
      return;
    }
    this.setMenuBusy(true);
    this.menuStatus.textContent = 'Loading saved match…';
    let game;
    try {
      const { createReadyArena } = await import('./ready-arena.js');
      game = await createReadyArena(this.manager, checkpoint.role, { checkpoint });
    } catch {
      this.menuStatus.textContent = 'Unable to load the saved match.';
      this.setMenuBusy(false);
      return;
    }
    this.manager.introMusic.fadeOut();
    this.manager.transitionTo(game);
    this.manager.resize();
  }

  update(delta) {
    this.backdrop.update(delta);
  }

  resize(width, height) {
    this.backdrop.resize(width, height);
  }

  dispose({ preserveScene, preservePhysics }) {
    if (this.roleSelectionTimer !== null) {
      window.clearTimeout(this.roleSelectionTimer);
      this.roleSelectionTimer = null;
    }
    this.disclosureButton.removeEventListener('click', this.openDisclosure);
    this.disclosureCloseButton.removeEventListener('click', this.closeDisclosure);
    this.startButton.removeEventListener('click', this.handleStartClick);
    this.continueButton.removeEventListener('click', this.handleContinueClick);
    this.systemButton.removeEventListener('click', this.openSystemSetup);
    window.removeEventListener('storage', this.handleSaveChange);

    if (!preservePhysics) this.world.dispose();
    if (!preserveScene) {
      this.disposeVisuals();
      this.manager.uiRoot.replaceChildren();
    }
  }
}
