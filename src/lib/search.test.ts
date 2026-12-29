import { expect, test } from "vitest";
import type { Idea } from "./db";
import { search_ideas } from "./search";

const ideas = ["Čista cesta\nza žabe", "Ghost lap in the rain", "ĐAKOVO trip"].map(
  (text, index): Idea => ({
    id: `${index}`, text, project: "", created: 0, updated: 0, state: index ? "in_progress" : "new", note: "", state_by: null, state_at: null, revision: 1,
  }),
);
const found = (query: string): string[] => search_ideas(ideas, query).map(({ id }) => id);

test("ignores case and accents both ways", () => {
  expect(found("cista")).toEqual(["0"]);
  expect(found("ŽABE")).toEqual(["0"]);
  expect(found("ghöst")).toEqual(["1"]);
  expect(found("dakovo")).toEqual(["2"]);
  expect(found("C\u030Cista")).toEqual(["0"]);
});

test("finds part of a word and words apart, in ideas of every state", () => {
  expect(found("st")).toEqual(["0", "1"]);
  expect(found(" rain  ghost ")).toEqual(["1"]);
  expect(found("cesta za")).toEqual(["0"]);
  expect(found("ghost cesta")).toEqual([]);
});

test("an empty query finds everything", () => {
  expect(found("  ")).toEqual(["0", "1", "2"]);
});
