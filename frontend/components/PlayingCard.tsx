import React from 'react';
import { motion } from 'framer-motion';
import { Card, Suit } from '../types';

interface PlayingCardProps {
  card?: Card; // If undefined, renders back of card
  faceUp?: boolean;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  glowing?: boolean;
}

const suitSymbols: Record<Suit, string> = {
  hearts: '♥',
  diamonds: '♦',
  clubs: '♣',
  spades: '♠',
};

// Adjusted text sizes to be slightly larger relative to card size for readability
const sizeClasses = {
  sm: 'w-14 h-20 text-base rounded-md', // Increased from text-sm
  md: 'w-20 h-28 text-2xl rounded-lg', // Increased from text-xl
  lg: 'w-28 h-40 text-3xl rounded-xl',
  xl: 'w-40 h-56 text-5xl rounded-2xl',
};

export const PlayingCard: React.FC<PlayingCardProps> = ({
  card,
  faceUp = false,
  size = 'md',
  className = '',
  glowing = false,
}) => {
  const isRed = card && (card.suit === 'hearts' || card.suit === 'diamonds');
  const glowClass = glowing ? 'shadow-[0_0_20px_rgba(251,191,36,0.8)] ring-2 ring-amber-400' : 'shadow-md';

  return (
    <div className={`relative perspective-1000 ${sizeClasses[size]} ${className}`}>
      <motion.div
        className={`relative w-full h-full preserve-3d`}
        initial={false}
        animate={{ 
          rotateY: faceUp ? 0 : 180,
          scale: faceUp ? [1, 1.15] : 1, // "Pop" effect when revealed
          z: faceUp ? 1 : 0 // Slight z-lift
        }}
        transition={{ 
          type: 'spring', 
          stiffness: 260, 
          damping: 20,
          mass: 0.8,
          repeat: faceUp ? 1 : 0,
          repeatType: 'mirror'
        }}
      >
        {/* Front of Card (Paper Texture) */}
        <div
          className={`absolute inset-0 backface-hidden bg-[#fbfbfb] ${glowClass} border border-slate-300 flex flex-col justify-between p-1.5 select-none overflow-hidden ${sizeClasses[size].split(' ').pop()}`}
        >
          {/* Subtle Paper Grain */}
          <div className="absolute inset-0 opacity-[0.03] bg-[url('https://www.transparenttextures.com/patterns/cardboard.png')]" />
          
          {/* Enhanced Flash Effect on Reveal */}
          <motion.div 
             className="absolute inset-0 bg-white z-50 pointer-events-none mix-blend-overlay"
             initial={{ opacity: 0 }}
             animate={faceUp ? { opacity: [0, 0.8, 0] } : { opacity: 0 }}
             transition={{ duration: 0.3, ease: "easeOut", delay: 0.1 }}
          />

          {card && (
            <>
              {/* Top Left - Improved Spacing & Legibility */}
              <div className={`flex flex-col leading-none items-center ${isRed ? 'text-[#d62828]' : 'text-[#1a1a1a]'}`}>
                {/* Use font-digits for clear numbers, remove tight tracking, add bottom margin */}
                <span className="font-bold font-digits mb-0.5">{card.rank}</span>
                <span className="text-[0.8em]">{suitSymbols[card.suit]}</span>
              </div>

              {/* Center Giant Suit */}
              <div className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-[2.5em] opacity-[0.15] pointer-events-none ${isRed ? 'text-[#d62828]' : 'text-black'}`}>
                {suitSymbols[card.suit]}
              </div>

              {/* Bottom Right - Rotated */}
              <div className={`flex flex-col leading-none items-center rotate-180 ${isRed ? 'text-[#d62828]' : 'text-[#1a1a1a]'}`}>
                <span className="font-bold font-digits mb-0.5">{card.rank}</span>
                <span className="text-[0.8em]">{suitSymbols[card.suit]}</span>
              </div>
            </>
          )}
        </div>

        {/* Back of Card (Red Luxury Cyberpunk Design) */}
        <div
          className={`absolute inset-0 backface-hidden rotate-y-180 bg-[#450a0a] border border-red-900 ${glowClass} flex items-center justify-center overflow-hidden ${sizeClasses[size].split(' ').pop()}`}
        >
          {/* Background Layer - Deep Red Gradient */}
          <div className="absolute inset-0 bg-gradient-to-br from-[#dc2626] via-[#991b1b] to-[#450a0a]" />

          {/* Layer 1: Repeating Geometric Mesh (Darker Red/Black) */}
          <div 
            className="absolute inset-0 opacity-40 mix-blend-multiply"
            style={{
                backgroundImage: `
                    linear-gradient(60deg, #2a0505 25%, transparent 25.5%, transparent 75%, #2a0505 75.5%, #2a0505),
                    linear-gradient(120deg, #2a0505 25%, transparent 25.5%, transparent 75%, #2a0505 75.5%, #2a0505)
                `,
                backgroundSize: '12px 20px',
                backgroundPosition: '0 0, 0 0'
            }}
          />

          {/* Layer 2: Subtle Sheen Overlay */}
          <div className="absolute inset-0 bg-gradient-to-tr from-transparent via-white/10 to-transparent opacity-30 pointer-events-none" />

          {/* Inner Frame Area */}
          <div className="absolute inset-1.5 border-[0.5px] border-red-300/30 rounded-[4px] z-10">
              
              {/* Corner Tech Accents (Gold/Amber for contrast on Red) */}
              <div className="absolute -top-[1px] -left-[1px] w-3 h-3 border-t border-l border-amber-400/80 rounded-tl-[4px]" />
              <div className="absolute -top-[1px] -right-[1px] w-3 h-3 border-t border-r border-amber-400/80 rounded-tr-[4px]" />
              <div className="absolute -bottom-[1px] -left-[1px] w-3 h-3 border-b border-l border-amber-400/80 rounded-bl-[4px]" />
              <div className="absolute -bottom-[1px] -right-[1px] w-3 h-3 border-b border-r border-amber-400/80 rounded-br-[4px]" />
              
              {/* Decorative side ticks */}
              <div className="absolute top-1/2 left-0 w-[2px] h-4 -translate-y-1/2 bg-amber-500/30" />
              <div className="absolute top-1/2 right-0 w-[2px] h-4 -translate-y-1/2 bg-amber-500/30" />
          </div>

          {/* Central Emblem - Intricate Logo */}
          <div className="relative z-20 flex items-center justify-center">
              
              {/* Outer Glow Ring */}
              <div className="absolute w-16 h-16 rounded-full bg-red-500/20 blur-xl" />

              {/* Geometric Hex/Circle Stack */}
              <div className="w-10 h-10 md:w-14 md:h-14 relative flex items-center justify-center">
                  
                  {/* Rotating Dashed Ring */}
                  <motion.div 
                     className="absolute inset-0 rounded-full border border-dashed border-red-200/40"
                     animate={{ rotate: 360 }}
                     transition={{ duration: 20, repeat: Infinity, ease: "linear" }}
                  />

                  {/* Counter-Rotating Square */}
                  <motion.div 
                     className="absolute inset-2 border border-red-200/20 rotate-45"
                     animate={{ rotate: -360 }}
                     transition={{ duration: 30, repeat: Infinity, ease: "linear" }}
                  />

                  {/* Center Diamond Container */}
                  <div className="w-6 h-6 md:w-8 md:h-8 bg-[#450a0a] border border-amber-500/50 rotate-45 flex items-center justify-center shadow-lg">
                      <div className="w-full h-full border-[0.5px] border-white/10 absolute inset-0" />
                      {/* Logo Text */}
                      <span className="text-[8px] md:text-[10px] font-display font-bold text-amber-100 -rotate-45 tracking-widest drop-shadow-md">
                          CB
                      </span>
                  </div>
              </div>

              {/* Crosshair Lines fading out */}
              <div className="absolute w-20 h-[0.5px] bg-gradient-to-r from-transparent via-amber-500/30 to-transparent" />
              <div className="absolute h-20 w-[0.5px] bg-gradient-to-b from-transparent via-amber-500/30 to-transparent" />
          </div>

        </div>
      </motion.div>
    </div>
  );
};