import * as THREE from 'three';
import roleSelectionMarkup from '../ui/role-selection.html?raw';
import { DEFAULT_ROLE_PROMPT, ROLES } from '../data/roles.js';
import { FallingBackdrop } from './falling-backdrop.js';
import { GameScene } from './game-scene.js';

const ROLE_HIGHLIGHT_RESPONSE = 5;

export class RoleSelectionScene {
  constructor(state) {
    this.manager = state.manager;
    this.scene = state.scene;
    this.camera = state.camera;
    this.skybox = state.skybox;
    this.world = state.world;
    this.dominoes = state.dominoes;
    this.disposeVisuals = state.disposeVisuals;
    this.backdrop = state.backdrop ?? new FallingBackdrop(state);
    this.campaign = state.campaign;
    this.selectedRole = null;
    this.isConfirmed = false;
  }

  enter() {
    this.manager.uiRoot.innerHTML = roleSelectionMarkup;
    this.roleSelection = this.manager.uiRoot.querySelector('.role-selection');
    this.roleDescription = this.manager.uiRoot.querySelector('.role-description');
    this.creatorButton = this.manager.uiRoot.querySelector('.role-creator');
    this.destroyerButton = this.manager.uiRoot.querySelector('.role-destroyer');
    this.confirmButton = this.manager.uiRoot.querySelector('.role-confirm');
    this.tutorialToggle = this.manager.uiRoot.querySelector('.role-tutorial-toggle');

    const finalDomino = this.dominoes[this.dominoes.length - 1];
    this.edgeGeometry = new THREE.EdgesGeometry(finalDomino.mesh.geometry);
    this.edgeMaterial = new THREE.LineBasicMaterial({
      color: ROLES.creator.edgeColor,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false
    });
    this.edgeHighlight = new THREE.LineSegments(this.edgeGeometry, this.edgeMaterial);
    this.edgeHighlight.scale.setScalar(1.004);
    this.edgeHighlight.renderOrder = 1;
    finalDomino.mesh.add(this.edgeHighlight);
    this.targetEdgeColor = new THREE.Color(ROLES.creator.edgeColor);
    this.edgeOpacity = 0;
    this.highlightTime = 0;
    this.isHighlightActive = false;

    this.highlightCreator = () => {
      if (this.selectedRole === null) this.setRoleHighlight('creator');
    };
    this.highlightDestroyer = () => {
      if (this.selectedRole === null) this.setRoleHighlight('destroyer');
    };
    this.clearRoleHighlight = () => {
      if (this.selectedRole === null) this.setRoleHighlight(null);
    };
    this.selectCreator = () => this.selectRole('creator');
    this.selectDestroyer = () => this.selectRole('destroyer');
    this.handleConfirmClick = () => this.confirmRole();

    this.confirmButton.addEventListener('click', this.handleConfirmClick);
    this.creatorButton.addEventListener('mouseenter', this.highlightCreator);
    this.creatorButton.addEventListener('mouseleave', this.clearRoleHighlight);
    this.creatorButton.addEventListener('focus', this.highlightCreator);
    this.creatorButton.addEventListener('blur', this.clearRoleHighlight);
    this.creatorButton.addEventListener('click', this.selectCreator);
    this.destroyerButton.addEventListener('mouseenter', this.highlightDestroyer);
    this.destroyerButton.addEventListener('mouseleave', this.clearRoleHighlight);
    this.destroyerButton.addEventListener('focus', this.highlightDestroyer);
    this.destroyerButton.addEventListener('blur', this.clearRoleHighlight);
    this.destroyerButton.addEventListener('click', this.selectDestroyer);

    this.roleSelection.hidden = false;
    this.roleSelection.setAttribute('aria-hidden', 'false');
    this.roleDescription.setAttribute('aria-hidden', 'false');
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        this.roleSelection.classList.add('is-visible');
        this.roleDescription.classList.add('is-visible');
      });
    });
  }

  selectRole(role) {
    if (this.isConfirmed) return;
    this.selectedRole = role;
    this.manager.introMusic.selectRole(role);
    this.setRoleHighlight(role);
    this.roleSelection.classList.add('has-selection');
    this.creatorButton.classList.toggle('is-selected', role === 'creator');
    this.destroyerButton.classList.toggle('is-selected', role === 'destroyer');
    this.creatorButton.setAttribute('aria-pressed', String(role === 'creator'));
    this.destroyerButton.setAttribute('aria-pressed', String(role === 'destroyer'));

    if (this.confirmButton.hidden) {
      this.confirmButton.hidden = false;
      this.confirmButton.setAttribute('aria-hidden', 'false');
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          this.confirmButton.classList.add('is-visible');
        });
      });
    }
  }

  confirmRole() {
    if (this.selectedRole === null || this.isConfirmed) return;
    this.isConfirmed = true;
    this.confirmButton.disabled = true;
    this.confirmButton.blur();
    this.manager.uiRoot.inert = true;
    this.manager.uiRoot.classList.add('is-confirmed');
    this.manager.transitionTo(new GameScene({
      manager: this.manager,
      scene: this.scene,
      camera: this.camera,
      skybox: this.skybox,
      world: this.world,
      dominoes: this.dominoes,
      disposeVisuals: this.disposeVisuals,
      backdrop: this.backdrop,
      selectedRole: this.selectedRole,
      tutorialEnabled: this.tutorialToggle.checked,
      campaign: this.campaign
    }));
  }

  setRoleHighlight(role) {
    this.isHighlightActive = role !== null;
    this.roleDescription.classList.toggle('is-destroyer', role === 'destroyer');

    const config = role ? ROLES[role] : null;
    if (!config) {
      this.roleDescription.textContent = DEFAULT_ROLE_PROMPT;
      return;
    }

    this.targetEdgeColor.set(config.edgeColor);
    const quote = document.createElement('blockquote');
    quote.className = 'role-quote';
    const quoteContent = document.createElement('p');
    quoteContent.textContent = config.quote;
    const attribution = document.createElement('cite');
    attribution.textContent = `- ${config.attribution}`;
    quote.append(quoteContent, attribution);

    const narrative = config.paragraphs.map((text) => {
      const paragraph = document.createElement('p');
      paragraph.className = 'role-narrative';
      paragraph.textContent = text;
      return paragraph;
    });
    this.roleDescription.replaceChildren(quote, ...narrative);
    this.roleDescription.scrollTop = 0;
  }

  update(delta) {
    this.backdrop.update(delta);
    this.updateRoleHighlight(delta);
  }

  updateRoleHighlight(delta) {
    const response = 1 - Math.exp(-delta * ROLE_HIGHLIGHT_RESPONSE);
    this.highlightTime += delta;
    this.edgeMaterial.color.lerp(this.targetEdgeColor, response);
    this.edgeOpacity = THREE.MathUtils.damp(
      this.edgeOpacity,
      this.isHighlightActive ? 0.9 : 0,
      ROLE_HIGHLIGHT_RESPONSE,
      delta
    );
    const flicker = THREE.MathUtils.clamp(
      0.74 + 0.17 * Math.sin(this.highlightTime * 5.5)
        + 0.06 * Math.sin(this.highlightTime * 8),
      0.48,
      0.98
    );
    this.edgeMaterial.opacity = this.edgeOpacity * flicker;
  }

  resize(width, height) {
    this.backdrop.resize(width, height);
  }

  dispose({ preserveScene, preservePhysics }) {
    this.confirmButton.removeEventListener('click', this.handleConfirmClick);
    this.creatorButton.removeEventListener('mouseenter', this.highlightCreator);
    this.creatorButton.removeEventListener('mouseleave', this.clearRoleHighlight);
    this.creatorButton.removeEventListener('focus', this.highlightCreator);
    this.creatorButton.removeEventListener('blur', this.clearRoleHighlight);
    this.creatorButton.removeEventListener('click', this.selectCreator);
    this.destroyerButton.removeEventListener('mouseenter', this.highlightDestroyer);
    this.destroyerButton.removeEventListener('mouseleave', this.clearRoleHighlight);
    this.destroyerButton.removeEventListener('focus', this.highlightDestroyer);
    this.destroyerButton.removeEventListener('blur', this.clearRoleHighlight);
    this.destroyerButton.removeEventListener('click', this.selectDestroyer);
    this.edgeHighlight.removeFromParent();
    this.edgeGeometry.dispose();
    this.edgeMaterial.dispose();

    if (!preservePhysics) this.world.dispose();
    if (!preserveScene) {
      this.disposeVisuals();
      this.manager.uiRoot.replaceChildren();
    }
  }
}
