
import React, { useRef, useEffect, useState, useCallback } from 'react';
import { useGeminiLive } from './hooks/useGeminiLive';
import { ConversationStatus, TranscriptEntry } from './types';

interface Particle {
  x: number;
  y: number;
  radius: number;
  vx: number;
  vy: number;
  alpha: number;
  color: string;
}

const ParticleCanvas: React.FC<{ status: ConversationStatus }> = React.memo(({ status }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const particlesRef = useRef<Particle[]>([]);
    const animationFrameId = useRef<number | null>(null);
  
    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
  
      const { width, height } = canvas;
      const centerX = width / 2;
      const centerY = height / 2;
  
      const createParticle = (color: string) => {
        const angle = Math.random() * Math.PI * 2;
        const speed = Math.random() * 2 + 0.5;
        particlesRef.current.push({
          x: centerX,
          y: centerY,
          radius: Math.random() * 2 + 1,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          alpha: 1,
          color: color,
        });
      };
  
      const animate = () => {
        animationFrameId.current = requestAnimationFrame(animate);
        ctx.clearRect(0, 0, width, height);
  
        // Add new particles based on status
        const isActive = status === ConversationStatus.LISTENING || status === ConversationStatus.SPEAKING;
        if (isActive && Math.random() > 0.7) {
            const color = status === ConversationStatus.LISTENING ? 'rgba(59, 130, 246, 0.7)' : 'rgba(22, 163, 74, 0.7)';
            createParticle(color);
        }
  
        // Update and draw particles
        for (let i = particlesRef.current.length - 1; i >= 0; i--) {
          const p = particlesRef.current[i];
          p.x += p.vx;
          p.y += p.vy;
          p.alpha -= 0.015;
  
          if (p.alpha <= 0) {
            particlesRef.current.splice(i, 1);
          } else {
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
            ctx.fillStyle = p.color.replace('0.7', p.alpha.toString());
            ctx.fill();
          }
        }
      };
  
      animate();
  
      return () => {
        if (animationFrameId.current) {
          cancelAnimationFrame(animationFrameId.current);
        }
      };
    }, [status]);
  
    return <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" width="300" height="300" />;
});


const VoiceVisualizer: React.FC<{ audioDataRef: React.RefObject<Uint8Array | null> }> = React.memo(({ audioDataRef }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const animationFrameId = useRef<number | null>(null);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const draw = () => {
            animationFrameId.current = requestAnimationFrame(draw);
            
            const audioData = audioDataRef.current;
            if (!audioData) return;

            const { width, height } = canvas;
            const centerX = width / 2;
            const centerY = height / 2;
            
            const average = audioData.reduce((sum, value) => sum + value, 0) / audioData.length;
            const normalizedAverage = (average / 128.0); // Normalize to a range around 1.0
            const baseRadius = width * 0.2;

            ctx.clearRect(0, 0, width, height);

            // Draw 3 shimmering rings
            const rings = 3;
            for (let i = 0; i < rings; i++) {
                const radius = baseRadius + (i * 15) + (normalizedAverage * 20);
                const opacity = 0.5 - (i * 0.15) - ((1 - normalizedAverage) * 0.2);

                ctx.beginPath();
                ctx.arc(centerX, centerY, radius, 0, 2 * Math.PI);
                ctx.strokeStyle = `rgba(59, 130, 246, ${Math.max(0, opacity)})`;
                ctx.lineWidth = 2 + (i * 1);
                ctx.stroke();
            }
        };

        draw();

        return () => {
            if (animationFrameId.current) {
                cancelAnimationFrame(animationFrameId.current);
            }
        };
    }, [audioDataRef]);

    return <canvas ref={canvasRef} className="w-full h-full" width="200" height="200" />;
});


