const CONSOLE_SLIDE_DURATION = 0.85;
const CONSOLE_SETTLE_DELAY = 1.25;
const CONSOLE_CLEAR_LINE_DURATION = 0.2;
const CONSOLE_TYPING_RATE = 38;
const CONSOLE_STARTUP_LINE = 'Initiating CosmOS v0.7.2 ...';
const CONSOLE_WELCOME_PROMPT = 'Welcome!  User:';
const EVENT_HISTORY_LENGTH = 3;
export class StartupConsole {
  constructor(root, selectedRole, onComplete) {
    this.root = root;
    this.selectedRole = selectedRole;
    this.onComplete = onComplete;
    this.consoleStepIndex = 0;
    this.consoleElapsed = 0;
    this.consoleSequenceElapsed = 0;
    this.consoleClear = null;
    this.finished = false;
    this.hasEvents = false;
    this.createConsole();
  }

  createConsole() {
    const consoleWindow = document.createElement('section');
    consoleWindow.className = 'cosmos-console';
    consoleWindow.setAttribute('aria-label', 'CosmOS startup console');
    const titleBar = document.createElement('div');
    titleBar.className = 'cosmos-console__titlebar';
    const indicator = document.createElement('span');
    indicator.className = 'cosmos-console__indicator';
    indicator.setAttribute('aria-hidden', 'true');
    const title = document.createElement('strong');
    title.textContent = 'CosmOS';
    this.consoleMode = document.createElement('span');
    this.consoleMode.className = 'cosmos-console__mode';
    this.consoleMode.textContent = 'Startup';
    titleBar.append(indicator, title, this.consoleMode);

    const terminal = document.createElement('div');
    terminal.className = 'cosmos-console__terminal';
    const output = document.createElement('div');
    output.className = 'cosmos-console__output';
    const cursor = document.createElement('span');
    cursor.className = 'cosmos-console__cursor';
    cursor.setAttribute('aria-hidden', 'true');
    terminal.appendChild(output);
    consoleWindow.append(titleBar, terminal);
    this.root.appendChild(consoleWindow);
    this.consoleWindow = consoleWindow;
    this.consoleOutput = output;
    this.consoleCursor = cursor;
    this.consoleSteps = this.buildConsoleSteps();
  }

  updateConsole(delta) {
    if (!this.consoleWindow || this.finished) return;
    this.consoleElapsed = Math.min(this.consoleElapsed + delta, CONSOLE_SLIDE_DURATION);
    const slideProgress = this.consoleElapsed / CONSOLE_SLIDE_DURATION;
    const easedProgress = slideProgress * slideProgress * (3 - 2 * slideProgress);
    this.consoleWindow.style.transform = `translate(-50%, ${(easedProgress - 1) * 110}%)`;
    if (slideProgress < 1) return;

    if (this.consoleClear) {
      this.updateConsoleClear(delta);
      return;
    }
    this.updateConsoleTranscript(delta);
  }

  buildConsoleSteps() {
    const steps = [
      { text: CONSOLE_STARTUP_LINE, speed: CONSOLE_TYPING_RATE },
      { wait: 0.45 },
      { text: CONSOLE_WELCOME_PROMPT, speed: CONSOLE_TYPING_RATE },
      { text: ` ${this.selectedRole === 'creator' ? 'shield' : 'root'}`, speed: 12, sameLine: true }
    ];

    if (this.selectedRole === 'creator') {
      steps.push(
        { wait: 0.35 },
        { text: 'Password:', speed: CONSOLE_TYPING_RATE },
        { text: ' ****', speed: 8, sameLine: true },
        { wait: 0.45 },
        { text: 'Authenticating...', speed: CONSOLE_TYPING_RATE },
        { wait: 0.65 },
        { text: 'Login successful.', speed: CONSOLE_TYPING_RATE }
      );
    } else {
      steps.push(
        { wait: 0.4 },
        {
          text: [
            '$\\x3b\\x63\\x61\\x74\\x20\\x2f\\x65\\x74\\x63\\x2f\\x70\\x61\\x73\\x73\\x77\\x64',
            '********',
            'sysctl -w cosmos.core.unlock=1',
            'chainload < pull http://cosmos.universal/destroyer/baseline.img'
          ].join('\n'),
          speed: 100,
          paste: true
        },
        { wait: 0.45 },
        { text: 'Welcome, Administrator.  Initializing interface ...', speed: 48, corrupt: true }
      );
    }

    return steps;
  }

