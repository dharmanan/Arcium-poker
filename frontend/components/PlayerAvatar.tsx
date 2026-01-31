import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Player } from '../types';
import { PlayingCard } from './PlayingCard';
import { ChipStack } from './ChipStack';

interface PlayerAvatarProps {
  player: Player;
  positionStyles: React.CSSProperties;
  showCards?: boolean;
  seatIndex: number; // 0 is bottom (hero), goes clockwise
  isWinner?: boolean;
}

export const PlayerAvatar: React.FC<PlayerAvatarProps> = ({ player, positionStyles, showCards, seatIndex, isWinner }) => {
  // Determine fold direction based on seat position relative to center
  // 0, 1, 5 are "bottom" half -> fold UP (negative Y)
  // 2, 3, 4 are "top" half -> fold DOWN (positive Y)
  const isTopHalf = seatIndex >= 2 && seatIndex <= 4;
  const foldY = isTopHalf ? 150 : -150;

  // Dynamic Card Positioning to prevent overflow
  const getCardPositionClass = () => {
    switch (seatIndex) {
      case 0: return '-top-24'; // Hero -> Above (Standard)
      case 3: return 'top-0 -right-32'; // Top Center -> Right Side (Next to avatar) to prevent top overflow
      default: return '-top-20'; // All others (corners and sides) -> Above avatar
    }
  };

  const cardPositionClass = getCardPositionClass();

  const getChipStackPositionClass = () => {
    switch (seatIndex) {
      case 0:
        return '-bottom-12 left-1/2 -translate-x-1/2';
      case 1:
      case 2:
        return 'top-1/2 left-full ml-3 -translate-y-1/2';
      case 3:
        return 'top-full mt-2 left-1/2 -translate-x-1/2';
      case 4:
      case 5:
        return 'top-1/2 right-full mr-3 -translate-y-1/2';
      default:
        return '-bottom-12 left-1/2 -translate-x-1/2';
    }
  };

  const chipStackPositionClass = getChipStackPositionClass();

  // Avatar Border Color Logic
  let borderColor = 'border-slate-700 shadow-xl';
  if (isWinner) borderColor = 'border-amber-400 shadow-[0_0_30px_rgba(251,191,36,0.6)]';
  else if (player.isAllIn) borderColor = 'border-neon-pink shadow-neon-pink';
  else if (player.isActive) borderColor = 'border-neon-blue shadow-neon-blue';

  return (
    <motion.div
      className="absolute flex flex-col items-center justify-center z-20"
      style={positionStyles}
      initial={{ opacity: 0, scale: 0.8 }}
      animate={{ 
        opacity: 1, 
        scale: 1,
        y: isWinner ? [0, -20, 0] : 0 // Victory Bounce
      }}
      transition={isWinner ? { 
        y: { duration: 0.6, repeat: Infinity, repeatDelay: 0.2, ease: "easeInOut" }
      } : {}}
    >
      {/* Cards (if visible) */}
      <div className={`absolute ${cardPositionClass} w-24 h-20 sm:w-32 sm:h-24 flex items-center justify-center pointer-events-none perspective-500`}>
         <AnimatePresence>
            {!player.isFolded && (player.cards || [undefined, undefined]).map((card, idx) => {
                // Use stable key based on card value to prevent re-animation
                const cardKey = card ? `${card.suit}-${card.rank}-${idx}` : `back-${idx}`;
                return (
                <motion.div
                    key={cardKey}
                    className="absolute"
                    initial={{ 
                        y: -300,
                        scale: 0.5, 
                        scaleY: 2,
                        opacity: 0,
                        rotateZ: (idx - 0.5) * 10,
                        filter: "blur(10px)",
                        boxShadow: "0 0 50px rgba(0, 240, 255, 0)"
                    }}
                    animate={{ 
                        y: 0, 
                        opacity: 1, 
                        scale: 1,
                        scaleY: 1,
                        rotateZ: (idx - 0.5) * 12, 
                        x: (idx - 0.5) * 35,
                        filter: "blur(0px)",
                        boxShadow: "0 0 0px rgba(0, 0, 0, 0)"
                    }}
                    exit={{ 
                        y: foldY,
                        opacity: 0, 
                        scale: 0.5, 
                        rotateZ: (Math.random() * 60) - 30,
                        transition: { duration: 0.4, ease: "backIn" }
                    }}
                    transition={{ 
                        type: "spring", 
                        stiffness: 350, 
                        damping: 25,
                        delay: idx * 0.15
                    }}
                    style={{ 
                        transformOrigin: 'bottom center',
                        left: '50%',
                        top: '50%',
                        marginLeft: '-1.75rem',
                        marginTop: '-2.5rem',
                        zIndex: idx
                    }}
                >
                    <PlayingCard 
                        card={card} 
                        faceUp={!!card && (showCards ?? false)} 
                        size="sm" 
                        className={!card ? 'opacity-90' : ''}
                    />
                </motion.div>
            )})}
         </AnimatePresence>
      </div>

      {/* Avatar Circle Container */}
      <div className="relative">
        
        {/* Active Aura Effect */}
        {player.isActive && !isWinner && (
             <motion.div 
               className="absolute inset-[-12px] rounded-full bg-neon-blue/30 blur-md z-0"
               animate={{ opacity: [0.2, 0.6], scale: [1, 1.15] }}
               transition={{ duration: 1.5, repeat: Infinity, repeatType: "mirror", ease: "easeInOut" }}
             />
        )}

        {/* Winner Gold Pulse */}
        {isWinner && (
             <motion.div 
               className="absolute inset-[-20px] rounded-full bg-amber-400/40 blur-xl z-0"
               animate={{ opacity: [0.5, 0.8], scale: [1, 1.2] }}
               transition={{ duration: 1, repeat: Infinity, repeatType: "mirror", ease: "easeInOut" }}
             />
        )}

        {/* Avatar Circle */}
        <motion.div
          className={`w-16 h-16 sm:w-20 sm:h-20 md:w-24 md:h-24 rounded-full border-4 overflow-hidden flex items-center justify-center bg-slate-900 relative z-10 box-border
            ${borderColor}
            ${player.isFolded ? 'opacity-60 grayscale brightness-50' : ''}
          `}
          animate={player.isAllIn ? { 
            x: [0, -1, 1, -1, 1, 0],
            y: [0, 1, -1, 1, -1, 0],
          } : {}}
          transition={player.isAllIn ? { 
            duration: 0.2, 
            repeat: Infinity,
            repeatType: "mirror" 
          } : {}}
        >
           {/* Realistic Image Avatar */}
          <img 
            src={player.avatar} 
            alt={player.name}
            className="w-full h-full object-cover"
          />
          
          {/* Cracked Glass Overlay (Folded) */}
          {player.isFolded && (
             <div className="absolute inset-0 pointer-events-none opacity-80 mix-blend-overlay z-20">
                <svg viewBox="0 0 100 100" className="w-full h-full">
                   <path d="M30 0 L50 40 L20 60 L40 100" stroke="rgba(0,0,0,0.8)" strokeWidth="3" fill="none" />
                   <path d="M70 0 L50 40 L90 50 L60 100" stroke="rgba(0,0,0,0.8)" strokeWidth="3" fill="none" />
                   <path d="M29 0 L49 40 L19 60 L39 100" stroke="rgba(255,255,255,0.5)" strokeWidth="1" fill="none" />
                   <path d="M71 0 L51 40 L91 50 L61 100" stroke="rgba(255,255,255,0.5)" strokeWidth="1" fill="none" />
                </svg>
             </div>
          )}

          {/* All-In Glitch Text Overlay */}
          {player.isAllIn && !isWinner && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/20 z-20">
                  <motion.div 
                    className="bg-neon-pink/90 text-white text-[10px] font-black tracking-tighter px-1 transform -rotate-12 border border-white"
                    animate={{ opacity: [0.8, 1, 0.8] }}
                    transition={{ duration: 0.1, repeat: Infinity }}
                  >
                      ALL IN
                  </motion.div>
              </div>
          )}
          
          {/* Active Timer Border Animation */}
          {player.isActive && !isWinner && (
             <svg className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none z-30">
               <circle
                 cx="50%" cy="50%" r="46%"
                 fill="none"
                 stroke="#00F0FF"
                 strokeWidth="4"
                 strokeDasharray="290" 
                 strokeDashoffset="0"
               >
                 <animate attributeName="stroke-dashoffset" from="0" to="290" duration="30s" fill="freeze" />
               </circle>
             </svg>
          )}
        </motion.div>

        {/* Dealer Button */}
        {player.isDealer && (
            <div className="absolute -bottom-2 -right-2 z-40 w-8 h-8 flex items-center justify-center">
                 <motion.div 
                    className="absolute inset-0 rounded-full bg-white/40 blur-md"
                    animate={{ scale: [1, 1.3], opacity: [0.3, 0.6] }}
                    transition={{ duration: 2, repeat: Infinity, repeatType: "mirror", ease: "easeInOut" }}
                 />
                 <div className="relative w-6 h-6 rounded-full bg-gradient-to-br from-white to-slate-300 border border-slate-400 text-slate-900 font-black text-[10px] flex items-center justify-center shadow-[0_2px_4px_rgba(0,0,0,0.5)] z-10">
                    D
                 </div>
            </div>
        )}
      </div>

      {/* Info Box */}
      <div className={`mt-3 bg-black/80 backdrop-blur-md border ${isWinner ? 'border-amber-400' : (player.isActive ? 'border-neon-blue/50' : (player.isAllIn ? 'border-neon-pink/50' : 'border-white/10'))} rounded-lg px-2 py-1 text-center min-w-[90px] sm:min-w-[110px] shadow-lg`}>
        <div className="text-[10px] sm:text-xs text-slate-300 font-mono truncate max-w-[90px] sm:max-w-[100px] mx-auto font-bold">{player.name}</div>
        <div className={`font-digits font-bold text-[11px] sm:text-sm ${isWinner ? 'text-amber-400' : (player.isAllIn ? 'text-neon-pink' : 'text-gold')}`}>
             {player.isAllIn && !isWinner ? 'ALL-IN' : `$${player.chips.toLocaleString()}`}
        </div>
        
        {/* Hand Description */}
        {player.handDescription && (
           <div className={`text-[10px] font-bold uppercase tracking-wider mt-1 border-t border-white/10 pt-1 animate-pulse ${isWinner ? 'text-amber-400' : 'text-neon-green'}`}>
             {player.handDescription}
           </div>
        )}
      </div>
      
      {/* Current Bet Display */}
      {player.currentBet > 0 && (
          <div className={`absolute ${chipStackPositionClass}`}>
            <ChipStack amount={player.currentBet} />
          </div>
      )}

      {/* Fold Badge */}
      <AnimatePresence>
      {player.isFolded && (
          <motion.div 
            initial={{ opacity: 0, scale: 0.5, rotate: -15 }}
            animate={{ opacity: 1, scale: 1, rotate: 12 }}
            exit={{ opacity: 0, scale: 0 }}
            className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-red-950/90 text-red-100 text-xs font-bold px-3 py-1 rounded border border-red-500/50 shadow-[0_0_10px_rgba(239,68,68,0.5)] z-30 whitespace-nowrap backdrop-blur-sm"
          >
              FOLD
          </motion.div>
      )}
      </AnimatePresence>

    </motion.div>
  );
};