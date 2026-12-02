export type Slot = { at: number; tokens: number };

export class RateGate {
  private slots: Slot[] = [];
  constructor(private tpm: number, private now: () => number = Date.now) {}

  private prune() {
    const cutoff = this.now() - 60_000;
    this.slots = this.slots.filter((s) => s.at > cutoff);
  }

  waitMs(tokens: number): number {
    this.prune();
    const need = Math.min(tokens, this.tpm); 
    let used = this.slots.reduce((sum, s) => sum + s.tokens, 0);
    if (used + need <= this.tpm) return 0;
    for (const s of this.slots) {
      used -= s.tokens;
      if (used + need <= this.tpm) return Math.max(0, s.at + 60_000 - this.now());
    }
    return 0;
  }

  reserve(tokens: number): Slot {
    const slot = { at: this.now(), tokens };
    this.slots.push(slot);
    return slot;
  }

  release(slot: Slot) {
    this.slots = this.slots.filter((s) => s !== slot);
  }
}