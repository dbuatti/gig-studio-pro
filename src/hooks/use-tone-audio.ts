"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import * as Tone from 'tone';
import { showSuccess, showError } from '@/utils/toast';

export interface AudioEngineControls {
  isPlaying: boolean;
  progress: number;
  duration: number;
  pitch: number;
  tempo: number;
  volume: number;
  fineTune: number;
  analyzer: Tone.Analyser | null;
  currentBuffer: AudioBuffer | null;
  currentUrl: string;
  isLoadingAudio: boolean;
  
  setPitch: (p: number) => void;
  setTempo: (t: number) => void;
  setVolume: (v: number) => void;
  setFineTune: (f: number) => void;
  setProgress: (p: number) => void;
  setCompressorThreshold: (t: number) => void;
  setCompressorRatio: (r: number) => void;
  
  loadAudioBuffer: (buffer: AudioBuffer, initialPitch?: number) => void;
  loadFromUrl: (url: string, initialPitch?: number, force?: boolean) => Promise<void>;
  togglePlayback: () => Promise<void>;
  stopPlayback: () => void;
  resetEngine: () => void;
}

export function useToneAudio(suppressToasts: boolean = false, onEnded?: () => void): AudioEngineControls {
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [pitch, setPitchState] = useState(0);
  const [fineTune, setFineTuneState] = useState(0);
  const [tempo, setTempoState] = useState(1);
  const [volume, setVolumeState] = useState(-6); 
  const [currentUrl, setCurrentUrlState] = useState<string>("");
  const [isLoadingAudio, setIsLoadingAudioState] = useState(false);
  const [compressorThreshold, setCompressorThresholdState] = useState(-24);
  const [compressorRatio, setCompressorRatioState] = useState(4);

  const currentUrlRef = useRef<string>("");
  const isLoadingAudioRef = useRef<boolean>(false);
  const playerRef = useRef<Tone.GrainPlayer | null>(null);
  const analyzerRef = useRef<Tone.Analyser | null>(null);
  const [analyzer, setAnalyzer] = useState<Tone.Analyser | null>(null);
  const currentBufferRef = useRef<AudioBuffer | null>(null);
  const requestRef = useRef<number>();
  const compressorRef = useRef<Tone.Compressor | null>(null);
  const onEndedRef = useRef<(() => void) | undefined>(onEnded);
  const deviceErroredRef = useRef(false);

  const playbackStartTimeRef = useRef<number>(0);
  const playbackOffsetRef = useRef<number>(0);
  const loadVersionRef = useRef(0);
  // Guards against firing onEnded twice (rAF + interval can both observe the end).
  const endedHandledRef = useRef(false);

  // Sync onEnded callback to ref to avoid stale closure issues
  useEffect(() => {
    onEndedRef.current = onEnded;
  }, [onEnded]);

  const initEngine = useCallback(async () => {
    if (!analyzerRef.current) {
      analyzerRef.current = new Tone.Analyser("fft", 256);
      setAnalyzer(analyzerRef.current);
    }
    if (!compressorRef.current) {
      compressorRef.current = new Tone.Compressor({
        threshold: compressorThreshold,
        ratio: compressorRatio,
        attack: 0.003,
        release: 0.25
      }).toDestination();
    }
    return true;
  }, [compressorThreshold, compressorRatio]);

  const recreateContext = useCallback(() => {
    analyzerRef.current?.dispose();
    analyzerRef.current = null;
    setAnalyzer(null);
    compressorRef.current?.dispose();
    compressorRef.current = null;
    playerRef.current?.dispose();
    playerRef.current = null;
    currentBufferRef.current = null;
    Tone.setContext(new (Tone.Context)());
  }, []);

  const ensureAudioContext = useCallback(async () => {
    if (deviceErroredRef.current) {
      recreateContext();
      deviceErroredRef.current = false;
    }
    if (Tone.getContext().state !== 'running') {
      await Tone.start();
    }
    // health check: try a silent oscillator to verify the context actually works
    try {
      const ctx = Tone.getContext().rawContext;
      const osc = ctx.createOscillator();
      osc.start(0);
      osc.stop(0.001);
      osc.disconnect();
    } catch {
      recreateContext();
      await Tone.start();
    }
  }, [recreateContext]);

  const loadAudioBuffer = useCallback((audioBuffer: AudioBuffer, initialPitch: number = 0) => {
    if (playerRef.current) {
      playerRef.current.stop();
      playerRef.current.dispose();
      playerRef.current = null;
    }
    
    currentBufferRef.current = audioBuffer;
    initEngine();

    playerRef.current = new Tone.GrainPlayer(audioBuffer);
    playerRef.current.connect(analyzerRef.current!); 
    playerRef.current.connect(compressorRef.current!);
    playerRef.current.grainSize = 0.18;
    playerRef.current.overlap = 0.1;
    
    // The previous player was disposed, so playback state must restart from the top
    setIsPlaying(false);
    setProgress(0);
    playbackOffsetRef.current = 0;
    endedHandledRef.current = false;
    setDuration(audioBuffer.duration);
    setPitchState(initialPitch);
    setTempoState(1);
    setFineTuneState(0);
    
    playerRef.current.detune = (initialPitch * 100);
    playerRef.current.playbackRate = 1;
    playerRef.current.volume.value = volume;
    
    isLoadingAudioRef.current = false;
    setIsLoadingAudioState(false);
    
    if (!suppressToasts) {
      showSuccess("Audio Loaded");
    }
  }, [volume, suppressToasts, initEngine]);

  const loadFromUrl = useCallback(async (url: string, initialPitch: number = 0, force: boolean = false) => {
    if (!url) return;
    if (!force && (isLoadingAudioRef.current || (url === currentUrlRef.current && currentBufferRef.current))) {
      if (playerRef.current) {
        playerRef.current.detune = (initialPitch * 100) + fineTune;
        setPitchState(initialPitch);
      }
      return;
    }

    const version = ++loadVersionRef.current;
    currentUrlRef.current = url;
    setCurrentUrlState(url);
    isLoadingAudioRef.current = true;
    setIsLoadingAudioState(true);
    
    try {
      initEngine();
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Fetch error: ${response.status}`);
      const arrayBuffer = await response.arrayBuffer();
      const audioBuffer = await Tone.getContext().decodeAudioData(arrayBuffer);
      if (version !== loadVersionRef.current) return;
      loadAudioBuffer(audioBuffer, initialPitch);
    } catch (err) {
      if (version !== loadVersionRef.current) return;
      console.error("[AudioEngine] Error loadFromUrl:", err);
      const isStaleUrl = url.includes('supabase.co/storage');
      showError(isStaleUrl ? "Audio file not found — needs re-extraction. Go to Visual tab and click RE-EXTRACT." : "Audio load failed.");
      currentUrlRef.current = "";
      setCurrentUrlState("");
      isLoadingAudioRef.current = false;
      setIsLoadingAudioState(false);
    } 
  }, [loadAudioBuffer, fineTune, initEngine]);

  const resetEngine = useCallback(() => {
    if (playerRef.current) {
      playerRef.current.stop();
      playerRef.current.dispose();
      playerRef.current = null;
    }
    if (requestRef.current) {
      cancelAnimationFrame(requestRef.current);
    }
    setIsPlaying(false);
    setProgress(0);
    setDuration(0);
    playbackOffsetRef.current = 0;
    currentBufferRef.current = null;
    currentUrlRef.current = "";
    setCurrentUrlState("");
    isLoadingAudioRef.current = false;
    setIsLoadingAudioState(false);
  }, []);

  useEffect(() => {
    const ctx = Tone.getContext().rawContext;
    const handler = () => {
      if (ctx.state === 'closed') {
        deviceErroredRef.current = true;
      }
    };
    ctx.addEventListener('statechange', handler);

    // detect audio output device changes (HDMI plug/unplug)
    let deviceChangeHandler: (() => void) | null = null;
    if (navigator.mediaDevices?.addEventListener) {
      deviceChangeHandler = () => {
        deviceErroredRef.current = true;
        if (playerRef.current) {
          try { playerRef.current.stop(); } catch { /* player already stopped */ }
        }
        setIsPlaying(false);
        setProgress(0);
        playbackOffsetRef.current = 0;
      };
      navigator.mediaDevices.addEventListener('devicechange', deviceChangeHandler);
    }

    return () => {
      ctx.removeEventListener('statechange', handler);
      if (deviceChangeHandler && navigator.mediaDevices?.removeEventListener) {
        navigator.mediaDevices.removeEventListener('devicechange', deviceChangeHandler);
      }
    };
  }, []);

  useEffect(() => {
    return () => {
      resetEngine();
      analyzerRef.current?.dispose();
      compressorRef.current?.dispose();
    };
  }, [resetEngine]);

  useEffect(() => {
    if (playerRef.current) {
      playerRef.current.volume.value = volume;
    }
  }, [volume]);

  useEffect(() => {
    if (compressorRef.current) {
      compressorRef.current.threshold.value = compressorThreshold;
      compressorRef.current.ratio.value = compressorRatio;
    }
  }, [compressorThreshold, compressorRatio]);

  const stopPlayback = useCallback(() => {
    if (playerRef.current) {
      playerRef.current.stop();
      setIsPlaying(false);
      setProgress(0);
      playbackOffsetRef.current = 0;
    }
  }, []);

  const tickProgress = useCallback(() => {
    if (!playerRef.current || duration <= 0) return;
    const elapsed = (Tone.now() - playbackStartTimeRef.current) * tempo;
    const currentSeconds = playbackOffsetRef.current + elapsed;

    if (currentSeconds >= duration) {
      if (endedHandledRef.current) return;
      endedHandledRef.current = true;
      stopPlayback();
      if (onEndedRef.current) {
        onEndedRef.current();
      }
      return;
    }

    setProgress((currentSeconds / duration) * 100);
  }, [duration, tempo, stopPlayback]);

  // Progress clock + end-of-track detection.
  // requestAnimationFrame keeps the bar smooth for the active tab; the interval
  // keeps the clock (and auto-advance to the next track) alive when the tab is
  // hidden, because rAF is suspended in background tabs.
  useEffect(() => {
    if (!isPlaying) return;
    let rafId: number;
    const loop = () => {
      tickProgress();
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
    const intervalId = window.setInterval(tickProgress, 500);
    return () => {
      cancelAnimationFrame(rafId);
      window.clearInterval(intervalId);
    };
  }, [isPlaying, tickProgress]);

  const togglePlayback = useCallback(async () => {
    await ensureAudioContext();
    await initEngine();
    if (!playerRef.current && currentUrlRef.current && !isLoadingAudioRef.current) {
      await loadFromUrl(currentUrlRef.current, pitch, true);
    }
    if (!playerRef.current) return;

    if (isPlaying) {
      playerRef.current.stop();
      const elapsed = (Tone.now() - playbackStartTimeRef.current) * tempo;
      playbackOffsetRef.current += elapsed;
      setIsPlaying(false);
    } else {
      try {
        const startTime = (progress / 100) * duration;
        playbackOffsetRef.current = startTime;
        playbackStartTimeRef.current = Tone.now();
        endedHandledRef.current = false;
        playerRef.current.start(0, startTime);
        setIsPlaying(true);
      } catch {
        stopPlayback();
        deviceErroredRef.current = true;
      }
    }
  }, [isPlaying, progress, duration, tempo, ensureAudioContext, initEngine, loadFromUrl, pitch, stopPlayback]);

  const setPitch = useCallback((p: number) => {
    setPitchState(p);
    if (playerRef.current) {
      playerRef.current.detune = (p * 100) + fineTune;
    }
  }, [fineTune]);

  const setTempo = useCallback((t: number) => {
    if (isPlaying) {
      // Bank the time played at the old rate so the progress clock doesn't jump
      const now = Tone.now();
      playbackOffsetRef.current += (now - playbackStartTimeRef.current) * tempo;
      playbackStartTimeRef.current = now;
    }
    setTempoState(t);
    if (playerRef.current) {
      playerRef.current.playbackRate = t;
    }
  }, [isPlaying, tempo]);

  const setVolume = useCallback((v: number) => {
    setVolumeState(v);
    if (playerRef.current) {
      playerRef.current.volume.value = v;
    }
  }, []);

  const setFineTune = useCallback((f: number) => {
    setFineTuneState(f);
    if (playerRef.current) {
      playerRef.current.detune = (pitch * 100) + f;
    }
  }, [pitch]);

  const setProgressHandler = useCallback((p: number) => {
    setProgress(p);
    if (playerRef.current && duration > 0) {
      const offset = (p / 100) * duration;
      playbackOffsetRef.current = offset;
      endedHandledRef.current = false;
      if (isPlaying) {
        playerRef.current.stop();
        playbackStartTimeRef.current = Tone.now();
        try {
          playerRef.current.start(0, offset);
        } catch {
          stopPlayback();
          deviceErroredRef.current = true;
        }
      }
    }
  }, [duration, isPlaying, stopPlayback]);

  const setCompressorThreshold = useCallback((t: number) => setCompressorThresholdState(t), []);
  const setCompressorRatio = useCallback((r: number) => setCompressorRatioState(r), []);

  return {
    isPlaying, progress, duration, pitch, tempo, volume, fineTune,
    analyzer, currentBuffer: currentBufferRef.current,
    currentUrl, isLoadingAudio, setPitch, setTempo, setVolume, setFineTune,
    setProgress: setProgressHandler, setCompressorThreshold, setCompressorRatio,
    loadAudioBuffer, loadFromUrl, togglePlayback, stopPlayback, resetEngine,
  };
}