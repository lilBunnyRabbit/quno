export const clean_name = (name: string): string => name.normalize("NFC").trim().replace(/\s+/g, " ");

/** Names with the same key are one project. */
export const name_key = (name: string): string => clean_name(name).toLowerCase();
