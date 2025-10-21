
import { useState, useCallback, useRef, useEffect } from 'react';
import { GoogleGenAI, LiveServerMessage, Modality, Blob } from '@google/genai';
import { ConversationStatus, TranscriptEntry } from '../types';

// --- Audio Utility Functions ---
function encode(bytes: Uint8Array): string {
  let binary = '';
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function decode(base64: string): Uint8Array {
  const binaryString = atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

async function decodeAudioData(
  data: Uint8Array,
  ctx: AudioContext,
  sampleRate: number,
  numChannels: number,
): Promise<AudioBuffer> {
  const dataInt16 = new Int16Array(data.buffer);
  const frameCount = dataInt16.length / numChannels;
  const buffer = ctx.createBuffer(numChannels, frameCount, sampleRate);

  for (let channel = 0; channel < numChannels; channel++) {
    const channelData = buffer.getChannelData(channel);
    for (let i = 0; i < frameCount; i++) {
      channelData[i] = dataInt16[i * numChannels + channel] / 32768.0;
    }
  }
  return buffer;
}

function createBlob(data: Float32Array): Blob {
  const l = data.length;
  const int16 = new Int16Array(l);
  for (let i = 0; i < l; i++) {
    int16[i] = data[i] * 32768;
  }
  return {
    data: encode(new Uint8Array(int16.buffer)),
    mimeType: 'audio/pcm;rate=16000',
  };
}

const TRANSCRIPT_STORAGE_KEY = 'gemini-voice-assistant-transcript';

export const useGeminiLive = ({ onAudioData }: { onAudioData?: (data: Uint8Array) => void } = {}) => {
  const [status, setStatus] = useState<ConversationStatus>(ConversationStatus.IDLE);
  const [transcript, setTranscript] = useState<TranscriptEntry[]>(() => {
    try {
      const savedTranscript = localStorage.getItem(TRANSCRIPT_STORAGE_KEY);
      return savedTranscript ? JSON.parse(savedTranscript) : [];
    } catch (error) {
      console.error('Failed to parse transcript from localStorage:', error);
      return [];
    }
  });
  const [error, setError] = useState<string | null>(null);

  // The LiveSession type is not exported from @google/genai, so we use `any`.
  const sessionPromiseRef = useRef<Promise<any> | null>(null);
  const inputAudioContextRef = useRef<AudioContext | null>(null);
  const outputAudioContextRef = useRef<AudioContext | null>(null);
  const scriptProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const mediaStreamSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const animationFrameId = useRef<number | null>(null);
  
  const outputSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextStartTimeRef = useRef<number>(0);
  const currentInputIdRef = useRef<string | null>(null);
  const currentModelIdRef = useRef<string | null>(null);

  const systemInstruction = `You are a friendly and helpful multilingual voice assistant. Please detect the user's language and respond in that same language. Be conversational and natural.`;
  
  // Save transcript to localStorage whenever it changes
  useEffect(() => {
    try {
      if (transcript.length > 0) {
        localStorage.setItem(TRANSCRIPT_STORAGE_KEY, JSON.stringify(transcript));
      } else {
        localStorage.removeItem(TRANSCRIPT_STORAGE_KEY);
      }
    } catch (error) {
      console.error('Failed to save transcript to localStorage:', error);
    }
  }, [transcript]);


  const closeSession = useCallback((finalStatus: ConversationStatus = ConversationStatus.IDLE) => {
    if (animationFrameId.current) {
        cancelAnimationFrame(animationFrameId.current);
        animationFrameId.current = null;
    }

    sessionPromiseRef.current?.then(session => session.close()).catch(() => {}); // Suppress errors on close
    sessionPromiseRef.current = null;

    mediaStreamRef.current?.getTracks().forEach(track => track.stop());
    mediaStreamRef.current = null;

    scriptProcessorRef.current?.disconnect();
    scriptProcessorRef.current = null;

    analyserRef.current?.disconnect();
    analyserRef.current = null;

    mediaStreamSourceRef.current?.disconnect();
    mediaStreamSourceRef.current = null;
    
    inputAudioContextRef.current?.close().catch(console.error);
    inputAudioContextRef.current = null;

    outputAudioContextRef.current?.close().catch(console.error);
    outputAudioContextRef.current = null;

    for (const source of outputSourcesRef.current.values()) {
        source.stop();
    }
    outputSourcesRef.current.clear();
    nextStartTimeRef.current = 0;

    setStatus(finalStatus);
  }, []);

  const handleMessage = async (message: LiveServerMessage) => {
    setStatus(ConversationStatus.LISTENING);
    if (message.serverContent?.inputTranscription) {
        const { text } = message.serverContent.inputTranscription;
        setTranscript(prev => {
            if (!currentInputIdRef.current) {
                currentInputIdRef.current = `user-${Date.now()}`;
                return [...prev, { id: currentInputIdRef.current, role: 'user', text, isFinal: false }];
            }
            return prev.map(entry => 
                entry.id === currentInputIdRef.current ? { ...entry, text: entry.text + text } : entry
            );
        });
    }

    if (message.serverContent?.modelTurn?.parts[0]?.inlineData?.data) {
        setStatus(ConversationStatus.SPEAKING);
        const base64Audio = message.serverContent.modelTurn.parts[0].inlineData.data;
        if (outputAudioContextRef.current) {
            nextStartTimeRef.current = Math.max(nextStartTimeRef.current, outputAudioContextRef.current.currentTime);
            const audioBuffer = await decodeAudioData(decode(base64Audio), outputAudioContextRef.current, 24000, 1);
            const source = outputAudioContextRef.current.createBufferSource();
            source.buffer = audioBuffer;
            source.connect(outputAudioContextRef.current.destination);
            source.addEventListener('ended', () => {
                outputSourcesRef.current.delete(source);
                if (outputSourcesRef.current.size === 0) {
                    setStatus(ConversationStatus.LISTENING);
                }
            });
            source.start(nextStartTimeRef.current);
            nextStartTimeRef.current += audioBuffer.duration;
            outputSourcesRef.current.add(source);
        }
    }
    
    if (message.serverContent?.outputTranscription) {
      const { text } = message.serverContent.outputTranscription;
      setTranscript(prev => {
        if (!currentModelIdRef.current) {
            currentModelIdRef.current = `model-${Date.now()}`;
            return [...prev, { id: currentModelIdRef.current, role: 'model', text, isFinal: false }];
        }
        return prev.map(entry => 
            entry.id === currentModelIdRef.current ? { ...entry, text: entry.text + text } : entry
        );
      });
    }

    if (message.serverContent?.interrupted) {
      for (const source of outputSourcesRef.current.values()) {
        source.stop();
        outputSourcesRef.current.delete(source);
      }
      nextStartTimeRef.current = 0;
      setStatus(ConversationStatus.LISTENING);
    }

    if (message.serverContent?.turnComplete) {
      setTranscript(prev => prev.map(entry => {
        if (entry.id === currentInputIdRef.current || entry.id === currentModelIdRef.current) {
          return { ...entry, isFinal: true };
        }
        return entry;
      }));
      currentInputIdRef.current = null;
      currentModelIdRef.current = null;
    }
  };

  const startSession = useCallback(async () => {
    setError(null);
    setTranscript([]); // Clear transcript for a new session
    setStatus(ConversationStatus.CONNECTING);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      inputAudioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 16000 });
      outputAudioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });

      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY as string });
      
      const sessionPromise = ai.live.connect({
        model: 'gemini-2.5-flash-native-audio-preview-09-2025',
        callbacks: {
          onopen: () => {
            setStatus(ConversationStatus.LISTENING);
            const source = inputAudioContextRef.current!.createMediaStreamSource(stream);
            mediaStreamSourceRef.current = source;
            const scriptProcessor = inputAudioContextRef.current!.createScriptProcessor(4096, 1, 1);
            scriptProcessorRef.current = scriptProcessor;
            
            const analyser = inputAudioContextRef.current!.createAnalyser();
            analyser.fftSize = 256;
            analyserRef.current = analyser;

            scriptProcessor.onaudioprocess = (audioProcessingEvent) => {
              const inputData = audioProcessingEvent.inputBuffer.getChannelData(0);
              const pcmBlob = createBlob(inputData);
              sessionPromiseRef.current?.then((session) => {
                session.sendRealtimeInput({ media: pcmBlob });
              });
            };

            source.connect(analyser);
            analyser.connect(scriptProcessor);
            scriptProcessor.connect(inputAudioContextRef.current!.destination);
          },
          onmessage: handleMessage,
          onerror: (e: ErrorEvent) => {
            console.error('Session error:', e);
            setError(`Session error: ${e.message}. Please try again.`);
            closeSession(ConversationStatus.ERROR);
          },
          onclose: () => {
            // Session closed.
          },
        },
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Zephyr' } },
          },
          systemInstruction,
        },
      });
      sessionPromiseRef.current = sessionPromise;

      sessionPromise.catch((err: any) => {
        if (sessionPromiseRef.current === sessionPromise) {
            console.error('Failed to connect to Gemini Live session:', err);
            setError(`Connection failed: ${err.message || 'Please check console for details.'}`);
            closeSession(ConversationStatus.ERROR);
        }
      });

    } catch (err) {
      console.error('Failed to start session:', err);
      setError('Microphone access denied. Please allow microphone access in your browser settings.');
      setStatus(ConversationStatus.ERROR);
    }
  }, [systemInstruction, closeSession]);

  useEffect(() => {
    const analyser = analyserRef.current;
    if (status === ConversationStatus.LISTENING && analyser && onAudioData) {
        const bufferLength = analyser.frequencyBinCount;
        const dataArray = new Uint8Array(bufferLength);
        
        const updateVisualizer = () => {
            if (analyserRef.current) { // Check if still exists
                analyserRef.current.getByteFrequencyData(dataArray);
                onAudioData(dataArray);
                animationFrameId.current = requestAnimationFrame(updateVisualizer);
            }
        };
        updateVisualizer();

    } else {
        if (animationFrameId.current) {
            cancelAnimationFrame(animationFrameId.current);
            animationFrameId.current = null;
        }
    }

    return () => {
        if (animationFrameId.current) {
            cancelAnimationFrame(animationFrameId.current);
            animationFrameId.current = null;
        }
    };
  }, [status, onAudioData]);

  useEffect(() => {
    // This effect ensures that the session is cleaned up when the component unmounts.
    return () => {
      closeSession();
    };
  }, [closeSession]);

  return { status, transcript, error, startSession, closeSession };
};
