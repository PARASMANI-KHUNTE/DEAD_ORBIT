export class SoundEngine {
  private ctx: AudioContext | null = null;
  private enabled = true;
  private humOsc: OscillatorNode | null = null;
  private humGain: GainNode | null = null;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.startAmbientHum();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public toggle(): boolean {
    this.enabled = !this.enabled;
    if (this.humGain && this.ctx) {
      this.humGain.gain.setTargetAtTime(this.enabled ? 0.035 : 0, this.ctx.currentTime, 0.08);
    }
    return this.enabled;
  }

  private startAmbientHum(): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.value = 54;
    filter.type = 'lowpass';
    filter.frequency.value = 140;
    gain.gain.value = this.enabled ? 0.035 : 0;
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start();
    this.humOsc = osc;
    this.humGain = gain;
  }

  private tone(freq: number, duration: number, type: OscillatorType, volume: number, endFreq?: number): void {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  public playJump(): void {
    this.tone(220, 0.14, 'triangle', 0.12, 420);
  }

  public playLand(): void {
    this.tone(110, 0.08, 'sine', 0.1, 55);
  }

  public playCheckpoint(): void {
    this.tone(523.25, 0.14, 'sine', 0.09);
    setTimeout(() => this.tone(783.99, 0.24, 'sine', 0.09), 90);
  }

  public playRelay(): void {
    this.tone(330, 0.12, 'square', 0.06, 660);
    setTimeout(() => this.tone(880, 0.25, 'triangle', 0.08), 110);
  }

  public playTileShake(): void {
    this.tone(95, 0.18, 'sawtooth', 0.04, 70);
  }

  public playRadio(): void {
    this.tone(1180, 0.06, 'sine', 0.04);
    setTimeout(() => this.tone(1480, 0.08, 'sine', 0.04), 70);
  }

  public playDeath(): void {
    this.tone(240, 0.35, 'sawtooth', 0.09, 55);
  }

  public playVictory(): void {
    this.tone(440, 0.2, 'triangle', 0.1);
    setTimeout(() => this.tone(554.37, 0.2, 'triangle', 0.1), 120);
    setTimeout(() => this.tone(659.25, 0.25, 'triangle', 0.1), 240);
    setTimeout(() => this.tone(880, 0.55, 'sine', 0.12), 360);
  }

  public playShoot(): void {
    this.tone(720, 0.09, 'sawtooth', 0.06, 220);
  }

  public playExplosion(): void {
    this.tone(140, 0.28, 'sawtooth', 0.1, 35);
  }

  public playEMP(): void {
    this.tone(920, 0.3, 'sine', 0.09, 140);
  }

  public playDash(): void {
    this.tone(320, 0.14, 'triangle', 0.08, 680);
  }

  public playDefuse(): void {
    this.tone(600, 0.1, 'sine', 0.08);
    setTimeout(() => this.tone(900, 0.18, 'sine', 0.09), 90);
  }

  public setAlarmPitch(active: boolean): void {
    if (!this.humOsc || !this.ctx) return;
    this.humOsc.frequency.setTargetAtTime(active ? 72 : 54, this.ctx.currentTime, 0.4);
  }
}
