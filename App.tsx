
import React, { useState, useRef, useEffect } from 'react';
import Header from './components/Header';
import SignSequence from './components/SignSequence';
import { translateToASLGloss, generateSignVisual, getGeminiClient, createBlob } from './services/geminiService';
import { SignFrame, TranslationResult } from './types';
import { COMMON_SIGNS, FINGERSPELLING_MAP } from './constants';
import { Modality, LiveServerMessage } from '@google/genai';

const App: React.FC = () => {
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [result, setResult] = useState<TranslationResult | null>(null);
  const [history, setHistory] = useState<TranslationResult[]>([]);
  
  const audioContextRef = useRef<AudioContext | null>(null);
  const liveSessionRef = useRef<any>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopListening = async () => {
    setIsListening(false);
    if (liveSessionRef.current) {
      // In a real environment, we'd close the session. 
      // The Gemini SDK's session.close() would go here.
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
    }
    if (audioContextRef.current) {
      await audioContextRef.current.close();
    }
  };

  const startListening = async () => {
    setIsListening(true);
    setInputText('');
    
    try {
      const ai = getGeminiClient();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const inputAudioContext = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 16000 });
      audioContextRef.current = inputAudioContext;

      const sessionPromise = ai.live.connect({
        model: 'gemini-2.5-flash-native-audio-preview-12-2025',
        callbacks: {
          onopen: () => {
            const source = inputAudioContext.createMediaStreamSource(stream);
            const scriptProcessor = inputAudioContext.createScriptProcessor(4096, 1, 1);
            scriptProcessor.onaudioprocess = (audioProcessingEvent) => {
              const inputData = audioProcessingEvent.inputBuffer.getChannelData(0);
              const pcmBlob = createBlob(inputData);
              sessionPromise.then((session) => {
                session.sendRealtimeInput({ media: pcmBlob });
              });
            };
            source.connect(scriptProcessor);
            scriptProcessor.connect(inputAudioContext.destination);
          },
          onmessage: async (message: LiveServerMessage) => {
            if (message.serverContent?.inputTranscription) {
              const text = message.serverContent.inputTranscription.text;
              setInputText(prev => prev + text);
            }
          },
          onerror: (e: any) => {
            console.error('Live Error:', e);
            stopListening();
          },
          onclose: () => {
            setIsListening(false);
          },
        },
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          systemInstruction: 'You are a transcription assistant. Only transcribe what is heard, do not respond with your own words.',
        },
      });

      liveSessionRef.current = sessionPromise;
    } catch (error) {
      console.error("Mic error:", error);
      setIsListening(false);
    }
  };

  const handleTranslate = async () => {
    if (!inputText.trim()) return;
    if (isListening) await stopListening();

    setIsLoading(true);
    try {
      const aslRes = await translateToASLGloss(inputText);
      const gloss = aslRes.gloss;
      const englishTranslation = aslRes.englishTranslation;
      const words = gloss.split(/\s+/);
      
      const sequence: SignFrame[] = [];

      for (const rawWord of words) {
        const word = rawWord.replace(/[^A-Z]/gi, '').toUpperCase();
        if (!word) continue;

        if (COMMON_SIGNS.includes(word) || aslRes.isCommonPhrase) {
           const imageUrl = await generateSignVisual(word);
           if (imageUrl) {
             sequence.push({ type: 'word', content: word, imageUrl });
           } else {
             for (const char of word) {
               sequence.push({ 
                 type: 'letter', 
                 content: char, 
                 imageUrl: FINGERSPELLING_MAP[char] 
               });
             }
           }
        } else {
          for (const char of word) {
            sequence.push({ 
              type: 'letter', 
              content: char, 
              imageUrl: FINGERSPELLING_MAP[char] 
            });
          }
        }
      }

      const newResult: TranslationResult = {
        originalText: inputText,
        englishTranslation: englishTranslation,
        aslGloss: gloss,
        sequence
      };

      setResult(newResult);
      setHistory(prev => [newResult, ...prev].slice(0, 5));
    } catch (error) {
      console.error("Translation error:", error);
      alert("Something went wrong during translation.");
    } finally {
      setIsLoading(false);
    }
  };

  const isDevnagri = (text: string) => /[\u0900-\u097F]/.test(text);

  return (
    <div className="min-h-screen flex flex-col">
      <Header />
      
      <main className="flex-grow max-w-5xl mx-auto w-full px-4 py-8">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          
          <div className="lg:col-span-1 space-y-6">
            <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm relative overflow-hidden">
              {isListening && (
                <div className="absolute top-0 left-0 w-full h-1 bg-indigo-500 animate-pulse"></div>
              )}
              <div className="flex justify-between items-center mb-4">
                <h2 className="text-lg font-bold text-slate-900">Translator</h2>
                <div className="flex gap-2">
                  {isDevnagri(inputText) && (
                    <span className="bg-orange-100 text-orange-700 text-[10px] font-bold px-2 py-1 rounded uppercase">Devnagri</span>
                  )}
                  {isListening && (
                    <span className="bg-red-100 text-red-600 text-[10px] font-bold px-2 py-1 rounded uppercase animate-pulse">Recording</span>
                  )}
                </div>
              </div>
              <div className="space-y-4">
                <div className="relative group">
                  <textarea
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                    placeholder={isListening ? "Listening..." : "Type or speak in English/Devnagri..."}
                    className={`w-full h-32 p-4 rounded-xl border ${isListening ? 'border-indigo-400 bg-indigo-50/30' : 'border-slate-200 bg-slate-50'} focus:ring-2 focus:ring-indigo-500 focus:border-transparent resize-none text-slate-700 font-medium transition-all duration-300`}
                    disabled={isLoading}
                  />
                  <button
                    onClick={isListening ? stopListening : startListening}
                    disabled={isLoading}
                    className={`absolute bottom-3 right-3 w-10 h-10 rounded-full flex items-center justify-center transition-all shadow-md ${isListening ? 'bg-red-500 text-white animate-pulse' : 'bg-white text-slate-400 hover:text-indigo-600 hover:bg-indigo-50'}`}
                  >
                    <i className={`fa-solid ${isListening ? 'fa-microphone-slash' : 'fa-microphone'}`}></i>
                  </button>
                </div>
                
                <button
                  onClick={handleTranslate}
                  disabled={isLoading || !inputText.trim() || isListening}
                  className="w-full bg-indigo-600 text-white py-3 rounded-xl font-bold flex items-center justify-center gap-2 hover:bg-indigo-700 disabled:opacity-50 transition shadow-lg shadow-indigo-100"
                >
                  {isLoading ? (
                    <><i className="fa-solid fa-spinner animate-spin"></i> Processing...</>
                  ) : (
                    <><i className="fa-solid fa-hands-asl-interpreting"></i> Translate to Sign</>
                  )}
                </button>
              </div>
            </div>

            <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
              <h2 className="text-sm font-bold text-slate-400 uppercase tracking-wider mb-4">Quick Phrases</h2>
              <div className="flex flex-wrap gap-2">
                {["नमस्ते", "धन्यवाद", "कैसे हो?", "I love sign language", "Gesture Talk is cool"].map((phrase, i) => (
                  <button
                    key={i}
                    onClick={() => { setInputText(phrase); }}
                    className="text-xs font-semibold bg-slate-100 text-slate-600 px-3 py-2 rounded-lg hover:bg-indigo-50 hover:text-indigo-600 transition"
                  >
                    {phrase}
                  </button>
                ))}
              </div>
            </div>

            {history.length > 0 && (
              <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
                <h2 className="text-sm font-bold text-slate-400 uppercase tracking-wider mb-4">Recent</h2>
                <div className="space-y-3">
                  {history.map((item, idx) => (
                    <button
                      key={idx}
                      onClick={() => setResult(item)}
                      className="w-full text-left p-3 rounded-xl hover:bg-slate-50 border border-transparent hover:border-slate-100 transition"
                    >
                      <p className="text-sm font-bold text-slate-800 truncate">{item.originalText}</p>
                      <p className="text-xs text-slate-500 font-medium truncate italic">{item.aslGloss}</p>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="lg:col-span-2 space-y-6">
            {result && result.originalText !== result.englishTranslation && (
              <div className="bg-indigo-600 text-white p-4 rounded-2xl shadow-md flex items-center justify-between animate-in slide-in-from-top-4 duration-500">
                <div className="flex items-center gap-3">
                  <div className="bg-white/20 p-2 rounded-lg">
                    <i className="fa-solid fa-language"></i>
                  </div>
                  <div className="flex-1">
                    <p className="text-xs font-bold text-indigo-100 uppercase">Detection & Translation</p>
                    <p className="font-semibold text-sm">"{result.englishTranslation}"</p>
                  </div>
                </div>
                <div className="flex-shrink-0 flex items-center gap-2 text-indigo-200">
                  <i className="fa-solid fa-chevron-right text-xs"></i>
                  <i className="fa-solid fa-hands-asl-interpreting"></i>
                </div>
              </div>
            )}

            <div className="bg-white p-1 rounded-3xl border border-slate-200 shadow-xl overflow-hidden">
               <div className="bg-indigo-50/50 px-6 py-4 flex items-center justify-between border-b border-slate-100">
                  <div className="flex items-center gap-3">
                    <span className="bg-indigo-600 text-white text-[10px] font-black px-2 py-0.5 rounded-md uppercase">Live View</span>
                    <h2 className="font-bold text-slate-800">ASL Visualizer</h2>
                  </div>
                  {result && (
                    <div className="flex items-center gap-2 text-indigo-600 font-bold text-sm">
                       <i className="fa-solid fa-spell-check"></i>
                       {result.aslGloss}
                    </div>
                  )}
               </div>
               
               <div className="p-6">
                 <SignSequence 
                   sequence={result?.sequence || []} 
                   isLoading={isLoading} 
                 />
               </div>
            </div>

            <div className="bg-amber-50 border border-amber-200 p-4 rounded-2xl flex gap-4">
               <div className="bg-amber-100 text-amber-600 w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0">
                  <i className="fa-solid fa-microphone-lines"></i>
               </div>
               <div>
                 <h4 className="font-bold text-amber-900 text-sm">Voice Powered by Gemini Live</h4>
                 <p className="text-amber-800/80 text-xs mt-1 leading-relaxed">
                   Use the microphone for real-time transcription of both English and Devnagri. Gemini's multi-modal intelligence handles the nuances of spoken language before conversion to sign.
                 </p>
               </div>
            </div>
          </div>

        </div>
      </main>

      <footer className="bg-white border-t border-slate-200 py-8">
        <div className="max-w-5xl mx-auto px-4 text-center">
          <p className="text-sm text-slate-500 font-medium">Powered by Gemini AI Live & Multi-modal Translation</p>
        </div>
      </footer>
    </div>
  );
};

export default App;
