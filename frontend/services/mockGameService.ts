import { GameState, Player, Card, Suit, Rank, BetAction } from '../types';
import { evaluateHand } from '../utils/pokerEvaluator';

// --- Constants & Config ---
const SUITS: Suit[] = ['hearts', 'diamonds', 'clubs', 'spades'];
const RANKS: Rank[] = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const SMALL_BLIND = 25;
const BIG_BLIND = 50;

// --- Deck Management ---
export const generateDeck = (): Card[] => {
    const deck: Card[] = [];
    SUITS.forEach(suit => {
        RANKS.forEach(rank => {
            deck.push({ suit, rank });
        });
    });
    // Fisher-Yates shuffle
    for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    return deck;
};

// --- Initialization ---
export const initializeLobby = (): GameState => {
    // Initial dummy players with realistic avatars
    const players: Player[] = [
        { 
            id: 'player-1', 
            name: 'Hero', 
            chips: 5000, 
            avatar: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?q=80&w=200&auto=format&fit=crop', // Male Portrait
            position: 0, 
            isActive: true, 
            isFolded: false, 
            isDealer: false, 
            isAllIn: false, 
            currentBet: 0,
            hasActed: false,
            cards: [] 
        },
        { 
            id: 'player-2', 
            name: 'Viper', 
            chips: 5000, 
            avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?q=80&w=200&auto=format&fit=crop', // Female Model
            position: 1, 
            isActive: false, 
            isFolded: false, 
            isDealer: false, 
            isAllIn: false, 
            currentBet: 0,
            hasActed: false,
            cards: [] 
        },
        { 
            id: 'player-3', 
            name: 'Glitch', 
            chips: 5000, 
            avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?q=80&w=200&auto=format&fit=crop', // Male Portrait
            position: 2, 
            isActive: false, 
            isFolded: false, 
            isDealer: false, 
            isAllIn: false, 
            currentBet: 0,
            hasActed: false,
            cards: [] 
        },
        { 
            id: 'player-4', 
            name: 'Nova', 
            chips: 5000, 
            avatar: 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?q=80&w=200&auto=format&fit=crop', // Female Portrait
            position: 3, 
            isActive: false, 
            isFolded: false, 
            isDealer: true, 
            isAllIn: false, 
            currentBet: 0,
            hasActed: false,
            cards: [] 
        }
    ];

    return {
        id: 'game-1',
        pot: 0,
        communityCards: [],
        encryptedCommunityCards: 0,
        players: players.map(player => ({
            ...player,
            cards: [],
            currentBet: 0,
            isActive: false,
            isFolded: false,
            isAllIn: false,
            isDealer: player.isDealer ?? false
        })),
        currentPlayerId: players[0]?.id ?? '',
        dealerIndex: 3, // Starts at 3 so it moves to 0 next
        currentBet: 0,
        minRaise: BIG_BLIND,
        stage: 'preflop',
        winners: undefined,
        deck: [],
        lastAction: 'Waiting to start'
    };
};

export const initializeGame = (): GameState => {
    return startNewHand(initializeLobby());
};

export const startNewHand = (prev: GameState): GameState => {
    const deck = generateDeck();
    const dealerIdx = (prev.dealerIndex + 1) % prev.players.length;
    
    // Reset players
    const players = prev.players.map(p => ({
        ...p,
        isActive: false,
        isFolded: p.chips <= 0, // Out of game if 0 chips
        isAllIn: false,
        isDealer: false,
        currentBet: 0,
        hasActed: false,
        cards: [deck.pop()!, deck.pop()!] as Card[],
        handDescription: undefined
    }));

    if (players.filter(p => !p.isFolded).length < 2) {
        // Not enough players
        return { ...prev, lastAction: 'Game Over' };
    }

    players[dealerIdx].isDealer = true;

    // Blinds
    const sbIdx = (dealerIdx + 1) % players.length;
    const bbIdx = (dealerIdx + 2) % players.length;
    
    // Determine First Player (UTG)
    let currentIdx = (bbIdx + 1) % players.length;
    
    // Post SB
    let pot = 0;
    const sbPlayer = players[sbIdx];
    const sbAmt = Math.min(sbPlayer.chips, SMALL_BLIND);
    sbPlayer.chips -= sbAmt;
    sbPlayer.currentBet = sbAmt;
    if(sbPlayer.chips === 0) sbPlayer.isAllIn = true;
    pot += sbAmt;

    // Post BB
    const bbPlayer = players[bbIdx];
    const bbAmt = Math.min(bbPlayer.chips, BIG_BLIND);
    bbPlayer.chips -= bbAmt;
    bbPlayer.currentBet = bbAmt;
    if(bbPlayer.chips === 0) bbPlayer.isAllIn = true;
    pot += bbAmt;

    players[currentIdx].isActive = true;

    return {
        ...prev,
        deck,
        players,
        communityCards: [],
        encryptedCommunityCards: 0,
        pot,
        dealerIndex: dealerIdx,
        currentPlayerId: players[currentIdx].id,
        currentBet: BIG_BLIND,
        minRaise: BIG_BLIND,
        stage: 'preflop',
        winners: undefined,
        lastAction: 'New Hand Dealt'
    };
};

