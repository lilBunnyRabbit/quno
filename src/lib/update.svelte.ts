import { draft } from "./draft.svelte";
import { edits } from "./edits";
import { nav, type Page } from "./nav.svelte";
import { saving } from "./saving.svelte";
import { toasts } from "./toast.svelte";

/** Every lilbunnyrabbit.github.io page shares this storage, so the key carries the app's name. */
const RESTARTED = "quno.restarted";

export interface Moment {
  page: Page["name"];
  hidden: boolean;
  /** Whether the owner did anything since the app was opened or brought back. */
  touched: boolean;
  /** Whether this opening has already restarted by itself. */
  restarted: boolean;
  /** Whether the owner tapped the sign. */
  asked: boolean;
  saving: boolean;
  /** Whether all unsaved text is still there after a restart. */
  kept: boolean;
  /** Whether a message, a sheet or a menu is open, which a restart would close. */
  covered: boolean;
}

/** What to do about a new version: restart into it, offer it with the sign, or show nothing for now. */
export function next_step(now: Moment): "restart" | "offer" | "wait" {
  if (now.hidden) {
    // Sharing hides the app, and a restart would lose the question whether to mark the shared ideas as in progress.
    // So does fetching the token from a password manager, which would lose the login screen.
    // A change of what agents can see may still wait for its answer.
    const stays = now.page === "select" || now.page === "sync" || now.page === "agents";
    return stays || now.saving || !now.kept ? "wait" : "restart";
  }
  if (now.page !== "write" && now.page !== "list") return "wait";
  if (!now.kept) return "offer";
  if (now.asked) return now.saving ? "wait" : "restart";
  if (now.touched || now.restarted) return "offer";
  return now.saving || now.covered ? "wait" : "restart";
}

/** Moves to a new version without ever reloading under the owner's typing. */
class Update {
  private waiting = $state.raw<ServiceWorker | null>(null);
  /** The new version has taken over, here or from another window, but this page still runs the old one. */
  private outdated = $state(false);
  private hidden = $state(false);
  private touched = $state(false);
  private restarted = $state(false);
  private asked = $state(false);

  private readonly step = $derived.by(() =>
    this.waiting || this.outdated
      ? next_step({
          page: nav.page.name,
          hidden: this.hidden,
          touched: this.touched,
          restarted: this.restarted,
          asked: this.asked,
          saving: saving.active,
          kept: this.kept(),
          covered: toasts.current !== null || document.querySelector("dialog[open], [popover]:popover-open") !== null,
        })
      : "wait",
  );
  readonly offered = $derived(this.step === "offer");

  /** Everything here goes through this app's own registration: the origin is shared. */
  async start(): Promise<void> {
    if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
    const base = import.meta.env.BASE_URL;
    this.hidden = document.hidden;
    this.restarted = take_mark();

    // The phone's Back arrives only as `popstate`, or as `close` when it closes a sheet.
    for (const type of ["pointerdown", "wheel", "keydown", "beforeinput", "click", "popstate", "close"]) {
      addEventListener(
        type,
        () => {
          this.touched = true;
          this.asked = false;
        },
        { capture: true, passive: true },
      );
    }
    if (navigator.serviceWorker.controller) {
      navigator.serviceWorker.addEventListener("controllerchange", () => this.follow(navigator.serviceWorker.controller));
    }
    $effect.root(() => {
      $effect(() => {
        if (this.step === "restart") this.restart();
      });
    });

    try {
      const registration = await navigator.serviceWorker.register(`${base}sw.js`, { scope: base });
      const check = () => void registration.update().catch(() => undefined);
      this.follow(registration.waiting);
      this.follow(registration.installing);
      registration.addEventListener("updatefound", () => this.follow(registration.installing));
      document.addEventListener("visibilitychange", () => {
        this.hidden = document.hidden;
        if (document.hidden) return;
        this.touched = this.restarted = false;
        check();
      });
      check();
    } catch (error) {
      console.error("Offline support is off", error);
    }
  }

  /** The owner tapped the sign. */
  ask(): void {
    if (this.kept()) this.asked = true;
    else toasts.error("Save your text first, then update.");
  }

  private kept(): boolean {
    return draft.is_kept() && edits.are_kept();
  }

  private follow(worker: ServiceWorker | null): void {
    const note = () => {
      const { controller } = navigator.serviceWorker;
      // Without a controller this is the first install, not a new version.
      if (worker?.state === "installed" && controller) this.waiting = worker;
      // A reload before that hangs until the worker is ready, and the owner may have started typing by then.
      if (worker?.state === "activated" && worker === controller) this.outdated = true;
    };
    worker?.addEventListener("statechange", note);
    note();
  }

  private restart(): void {
    if (!this.outdated) {
      // Once it has taken over, this runs again, unless something was touched meanwhile.
      this.waiting?.postMessage({ type: "SKIP_WAITING" });
    } else if (this.hidden || this.asked || leave_mark()) {
      location.reload();
    } else {
      this.restarted = true;
    }
  }
}

/** Tells the page after the reload that it restarted by itself. Without that there could be a restart loop. */
function leave_mark(): boolean {
  try {
    sessionStorage.setItem(RESTARTED, "1");
    return true;
  } catch {
    return false;
  }
}

function take_mark(): boolean {
  try {
    const marked = sessionStorage.getItem(RESTARTED) !== null;
    sessionStorage.removeItem(RESTARTED);
    return marked;
  } catch {
    return false;
  }
}

export const update = new Update();
