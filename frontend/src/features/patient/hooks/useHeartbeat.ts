import { useEffect, useRef } from "react";

const MIN_BPM = 30;
const MAX_BPM = 240;

type AudioContextConstructor = typeof AudioContext;

function resolveAudioContext(): AudioContextConstructor | undefined {
  if (typeof window === "undefined") return undefined;
  const globalWindow = window as typeof window & { webkitAudioContext?: AudioContextConstructor };
  return globalWindow.AudioContext ?? globalWindow.webkitAudioContext;
}

class HeartbeatPlayer {
  private ctx: AudioContext;
  private master: GainNode;
  private noiseBuf: AudioBuffer;
  private bpm: number;
  private running: boolean;
  private nextBeatTime: number;
  private timer: number | null;

  constructor({ bpm, volume }: { bpm: number; volume: number }) {
    const AudioContextImpl = resolveAudioContext();
    if (!AudioContextImpl) {
      throw new Error("Web Audio API is not supported in this browser");
    }

    this.ctx = new AudioContextImpl();
    this.master = this.ctx.createGain();
    this.master.gain.value = volume;
    this.master.connect(this.ctx.destination);

    this.bpm = bpm;
    this.running = false;
    this.nextBeatTime = 0;
    this.timer = null;

    const sampleRate = this.ctx.sampleRate;
    this.noiseBuf = this.ctx.createBuffer(1, sampleRate, sampleRate);
    const channel = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < sampleRate; i += 1) {
      channel[i] = Math.random() * 2 - 1;
    }
  }

  setBpm(bpm: number) {
    const clamped = Math.max(MIN_BPM, Math.min(MAX_BPM, Math.floor(bpm)));
    this.bpm = Number.isFinite(clamped) ? clamped : MIN_BPM;
  }

  setVolume(volume: number) {
    const normalized = Math.max(0, Math.min(1, volume));
    this.master.gain.value = normalized;
  }

  async start() {
    if (this.running) return;
    if (this.ctx.state === "suspended") {
      try {
        await this.ctx.resume();
      } catch (error) {
        console.error("Failed to resume audio context", error);
        return;
      }
    }

    this.running = true;
    const lookAheadMs = 100;
    const scheduleHorizon = 0.5;
    this.nextBeatTime = this.ctx.currentTime + 0.1;

    const tick = () => {
      if (!this.running) return;
      const now = this.ctx.currentTime;
      while (this.nextBeatTime < now + scheduleHorizon) {
        this.scheduleBeatCycle(this.nextBeatTime);
        this.nextBeatTime += 60 / this.bpm;
      }
      this.timer = window.setTimeout(tick, lookAheadMs);
    };

    tick();
  }

  stop() {
    this.running = false;
    if (this.timer) {
      window.clearTimeout(this.timer);
      this.timer = null;
    }
  }

  dispose() {
    this.stop();
    if (this.ctx.state !== "closed") {
      this.ctx.close().catch((error) => {
        console.warn("Failed to close audio context", error);
      });
    }
  }

  private scheduleBeatCycle(time: number) {
    const cycleDuration = 60 / this.bpm;
    const spacing = Math.max(0.25, Math.min(0.35, 0.35 - 0.00125 * (this.bpm - 60)));
    const s1Time = time;
    const s2Time = time + cycleDuration * spacing;

    this.scheduleThump(s1Time, { freq: 70, decay: 0.09, gain: 0.85, lpHz: 650 });
    this.scheduleNoise(s1Time, { center: 180, q: 6, decay: 0.05, gain: 0.25 });

    this.scheduleThump(s2Time, { freq: 110, decay: 0.06, gain: 0.65, lpHz: 800 });
    this.scheduleNoise(s2Time, { center: 260, q: 7, decay: 0.04, gain: 0.22 });
  }

  private scheduleThump(time: number, { freq, decay, gain, lpHz }: { freq: number; decay: number; gain: number; lpHz: number }) {
    const osc = this.ctx.createOscillator();
    osc.type = "sine";

    const lowpass = this.ctx.createBiquadFilter();
    lowpass.type = "lowpass";
    lowpass.frequency.value = lpHz;

    const envelope = this.ctx.createGain();
    envelope.gain.setValueAtTime(1e-4, time);
    envelope.gain.exponentialRampToValueAtTime(gain, time + 0.004);
    envelope.gain.exponentialRampToValueAtTime(1e-4, time + decay);

    osc.frequency.setValueAtTime(freq, time);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.6, time + decay);

    osc.connect(lowpass);
    lowpass.connect(envelope);
    envelope.connect(this.master);

    osc.start(time);
    osc.stop(time + decay + 0.02);
  }

  private scheduleNoise(time: number, { center, q, decay, gain }: { center: number; q: number; decay: number; gain: number }) {
    const source = this.ctx.createBufferSource();
    source.buffer = this.noiseBuf;

    const bandpass = this.ctx.createBiquadFilter();
    bandpass.type = "bandpass";
    bandpass.frequency.value = center;
    bandpass.Q.value = q;

    const envelope = this.ctx.createGain();
    envelope.gain.setValueAtTime(1e-4, time);
    envelope.gain.exponentialRampToValueAtTime(gain, time + 0.005);
    envelope.gain.exponentialRampToValueAtTime(1e-4, time + decay);

    source.connect(bandpass);
    bandpass.connect(envelope);
    envelope.connect(this.master);

    const offset = Math.random() * 0.8;
    source.start(time, offset);
    source.stop(time + decay + 0.02);
  }
}

interface UseHeartbeatParams {
  bpm: number;
  enabled: boolean;
  volume: number;
  onError?: (error: Error) => void;
}

export function useHeartbeat({ bpm, enabled, volume, onError }: UseHeartbeatParams) {
  const playerRef = useRef<HeartbeatPlayer | null>(null);
  const lastErrorRef = useRef<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!enabled) {
      playerRef.current?.stop();
      lastErrorRef.current = null;
      return;
    }

    if (!playerRef.current) {
      try {
        playerRef.current = new HeartbeatPlayer({ bpm, volume });
      } catch (error) {
        console.error("Failed to create heartbeat player", error);
        playerRef.current = null;
        if (error instanceof Error) {
          const message = error.message;
          if (lastErrorRef.current !== message) {
            lastErrorRef.current = message;
            onError?.(error);
          }
        }
        return;
      }
    }

    const player = playerRef.current;
    player.setBpm(bpm);
    player.setVolume(volume);

    let cancelled = false;
    player
      .start()
      .catch((error) => {
        if (cancelled) return;
        console.error("Failed to start heartbeat playback", error);
        if (error instanceof Error) {
          const message = error.message;
          if (lastErrorRef.current !== message) {
            lastErrorRef.current = message;
            onError?.(error);
          }
        }
      });

    return () => {
      cancelled = true;
      player.stop();
    };
  }, [bpm, enabled, volume, onError]);

  useEffect(() => () => {
    if (playerRef.current) {
      playerRef.current.dispose();
      playerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    playerRef.current?.setBpm(bpm);
  }, [bpm, enabled]);

  useEffect(() => {
    playerRef.current?.setVolume(volume);
  }, [volume]);
}

export function useHeartbeatAvailability() {
  return Boolean(resolveAudioContext());
}

