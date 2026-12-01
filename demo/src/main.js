import { DominoGame } from './domino-game.js';
import './style.css';

const game = new DominoGame();
game.initialize().catch((error) => game.reportInitializationError(error));
