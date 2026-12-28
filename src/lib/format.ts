const pad = (value: number): string => String(value).padStart(2, "0");

export const iso_day = (time: number): string => {
  const date = new Date(time);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

export const count_ideas = (count: number): string => (count === 1 ? "1 idea" : `${count} ideas`);

export const count_changes = (count: number): string => (count === 1 ? "1 change" : `${count} changes`);

export const count_new = (count: number): string =>
  count === 0 ? "No new ideas" : count === 1 ? "1 new idea" : `${count} new ideas`;

export function when(time: number, now = Date.now()): string {
  const date = new Date(time);
  const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (iso_day(time) === iso_day(now)) return `Today, ${clock}`;
  if (iso_day(time) === iso_day(yesterday.getTime())) return `Yesterday, ${clock}`;
  const year = date.getFullYear() === new Date(now).getFullYear() ? undefined : "numeric";
  return `${date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year })}, ${clock}`;
}
