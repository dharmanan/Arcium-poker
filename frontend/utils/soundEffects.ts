// Realistic Sound Synthesis for Poker

const AudioContextClass = (window.AudioContext || (window as any).webkitAudioContext);
let ctx: AudioContext | null = null;

const getContext = () => {
    if (!ctx) {
        ctx = new AudioContextClass();
    }
    return ctx;
};

// Noise buffer for creating percussive hits (cards, chips)
let noiseBuffer: AudioBuffer | null = null;
const getNoiseBuffer = (context: AudioContext) => {
    if (!noiseBuffer) {
        const bufferSize = context.sampleRate * 2; 
        const buffer = context.createBuffer(1, bufferSize, context.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
            // White noise
            data[i] = Math.random() * 2 - 1;
        }
        noiseBuffer = buffer;
    }
    return noiseBuffer;
};

export type SoundType = 'deal' | 'chip' | 'check' | 'fold' | 'win' | 'turn';

// Helper: Play a single coin ping with stereo panning and FM synthesis for metallic realism
const playCoinDrop = (context: AudioContext, startTime: number) => {
    // 1. FM Synthesis for Metallic Ring
    const carrier = context.createOscillator();
    const modulator = context.createOscillator();
    const carrierGain = context.createGain();
    const modulatorGain = context.createGain();
    const panner = context.createStereoPanner();

    // Random frequencies for "Heavy Gold Coin" feel (1.2kHz - 2.8kHz range)
    const fundamental = 1200 + Math.random() * 1600;
    // Inharmonic ratio creates the metallic timbre
    const ratio = 2.0 + Math.random() * 0.4; 

    carrier.type = 'sine';
    carrier.frequency.setValueAtTime(fundamental, startTime);
    
    modulator.type = 'sine';
    modulator.frequency.setValueAtTime(fundamental * ratio, startTime);
    
    // Modulation depth decay (bell tone gets purer over time)
    modulatorGain.gain.setValueAtTime(800, startTime);
    modulatorGain.gain.exponentialRampToValueAtTime(10, startTime + 0.4);

    // Amplitude Envelope
    carrierGain.gain.setValueAtTime(0, startTime);
    // Sharp attack
    carrierGain.gain.linearRampToValueAtTime(0.08 + Math.random() * 0.04, startTime + 0.005); 
    // Long, smooth tail
    carrierGain.gain.exponentialRampToValueAtTime(0.001, startTime + 1.0 + Math.random()); 

    modulator.connect(modulatorGain);
    modulatorGain.connect(carrier.frequency);
    carrier.connect(carrierGain);
    carrierGain.connect(panner);
    panner.connect(context.destination);

    // Stereo spread (coins falling all around)
    panner.pan.setValueAtTime((Math.random() * 2) - 1, startTime);

    carrier.start(startTime);
    modulator.start(startTime);
    const stopTime = startTime + 2.0;
    carrier.stop(stopTime);
    modulator.stop(stopTime);

    // 2. Impact "Click" (High frequency transient)
    const click = context.createBufferSource();
    click.buffer = getNoiseBuffer(context);
    const clickFilter = context.createBiquadFilter();
    clickFilter.type = 'highpass';
    clickFilter.frequency.value = 4000;
    const clickGain = context.createGain();
    clickGain.gain.setValueAtTime(0.04, startTime);
    clickGain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.015);
    
    click.connect(clickFilter);
    clickFilter.connect(clickGain);
    clickGain.connect(panner);
    click.start(startTime);
    click.stop(startTime + 0.05);
};

