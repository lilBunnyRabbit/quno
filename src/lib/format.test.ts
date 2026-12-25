import { expect, test } from "vitest";
import { when } from "./format";

const at = (year: number, month: number, day: number): number => new Date(year, month - 1, day, 8, 5).getTime();

test("names recent days and adds the year only when it differs", () => {
  const now = at(2027, 1, 1);
  expect(when(now, now)).toBe("Today, 08:05");
  expect(when(at(2026, 12, 31), now)).toBe("Yesterday, 08:05");
  expect(when(at(2026, 12, 22), now)).toBe("22 December 2026, 08:05");
  expect(when(at(2026, 12, 22), at(2026, 12, 26))).toBe("22 December, 08:05");
});
