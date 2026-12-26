const LINK = /https?:\/\/[^\s<>"]+/gi;

/** One key for the ways apps write the same link. */
function link_key(link: string): string {
  const bare = link.replace(/[.,;:!?'")\]}]+$/, "");
  try {
    return new URL(bare).href.replace(/\/$/, "");
  } catch {
    return bare;
  }
}

const words = (text: string): string => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;

/** The shared title, text and link as one idea. Android often repeats the link in the text, and the title too. */
export function shared_text(params: URLSearchParams): string {
  const [title, text, url] = ["title", "text", "url"].map((name) => (params.get(name) ?? "").replace(/\r\n?/g, "\n").trim());
  const seen = new Set<string>();
  const without_seen_links = (part: string): string => {
    let repeated = false;
    const rest = part.replace(LINK, (link) => {
      const key = link_key(link);
      if (!seen.has(key)) {
        seen.add(key);
        return link;
      }
      repeated = true;
      return "";
    });
    return repeated ? rest.replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim() : part;
  };
  // The text goes first, so a repeated link stays where the text needs it.
  const body = without_seen_links(text);
  const heading = without_seen_links(title);
  const link = without_seen_links(url);
  const repeats_body = heading === body || (words(heading).trim() !== "" && words(body).includes(words(heading)));
  return [repeats_body ? "" : heading, body, link].filter(Boolean).join("\n");
}

/** Puts shared text below what is already written, once. */
export function add_shared(draft: string, shared: string): string {
  if (!shared || `\n\n${draft.trim()}\n\n`.includes(`\n\n${shared}\n\n`)) return draft;
  return draft.trim() ? `${draft.trimEnd()}\n\n${shared}` : shared;
}

/** Takes what another app shared out of the address, so reload and Back cannot add it again. Returns "" when nothing was shared. */
export function take_shared(): string {
  const params = new URLSearchParams(location.search);
  const shared = shared_text(params);
  if (["title", "text", "url"].some((name) => params.has(name))) history.replaceState(history.state, "", location.pathname);
  return shared;
}