// --- Action Handling ---

export const handlePlayerAction = (state: GameState, playerId: string, action: BetAction, amount: number = 0): GameState => {
    let newState = { ...state };
    const playerIdx = newState.players.findIndex(p => p.id === playerId);
    if (playerIdx === -1) return state;

    const player = newState.players[playerIdx];
    
    // Process Action
    if (action === 'fold') {
        player.isFolded = true;
        player.isActive = false;
        newState.lastAction = `${player.name} Folded`;
    } 
    else if (action === 'check') {
        // Can only check if currentBet == player.currentBet
        newState.lastAction = `${player.name} Checked`;
    } 
    else if (action === 'call') {
        const toCall = newState.currentBet - player.currentBet;
        const actualCall = Math.min(toCall, player.chips);
        player.chips -= actualCall;
        player.currentBet += actualCall;
        newState.pot += actualCall;
        if (player.chips === 0) player.isAllIn = true;
        newState.lastAction = `${player.name} Called ${actualCall}`;
    } 
    else if (action === 'raise') {
        const totalBet = amount; // Amount is the target total bet
        const added = totalBet - player.currentBet;
        if (added > player.chips) return state; // Invalid

        player.chips -= added;
        player.currentBet = totalBet;
        newState.pot += added;
        
        const raiseAmt = totalBet - newState.currentBet;
        if (raiseAmt > 0) newState.minRaise = raiseAmt;
        newState.currentBet = totalBet;
        
        if (player.chips === 0) player.isAllIn = true;
        
        // Re-open betting for others? Simplified: yes
        // In a real engine, we'd track who has acted.
        newState.lastAction = `${player.name} Raised to ${totalBet}`;
        newState.players.forEach(p => {
            if (!p.isFolded && !p.isAllIn && p.id !== player.id) {
                p.hasActed = false;
            }
        });
    }

    player.isActive = false;
    player.hasActed = true;

    // Check if Round Complete
    // A round is complete if all non-folded players have bet == currentBet (or are all-in) 
    // AND everyone has had a chance to act (simplified here by checking if the next person is the one who raised?)
    // For simplicity: We iterate until we find someone who hasn't folded/all-in and needs to act, OR we switch streets.
    // NOTE: This simplified logic assumes simple rotation. Real poker state machines are complex.
    
    // Find next active player
    let nextIdx = (playerIdx + 1) % newState.players.length;
    let loopCount = 0;
    
    // Find next candidate
    while (
        (newState.players[nextIdx].isFolded || newState.players[nextIdx].isAllIn) && 
        loopCount < newState.players.length
    ) {
        nextIdx = (nextIdx + 1) % newState.players.length;
        loopCount++;
    }

    const activePlayers = newState.players.filter(p => !p.isFolded && !p.isAllIn);
    const validPlayers = newState.players.filter(p => !p.isFolded);
    
    // If only one player left, they win immediately
    if (validPlayers.length === 1) {
        return resolveShowdown(newState, true); // Early win
    }

    // Logic to detect end of betting round:
    // If everyone matches currentBet (or is all in), go to next street.
    const bettingPlayers = newState.players.filter(p => !p.isFolded && !p.isAllIn);
    const unmatched = bettingPlayers.some(p => p.currentBet < newState.currentBet);
    const everyoneActed = bettingPlayers.length === 0
        ? true
        : bettingPlayers.every(p => p.hasActed);
    
    // Also need to ensure everyone acted at least once (omitted for brevity, handled by 'raise' resetting action flag in full engines)
    // We'll assume if we circle back to a player who has already matched the bet, the round ends.
    // For this mock, we'll check: if (action wasn't raise) and (next player has already matched bet), round over.
    
    const nextPlayer = newState.players[nextIdx];
    const isRoundOver = !unmatched && everyoneActed;

    if (isRoundOver) {
        return advanceStreet(newState);
    } else {
        newState.players[nextIdx].isActive = true;
        newState.currentPlayerId = newState.players[nextIdx].id;
        return newState;
    }
};

