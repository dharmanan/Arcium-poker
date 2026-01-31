import React, { useState, useEffect, useRef, useCallback } from 'react';
import { PokerTable } from './components/PokerTable';
import { BetControls } from './components/BetControls';
import { initializeLobby, handlePlayerAction, getBotDecision, runItOutStep, startNewHand } from './services/mockGameService';
import { GameState, BetAction, Card, Rank, Suit } from './types';
import { Volume2, Menu, Eye, EyeOff, RotateCcw, Sun, Moon, Wallet } from 'lucide-react';
import { playSound } from './utils/soundEffects';
import { evaluateHand } from './utils/pokerEvaluator';
import { useAnchorWallet, useConnection, useWallet } from '@solana/wallet-adapter-react';
import { WalletMultiButton } from '@solana/wallet-adapter-react-ui';
import { LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction } from '@solana/web3.js';
import { RescueCipher, x25519 } from '@arcium-hq/client';
import { fetchChipBalance, getOrCreateMint, mintChips, payBetChips, payEntryFee, transferWinnings } from './services/chipTokenService';
import {
    createGame,
    deriveGamePda,
    derivePlayerStatePda,
    fetchGame,
    fetchPlayerState,
    initPlayerState,
    joinGame,
    placeBet,
    repairPlayerState,
    queueProveEntryFee,
    queueEvaluateHand,
    devnetSyncChips,
    resetHand,
    resolveShowdown,
    queueShuffleAndDealCardsV3,
    waitForEntryPaid,
    type OnChainGame,
    type OnChainPlayerState
} from './services/solanaGameService';

type Theme = 'midnight' | 'synthwave';

