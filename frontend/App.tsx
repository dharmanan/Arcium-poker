import React, { useState, useEffect, useRef } from 'react';
import { PokerTable } from './components/PokerTable';
import { BetControls } from './components/BetControls';
import { initializeLobby, handlePlayerAction, getBotDecision, startNewHand } from './services/mockGameService';
import { GameState, BetAction } from './types';
import { Volume2, Menu, Eye, EyeOff, RotateCcw, Sun, Moon, Wallet } from 'lucide-react';
import { playSound } from './utils/soundEffects';
import { useAnchorWallet, useConnection, useWallet } from '@solana/wallet-adapter-react';
import { WalletMultiButton } from '@solana/wallet-adapter-react-ui';
import { LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction } from '@solana/web3.js';
import { x25519 } from '@arcium-hq/client';
import { fetchChipBalance, getOrCreateMint, mintChips, payEntryFee } from './services/chipTokenService';
import {
    createGame,
    deriveGamePda,
    derivePlayerStatePda,
    fetchGame,
    fetchPlayerState,
    initPlayerState,
    joinGame,
    placeBet,
    queueProveEntryFee,
    type OnChainGame,
    type OnChainPlayerState
} from './services/solanaGameService';

type Theme = 'midnight' | 'synthwave';

export default function App() {
    const [gameState, setGameState] = useState<GameState>(initializeLobby());
    const [showMyCards, setShowMyCards] = useState(true);
    const [theme, setTheme] = useState<Theme>('midnight');
    const [botsEnabled, setBotsEnabled] = useState(false);
    const [inGame, setInGame] = useState(false);
    const [handStarted, setHandStarted] = useState(false);
    const [hostPublicKeyInput, setHostPublicKeyInput] = useState('');
    const wallet = useWallet();
    const anchorWallet = useAnchorWallet();
    const { connection } = useConnection();
    const { connected, publicKey } = wallet;

    const programId = import.meta.env.VITE_PROGRAM_ID as string | undefined;
    const rpcUrl = import.meta.env.VITE_SOLANA_RPC_URL as string | undefined;
    const cluster = import.meta.env.VITE_SOLANA_CLUSTER as string | undefined;
    const clusterOffset = Number(import.meta.env.VITE_ARCIUM_CLUSTER_OFFSET ?? 0);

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
    const [txChipPurchase, setTxChipPurchase] = useState<string | null>(null);
    const [txChipMint, setTxChipMint] = useState<string | null>(null);
    const [txCreateGame, setTxCreateGame] = useState<string | null>(null);
    const [txEntryPayment, setTxEntryPayment] = useState<string | null>(null);
    const [txEntryQueue, setTxEntryQueue] = useState<string | null>(null);
    const [txJoinGame, setTxJoinGame] = useState<string | null>(null);
    const clientKeyRef = useRef<Uint8Array | null>(null);
    const [onChainGame, setOnChainGame] = useState<OnChainGame | null>(null);
    const [onChainPlayer, setOnChainPlayer] = useState<OnChainPlayerState | null>(null);
    const [buyInLamports, setBuyInLamports] = useState<number>(1_000_000);
    const privacyRule = 'Privacy-first: entry fee will be handled via confidential MPC, not plain SPL transfers.';
    const chipBundlePriceLamports = Math.round(0.1 * LAMPORTS_PER_SOL);

    const flowStep = (() => {
        if (!connected) return '1) Connect wallet';
        if (!chipMint) return '2) Buy chips';
        if (!onChainGamePda) return '3) Create game';
        if (!entryQueued) return '4) Private Entry (pay + MPC)';
        if (!onChainPlayerPda) return '5) Join game';
        return '6) Enter table & start hand';
    })();
    useEffect(() => {
        if (publicKey && !hostPublicKeyInput) {
            setHostPublicKeyInput(publicKey.toBase58());
        }
    }, [publicKey, hostPublicKeyInput]);

    useEffect(() => {
        if (!publicKey) {
            setChipMint(null);
            setChipBalance('0');
            return;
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

  
  const myPlayerId = 'player-1';
  const myPlayer = gameState.players.find(p => p.id === myPlayerId);

  // Track previous state for sound triggers
  const prevGameState = useRef<GameState>(gameState);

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
    const currentPlayer = gameState.players.find(p => p.id === gameState.currentPlayerId);

    if (currentPlayer && currentPlayer.id !== myPlayerId && !gameState.winners) {
        const timer = setTimeout(() => {
            const decision = getBotDecision(gameState);
            const newState = handlePlayerAction(gameState, currentPlayer.id, decision.action, decision.amount);
            setGameState(newState);
        }, Math.random() * 1000 + 500); 
        return () => clearTimeout(timer);
    }
    }, [gameState, myPlayerId, botsEnabled, handStarted]);

    const formatError = (error: unknown) => {
        if (error instanceof Error) {
            return error.message;
        }
        return 'Unknown error';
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

        try {
            setOnChainStatus('Creating on-chain game...');
            const result = await createGame({
                connection,
                wallet: anchorWallet,
                programId: new PublicKey(programId),
                gameId: onChainGameId,
                buyInLamports
            });
            setOnChainGamePda(result.gamePda);
            setOnChainPlayerPda(result.playerStatePda);
            setLastSignature(result.signature);
            setTxCreateGame(result.signature);
            setOnChainStatus('Game created on-chain');
            await refreshOnChainState(result.gamePda, result.playerStatePda);
        } catch (error) {
            setOnChainStatus(formatError(error));
        }
    };

    const handleJoinGameOnChain = async () => {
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

            setOnChainStatus('Joining on-chain game...');
            const result = await joinGame({
                connection,
                wallet: anchorWallet,
                programId: programKey,
                gamePda,
                buyInLamports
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
            const hostKey = getHostPublicKey() ?? publicKey;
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

            const [gameAccount, playerAccount] = await Promise.all([
                fetchGame({ connection, wallet: anchorWallet, programId: programKey, gamePda }),
                fetchPlayerState({ connection, wallet: anchorWallet, programId: programKey, playerStatePda: playerPda })
            ]);

            setOnChainGame(gameAccount);
            setOnChainPlayer(playerAccount);
            setOnChainStatus('On-chain state refreshed');
        } catch (error) {
            setOnChainStatus(formatError(error));
        }
    };

    const handleUserAction = (action: BetAction, amount?: number) => {
        if (!handStarted) return;
        if (!programId || !connected || !publicKey || !anchorWallet || !onChainGamePda || !onChainPlayerPda) {
            setOnChainStatus('Create/Join game first to send on-chain bets');
            return;
        }

        const callAmount = Math.max(0, gameState.currentBet - (myPlayer?.currentBet ?? 0));
        const normalizedAction = action === 'check' ? 'call' : action;
        const amountLamports = normalizedAction === 'raise'
            ? Math.max(0, Math.floor(amount ?? 0))
            : normalizedAction === 'call'
                ? Math.max(0, Math.floor(callAmount))
                : 0;

        void (async () => {
            try {
                setOnChainStatus('Sending bet on-chain...');
                const result = await placeBet({
                    connection,
                    wallet: anchorWallet,
                    programId: new PublicKey(programId),
                    gamePda: onChainGamePda,
                    playerStatePda: onChainPlayerPda,
                    amountLamports,
                    action: normalizedAction === 'fold' ? 'fold' : normalizedAction === 'call' ? 'call' : 'raise'
                });
                setLastSignature(result.signature);
                setOnChainStatus('Bet sent on-chain');
                await refreshOnChainState(onChainGamePda, onChainPlayerPda);
                const newState = handlePlayerAction(gameState, myPlayerId, action, amount);
                setGameState(newState);
            } catch (error) {
                setOnChainStatus(formatError(error));
            }
        })();
    };

  const handleNextHand = () => {
      setHandStarted(true);
      setGameState(prev => startNewHand(prev));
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
                    currentBet: 0,
                    cards: []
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
            setEntryStatus('Program ID not set');
            return;
        }
        if (!connected || !publicKey || !anchorWallet) {
            setEntryStatus('Connect wallet to request private entry');
            return;
        }

        try {
            if (!clientKeyRef.current) {
                const privateKey = x25519.utils.randomPrivateKey();
                clientKeyRef.current = x25519.getPublicKey(privateKey);
            }

            const programKey = new PublicKey(programId);
            const hostKey = getHostPublicKey() ?? publicKey;
            if (!hostKey) {
                setEntryStatus('Host public key is required');
                return;
            }
            const gamePda = onChainGamePda ?? deriveGamePda(programKey, hostKey, onChainGameId)[0];
            setOnChainGamePda(gamePda);

            setEntryStatus('Creating private entry state...');
            let playerStatePda = onChainPlayerPda;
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

            setEntryStatus('Paying entry fee with chips...');
            const payment = await payEntryFee({
                connection,
                wallet,
                mint: chipMint,
                host: hostKey,
                amount: chipAmount
            });
            setTxEntryPayment(payment.signature);

            setEntryStatus('Queueing MPC entry proof...');
            const queueResult = await queueProveEntryFee({
                connection,
                wallet: anchorWallet,
                programId: programKey,
                playerStatePda,
                clusterOffset,
                clientPubkey: clientKeyRef.current
            });
            setLastSignature(queueResult.signature);
            setTxEntryQueue(queueResult.signature);
            setEntryStatus('Entry proof queued. Wait for MPC confirmation.');
            setEntryQueued(true);
        } catch (error) {
            const message = formatError(error);
            if (message.includes('ComputationDefinitionNotCompleted')) {
                setEntryStatus('Computation definition not completed. Run scripts/init-devnet.ts');
            } else {
                setEntryStatus(message);
            }
        }
    };

    const refreshChipBalance = async (mint: PublicKey, owner: PublicKey) => {
        const balance = await fetchChipBalance({ connection, mint, owner });
        setChipBalance(balance);
    };

    const handleMintChips = async () => {
        if (!connected || !publicKey) {
            setChipStatus('Connect wallet to mint chips');
            return;
        }

        const hostKey = getHostPublicKey() ?? publicKey;
        if (!hostKey) {
            setChipStatus('Host public key is required');
            return;
        }

        try {
            setChipStatus('Paying 0.1 SOL for 5000 chips...');
            const paymentTx = new Transaction().add(SystemProgram.transfer({
                fromPubkey: publicKey,
                toPubkey: hostKey,
                lamports: chipBundlePriceLamports
            }));
            const paymentSig = await wallet.sendTransaction(paymentTx, connection);
            await connection.confirmTransaction(paymentSig, 'confirmed');
            setTxChipPurchase(paymentSig);

            setChipStatus('Preparing chip mint...');
            const mint = chipMint ?? (await getOrCreateMint(connection, wallet));
            setChipMint(mint);
            setChipStatus('Minting chips...');
            const { signature } = await mintChips({ connection, wallet, mint, amount: 5_000 });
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
                    <div className="mb-4 inline-flex items-center gap-2 px-3 py-2 rounded-full border border-neon-blue/30 bg-neon-blue/10 text-neon-blue text-[11px] animate-pulse">
                        {flowStep}
                    </div>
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
                    <div className="flex flex-col gap-3">
                        <WalletMultiButton className="!bg-neon-blue/20 !text-neon-blue !border !border-neon-blue/40 hover:!bg-neon-blue/30 !rounded-full !px-4 !py-2" />
                        <div className="flex flex-col gap-2 text-xs text-white/70">
                            <div>Chip balance: {chipBalance}</div>
                            <button
                                onClick={() => void handleMintChips()}
                                className="rounded-full bg-amber-500/20 text-amber-100 border border-amber-400/40 hover:bg-amber-500/30 px-4 py-2"
                            >
                                Buy 5000 chips (0.1 SOL)
                            </button>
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
                        <div className="flex flex-wrap gap-2 justify-center">
                            <button
                                onClick={() => void handleCreateGameOnChain()}
                                className="px-4 py-2 rounded-full text-[10px] font-bold tracking-widest uppercase bg-neon-blue/20 text-neon-blue border border-neon-blue/40 hover:bg-neon-blue/30"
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
                        <button
                            onClick={() => {
                                const balanceNumber = Number(chipBalance) || 0;
                                if (!connected || !publicKey) {
                                    setLobbyStatus('Connect wallet first');
                                    return;
                                }
                                if (!chipMint || balanceNumber < tableBuyIn) {
                                    setLobbyStatus('Buy enough chips before entering');
                                    return;
                                }
                                if (!entryQueued) {
                                    setLobbyStatus('Complete Private Entry before entering');
                                    return;
                                }
                                setInGame(true);
                                setHandStarted(false);
                                setGameState(initializeLobby());
                            }}
                            className={`w-full rounded-full bg-gradient-to-r from-neon-blue to-neon-pink text-black font-bold py-3 tracking-widest uppercase text-xs ${entryQueued ? '' : 'opacity-60 cursor-not-allowed'}`}
                        >
                            Enter Table
                        </button>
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
      <header className="fixed top-0 left-0 right-0 p-4 z-50 flex justify-between items-center pointer-events-none">
          <div className="flex items-center gap-4 pointer-events-auto">
              <button className="p-2 rounded-full bg-black/40 hover:bg-black/60 border border-white/10 text-white/80 transition-colors backdrop-blur-md shadow-lg">
                  <Menu size={24} />
              </button>
              <div className="flex flex-col drop-shadow-md">
                  <span className="text-[10px] text-white/60 font-display tracking-widest uppercase">Stage</span>
                  <span className="text-neon-blue font-display font-bold text-lg leading-tight">{gameState.stage}</span>
              </div>
          </div>

          <div className="absolute top-28 left-1/2 -translate-x-1/2 pointer-events-none">
              <div className="text-[11px] px-4 py-1 rounded-full bg-black/60 border border-white/10 text-white/80 animate-pulse">
                  {flowStep}
              </div>
          </div>

          <div className="absolute top-28 right-6 pointer-events-none hidden md:block">
              <div className="text-[10px] px-3 py-2 rounded-xl bg-black/60 border border-white/10 text-white/70 space-y-1">
                  <div className="font-semibold text-white/80">Tx Status</div>
                  <div>Buy: {txChipPurchase ? 'ok' : '--'}</div>
                  <div>Mint: {txChipMint ? 'ok' : '--'}</div>
                  <div>Create: {txCreateGame ? 'ok' : '--'}</div>
                  <div>Entry pay: {txEntryPayment ? 'ok' : '--'}</div>
                  <div>MPC: {txEntryQueue ? 'ok' : '--'}</div>
                  <div>Join: {txJoinGame ? 'ok' : '--'}</div>
              </div>
          </div>

          {/* Last Action Log */}
          <div className="absolute top-20 left-1/2 -translate-x-1/2 md:top-6 pointer-events-none transition-all duration-500">
             <div className={`text-sm font-medium px-6 py-2 rounded-full border backdrop-blur-md shadow-[0_4px_20px_rgba(0,0,0,0.5)] flex items-center gap-2 ${theme === 'midnight' ? 'bg-black/60 border-amber-500/30 text-amber-100' : 'bg-slate-900/60 border-neon-blue/30 text-neon-blue'}`}>
                <span className={`w-2 h-2 rounded-full animate-pulse ${theme === 'midnight' ? 'bg-amber-500' : 'bg-neon-blue'}`} />
                {gameState.lastAction}
             </div>
          </div>

                    <div className="flex items-center gap-4 pointer-events-auto">
                            <div className="hidden md:flex items-center gap-2 px-3 py-2 rounded-full bg-black/40 border border-white/10 text-white/80 backdrop-blur-md shadow-lg">
                                <Wallet size={18} />
                                <span className="text-xs">
                                    {connected && publicKey ? `${publicKey.toBase58().slice(0, 4)}...${publicKey.toBase58().slice(-4)}` : 'Wallet Disconnected'}
                                </span>
                            </div>
                            <button
                                onClick={() => setBotsEnabled(prev => !prev)}
                                className={`px-3 py-2 rounded-full border text-[10px] font-bold tracking-widest uppercase transition-colors backdrop-blur-md shadow-lg ${botsEnabled ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40 hover:bg-emerald-500/30' : 'bg-slate-500/20 text-slate-200 border-slate-300/30 hover:bg-slate-500/30'}`}
                                title="Toggle frontend bots"
                            >
                                Bots {botsEnabled ? 'On' : 'Off'}
                            </button>
                            <div className="pointer-events-auto">
                                <WalletMultiButton className="!bg-neon-blue/20 !text-neon-blue !border !border-neon-blue/40 hover:!bg-neon-blue/30 !rounded-full !px-4 !py-2" />
                            </div>
              <button 
                onClick={toggleTheme}
                className="p-2 rounded-full bg-black/40 hover:bg-black/60 border border-white/10 text-white/80 transition-colors backdrop-blur-md shadow-lg"
                title="Toggle Theme"
              >
                  {theme === 'midnight' ? <Moon size={24} className="text-amber-200" /> : <Sun size={24} className="text-neon-pink" />}
              </button>

              <button 
                onClick={() => setShowMyCards(!showMyCards)}
                className={`p-2 rounded-full border transition-all shadow-lg backdrop-blur-md ${showMyCards ? 'bg-neon-blue/20 border-neon-blue text-neon-blue' : 'bg-black/40 border-white/10 text-slate-400 hover:bg-black/60'}`}
                title={showMyCards ? "Hide Cards" : "Show Cards"}
              >
                  {showMyCards ? <Eye size={24} /> : <EyeOff size={24} />}
              </button>
              <button className="p-2 rounded-full bg-black/40 hover:bg-black/60 border border-white/10 text-white/80 transition-colors backdrop-blur-md shadow-lg">
                  <Volume2 size={24} />
              </button>
          </div>
      </header>

            {/* Devnet Info */}
            <div className="fixed bottom-4 left-4 z-40 pointer-events-none">
                <div className="pointer-events-auto text-xs font-medium px-4 py-2 rounded-full border border-white/10 bg-black/40 text-white/80 backdrop-blur-md shadow-lg">
                    <span className="text-neon-blue">{cluster ?? 'devnet'}</span>
                    <span className="mx-2">•</span>
                    <span className="truncate">{programId ?? 'Program ID not set'}</span>
                    {rpcUrl && (
                        <>
                            <span className="mx-2">•</span>
                            <span className="truncate">{rpcUrl.replace('https://', '')}</span>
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
                        Buy-in (lamports)
                        <input
                            type="number"
                            min={0}
                            step={1000}
                            value={buyInLamports}
                            onChange={(event) => setBuyInLamports(Math.max(0, Number(event.target.value) || 0))}
                            className="w-32 rounded bg-black/40 border border-white/10 px-2 py-1 text-white/90"
                        />
                    </label>
                    <button
                        onClick={() => void handlePrivateEntry()}
                        className="px-3 py-1 rounded-full text-[10px] font-bold tracking-widest uppercase bg-purple-500/20 text-purple-200 border border-purple-400/40 hover:bg-purple-500/30"
                    >
                        Private Entry
                    </button>
                    <button
                        onClick={() => void handleMintChips()}
                        className="px-3 py-1 rounded-full text-[10px] font-bold tracking-widest uppercase bg-amber-500/20 text-amber-100 border border-amber-400/40 hover:bg-amber-500/30"
                    >
                        Get Chips
                    </button>
                    <button
                        onClick={() => void handleRefreshChips()}
                        className="px-3 py-1 rounded-full text-[10px] font-bold tracking-widest uppercase bg-amber-500/10 text-amber-200 border border-amber-400/30 hover:bg-amber-500/20"
                    >
                        Refresh Chips
                    </button>
                    <button
                        onClick={handleCreateGameOnChain}
                        className="px-3 py-1 rounded-full text-[10px] font-bold tracking-widest uppercase bg-neon-blue/20 text-neon-blue border border-neon-blue/40 hover:bg-neon-blue/30"
                    >
                        Create Game
                    </button>
                    <button
                        onClick={handleJoinGameOnChain}
                        className="px-3 py-1 rounded-full text-[10px] font-bold tracking-widest uppercase bg-emerald-500/20 text-emerald-200 border border-emerald-400/40 hover:bg-emerald-500/30"
                    >
                        Join Game
                    </button>
                    <button
                        onClick={() => void refreshOnChainState()}
                        className="px-3 py-1 rounded-full text-[10px] font-bold tracking-widest uppercase bg-slate-500/20 text-slate-200 border border-slate-300/30 hover:bg-slate-500/30"
                    >
                        Refresh
                    </button>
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
      <main className="h-screen w-screen flex items-center justify-center p-4 pt-16 pb-32 overflow-hidden perspective-[1200px]">
         <PokerTable gameState={gameState} myPlayerId={myPlayerId} showHeroCards={showMyCards} />

                 {!handStarted && (
                        <div className="absolute inset-0 z-40 flex items-center justify-center pointer-events-none">
                            <div className="pointer-events-auto text-center bg-black/70 border border-white/10 rounded-2xl px-8 py-6 shadow-[0_0_40px_rgba(0,0,0,0.5)]">
                                <div className="text-xs uppercase tracking-widest text-white/60 mb-2">Lobby</div>
                                <div className="flex flex-col gap-3">
                                    <label className="flex items-center justify-center gap-2 text-[10px] text-white/70">
                                        Players
                                        <input
                                            type="number"
                                            min={2}
                                            max={6}
                                            value={seatedPlayers}
                                            onChange={(event) => setSeatedPlayers(Math.max(2, Math.min(6, Number(event.target.value) || 2)))}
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
                                            if (!playersSeated) {
                                                setLobbyStatus('Seat players first');
                                                return;
                                            }
                                            setHandStarted(true);
                                            setGameState(prev => startNewHand(prev));
                                        }}
                                        className={`bg-gradient-to-b from-neon-blue to-blue-600 hover:from-cyan-300 hover:to-blue-500 text-black font-display font-bold text-lg px-8 py-3 rounded-full shadow-[0_0_40px_rgba(0,240,255,0.5)] border border-white/20 transition-all ${playersSeated ? '' : 'opacity-60 cursor-not-allowed'}`}
                                    >
                                        Start Hand
                                    </button>
                                    {lobbyStatus && (
                                        <div className="text-[10px] text-amber-200/80">{lobbyStatus}</div>
                                    )}
                                </div>
                            </div>
                        </div>
                 )}
         
         {/* Showdown Result Overlay */}
         {gameState.winners && (
            <div className="absolute inset-0 z-50 flex items-center justify-center pointer-events-none">
                <div className="pointer-events-auto text-center animate-in fade-in zoom-in duration-300">
                    <button 
                        onClick={handleNextHand}
                        className="bg-gradient-to-b from-neon-blue to-blue-600 hover:from-cyan-300 hover:to-blue-500 text-black font-display font-bold text-xl px-10 py-4 rounded-full shadow-[0_0_50px_rgba(0,240,255,0.5)] border-2 border-white/20 transition-all flex items-center gap-3 transform hover:scale-105 active:scale-95"
                    >
                        <RotateCcw className="w-6 h-6" />
                        DEAL NEXT HAND
                    </button>
                </div>
            </div>
         )}
      </main>

    {/* Controls */}
      {handStarted && myPlayer && !myPlayer.isFolded && myPlayer.isActive && !gameState.winners && (
          <BetControls 
            currentCallAmount={gameState.currentBet - myPlayer.currentBet}
            currentTotalBet={gameState.currentBet}
            minRaise={gameState.minRaise}
            potAmount={gameState.pot}
            userChips={myPlayer.chips}
            onAction={handleUserAction}
          />
      )}
      
      {/* Waiting Indicator */}
      {(!myPlayer?.isActive && !myPlayer?.isFolded && !gameState.winners && gameState.players.some(p => p.isActive)) && (
          <div className="fixed bottom-32 left-1/2 -translate-x-1/2 bg-black/60 backdrop-blur-md px-6 py-2 rounded-full border border-neon-blue/20 flex items-center gap-3 shadow-xl z-40">
              <div className="w-4 h-4 border-2 border-neon-blue border-t-transparent rounded-full animate-spin" />
              <span className="font-display text-sm tracking-widest text-neon-blue">OPPONENTS THINKING</span>
          </div>
      )}
    </div>
  );
}

}