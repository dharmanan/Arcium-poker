import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { GameState, Player } from '../types';
import { PlayingCard } from './PlayingCard';
import { ChipStack } from './ChipStack';
import { PlayerAvatar } from './PlayerAvatar';

interface PokerTableProps {
  gameState: GameState;
  myPlayerId: string;
  showHeroCards: boolean;
}

interface FlyingChip {
  id: string;
  from: { top: string; left: string; opacity: number; scale: number };
  to: { top: string; left: string; opacity: number; scale: number };
  amount: number;
}

const getRotatedPlayers = (players: Player[], myPlayerId: string) => {
    const myIndex = players.findIndex(p => p.id === myPlayerId);
    if (myIndex === -1) return players;
    
    const rotated = [
        ...players.slice(myIndex),
        ...players.slice(0, myIndex)
    ];
    return rotated;
};

// Precise screen-space coordinates for avatars and their chip stacks
// Adjusted to push players strictly outside the table container (Rail/Void area)
const SEAT_LAYOUT = [
    // 0: Hero (Bottom Center)
    { 
        avatar: { bottom: '-5%', left: '50%', transform: 'translate(-50%, 0%) scale(1.1)', zIndex: 30 },
        chipStart: { top: '85%', left: '50%', scale: 1 } 
    },
    // 1: Right Center
    { 
        avatar: { top: '50%', right: '-2%', transform: 'translate(100%, -50%) scale(0.9)', zIndex: 20 },
        chipStart: { top: '55%', left: '85%', scale: 0.9 }
    },
    // 2: Top Center
    { 
        avatar: { top: '-10%', left: '50%', transform: 'translate(-50%, -50%) scale(0.9)', zIndex: 20 },
        chipStart: { top: '15%', left: '50%', scale: 0.9 }
    },
    // 3: Left Center
    { 
        avatar: { top: '50%', left: '-2%', transform: 'translate(-100%, -50%) scale(0.9)', zIndex: 20 },
        chipStart: { top: '55%', left: '15%', scale: 0.9 }
    }
];

const SEAT_LAYOUT_MOBILE = [
    // 0: Hero (Bottom Center)
    {
        avatar: { bottom: '4%', left: '50%', transform: 'translate(-50%, 0%) scale(0.85)', zIndex: 30 },
        chipStart: { top: '84%', left: '50%', scale: 0.85 }
    },
    // 1: Right Center
    {
        avatar: { top: '58%', right: '3%', transform: 'translate(0%, -50%) scale(0.7)', zIndex: 20 },
        chipStart: { top: '58%', left: '76%', scale: 0.7 }
    },
    // 2: Top Center
    {
        avatar: { top: '3%', left: '50%', transform: 'translate(-50%, -50%) scale(0.65)', zIndex: 20 },
        chipStart: { top: '18%', left: '50%', scale: 0.65 }
    },
    // 3: Left Center
    {
        avatar: { top: '58%', left: '3%', transform: 'translate(0%, -50%) scale(0.7)', zIndex: 20 },
        chipStart: { top: '58%', left: '24%', scale: 0.7 }
    }
];

