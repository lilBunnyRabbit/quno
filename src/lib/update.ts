import { nav } from "./nav.svelte";

/**
 * Registers the service worker and moves to a new version only while the app is in the background, so it never reloads
 * under the owner's typing. Everything here goes through this app's own registration: the origin is shared.
 */
export async function keep_updated(): Promise<void> {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  const base = import.meta.env.BASE_URL;
  let outdated = false;

  // Sharing hides the app, and a restart would lose the question whether to mark the shared ideas as in progress.
  // So does fetching the token from a password manager, which would lose the login screen.
  // A change of what agents can see may still wait for its answer.
  const can_restart = () => document.hidden && nav.page.name !== "select" && nav.page.name !== "sync" && nav.page.name !== "agents";

  const reload_if_hidden = () => {
    if (outdated && can_restart()) location.reload();
  };

  if (navigator.serviceWorker.controller) {
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      outdated = true;
      reload_if_hidden();
    });
  }

  try {
    const registration = await navigator.serviceWorker.register(`${base}sw.js`, { scope: base });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        if (can_restart()) registration.waiting?.postMessage({ type: "SKIP_WAITING" });
        reload_if_hidden();
      } else {
        registration.update().catch(() => undefined);
      }
    });
  } catch (error) {
    console.error("Offline support is off", error);
  }
}
