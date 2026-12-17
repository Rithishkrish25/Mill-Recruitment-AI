/**
 * Speak-once guard: one AI message id may be auto-spoken at most once.
 * Re-renders, retries, or duplicate addAIMessage calls for the same
 * message must not retrigger TTS. Explicit Replay bypasses the guard
 * (force) but still cancels any current speech first (handled by caller).
 */
export class SpeakOnceGuard {
  private spoken = new Set<string>();

  /** Returns true the first time an id is marked, false afterwards. */
  tryMark(messageId: string): boolean {
    if (!messageId || this.spoken.has(messageId)) return false;
    this.spoken.add(messageId);
    return true;
  }

  has(messageId: string): boolean {
    return this.spoken.has(messageId);
  }

  reset(): void {
    this.spoken.clear();
  }
}
