import type { State } from "./api";

export interface ToastAction {
  label: string;
  run: () => unknown;
}

interface ToastMessage {
  text: string;
  /** Shown after the text, with its icon. */
  state?: State;
  error: boolean;
  action?: ToastAction;
}

const SHOWN_MS = 6000;

class Toasts {
  current = $state.raw<ToastMessage | null>(null);
  private timer?: ReturnType<typeof setTimeout>;

  show(text: string, action?: ToastAction): void {
    this.set({ text, action, error: false });
  }

  show_state(text: string, state: State, action: ToastAction): void {
    this.set({ text, state, action, error: false });
  }

  error(text: string, action?: ToastAction): void {
    this.set({ text, action, error: true });
  }

  hide(): void {
    clearTimeout(this.timer);
    this.current = null;
  }

  private set(message: ToastMessage): void {
    this.hide();
    this.current = message;
    this.timer = setTimeout(() => this.hide(), SHOWN_MS);
  }
}

export const toasts = new Toasts();
