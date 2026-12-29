/** Counts what is being written to this device or sent to the server right now. */
class Saving {
  private count = $state(0);

  get active(): boolean {
    return this.count > 0;
  }

  async during<T>(work: Promise<T>): Promise<T> {
    this.count++;
    try {
      return await work;
    } finally {
      this.count--;
    }
  }
}

export const saving = new Saving();
