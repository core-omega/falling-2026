import { SceneManager } from './scene-manager.js';
import './style.css';
import './styles/console.css';
import './styles/planet-status.css';
import './styles/course.css';
import './styles/strategic-events.css';
import './styles/strategic-track.css';
import './styles/tutorial.css';
import './styles/mobile-map.css';

const canvasRoot = document.querySelector('#canvas-root');
const uiRoot = document.querySelector('#ui-root');

if (!canvasRoot || !uiRoot) {
  throw new Error('Falling requires canvas and UI roots.');
}

async function startGame() {
  const game = new SceneManager(canvasRoot, uiRoot);
  window.addEventListener('beforeunload', () => game.dispose());
  await game.start();
}

startGame().catch((error) => {
  console.error('Unable to start Falling.', error);
  uiRoot.innerHTML = '<p class="fatal-error">Couldn’t start the game. Reload the page or check the browser console.</p>';
});
