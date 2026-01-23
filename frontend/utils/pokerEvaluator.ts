import { Card, Rank, Suit } from '../types';

const RANK_VALUES: Record<Rank, number> = {
  '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, '10': 10,
  'J': 11, 'Q': 12, 'K': 13, 'A': 14
};

type HandRank = 'High Card' | 'Pair' | 'Two Pair' | 'Three of a Kind' | 'Straight' | 'Flush' | 'Full House' | 'Four of a Kind' | 'Straight Flush' | 'Royal Flush';

const HAND_SCORES: Record<HandRank, number> = {
  'High Card': 1,
  'Pair': 2,
  'Two Pair': 3,
  'Three of a Kind': 4,
  'Straight': 5,
  'Flush': 6,
  'Full House': 7,
  'Four of a Kind': 8,
  'Straight Flush': 9,
  'Royal Flush': 10
};

interface EvaluatedHand {
  score: number;
  rankName: HandRank;
  tieBreakers: number[];
}

const getCardValue = (c: Card) => RANK_VALUES[c.rank];

export const evaluateHand = (holeCards: Card[], communityCards: Card[]): EvaluatedHand => {
  const allCards = [...holeCards, ...communityCards];
  if (allCards.length === 0) return { score: 0, rankName: 'High Card', tieBreakers: [] };

  // Sort by value descending
  allCards.sort((a, b) => getCardValue(b) - getCardValue(a));

  const flushSuit = getFlushSuit(allCards);
  const flushCards = flushSuit ? allCards.filter(c => c.suit === flushSuit) : [];
  
  const isStraight = checkStraight(allCards);
  const isStraightFlush = flushSuit ? checkStraight(flushCards) : null;

  // 1. Straight Flush / Royal Flush
  if (isStraightFlush) {
    const high = isStraightFlush[0];
    if (high === 14) return { score: HAND_SCORES['Royal Flush'], rankName: 'Royal Flush', tieBreakers: [] };
    return { score: HAND_SCORES['Straight Flush'], rankName: 'Straight Flush', tieBreakers: [high] };
  }

  // 2. Four of a Kind
  const quads = getMultiples(allCards, 4);
  if (quads.length > 0) {
    const kicker = allCards.find(c => getCardValue(c) !== quads[0]) || allCards[4];
    return { score: HAND_SCORES['Four of a Kind'], rankName: 'Four of a Kind', tieBreakers: [quads[0], getCardValue(kicker)] };
  }

  // 3. Full House
  const trips = getMultiples(allCards, 3);
  const pairs = getMultiples(allCards, 2);
  
  if (trips.length > 0) {
    // If we have two sets of trips, or trips + pair
    const tripVal = trips[0];
    let pairVal = 0;
    
    // Check for a second set of trips acting as the pair
    if (trips.length > 1) {
        pairVal = trips[1];
    } else if (pairs.length > 0) {
        // Filter out the trip value from pairs (shouldn't happen with this logic but safe)
        const validPairs = pairs.filter(p => p !== tripVal);
        if (validPairs.length > 0) pairVal = validPairs[0];
    }

    if (pairVal > 0) {
        return { score: HAND_SCORES['Full House'], rankName: 'Full House', tieBreakers: [tripVal, pairVal] };
    }
  }

  // 4. Flush
  if (flushSuit) {
    return { 
        score: HAND_SCORES['Flush'], 
        rankName: 'Flush', 
        tieBreakers: flushCards.slice(0, 5).map(c => getCardValue(c)) 
    };
  }

  // 5. Straight
  if (isStraight) {
    return { score: HAND_SCORES['Straight'], rankName: 'Straight', tieBreakers: [isStraight[0]] };
  }

  // 6. Three of a Kind
  if (trips.length > 0) {
    const kickers = allCards.filter(c => getCardValue(c) !== trips[0]).slice(0, 2).map(c => getCardValue(c));
    return { score: HAND_SCORES['Three of a Kind'], rankName: 'Three of a Kind', tieBreakers: [trips[0], ...kickers] };
  }

  // 7. Two Pair
  if (pairs.length >= 2) {
    const topPairs = pairs.slice(0, 2);
    const kicker = allCards.find(c => getCardValue(c) !== topPairs[0] && getCardValue(c) !== topPairs[1]);
    return { 
        score: HAND_SCORES['Two Pair'], 
        rankName: 'Two Pair', 
        tieBreakers: [...topPairs, kicker ? getCardValue(kicker) : 0] 
    };
  }

  // 8. Pair
  if (pairs.length === 1) {
    const kickers = allCards.filter(c => getCardValue(c) !== pairs[0]).slice(0, 3).map(c => getCardValue(c));
    return { score: HAND_SCORES['Pair'], rankName: 'Pair', tieBreakers: [pairs[0], ...kickers] };
  }

  // 9. High Card
  return { 
    score: HAND_SCORES['High Card'], 
    rankName: 'High Card', 
    tieBreakers: allCards.slice(0, 5).map(c => getCardValue(c)) 
  };
};

// Helpers
function getFlushSuit(cards: Card[]): Suit | null {
  const counts: Record<string, number> = { hearts: 0, diamonds: 0, clubs: 0, spades: 0 };
  for (const c of cards) counts[c.suit]++;
  for (const suit in counts) {
    if (counts[suit] >= 5) return suit as Suit;
  }
  return null;
}

function checkStraight(cards: Card[]): number[] | null {
  const uniqueValues = Array.from(new Set(cards.map(c => getCardValue(c)))).sort((a, b) => b - a);
  // Handle Ace low straight (5,4,3,2,A)
  if (uniqueValues.includes(14)) uniqueValues.push(1);
  
  let streak = 0;
  for (let i = 0; i < uniqueValues.length - 1; i++) {
    if (uniqueValues[i] - uniqueValues[i+1] === 1) {
      streak++;
      if (streak >= 4) {
        // Found straight, return the high card
        return [uniqueValues[i - 3]];
      }
    } else {
      streak = 0;
    }
  }
  return null;
}

function getMultiples(cards: Card[], count: number): number[] {
  const counts: Record<number, number> = {};
  for (const c of cards) {
    const val = getCardValue(c);
    counts[val] = (counts[val] || 0) + 1;
  }
  return Object.keys(counts)
    .map(Number)
    .filter(val => counts[val] === count)
    .sort((a, b) => b - a);
}