export const runItOutStep = (state: GameState): GameState => {
    return advanceStreet(state);
};

const advanceStreet = (state: GameState): GameState => {
    let newState = { ...state };
    const { stage, deck } = newState;

    // Clear active flags before picking next player
    newState.players.forEach(p => p.isActive = false);

    // Reset Bets & actions for new round
    newState.players.forEach(p => {
        p.currentBet = 0;
        p.hasActed = false;
    });
    newState.currentBet = 0;
    newState.minRaise = BIG_BLIND;

    if (stage === 'preflop') {
        newState.stage = 'flop';
        newState.communityCards = [deck!.pop()!, deck!.pop()!, deck!.pop()!];
    } else if (stage === 'flop') {
        newState.stage = 'turn';
        newState.communityCards = [...newState.communityCards, deck!.pop()!];
    } else if (stage === 'turn') {
        newState.stage = 'river';
        newState.communityCards = [...newState.communityCards, deck!.pop()!];
    } else if (stage === 'river') {
        return resolveShowdown(newState);
    }

    // Determine who starts next round (First active player after dealer)
    let startIdx = (newState.dealerIndex + 1) % newState.players.length;
    while (newState.players[startIdx].isFolded || newState.players[startIdx].isAllIn) {
        startIdx = (startIdx + 1) % newState.players.length;
        // Safety break if everyone is all in
        if (startIdx === newState.dealerIndex) break; 
    }
    
    // If everyone is all in, we might just loop advanceStreet until showdown?
    // For UI effect, we might want to let the user click "next" or auto-advance slowly.
    // For this engine, we set active player.
    if (newState.players.filter(p => !p.isFolded && !p.isAllIn).length > 0) {
        newState.players[startIdx].isActive = true;
        newState.currentPlayerId = newState.players[startIdx].id;
    } else {
        // Everyone is all-in (or folded): pause actions and let the UI "run it out"
        newState.currentPlayerId = ''; // No one acts
        newState.lastAction = newState.lastAction || 'All-in: running it out...';
    }

    return newState;
};

const resolveShowdown = (state: GameState, earlyWin: boolean = false): GameState => {
    let newState = { ...state, stage: 'showdown' as const };
    
    const activePlayers = newState.players.filter(p => !p.isFolded);
    
    if (earlyWin && activePlayers.length === 1) {
        // Fold victory
        const winner = activePlayers[0];
        winner.chips += newState.pot;
        newState.winners = [winner.id];
        newState.lastAction = `${winner.name} wins ${newState.pot} (Others Folded)`;
        newState.pot = 0;
        newState.currentPlayerId = '';
        return newState;
    }

    const hasCompleteHands = activePlayers.every((player) =>
        Array.isArray(player.cards)
        && player.cards.length === 2
        && player.cards.every((card) => Boolean(card))
    );
    const hasCommunityCards = newState.communityCards.length === 5;

    if (!hasCompleteHands || !hasCommunityCards) {
        newState.lastAction = 'Waiting for MPC reveal';
        newState.currentPlayerId = '';
        return newState;
    }

    // Evaluate Hands
    let bestScore = -1;
    let winners: Player[] = [];

    activePlayers.forEach(p => {
        const result = evaluateHand(p.cards!, newState.communityCards);
        p.handDescription = result.rankName;
        
        // Simple score comparison (Rank + Tiebreakers logic is complex, simplifying to Score + High Tiebreaker)
        // Score is 1-10. Tiebreakers are array of card values.
        // We'll create a composite score for easy comparison
        // Base: score * 1,000,000 + TB1 * 10,000 + TB2 * 100 + TB3
        let composite = result.score * 100000000;
        if(result.tieBreakers[0]) composite += result.tieBreakers[0] * 1000000;
        if(result.tieBreakers[1]) composite += result.tieBreakers[1] * 10000;
        if(result.tieBreakers[2]) composite += result.tieBreakers[2] * 100;
        
        if (composite > bestScore) {
            bestScore = composite;
            winners = [p];
        } else if (Math.abs(composite - bestScore) < 1) {
            winners.push(p);
        }
    });

    // Split Pot
    const splitAmt = Math.floor(newState.pot / winners.length);
    winners.forEach(w => {
        w.chips += splitAmt;
    });

    newState.winners = winners.map(w => w.id);
    const winNames = winners.map(w => w.name).join(', ');
    const handName = winners[0].handDescription;
    newState.lastAction = `${winNames} wins with ${handName}`;
    newState.pot = 0;
    newState.currentPlayerId = '';
    
    return newState;
};

