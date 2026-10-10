import { createContext, useContext } from 'react';
import type { Card, SavedDeck } from './types';

export type Tab = 'scan' | 'collection' | 'decks' | 'settings' | 'cube';
export interface Inspection { card: Card; required?: number }
export const NavigationContext = createContext<{
  navigate: (tab: Tab) => void;
  openCard: (card: Card, required?: number) => void;
  openDeck: (deck: SavedDeck) => void;
  openCollection: (card: Card) => void;
}>({ navigate: () => {}, openCard: () => {}, openDeck: () => {}, openCollection: () => {} });
export const useNavigation = () => useContext(NavigationContext);
