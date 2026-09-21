import { generateCube } from './cube';
import type { Card, Cube } from '../types';
self.onmessage = (event: MessageEvent<{ cube: Cube; cards: Card[] }>) => {
  try { self.postMessage({ cards: generateCube(event.data.cube, event.data.cards) }); }
  catch (error) { self.postMessage({ error: error instanceof Error ? error.message : String(error) }); }
};
