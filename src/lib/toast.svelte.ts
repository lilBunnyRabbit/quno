export interface ToastAction {
  label: string;
  run: () => void | Promise<void>;
}

interface ToastMessage {
  text: string;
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