  updateConsoleTranscript(delta) {
    if (this.consoleStepIndex >= this.consoleSteps.length) {
      this.consoleSequenceElapsed += delta;
      if (this.consoleSequenceElapsed >= CONSOLE_SETTLE_DELAY) this.beginConsoleClear();
      return;
    }

    let remaining = delta;
    while (remaining > 0 && this.consoleStepIndex < this.consoleSteps.length) {
      const step = this.consoleSteps[this.consoleStepIndex];
      if (step.wait !== undefined) {
        const waitRemaining = step.waitRemaining ?? step.wait;
        const elapsed = Math.min(remaining, waitRemaining);
        step.waitRemaining = waitRemaining - elapsed;
        remaining -= elapsed;
        if (step.waitRemaining <= 0) {
          this.consoleStepIndex += 1;
          continue;
        }
        return;
      }

      if (step.elapsed === undefined) this.beginConsoleStep(step);
      const duration = step.text.length / step.speed;
      const elapsedBefore = step.elapsed;
      step.elapsed = Math.min(elapsedBefore + remaining, duration);
      const visibleCharacters = Math.floor(step.elapsed * step.speed);
      if (visibleCharacters > step.visibleCharacters) {
        this.consoleActiveText.textContent += step.text.slice(
          step.visibleCharacters,
          visibleCharacters
        );
        step.visibleCharacters = visibleCharacters;
        this.consoleOutput.scrollTop = this.consoleOutput.scrollHeight;
      }
      remaining -= step.elapsed - elapsedBefore;

      if (step.elapsed >= duration) {
        if (step.paste) this.consoleWindow.classList.remove('cosmos-console--pasting');
        this.consoleStepIndex += 1;
        continue;
      }
      return;
    }
  }

  beginConsoleClear() {
    const lines = Array.from(
      this.consoleOutput.querySelectorAll('.cosmos-console__line')
    );
    const linesToClear = lines.slice(0, -1).map((element) => ({
      element,
      height: element.offsetHeight
    }));

    if (linesToClear.length === 0) {
      this.finishConsoleClear();
      return;
    }

    this.consoleClear = { lines: linesToClear, index: 0, elapsed: 0 };
  }

  updateConsoleClear(delta) {
    const current = this.consoleClear.lines[this.consoleClear.index];
    this.consoleClear.elapsed = Math.min(
      this.consoleClear.elapsed + delta,
      CONSOLE_CLEAR_LINE_DURATION
    );
    const progress = this.consoleClear.elapsed / CONSOLE_CLEAR_LINE_DURATION;
    current.element.style.maxHeight = `${current.height * (1 - progress)}px`;
    current.element.style.minHeight = '0';
    current.element.style.margin = '0';
    current.element.style.overflow = 'hidden';
    current.element.style.opacity = String(1 - progress);
    current.element.style.transform = `translateY(${-8 * progress}px)`;

    if (progress < 1) return;
    current.element.remove();
    this.consoleClear.index += 1;
    this.consoleClear.elapsed = 0;
    if (this.consoleClear.index >= this.consoleClear.lines.length) {
      this.finishConsoleClear();
    }
  }

  finishConsoleClear() {
    this.consoleClear = null;
    this.consoleWindow.classList.add('cosmos-console--settled');
    this.consoleWindow.style.transform = '';
    this.consoleWindow.setAttribute('aria-label', 'CosmOS event log');
    this.consoleMode.textContent = 'Event log';
    this.consoleOutput.setAttribute('role', 'log');
    this.consoleOutput.setAttribute('aria-relevant', 'additions');
    this.finished = true;
    this.onComplete();
  }

  beginConsoleStep(step) {
    step.elapsed = 0;
    step.visibleCharacters = 0;
    if (!step.sameLine) {
      this.consoleCursor.remove();
      const line = document.createElement('p');
      line.className = 'cosmos-console__line';
      this.consoleActiveText = document.createElement('span');
      this.consoleActiveText.className = 'cosmos-console__text';
      line.append(this.consoleActiveText, this.consoleCursor);
      this.consoleOutput.appendChild(line);
    }
    if (step.paste) this.consoleWindow.classList.add('cosmos-console--pasting');
    if (step.corrupt) this.consoleWindow.classList.add('cosmos-console--corrupted');
  }

  update(delta) { this.updateConsole(delta); }

  log(message, { channel = 'System', notable = false } = {}) {
    if (!this.finished) return;
    if (!this.hasEvents) {
      this.consoleOutput.replaceChildren();
      this.hasEvents = true;
    }
    const line = document.createElement('p');
    line.className = `cosmos-console__entry${notable ? ' is-notable' : ''}`;
    const label = document.createElement('span');
    label.className = 'cosmos-console__channel';
    label.textContent = channel;
    const content = document.createElement('span');
    content.textContent = message;
    line.append(label, content);
    this.consoleOutput.appendChild(line);
    while (this.consoleOutput.children.length > EVENT_HISTORY_LENGTH) {
      this.consoleOutput.firstElementChild.remove();
    }
  }

  dispose() { this.consoleWindow.remove(); }
}
