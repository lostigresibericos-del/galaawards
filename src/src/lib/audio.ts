// Broadcast-grade Web Audio API Gala Synthesizer + Auditorium PA Narrator Engine
// Supports independent Music, SFX, and Narrator buses, live PA hall acoustics,
// smooth music ducking, decoded buffer preloading, and race-free sequential speech.

export interface AudioMixerSettings {
  narratorEnabled: boolean;
  narratorVolume: number; // 0..1
  musicVolume: number; // 0..1
  sfxVolume: number; // 0..1
  narratorSpeed: number; // 0.8..1.25
  paEffectEnabled: boolean;
  reverbLevel: number; // 0..1
}

export interface SpeechSequenceStep {
  url: string;
  pauseAfterMs?: number;
  onStart?: () => void;
  onEnd?: () => void;
}

class GalaAudioEngine {
  private ctx: AudioContext | null = null;
  private loopTimer: number | null = null;
  private activeNodes: AudioNode[] = [];

  // Master buses
  private musicBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private narratorInput: GainNode | null = null;
  private narratorMaster: GainNode | null = null;

  // PA / Auditorium Megafonía chain nodes
  private hpFilter: BiquadFilterNode | null = null;
  private warmthEq: BiquadFilterNode | null = null;
  private presenceEq: BiquadFilterNode | null = null;
  private airFilter: BiquadFilterNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private dryGain: GainNode | null = null;
  private wetDelay: DelayNode | null = null;
  private convolver: ConvolverNode | null = null;
  private wetTone: BiquadFilterNode | null = null;
  private wetGain: GainNode | null = null;

  // Flags & volumes
  private musicEnabled = true;
  private sfxEnabled = true;
  private isDucking = false;
  private settings: AudioMixerSettings = {
    narratorEnabled: true,
    narratorVolume: 0.92,
    musicVolume: 0.65,
    sfxVolume: 0.8,
    narratorSpeed: 1.0,
    paEffectEnabled: true,
    reverbLevel: 0.28,
  };