// A single, visually rich component for the AI Orb
const AssistantOrb: React.FC<{ status: ConversationStatus; onClick: () => void; audioDataRef: React.RefObject<Uint8Array | null> }> = ({ status, onClick, audioDataRef }) => {
  const isListening = status === ConversationStatus.LISTENING;

  const getStatusContent = () => {
    switch (status) {
      case ConversationStatus.CONNECTING:
        return <div className="w-8 h-8 border-4 border-gray-400 border-t-white rounded-full animate-spin"></div>;
      case ConversationStatus.SPEAKING:
        return (
          <div className="w-10 h-10 flex items-center justify-center space-x-1">
            <span className="w-1.5 h-2 bg-white rounded-full animate-wave-sm"></span>
            <span className="w-1.5 h-4 bg-white rounded-full animate-wave-md"></span>
            <span className="w-1.5 h-6 bg-white rounded-full animate-wave-lg"></span>
            <span className="w-1.5 h-4 bg-white rounded-full animate-wave-md animation-delay-200"></span>
            <span className="w-1.5 h-2 bg-white rounded-full animate-wave-sm animation-delay-300"></span>
          </div>
        );
      case ConversationStatus.IDLE:
      case ConversationStatus.ERROR:
      default:
        return (
           <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" 
             className="w-10 h-10 transition-transform duration-300">
            <path d="M8.25 4.5a3.75 3.75 0 0 1 7.5 0v4.5a3.75 3.75 0 0 1-7.5 0v-4.5Z" />
            <path d="M6 10.5a.75.75 0 0 1 .75.75v1.5a5.25 5.25 0 0 0 10.5 0v-1.5a.75.75 0 0 1 1.5 0v1.5a6.75 6.75 0 0 1-13.5 0v-1.5A.75.75 0 0 1 6 10.5Z" />
          </svg>
        );
    }
  };

  const getStatusClasses = () => {
    switch (status) {
      case ConversationStatus.IDLE: return 'bg-blue-600/50 border-blue-400 animate-pulse-slow';
      case ConversationStatus.CONNECTING: return 'bg-gray-600/50 border-gray-400 cursor-wait';
      case ConversationStatus.LISTENING: return 'bg-blue-500/80 border-blue-300'; // Remove breathing pulse, visualizer handles it
      case ConversationStatus.SPEAKING: return 'bg-green-600/80 border-green-400';
      case ConversationStatus.ERROR: return 'bg-red-600/80 border-red-400 animate-pulse-fast';
      default: return 'bg-red-600/50 border-red-400';
    }
  };

  return (
    <div className="relative flex items-center justify-center w-48 h-48">
        <ParticleCanvas status={status} />
        <button
          onClick={onClick}
          className={`relative rounded-full flex items-center justify-center text-white transition-all duration-500 ease-in-out focus:outline-none shadow-2xl border-2 backdrop-blur-md
            ${status === ConversationStatus.IDLE ? 'w-48 h-48' : 'w-24 h-24'}`}
          style={{
            boxShadow: '0 0 15px rgba(0,0,0,0.5), inset 0 0 10px rgba(255,255,255,0.2)',
          }}
          aria-label={status === ConversationStatus.IDLE ? 'Start conversation' : 'Stop conversation'}
        >
          <div className={`absolute inset-0 rounded-full transition-all duration-300 ${getStatusClasses()}`}></div>
          <div className="relative z-10 w-full h-full flex items-center justify-center">
            {isListening ? (
                <VoiceVisualizer audioDataRef={audioDataRef} />
            ) : (
                getStatusContent()
            )}
          </div>
        </button>
    </div>
  );
};


const TranscriptLine: React.FC<{ entry: TranscriptEntry }> = React.memo(({ entry }) => {
  const isUser = entry.role === 'user';
  return (
    <div
      className={`w-full text-lg md:text-xl py-2 animate-fade-in-up ${isUser ? 'text-right' : 'text-left'}`}
    >
      <p className={`inline-block max-w-4xl px-4 py-2 rounded-2xl ${isUser ? 'bg-blue-600/30 text-gray-200' : 'bg-gray-700/30 text-white font-medium'}`}>
        {entry.text}
      </p>
    </div>
  );
});


