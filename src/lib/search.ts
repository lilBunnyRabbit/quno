import type { Idea } from "./db";

/** Without case and accents, so c finds č. đ is a letter of its own in Unicode, not a d with an accent. */
const fold = (text: string): string => text.toLowerCase().normalize("NFD").replace(/\p{M}+/gu, "").replaceAll("đ", "d");

/** Ideas whose text has every word of the query, whole or as part of a longer word. */
export function search_ideas(ideas: readonly Idea[], query: string): Idea[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return ideas.filter(({ text }) => {
    const folded = fold(text);
    return words.every((word) => folded.includes(word));
  });
}
