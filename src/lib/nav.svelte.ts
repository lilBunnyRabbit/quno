import type { View } from "./states";

/** The list starts with the new ideas. */
export type Page =
  | { name: "write" }
  | { name: "list"; view?: View }
  | { name: "search" }
  | { name: "select"; view: View }
  | { name: "sync" }
  | { name: "agents" }
  | { name: "edit"; id: string };

const DOUBLE_TAP_MS = 400;

/** Pages stack as write, list, then search, select, sync, agents or edit, on real history entries so the phone's Back walks them. */
class Nav {
  page = $state.raw<Page>({ name: "write" });
  private changed_at = -Infinity;

  /** `exists` is false for a page whose idea is gone; Back and Forward skip those. */
  start(exists: (page: Page) => boolean): void {
    history.replaceState({ name: "write" } satisfies Page, "");
    addEventListener("popstate", ({ state }) => {
      const page = (state as Page | null) ?? { name: "write" };
      if (exists(page)) this.show(page);
      else this.back();
    });
  }

  open(page: Page): void {
    history.pushState(page, "");
    this.show(page);
  }

  /** Changes the open page in place, so Back does not walk through it. */
  replace(page: Page): void {
    history.replaceState(page, "");
    this.page = page;
  }

  /** The screen changed under the finger: a second tap now would press whatever took the button's place. */
  just_changed(): boolean {
    return performance.now() - this.changed_at < DOUBLE_TAP_MS;
  }

  mark_changed(): void {
    this.changed_at = performance.now();
  }

  back(): void {
    history.back();
  }

  private show(page: Page): void {
    this.page = page;
    this.mark_changed();
  }
}

export const nav = new Nav();
