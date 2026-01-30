export type Suit = 'hearts' | 'diamonds' | 'clubs' | 'spades';
export type Rank = '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | 'J' | 'Q' | 'K' | 'A';

export interface Card {
  rank: Rank;
  suit: Suit;
}

export interface Player {
  id: string;
  name: string;
  chips: number;
  avatar: string; // Color hex or image url
  position: number; // 0-5 mapping around table
  isActive: boolean;
  isFolded: boolean;
  isDealer: boolean;
  isAllIn: boolean;
  currentBet: number;
  hasActed?: boolean;
  cards?: Card[]; // Only visible if it's the main player or showdown
  handDescription?: string; // e.g. "Two Pair"
}

export interface GameState {
  id: string;
  pot: number;
  communityCards: Card[];
  encryptedCommunityCards?: number;
  players: Player[];
  currentPlayerId: string;
  dealerIndex: number;
  currentBet: number; // The amount to call
  minRaise: number;
  stage: 'preflop' | 'flop' | 'turn' | 'river' | 'showdown';
  winners?: string[]; // IDs of winners
  deck?: Card[]; // Internal state, simplified for frontend passing
  lastAction?: string; // Description of last move for UI
}

export type BetAction = 'fold' | 'check' | 'call' | 'raise';
