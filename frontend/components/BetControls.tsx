import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { BetAction } from '../types';

interface BetControlsProps {
  currentCallAmount: number;
  currentTotalBet: number;
  minRaise: number;
  potAmount: number;
  userChips: number;
  onAction: (action: BetAction, amount?: number) => void;
    disabled?: boolean;
}

export const BetControls: React.FC<BetControlsProps> = ({ 
    currentCallAmount, 
    currentTotalBet,
    minRaise, 
    potAmount, 
    userChips, 
    onAction,
    disabled = false
}) => {
  // Logic to calculate valid raise range
  const myCurrentBet = currentTotalBet - currentCallAmount;
  const maxTotalBet = myCurrentBet + userChips;
  
  // Minimum allowed raise is usually the current bet + min increment
  // However, if player has fewer chips than that, their "min raise" is effectively All-In (which is just a max bet)
  const calculatedMinRaise = currentTotalBet + minRaise;
  const safeMinRaise = Math.min(calculatedMinRaise, maxTotalBet);
  
  // Can we actually raise? (Must have more chips than the current highest bet)
  const canRaise = maxTotalBet > currentTotalBet;

  const [raiseAmount, setRaiseAmount] = useState<number>(safeMinRaise);

  // Update raise amount defaults when turn constraints change
  useEffect(() => {
      setRaiseAmount(canRaise ? safeMinRaise : maxTotalBet);
  }, [safeMinRaise, canRaise, maxTotalBet]);

  const handleSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setRaiseAmount(Number(e.target.value));
  };

  const setPreset = (type: 'min' | 'half' | 'pot' | 'max') => {
      let val = safeMinRaise;
      if (type === 'min') val = safeMinRaise;
      if (type === 'half') val = currentTotalBet + (potAmount / 2);
      if (type === 'pot') val = currentTotalBet + potAmount;
      if (type === 'max') val = maxTotalBet;
      
      // Clamp to valid range
      val = Math.max(safeMinRaise, Math.min(val, maxTotalBet));
      setRaiseAmount(Math.floor(val));
  };

    const raiseIncrement = Math.max(0, raiseAmount - myCurrentBet);

    return (
    <div className="fixed bottom-0 left-0 w-full flex justify-center items-end z-50 pointer-events-none pb-4 px-4">
      <motion.div 
        initial={{ y: 100, opacity: 0, scale: 0.95 }}
        animate={{ y: 0, opacity: 1, scale: 1 }}
        exit={{ y: 100, opacity: 0 }}
        className={`bg-black/90 backdrop-blur-xl border border-white/10 rounded-2xl w-full max-w-3xl pointer-events-auto shadow-[0_0_50px_rgba(0,0,0,0.8)] overflow-hidden relative ${disabled ? 'opacity-70' : ''}`}
      >
        {/* Decorative Top Border */}
        <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-transparent via-neon-blue to-transparent opacity-50" />

        <div className="p-4 md:p-6 grid gap-6">

            {/* Raise Controls - Only show if player can afford to raise */}
            <AnimatePresence>
                {canRaise && (
                    <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        className="bg-white/5 rounded-xl p-4 border border-white/5"
                    >
                        <div className="flex justify-between items-end mb-4">
                            <span className="text-neon-blue font-mono text-xs tracking-widest uppercase">Raise To</span>
                            <div className="text-right">
                                <span className="text-3xl font-digits font-bold text-white">${raiseAmount.toLocaleString()}</span>
                                <div className="text-xs text-slate-400 font-mono">
                                    (Add ${raiseIncrement.toLocaleString()})
                                </div>
                            </div>
                        </div>

                        <input
                            type="range"
                            min={safeMinRaise}
                            max={maxTotalBet}
                            step={Math.max(1, minRaise / 10)}
                            value={raiseAmount}
                            onChange={handleSliderChange}
                            disabled={disabled}
                            className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-neon-blue hover:accent-neon-blue/80 transition-all mb-6"
                        />

                        <div className="flex gap-2 justify-between">
                            {[
                                { label: 'MIN', type: 'min' },
                                { label: '½ POT', type: 'half' },
                                { label: 'POT', type: 'pot' },
                                { label: 'ALL IN', type: 'max' }
                            ].map((btn) => (
                                <button
                                    key={btn.label}
                                    onClick={() => setPreset(btn.type as any)}
                                    disabled={disabled}
                                    className="flex-1 py-3 rounded bg-slate-800 hover:bg-slate-700 active:bg-slate-600 text-[10px] md:text-xs font-bold text-slate-300 transition-colors border border-transparent hover:border-slate-500"
                                >
                                    {btn.label}
                                </button>
                            ))}
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Main Action Buttons */}
            <div className="grid grid-cols-3 gap-3 md:gap-6 h-16 md:h-20">
                {/* FOLD */}
                <button 
                    onClick={() => onAction('fold')}
                    className="relative group overflow-hidden rounded-xl bg-gradient-to-b from-red-900/40 to-red-950/80 border border-red-500/30 hover:border-red-500 transition-all duration-300 flex flex-col items-center justify-center gap-1 active:scale-95"
                >
                    <span className="text-red-400 group-hover:text-red-100 font-display font-bold tracking-widest text-lg md:text-xl relative z-10 transition-colors">FOLD</span>
                    <div className="absolute inset-0 bg-red-600/20 blur-xl opacity-0 group-hover:opacity-100 transition-opacity" />
                </button>
                
                {/* CHECK / CALL */}
                <button 
                    onClick={() => onAction(currentCallAmount === 0 ? 'check' : 'call')}
                    className="relative group overflow-hidden rounded-xl bg-gradient-to-b from-emerald-900/40 to-emerald-950/80 border border-emerald-500/30 hover:border-emerald-500 transition-all duration-300 flex flex-col items-center justify-center gap-1 active:scale-95"
                >
                    <span className="text-emerald-400 group-hover:text-emerald-100 font-display font-bold tracking-widest text-lg md:text-xl relative z-10 transition-colors">
                        {currentCallAmount === 0 ? 'CHECK' : 'CALL'}
                    </span>
                    {currentCallAmount > 0 && (
                        <span className="text-xs text-emerald-300/80 font-mono font-bold z-10 bg-black/40 px-2 rounded-full border border-emerald-500/20">
                            ${currentCallAmount.toLocaleString()}
                        </span>
                    )}
                    <div className="absolute inset-0 bg-emerald-600/20 blur-xl opacity-0 group-hover:opacity-100 transition-opacity" />
                </button>
                
                {/* RAISE */}
                <button 
                    onClick={() => onAction(canRaise ? 'raise' : 'call', raiseIncrement)}
                    disabled={!canRaise && maxTotalBet <= currentTotalBet && currentCallAmount === 0} // Disable if can't raise AND checking is option? No, calling is option.
                    className={`relative group overflow-hidden rounded-xl transition-all duration-300 flex flex-col items-center justify-center gap-1 active:scale-95
                        ${canRaise 
                            ? 'bg-gradient-to-b from-cyan-900/40 to-cyan-950/80 border-cyan-500/30 hover:border-cyan-400' 
                            : 'bg-slate-900/50 border-slate-700 opacity-50 cursor-not-allowed hidden' // Hide if can't raise, typically
                        } border`}
                >
                    {canRaise ? (
                        <>
                            <span className="text-cyan-400 group-hover:text-cyan-100 font-display font-bold tracking-widest text-lg md:text-xl relative z-10 transition-colors">
                                {raiseAmount >= maxTotalBet ? 'ALL IN' : 'RAISE'}
                            </span>
                            <div className="absolute inset-0 bg-cyan-600/20 blur-xl opacity-0 group-hover:opacity-100 transition-opacity" />
                            {/* Cyber shimmer */}
                            <div className="absolute top-0 bottom-0 left-[-100%] w-[50%] bg-gradient-to-r from-transparent via-white/10 to-transparent skew-x-12 group-hover:animate-[shimmer_1s_infinite]" />
                        </>
                    ) : (
                         // Fallback usually shouldn't be reached as we hide it or user Calls All-in
                         <span className="text-slate-500 font-display">MAXED</span>
                    )}
                </button>
            </div>
        </div>
      </motion.div>
    </div>
  );
};