export const PokerTable: React.FC<PokerTableProps> = ({ gameState, myPlayerId, showHeroCards }) => {
  const visualPlayers = getRotatedPlayers(gameState.players, myPlayerId);
  const [flyingChips, setFlyingChips] = useState<FlyingChip[]>([]);
  const prevBets = useRef<Record<string, number>>({});
    const encryptedCommunityCards = Math.max(0, Math.min(5, gameState.encryptedCommunityCards ?? 0));
    const [isMobile, setIsMobile] = useState(false);
        const seatLayout = isMobile ? SEAT_LAYOUT_MOBILE : SEAT_LAYOUT;

    useEffect(() => {
        const update = () => setIsMobile(typeof window !== 'undefined' && window.innerWidth < 640);
        update();
        window.addEventListener('resize', update);
        return () => window.removeEventListener('resize', update);
    }, []);

  // Detect pot collection (Round End or Bet Collection)
    useEffect(() => {
                        const newFlyingChips: FlyingChip[] = [];

    visualPlayers.forEach((p, idx) => {
      const oldBet = prevBets.current[p.id] || 0;
      // Trigger when currentBet clears to 0 but there was a bet previously (End of round collection)
      if (oldBet > 0 && p.currentBet === 0) {
                    const layout = seatLayout[idx];
          newFlyingChips.push({
              id: `${p.id}-${Date.now()}-${Math.random()}`,
              from: { ...layout.chipStart, opacity: 1 },
              // Target visual pot center (slightly offset due to 3D tilt of the felt)
              to: { top: '55%', left: '50%', opacity: 0, scale: 0.5 },
              amount: oldBet
          });
      }
      prevBets.current[p.id] = p.currentBet;
    });

    if (newFlyingChips.length > 0) {
        setFlyingChips(prev => [...prev, ...newFlyingChips]);
        
        // Cleanup after animation
        setTimeout(() => {
            setFlyingChips(prev => prev.filter(c => !newFlyingChips.find(n => n.id === c.id)));
        }, 800);
    }
    }, [gameState.pot, gameState.stage, visualPlayers, seatLayout]);

  return (
    <div className="relative w-full max-w-4xl aspect-[1.6/1] sm:aspect-[1.8/1] mx-auto">
      
      {/* 3D Tilted Table Container */}
            <div 
                className="absolute inset-0 w-full h-full transition-transform duration-700"
                style={{ transform: isMobile ? 'rotateX(12deg) scale(0.9)' : 'rotateX(20deg) scale(0.95)' }} // Main perspective tilt
            >
          {/* Table Shadow on Floor */}
          <div className="absolute top-[10%] left-[-5%] right-[-5%] bottom-[-15%] bg-black/60 rounded-[50%] blur-2xl transform translate-y-12" />

          {/* The Rail (Dynamic Color) */}
          <div className="absolute inset-0 rounded-[50%] bg-gradient-to-b from-rail-light to-rail-dark shadow-[0_10px_30px_rgba(0,0,0,0.8),inset_0_2px_5px_rgba(255,255,255,0.2)] border-b-8 border-rail-dark transition-colors duration-500">
              {/* Rail Stitching Detail */}
              <div className="absolute inset-3 rounded-[50%] border-2 border-dashed border-[#ffffff10] opacity-50" />
              
              {/* The Felt (Dynamic Color) */}
              <div className="absolute inset-[30px] rounded-[50%] bg-felt overflow-hidden shadow-[inset_0_0_40px_rgba(0,0,0,0.8)] border border-black/30 transition-colors duration-500">
                  {/* Felt Texture & Lighting */}
                  <div className="absolute inset-0 bg-[url('https://www.transparenttextures.com/patterns/felt.png')] opacity-30 bg-repeat" />
                  <div className="absolute inset-0 bg-radial-gradient from-felt-light via-felt to-felt-dark opacity-90" />
                  
                  {/* Center Logo / Decoration */}
                  <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 opacity-20 pointer-events-none transform -skew-x-12">
                            <div className="font-display text-4xl text-white/80 font-bold tracking-[0.2em] whitespace-nowrap drop-shadow-md">
                                ARCIUM POKER
                            </div>
                     <div className="text-center font-serif text-sm text-white/60 mt-1 tracking-widest uppercase">High Stakes</div>
                  </div>

                  {/* Community Cards Area */}
                  <div className={`absolute top-[42%] left-1/2 -translate-x-1/2 -translate-y-1/2 flex ${isMobile ? 'gap-2' : 'gap-3'} z-10 perspective-1000`}>
                      <AnimatePresence>
                          {gameState.communityCards.map((card, idx) => (
                              <motion.div 
                                key={`${card.rank}-${card.suit}`}
                                className="relative group"
                                initial={{ 
                                    y: 100, // Start below (closer to player/deck)
                                    scale: 1.2, // Start slightly larger
                                    opacity: 0,
                                    rotateX: -20, // Tilted slightly up
                                }} 
                                animate={{ 
                                    y: 0, 
                                    scale: 1, 
                                    opacity: 1, 
                                    rotateX: 0,
                                    // Subtle neon glow pulse effect on arrival (matches accent-primary)
                                    filter: [
                                      "drop-shadow(0 0 0px rgba(0,0,0,0))", 
                                      "drop-shadow(0 0 20px rgb(var(--color-neon-blue) / 0.6))", 
                                      "drop-shadow(0 0 0px rgba(0,0,0,0))"
                                    ]
                                }}
                                transition={{ 
                                    y: { type: "spring", stiffness: 180, damping: 20, delay: idx * 0.15 },
                                    scale: { type: "spring", stiffness: 180, damping: 20, delay: idx * 0.15 },
                                    opacity: { duration: 0.4, delay: idx * 0.15 },
                                    rotateX: { type: "spring", stiffness: 180, damping: 20, delay: idx * 0.15 },
                                    filter: { duration: 0.8, ease: "easeOut", delay: idx * 0.15 + 0.1 }
                                }}
                              >
                                  <PlayingCard 
                                      card={card} 
                                      faceUp={true} 
                                      size={isMobile ? "sm" : "md"} 
                                      glowing={idx === gameState.communityCards.length - 1}
                                      className="shadow-[0_10px_20px_rgba(0,0,0,0.5)]"
                                  />
                              </motion.div>
                          ))}
                      </AnimatePresence>
                      {/* Encrypted community cards (face down) */}
                      {Array.from({ length: Math.max(0, Math.min(5 - gameState.communityCards.length, encryptedCommunityCards)) }).map((_, i) => (
                          <PlayingCard
                              key={`encrypted-${i}`}
                              faceUp={false}
                              size={isMobile ? "sm" : "md"}
                              className="opacity-90"
                          />
                      ))}
                      {/* Placeholders */}
                      {Array.from({length: Math.max(0, 5 - gameState.communityCards.length - encryptedCommunityCards)}).map((_, i) => (
                          <div key={`placeholder-${i}`} className={`${isMobile ? 'w-14 h-20 rounded-md' : 'w-20 h-28 rounded-lg'} border-2 border-[#ffffff10] bg-[#00000010]`} />
                      ))}
                  </div>

                  {/* Pot Area */}
                  <div className="absolute top-[68%] left-[46%] -translate-x-1/2 -translate-y-1/2 z-10 flex flex-col items-center">
                      <div className={`font-display text-gold mb-1 tracking-widest ${isMobile ? 'text-[9px]' : 'text-[10px]'} uppercase drop-shadow`}>Pot</div>
                      <div className="relative">
                          {gameState.pot > 0 && <ChipStack amount={gameState.pot} />}
                      </div>
                      <div className={`mt-1 font-digits ${isMobile ? 'text-lg' : 'text-xl'} text-white font-bold drop-shadow-md bg-black/40 px-3 rounded-full border border-white/10`}>
                          ${gameState.pot}
                      </div>
                  </div>
              </div>
          </div>
      </div>

      {/* Players & Overlay Layer (Untilted for consistent coordinate space) */}
      <div className="absolute inset-0 pointer-events-none">
          
          {/* Flying Chips Layer (Now shares same coordinate space as Players) */}
          <AnimatePresence>
             {flyingChips.map((chip) => (
                 <motion.div
                    key={chip.id}
                    className="absolute z-50 pointer-events-none"
                    initial={chip.from}
                    animate={chip.to}
                    transition={{ duration: 0.8, ease: "easeInOut" }}
                    style={{ marginLeft: '-1.25rem' }} // Center anchor adjustment (w-10 is 2.5rem, half is 1.25rem)
                 >
                     <ChipStack amount={chip.amount} />
                 </motion.div>
             ))}
          </AnimatePresence>

          {visualPlayers.map((player, idx) => {
              const isHero = idx === 0;
              const isWinner = gameState.winners?.includes(player.id);
              const layout = seatLayout[idx];
              
              return (
                <div key={player.id} className="pointer-events-auto">
                    {/* Elaborate Winner Effects Layer */}
                    {isWinner && (
                        <div className="absolute flex items-center justify-center -z-10" style={layout.avatar}>
                           
                           {/* 1. Massive Rotating God Rays */}
                           <motion.div 
                             className="absolute w-[800px] h-[800px] pointer-events-none"
                             style={{ opacity: 0.25 }}
                             animate={{ rotate: 360 }}
                             transition={{ duration: 30, repeat: Infinity, ease: "linear" }}
                           >
                              <div className="w-full h-full bg-[conic-gradient(from_0deg_at_50%_50%,transparent_0deg,rgba(251,191,36,0.3)_15deg,transparent_30deg,rgba(251,191,36,0.3)_45deg,transparent_60deg,rgba(251,191,36,0.3)_75deg,transparent_90deg,rgba(251,191,36,0.3)_105deg,transparent_120deg,rgba(251,191,36,0.3)_135deg,transparent_150deg,rgba(251,191,36,0.3)_165deg,transparent_180deg,rgba(251,191,36,0.3)_195deg,transparent_210deg,rgba(251,191,36,0.3)_225deg,transparent_240deg,rgba(251,191,36,0.3)_255deg,transparent_270deg,rgba(251,191,36,0.3)_285deg,transparent_300deg,rgba(251,191,36,0.3)_315deg,transparent_330deg,rgba(251,191,36,0.3)_345deg,transparent_360deg)]" />
                           </motion.div>

                           {/* 2. Intense Spotlight / Floor Glow */}
                           <motion.div 
                             className="absolute w-64 h-64 bg-radial-gradient(circle,rgba(251,191,36,0.6)_0%,transparent_70%) blur-xl"
                                                         animate={{ scale: [1, 1.3], opacity: [0.5, 0.8] }}
                                                         transition={{ duration: 2, repeat: Infinity, repeatType: "mirror" }}
                           />
                           
                           {/* 3. Vertical Light Pillar */}
                           <motion.div 
                              className="absolute bottom-1/2 w-40 h-[150%] bg-gradient-to-t from-amber-500/30 to-transparent blur-2xl"
                              style={{ left: '50%', transform: 'translateX(-50%)', transformOrigin: 'bottom' }}
                              initial={{ scaleY: 0 }}
                              animate={{ scaleY: 1 }}
                              transition={{ duration: 0.5 }}
                           />

                           {/* 4. Floating Crown */}
                           <motion.div
                              className="absolute -top-40 text-5xl filter drop-shadow-[0_0_15px_rgba(251,191,36,0.9)] z-50"
                              initial={{ y: 20, opacity: 0, scale: 0 }}
                              animate={{ y: 0, opacity: 1, scale: 1 }}
                              transition={{ delay: 0.2, type: 'spring', stiffness: 200 }}
                           >
                              <motion.div
                                animate={{ y: [-5, 5, -5] }}
                                transition={{ duration: 2, repeat: Infinity, ease: "easeInOut" }}
                              >
                                👑
                              </motion.div>
                           </motion.div>
                           
                           {/* 5. Raining Gold Confetti (Falling Down) */}
                           {Array.from({length: 25}).map((_, i) => (
                               <motion.div
                                 key={i}
                                 className="absolute w-2 h-3 bg-gradient-to-br from-yellow-200 to-amber-500 shadow-md"
                                 initial={{ y: -300, x: (Math.random() - 0.5) * 150, opacity: 0, rotate: 0 }}
                                 animate={{ 
                                     y: 100, // Falls down past player
                                     opacity: [0, 1, 0],
                                     rotateX: Math.random() * 360 + 360,
                                     rotateY: Math.random() * 360 + 360,
                                     rotateZ: Math.random() * 360
                                 }}
                                 transition={{ 
                                     duration: 1.5 + Math.random(), 
                                     repeat: Infinity, 
                                     delay: Math.random() * 2,
                                     ease: "linear"
                                 }}
                               />
                           ))}
                        </div>
                    )}
                    <PlayerAvatar 
                        player={player}
                        positionStyles={layout.avatar}
                        showCards={gameState.stage === 'showdown' || (isHero && showHeroCards)}
                        seatIndex={idx}
                        isWinner={isWinner}
                    />
                </div>
              );
          })}
      </div>

    </div>
  );
};