export const playSound = (type: SoundType) => {
    const context = getContext();
    if (!context) return;
    
    // Resume context if suspended (browser policy)
    if (context.state === 'suspended') {
        context.resume().catch(() => {});
    }

    const now = context.currentTime;
    const masterGain = context.createGain();
    masterGain.connect(context.destination);
    masterGain.gain.setValueAtTime(1.0, now);

    switch (type) {
        case 'deal':
            // "Snappy Deal" - Crisp Snap + Felt Thud + Fast Slide
            
            // 1. The Snap (High-pitched card flick)
            const snap = context.createBufferSource();
            snap.buffer = getNoiseBuffer(context);
            const snapFilter = context.createBiquadFilter();
            snapFilter.type = 'highpass';
            snapFilter.frequency.setValueAtTime(800, now); // Retain some body but cut rumble
            
            const snapGain = context.createGain();
            snapGain.gain.setValueAtTime(0, now);
            snapGain.gain.linearRampToValueAtTime(0.7, now + 0.004); // Very fast attack
            snapGain.gain.exponentialRampToValueAtTime(0.01, now + 0.06); // Fast decay
            
            snap.connect(snapFilter);
            snapFilter.connect(snapGain);
            snapGain.connect(masterGain);
            snap.start(now);
            snap.stop(now + 0.1);

            // 2. The Thud (Card hitting the table - subtle low end)
            const thud = context.createOscillator();
            thud.type = 'sine';
            thud.frequency.setValueAtTime(180, now);
            thud.frequency.exponentialRampToValueAtTime(60, now + 0.08);
            
            const thudGain = context.createGain();
            thudGain.gain.setValueAtTime(0, now);
            thudGain.gain.linearRampToValueAtTime(0.25, now + 0.01);
            thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
            
            thud.connect(thudGain);
            thudGain.connect(masterGain);
            thud.start(now);
            thud.stop(now + 0.12);

            // 3. Air Swish / Slide (Faster and higher pitched)
            const swish = context.createBufferSource();
            swish.buffer = getNoiseBuffer(context);
            const swishFilter = context.createBiquadFilter();
            swishFilter.type = 'bandpass';
            swishFilter.Q.value = 1.0;
            swishFilter.frequency.setValueAtTime(2500, now);
            swishFilter.frequency.exponentialRampToValueAtTime(1000, now + 0.12); // Downward slide tone

            const swishGain = context.createGain();
            swishGain.gain.setValueAtTime(0.1, now);
            swishGain.gain.linearRampToValueAtTime(0, now + 0.12);

            swish.connect(swishFilter);
            swishFilter.connect(swishGain);
            swishGain.connect(masterGain);
            swish.start(now);
            swish.stop(now + 0.15);
            break;

        case 'chip':
            // "Clack" - Clay/Plastic Impact
            // 1. The thud (body of the chip)
            const chipThud = context.createOscillator();
            chipThud.type = 'triangle';
            chipThud.frequency.setValueAtTime(300, now);
            chipThud.frequency.exponentialRampToValueAtTime(50, now + 0.05);
            const chipThudGain = context.createGain();
            chipThudGain.gain.setValueAtTime(0.3, now);
            chipThudGain.gain.exponentialRampToValueAtTime(0.01, now + 0.05);
            chipThud.connect(chipThudGain);
            chipThudGain.connect(masterGain);
            chipThud.start(now);
            chipThud.stop(now + 0.05);

            // 2. The click (impact transient)
            const click = context.createBufferSource();
            click.buffer = getNoiseBuffer(context);
            const clickFilter = context.createBiquadFilter();
            clickFilter.type = 'highpass';
            clickFilter.frequency.setValueAtTime(2000, now);
            const clickGain = context.createGain();
            clickGain.gain.setValueAtTime(0.2, now);
            clickGain.gain.exponentialRampToValueAtTime(0.01, now + 0.02);
            click.connect(clickFilter);
            clickFilter.connect(clickGain);
            clickGain.connect(masterGain);
            click.start(now);
            click.stop(now + 0.03);
            break;

        case 'check':
            // "Knock" - Double wood hit
            const createKnock = (time: number, vol: number) => {
                const osc = context.createOscillator();
                osc.type = 'sine';
                osc.frequency.setValueAtTime(200, time);
                osc.frequency.exponentialRampToValueAtTime(50, time + 0.08);
                const g = context.createGain();
                g.gain.setValueAtTime(vol, time);
                g.gain.exponentialRampToValueAtTime(0.01, time + 0.08);
                osc.connect(g);
                g.connect(masterGain);
                osc.start(time);
                osc.stop(time + 0.1);
            };
            createKnock(now, 0.5);
            createKnock(now + 0.12, 0.3); // Second weaker knock
            break;

        case 'fold':
            // "Slide" - Paper friction
            const friction = context.createBufferSource();
            friction.buffer = getNoiseBuffer(context);
            const fFilter = context.createBiquadFilter();
            fFilter.type = 'bandpass';
            fFilter.Q.value = 1;
            fFilter.frequency.setValueAtTime(400, now);
            fFilter.frequency.linearRampToValueAtTime(200, now + 0.3);
            const fGain = context.createGain();
            fGain.gain.setValueAtTime(0.2, now);
            fGain.gain.linearRampToValueAtTime(0, now + 0.3);
            friction.connect(fFilter);
            fFilter.connect(fGain);
            fGain.connect(masterGain);
            friction.start(now);
            friction.stop(now + 0.3);
            break;

        case 'win':
            // "Cascading Coins" - High density shower
            // Skewed to start heavy and taper off
            const coinCount = 50;
            const duration = 2.8;
            
            for(let i = 0; i < coinCount; i++) {
                // Cubic distribution creates a rush at the start
                const t = Math.pow(Math.random(), 3) * duration; 
                playCoinDrop(context, now + t);
            }
            break;

        case 'turn':
            // "Soft Glass Ping" - extremely clean and gentle
            const osc = context.createOscillator();
            const gain = context.createGain();
            
            // A nice high chime sound
            osc.type = 'sine';
            osc.frequency.setValueAtTime(880, now); // A5
            osc.frequency.exponentialRampToValueAtTime(880, now + 0.1); 
            
            gain.gain.setValueAtTime(0, now);
            gain.gain.linearRampToValueAtTime(0.05, now + 0.02); // Very soft attack
            gain.gain.exponentialRampToValueAtTime(0.001, now + 1.2); // Smooth decay

            osc.connect(gain);
            gain.connect(masterGain);
            osc.start(now);
            osc.stop(now + 1.3);
            break;
    }
};