// --- Bot Logic ---
export const getBotDecision = (state: GameState): { action: BetAction; amount?: number } => {
    const player = state.players.find(p => p.id === state.currentPlayerId);
    if (!player) return { action: 'fold' };

    const rankValue: Record<Rank, number> = {
        '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9,
        '10': 10, J: 11, Q: 12, K: 13, A: 14
    };

    const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

    const getPreflopStrength = (cards: Card[]) => {
        if (cards.length < 2) return 0.2;
        const [a, b] = cards;
        const aVal = rankValue[a.rank];
        const bVal = rankValue[b.rank];
        const high = Math.max(aVal, bVal);
        const low = Math.min(aVal, bVal);
        const isPair = aVal === bVal;
        const suited = a.suit === b.suit;
        const gap = high - low;

        if (isPair) {
            return clamp(0.55 + (high / 14) * 0.35, 0.55, 0.95);
        }

        let strength = (high / 14) * 0.4 + (low / 14) * 0.2;
        if (suited) strength += 0.08;
        if (gap === 1) strength += 0.07;
        else if (gap === 2) strength += 0.04;
        if (high >= 13) strength += 0.05;
        if (low >= 10) strength += 0.04;
        return clamp(strength, 0.15, 0.85);
    };

    const hasFlushDraw = (cards: Card[]) => {
        const counts = cards.reduce<Record<Suit, number>>((acc, card) => {
            acc[card.suit] = (acc[card.suit] ?? 0) + 1;
            return acc;
        }, { hearts: 0, diamonds: 0, clubs: 0, spades: 0 });
        return Math.max(...Object.values(counts)) === 4;
    };

    const hasStraightDraw = (cards: Card[]) => {
        const unique = Array.from(new Set(cards.map(card => rankValue[card.rank]))).sort((a, b) => a - b);
        if (unique.includes(14)) unique.unshift(1); // Wheel draw support
        for (let start = 1; start <= 10; start += 1) {
            const window = [start, start + 1, start + 2, start + 3, start + 4];
            const hits = window.filter(value => unique.includes(value)).length;
            if (hits === 4) return true;
        }
        return false;
    };

    const getPostflopStrength = (cards: Card[], community: Card[], stage: GameState['stage']) => {
        const result = evaluateHand(cards, community);
        let strength = result.score / 10;
        if (stage !== 'river') {
            const drawCards = [...cards, ...community];
            if (hasFlushDraw(drawCards)) strength += 0.06;
            if (hasStraightDraw(drawCards)) strength += 0.05;
        }
        return clamp(strength, 0.2, 0.98);
    };

    const toCall = Math.max(0, state.currentBet - player.currentBet);
    const potOdds = toCall > 0 ? toCall / (state.pot + toCall) : 0;
    const holeCards = player.cards ?? [];
    const stage = state.stage;

    const baseStrength = stage === 'preflop'
        ? getPreflopStrength(holeCards)
        : getPostflopStrength(holeCards, state.communityCards, stage);

    const randomness = (Math.random() - 0.5) * 0.08; // small human-like noise
    const strength = clamp(baseStrength + randomness, 0.05, 0.98);
    const canRaise = player.chips > toCall + state.minRaise;

    const raiseTotal = () => {
        const baseRaise = state.currentBet + state.minRaise;
        const potPressure = Math.floor(state.pot * (0.2 + strength * 0.6));
        const target = baseRaise + potPressure;
        const maxTotal = player.currentBet + player.chips;
        return Math.min(maxTotal, Math.max(baseRaise, target));
    };

    if (toCall === 0) {
        if (strength > 0.72 && canRaise) return { action: 'raise', amount: raiseTotal() };
        if (strength > 0.5 && Math.random() < 0.2 && canRaise) return { action: 'raise', amount: raiseTotal() };
        return { action: 'check' };
    }

    if (strength + 0.03 < potOdds && Math.random() < 0.9) {
        return { action: 'fold' };
    }

    if (strength > potOdds + 0.2 && canRaise) {
        return { action: 'raise', amount: raiseTotal() };
    }

    if (strength > potOdds + 0.05 && canRaise && Math.random() < 0.25) {
        return { action: 'raise', amount: raiseTotal() };
    }

    return { action: 'call' };
};