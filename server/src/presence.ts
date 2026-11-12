/**
 * Whether any staff screen is online right now (connected for live updates).
 *
 * If the restaurant's internet fails, staff go to paper but the WhatsApp bot
 * (in the cloud) would keep giving tokens. When no staff screen has been online
 * for a few minutes, the bot stops giving new tokens until one reconnects (Q66).
 */
export class StaffPresence {
  private connected = 0;
  private lastSeen: number;

  constructor(
    private readonly graceMs: number,
    private readonly clock: () => number = Date.now,
  ) {
    // A fresh start counts as "seen", so a server restart doesn't pause the bot at once.
    this.lastSeen = clock();
  }

  connect() {
    this.connected++;
    this.lastSeen = this.clock();
  }

  disconnect() {
    this.connected = Math.max(0, this.connected - 1);
    this.lastSeen = this.clock();
  }

  /** True while a staff screen is connected, or one was within the grace period. */
  staffAvailable() {
    return this.connected > 0 || this.clock() - this.lastSeen <= this.graceMs;
  }

  get connectedScreens() {
    return this.connected;
  }

  /** For the admin page: how many staff screens are online, and since when WhatsApp has been paused (if it is). */
  snapshot() {
    const available = this.staffAvailable();
    return {
      screensOnline: this.connected,
      available,
      pausedSince: available ? null : new Date(this.lastSeen + this.graceMs),
      graceMinutes: this.graceMs / 60_000,
    };
  }
}
