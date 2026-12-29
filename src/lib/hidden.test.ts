import { beforeEach, expect, test, vi } from "vitest";
import { HiddenProjects } from "./hidden.svelte";
import type { Sync } from "./sync.svelte";

interface Request {
  method: string;
  body?: string;
  answer: (hidden: string[]) => void;
  refuse: (status: number) => void;
  lose: () => void;
}

let requests: Request[];
let sync: Pick<Sync, "login">;
let projects: string[];
let agents: HiddenProjects;

const settle = () => new Promise((resolve) => setTimeout(resolve));

beforeEach(async () => {
  requests = [];
  vi.stubGlobal(
    "fetch",
    (_: string, { method, body }: { method: string; body?: string }) =>
      new Promise<Response>((resolve, reject) => {
        requests.push({
          method,
          body,
          answer: (hidden) => resolve(Response.json({ hidden })),
          refuse: (status) => resolve(Response.json({ error: { code: "x", message: "Refused." } }, { status })),
          lose: () => reject(new TypeError("Failed to fetch")),
        });
      }),
  );
  sync = { login: "in" };
  projects = ["webos", "harepin"];
  agents = new HiddenProjects(sync, () => projects);
  void agents.ask();
});

async function opened(...hidden: string[]): Promise<void> {
  requests[0].answer(hidden);
  await settle();
}

test("shows nothing before the first answer, then every project once", async () => {
  expect(agents).toMatchObject({ known: false, asking: true });
  await opened("", "crumb", "WebOS");
  expect(agents).toMatchObject({ known: true, asking: false, projects: ["webos", "harepin", "crumb"] });
  expect(["", "webos", "harepin", "crumb"].map((project) => agents.is_hidden(project))).toEqual([true, true, false, true]);
});

test("offline there are no switches until trying again works", async () => {
  requests[0].lose();
  await settle();
  expect(agents).toMatchObject({ known: false, asking: false, problem: "Can't reach the server." });
  expect(sync.login).toBe("in");

  void agents.ask();
  requests[1].answer([]);
  await settle();
  expect(agents).toMatchObject({ known: true, problem: "" });

  void agents.ask();
  requests[2].lose();
  await settle();
  expect(agents.known).toBe(false);
});

test("a switch moves only after the answer, and asking waits for it", async () => {
  await opened();
  const done = agents.set("webos", true);
  expect(agents.is_hidden("webos")).toBe(false);
  void agents.ask();
  expect(requests).toHaveLength(2);
  expect(JSON.parse(requests[1].body!)).toEqual({ project: "webos", hidden: true });

  requests[1].answer(["webos"]);
  expect(await done).toBe(true);
  expect(agents.is_hidden("webos")).toBe(true);
  expect(agents.saving).toBe(false);
});

test("after a lost answer the server is asked what it has", async () => {
  await opened();
  for (const hidden of [["webos"], []]) {
    const done = agents.set("webos", true);
    requests.at(-1)!.lose();
    await settle();
    expect(requests.at(-1)!.method).toBe("GET");
    requests.at(-1)!.answer(hidden);
    expect(await done).toBe(hidden.length > 0);
    expect(agents).toMatchObject({ known: true, saving: false, asking: false });
  }

  const done = agents.set("webos", true);
  requests.at(-1)!.lose();
  await settle();
  requests.at(-1)!.lose();
  await done;
  expect(agents).toMatchObject({ known: false, saving: false, asking: false, problem: "Can't reach the server." });
});

test("a late answer does not overwrite a newer one", async () => {
  await opened();
  void agents.ask();
  const done = agents.set("webos", true);
  requests[2].answer(["webos"]);
  await done;
  requests[1].answer([]);
  await settle();
  expect(agents.is_hidden("webos")).toBe(true);

  void agents.ask();
  void agents.ask();
  requests[4].answer(["webos"]);
  await settle();
  requests[3].lose();
  await settle();
  expect(agents).toMatchObject({ known: true, problem: "" });
});

test("a 401 means logged out, and so does a sync that finds it out", async () => {
  await opened();
  sync.login = "out";
  expect(agents.known).toBe(false);
  sync.login = "in";
  expect(agents.known).toBe(true);

  const done = agents.set("webos", true);
  requests[1].refuse(401);
  await done;
  expect(sync.login).toBe("out");
  expect(agents.known).toBe(false);
  expect(requests).toHaveLength(2);
});

test("an answer after leaving the screen changes nothing", async () => {
  agents.close();
  sync.login = "out";
  await opened("webos");
  expect(agents.known).toBe(false);
  expect(sync.login).toBe("out");
});

test("a change still says how it ended after leaving the screen", async () => {
  await opened();
  const change = () => {
    const agents = new HiddenProjects(sync, () => projects);
    const done = agents.set("webos", true);
    agents.close();
    return done;
  };
  const arrived = change();
  requests.at(-1)!.answer(["webos"]);
  expect(await arrived).toBe(true);

  for (const [answer, result] of [[["webos"], true], [[], false], [null, null]] as const) {
    const done = change();
    requests.at(-1)!.lose();
    await settle();
    if (answer) requests.at(-1)!.answer([...answer]);
    else requests.at(-1)!.lose();
    expect(await done).toBe(result);
  }

  expect(sync.login).toBe("in");
  const refused = change();
  requests.at(-1)!.refuse(401);
  expect(await refused).toBe(null);
  expect(sync.login).toBe("out");
});

test("rows keep their place while the screen is open", async () => {
  await opened("crumb");
  projects = ["new", "harepin", "webos"];
  const done = agents.set("crumb", false);
  requests[1].answer([]);
  await done;
  expect(agents.projects).toEqual(["webos", "harepin", "crumb", "new"]);
});
