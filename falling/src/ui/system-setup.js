import biomes from '../data/biomes.json';
import { createCampaign, DEFAULT_SETTINGS, generateSystem, orbitRadius } from '../game/system-config.js';

function drawOverview(canvas, system) {
  const context = canvas.getContext('2d');
  if (!context) return;
  const center = canvas.width / 2;
  const maximum = Math.max(...system.planets.map(({ orbit }) => orbit));
  const scale = (center - 24) / orbitRadius(maximum, maximum);
  const disk = (x, y, radius, fill, stroke) => {
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    if (fill) {
      context.fillStyle = fill;
      context.fill();
    }
    if (stroke) {
      context.strokeStyle = stroke;
      context.stroke();
    }
  };
  context.fillStyle = '#090f1a';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.strokeStyle = '#152437';
  context.beginPath();
  for (let offset = 20; offset < canvas.width; offset += 20) {
    context.moveTo(offset, 0);
    context.lineTo(offset, canvas.height);
    context.moveTo(0, offset);
    context.lineTo(canvas.width, offset);
  }
  context.stroke();
  const points = system.planets.map((planet) => {
    const radius = orbitRadius(planet.orbit, maximum) * scale;
    return { planet, radius, x: center + Math.cos(planet.start) * radius,
      y: center + Math.sin(planet.start) * radius };
  });
  for (const { radius } of points) disk(center, center, radius, null, '#486071');
  disk(center, center, 20, '#dfb56e29');
  disk(center, center, 10, '#ffe4a0');
  for (const { planet, x, y } of points) disk(x, y, Math.max(4, planet.size * 5), biomes[planet.type].color, '#ddedf4');
}

export class SystemSetup {
  constructor(dialog, onApply) {
    this.dialog = dialog;
    this.onApply = onApply;
    this.form = dialog.querySelector('form');
    this.fields = this.form.elements;
    this.canvas = dialog.querySelector('canvas');
    this.name = dialog.querySelector('.system-setup-name');
    this.summary = dialog.querySelector('.system-setup-summary');
    this.legend = dialog.querySelector('.system-setup-legend');
    dialog.querySelector('.system-setup-generate').addEventListener('click', () => this.generate(true));
    dialog.querySelector('.system-setup-reset').addEventListener('click', () => this.setDraft(createCampaign()));
    dialog.querySelector('.system-setup-cancel').addEventListener('click', () => dialog.close());
    this.fields.count.addEventListener('change', () => this.generate(false));
    this.fields.seed.addEventListener('change', () => this.generate(true));
    this.form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (this.generationInputs !== this.inputsKey()) this.generate(false);
      if (!this.form.reportValidity()) return;
      this.onApply({ systemData: this.system, seedInput: this.fields.seed.value, settings: {
        protectEnergy: this.fields.protectEnergy.valueAsNumber,
        destroyEnergy: this.fields.destroyEnergy.valueAsNumber,
        protectHealth: this.fields.protectHealth.valueAsNumber,
        destroyHealth: this.fields.destroyHealth.valueAsNumber,
        decayFraction: this.fields.decay.valueAsNumber / 100,
        cannonSeconds: this.fields.cannonSeconds.valueAsNumber,
        enemyAi: this.fields.enemyAi.checked,
        difficulty: this.fields.difficulty.value
      } });
      dialog.close();
    });
  }

  inputsKey() { return `${this.fields.count.value}/${this.fields.seed.value}`; }

  open(campaign) {
    this.setDraft(campaign);
    this.dialog.showModal();
  }

  setDraft({ systemData, settings, seedInput }) {
    this.system = systemData;
    this.fields.count.value = String(systemData.planets.length);
    this.fields.seed.value = seedInput;
    this.fields.protectEnergy.value = String(settings.protectEnergy);
    this.fields.destroyEnergy.value = String(settings.destroyEnergy);
    this.fields.protectHealth.value = String(settings.protectHealth);
    this.fields.destroyHealth.value = String(settings.destroyHealth);
    this.fields.decay.value = String(Math.round(settings.decayFraction * 100));
    this.fields.cannonSeconds.value = String(settings.cannonSeconds);
    this.fields.enemyAi.checked = settings.enemyAi;
    this.fields.difficulty.value = settings.difficulty ?? DEFAULT_SETTINGS.difficulty;
    this.generationInputs = this.inputsKey();
    this.render();
  }

  generate(newSeed) {
    if (!this.fields.count.reportValidity() || !this.fields.seed.reportValidity()) return;
    const seed = this.fields.seed.value ? this.fields.seed.valueAsNumber : newSeed ? undefined : this.system.seed;
    this.system = generateSystem(this.fields.count.valueAsNumber, seed);
    this.generationInputs = this.inputsKey();
    this.render();
  }

  render() {
    const { system, seed, planets } = this.system;
    this.name.textContent = system;
    const count = `${planets.length} ${planets.length === 1 ? 'planet' : 'planets'}`;
    this.summary.textContent = `${count} · Seed ${seed}`;
    this.canvas.setAttribute('aria-label', `Top-down preview of ${system}, ${count}`);
    const labels = [...new Set(planets.map(({ type }) => type))].map((type) => {
      const label = document.createElement('span');
      label.style.setProperty('--biome', biomes[type].color);
      label.textContent = type;
      return label;
    });
    this.legend.replaceChildren(...labels);
    drawOverview(this.canvas, this.system);
  }
}
