import { expect, test } from "vitest";
import { next_step, type Moment } from "./update.svelte";

const step = (now: Partial<Moment> = {}) =>
  next_step({
    page: "write",
    hidden: false,
    touched: false,
    restarted: false,
    asked: false,
    saving: false,
    kept: true,
    covered: false,
    ...now,
  });

test("an untouched write screen or list restarts by itself, once per opening", () => {
  expect(step()).toBe("restart");
  expect(step({ page: "list" })).toBe("restart");
  expect(step({ restarted: true })).toBe("offer");
});

test("after a touch only the sign restarts it", () => {
  for (const page of ["write", "list"] as const) {
    expect(step({ page, touched: true })).toBe("offer");
    expect(step({ page, touched: true, asked: true })).toBe("restart");
  }
});

test("the other screens never restart in front of the owner and show no sign", () => {
  for (const page of ["search", "select", "sync", "agents", "edit"] as const) {
    for (const touched of [false, true]) expect(step({ page, touched })).toBe("wait");
  }
});

test("in the background it restarts, except where a screen would lose something", () => {
  for (const page of ["write", "list", "search", "edit"] as const) {
    expect(step({ page, hidden: true, touched: true, restarted: true })).toBe("restart");
  }
  for (const page of ["select", "sync", "agents"] as const) expect(step({ page, hidden: true })).toBe("wait");
});

test("a save, a message and an open sheet come first", () => {
  expect(step({ saving: true })).toBe("wait");
  expect(step({ covered: true })).toBe("wait");
  expect(step({ hidden: true, saving: true })).toBe("wait");
  expect(step({ touched: true, asked: true, saving: true })).toBe("wait");
});

test("text that a restart would lose stops every restart", () => {
  expect(step({ kept: false })).toBe("offer");
  expect(step({ kept: false, touched: true, asked: true })).toBe("offer");
  expect(step({ kept: false, hidden: true })).toBe("wait");
});
