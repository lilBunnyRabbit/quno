import { expect, test } from "vitest";
import { add_shared, shared_text } from "./shared";

const shared = (fields: Record<string, string>): string => shared_text(new URLSearchParams(fields));

test("joins title, text and link", () => {
  expect(shared({ title: "Ghost laps", text: "Look at this", url: "https://a.si/x" })).toBe("Ghost laps\nLook at this\nhttps://a.si/x");
  expect(shared({ title: " ", text: "" })).toBe("");
  expect(shared({ text: "  one\r\ntwo " })).toBe("one\ntwo");
});

test("shows a link once wherever Android puts it", () => {
  expect(shared({ title: "Ghost laps", text: "https://a.si/x" })).toBe("Ghost laps\nhttps://a.si/x");
  expect(shared({ text: "https://a.si/x", url: "https://a.si/x" })).toBe("https://a.si/x");
  expect(shared({ text: "See https://A.si/x/. Nice", url: "https://a.si/x" })).toBe("See https://A.si/x/. Nice");
  expect(shared({ title: "https://a.si/x", text: "See https://a.si/x for more" })).toBe("See https://a.si/x for more");
  expect(shared({ text: "Ghost laps\nhttps://a.si/x\n\nhttps://a.si/x" })).toBe("Ghost laps\nhttps://a.si/x");
});

test("keeps different links", () => {
  expect(shared({ text: "https://a.si/x?id=1", url: "https://a.si/x?id=2" })).toBe("https://a.si/x?id=1\nhttps://a.si/x?id=2");
});

test("drops a title the text repeats, but not one that is only part of a word", () => {
  expect(shared({ title: "Ghost laps", text: 'Watch "Ghost laps" https://a.si/x' })).toBe('Watch "Ghost laps" https://a.si/x');
  expect(shared({ title: "cat", text: "concatenate" })).toBe("cat\nconcatenate");
  expect(shared({ title: "🎉", text: "🚗" })).toBe("🎉\n🚗");
});

test("goes below a draft and is added once", () => {
  expect(add_shared("", "https://a.si/x")).toBe("https://a.si/x");
  expect(add_shared("  my draft \n", "https://a.si/x")).toBe("  my draft\n\nhttps://a.si/x");
  const draft = add_shared("my draft", "one\n\ntwo");
  expect(add_shared(draft, "one\n\ntwo")).toBe(draft);
  expect(add_shared("concatenate", "cat")).toBe("concatenate\n\ncat");
  expect(add_shared("my draft", "")).toBe("my draft");
});
