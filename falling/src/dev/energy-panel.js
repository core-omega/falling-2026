export function createEnergyPanel(root, economy, onChange, onSwitchRole, onToggleOpponent) {
  const panel = document.createElement('form');
  panel.className = 'developer-energy';
  panel.dataset.developerPanel = 'true';
  panel.setAttribute('aria-label', 'Developer energy controls');
  const label = document.createElement('label');
  label.textContent = 'DEV · Add energy';
  const input = document.createElement('input');
  input.type = 'number';
  input.min = '1';
  input.max = String(Number.MAX_SAFE_INTEGER);
  input.step = '1';
  input.value = '1000';
  input.setAttribute('aria-label', 'Energy amount');
  const add = document.createElement('button');
  add.type = 'submit';
  add.textContent = 'Add';
  const status = document.createElement('span');
  status.className = 'developer-energy__status';
  status.setAttribute('role', 'status');
  panel.addEventListener('submit', (event) => {
    event.preventDefault();
    const amount = input.valueAsNumber;
    if (!Number.isSafeInteger(amount) || amount <= 0
      || economy.balance + amount > Number.MAX_SAFE_INTEGER) {
      status.textContent = 'Enter a positive whole amount within the safe number range.';
      return;
    }
    economy.balance += amount;
    status.textContent = `Added ${amount.toLocaleString()} energy.`;
    onChange();
  });
  label.appendChild(input);
  panel.append(label, add, status);
  const switchRole = document.createElement('button');
  switchRole.type = 'button';
  switchRole.dataset.switchRole = '';
  switchRole.addEventListener('click', () => onSwitchRole(switchRole));
  const toggleOpponent = document.createElement('button');
  toggleOpponent.type = 'button';
  toggleOpponent.dataset.toggleOpponent = '';
  toggleOpponent.setAttribute('aria-pressed', 'false');
  toggleOpponent.textContent = 'Enable map AI';
  toggleOpponent.addEventListener('click', () => {
    const enabled = toggleOpponent.getAttribute('aria-pressed') !== 'true';
    onToggleOpponent(enabled);
    toggleOpponent.setAttribute('aria-pressed', String(enabled));
    toggleOpponent.textContent = enabled ? 'Disable map AI' : 'Enable map AI';
  });
  panel.append(switchRole, toggleOpponent);
  root.appendChild(panel);
  return panel;
}