export default function App() {
  const audioDataRef = useRef<Uint8Array | null>(null);
  const onAudioData = useCallback((data: Uint8Array) => {
    audioDataRef.current = data;
  }, []);
  const { status, transcript, error, startSession, closeSession } = useGeminiLive({ onAudioData });
  
  const transcriptEndRef = useRef<HTMLDivElement>(null);
  // Session is active if status is not IDLE or ERROR.
  const isSessionActive = status !== ConversationStatus.IDLE && status !== ConversationStatus.ERROR;

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [transcript]);

  const handleButtonClick = () => {
    if (status === ConversationStatus.IDLE || status === ConversationStatus.ERROR) {
      startSession();
    } else {
      closeSession();
    }
  };

  const showWelcomeMessage = !isSessionActive && transcript.length === 0 && !error;
  const showConversation = transcript.length > 0;

  return (
    <>
      <style>{`
        body, html, #root { overflow: hidden; }
        .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
        .no-scrollbar::-webkit-scrollbar { display: none; }
        @keyframes gradient-animation {
          0% { background-position: 0% 50%; }
          50% { background-position: 100% 50%; }
          100% { background-position: 0% 50%; }
        }
        .animated-gradient {
          background: linear-gradient(-45deg, #111827, #1f2937, #374151, #1e3a8a);
          background-size: 400% 400%;
          animation: gradient-animation 20s ease infinite;
        }
        @keyframes pulse-slow {
          0%, 100% { transform: scale(1); opacity: 0.8; }
          50% { transform: scale(1.03); opacity: 1; }
        }
        .animate-pulse-slow { animation: pulse-slow 4s infinite ease-in-out; }
        
        @keyframes pulse-fast {
          0%, 100% { transform: scale(1); }
          50% { transform: scale(1.05); }
        }
        .animate-pulse-fast { animation: pulse-fast 1s infinite; }

        @keyframes wave {
          0%, 100% { transform: scaleY(0.5); }
          50% { transform: scaleY(1.5); }
        }
        .animate-wave-sm { animation: wave 1s infinite ease-in-out; animation-delay: 0.1s; }
        .animate-wave-md { animation: wave 1s infinite ease-in-out; animation-delay: 0.2s; }
        .animate-wave-lg { animation: wave 1s infinite ease-in-out; animation-delay: 0.3s; }
        .animation-delay-200 { animation-delay: 0.2s; }
        .animation-delay-300 { animation-delay: 0.3s; }
        
        @keyframes fade-in-up {
            from { opacity: 0; transform: translateY(20px); }
            to { opacity: 1; transform: translateY(0); }
        }
        .animate-fade-in-up { animation: fade-in-up 0.5s ease-out forwards; }
      `}</style>
      <div className="animated-gradient text-white h-screen w-screen flex flex-col font-sans p-4 md:p-6 justify-between items-center overflow-hidden">
        
        <header className={`w-full transition-opacity duration-500 ${isSessionActive || showConversation ? 'opacity-100' : 'opacity-0'}`}>
            <h1 className="text-2xl font-bold text-center text-gray-300">Gemini Assistant</h1>
        </header>

        <main className="w-full flex-1 flex flex-col justify-end items-center overflow-hidden relative">
          {showWelcomeMessage && (
            <div className="text-center text-gray-300 animate-fade-in-up">
              <h1 className="text-4xl md:text-5xl font-bold mb-2">Hello!</h1>
              <p className="text-lg md:text-xl">Tap the orb to start a conversation.</p>
            </div>
          )}
          
          <div className="absolute bottom-0 left-0 right-0 h-full w-full max-w-4xl mx-auto overflow-y-auto pb-32 no-scrollbar">
             {showConversation && (
               <div className="flex flex-col-reverse mt-auto">
                 {transcript.slice().reverse().map((entry) => (
                    <TranscriptLine key={entry.id} entry={entry} />
                 ))}
               </div>
            )}
             <div ref={transcriptEndRef} />
          </div>
        </main>
        
        <footer className={`w-full flex flex-col items-center justify-center transition-all duration-700 ease-in-out
          ${isSessionActive || showConversation ? 'absolute bottom-8' : 'relative'}`}>
            {error && !isSessionActive && (
                <div className="bg-red-900/50 border border-red-700 text-red-200 p-3 rounded-lg text-center mb-4 max-w-md animate-fade-in-up">
                  <p>{error}</p>
                </div>
            )}
          <AssistantOrb status={status} onClick={handleButtonClick} audioDataRef={audioDataRef} />
        </footer>
      </div>
    </>
  );
}