const buildDeterministicDeck = (seed: string) => {
    let hash = 0;
    for (let i = 0; i < seed.length; i += 1) {
        hash = (hash << 5) - hash + seed.charCodeAt(i);
        hash |= 0;
    }
    const rng = () => {
        hash ^= hash << 13;
        hash ^= hash >> 17;
        hash ^= hash << 5;
        return ((hash >>> 0) % 1_000_000) / 1_000_000;
    };
    const deck = Array.from({ length: 52 }, (_, idx) => idx);
    for (let i = deck.length - 1; i > 0; i -= 1) {
        const j = Math.floor(rng() * (i + 1));
        [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    return deck;
};

const communityCountFromStatus = (statusKey: string) => {
    switch (statusKey.toLowerCase()) {
        case 'flop':
            return 3;
        case 'turn':
            return 4;
        case 'river':
        case 'showdown':
        case 'finished':
            return 5;
        default:
            return 0;
    }
};

export default function App() {
    const [gameState, setGameState] = useState<GameState>(initializeLobby());
    const [displayWinners, setDisplayWinners] = useState<string[] | null>(null);
    const [showMyCards, setShowMyCards] = useState(true);
    const [theme, setTheme] = useState<Theme>('midnight');
    const [botsEnabled, setBotsEnabled] = useState(false);
    const [waitingForPlayers, setWaitingForPlayers] = useState(false);
    const [inGame, setInGame] = useState(false);
    const [handStarted, setHandStarted] = useState(false);
    const [hostPublicKeyInput, setHostPublicKeyInput] = useState('');
    const [lastWinPot, setLastWinPot] = useState(0); // Track pot before it resets
    const [menuOpen, setMenuOpen] = useState(false);
    const [isMobile, setIsMobile] = useState(false);
    const [showMobileNotice, setShowMobileNotice] = useState(false);
    const wallet = useWallet();
    const anchorWallet = useAnchorWallet();
    const { connection } = useConnection();
    const { connected, publicKey } = wallet;

    const programId = import.meta.env.VITE_PROGRAM_ID as string;
    const rpcUrl = (import.meta.env.VITE_SOLANA_RPC_URL ?? 'https://api.devnet.solana.com') as string;
    const cluster = (import.meta.env.VITE_SOLANA_CLUSTER ?? 'devnet') as string;
    const clusterOffset = Number(import.meta.env.VITE_ARCIUM_CLUSTER_OFFSET ?? 456);
    const mpcMode = (import.meta.env.VITE_MPC_MODE ?? (cluster === 'devnet' ? 'devnet-fallback' : 'localnet')) as string;
    const autoWalletOps = (import.meta.env.VITE_AUTO_WALLET_OPS ?? 'false') === 'true';
    const chipMintEnv = import.meta.env.VITE_CHIP_MINT as string | undefined;
    const botWorkerUrl = import.meta.env.VITE_BOT_WORKER_URL as string | undefined;
    const resolvedBotWorkerUrl = (() => {
        if (typeof window === 'undefined') return botWorkerUrl;
        if (botWorkerUrl) {
            try {
                return botWorkerUrl.startsWith('/')
                    ? new URL(botWorkerUrl, window.location.origin).toString()
                    : botWorkerUrl;
            } catch {
                return botWorkerUrl;
            }
        }
        try {
            const { hostname } = window.location;
            if (hostname === 'localhost' || hostname === '127.0.0.1') {
                return 'http://localhost:8787';
            }
            if (hostname.includes('github.dev')) {
                const mapped = hostname.replace(/-\d+\./, '-8787.');
                return `https://${mapped}`;
            }
            if (hostname.endsWith('.app.github.dev') || hostname.endsWith('.preview.app.github.dev')) {
                const mapped = hostname.replace(/-\d+\./, '-8787.');
                return `https://${mapped}`;
            }
        } catch {
            return botWorkerUrl;
        }
        return botWorkerUrl;
    })();
    const autoResumeLastGame = (import.meta.env.VITE_AUTO_RESUME_LAST_GAME ?? 'false') === 'true';

    const [onChainGameId, setOnChainGameId] = useState<number>(() => Math.floor(Date.now() / 1000));
    const [onChainGamePda, setOnChainGamePda] = useState<PublicKey | null>(null);
    const [onChainPlayerPda, setOnChainPlayerPda] = useState<PublicKey | null>(null);
    const [onChainStatus, setOnChainStatus] = useState<string>('');
    const [entryStatus, setEntryStatus] = useState<string>('');
    const [lastSignature, setLastSignature] = useState<string | null>(null);
    const [chipMint, setChipMint] = useState<PublicKey | null>(null);
    const [chipBalance, setChipBalance] = useState<string>('0');
    const [chipStatus, setChipStatus] = useState<string>('');
    const [lobbyStatus, setLobbyStatus] = useState<string>('');
    const [seatedPlayers, setSeatedPlayers] = useState<number>(2);
    const [playersSeated, setPlayersSeated] = useState<boolean>(false);
    const [tableBuyIn, setTableBuyIn] = useState<number>(5000);
    const [entryQueued, setEntryQueued] = useState<boolean>(false);
    const [mxeNotReady, setMxeNotReady] = useState<boolean>(false);
    const [txChipPurchase, setTxChipPurchase] = useState<string | null>(null);
    const [txChipMint, setTxChipMint] = useState<string | null>(null);
    const [txCreateGame, setTxCreateGame] = useState<string | null>(null);
    const [txEntryPayment, setTxEntryPayment] = useState<string | null>(null);
    const [txEntryQueue, setTxEntryQueue] = useState<string | null>(null);
    const [txJoinGame, setTxJoinGame] = useState<string | null>(null);
    const [entryPaymentDone, setEntryPaymentDone] = useState<boolean>(false);
    const [mpcDemoFallback, setMpcDemoFallback] = useState<boolean>(false);
    const [createGameInFlight, setCreateGameInFlight] = useState<boolean>(false);
    const [entryQueueInFlight, setEntryQueueInFlight] = useState<boolean>(false);
    const [shuffleQueueInFlight, setShuffleQueueInFlight] = useState<boolean>(false);
    const clientKeyRef = useRef<Uint8Array | null>(null);
    const clientPrivateKeyRef = useRef<Uint8Array | null>(null);
    const [onChainGame, setOnChainGame] = useState<OnChainGame | null>(null);
    const [onChainPlayer, setOnChainPlayer] = useState<OnChainPlayerState | null>(null);
    const [buyInLamports, setBuyInLamports] = useState<number>(1_000_000);
    const privacyRule = 'Privacy-first: entry fee will be handled via confidential MPC, not plain SPL transfers.';
    const chipBundlePriceLamports = Math.round(0.1 * LAMPORTS_PER_SOL);

    const updateEntryStatus = (message: string) => {
        setEntryStatus(message);
    };

    useEffect(() => {
        if (typeof window === 'undefined') return;
        const media = window.matchMedia('(max-width: 900px)');
        const update = () => setIsMobile(media.matches);
        update();
        if (media.addEventListener) {
            media.addEventListener('change', update);
            return () => media.removeEventListener('change', update);
        }
        media.addListener(update);
        return () => media.removeListener(update);
    }, []);

    useEffect(() => {
        if (!isMobile) {
            setShowMobileNotice(false);
            return;
        }
        try {
            const dismissed = localStorage.getItem('mobile_notice_dismissed') === '1';
            setShowMobileNotice(!dismissed);
        } catch {
            setShowMobileNotice(true);
        }
    }, [isMobile]);

    const getStatusKey = (status: unknown) => {
        if (status && typeof status === 'object') {
            const keys = Object.keys(status as Record<string, unknown>);
            if (keys.length > 0) return keys[0];
        }
        return String(status ?? 'Unknown');
    };

    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

    const flowStep = (() => {
        if (!connected) return '1) Connect wallet';
        if (!chipMint) return '2) Buy chips';
        if (!onChainGamePda) return '3) Create game';
        if (!entryQueued) return '4) Private Entry (pay + MPC)';
        if (!onChainPlayerPda) return '5) Join game';
        return '6) Enter table & start hand';
    })();
    const showFlowStep = (() => {
        if (!flowStep) return false;
        if (inGame || handStarted) return false;
        if (!onChainGame?.status) return true;
        const statusKey = getStatusKey(onChainGame.status).toLowerCase();
        return !['showdown', 'finished'].includes(statusKey);
    })();
    const defaultHostKey = (() => {
        const envHost = import.meta.env.VITE_HOUSE_PUBLIC_KEY as string | undefined;
        try {
            if (envHost) return new PublicKey(envHost);
        } catch {
            // ignore invalid env
        }
        // Don't use programId as host - host should be the user's wallet
        return null;
    })();

    useEffect(() => {
        if (!hostPublicKeyInput) {
            if (defaultHostKey) {
                setHostPublicKeyInput(defaultHostKey.toBase58());
            } else if (publicKey) {
                setHostPublicKeyInput(publicKey.toBase58());
            }
        }
    }, [publicKey, hostPublicKeyInput, defaultHostKey]);

    // Close menu when clicking outside
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (menuOpen) {
                const target = event.target as HTMLElement;
                if (!target.closest('.menu-container')) {
                    setMenuOpen(false);
                }
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [menuOpen]);

    useEffect(() => {
        if (!autoResumeLastGame) {
            return;
        }
        if (!publicKey || !programId || !anchorWallet || onChainGamePda) {
            return;
        }
        const storageKey = `lastGame_${publicKey.toBase58()}`;
        const stored = window.localStorage.getItem(storageKey);
        if (!stored) {
            return;
        }
        try {
            const parsed = JSON.parse(stored) as { host: string; gameId: number };
            if (!parsed?.host || !parsed?.gameId) {
                return;
            }
            const programKey = new PublicKey(programId);
            const hostKey = new PublicKey(parsed.host);
            const [gamePda] = deriveGamePda(programKey, hostKey, parsed.gameId);
            const [playerStatePda] = derivePlayerStatePda(programKey, gamePda, publicKey);
            setOnChainGameId(parsed.gameId);
            setHostPublicKeyInput(parsed.host);
            setOnChainGamePda(gamePda);
            setOnChainPlayerPda(playerStatePda);
            setInGame(true);
            setHandStarted(false);
            void refreshOnChainState(gamePda, playerStatePda);
        } catch {
            window.localStorage.removeItem(storageKey);
        }
    }, [autoResumeLastGame, publicKey, programId, anchorWallet, onChainGamePda]);

    useEffect(() => {
        if (!publicKey || !onChainGamePda || !onChainGameId) {
            return;
        }
        const hostKey = resolveHostKey() ?? publicKey;
        const storageKey = `lastGame_${publicKey.toBase58()}`;
        window.localStorage.setItem(storageKey, JSON.stringify({
            host: hostKey.toBase58(),
            gameId: onChainGameId
        }));
    }, [publicKey, onChainGamePda, onChainGameId, hostPublicKeyInput]);

    useEffect(() => {
        if (!publicKey) {
            setChipMint(null);
            setChipBalance('0');
            return;
        }

        if (chipMintEnv) {
            try {
                const mint = new PublicKey(chipMintEnv);
                setChipMint(mint);
                void refreshChipBalance(mint, publicKey);
                return;
            } catch {
                // ignore invalid env mint
            }
        }

        const storageKey = `chipMint_${publicKey.toBase58()}`;
        const storedMint = window.localStorage.getItem(storageKey);
        if (storedMint) {
            try {
                const mint = new PublicKey(storedMint);
                setChipMint(mint);
                void refreshChipBalance(mint, publicKey);
            } catch {
                window.localStorage.removeItem(storageKey);
            }
        }
    }, [publicKey]);


    const getHostPublicKey = () => {
        try {
            return new PublicKey(hostPublicKeyInput.trim());
        } catch {
            return null;
        }
    };

    const getTreasuryPda = (programKey: PublicKey) =>
        PublicKey.findProgramAddressSync([Buffer.from('treasury')], programKey)[0];

    const resolveHostKey = () => {
        return getHostPublicKey() ?? defaultHostKey ?? publicKey ?? null;
    };

    const resolveTreasuryKey = () => {
        if (!programId) return null;
        try {
            return getTreasuryPda(new PublicKey(programId));
        } catch {
            return null;
        }
    };

    const ensureClientKeypair = () => {
        if (!clientPrivateKeyRef.current) {
            const storageKey = publicKey ? `mpc_client_key_${publicKey.toBase58()}` : null;
            if (storageKey) {
                const stored = window.localStorage.getItem(storageKey);
                if (stored) {
                    try {
                        const decoded = JSON.parse(stored) as number[];
                        if (Array.isArray(decoded) && decoded.length === 32) {
                            const privateKey = new Uint8Array(decoded);
                            clientPrivateKeyRef.current = privateKey;
                            clientKeyRef.current = x25519.getPublicKey(privateKey);
                        }
                    } catch {
                        // ignore invalid storage
                    }
                }
            }
        }

        if (!clientPrivateKeyRef.current) {
            const privateKey = x25519.utils.randomPrivateKey();
            clientPrivateKeyRef.current = privateKey;
            clientKeyRef.current = x25519.getPublicKey(privateKey);
            if (publicKey) {
                const storageKey = `mpc_client_key_${publicKey.toBase58()}`;
                window.localStorage.setItem(storageKey, JSON.stringify(Array.from(privateKey)));
            }
        }

        return {
            privateKey: clientPrivateKeyRef.current as Uint8Array,
            publicKey: clientKeyRef.current as Uint8Array
        };
    };

    const decodeSharedEncryptedStruct = (data: number[]) => {
        if (!data || data.length < 80) {
            return null;
        }
        const encryptionKey = data.slice(0, 32);
        const nonceBytes = data.slice(32, 48);
        const ciphertext = data.slice(48, 80);
        return {
            encryptionKey: new Uint8Array(encryptionKey),
            nonce: new Uint8Array(nonceBytes),
            ciphertexts: [ciphertext]
        };
    };

    const decodeSharedEncryptedStructs = (data: number[]) => {
        if (!data || data.length < 80) {
            return [] as ReturnType<typeof decodeSharedEncryptedStruct>[];
        }
        const chunks = Math.floor(data.length / 80);
        const results: ReturnType<typeof decodeSharedEncryptedStruct>[] = [];
        for (let i = 0; i < chunks; i += 1) {
            const slice = data.slice(i * 80, i * 80 + 80);
            const decoded = decodeSharedEncryptedStruct(slice);
            if (decoded) {
                results.push(decoded);
            }
        }
        return results;
    };

    const cardFromIndex = (value: number): Card => {
        const suits: Suit[] = ['hearts', 'diamonds', 'clubs', 'spades'];
        const ranks: Rank[] = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
        const normalized = ((Math.floor(value) % 52) + 52) % 52;
        const suitIndex = Math.floor(normalized / 13);
        const rankIndex = normalized % 13;
        return { suit: suits[suitIndex], rank: ranks[rankIndex] };
    };
    const [betInFlight, setBetInFlight] = useState(false);
    const lastBetKeyRef = useRef<{ key: string; at: number } | null>(null);

  
    const myPlayerId = 'player-1';
    const myPlayer = gameState.players.find(p => p.id === myPlayerId);
    const hasRevealedHeroCards = Boolean(myPlayer?.cards?.some((card) => Boolean(card)));
    const onChainPlayers = onChainGame?.players ?? [];
    const myOnChainIndex = onChainPlayers.findIndex((p) => {
        const key = typeof p === 'string' ? p : p.toBase58?.();
        return key === publicKey?.toBase58();
    });
    const currentOnChainPlayerKey = (() => {
        const idx = onChainGame?.currentPlayerIndex ?? -1;
        if (idx < 0 || idx >= onChainPlayers.length) return null;
        const playerKey = onChainPlayers[idx];
        return typeof playerKey === 'string' ? playerKey : playerKey?.toBase58?.() ?? null;
    })();
    const isMyOnChainTurn = Boolean(publicKey) && currentOnChainPlayerKey === publicKey!.toBase58();
    
    // Detect if a new hand just started (PreFlop with small pot = blinds only)
    const currentStatusKey = onChainGame ? getStatusKey(onChainGame.status).toLowerCase() : '';
    const currentPot = Number(onChainGame?.pot ?? 0);
    const bigBlind = Number(onChainGame?.bigBlind ?? onChainGame?.big_blind ?? 100);
    const isNewHandStart = currentStatusKey === 'preflop' && currentPot <= bigBlind * 2;
    
    // Check folded status - BUT ignore on-chain fold if new hand just started
    // (on-chain reset_hand doesn't clear hasFolded flag - this is a workaround)
    const rawOnChainFolded = Boolean(
        onChainPlayer?.hasFolded ?? 
        (onChainPlayer as any)?.has_folded
    );
    const isMyFoldedOnChain = isNewHandStart ? false : (rawOnChainFolded || Boolean(myPlayer?.isFolded));
    
    const isInOnChainPlayers = myOnChainIndex >= 0;
    const mpcStatusKey = onChainGame ? getStatusKey(onChainGame.status) : 'Unknown';
    const mpcEncryptedPending =
        (isInOnChainPlayers && !['WaitingForPlayers', 'Shuffling', 'Dealing'].includes(mpcStatusKey)
            && (onChainPlayer?.handLen ?? 0) === 0)
        || ((onChainGame?.communityCardsLen ?? 0) > 0 && gameState.communityCards.length === 0)
        || ((onChainPlayer?.handLen ?? 0) > 0 && !hasRevealedHeroCards);
    const showMpcWaiting = isInOnChainPlayers && mpcEncryptedPending;
    const lastOnChainRef = useRef({ pot: 0, currentBet: 0, currentPlayerIndex: -1, status: '' });
    const lastChipSyncRef = useRef(0);
    const handStartChipsRef = useRef<Record<string, number>>({});
    const lastWinningsTransferRef = useRef<string>('');
    const lastHandKeyRef = useRef<string | null>(null);
    const lastBotTriggerRef = useRef<{ key: string; at: number } | null>(null);
    const autoSkipFoldedTurnRef = useRef<{ key: string; at: number } | null>(null);
    const autoActTurnRef = useRef<{ key: string; at: number } | null>(null);
    const turnStallRef = useRef<{ key: string; at: number } | null>(null);
    const lastNewHandKeyRef = useRef<string | null>(null);

    // Clear fold tracking refs when a new hand starts
    useEffect(() => {
        if (isNewHandStart && onChainGameId) {
            const newHandKey = `${onChainGameId}:newhand`;
            if (lastNewHandKeyRef.current !== newHandKey) {
                lastNewHandKeyRef.current = newHandKey;
                autoSkipFoldedTurnRef.current = null;
                autoActTurnRef.current = null;
                turnStallRef.current = null;
            }
        }
    }, [isNewHandStart, onChainGameId]);

  // Track previous state for sound triggers
  const prevGameState = useRef<GameState>(gameState);

        useEffect(() => {
            if (!gameState.winners || gameState.winners.length === 0) return;
            const prevPot = prevGameState.current?.pot ?? 0;
            const potBeforeReset = gameState.pot > 0 ? gameState.pot : prevPot;
            if (potBeforeReset > 0) {
            setLastWinPot(potBeforeReset);
            }
            setDisplayWinners(gameState.winners);
            const timeout = setTimeout(() => setDisplayWinners(null), 8000);
            return () => clearTimeout(timeout);
        }, [gameState.winners, gameState.pot]);

  // --- Sound Effect Logic ---
  useEffect(() => {
    const prev = prevGameState.current;
    const curr = gameState;

    if (prev !== curr) {
         if (curr.stage !== prev.stage && curr.stage !== 'showdown') {
             playSound('deal');
         } else if (curr.lastAction === 'New Hand Dealt' && prev.lastAction !== 'New Hand Dealt') {
             playSound('deal');
         }
    }

    if (curr.pot > prev.pot) {
        playSound('chip');
    }

    if (!prev.winners && curr.winners) {
        playSound('win');
    }

    const prevActive = prev.players.filter(p => !p.isFolded).length;
    const currActive = curr.players.filter(p => !p.isFolded).length;
    if (currActive < prevActive && !curr.winners) {
        playSound('fold');
    }

    if (
        curr.currentPlayerId !== prev.currentPlayerId && 
        curr.pot === prev.pot && 
        currActive === prevActive && 
        !curr.winners && 
        curr.stage === prev.stage
    ) {
        playSound('check');
    }

    if (curr.currentPlayerId === myPlayerId && prev.currentPlayerId !== myPlayerId) {
        playSound('turn');
    }

    prevGameState.current = curr;
  }, [gameState, myPlayerId]);


  // --- Game Loop for Bots ---
    useEffect(() => {
        if (!botsEnabled || !handStarted) return;
        if (onChainGamePda) return;
    const currentPlayer = gameState.players.find(p => p.id === gameState.currentPlayerId);

    if (currentPlayer && currentPlayer.id !== myPlayerId && !gameState.winners) {
        const timer = setTimeout(() => {
            const decision = getBotDecision(gameState);
            const newState = handlePlayerAction(gameState, currentPlayer.id, decision.action, decision.amount);
            setGameState(newState);
        }, Math.random() * 2000 + 2500); 
        return () => clearTimeout(timer);
    }
    }, [gameState, myPlayerId, botsEnabled, handStarted]);

    // Auto-run board when everyone is all-in (demo mode)
    useEffect(() => {
        if (!handStarted) return;
        if (onChainGamePda) return;
        if (gameState.winners) return;
        if (gameState.stage === 'showdown') return;
        if (gameState.currentPlayerId !== '') return;

        const remaining = gameState.players.filter(p => !p.isFolded);
        if (remaining.length <= 1) return;
        const everyoneAllIn = remaining.every(p => p.isAllIn);
        if (!everyoneAllIn) return;

        const timer = setTimeout(() => {
            setGameState(prev => runItOutStep(prev));
        }, 1100);

        return () => clearTimeout(timer);
    }, [gameState, handStarted, onChainGamePda]);

    useEffect(() => {
        if (!botsEnabled || !resolvedBotWorkerUrl) return;
        if (!onChainGamePda) return;
        const hostKey = resolveHostKey() ?? publicKey;
        if (!hostKey || !onChainGameId) {
            return;
        }
        const key = `${hostKey.toBase58()}:${onChainGameId}`;
        const lastTrigger = lastBotTriggerRef.current;
        if (lastTrigger && lastTrigger.key === key && Date.now() - lastTrigger.at < 30000) {
            return;
        }
        lastBotTriggerRef.current = { key, at: Date.now() };
        void fetch(resolvedBotWorkerUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ host: hostKey.toBase58(), gameId: onChainGameId })
        }).then((res) => {
            if (!res.ok) {
                setLobbyStatus(`Bot worker error: ${res.status}`);
            }
        }).catch((error) => {
            setLobbyStatus('Bot worker unreachable. Check it is running on :8787');
        });
    }, [botsEnabled, resolvedBotWorkerUrl, onChainGameId, onChainGamePda, hostPublicKeyInput, publicKey]);

    // Track if there's an error being shown
    const [showingError, setShowingError] = useState(false);

    // Watch for 4 players to join - then start the game
    useEffect(() => {
        if (!waitingForPlayers || !onChainGame) return;
        const playerCount = onChainGame.players?.filter((p: any) => p && !p.equals?.(PublicKey.default) && p.toBase58?.() !== PublicKey.default.toBase58()).length ?? 0;
        if (playerCount >= 4) {
            setWaitingForPlayers(false);
        }
    }, [waitingForPlayers, onChainGame]);

    // Auto-refresh on-chain state when in game
    useEffect(() => {
        if (!inGame || !onChainGamePda) return;
        const pollMs = botsEnabled || handStarted ? 3000 : 5000;
        const interval = setInterval(() => {
            // Skip refresh if showing an error
            if (showingError) {
                return;
            }
            void refreshOnChainState();
        }, pollMs);
        return () => clearInterval(interval);
    }, [inGame, onChainGamePda, showingError, botsEnabled, handStarted]);

    const formatError = (error: unknown) => {
        if (error instanceof Error) {
            const errAny = error as any;
            const anchorMsg = errAny?.error?.errorMessage || errAny?.error?.errorCode?.code;
            const logs = Array.isArray(errAny?.logs) ? errAny.logs.join('\n') : '';
            const extra = anchorMsg ? ` | ${anchorMsg}` : '';
            const logHint = logs ? `\n${logs}` : '';
            return `${error.message}${extra}${logHint}`;
        }
        if (typeof error === 'string') {
            return error;
        }
        try {
            return JSON.stringify(error);
        } catch {
            return 'Unknown error';
        }
    };

    const handleCreateGameOnChain = async () => {
        if (!programId) {
            setOnChainStatus('Program ID not set');
            return;
        }
        if (!connected || !publicKey || !anchorWallet) {
            setOnChainStatus('Connect wallet to create game');
            return;
        }
        
        // Prevent duplicate game creation
        if (txCreateGame || createGameInFlight) {
            setOnChainStatus('Game already created or in progress');
            return;
        }

        try {
            setCreateGameInFlight(true);
            const programKey = new PublicKey(programId);
            const hostKey = publicKey;
            const [gamePda] = deriveGamePda(programKey, hostKey, onChainGameId);
            const existing = await connection.getAccountInfo(gamePda);
            if (existing) {
                const [playerStatePda] = derivePlayerStatePda(programKey, gamePda, hostKey);
                setOnChainGamePda(gamePda);
                setOnChainPlayerPda(playerStatePda);
                setOnChainStatus('Game already exists on-chain');
                await refreshOnChainState(gamePda, playerStatePda);
                return;
            }

            setOnChainStatus('Creating on-chain game...');
            const result = await createGame({
                connection,
                wallet: anchorWallet,
                programId: programKey,
                gameId: onChainGameId,
                buyInLamports: tableBuyIn
            });
            setOnChainGamePda(result.gamePda);
            setOnChainPlayerPda(result.playerStatePda);
            setLastSignature(result.signature);
            setTxCreateGame(result.signature);
            setOnChainStatus('Game created on-chain');
            await refreshOnChainState(result.gamePda, result.playerStatePda);
        } catch (error) {
            const message = formatError(error);
            if (message.includes('already been processed') || message.toLowerCase().includes('already in use')) {
                try {
                    const programKey = new PublicKey(programId);
                    const hostKey = publicKey;
                    const [gamePda] = deriveGamePda(programKey, hostKey, onChainGameId);
                    const existing = await connection.getAccountInfo(gamePda);
                    if (existing) {
                        const [playerStatePda] = derivePlayerStatePda(programKey, gamePda, hostKey);
                        setOnChainGamePda(gamePda);
                        setOnChainPlayerPda(playerStatePda);
                        setOnChainStatus('Game already exists on-chain');
                        await refreshOnChainState(gamePda, playerStatePda);
                        return;
                    }
                } catch {
                    // fall through to show original error
                }
            }
            setOnChainStatus(message);
        } finally {
            setCreateGameInFlight(false);
        }
    };

    const handleJoinGameOnChain = async () => {
        console.log('[Join Game] Starting handleJoinGameOnChain...');
        if (!programId) {
            setOnChainStatus('Program ID not set');
            return;
        }
        if (!connected || !publicKey || !anchorWallet) {
            setOnChainStatus('Connect wallet to join game');
            return;
        }

        try {
            const programKey = new PublicKey(programId);
            const hostKey = getHostPublicKey() ?? publicKey;
            if (!hostKey) {
                setOnChainStatus('Host public key is required');
                return;
            }
            const gamePda = onChainGamePda ?? deriveGamePda(programKey, hostKey, onChainGameId)[0];
            setOnChainGamePda(gamePda);
            const [playerStatePda] = derivePlayerStatePda(programKey, gamePda, publicKey);

            // Wait for MPC callback to set entry_paid = true
            console.log('[Join Game] Starting MPC callback poll...');
            setOnChainStatus('Waiting for MPC callback confirmation...');
            const entryPaidConfirmed = await waitForEntryPaid({
                connection,
                wallet: anchorWallet,
                programId: programKey,
                playerStatePda,
                timeoutMs: 120000, // 2 minutes timeout
                pollIntervalMs: 3000,
                onStatusUpdate: (status) => setOnChainStatus(status)
            });

            if (!entryPaidConfirmed) {
                setOnChainStatus('⚠️ MPC callback not received. You can try "Demo Mode" or wait longer.');
                return;
            }

            // Check if user is the host - host is already in the game from create_game
            const isHost = hostKey.equals(publicKey);
            if (isHost) {
                console.log('[Join Game] User is host - already in game, skipping joinGame call');
                setOnChainPlayerPda(playerStatePda);
                setTxJoinGame('host-auto-joined'); // Mark as joined
                setOnChainStatus('✓ Host already in game (MPC verified)');
                return;
            }

            setOnChainStatus('Joining on-chain game...');
            const result = await joinGame({
                connection,
                wallet: anchorWallet,
                programId: programKey,
                gamePda,
                buyInLamports: tableBuyIn
            });
            setOnChainPlayerPda(result.playerStatePda);
            setLastSignature(result.signature);
            setTxJoinGame(result.signature);
            setOnChainStatus('Joined on-chain game');
            await refreshOnChainState(gamePda, result.playerStatePda);
        } catch (error) {
            setOnChainStatus(formatError(error));
        }
    };

    const refreshOnChainState = async (gamePdaOverride?: PublicKey, playerPdaOverride?: PublicKey) => {
        if (!programId || !connected || !publicKey || !anchorWallet) {
            setOnChainStatus('Connect wallet to refresh on-chain state');
            return;
        }

        try {
            setOnChainStatus('Refreshing on-chain state...');
            const programKey = new PublicKey(programId);
            const hostKey = resolveHostKey();
            if (!hostKey) {
                setOnChainStatus('Host public key is required');
                return;
            }
            const gamePda = gamePdaOverride
                ?? onChainGamePda
                ?? deriveGamePda(programKey, hostKey, onChainGameId)[0];
            const playerPda = playerPdaOverride
                ?? onChainPlayerPda
                ?? derivePlayerStatePda(programKey, gamePda, publicKey)[0];

            setOnChainGamePda(gamePda);
            setOnChainPlayerPda(playerPda);

            try {
                const [gameAccount, playerAccount] = await Promise.all([
                    fetchGame({ connection, wallet: anchorWallet, programId: programKey, gamePda }),
                    fetchPlayerState({ connection, wallet: anchorWallet, programId: programKey, playerStatePda: playerPda })
                ]);

                const statusKey = getStatusKey(gameAccount.status);
                const allowFallback = mpcMode === 'devnet-fallback' && (!publicKey || !isInOnChainPlayers || mpcEncryptedPending);

                setOnChainGame(gameAccount);
                setOnChainPlayer(playerAccount);

                const onChainPlayerKeys = (gameAccount.players ?? [])
                    .map((p) => {
                        try {
                            return typeof p === 'string' ? new PublicKey(p) : p;
                        } catch {
                            return null;
                        }
                    })
                    .filter((p): p is PublicKey => Boolean(p));

                const onChainPlayerStates = await Promise.all(
                    onChainPlayerKeys.map(async (playerKey) => {
                        const [playerStatePda] = derivePlayerStatePda(programKey, gamePda, playerKey);
                        try {
                            return await fetchPlayerState({
                                connection,
                                wallet: anchorWallet,
                                programId: programKey,
                                playerStatePda
                            });
                        } catch {
                            return null;
                        }
                    })
                );
                setOnChainStatus('On-chain state refreshed');
                
                // Decrypt player hand if available
                let revealedHand: Card[] = [];
                if (playerAccount.handLen > 0 && clientPrivateKeyRef.current) {
                    try {
                        const decodedList = decodeSharedEncryptedStructs(playerAccount.handData);
                        if (decodedList.length > 0) {
                            revealedHand = decodedList.map((decoded, i) => {
                                const sharedSecret = x25519.getSharedSecret(clientPrivateKeyRef.current as Uint8Array, decoded.encryptionKey);
                                const cipher = new RescueCipher(sharedSecret);
                                const plain = cipher.decrypt(decoded.ciphertexts, decoded.nonce);
                                const cardValue = Number(plain[0] % 256n);
                                return cardFromIndex(cardValue);
                            }).slice(0, 2);
                        }
                    } catch (decryptError) {
                        console.error('[Refresh] Decryption failed:', decryptError);
                    }
                }
                
                // Decrypt community cards if available
                let revealedCommunity: Card[] = [];
                let encryptedCount = 0;
                if (gameAccount.communityCardsLen > 0) {
                    encryptedCount = Math.max(0, Math.min(5, Math.ceil(gameAccount.communityCardsLen / 80)));
                    if (clientPrivateKeyRef.current && gameAccount.communityCardsData?.length) {
                        const decodedList = decodeSharedEncryptedStructs(gameAccount.communityCardsData);
                        revealedCommunity = decodedList.map((decoded) => {
                            const sharedSecret = x25519.getSharedSecret(clientPrivateKeyRef.current as Uint8Array, decoded.encryptionKey);
                            const cipher = new RescueCipher(sharedSecret);
                            const plain = cipher.decrypt(decoded.ciphertexts, decoded.nonce);
                            const cardValue = Number(plain[0] % 256n);
                            return cardFromIndex(cardValue);
                        });
                    }
                }

                const statusKeyLower = getStatusKey(gameAccount.status).toLowerCase();
                const playerCount = gameAccount.players?.length ?? 0;
                const fallbackDeck = buildDeterministicDeck(`${gameAccount.gameId}-fallback`);
                let fallbackUsed = false;
                if (
                    allowFallback
                    && revealedHand.length < 2
                    && playerAccount.handLen === 0
                    && !['WaitingForPlayers', 'Shuffling', 'Dealing'].includes(statusKey)
                ) {
                    const heroIndex = myOnChainIndex >= 0 ? myOnChainIndex : 0;
                    const handOffset = heroIndex * 2;
                    revealedHand = fallbackDeck.slice(handOffset, handOffset + 2).map(cardFromIndex);
                    if (revealedCommunity.length === 0 && gameAccount.communityCardsLen === 0) {
                        const count = communityCountFromStatus(statusKey);
                        const communityOffset = playerCount * 2;
                        revealedCommunity = fallbackDeck
                            .slice(communityOffset, communityOffset + count)
                            .map(cardFromIndex);
                    }
                    fallbackUsed = true;
                }

                if (
                    allowFallback
                    && (statusKeyLower === 'showdown' || statusKeyLower === 'finished')
                    && (revealedCommunity.length < 5)
                ) {
                    const communityOffset = playerCount * 2;
                    revealedCommunity = fallbackDeck
                        .slice(communityOffset, communityOffset + 5)
                        .map(cardFromIndex);
                    fallbackUsed = true;
                }

                if (mpcMode === 'devnet-fallback' && allowFallback) {
                    setMpcDemoFallback(fallbackUsed);
                } else if (mpcDemoFallback) {
                    setMpcDemoFallback(false);
                }

                const visibleCommunity = communityCountFromStatus(statusKey);
                if (visibleCommunity === 0) {
                    revealedCommunity = [];
                } else if (revealedCommunity.length > visibleCommunity) {
                    revealedCommunity = revealedCommunity.slice(0, visibleCommunity);
                }

                if (
                    autoWalletOps &&
                    publicKey
                    && hostKey
                    && hostKey.equals(publicKey)
                    && (playerAccount.chips ?? 0) < tableBuyIn
                    && Date.now() - lastChipSyncRef.current > 15000
                ) {
                    try {
                        await devnetSyncChips({
                            connection,
                            wallet: anchorWallet,
                            programId: programKey,
                            gamePda,
                            player: publicKey,
                            amount: tableBuyIn
                        });
                        lastChipSyncRef.current = Date.now();
                    } catch (syncError) {
                        console.warn('[Refresh] devnet sync chips failed', syncError);
                    }
                }
                
                // Update game state in a single call to avoid race conditions
                if (gameAccount.players.length > 0) {
                    const potNow = Number(gameAccount.pot ?? 0);
                    const betNow = Number(gameAccount.currentBet ?? 0);
                    const playerIdxNow = Number(gameAccount.currentPlayerIndex ?? -1);
                    const prevOnChain = lastOnChainRef.current;
                    const statusNow = getStatusKey(gameAccount.status);
                    const changed = potNow !== prevOnChain.pot
                        || betNow !== prevOnChain.currentBet
                        || playerIdxNow !== prevOnChain.currentPlayerIndex
                        || statusNow !== prevOnChain.status;
                    if (changed) {
                        lastOnChainRef.current = {
                            pot: potNow,
                            currentBet: betNow,
                            currentPlayerIndex: playerIdxNow,
                            status: statusNow,
                        };
                    }
                    const statusMap: Record<string, GameState['stage']> = {
                        waitingforplayers: 'preflop',
                        waiting_for_players: 'preflop',
                        shuffling: 'preflop',
                        dealing: 'preflop',
                        preflop: 'preflop',
                        flop: 'flop',
                        turn: 'turn',
                        river: 'river',
                        showdown: 'showdown',
                        finished: 'showdown'
                    };
                    const mappedStage = statusMap[statusNow.toLowerCase()] ?? 'preflop';
                    const statusKey = statusNow;
                    const statusKeyLower = statusKey.toLowerCase();
                    const currentIndex = Math.max(0, Math.min(gameAccount.currentPlayerIndex, gameState.players.length - 1));
                    const currentPlayerId = gameState.players[currentIndex]?.id ?? gameState.currentPlayerId;

                    const handKey = `${gameAccount.gameId ?? onChainGameId}:${gameAccount.dealerIndex ?? 0}`;
                    if (
                        ['preflop', 'flop', 'turn', 'river'].includes(statusKeyLower)
                        && lastHandKeyRef.current !== handKey
                    ) {
                        const snapshot: Record<string, number> = {};
                        gameState.players.forEach((player, index) => {
                            const onChainState = onChainPlayerStates[index];
                            if (onChainState) {
                                snapshot[player.id] = Number(onChainState.chips ?? 0);
                            }
                        });
                        handStartChipsRef.current = snapshot;
                        lastHandKeyRef.current = handKey;
                    }

                    const fallbackHands = allowFallback
                        ? Array.from({ length: playerCount }, (_, idx) =>
                            fallbackDeck.slice(idx * 2, idx * 2 + 2).map(cardFromIndex)
                        )
                        : [];
                    
                    setGameState((prev) => {
                        const updatedPlayers = prev.players.map((player, index) => {
                            const onChainState = onChainPlayerStates[index];
                            const basePlayer = {
                                ...player,
                                isActive: index === currentIndex
                            };

                            if (onChainState) {
                                const chips = Number(onChainState.chips ?? 0);
                                const currentBet = Number(onChainState.currentBet ?? 0);
                                return {
                                    ...basePlayer,
                                    chips,
                                    currentBet,
                                    isFolded: Boolean(onChainState.hasFolded),
                                    isAllIn: chips === 0,
                                    ...(player.id === myPlayerId && revealedHand.length === 2
                                        ? { cards: [revealedHand[0], revealedHand[1]] }
                                        : (allowFallback
                                            && (statusKeyLower === 'showdown' || statusKeyLower === 'finished')
                                            && fallbackHands[index]?.length === 2
                                            ? { cards: [fallbackHands[index][0], fallbackHands[index][1]] }
                                            : {}))
                                };
                            }

                            // Apply revealed hand to hero player
                            if (player.id === myPlayerId && revealedHand.length === 2) {
                                return { ...basePlayer, cards: [revealedHand[0], revealedHand[1]] };
                            }
                            if (
                                allowFallback
                                && (statusKeyLower === 'showdown' || statusKeyLower === 'finished')
                                && fallbackHands[index]?.length === 2
                            ) {
                                return { ...basePlayer, cards: [fallbackHands[index][0], fallbackHands[index][1]] };
                            }
                            return basePlayer;
                        });

                        let winners = prev.winners;
                        if ((statusKeyLower === 'showdown' || statusKeyLower === 'finished') && !prev.winners) {
                            // Save pot before it resets to 0
                            const potBeforeReset = Number(gameAccount.pot) > 0 ? Number(gameAccount.pot) : prev.pot;
                            if (potBeforeReset > 0) {
                                setLastWinPot(potBeforeReset);
                            }

                            const compareEval = (a: ReturnType<typeof evaluateHand>, b: ReturnType<typeof evaluateHand>) => {
                                if (a.score !== b.score) return a.score - b.score;
                                const len = Math.max(a.tieBreakers.length, b.tieBreakers.length);
                                for (let i = 0; i < len; i += 1) {
                                    const av = a.tieBreakers[i] ?? 0;
                                    const bv = b.tieBreakers[i] ?? 0;
                                    if (av !== bv) return av - bv;
                                }
                                return 0;
                            };

                            const canEvaluate = revealedCommunity.length === 5
                                && updatedPlayers.every((player) => player.isFolded || (player.cards && player.cards.length === 2));

                            if (canEvaluate) {
                                const evaluations = updatedPlayers
                                    .filter((player) => !player.isFolded && player.cards && player.cards.length === 2)
                                    .map((player) => ({
                                        id: player.id,
                                        eval: evaluateHand(player.cards as Card[], revealedCommunity)
                                    }));
                                if (evaluations.length > 0) {
                                    let best = evaluations[0];
                                    for (const candidate of evaluations.slice(1)) {
                                        if (compareEval(candidate.eval, best.eval) > 0) {
                                            best = candidate;
                                        }
                                    }
                                    const top = evaluations.filter((candidate) => compareEval(candidate.eval, best.eval) === 0);
                                    winners = top.map((candidate) => candidate.id);
                                }
                            } else {
                                const startChips = handStartChipsRef.current;
                                const deltas = updatedPlayers.map((player) =>
                                    (Number(player.chips ?? 0) - (startChips[player.id] ?? Number(player.chips ?? 0)))
                                );
                                const maxDelta = deltas.length ? Math.max(...deltas) : 0;
                                if (maxDelta > 0) {
                                    const maxWinners = updatedPlayers
                                        .filter((player, idx) => deltas[idx] === maxDelta && !player.isFolded)
                                        .map((player) => player.id);
                                    if (maxWinners.length >= 1) {
                                        winners = [maxWinners[0]];
                                    }
                                }
                            }

                            if (!winners || winners.length === 0) {
                                const nonFolded = updatedPlayers.filter((p) => !p.isFolded);
                                if (nonFolded.length === 1) {
                                    winners = [nonFolded[0].id];
                                }
                            }
                        }
                        
                        const resetForLobby = statusKeyLower === 'waitingforplayers' || statusKeyLower === 'waiting_for_players';
                        return {
                            ...prev,
                            stage: mappedStage,
                            pot: Number(gameAccount.pot),
                            currentBet: Number(gameAccount.currentBet),
                            currentPlayerId,
                            players: updatedPlayers,
                            communityCards: resetForLobby ? [] : (revealedCommunity.length > 0 ? revealedCommunity : prev.communityCards),
                            encryptedCommunityCards: resetForLobby ? 0 : (revealedCommunity.length > 0 ? 0 : encryptedCount),
                            winners: resetForLobby ? undefined : winners,
                            lastAction: changed
                                ? `On-chain update: ${statusKey} | pot ${potNow} | bet ${betNow} | turn ${currentIndex + 1}`
                                : prev.lastAction
                        };
                    });

                    if (statusKey === 'Showdown' || statusKey === 'Finished') {
                        setHandStarted(false);
                        setLobbyStatus('Hand complete. Start a new hand.');
                    }
                }
            } catch (error) {
                const message = formatError(error);
                if (message.includes('IDL missing account definitions')) {
                    setOnChainStatus('IDL missing account definitions; skipping refresh');
                    return;
                }
                throw error;
            }
        } catch (error) {
            setOnChainStatus(formatError(error));
        }
    };

    const handleUserAction = (action: BetAction, amount?: number) => {
        if (!handStarted) {
            return;
        }

        // Demo/local mode: if there's no on-chain game, apply action locally.
        if (!onChainGamePda) {
            setGameState((prev) => handlePlayerAction(prev, myPlayerId, action, amount));
            return;
        }

        if (!programId || !connected || !publicKey || !anchorWallet || !onChainPlayerPda) {
            setOnChainStatus('Create/Join game first to send on-chain bets');
            return;
        }
        if (onChainGame && !isMyOnChainTurn) {
            setOnChainStatus('❌ Not your turn on-chain');
            setShowingError(true);
            setTimeout(() => setShowingError(false), 4000);
            return;
        }

        const onChainCurrentBet = Number(onChainGame?.currentBet ?? gameState.currentBet ?? 0);
        const myOnChainBet = Number(onChainPlayer?.currentBet ?? myPlayer?.currentBet ?? 0);
        const callAmount = Math.max(0, onChainCurrentBet - myOnChainBet);
        const normalizedAction = action === 'check' ? 'call' : action;
        const amountLamports = normalizedAction === 'raise'
            ? Math.max(0, Math.floor(amount ?? 0))
            : normalizedAction === 'call'
                ? Math.max(0, Math.floor(callAmount))
                : 0;
        

        if (betInFlight) {
            return;
        }

        const betKey = `${normalizedAction}:${amountLamports}:${onChainGamePda?.toBase58() ?? 'no-game'}:${publicKey?.toBase58() ?? 'no-player'}`;
        const lastBet = lastBetKeyRef.current;
        if (lastBet && lastBet.key === betKey && Date.now() - lastBet.at < 5000) {
            return;
        }

        void (async () => {
            try {
                setBetInFlight(true);
                lastBetKeyRef.current = { key: betKey, at: Date.now() };
                setOnChainStatus('Sending bet on-chain...');
                
                // Refresh game state first to get latest player list
                const programKey = new PublicKey(programId);
                const gameAccount = await fetchGame({ connection, wallet: anchorWallet, programId: programKey, gamePda: onChainGamePda });

                try {
                    await fetchPlayerState({ connection, wallet: anchorWallet, programId: programKey, playerStatePda: onChainPlayerPda });
                } catch (error) {
                    const message = formatError(error);
                    if (message.includes('AccountDiscriminatorMismatch') || message.includes('Invalid account discriminator')) {
                        await repairPlayerState({
                            connection,
                            wallet: anchorWallet,
                            programId: programKey,
                            gamePda: onChainGamePda,
                            playerStatePda: onChainPlayerPda
                        });
                    } else {
                        throw error;
                    }
                }
                
                // Get ALL player state PDAs (excluding our own for remaining accounts)
                const allPlayerStates = gameAccount.players
                    ? gameAccount.players
                        .map((playerKey: string | PublicKey) => {
                            try {
                                return typeof playerKey === 'string' ? new PublicKey(playerKey) : playerKey;
                            } catch {
                                return null;
                            }
                        })
                        .filter((key): key is PublicKey => Boolean(key))
                        .map((playerKey) => derivePlayerStatePda(programKey, onChainGamePda, playerKey)[0])
                    : [];
                // Exclude our own PDA from remaining accounts (it's passed separately)
                const remainingPlayerStates = allPlayerStates.filter((pda) => !pda.equals(onChainPlayerPda));
                const result = await placeBet({
                    connection,
                    wallet: anchorWallet,
                    programId: programKey,
                    gamePda: onChainGamePda,
                    playerStatePda: onChainPlayerPda,
                    remainingPlayerStates,
                    amountLamports,
                    action: normalizedAction === 'fold' ? 'fold' : normalizedAction === 'call' ? 'call' : 'raise'
                });
                setLastSignature(result.signature);
                if (autoWalletOps && chipMint && (normalizedAction === 'call' || normalizedAction === 'raise')) {
                    const hostKey = resolveHostKey();
                    if (!hostKey) {
                        setOnChainStatus('Host public key is required for chip transfer');
                        return;
                    }
                    const treasuryKey = resolveTreasuryKey();
                    const chipAmount = amountLamports;
                    setOnChainStatus('Paying bet with chips...');
                    const payment = await payBetChips({
                        connection,
                        wallet,
                        mint: chipMint,
                        host: treasuryKey ?? hostKey,
                        amount: chipAmount
                    });
                    if (payment.signature) {
                        setTxEntryPayment(payment.signature);
                    }
                    await refreshChipBalance(chipMint, publicKey);
                }
                setOnChainStatus('Bet sent on-chain');
                await refreshOnChainState(onChainGamePda, onChainPlayerPda);
            } catch (error) {
                const errorMsg = formatError(error);
                if (errorMsg.includes('already been processed')) {
                    setOnChainStatus('Bet already processed on-chain');
                    await refreshOnChainState(onChainGamePda, onChainPlayerPda ?? undefined);
                    return;
                }
                console.error('[UserAction] Error:', errorMsg);
                setOnChainStatus(`❌ ${errorMsg}`);
                setShowingError(true);
                // Clear error after 10 seconds
                setTimeout(() => setShowingError(false), 10000);
            } finally {
                setBetInFlight(false);
            }
        })();
    };

    const handlePassTurn = () => {
        if (!handStarted) return;
        if (onChainGamePda) {
            const onChainCurrentBet = Number(onChainGame?.currentBet ?? gameState.currentBet ?? 0);
            const myOnChainBet = Number(onChainPlayer?.currentBet ?? myPlayer?.currentBet ?? 0);
            const toCall = Math.max(0, onChainCurrentBet - myOnChainBet);
            if (isMyFoldedOnChain) {
                handleUserAction('fold');
                return;
            }
            handleUserAction(toCall > 0 ? 'fold' : 'check');
            return;
        }
        handleUserAction('check');
    };

    // Debug: Log auto-skip conditions every time they change
    // AutoSkip Debug disabled - too verbose
    // useEffect(() => {
    //     if (onChainGamePda && onChainGame) {
    //         const statusKey = getStatusKey(onChainGame.status);
    //         // Debug info removed
    //     }
    // }, [onChainGamePda, onChainGame, isMyOnChainTurn, isMyFoldedOnChain, onChainPlayer, betInFlight, myOnChainIndex]);

    // Auto-skip for folded player - DISABLED to prevent wallet popup
    // Bot worker will handle skipping folded player turns using host keypair
    useEffect(() => {
        if (!onChainGamePda || !onChainGame) {
            return;
        }
        if (!isMyOnChainTurn || !isMyFoldedOnChain) {
            return;
        }
        
        // Just show status message - bot worker will handle the skip
        setOnChainStatus('You are folded. Bots will skip your turn automatically.');
        // Don't call handleUserAction - this would trigger wallet popup
    }, [
        onChainGamePda,
        onChainGame,
        isMyOnChainTurn,
        isMyFoldedOnChain
    ]);

    // DISABLED: Old auto-skip code that triggered wallet popup
    /*
    useEffect(() => {
        if (!onChainGamePda || !onChainGame) {
            return;
        }
        if (!isMyOnChainTurn || !isMyFoldedOnChain) {
            return;
        }
        if (betInFlight) {
            return;
        }
        
        const statusKey = getStatusKey(onChainGame.status);
        const validStatuses = ['preflop', 'flop', 'turn', 'river'];
        if (!validStatuses.includes(statusKey.toLowerCase())) {
            return;
        }

        const turnKey = `${onChainGameId}:${onChainGame.currentPlayerIndex}:${statusKey}`;
        const lastSkip = autoSkipFoldedTurnRef.current;
        if (lastSkip && lastSkip.key === turnKey) {
            console.log('[AutoSkip] Already attempted this turn, waiting...');
            return;
        }
        autoSkipFoldedTurnRef.current = { key: turnKey, at: Date.now() };
        console.log('[AutoSkip] *** EXECUTING FOLD ***', { turnKey, isMyFoldedOnChain });
        setOnChainStatus('Skipping folded turn...');
        handleUserAction('fold');
    }, [
        onChainGamePda,
        onChainGame,
        isMyOnChainTurn,
        isMyFoldedOnChain,
        betInFlight,
        onChainGameId,
        handleUserAction
    ]);
    */

    // Handle game end - redirect to main page after showing winner
    const handleGameEnd = useCallback(async () => {
        console.log('[GameEnd] Game finished, preparing to reset...');
        
        // Reset all game state
        setInGame(false);
        setHandStarted(false);
        setWaitingForPlayers(false);
        setOnChainGamePda(null);
        setOnChainPlayerPda(null);
        setOnChainGame(null);
        setOnChainPlayer(null);
        setEntryQueued(false);
        setEntryPaymentDone(false);
        setPlayersSeated(false);
        setBotsEnabled(false);
        
        // Generate new game ID for next game
        setOnChainGameId(Math.floor(Date.now() / 1000));
        
        // Reset game state to lobby
        setGameState(initializeLobby());
        
        // Refresh chip balance
        if (chipMint && publicKey) {
            await refreshChipBalance(chipMint, publicKey);
        }
        
        setLobbyStatus('Game finished! Create a new game to play again.');
        setOnChainStatus('');
        console.log('[GameEnd] Reset complete, ready for new game');
    }, [chipMint, publicKey]);

    // Watch for game end (Finished status) - NO AUTO REDIRECT
    // User will click "Return to Lobby" button manually to see results
    useEffect(() => {
        if (!onChainGame) return;
        const statusKey = getStatusKey(onChainGame.status).toLowerCase();
        if (statusKey === 'finished' && gameState.winners) {
            console.log('[GameEnd] Game finished! Winners:', gameState.winners);
            // Don't auto-redirect - let user see the results and click button
        }
    }, [onChainGame, gameState.winners]);

    useEffect(() => {
        if (!onChainGame || !chipMint || !wallet?.publicKey) return;
        const statusKey = getStatusKey(onChainGame.status).toLowerCase();
        if (statusKey !== 'finished' || !gameState.winners || gameState.winners.length === 0) return;
        const hostKey = onChainGame.host?.toString?.() ?? String((onChainGame as any).host ?? '');
        if (!hostKey || wallet.publicKey.toBase58() !== hostKey) return;

        const winnerId = gameState.winners[0];
        const winnerIdx = gameState.players.findIndex((p) => p.id === winnerId);
        const winnerPubkeyRaw = winnerIdx >= 0 ? onChainGame.players?.[winnerIdx] : null;
        let winnerPubkey: PublicKey | null = null;
        if (winnerPubkeyRaw) {
            try {
                winnerPubkey = typeof winnerPubkeyRaw === 'string'
                    ? new PublicKey(winnerPubkeyRaw)
                    : winnerPubkeyRaw;
            } catch {
                winnerPubkey = null;
            }
        }
        const potAmount = lastWinPot > 0 ? lastWinPot : Number(onChainGame.pot ?? 0);
        if (!winnerPubkey || potAmount <= 0) return;

        const transferKey = `${onChainGameId}:${winnerPubkey.toBase58()}:${potAmount}`;
        if (lastWinningsTransferRef.current === transferKey) return;
        lastWinningsTransferRef.current = transferKey;

        void (async () => {
            try {
                setOnChainStatus('Transferring winnings to winner...');
                await transferWinnings({
                    connection,
                    wallet,
                    mint: chipMint,
                    winner: winnerPubkey,
                    amount: potAmount
                });
                await refreshChipBalance(chipMint, wallet.publicKey);
            } catch (err) {
                console.warn('[AutoTransfer] Failed to transfer winnings:', err);
            } finally {
                setOnChainStatus('');
            }
        })();
    }, [onChainGame, gameState.winners, chipMint, wallet, connection, lastWinPot, onChainGameId]);

    useEffect(() => {
        if (!botsEnabled) return;
        if (!onChainGamePda || !onChainGame) return;

        const statusKey = getStatusKey(onChainGame.status);
        if (!['PreFlop', 'Flop', 'Turn', 'River'].includes(statusKey)) return;

        const interval = setInterval(() => {
            if (!isMyOnChainTurn) {
                turnStallRef.current = null;
                return;
            }
            if (betInFlight) return;

            const stallKey = `${onChainGameId}:${onChainGame.currentPlayerIndex}:${statusKey}:${onChainGame.currentBet ?? 0}`;
            const stall = turnStallRef.current;
            if (!stall || stall.key !== stallKey) {
                turnStallRef.current = { key: stallKey, at: Date.now() };
                return;
            }

            if (Date.now() - stall.at < 8000) return;

            const lastAuto = autoActTurnRef.current;
            if (lastAuto && lastAuto.key === stallKey && Date.now() - lastAuto.at < 12000) {
                return;
            }

            const onChainCurrentBet = Number(onChainGame?.currentBet ?? gameState.currentBet ?? 0);
            const myOnChainBet = Number(onChainPlayer?.currentBet ?? myPlayer?.currentBet ?? 0);
            const toCall = Math.max(0, onChainCurrentBet - myOnChainBet);
            autoActTurnRef.current = { key: stallKey, at: Date.now() };
            setOnChainStatus('Auto-acting to avoid stall...');
            handleUserAction(toCall > 0 ? 'fold' : 'check');
        }, 1500);

        return () => clearInterval(interval);
    }, [
        botsEnabled,
        onChainGamePda,
        onChainGame,
        onChainGameId,
        isMyOnChainTurn,
        betInFlight,
        onChainPlayer?.currentBet,
        myPlayer?.currentBet,
        gameState.currentBet,
        handleUserAction
    ]);

  const handleNextHand = () => {
      console.log('[DealNextHand] local start', {
          handStarted,
          stage: gameState.stage,
          winners: gameState.winners
      });
      setDisplayWinners(null);
      setLastWinPot(0);
      setHandStarted(true);
      setGameState(prev => startNewHand(prev));
  };

  const handleStartLocalDemo = () => {
      setBotsEnabled(true);
      setWaitingForPlayers(false);
      setOnChainGamePda(null);
      setOnChainPlayerPda(null);
      setOnChainGame(null);
      setOnChainPlayer(null);
      setEntryQueued(false);
      setEntryPaymentDone(false);
      setPlayersSeated(true);
      setSeatedPlayers(4);
      setHandStarted(true);
      setInGame(true);
      setGameState(() => startNewHand(initializeLobby()));
      setLobbyStatus('Local demo mode started. Your seat is player-1.');
  };

  const handleNextHandOnChain = async () => {
      console.log('[DealNextHand] on-chain start', {
          connected,
          publicKey: publicKey?.toBase58(),
          programId,
          onChainGamePda: onChainGamePda?.toBase58(),
          onChainPlayerPda: onChainPlayerPda?.toBase58(),
          status: onChainGame ? getStatusKey(onChainGame.status) : 'unknown'
      });
      if (!programId || !connected || !publicKey || !anchorWallet || !onChainGamePda) {
          console.warn('[DealNextHand] missing on-chain prerequisites, falling back to local');
          handleNextHand();
          return;
      }

      try {
          const programKey = new PublicKey(programId);
          const gameAccount = await fetchGame({ connection, wallet: anchorWallet, programId: programKey, gamePda: onChainGamePda });
          const statusKey = getStatusKey(gameAccount.status).toLowerCase();
          console.log('[DealNextHand] fetched game', {
              statusKey,
              currentPlayerIndex: gameAccount.currentPlayerIndex,
              players: gameAccount.players?.length ?? 0
          });
          const remainingPlayerStates = (gameAccount.players ?? [])
              .map((playerKey: string | PublicKey) => {
                  try {
                      return typeof playerKey === 'string' ? new PublicKey(playerKey) : playerKey;
                  } catch {
                      return null;
                  }
              })
              .filter((key): key is PublicKey => Boolean(key))
              .map((playerKey) => derivePlayerStatePda(programKey, onChainGamePda, playerKey)[0]);
          const uniqueRemainingPlayerStates = Array.from(
              new Map(remainingPlayerStates.map((pda) => [pda.toBase58(), pda])).values()
          );
          console.log('[DealNextHand] remaining player states', {
              count: remainingPlayerStates.length,
              unique: uniqueRemainingPlayerStates.length
          });

          // Save pot before resolve (it will be reset to 0)
          const potBeforeResolve = Number(gameAccount.pot ?? 0);
          console.log('[DealNextHand] pot before resolve:', potBeforeResolve);

          if (statusKey === 'showdown') {
              setOnChainStatus('Resolving showdown on-chain...');
              // Send all player states so pot can be distributed
              const result = await resolveShowdown({
                  connection,
                  wallet: anchorWallet,
                  programId: programKey,
                  gamePda: onChainGamePda,
                  remainingPlayerStates: uniqueRemainingPlayerStates,
              });
              console.log('[DealNextHand] resolveShowdown', { signature: result.signature });
              setLastSignature(result.signature);
              await refreshOnChainState(onChainGamePda, onChainPlayerPda ?? undefined);
              
              // Transfer SPL token winnings to winner
              if (chipMint && potBeforeResolve > 0 && gameState.winners && gameState.winners.length > 0) {
                  try {
                      const winnerPlayer = gameState.players.find(p => gameState.winners?.includes(p.id));
                      if (winnerPlayer) {
                          // Find winner's public key from on-chain players
                          const winnerIdx = gameState.players.findIndex(p => p.id === winnerPlayer.id);
                          const winnerPubkeyRaw = gameAccount.players?.[winnerIdx];
                          let winnerPubkey: PublicKey | null = null;
                          if (winnerPubkeyRaw) {
                              try {
                                  winnerPubkey = typeof winnerPubkeyRaw === 'string'
                                      ? new PublicKey(winnerPubkeyRaw)
                                      : winnerPubkeyRaw;
                              } catch {
                                  winnerPubkey = null;
                              }
                          }
                          if (winnerPubkey && !winnerPubkey.equals(PublicKey.default)) {
                              setOnChainStatus('Transferring winnings to winner...');
                              const winAmount = Math.floor(potBeforeResolve / gameState.winners.length);
                              await transferWinnings({
                                  connection,
                                  wallet,
                                  mint: chipMint,
                                  winner: winnerPubkey,
                                  amount: winAmount,
                              });
                              console.log(`[DealNextHand] Transferred ${winAmount} chips to winner ${winnerPubkey.toBase58()}`);
                          }
                      }
                  } catch (err) {
                      console.warn('[DealNextHand] Failed to transfer winnings:', err);
                  }
              }
          }

          const postResolve = await fetchGame({ connection, wallet: anchorWallet, programId: programKey, gamePda: onChainGamePda });
          const postStatus = getStatusKey(postResolve.status).toLowerCase();
          console.log('[DealNextHand] postResolve status', { postStatus });
          if (postStatus === 'finished') {
              setOnChainStatus('Resetting hand on-chain...');
              // Send all player states so hasFolded can be cleared
              const result = await resetHand({
                  connection,
                  wallet: anchorWallet,
                  programId: programKey,
                  gamePda: onChainGamePda,
                  remainingPlayerStates: uniqueRemainingPlayerStates,
              });
              console.log('[DealNextHand] resetHand', { signature: result.signature });
              setLastSignature(result.signature);
              await refreshOnChainState(onChainGamePda, onChainPlayerPda ?? undefined);
              if (chipMint && publicKey) {
                  await refreshChipBalance(chipMint, publicKey);
              }
              setHandStarted(false);
              setGameState((prev) => ({
                  ...prev,
                  stage: 'preflop',
                  pot: 0,
                  currentBet: 0,
                  communityCards: [],
                  encryptedCommunityCards: 0,
                  winners: undefined,
                  lastAction: 'Hand reset on-chain',
                  players: prev.players.map((player) => ({
                      ...player,
                      isActive: false,
                      isFolded: false,
                      isAllIn: false,
                      currentBet: 0,
                      cards: []
                  }))
              }));
              setLobbyStatus('Hand reset. Seat players and start hand.');
              return;
          }

          setOnChainStatus('Showdown still pending. Waiting for MPC/resolve.');
      } catch (error: any) {
          console.error('[DealNextHand] failed', error);
          if (error?.transactionLogs) {
              console.error('[DealNextHand] transactionLogs', error.transactionLogs);
          }
          setOnChainStatus(formatError(error));
      }
  };

  const handleStartHandMpc = async () => {
      setMxeNotReady(false);
      // Clear local fold state for new hand
      setGameState((prev) => ({
          ...prev,
          players: prev.players.map((p) => ({
              ...p,
              isFolded: false,
              currentBet: 0,
              isAllIn: false
          }))
      }));
      if (!playersSeated) {
          setLobbyStatus('Seat players first');
          return;
      }

      if (shuffleQueueInFlight) {
          setLobbyStatus('MPC shuffle already in progress');
          return;
      }

      if (!programId || !connected || !publicKey || !anchorWallet || !onChainGamePda) {
          setLobbyStatus('Complete private entry before starting a hand.');
          return;
      }

      if (botsEnabled) {
          try {
              const programKey = new PublicKey(programId);
              setLobbyStatus('Waiting for bots to join...');
              const deadline = Date.now() + 30000;
              let lastPlayers = 0;
              let statusKey = '';
              while (Date.now() < deadline) {
                  const gameAccount = await fetchGame({
                      connection,
                      wallet: anchorWallet,
                      programId: programKey,
                      gamePda: onChainGamePda
                  });
                  const players = gameAccount.players ?? [];
                  lastPlayers = players.length;
                  statusKey = getStatusKey(gameAccount.status).toLowerCase();
                  const waiting = statusKey === 'waitingforplayers' || statusKey === 'waiting_for_players';
                  if (waiting && players.length >= seatedPlayers) {
                      break;
                  }
                  await sleep(2000);
              }
              const waiting = statusKey === 'waitingforplayers' || statusKey === 'waiting_for_players';
              if (!waiting || lastPlayers < seatedPlayers) {
                  setLobbyStatus('Bots still joining. Make sure bot worker is running, then try again.');
                  return;
              }
          } catch (error) {
              setLobbyStatus(`Bot check failed: ${formatError(error)}`);
              return;
          }
      }

      try {
          setShuffleQueueInFlight(true);
          const programKey = new PublicKey(programId);
          const resolvedPlayerPda = onChainPlayerPda ?? derivePlayerStatePda(programKey, onChainGamePda, publicKey)[0];

          try {
              await fetchPlayerState({ connection, wallet: anchorWallet, programId: programKey, playerStatePda: resolvedPlayerPda });
          } catch (error) {
              const message = formatError(error);
              if (message.includes('AccountDiscriminatorMismatch') || message.includes('Invalid account discriminator')) {
                  await repairPlayerState({
                      connection,
                      wallet: anchorWallet,
                      programId: programKey,
                      gamePda: onChainGamePda,
                      playerStatePda: resolvedPlayerPda
                  });
              } else {
                  throw error;
              }
          }

          if (!clientKeyRef.current) {
              ensureClientKeypair();
          }

          setLobbyStatus('Queueing MPC shuffle & deal...');

          // Generate random seed for shuffle and nonce for client encryption
          const seedBytes = crypto.getRandomValues(new Uint8Array(16));
          const shuffleSeed = BigInt('0x' + Array.from(seedBytes).map(b => b.toString(16).padStart(2, '0')).join(''));
          
          const nonceBytes = crypto.getRandomValues(new Uint8Array(16));
          const clientNonce = BigInt('0x' + Array.from(nonceBytes).map(b => b.toString(16).padStart(2, '0')).join(''));

          try {
              const result = await queueShuffleAndDealCardsV3({
                  connection,
                  wallet: anchorWallet,
                  programId: programKey,
                  gamePda: onChainGamePda,
                  gameId: onChainGameId,
                  clusterOffset,
                  playerStatePda: resolvedPlayerPda,
                  clientPubkey: clientKeyRef.current,
                  shuffleSeed,
                  clientNonce
              });
              setLastSignature(result.signature);
          } catch (queueError) {
              const msg = formatError(queueError);
              if (msg.includes('already been processed')) {
                  setLastSignature('already-processed');
              } else {
                  throw queueError;
              }
          }
          setOnChainStatus('MPC shuffle queued');
          setHandStarted(true);
          setGameState(prev => {
              const next = startNewHand(prev);
              return {
                  ...next,
                  communityCards: [],
                  encryptedCommunityCards: 0,
                  players: next.players.map((player) => ({
                      ...player,
                      cards: [undefined, undefined]
                  })),
                  lastAction: 'MPC shuffle queued'
              };
          });
          // Poll on-chain game state to reflect encrypted cards after callback
          const pollStart = Date.now();
          while (Date.now() - pollStart < 120000) {
              const [gameAccount, playerAccount] = await Promise.all([
                  fetchGame({ connection, wallet: anchorWallet, programId: programKey, gamePda: onChainGamePda }),
                  fetchPlayerState({ connection, wallet: anchorWallet, programId: programKey, playerStatePda: onChainPlayerPda ?? derivePlayerStatePda(programKey, onChainGamePda, publicKey)[0] })
              ]);
              if (gameAccount.communityCardsLen > 0 || playerAccount.handLen > 0) {
                  const encryptedCount = Math.max(0, Math.min(5, Math.ceil(gameAccount.communityCardsLen / 80)));
                  let revealedCommunity: Card[] = [];
                  if (clientPrivateKeyRef.current && gameAccount.communityCardsData?.length) {
                      const decodedList = decodeSharedEncryptedStructs(gameAccount.communityCardsData);
                      revealedCommunity = decodedList.map((decoded) => {
                          const sharedSecret = x25519.getSharedSecret(clientPrivateKeyRef.current as Uint8Array, decoded.encryptionKey);
                          const cipher = new RescueCipher(sharedSecret);
                          const plain = cipher.decrypt(decoded.ciphertexts, decoded.nonce);
                          const cardValue = Number(plain[0] % 256n);
                          return cardFromIndex(cardValue);
                      });
                  }
                  setGameState((prev) => ({
                      ...prev,
                      communityCards: revealedCommunity,
                      encryptedCommunityCards: revealedCommunity.length > 0 ? 0 : encryptedCount
                  }));
                  if (playerAccount.handLen > 0 && clientPrivateKeyRef.current) {
                      const decodedList = decodeSharedEncryptedStructs(playerAccount.handData);
                      if (decodedList.length > 0) {
                          const revealedHand = decodedList.map((decoded) => {
                              const sharedSecret = x25519.getSharedSecret(clientPrivateKeyRef.current as Uint8Array, decoded.encryptionKey);
                              const cipher = new RescueCipher(sharedSecret);
                              const plain = cipher.decrypt(decoded.ciphertexts, decoded.nonce);
                              const cardValue = Number(plain[0] % 256n);
                              return cardFromIndex(cardValue);
                          }).slice(0, 2);
                          setGameState((prev) => ({
                              ...prev,
                              players: prev.players.map((player) =>
                                  player.id === myPlayerId ? { ...player, cards: [revealedHand[0], revealedHand[1]] } : player
                              )
                          }));
                      }
                  }
                  break;
              }
              await new Promise(resolve => setTimeout(resolve, 3000));
          }
          setLobbyStatus('Hand started (MPC queued, encrypted card visible)');
      } catch (error) {
          const message = formatError(error);
          if (message.includes('MxeKeysNotSet')) {
              setMxeNotReady(true);
              setLobbyStatus('⚠️ MXE keys not set on devnet yet. Wait and retry.');
              return;
          }
          if (message.includes('ComputationDefinitionNotCompleted')) {
              setLobbyStatus('⚠️ MPC shuffle circuit not finalized. Run scripts/upload-circuits.ts for shuffle_and_deal_cards_v3 and finalize CompDef.');
              return;
          }
          if (message.includes('Computation definition not initialized')) {
              setLobbyStatus('⚠️ MPC shuffle circuit not initialized. Run scripts/init-devnet.ts or upload/finalize CompDef.');
              return;
          }
          if (message.includes('AccountDiscriminatorMismatch') || message.includes('Invalid account discriminator')) {
              setLobbyStatus('⚠️ Player state corrupted. Click Reset Hand and Start Hand again.');
              return;
          }
          setLobbyStatus(message);
      } finally {
          setShuffleQueueInFlight(false);
      }
  };

    const seatLobbyPlayers = () => {
        if (seatedPlayers < 2) {
            setLobbyStatus('At least 2 players required');
            return;
        }

        setGameState(prev => {
            const heroChips = Number(chipBalance) || 0;
            const nextPlayers = prev.players.map((player, index) => {
                const seated = index < seatedPlayers;
                return {
                    ...player,
                    chips: seated ? (index === 0 ? heroChips : tableBuyIn) : 0,
                    isFolded: !seated,
                    isActive: false,
                    currentBet: 0
                    // Don't reset cards here - keep existing cards if any
                };
            });
            return {
                ...prev,
                players: nextPlayers,
                lastAction: 'Players seated'
            };
        });

        setPlayersSeated(true);
        setLobbyStatus('Players seated. Ready to start.');
    };

    const handlePrivateEntry = async () => {
        if (!programId) {
            updateEntryStatus('Program ID not set');
            return;
        }
        if (!connected || !publicKey || !anchorWallet) {
            updateEntryStatus('Connect wallet to request private entry');
            return;
        }
        if (entryQueueInFlight) {
            updateEntryStatus('Private entry already in progress');
            return;
        }

        try {
              setEntryQueueInFlight(true);
              if (!clientKeyRef.current) {
                  ensureClientKeypair();
              }

            const programKey = new PublicKey(programId);
            const hostKey = resolveHostKey();
            if (!hostKey) {
                updateEntryStatus('Host public key is required');
                return;
            }
            const treasuryKey = resolveTreasuryKey();
            const gamePda = onChainGamePda ?? deriveGamePda(programKey, hostKey, onChainGameId)[0];
            setOnChainGamePda(gamePda);

            updateEntryStatus('Creating private entry state...');
            let playerStatePda = onChainPlayerPda;
            const derivedPlayerState = derivePlayerStatePda(programKey, gamePda, publicKey)[0];
            if (!playerStatePda) {
                const existing = await connection.getAccountInfo(derivedPlayerState);
                if (existing) {
                    playerStatePda = derivedPlayerState;
                }
            }
            if (!playerStatePda) {
                try {
                    const initResult = await initPlayerState({
                        connection,
                        wallet: anchorWallet,
                        programId: programKey,
                        gamePda
                    });
                    playerStatePda = initResult.playerStatePda;
                    setLastSignature(initResult.signature);
                } catch (error) {
                    const message = formatError(error);
                    if (!message.toLowerCase().includes('already in use')) {
                        throw error;
                    }
                    playerStatePda = derivePlayerStatePda(programKey, gamePda, publicKey)[0];
                }
            }

            if (!playerStatePda) {
                throw new Error('Player state not found');
            }

            setOnChainPlayerPda(playerStatePda);

            const chipAmount = tableBuyIn;
            const balanceNumber = Number(chipBalance) || 0;
            if (chipAmount > 0 && balanceNumber < chipAmount) {
                throw new Error('Insufficient chip balance for this table');
            }

            if (!chipMint) {
                throw new Error('Mint chips first');
            }

            if (!entryPaymentDone) {
                updateEntryStatus('Paying entry fee with chips...');
                try {
                    const payment = await payEntryFee({
                        connection,
                        wallet,
                        mint: chipMint,
                        host: treasuryKey ?? hostKey,
                        amount: chipAmount
                    });
                    setTxEntryPayment(payment.signature);
                    setEntryPaymentDone(true);
                    setChipBalance((prev) => {
                        const current = Number(prev) || 0;
                        const next = Math.max(0, current - chipAmount);
                        return String(next);
                    });
                } catch (paymentError) {
                    const msg = formatError(paymentError);
                    if (msg.includes('already been processed')) {
                        setEntryPaymentDone(true);
                    } else {
                        throw paymentError;
                    }
                }
                // Don't refresh balance immediately - Solana tx may not be confirmed yet
                // Balance will update on next manual refresh
            }

            if (!clientKeyRef.current) {
                ensureClientKeypair();
            }

            if (!Number.isFinite(clusterOffset) || clusterOffset <= 0) {
                throw new Error('Invalid cluster offset. Check VITE_ARCIUM_CLUSTER_OFFSET');
            }
            if (!Number.isFinite(tableBuyIn) || tableBuyIn <= 0) {
                throw new Error('Invalid buy-in amount');
            }
            if (!clientKeyRef.current || clientKeyRef.current.length !== 32) {
                throw new Error('Client key missing or invalid');
            }

            // Generate random nonce for client encryption
            const nonceBytes = crypto.getRandomValues(new Uint8Array(16));
            const clientNonce = BigInt('0x' + Array.from(nonceBytes).map(b => b.toString(16).padStart(2, '0')).join(''));

            updateEntryStatus('Queueing MPC entry proof...');
            try {
                const queueResult = await queueProveEntryFee({
                    connection,
                    wallet: anchorWallet,
                    programId: programKey,
                    playerStatePda,
                    clusterOffset,
                    clientPubkey: clientKeyRef.current,
                    entryFee: BigInt(tableBuyIn),
                    clientNonce
                });
                setLastSignature(queueResult.signature);
                setTxEntryQueue(queueResult.signature);
            } catch (queueError) {
                const msg = formatError(queueError);
                if (msg.includes('already been processed')) {
                    setTxEntryQueue('already-processed');
                } else {
                    throw queueError;
                }
            }
            updateEntryStatus('Entry proof queued. Waiting for MPC callback...');
            setEntryQueued(true);

            // Auto-wait for MPC callback and complete join flow for host
            updateEntryStatus('Waiting for MPC callback confirmation...');
            const entryPaidConfirmed = await waitForEntryPaid({
                connection,
                wallet: anchorWallet,
                programId: programKey,
                playerStatePda,
                timeoutMs: 120000,
                pollIntervalMs: 3000,
                onStatusUpdate: (status) => updateEntryStatus(status)
            });

            if (entryPaidConfirmed) {
                // If user created the game, they are the host and already in players list
                if (txCreateGame) {
                    try {
                        await devnetSyncChips({
                            connection,
                            wallet: anchorWallet,
                            programId: programKey,
                            gamePda,
                            player: publicKey,
                            amount: tableBuyIn
                        });
                    } catch (syncError) {
                        console.warn('[Private Entry] devnet sync chips failed', syncError);
                    }
                    setTxJoinGame('host-mpc-verified');
                    updateEntryStatus('✓ MPC verified! Ready to enter table.');
                } else {
                    // Non-host needs to call joinGame
                    updateEntryStatus('MPC verified. Click Join Game to enter.');
                }
            } else {
                updateEntryStatus('⚠️ MPC callback timeout. Try Demo Mode or wait.');
            }
        } catch (error) {
            const message = formatError(error);
            if (message.includes('ComputationDefinitionNotCompleted')) {
                updateEntryStatus('⚠️ MPC not ready on devnet. Entry payment done. Try again later.');
                setEntryPaymentDone(true);
            } else if (message.includes('MxeKeysNotSet')) {
                updateEntryStatus('⚠️ MXE keys are not set on devnet yet. Try again later.');
                setEntryPaymentDone(true);
            } else {
                updateEntryStatus(message);
            }
        } finally {
            setEntryQueueInFlight(false);
        }
    };

    const clearStoredMint = (walletKey: PublicKey) => {
        const storageKey = `chipMint_${walletKey.toBase58()}`;
        window.localStorage.removeItem(storageKey);
        setChipMint(null);
        setChipBalance('0');
    };

    const refreshChipBalance = async (mint: PublicKey, owner: PublicKey) => {
        const mintInfo = await connection.getAccountInfo(mint);
        if (!mintInfo) {
            clearStoredMint(owner);
            setChipStatus('Chip mint not found on this network. Buy chips again.');
            return;
        }
        const balance = await fetchChipBalance({ connection, mint, owner });
        setChipBalance(balance);
    };

    const handleMintChips = async (bundleMultiplier = 1) => {
        if (!connected || !publicKey) {
            setChipStatus('Connect wallet to mint chips');
            return;
        }

        if (chipMintEnv && chipMint && chipMintEnv !== chipMint.toBase58()) {
            setChipStatus('Chip mint mismatch; check VITE_CHIP_MINT');
            return;
        }

        const hostKey = resolveHostKey();
        if (!hostKey) {
            setChipStatus('Host public key is required');
            return;
        }

        const multiplier = Math.max(1, Math.min(4, Math.round(bundleMultiplier)));
        const bundlePriceLamports = chipBundlePriceLamports * multiplier;
        const chipAmount = 5_000 * multiplier;

        try {
            setChipStatus(`Paying ${(0.1 * multiplier).toFixed(1)} SOL for ${chipAmount} chips...`);
            const paymentTx = new Transaction().add(SystemProgram.transfer({
                fromPubkey: publicKey,
                toPubkey: hostKey,
                lamports: bundlePriceLamports
            }));
            const paymentSig = await wallet.sendTransaction(paymentTx, connection);
            await connection.confirmTransaction(paymentSig, 'confirmed');
            setTxChipPurchase(paymentSig);

            setChipStatus('Preparing chip mint...');
            const mint = chipMint ?? (await getOrCreateMint(connection, wallet));
            setChipMint(mint);
            setChipStatus('Minting chips...');
            const { signature } = await mintChips({ connection, wallet, mint, amount: chipAmount });
            setLastSignature(signature);
            setTxChipMint(signature);
            await refreshChipBalance(mint, publicKey);
            setChipStatus('Chips minted');
        } catch (error) {
            setChipStatus(formatError(error));
        }
    };

    const handleRefreshChips = async () => {
        if (!connected || !publicKey || !chipMint) {
            setChipStatus('Mint chips first');
            return;
        }

        try {
            setChipStatus('Refreshing chip balance...');
            await refreshChipBalance(chipMint, publicKey);
            setChipStatus('Chip balance updated');
        } catch (error) {
            setChipStatus(formatError(error));
        }
    };


  const toggleTheme = () => {
    setTheme(prev => prev === 'midnight' ? 'synthwave' : 'midnight');
  };

        const winnersToShow = displayWinners ?? gameState.winners;
        const winnerNamesToShow = winnersToShow
                ? winnersToShow
                        .map((winnerId) => gameState.players.find((p) => p.id === winnerId)?.name ?? winnerId)
                        .filter(Boolean)
                : [];
        const winnerHandDescription = winnersToShow && winnersToShow.length > 0
            ? gameState.players.find((p) => p.id === winnersToShow[0])?.handDescription
            : undefined;

    if (!inGame) {
        return (
            <div className="min-h-screen bg-bg-main text-white flex items-center justify-center px-6">
                <div className="max-w-xl w-full bg-black/60 border border-white/10 rounded-3xl p-8 shadow-[0_0_60px_rgba(0,0,0,0.6)] text-center">
                    <div className="text-neon-blue font-display tracking-[0.4em] text-xs uppercase mb-3">Arcium Poker</div>
                    <h1 className="text-3xl md:text-4xl font-display font-bold mb-4">Crypto Bluff Demo</h1>
                    <p className="text-sm text-white/70 leading-relaxed mb-6">
                        Connect your wallet, then enter the table. Bots can fill the empty seats for a smooth demo.
                    </p>
                    <p className="text-xs text-amber-200/80 mb-6">
                        {privacyRule}
                    </p>
                    <div className="text-[11px] text-white/70 mb-4 space-y-1">
                        <div className="font-semibold text-white/80">Quick Flow</div>
                        <ol className="list-decimal list-inside space-y-0.5">
                            <li>Select a table (buy-in)</li>
                            <li>Buy chips (0.1 SOL → 5000 chips)</li>
                            <li>Create game</li>
                            <li>Private Entry (pay with chips + MPC proof)</li>
                            <li>Join game</li>
                            <li>Enter table & start hand</li>
                        </ol>
                    </div>
                    {showFlowStep && (
                        <div className="mb-4 inline-flex items-center gap-2 px-3 py-2 rounded-full border border-neon-blue/30 bg-neon-blue/10 text-neon-blue text-[11px] animate-pulse">
                            {flowStep}
                        </div>
                    )}
                    <div className="mb-4 text-[11px] text-white/70 space-y-1">
                        <div className="font-semibold text-white/80">Step Status</div>
                        <div>Chip purchase: {txChipPurchase ? 'done' : 'pending'} {txChipPurchase && (
                            <a className="ml-2 text-neon-blue/80 hover:text-neon-blue" href={`https://explorer.solana.com/tx/${txChipPurchase}?cluster=${cluster ?? 'devnet'}`} target="_blank" rel="noreferrer">view</a>
                        )}</div>
                        <div>Chip mint: {txChipMint ? 'done' : 'pending'} {txChipMint && (
                            <a className="ml-2 text-neon-blue/80 hover:text-neon-blue" href={`https://explorer.solana.com/tx/${txChipMint}?cluster=${cluster ?? 'devnet'}`} target="_blank" rel="noreferrer">view</a>
                        )}</div>
                        <div>Create game: {txCreateGame ? 'done' : 'pending'} {txCreateGame && (
                            <a className="ml-2 text-neon-blue/80 hover:text-neon-blue" href={`https://explorer.solana.com/tx/${txCreateGame}?cluster=${cluster ?? 'devnet'}`} target="_blank" rel="noreferrer">view</a>
                        )}</div>
                        <div>Entry payment: {txEntryPayment ? 'done' : 'pending'} {txEntryPayment && (
                            <a className="ml-2 text-neon-blue/80 hover:text-neon-blue" href={`https://explorer.solana.com/tx/${txEntryPayment}?cluster=${cluster ?? 'devnet'}`} target="_blank" rel="noreferrer">view</a>
                        )}</div>
                        <div>MPC queued: {txEntryQueue ? 'done' : 'pending'} {txEntryQueue && (
                            <a className="ml-2 text-neon-blue/80 hover:text-neon-blue" href={`https://explorer.solana.com/tx/${txEntryQueue}?cluster=${cluster ?? 'devnet'}`} target="_blank" rel="noreferrer">view</a>
                        )}</div>
                        <div>Join game: {txJoinGame ? 'done' : 'pending'} {txJoinGame && (
                            <a className="ml-2 text-neon-blue/80 hover:text-neon-blue" href={`https://explorer.solana.com/tx/${txJoinGame}?cluster=${cluster ?? 'devnet'}`} target="_blank" rel="noreferrer">view</a>
                        )}</div>
                    </div>
                    {(entryStatus || onChainStatus) && (
                        <div className="mb-4 space-y-1 text-[11px]">
                            {entryStatus && (
                                <div className="text-purple-200/80">{entryStatus}</div>
                            )}
                            {isInOnChainPlayers && mpcEncryptedPending && (
                                <div className="text-amber-200/80">MPC waiting: encrypted cards/community pending.</div>
                            )}
                            {onChainStatus && (
                                <div className="text-white/70">{onChainStatus}</div>
                            )}
                        </div>
                    )}
                    {onChainGamePda && (
                        <div className="mb-4 text-[11px] text-amber-200/80 border border-amber-300/30 rounded-md px-3 py-2 bg-black/40">
                            MPC mode: {mpcMode === 'devnet-fallback' ? 'Devnet (fallback enabled)' : 'Localnet (strict MPC)'}.
                            {mpcMode === 'devnet-fallback' && ' Callback delays are expected; UI continues with demo fallback.'}
                        </div>
                    )}
                    <div className="mb-4 text-[10px] text-white/60 space-y-1">
                        <div>Program: {programId ?? 'missing'}</div>
                        <div>Cluster offset: {clusterOffset}</div>
                        <div>RPC: {rpcUrl ? new URL(rpcUrl).hostname : 'default devnet'}</div>
                    </div>
                    <div className="flex flex-col gap-3">
                        <WalletMultiButton className="!bg-neon-blue/20 !text-neon-blue !border !border-neon-blue/40 hover:!bg-neon-blue/30 !rounded-full !px-4 !py-2" />
                        <button
                            onClick={handleStartLocalDemo}
                            className="rounded-full bg-emerald-500/20 text-emerald-100 border border-emerald-400/40 hover:bg-emerald-500/30 px-4 py-2 text-[10px] font-bold tracking-widest uppercase"
                        >
                            Enter Local Demo
                        </button>
                        <div className="flex flex-col gap-2 text-xs text-white/70">
                            <div>Chip balance: {chipBalance}</div>
                            <div className="grid grid-cols-2 gap-2">
                                {[1, 2, 3, 4].map((multiplier) => (
                                    <button
                                        key={multiplier}
                                        onClick={() => void handleMintChips(multiplier)}
                                        className="rounded-full bg-amber-500/20 text-amber-100 border border-amber-400/40 hover:bg-amber-500/30 px-4 py-2"
                                    >
                                        Buy {5_000 * multiplier} chips ({(0.1 * multiplier).toFixed(1)} SOL)
                                    </button>
                                ))}
                            </div>
                            {chipStatus && <div className="text-[10px] text-amber-200/80">{chipStatus}</div>}
                        </div>
                        <div className="flex flex-wrap gap-2 justify-center">
                            {[2000, 5000, 10000, 25000].map((amount) => (
                                <button
                                    key={amount}
                                    onClick={() => {
                                        setTableBuyIn(amount);
                                        setBuyInLamports(amount);
                                    }}
                                    className={`px-3 py-2 rounded-full text-[10px] font-bold tracking-widest uppercase border ${tableBuyIn === amount ? 'bg-neon-blue/20 text-neon-blue border-neon-blue/50' : 'bg-black/40 text-white/70 border-white/10 hover:bg-white/10'}`}
                                >
                                    {amount} chips
                                </button>
                            ))}
                        </div>
                        <div className="text-[10px] text-white/60">Selected table: {tableBuyIn} chips</div>
                        <div className="flex items-center gap-2 justify-center">
                            <label className="text-[10px] text-white/60">Game ID:</label>
                            <input
                                type="number"
                                value={onChainGameId}
                                onChange={(e) => setOnChainGameId(Math.max(0, Number(e.target.value) || 0))}
                                className="w-32 px-2 py-1 rounded bg-black/40 border border-white/20 text-white text-[10px]"
                            />
                        </div>
                        <div className="flex flex-wrap gap-2 justify-center">
                            <button
                                onClick={() => void handleCreateGameOnChain()}
                                disabled={createGameInFlight || Boolean(txCreateGame)}
                                className={`px-4 py-2 rounded-full text-[10px] font-bold tracking-widest uppercase border ${createGameInFlight || txCreateGame ? 'bg-white/10 text-white/40 border-white/10 cursor-not-allowed' : 'bg-neon-blue/20 text-neon-blue border-neon-blue/40 hover:bg-neon-blue/30'}`}
                            >
                                Create Game
                            </button>
                            <button
                                onClick={() => void handlePrivateEntry()}
                                className="px-4 py-2 rounded-full text-[10px] font-bold tracking-widest uppercase bg-purple-500/20 text-purple-200 border border-purple-400/40 hover:bg-purple-500/30"
                            >
                                Private Entry
                            </button>
                            <button
                                onClick={() => void handleJoinGameOnChain()}
                                className="px-4 py-2 rounded-full text-[10px] font-bold tracking-widest uppercase bg-emerald-500/20 text-emerald-200 border border-emerald-400/40 hover:bg-emerald-500/30"
                            >
                                Join Game
                            </button>
                        </div>
                        {(() => {
                            const balanceNumber = Number(chipBalance) || 0;
                            const hasJoinedGame = Boolean(txJoinGame);
                            const entryPaidCheck = Boolean(onChainPlayer?.entryPaid ?? (onChainPlayer as any)?.entry_paid);
                            // ALL conditions must be true: joined game AND MPC entry paid
                            const canEnterTable = Boolean(
                                connected
                                && publicKey
                                && chipMint
                                && balanceNumber >= tableBuyIn
                                && hasJoinedGame
                                && entryPaidCheck
                            );
                            return (
                                <button
                                    onClick={() => {
                                        if (!connected || !publicKey) {
                                            setLobbyStatus('Connect wallet first');
                                            return;
                                        }
                                        if (!chipMint || balanceNumber < tableBuyIn) {
                                            setLobbyStatus('Buy enough chips before entering');
                                            return;
                                        }
                                        if (!hasJoinedGame) {
                                            setLobbyStatus('Complete Join Game first');
                                            return;
                                        }
                                        if (!entryPaidCheck) {
                                            setLobbyStatus('MPC entry proof not confirmed yet');
                                            return;
                                        }
                                        setInGame(true);
                                        setHandStarted(false);
                                        setGameState(initializeLobby());
                                    }}
                                    className={`w-full rounded-full bg-gradient-to-r ${canEnterTable ? 'from-neon-blue to-neon-pink' : 'from-gray-600 to-gray-700'} text-black font-bold py-3 tracking-widest uppercase text-xs ${canEnterTable ? '' : 'opacity-40 cursor-not-allowed'}`}
                                    disabled={!canEnterTable}
                                >
                                    Enter Table {!hasJoinedGame ? '(Join first)' : !entryPaidCheck ? '(MPC pending)' : ''}
                                </button>
                            );
                        })()}
                    </div>
                    <div className="mt-6 text-xs text-white/60">
                        Demo mode: bots are {botsEnabled ? 'enabled' : 'disabled'}.
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className={`min-h-screen bg-bg-main text-white overflow-hidden font-sans selection:bg-neon-blue selection:text-black transition-colors duration-500 ${theme === 'synthwave' ? 'theme-synthwave' : ''}`}>
      
            {/* Dynamic Backgrounds */}
            <div className="fixed inset-0 -z-10 overflow-hidden transition-all duration-700">
                {theme === 'midnight' ? (
                    <>
                        {/* Midnight: Casino Carpet & Warm Ambience */}
                        <div className="absolute inset-0 opacity-40 bg-[radial-gradient(circle_at_center,#451a1a_10%,transparent_11%),radial-gradient(circle_at_center,#451a1a_10%,transparent_11%)] bg-[size:60px_60px] bg-[position:0_0,30px_30px]" />
                 <div className="absolute inset-0 bg-gradient-to-b from-black/80 via-[#2a1005]/50 to-black/80" />
                 
                 {/* Ambient Lights */}
                 <div className="absolute top-[-10%] left-[20%] w-[40%] h-[40%] bg-amber-600/10 rounded-full blur-[100px]" />
                 <div className="absolute top-[10%] right-[10%] w-[30%] h-[30%] bg-purple-900/10 rounded-full blur-[100px]" />
             </>
         ) : (
             <>
                 {/* Synthwave: Retro Grid & Cool Blues */}
                 <div className="absolute inset-0 bg-[#0f021f]" />
                 {/* Grid Floor */}
                 <div className="absolute bottom-0 w-full h-[50%] bg-[linear-gradient(to_bottom,transparent_0%,rgba(255,0,229,0.1)_100%),linear-gradient(to_right,rgba(255,0,229,0.2)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,0,229,0.2)_1px,transparent_1px)] bg-[size:40px_40px] [transform:perspective(500px)_rotateX(60deg)] opacity-30 origin-bottom" />
                 
                 <div className="absolute inset-0 bg-gradient-to-b from-[#13001f] via-transparent to-[#240a3a]/80" />
                 
                 {/* Laser Lights */}
                 <div className="absolute top-[-20%] left-1/4 w-[2px] h-[100vh] bg-neon-blue/20 blur-sm rotate-[25deg]" />
                 <div className="absolute top-[-20%] right-1/4 w-[2px] h-[100vh] bg-neon-pink/20 blur-sm rotate-[-25deg]" />
                 
                 <div className="absolute top-[20%] left-[50%] -translate-x-1/2 w-[60%] h-[40%] bg-neon-pink/10 rounded-full blur-[120px]" />
             </>
         )}
      </div>

      {/* Header */}
      <header className="fixed top-0 left-0 right-0 p-2 sm:p-4 z-50 flex flex-wrap justify-between items-center gap-2 pointer-events-none">
          <div className="flex items-center gap-3 sm:gap-4 pointer-events-auto relative menu-container">
              <button 
                  onClick={() => setMenuOpen(!menuOpen)}
                  className="p-2 rounded-full bg-black/40 hover:bg-black/60 border border-white/10 text-white/80 transition-colors backdrop-blur-md shadow-lg"
              >
                  <Menu size={24} />
              </button>

              {/* Dropdown Menu */}
              {menuOpen && (
                  <div className="absolute top-14 left-0 w-64 bg-black/90 backdrop-blur-xl border border-white/20 rounded-xl shadow-2xl overflow-hidden">
                      <div className="p-3 space-y-2">
                          {/* Get Chips */}
                          <button
                              onClick={async () => {
                                  setMenuOpen(false);
                                  await handleMintChips();
                              }}
                              className="w-full px-4 py-2 rounded-lg bg-neon-blue/20 text-neon-blue border border-neon-blue/40 hover:bg-neon-blue/30 text-sm font-bold transition-all"
                          >
                              Get Chips (0.1 SOL)
                          </button>

                          {/* Refresh Chips */}
                          <button
                              onClick={async () => {
                                  setMenuOpen(false);
                                  await handleRefreshChips();
                              }}
                              className="w-full px-4 py-2 rounded-lg bg-purple-500/20 text-purple-300 border border-purple-400/40 hover:bg-purple-500/30 text-sm font-bold transition-all"
                          >
                              Refresh Chips
                          </button>

                          {/* Create Game */}
                          <button
                              onClick={async () => {
                                  setMenuOpen(false);
                                  await handleCreateGameOnChain();
                              }}
                              className="w-full px-4 py-2 rounded-lg bg-emerald-500/20 text-emerald-200 border border-emerald-400/40 hover:bg-emerald-500/30 text-sm font-bold transition-all"
                          >
                              Create Game
                          </button>

                          {/* Private Entry */}
                          <button
                              onClick={async () => {
                                  setMenuOpen(false);
                                  await handlePrivateEntry();
                              }}
                              className="w-full px-4 py-2 rounded-lg bg-neon-pink/20 text-neon-pink border border-neon-pink/40 hover:bg-neon-pink/30 text-sm font-bold transition-all"
                          >
                              Private Entry (1 Chip)
                          </button>

                          {/* Join Game */}
                          <button
                              onClick={async () => {
                                  setMenuOpen(false);
                                  await handleJoinGameOnChain();
                              }}
                              className="w-full px-4 py-2 rounded-lg bg-amber-500/20 text-amber-200 border border-amber-400/40 hover:bg-amber-500/30 text-sm font-bold transition-all"
                          >
                              Join Game
                          </button>

                          {/* Refresh */}
                          <button
                              onClick={async () => {
                                  setMenuOpen(false);
                                  await refreshOnChainState();
                              }}
                              className="w-full px-4 py-2 rounded-lg bg-slate-600/20 text-slate-300 border border-slate-400/40 hover:bg-slate-600/30 text-sm font-bold transition-all"
                          >
                              Refresh
                          </button>
                      </div>
                  </div>
              )}

              <div className="flex flex-col drop-shadow-md">
                  <span className="text-[10px] text-white/60 font-display tracking-widest uppercase">Stage</span>
                  <span className="text-neon-blue font-display font-bold text-base sm:text-lg leading-tight">{gameState.stage}</span>
              </div>
          </div>

          {showFlowStep && (
              <div className="absolute top-28 left-1/2 -translate-x-1/2 pointer-events-none">
                  <div className="text-[11px] px-4 py-1 rounded-full bg-black/60 border border-white/10 text-white/80 animate-pulse">
                      {flowStep}
                  </div>
              </div>
          )}

          <div className="absolute top-28 right-6 pointer-events-none hidden md:block">
              <div className="text-[10px] px-3 py-2 rounded-xl bg-black/60 border border-white/10 text-white/70 space-y-1 pointer-events-auto">
                  <div className="font-semibold text-white/80">Tx Status</div>
                  <div>Buy: {txChipPurchase ? 'ok' : '--'}</div>
                  <div>Mint: {txChipMint ? 'ok' : '--'}</div>
                  <div>Create: {txCreateGame ? 'ok' : '--'}</div>
                  <div>Entry pay: {txEntryPayment ? 'ok' : '--'}</div>
                  <div>MPC: {txEntryQueue ? 'ok' : '--'}</div>
                  <div>Join: {txJoinGame ? 'ok' : '--'}</div>
                  <div className="border-t border-white/20 pt-1 mt-1">
                      <div>Status: {getStatusKey(onChainGame?.status) || 'none'}</div>
                      <div>Players: {onChainGame?.players?.length ?? 0}</div>
                      <div>Turn: {onChainGame?.currentPlayerIndex ?? -1}</div>
                      <div>My idx: {myOnChainIndex}</div>
                      <div>My turn: {isMyOnChainTurn ? 'YES' : 'no'}</div>
                      <div>Hand started: {handStarted ? 'YES' : 'no'}</div>
                  </div>
                  {(getStatusKey(onChainGame?.status) === 'Showdown' || getStatusKey(onChainGame?.status) === 'Finished') && (
                      <button
                          onClick={() => void handleNextHandOnChain()}
                          className="mt-2 w-full rounded bg-emerald-500/20 text-emerald-200 border border-emerald-400/40 py-1 text-[9px] font-bold tracking-widest uppercase"
                      >
                          {getStatusKey(onChainGame?.status) === 'Showdown' ? 'Resolve Showdown' : 'Reset Hand'}
                      </button>
                  )}
              </div>
          </div>

          {/* Last Action Log */}
             <div className="absolute top-24 left-1/2 -translate-x-1/2 md:top-6 pointer-events-none transition-all duration-500 hidden sm:block">
             <div className={`text-sm font-medium px-6 py-2 rounded-full border backdrop-blur-md shadow-[0_4px_20px_rgba(0,0,0,0.5)] flex items-center gap-2 ${theme === 'midnight' ? 'bg-black/60 border-amber-500/30 text-amber-100' : 'bg-slate-900/60 border-neon-blue/30 text-neon-blue'}`}>
                <span className={`w-2 h-2 rounded-full animate-pulse ${theme === 'midnight' ? 'bg-amber-500' : 'bg-neon-blue'}`} />
                {gameState.lastAction}
             </div>
          </div>

                    <div className="flex items-center gap-2 sm:gap-4 pointer-events-auto flex-wrap justify-end">
                            <div className="hidden md:flex items-center gap-2 px-3 py-2 rounded-full bg-black/40 border border-white/10 text-white/80 backdrop-blur-md shadow-lg">
                                <Wallet size={18} />
                                <span className="text-xs">
                                    {connected && publicKey ? `${publicKey.toBase58().slice(0, 4)}...${publicKey.toBase58().slice(-4)}` : 'Wallet Disconnected'}
                                </span>
                            </div>
                            <button
                                onClick={() => {
                                    if (!botsEnabled) {
                                        setBotsEnabled(true);
                                        setWaitingForPlayers(true);
                                    } else {
                                        setBotsEnabled(false);
                                        setWaitingForPlayers(false);
                                    }
                                }}
                                className={`px-3 py-2 rounded-full border text-[10px] font-bold tracking-widest uppercase transition-colors backdrop-blur-md shadow-lg ${botsEnabled ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40 hover:bg-emerald-500/30' : 'bg-slate-500/20 text-slate-200 border-slate-300/30 hover:bg-slate-500/30'}`}
                                title="Toggle frontend bots"
                            >
                                Bots {botsEnabled ? 'On' : 'Off'}
                            </button>
                            <div className="pointer-events-auto">
                                <WalletMultiButton className="!bg-neon-blue/20 !text-neon-blue !border !border-neon-blue/40 hover:!bg-neon-blue/30 !rounded-full !px-3 !py-1.5 sm:!px-4 sm:!py-2 !text-xs sm:!text-sm" />
                            </div>
              <button 
                onClick={toggleTheme}
                className="hidden sm:inline-flex p-2 rounded-full bg-black/40 hover:bg-black/60 border border-white/10 text-white/80 transition-colors backdrop-blur-md shadow-lg"
                title="Toggle Theme"
              >
                  {theme === 'midnight' ? <Moon size={24} className="text-amber-200" /> : <Sun size={24} className="text-neon-pink" />}
              </button>

              <button 
                onClick={() => setShowMyCards(!showMyCards)}
                className={`hidden sm:inline-flex p-2 rounded-full border transition-all shadow-lg backdrop-blur-md ${showMyCards ? 'bg-neon-blue/20 border-neon-blue text-neon-blue' : 'bg-black/40 border-white/10 text-slate-400 hover:bg-black/60'}`}
                title={showMyCards ? "Hide Cards" : "Show Cards"}
              >
                  {showMyCards ? <Eye size={24} /> : <EyeOff size={24} />}
              </button>
              <button className="hidden sm:inline-flex p-2 rounded-full bg-black/40 hover:bg-black/60 border border-white/10 text-white/80 transition-colors backdrop-blur-md shadow-lg">
                  <Volume2 size={24} />
              </button>
          </div>
      </header>

            {/* Devnet Info */}
            <div className="fixed bottom-4 left-4 z-40 pointer-events-none hidden sm:block">
                <div className="pointer-events-auto text-xs font-medium px-4 py-2 rounded-full border border-white/10 bg-black/40 text-white/80 backdrop-blur-md shadow-lg">
                    <span className="text-neon-blue">{cluster ?? 'devnet'}</span>
                    <span className="mx-2">•</span>
                    <span className="truncate">{programId ?? 'Program ID not set'}</span>
                    {rpcUrl && (
                        <>
                            <span className="mx-2">•</span>
                            <span className="truncate">{new URL(rpcUrl).hostname}</span>
                        </>
                    )}
                </div>
                <div className="pointer-events-auto mt-2 flex flex-wrap gap-2">
                    <label className="flex items-center gap-2 text-[10px] text-white/70">
                        Host
                        <input
                            type="text"
                            value={hostPublicKeyInput}
                            onChange={(event) => setHostPublicKeyInput(event.target.value)}
                            placeholder="Host public key"
                            className="w-56 rounded bg-black/40 border border-white/10 px-2 py-1 text-white/90"
                        />
                    </label>
                    <label className="flex items-center gap-2 text-[10px] text-white/70">
                        Game ID
                        <input
                            type="number"
                            min={0}
                            value={onChainGameId}
                            onChange={(event) => setOnChainGameId(Math.max(0, Number(event.target.value) || 0))}
                            className="w-28 rounded bg-black/40 border border-white/10 px-2 py-1 text-white/90"
                        />
                    </label>
                    <label className="flex items-center gap-2 text-[10px] text-white/70">
                        Buy-in (chips)
                        <input
                            type="number"
                            min={0}
                            step={1000}
                            value={buyInLamports}
                            onChange={(event) => {
                                const value = Math.max(0, Number(event.target.value) || 0);
                                setBuyInLamports(value);
                                setTableBuyIn(value);
                            }}
                            className="w-32 rounded bg-black/40 border border-white/10 px-2 py-1 text-white/90"
                        />
                    </label>
                </div>
                <div className="pointer-events-auto mt-2 text-[10px] text-amber-200/80">
                    {privacyRule}
                </div>
                {onChainGame && (
                    <div className="pointer-events-auto mt-2 text-[10px] text-white/70 space-y-1">
                        <div>Game #{onChainGame.gameId} • {onChainGame.status}</div>
                        <div>Pot: {onChainGame.pot} • Bet: {onChainGame.currentBet}</div>
                        <div>Players: {onChainGame.players.length}</div>
                    </div>
                )}
                {onChainPlayer && (
                    <div className="pointer-events-auto mt-1 text-[10px] text-white/70">
                        You: {onChainPlayer.chips} chips • Bet {onChainPlayer.currentBet}
                    </div>
                )}
                {onChainStatus && (
                    <div className="pointer-events-auto mt-2 text-[10px] text-white/70">
                        {onChainStatus}
                    </div>
                )}
                {mpcEncryptedPending && (
                    <div className="pointer-events-auto mt-2 text-[10px] text-amber-200/80">
                        MPC encrypted cards received. Reveal/decrypt UI not implemented yet.
                    </div>
                )}
                {chipMint && (
                    <div className="pointer-events-auto mt-1 text-[10px] text-amber-200/80">
                        Chip balance: {chipBalance}
                    </div>
                )}
                {entryStatus && (
                    <div className="pointer-events-auto mt-1 text-[10px] text-purple-200/80">
                        {entryStatus}
                    </div>
                )}
                {chipStatus && (
                    <div className="pointer-events-auto mt-1 text-[10px] text-amber-200/80">
                        {chipStatus}
                    </div>
                )}
                {lastSignature && (
                    <a
                        className="pointer-events-auto mt-1 inline-flex text-[10px] text-neon-blue/80 hover:text-neon-blue"
                        href={`https://explorer.solana.com/tx/${lastSignature}?cluster=${cluster ?? 'devnet'}`}
                        target="_blank"
                        rel="noreferrer"
                    >
                        View transaction
                    </a>
                )}
            </div>

      {/* Main Game Container */}
      <main className="h-screen w-screen flex items-center justify-center p-4 pt-20 sm:pt-16 pb-28 sm:pb-32 overflow-hidden perspective-[1200px]">
         {isMobile && showMobileNotice && (
             <div className="fixed top-16 left-1/2 -translate-x-1/2 z-[60] pointer-events-none">
                 <div className="pointer-events-auto text-[11px] text-amber-200/90 border border-amber-300/30 bg-amber-500/10 px-3 py-2 rounded-lg flex items-center justify-between gap-3 shadow-lg">
                     <span>For the best experience, please play on desktop.</span>
                     <button
                         onClick={() => {
                             try {
                                 localStorage.setItem('mobile_notice_dismissed', '1');
                             } catch {
                                 // ignore storage errors
                             }
                             setShowMobileNotice(false);
                         }}
                         className="px-2 py-1 text-[10px] font-bold uppercase tracking-widest rounded bg-amber-300/20 border border-amber-300/40 text-amber-100 hover:bg-amber-300/30"
                     >
                         OK
                     </button>
                 </div>
             </div>
         )}
         <PokerTable gameState={gameState} myPlayerId={myPlayerId} showHeroCards={showMyCards && !waitingForPlayers} />

         {/* JOINING PLAYERS OVERLAY */}
         {waitingForPlayers && (
             <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md">
                 <div className="text-center animate-pulse">
                     <div className="text-6xl font-display text-neon-blue mb-4 drop-shadow-[0_0_30px_rgba(0,240,255,0.8)]">
                         JOINING PLAYERS...
                     </div>
                     <div className="text-2xl text-white/80 mb-6">
                         {onChainGame?.players?.filter((p: any) => p && !p.equals?.(PublicKey.default) && p.toBase58?.() !== PublicKey.default.toBase58()).length ?? 0} / 4 Players
                     </div>
                     <div className="flex justify-center gap-4">
                         {[0, 1, 2, 3].map((i) => {
                             const players = onChainGame?.players ?? [];
                             const hasPlayer = players[i] && !players[i].equals?.(PublicKey.default) && players[i].toBase58?.() !== PublicKey.default.toBase58();
                             return (
                                 <div 
                                     key={i}
                                     className={`w-16 h-16 rounded-full border-4 flex items-center justify-center text-2xl transition-all duration-500 ${
                                         hasPlayer 
                                             ? 'bg-emerald-500/30 border-emerald-400 text-emerald-300 shadow-[0_0_20px_rgba(16,185,129,0.5)]' 
                                             : 'bg-gray-700/30 border-gray-500 text-gray-400 animate-pulse'
                                     }`}
                                 >
                                     {hasPlayer ? '✓' : '?'}
                                 </div>
                             );
                         })}
                     </div>
                     <div className="mt-8 text-sm text-white/50">
                         Waiting for bots to join the table...
                     </div>
                 </div>
             </div>
         )}

         {onChainGamePda && !waitingForPlayers && (
             <div className="fixed top-16 left-1/2 -translate-x-1/2 bg-black/60 backdrop-blur-md px-4 py-2 rounded-full border border-amber-300/40 text-[11px] text-amber-200/80 shadow-lg z-40 hidden sm:block">
                 Demo Notice: Devnet MPC callbacks can be delayed. UI uses fallback to keep the game flowing.
             </div>
         )}

                 {!handStarted && !waitingForPlayers && (
                        <div className="absolute inset-0 z-40 flex items-center justify-center pointer-events-none">
                            <div className="pointer-events-auto text-center bg-black/70 border border-white/10 rounded-2xl px-8 py-6 shadow-[0_0_40px_rgba(0,0,0,0.5)]">
                                <div className="text-xs uppercase tracking-widest text-white/60 mb-2">Lobby</div>
                                <div className="flex flex-col gap-3">
                                    <label className="flex items-center justify-center gap-2 text-[10px] text-white/70">
                                        Players
                                        <input
                                            type="number"
                                            min={2}
                                            max={4}
                                            value={seatedPlayers}
                                            onChange={(event) => setSeatedPlayers(Math.max(2, Math.min(4, Number(event.target.value) || 2)))}
                                            className="w-16 rounded bg-black/40 border border-white/10 px-2 py-1 text-white/90"
                                        />
                                    </label>
                                    <button
                                        onClick={seatLobbyPlayers}
                                        className="bg-black/40 border border-white/20 text-white/80 text-xs font-bold px-4 py-2 rounded-full hover:bg-black/60"
                                    >
                                        Seat Players
                                    </button>
                                    <button
                                        onClick={() => {
                                            if (onChainGamePda) {
                                                void handleStartHandMpc();
                                            } else {
                                                handleStartLocalDemo();
                                            }
                                        }}
                                        className={`bg-gradient-to-b from-neon-blue to-blue-600 hover:from-cyan-300 hover:to-blue-500 text-black font-display font-bold text-lg px-8 py-3 rounded-full shadow-[0_0_40px_rgba(0,240,255,0.5)] border border-white/20 transition-all ${playersSeated && !(onChainGamePda && mxeNotReady) ? '' : 'opacity-60 cursor-not-allowed'}`}
                                        disabled={!playersSeated || (onChainGamePda && mxeNotReady)}
                                    >
                                        {onChainGamePda ? 'Start Hand' : 'Start Local Demo'}
                                    </button>
                                    {lobbyStatus && (
                                        <div className="text-[10px] text-amber-200/80">{lobbyStatus}</div>
                                    )}
                                    {mxeNotReady && (
                                        <button
                                            onClick={() => setMxeNotReady(false)}
                                            className="text-[10px] text-emerald-200/80 underline"
                                        >
                                            Retry MPC
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>
                 )}
         
         {/* Showdown Result Overlay */}
            {winnersToShow && winnersToShow.length > 0 && (
                <div className="fixed top-24 right-[18%] z-50 flex items-start justify-end pointer-events-none">
                <div className="pointer-events-auto text-center animate-in fade-in zoom-in duration-300 space-y-4">
                    <div className="bg-black/80 rounded-xl p-6 border-2 border-neon-blue/50 shadow-[0_0_30px_rgba(0,240,255,0.3)]">
                        <h2 className="text-2xl font-display text-neon-blue mb-2">🏆 WINNER 🏆</h2>
                        <p className="text-white text-xl font-bold">{winnerNamesToShow.join(', ')}</p>
                        <p className="text-green-400 text-lg">Won {lastWinPot > 0 ? lastWinPot : gameState.pot} chips!</p>
                        {winnerHandDescription && (
                            <p className="text-white/80 text-sm mt-1">Hand: {winnerHandDescription}</p>
                        )}
                    </div>
                    <div className="flex gap-4 justify-center">
                        <button 
                            onClick={handleNextHandOnChain}
                            className="bg-gradient-to-b from-neon-blue to-blue-600 hover:from-cyan-300 hover:to-blue-500 text-black font-display font-bold text-xl px-10 py-4 rounded-full shadow-[0_0_50px_rgba(0,240,255,0.5)] border-2 border-white/20 transition-all flex items-center gap-3 transform hover:scale-105 active:scale-95"
                        >
                            <RotateCcw className="w-6 h-6" />
                            DEAL NEXT HAND
                        </button>
                        <button 
                            onClick={handleGameEnd}
                            className="bg-gradient-to-b from-gray-600 to-gray-800 hover:from-gray-500 hover:to-gray-700 text-white font-display font-bold text-xl px-10 py-4 rounded-full shadow-lg border-2 border-white/20 transition-all flex items-center gap-3 transform hover:scale-105 active:scale-95"
                        >
                            Return to Lobby
                        </button>
                    </div>
                </div>
                        </div>
                 )}
            </main>

            {/* Controls */}
            {handStarted && myPlayer && !gameState.winners && (!mpcEncryptedPending || (Boolean(onChainGame) && isMyOnChainTurn)) && (
                (onChainGamePda
                    ? (isMyOnChainTurn && !isMyFoldedOnChain)
                    : (!myPlayer.isFolded && myPlayer.isActive)
                ) && (
                <BetControls
                    currentCallAmount={gameState.currentBet - myPlayer.currentBet}
                    currentTotalBet={gameState.currentBet}
                    minRaise={gameState.minRaise}
                    potAmount={gameState.pot}
                    userChips={myPlayer.chips}
                    onAction={handleUserAction}
                    disabled={betInFlight || (Boolean(onChainGame) && !isMyOnChainTurn)}
                />
            ))}

            {showMpcWaiting && (
                <div className="fixed top-6 left-1/2 -translate-x-1/2 bg-black/60 backdrop-blur-md px-4 py-2 rounded-full border border-amber-300/40 text-[11px] text-amber-200/80 shadow-lg z-40">
                    MPC waiting: encrypted cards/community pending.
                </div>
            )}

            {/* Waiting Indicator */}
            {!(onChainGamePda ? isMyOnChainTurn : myPlayer?.isActive) && !(onChainGamePda ? isMyFoldedOnChain : myPlayer?.isFolded) && !gameState.winners && gameState.players.some((p) => p.isActive) && (
                <div className="fixed bottom-32 left-1/2 -translate-x-1/2 bg-black/60 backdrop-blur-md px-6 py-2 rounded-full border border-neon-blue/20 flex items-center gap-3 shadow-xl z-40">
                    <div className="w-4 h-4 border-2 border-neon-blue border-t-transparent rounded-full animate-spin" />
                    <span className="font-display text-sm tracking-widest text-neon-blue">OPPONENTS THINKING</span>
                </div>
            )}

            <div className="fixed bottom-24 right-6 z-50 pointer-events-auto flex flex-col gap-2 items-end">
                {onChainGamePda && handStarted && !gameState.winners && isMyOnChainTurn && (
                    <button
                        onClick={handlePassTurn}
                        className="rounded-full bg-amber-500/20 text-amber-200 border border-amber-400/40 px-4 py-2 text-[11px] font-bold tracking-widest uppercase shadow-lg"
                    >
                        Pass Turn
                    </button>
                )}
                <button
                    onClick={() => void handleNextHandOnChain()}
                    className="rounded-full bg-emerald-500/20 text-emerald-200 border border-emerald-400/40 px-4 py-2 text-[11px] font-bold tracking-widest uppercase shadow-lg"
                >
                    {getStatusKey(onChainGame?.status) === 'Showdown' ? 'Resolve Showdown' : 'Reset Hand'}
                </button>
            </div>
        </div>
    );
}