  // Speech state & buffer cache
  private bufferCache = new Map<string, AudioBuffer>();
  private currentSpeechSource: AudioBufferSourceNode | null = null;
  private speechToken = 0;
  private pausedSpeech = false;
  private speakingListeners = new Set<(speaking: boolean) => void>();
  private unlockListeners = new Set<(locked: boolean) => void>();

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.setupGraph(this.ctx);
      this.ctx.onstatechange = () => {
        this.notifyUnlockListeners();
      };
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().then(() => this.notifyUnlockListeners());
    }
    return this.ctx;
  }

  private buildAuditoriumImpulse(ctx: AudioContext, durationSec = 1.35): AudioBuffer {
    const rate = ctx.sampleRate;
    const length = Math.floor(rate * durationSec);
    const impulse = ctx.createBuffer(2, length, rate);

    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        // Smooth early room reflections + warm velvet auditorium tail
        const earlyTap =
          i === Math.floor(rate * 0.017) || i === Math.floor(rate * 0.031) ? 0.35 : 0;
        const decay = Math.pow(1 - t, 2.75);
        const white = Math.random() * 2 - 1;
        // One-pole low-pass inside impulse so hall reverb sounds warm, never metallic
        lp = lp * 0.72 + white * 0.28;
        data[i] = (lp * 0.65 + earlyTap * (ch === 0 ? 1 : -0.85)) * decay;
      }
    }
    return impulse;
  }

  private setupGraph(ctx: AudioContext): void {
    // 1. Music & SFX Buses
    this.musicBus = ctx.createGain();
    this.sfxBus = ctx.createGain();
    this.musicBus.connect(ctx.destination);
    this.sfxBus.connect(ctx.destination);

    // 2. Narrator Auditorium PA Chain
    this.narratorInput = ctx.createGain();
    this.hpFilter = ctx.createBiquadFilter();
    this.hpFilter.type = 'highpass';
    this.hpFilter.frequency.value = 82;

    this.warmthEq = ctx.createBiquadFilter();
    this.warmthEq.type = 'lowshelf';
    this.warmthEq.frequency.value = 210;
    this.warmthEq.gain.value = 2.5;

    this.presenceEq = ctx.createBiquadFilter();
    this.presenceEq.type = 'peaking';
    this.presenceEq.frequency.value = 2650;
    this.presenceEq.Q.value = 1.1;
    this.presenceEq.gain.value = 2.8;

    this.airFilter = ctx.createBiquadFilter();
    this.airFilter.type = 'lowpass';
    this.airFilter.frequency.value = 9200;

    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -19;
    this.compressor.knee.value = 12;
    this.compressor.ratio.value = 3.2;
    this.compressor.attack.value = 0.008;
    this.compressor.release.value = 0.18;

    this.dryGain = ctx.createGain();
    this.wetDelay = ctx.createDelay(0.2);
    this.wetDelay.delayTime.value = 0.018; // Subtle auditorium speaker distance pre-delay
    this.convolver = ctx.createConvolver();
    this.convolver.buffer = this.buildAuditoriumImpulse(ctx, 1.35);

    this.wetTone = ctx.createBiquadFilter();
    this.wetTone.type = 'lowpass';
    this.wetTone.frequency.value = 3800;

    this.wetGain = ctx.createGain();
    this.narratorMaster = ctx.createGain();

    // Wire chain: input -> EQ -> compressor -> split (dry + wet PA hall) -> master -> speakers
    this.narratorInput.connect(this.hpFilter);
    this.hpFilter.connect(this.warmthEq);
    this.warmthEq.connect(this.presenceEq);
    this.presenceEq.connect(this.airFilter);
    this.airFilter.connect(this.compressor);

    this.compressor.connect(this.dryGain);
    this.dryGain.connect(this.narratorMaster);

    this.compressor.connect(this.wetDelay);
    this.wetDelay.connect(this.convolver);
    this.convolver.connect(this.wetTone);
    this.wetTone.connect(this.wetGain);
    this.wetGain.connect(this.narratorMaster);

    this.narratorMaster.connect(ctx.destination);

    this.applyMixerGains(true);
  }

  private applyMixerGains(immediate = false): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const tc = immediate ? 0.01 : 0.14;

    if (this.musicBus) {
      const targetMusic = this.musicEnabled
        ? this.settings.musicVolume * (this.isDucking ? 0.22 : 1.0)
        : 0;
      const musicTc = this.isDucking ? 0.16 : 0.45;
      this.musicBus.gain.setTargetAtTime(Math.max(0, targetMusic), now, immediate ? 0.01 : musicTc);
    }

    if (this.sfxBus) {
      const targetSfx = this.sfxEnabled ? this.settings.sfxVolume : 0;
      this.sfxBus.gain.setTargetAtTime(Math.max(0, targetSfx), now, tc);
    }

    if (this.narratorMaster) {
      const targetNar = this.settings.narratorEnabled ? this.settings.narratorVolume : 0;
      this.narratorMaster.gain.setTargetAtTime(Math.max(0, targetNar), now, tc);
    }

    if (this.warmthEq && this.presenceEq && this.airFilter && this.dryGain && this.wetGain) {
      if (this.settings.paEffectEnabled) {
        this.warmthEq.gain.setTargetAtTime(2.6, now, tc);
        this.presenceEq.gain.setTargetAtTime(3.0, now, tc);
        this.airFilter.frequency.setTargetAtTime(9200, now, tc);
        const wet = Math.min(Math.max(this.settings.reverbLevel, 0), 1) * 0.55;
        this.dryGain.gain.setTargetAtTime(0.92, now, tc);
        this.wetGain.gain.setTargetAtTime(wet, now, tc);
      } else {
        // Clean studio bypass
        this.warmthEq.gain.setTargetAtTime(0, now, tc);
        this.presenceEq.gain.setTargetAtTime(0, now, tc);
        this.airFilter.frequency.setTargetAtTime(17500, now, tc);
        this.dryGain.gain.setTargetAtTime(1.0, now, tc);
        this.wetGain.gain.setTargetAtTime(0, now, tc);
      }
    }

    if (this.currentSpeechSource) {
      try {
        this.currentSpeechSource.playbackRate.setTargetAtTime(
          Math.min(Math.max(this.settings.narratorSpeed, 0.8), 1.25),
          now,
          0.06
        );
      } catch {
        // ignore stopped source
      }
    }
  }

  public updateMixerSettings(partial: Partial<AudioMixerSettings>): void {
    this.settings = { ...this.settings, ...partial };
    this.applyMixerGains(false);
  }

  public getMixerSettings(): AudioMixerSettings {
    return { ...this.settings };
  }

  public async unlockAudio(): Promise<boolean> {
    const ctx = this.ensureContext();
    if (!ctx) return false;
    try {
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      this.notifyUnlockListeners();
      return ctx.state === 'running';
    } catch {
      this.notifyUnlockListeners();
      return false;
    }
  }

  public isAudioLocked(): boolean {
    return Boolean(this.ctx && this.ctx.state === 'suspended' && !this.pausedSpeech);
  }

  public onUnlockChange(cb: (locked: boolean) => void): () => void {
    this.unlockListeners.add(cb);
    return () => {
      this.unlockListeners.delete(cb);
    };
  }

  private notifyUnlockListeners(): void {
    const locked = this.isAudioLocked();
    this.unlockListeners.forEach((cb) => cb(locked));
  }

  public onSpeakingChange(cb: (speaking: boolean) => void): () => void {
    this.speakingListeners.add(cb);
    return () => {
      this.speakingListeners.delete(cb);
    };
  }

  private setNarratorSpeaking(speaking: boolean): void {
    this.isDucking = speaking;
    this.applyMixerGains(false);
    this.speakingListeners.forEach((cb) => cb(speaking));
  }

  public setPaused(paused: boolean): void {
    this.pausedSpeech = paused;
    const ctx = this.ctx;
    if (!ctx) return;
    if (paused && ctx.state === 'running') {
      void ctx.suspend().then(() => this.notifyUnlockListeners());
    } else if (!paused && ctx.state === 'suspended') {
      void ctx.resume().then(() => this.notifyUnlockListeners());
    }
  }

  public setMusicEnabled(enabled: boolean): void {
    this.musicEnabled = enabled;
    if (!enabled) {
      this.stopMusic();
    }
    this.applyMixerGains(false);
  }

  public setSfxEnabled(enabled: boolean): void {
    this.sfxEnabled = enabled;
    this.applyMixerGains(false);
  }

  public async preloadSpeechUrls(urls: string[]): Promise<void> {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const unique = Array.from(new Set(urls.filter(Boolean)));
    for (const url of unique) {
      if (!this.bufferCache.has(url)) {
        try {
          await this.fetchAndDecodeAudio(url, ctx);
        } catch {
          // Non-fatal preload miss
        }
      }
    }
  }

  private async fetchAndDecodeAudio(url: string, ctx: AudioContext): Promise<AudioBuffer> {
    const cached = this.bufferCache.get(url);
    if (cached) return cached;

    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) {
      throw new Error(`No se pudo cargar audio (${res.status})`);
    }
    const arrBuf = await res.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arrBuf.slice(0));
    this.bufferCache.set(url, decoded);
    return decoded;
  }

  public stopSpeech(): void {
    this.speechToken++;
    if (this.currentSpeechSource) {
      try {
        this.currentSpeechSource.onended = null;
        this.currentSpeechSource.stop();
        this.currentSpeechSource.disconnect();
      } catch {
        // already stopped
      }
      this.currentSpeechSource = null;
    }
    this.setNarratorSpeaking(false);
  }

  public async playSpeechUrl(url: string): Promise<boolean> {
    if (!url || !this.settings.narratorEnabled) return false;
    const ctx = this.ensureContext();
    if (!ctx || !this.narratorInput) return false;

    const myToken = ++this.speechToken;
    if (this.currentSpeechSource) {
      try {
        this.currentSpeechSource.onended = null;
        this.currentSpeechSource.stop();
        this.currentSpeechSource.disconnect();
      } catch {
        // ignore
      }
      this.currentSpeechSource = null;
    }

    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // still notify lock listeners
      }
      this.notifyUnlockListeners();
    }

    try {
      const buffer = await this.fetchAndDecodeAudio(url, ctx);
      if (myToken !== this.speechToken || !this.settings.narratorEnabled) {
        return false;
      }

      // Wait briefly if paused
      while (this.pausedSpeech && myToken === this.speechToken) {
        await new Promise((r) => window.setTimeout(r, 120));
      }
      if (myToken !== this.speechToken) return false;

      this.setNarratorSpeaking(true);

      return await new Promise<boolean>((resolve) => {
        if (!this.ctx || !this.narratorInput || myToken !== this.speechToken) {
          resolve(false);
          return;
        }
        const source = this.ctx.createBufferSource();
        source.buffer = buffer;
        source.playbackRate.value = Math.min(Math.max(this.settings.narratorSpeed, 0.8), 1.25);
        source.connect(this.narratorInput);
        this.currentSpeechSource = source;

        source.onended = () => {
          if (this.currentSpeechSource === source) {
            this.currentSpeechSource = null;
          }
          if (myToken === this.speechToken) {
            this.setNarratorSpeaking(false);
            resolve(true);
          } else {
            resolve(false);
          }
        };

        try {
          source.start(0);
        } catch {
          this.currentSpeechSource = null;
          this.setNarratorSpeaking(false);
          resolve(false);
        }
      });
    } catch (err) {
      console.warn('Speech playback failed:', err);
      if (myToken === this.speechToken) {
        this.setNarratorSpeaking(false);
      }
      return false;
    }
  }

  public async playSpeechSequence(steps: SpeechSequenceStep[]): Promise<boolean> {
    if (!this.settings.narratorEnabled || steps.length === 0) return false;
    this.stopSpeech();
    const seqToken = this.speechToken;

    // Warm buffer cache asynchronously in parallel for seamless transitions
    void this.preloadSpeechUrls(steps.map((s) => s.url));

    for (let i = 0; i < steps.length; i++) {
      if (seqToken !== this.speechToken || !this.settings.narratorEnabled) {
        return false;
      }
      const step = steps[i];
      step.onStart?.();

      const ctx = this.ensureContext();
      if (!ctx || !this.narratorInput) return false;

      if (ctx.state === 'suspended') {
        try {
          await ctx.resume();
        } catch {
          // still notify lock listeners
        }
        this.notifyUnlockListeners();
      }

      try {
        const buffer = await this.fetchAndDecodeAudio(step.url, ctx);
        if (seqToken !== this.speechToken || !this.settings.narratorEnabled) return false;

        while (this.pausedSpeech && seqToken === this.speechToken) {
          await new Promise((r) => window.setTimeout(r, 120));
        }
        if (seqToken !== this.speechToken) return false;

        this.setNarratorSpeaking(true);

        const finished = await new Promise<boolean>((resolve) => {
          if (!this.ctx || !this.narratorInput || seqToken !== this.speechToken) {
            resolve(false);
            return;
          }
          const src = this.ctx.createBufferSource();
          src.buffer = buffer;
          src.playbackRate.value = Math.min(Math.max(this.settings.narratorSpeed, 0.8), 1.25);
          src.connect(this.narratorInput);
          this.currentSpeechSource = src;

          src.onended = () => {
            if (this.currentSpeechSource === src) {
              this.currentSpeechSource = null;
            }
            resolve(seqToken === this.speechToken);
          };

          try {
            src.start(0);
          } catch {
            this.currentSpeechSource = null;
            resolve(false);
          }
        });

        if (!finished || seqToken !== this.speechToken) {
          this.setNarratorSpeaking(false);
          return false;
        }
        step.onEnd?.();

        const pauseMs = step.pauseAfterMs ?? 0;
        if (pauseMs > 0 && i < steps.length - 1) {
          const waited = await new Promise<boolean>((resolve) => {
            const startedAt = performance.now();
            const tick = () => {
              if (seqToken !== this.speechToken) {
                resolve(false);
                return;
              }
              if (!this.pausedSpeech && performance.now() - startedAt >= pauseMs) {
                resolve(true);
                return;
              }
              window.setTimeout(tick, 60);
            };
            window.setTimeout(tick, 60);
          });
          if (!waited) {
            this.setNarratorSpeaking(false);
            return false;
          }
        }
      } catch {
        step.onEnd?.();
      }
    }

    if (seqToken === this.speechToken) {
      this.setNarratorSpeaking(false);
    }
    return true;
  }

  public stopMusic(): void {
    if (this.loopTimer !== null) {
      window.clearInterval(this.loopTimer);
      this.loopTimer = null;
    }
    for (const node of this.activeNodes) {
      try {
        if ('stop' in node && typeof (node as OscillatorNode).stop === 'function') {
          (node as OscillatorNode).stop();
        }
        node.disconnect();
      } catch {
        // ignore stopped nodes
      }
    }
    this.activeNodes = [];
  }

  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0,
    bus: 'music' | 'sfx' = 'music'
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const targetBus = bus === 'sfx' ? this.sfxBus : this.musicBus;
    if (!targetBus) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(
      Math.max(0.001, volume),
      now + Math.min(0.08, duration * 0.25)
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(targetBus);
    osc.start(now);
    osc.stop(now + duration + 0.04);
    this.activeNodes.push(osc, gain);
  }

  public playIntroTheme(preset = 'orchestral_grand'): void {
    this.stopMusic();
    if (!this.musicEnabled) return;

    const chords: Record<string, number[][]> = {
      orchestral_grand: [
        [130.81, 196.0, 261.63, 329.63],
        [146.83, 220.0, 293.66, 349.23],
        [164.81, 246.94, 329.63, 392.0],
        [196.0, 293.66, 392.0, 493.88],
      ],
      velvet_piano: [
        [220.0, 261.63, 329.63, 440.0],
        [174.61, 220.0, 261.63, 349.23],
        [196.0, 246.94, 293.66, 392.0],
        [164.81, 196.0, 246.94, 329.63],
      ],
      red_carpet_brass: [
        [146.83, 220.0, 293.66, 369.99],
        [164.81, 246.94, 329.63, 415.3],
        [196.0, 293.66, 392.0, 493.88],
        [146.83, 220.0, 293.66, 440.0],
      ],
    };

    const seq = chords[preset] || chords.orchestral_grand;
    let step = 0;

    const triggerChord = () => {
      if (!this.musicEnabled) return;
      const chord = seq[step % seq.length];
      chord.forEach((freq, idx) => {
        this.playTone(
          freq,
          2.2,
          idx === 0 ? 'triangle' : 'sine',
          idx === 0 ? 0.065 : 0.04,
          idx * 0.06,
          'music'
        );
      });
      step++;
    };

    triggerChord();
    this.loopTimer = window.setInterval(triggerChord, 2300);
  }

  public playSuspenseTheme(preset = 'heartbeat_strings'): void {
    this.stopMusic();
    if (!this.musicEnabled) return;

    let beat = 0;
    const triggerBeat = () => {
      if (!this.musicEnabled) return;
      if (preset === 'timpani_pulse') {
        this.playTone(73.42, 0.35, 'sine', 0.11, 0, 'music');
        this.playTone(73.42, 0.25, 'sine', 0.08, 0.22, 'music');
        this.playTone(220 + (beat % 4) * 14, 0.8, 'triangle', 0.025, 0.1, 'music');
      } else {
        this.playTone(65.41, 0.3, 'sine', 0.1, 0, 'music');
        this.playTone(65.41, 0.22, 'sine', 0.065, 0.18, 'music');
        this.playTone(293.66 + (beat % 3) * 18, 0.9, 'sine', 0.03, 0.05, 'music');
      }
      beat++;
    };

    triggerBeat();
    this.loopTimer = window.setInterval(triggerBeat, 950);
  }

  public playVictoryFanfare(preset = 'golden_fanfare'): void {
    this.stopMusic();
    if (!this.sfxEnabled && !this.musicEnabled) return;

    const notes =
      preset === 'symphony_chime'
        ? [523.25, 659.25, 783.99, 1046.5, 1318.51]
        : [261.63, 329.63, 392.0, 523.25, 659.25, 783.99];

    notes.forEach((freq, idx) => {
      this.playTone(freq, 0.95, idx < 3 ? 'triangle' : 'sine', 0.08, idx * 0.09, 'sfx');
    });
    [261.63, 329.63, 392.0, 523.25].forEach((freq) => {
      this.playTone(freq, 2.6, 'triangle', 0.045, 0.48, 'music');
    });
  }

  public playCountdownTick(finalTick = false): void {
    if (!this.sfxEnabled) return;
    this.playTone(finalTick ? 880 : 440, finalTick ? 0.35 : 0.14, 'sine', finalTick ? 0.08 : 0.05, 0, 'sfx');
  }

  public playRevealCue(): void {
    if (!this.sfxEnabled) return;
    this.playTone(392.0, 0.4, 'triangle', 0.06, 0, 'sfx');
    this.playTone(523.25, 0.55, 'sine', 0.065, 0.08, 'sfx');
    this.playTone(659.25, 0.7, 'sine', 0.05, 0.16, 'sfx');
  }

  public playDrumroll(durationSec = 1.6): void {
    if (!this.sfxEnabled && !this.musicEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus) return;

    const sampleRate = ctx.sampleRate;
    const hitLen = Math.floor(sampleRate * 0.055);
    const buffer = ctx.createBuffer(1, hitLen, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < hitLen; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (hitLen * 0.35));
    }

    const totalHits = 20;
    for (let i = 0; i < totalHits; i++) {
      const progress = i / (totalHits - 1);
      const timeOffset = Math.pow(progress, 0.85) * durationSec;
      const startAt = ctx.currentTime + timeOffset;

      const src = ctx.createBufferSource();
      src.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1100 + progress * 700, startAt);
      filter.Q.setValueAtTime(1.2, startAt);

      const gain = ctx.createGain();
      const vol = 0.03 + progress * 0.08;
      gain.gain.setValueAtTime(vol, startAt);
      gain.gain.exponentialRampToValueAtTime(0.001, startAt + 0.05);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.sfxBus);
      src.start(startAt);
      this.activeNodes.push(src, filter, gain);
    }

    this.playTone(98.0, 0.45, 'triangle', 0.075, 0, 'sfx');
    this.playTone(110.0, 0.5, 'triangle', 0.085, durationSec * 0.48, 'sfx');
    this.playTone(130.81, 0.55, 'triangle', 0.1, durationSec * 0.88, 'sfx');
  }
}

export const galaAudio = new GalaAudioEngine();
