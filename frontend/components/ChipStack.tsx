import React from 'react';
import { motion } from 'framer-motion';

interface ChipStackProps {
  amount: number;
  className?: string;
}

export const ChipStack: React.FC<ChipStackProps> = ({ amount, className = "" }) => {
  const chipCount = Math.min(Math.max(Math.floor(amount / 10), 1), 20);
  
  // Standard Casino Red for visual pop
  const chipColor = "bg-gradient-to-br from-red-500 to-red-700"; 
  const stripeColor = "bg-white";

  return (
    <div className={`relative w-10 h-16 flex items-end justify-center group cursor-pointer perspective-500 ${className}`}>
      <motion.div 
        initial={{ opacity: 0, y: 10 }} 
        animate={{ opacity: 1, y: 0 }}
        className="absolute -top-10 opacity-0 group-hover:opacity-100 transition-opacity bg-black/90 backdrop-blur text-amber-400 font-bold text-xs px-3 py-1 rounded-full border border-amber-500/50 whitespace-nowrap z-50 shadow-lg pointer-events-none"
      >
        ${amount}
      </motion.div>
      
      {Array.from({ length: chipCount }).map((_, i) => (
        <motion.div
          key={i}
          initial={{ y: -50, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ 
            type: "spring",
            stiffness: 500,
            damping: 30,
            delay: i * 0.05,
          }}
          className={`absolute w-10 h-3 rounded-[50%] shadow-[0_2px_4px_rgba(0,0,0,0.4),inset_0_1px_1px_rgba(255,255,255,0.3)] ${chipColor} border border-red-900/30`}
          style={{
            bottom: `${i * 4}px`, // Stack height
            zIndex: i,
          }}
        >
           {/* Side Stripes (Simulating edge spots) */}
           <div className={`absolute top-0 bottom-0 left-[20%] w-[12%] ${stripeColor} opacity-90 skew-x-12`} />
           <div className={`absolute top-0 bottom-0 right-[20%] w-[12%] ${stripeColor} opacity-90 -skew-x-12`} />
           <div className={`absolute top-0 bottom-0 left-[50%] w-[12%] ${stripeColor} opacity-90 -translate-x-1/2`} />

           {/* Top Face Detail */}
           <div className="absolute inset-[1px] rounded-[50%] bg-red-600/20" />
           
           {/* Inner Dashed Ring */}
           <div className="absolute inset-[4px] rounded-[50%] border border-dashed border-white/50 opacity-80" />
           
           {/* Center Inlay */}
           <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-4 h-1.5 bg-white/20 rounded-full" />
        </motion.div>
      ))}
    </div>
  );
};