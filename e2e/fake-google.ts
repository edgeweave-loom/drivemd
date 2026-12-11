import {
  test as base,
  expect,
  type Locator,
  type Page,
  type Route,
} from "@playwright/test";
import { createHash } from "node:crypto";

// Made-up data only: no real account, Drive ID or note.
export const EMAIL = "ada@example.com";

const FOLDER = "application/vnd.google-apps.folder";
const SHORTCUT = "application/vnd.google-apps.shortcut";
/** The shared drives the user is a member of. */
const SHARED_DRIVES = [{ id: "team", name: "Team" }];
const SCOPE =
  "https://www.googleapis.com/auth/drive https://www.googleapis.com/auth/drive.install";

/**
 * Google's sign-in script, as far as the app uses it: a token request made
 * within a tap gets a new token at once, as the popup would once the user
 * picked the account; one made without a tap fails, as browsers block the
 * popup then. `tokenRequests` keeps what each request asked Google.
 */
const FAKE_GIS = `
let issued = 0;
window.tokenRequests = [];
window.google = { accounts: { oauth2: { initTokenClient: (config) => ({
  requestAccessToken: (overrides) => {
    window.tokenRequests.push(overrides);
    if (!navigator.userActivation.isActive) {
      setTimeout(() => config.error_callback({ type: "popup_failed_to_open" }));
      return;
    }
    issued += 1;
    setTimeout(() => config.callback({
      access_token: "e2e-token-" + issued,
      expires_in: 3600,
      scope: ${JSON.stringify(SCOPE)},
    }), 20);
  },
}) } } };
`;

interface FakeFile {
  id: string;
  name: string;
  mimeType: string;
  parents: string[];
  driveId?: string;
  target?: { id: string; mimeType: string };
  trashed?: boolean;
  sharedWithMe?: boolean;
  ownedByMe?: boolean;
  viewedByMeTime?: string;
  canAddChildren?: boolean;
  /** What a file holds, empty unless set. */
  content?: string | Buffer;
  /** How many times it was saved, from 1. */
  revision?: number;
  /** Whether the signed-in user changed it last, rather than Ada's double. */
  changedByMe?: boolean;
}

/** A small Drive: My Drive, a vault, shortcuts, a shared drive, a share. */
function seed(): FakeFile[] {
  const markdown = "text/markdown";
  return [
    { id: "my-root", name: "My Drive", mimeType: FOLDER, parents: [] },
    { id: "work", name: "Work", mimeType: FOLDER, parents: ["my-root"] },
    { id: "archive", name: "Archive", mimeType: FOLDER, parents: ["work"] },
    {
      id: "plan",
      name: "plan.md",
      mimeType: markdown,
      parents: ["work"],
      viewedByMeTime: "2026-09-20T10:00:00.000Z",
      content: [
        "---",
        "owner: Ada",
        "tags: [tea, cups]",
        "---",
        "# The plan",
        "",
        "| Step | Owner |",
        "| ---- | ----- |",
        "| Tea  | Ada   |",
        "",
        "- [ ] Boil water",
        "- [x] Find cups",
        "",
        "```ts",
        "const cups = 2;",
        "```",
        "",
        "See [the docs](https://example.com/docs) and ![a chart](https://example.com/chart.png).",
        "",
        "Tea &amp; cups &copy; Ada&nbsp;Lovelace.",
        "",
        "Next: [the notes](notes.md#later), [the archive](Archive/), [a photo](photo.png) and [nothing](gone.md).",
        "",
        "![The photo](photo.png)",
        "",
        "<details><summary>More</summary>",
        "",
        '<b onclick="alert(1)">Bold</b> <script>alert(1)</script> <!-- hidden -->',
        "",
        "</details>",
        "",
      ].join("\n"),
    },
    {
      id: "notes",
      name: "notes.md",
      mimeType: markdown,
      parents: ["work"],
      changedByMe: true,
      // Long enough that its last heading starts off the screen.
      content: [
        "# Notes",
        ...Array.from({ length: 60 }, (_, line) => `\nLine ${String(line)}.`),
        "\n## Later",
        // And after it, so that it can scroll to the top of the screen.
        ...Array.from({ length: 60 }, (_, line) => `\nLater ${String(line)}.`),
        "",
      ].join("\n"),
    },
    {
      id: "photo",
      name: "photo.png",
      mimeType: "image/png",
      parents: ["work"],
      // A made-up picture of one pixel.
      content: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
        "base64",
      ),
    },
    { id: "journal", name: "Journal", mimeType: FOLDER, parents: ["my-root"] },
    {
      id: "obsidian",
      name: ".obsidian",
      mimeType: FOLDER,
      parents: ["journal"],
    },
    {
      id: "app-settings",
      name: "app.json",
      mimeType: "application/json",
      parents: ["obsidian"],
      content: '{"alwaysUpdateLinks": true}',
    },
    { id: "how-to", name: "How to", mimeType: FOLDER, parents: ["journal"] },
    {
      id: "pixel",
      name: "pixel.png",
      mimeType: "image/png",
      parents: ["how-to"],
      // A made-up picture of one pixel.
      content: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
        "base64",
      ),
    },
    {
      id: "guide",
      name: "Guide.md",
      mimeType: markdown,
      parents: ["how-to"],
      // Long enough that its last heading starts off the screen.
      content: [
        "# Guide",
        ...Array.from({ length: 60 }, (_, line) => `\nStep ${String(line)}.`),
        "\n## Brewing",
        "\nWait.",
        "",
      ].join("\n"),
    },
    {
      id: "today",
      name: "today.md",
      mimeType: markdown,
      parents: ["journal"],
      content: [
        "Woke up early.",
        "Made tea.",
        "",
        "- [x] Boiled the water",
        "- [ ] Drink it",
        "",
        "==Green tea== for #morning %%not shown%%done.^[From Japan.] ^tea",
        "",
        "Read [[guide#Brewing|the guide]] and [[Nowhere]].",
        "",
        "![[pixel.png|40]]",
        "",
        "![[guide#Brewing]]",
        "",
        "> [!tip]- Brew it hot",
        "> Water at 90 °C.",
        "",
      ].join("\n"),
    },
    {
      id: "to-plan",
      name: "Plan shortcut.md",
      mimeType: SHORTCUT,
      parents: ["my-root"],
      target: { id: "plan", mimeType: markdown },
      ownedByMe: true,
    },
    {
      id: "to-gone",
      name: "Gone",
      mimeType: SHORTCUT,
      parents: ["my-root"],
      target: { id: "deleted", mimeType: FOLDER },
      ownedByMe: true,
    },
    {
      // Drive names every shared drive's top folder "Drive": its own name
      // comes from the drive (SHARED_DRIVES).
      id: "team",
      name: "Drive",
      mimeType: FOLDER,
      parents: [],
      driveId: "team",
    },
    {
      id: "specs",
      name: "specs.md",
      mimeType: markdown,
      parents: ["team"],
      driveId: "team",
    },
    {
      id: "shared",
      name: "Shared notes",
      mimeType: FOLDER,
      parents: ["someone-elses"],
      sharedWithMe: true,
    },
    {
      id: "shared-note",
      name: "shared.md",
      mimeType: markdown,
      parents: ["shared"],
    },
  ].map((file) => ({ canAddChildren: file.mimeType === FOLDER, ...file }));
}

/** The Drive REST API over the made-up files, as the app calls it. */
export class FakeDrive {
  readonly files = new Map(seed().map((file) => [file.id, file]));
  /** Every write the app made, as method and path. */
  readonly writes: string[] = [];
  /** Calls the fake does not answer, which fail the test. */
  readonly unanswered: string[] = [];
  private refused = new Set<string>();
  private lastToken = "";
  private created = 0;

  /** Makes Drive refuse the token the app holds, as when it expired. */
  expireToken(): void {
    this.refused.add(this.lastToken);
  }

  async handle(route: Route): Promise<void> {
    const request = route.request();
    if (request.method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: CORS });
      return;
    }
    const token = (request.headers().authorization ?? "").replace(
      /^Bearer /,
      "",
    );
    this.lastToken = token;
    if (token === "" || this.refused.has(token)) {
      await reply(route, 401, { error: { message: "Invalid Credentials" } });
      return;
    }
    const url = new URL(request.url());
    if (url.searchParams.get("alt") === "media") {
      await this.send(route, url.pathname);
      return;
    }
    const upload = /^\/upload\/drive\/v3\/files\/([\w-]+)$/.exec(url.pathname);
    if (upload && request.method() === "PATCH") {
      await reply(
        route,
        ...this.save(upload[1] ?? "", request.postDataBuffer()),
      );
      return;
    }
    const answer =
      url.pathname.startsWith("/drive/v3/") && !url.searchParams.has("alt")
        ? this.answer(
            request.method(),
            url.pathname.replace("/drive/v3", ""),
            url.searchParams,
            request.postData(),
          )
        : undefined;
    if (!answer) {
      this.unanswered.push(`${request.method()} ${url.pathname}`);
      await reply(route, 501, { error: { message: "Not faked" } });
      return;
    }
    await reply(route, ...answer);
  }

  /** A file's bytes, as Drive sends them. */
  private async send(route: Route, path: string): Promise<void> {
    const id = /^\/drive\/v3\/files\/([\w-]+)$/.exec(path)?.[1];
    const file = id === undefined ? undefined : this.files.get(id);
    if (!file) {
      await reply(route, 404, {
        error: { message: `File not found: ${path}.` },
      });
      return;
    }
    await route.fulfill({
      status: 200,
      headers: { ...CORS, "content-type": file.mimeType },
      body: file.content ?? "",
    });
  }

  /** Replaces a file's bytes, as an upload of type media does. */
  private save(id: string, bytes: Buffer | null): [number, unknown] {
    const file = this.files.get(id);
    if (!file) return [404, { error: { message: `File not found: ${id}.` } }];
    file.content = bytes ?? Buffer.alloc(0);
    file.revision = (file.revision ?? 1) + 1;
    this.writes.push(`save ${id}`);
    return [200, asJson(file)];
  }

  private answer(
    method: string,
    path: string,
    params: URLSearchParams,
    data: string | null,
  ): [number, unknown] | undefined {
    if (path === "/about") return [200, { user: { emailAddress: EMAIL } }];
    if (path === "/drives") return [200, { drives: SHARED_DRIVES }];
    const drive = SHARED_DRIVES.find(({ id }) => path === `/drives/${id}`);
    if (drive) return [200, { name: drive.name }];
    if (path === "/files" && method === "GET") {
      return [200, { files: this.search(params.get("q") ?? "").map(asJson) }];
    }
    if (path === "/files" && method === "POST") {
      const { name, parents } = JSON.parse(data ?? "{}") as FakeFile;
      this.created += 1;
      const file = {
        id: `created-${String(this.created)}`,
        name,
        mimeType: "text/markdown",
        parents,
      };
      this.files.set(file.id, file);
      this.writes.push(`create ${name}`);
      return [200, asJson(file)];
    }
    const kept = /^\/files\/([\w-]+)\/revisions\/([\w-]+)$/.exec(path);
    if (kept && method === "PATCH") {
      this.writes.push(`keep ${kept[1] ?? ""} ${kept[2] ?? ""}`);
      return [200, { id: kept[2] }];
    }
    const id = /^\/files\/([\w-]+)$/.exec(path)?.[1];
    if (id === undefined) return;
    const file = this.files.get(id === "root" ? "my-root" : id);
    if (!file) return [404, { error: { message: `File not found: ${path}.` } }];
    if (method === "PATCH") this.change(file, params, data);
    return [200, asJson(file)];
  }

  private change(
    file: FakeFile,
    params: URLSearchParams,
    data: string | null,
  ): void {
    const changes = JSON.parse(data ?? "{}") as Partial<FakeFile>;
    if (changes.name !== undefined) {
      file.name = changes.name;
      this.writes.push(`rename ${file.id} ${changes.name}`);
    }
    if (changes.trashed) {
      file.trashed = true;
      this.writes.push(`trash ${file.id}`);
    }
    if (changes.viewedByMeTime) file.viewedByMeTime = changes.viewedByMeTime;
    const to = params.get("addParents");
    if (to) {
      file.parents = [to];
      this.writes.push(`move ${file.id} ${to}`);
    }
  }

  /** The files matching the query shapes src/drive.ts builds. */
  private search(q: string): FakeFile[] {
    const all = [...this.files.values()].filter((file) => !file.trashed);
    const parent = /^'([\w-]+)' in parents and/.exec(q)?.[1];
    if (parent) {
      // As in Drive, "root" names My Drive's top folder.
      const id = parent === "root" ? "my-root" : parent;
      return all.filter((file) => file.parents.includes(id));
    }
    if (q.startsWith("sharedWithMe")) {
      return all.filter((file) => file.sharedWithMe);
    }
    if (q.includes("'me' in owners")) {
      return all.filter((file) => file.ownedByMe && file.mimeType === SHORTCUT);
    }
    if (q.startsWith("viewedByMeTime")) {
      return all
        .filter((file) => file.viewedByMeTime)
        .sort((a, b) =>
          (b.viewedByMeTime ?? "").localeCompare(a.viewedByMeTime ?? ""),
        );
    }
    if (q.startsWith("name = '.obsidian'")) {
      return all.filter((file) => file.name === ".obsidian");
    }
    // Drive matches an exact name whatever the case of its ASCII letters.
    const names = [...q.matchAll(/name = '((?:[^'\\]|\\.)*)'/g)].map(
      ([, name = ""]) => name.replace(/\\(.)/g, "$1").toLowerCase(),
    );
    if (names.length > 0 && !q.startsWith("name = '.obsidian'")) {
      return all.filter(
        (file) =>
          names.includes(file.name.toLowerCase()) &&
          !file.mimeType.startsWith("application/vnd.google-apps."),
      );
    }
    // Drive escapes quotes and backslashes in its string literals.
    const words = [...q.matchAll(/name contains '((?:[^'\\]|\\.)*)'/g)].map(
      ([, word]) => (word ?? "").replace(/\\(.)/g, "$1").toLowerCase(),
    );
    const withContent = q.includes(
      "not mimeType contains 'application/vnd.google-apps.'",
    );
    return all.filter(
      (file) =>
        !(
          withContent &&
          file.mimeType.startsWith("application/vnd.google-apps.")
        ) &&
        words.every((word) =>
          file.name
            .toLowerCase()
            .split(/[\s._-]+/)
            .some((part) => part.startsWith(word)),
        ),
    );
  }
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers":
    "authorization, content-type, x-goog-drive-resource-keys",
  "access-control-allow-methods": "GET, POST, PATCH",
};

async function reply(route: Route, status: number, body: unknown) {
  await route.fulfill({ status, headers: CORS, json: body });
}

function asJson(file: FakeFile) {
  return {
    id: file.id,
    name: file.name,
    mimeType: file.mimeType,
    parents: file.parents,
    driveId: file.driveId,
    trashed: file.trashed ?? false,
    shortcutDetails: file.target && {
      targetId: file.target.id,
      targetMimeType: file.target.mimeType,
    },
    capabilities: {
      canAddChildren: file.canAddChildren ?? false,
      canDownload: true,
      canEdit: true,
      canModifyContent: true,
      canMoveItemOutOfDrive: true,
      canMoveItemWithinDrive: true,
      canRename: true,
      canTrash: true,
    },
    modifiedTime: "2026-09-01T10:00:00.000Z",
    lastModifyingUser: {
      displayName: "Ada Lovelace",
      ...(file.changedByMe && { me: true }),
    },
    md5Checksum: createHash("md5")
      .update(file.content ?? "")
      .digest("hex"),
    headRevisionId: `revision-${String(file.revision ?? 1)}`,
    size: String(Buffer.from(file.content ?? "").length),
  };
}

declare global {
  interface Window {
    reportViolation?: (violation: string) => Promise<void>;
  }
}

/**
 * Tests on the built app, served with Hosting's headers, against the made-up
 * Google above. Each test fails on a page error, on anything the security
 * policy blocks, on a Drive call the fake does not answer, and on any request
 * that would leave the app for the network.
 */
export const test = base.extend<{ drive: FakeDrive }>({
  drive: [
    async ({ context, baseURL }, use) => {
      const drive = new FakeDrive();
      const problems: string[] = [];
      // Routes added later come first: this one catches what the others don't.
      await context.route("**", (route) => {
        const url = route.request().url();
        // WebKit routes the object URLs the app makes for Drive's images too.
        const app = baseURL && new URL(baseURL).origin;
        if (
          app &&
          (url.startsWith(`${app}/`) || url.startsWith(`blob:${app}/`))
        ) {
          return route.fallback();
        }
        problems.push(`request to ${url}`);
        return route.abort();
      });
      await context.route("https://accounts.google.com/gsi/client", (route) =>
        route.fulfill({ contentType: "text/javascript", body: FAKE_GIS }),
      );
      await context.route("https://www.googleapis.com/**", (route) =>
        drive.handle(route),
      );
      context.on("weberror", (error) => problems.push(error.error().message));
      // Collected here, since every page the test opens starts afresh, the tabs
      // the app opens included.
      await context.exposeFunction("reportViolation", (violation: string) => {
        problems.push(`blocked: ${violation}`);
      });
      await context.addInitScript(() => {
        document.addEventListener("securitypolicyviolation", (event) => {
          void window.reportViolation?.(
            `${event.effectiveDirective} ${event.blockedURI}`,
          );
        });
      });
      // WebKit on macOS says it is outside the Home Screen, as Safari on an
      // iPhone does, where Linux's says nothing: Home shows the install hint
      // on either only for a test that says so.
      await context.addInitScript(() => {
        Reflect.deleteProperty(Navigator.prototype, "standalone");
      });
      await use(drive);
      expect(problems).toEqual([]);
      expect(drive.unanswered).toEqual([]);
    },
    // Every test runs against the made-up Google, whether it reads it or not.
    { auto: true },
  ],
});

export { expect };

/**
 * Opens the app and signs in, landing on Home once it has loaded: leaving a
 * page while Drive answers cancels the call, which WebKit reports as an error.
 */
export async function signIn(page: Page): Promise<void> {
  const response = await page.goto("/");
  // The tests run under the security policy that production sends.
  expect(response?.headers()["content-security-policy"]).toContain(
    "require-trusted-types-for 'script'",
  );
  await page.getByRole("button", { name: "Sign in with Google" }).click();
  await expect(
    page.getByRole("heading", { name: "Home", exact: true }),
  ).toBeVisible();
  const recent = page.getByRole("region", { name: "Recent" }).getByRole("link");
  await expect(recent.locator(".name")).toHaveText(["plan.md"]);
  // And the folder it sits in, which Drive names after the list.
  await expect(recent.locator(".location")).not.toBeEmpty();
  await expect(vault(page)).toBeVisible();
}

/**
 * The made-up vault, on Home or in the drawer that a wide screen shows, or
 * else the item of a tablet's rail that holds it.
 */
export function vault(page: Page) {
  const drive = page.getByRole("navigation", { name: "Drive" });
  return page
    .getByRole("region", { name: "Vaults" })
    .or(drive)
    .getByRole("link", { name: "Journal" })
    .or(drive.getByRole("button", { name: "Vaults" }));
}

/**
 * The link from a note to the folder it sits in, as the screen offers it:
 * heading the folder pane on a wide screen, or its drawer on a tablet, which
 * opens first, or Back on a phone.
 */
export async function folderLink(page: Page, name: string): Promise<Locator> {
  switch (test.info().project.metadata.layout) {
    case "wide":
      return page
        .getByRole("complementary", { name })
        .getByRole("link", { name, exact: true });
    case "tablet":
      await page.getByRole("button", { name: "Folder" }).click();
      return page
        .getByRole("dialog", { name })
        .getByRole("link", { name, exact: true });
    default:
      return page
        .getByRole("banner")
        .getByRole("link", { name: `Back to ${name}` });
  }
}

/**
 * Goes Home from plan.md, in My Drive › Work: by DriveMD's mark, or up its
 * path on a phone, each folder listed before it is left, since WebKit takes
 * Drive's answer cancelled for an error.
 */
export async function goHome(page: Page): Promise<void> {
  // A phone editing has no Back but the browser's.
  if (
    await page
      .getByRole("banner")
      .getByRole("button", { name: "Done" })
      .isVisible()
  ) {
    await page.goto("/");
    return;
  }
  if (test.info().project.metadata.layout !== "phone") {
    await page.getByRole("link", { name: "DriveMD" }).click();
    return;
  }
  await page.getByRole("link", { name: "Back to Work" }).click();
  await expect(page.getByRole("link", { name: "Archive" })).toBeVisible();
  await page.getByRole("link", { name: "Back to My Drive" }).click();
  await expect(
    page.getByRole("link", { name: "Work", exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Back to Home" }).click();
}

/**
 * Picks one of a note's actions: Move by the note's name, but on a phone,
 * and the others from More actions.
 */
export async function noteAction(
  page: Page,
  name: "Move" | "Move to trash",
): Promise<void> {
  const bar = page.getByRole("banner");
  if (name === "Move" && test.info().project.metadata.layout !== "phone") {
    await bar.getByRole("button", { name, exact: true }).click();
    return;
  }
  await bar.getByRole("button", { name: "More actions" }).click();
  await page
    .getByRole("dialog", { name: "More actions" })
    .getByRole("button", { name, exact: true })
    .click();
}

/**
 * Renames a note by its name in the app bar, as a click on it does, once the
 * note shows, as a person would: before the vault check that the note waits
 * for has answered, renaming asks first.
 */
export async function renameNote(
  page: Page,
  from: string,
  to: string,
): Promise<void> {
  await expect(page.locator(".markdown")).toBeAttached();
  await page.getByRole("banner").getByRole("button", { name: from }).click();
  const name = page.getByRole("textbox", { name: "Name" });
  await name.fill(to);
  await name.press("Enter");
}

/**
 * Starts editing the note's source, in Source: by the floating Edit, then
 * the switch over the note, on a phone, or else from the mode menu.
 */
export async function startEditing(page: Page): Promise<void> {
  if (test.info().project.metadata.layout === "phone") {
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByRole("button", { name: "Source", exact: true }).click();
    return;
  }
  await page
    .getByRole("banner")
    .getByRole("button", { name: /^(Visual|Source|Viewing)$/ })
    .click();
  await page
    .getByRole("menu", { name: "Mode" })
    .getByRole("menuitemradio", { name: "Source" })
    .click();
}

/**
 * Presses Enter in the source, where it leaves a blank line, and waits for
 * CodeMirror to take it.
 *
 * On iOS, CodeMirror lets WebKit make Enter's edit, reads it, then replays
 * the key, at most 50 ms later. A key typed before the replay is lost:
 * CodeMirror replays Enter in its place. Till then the page shows WebKit's
 * copy of the line, also active, then, once CodeMirror has read WebKit's
 * edit, the lines as they were. Only the replay leaves both one more blank
 * line at the end and a single active line.
 */
export async function pressEnter(page: Page): Promise<void> {
  const source = page.getByRole("textbox", { name: "Markdown source" });
  const lines = () =>
    source.evaluate((content) => {
      const rows = Array.from(content.querySelectorAll(".cm-line"));
      return {
        blankAtEnd:
          rows.length - 1 - rows.findLastIndex((row) => row.textContent !== ""),
        active: content.querySelectorAll(".cm-activeLine").length,
      };
    });
  const { blankAtEnd } = await lines();
  await page.keyboard.press("Enter");
  await expect.poll(lines).toEqual({ blankAtEnd: blankAtEnd + 1, active: 1 });
}

/**
 * Returns to reading, saving first: by Done on a phone, or else Viewing in
 * the mode menu.
 */
export async function stopEditing(page: Page): Promise<void> {
  const bar = page.getByRole("banner");
  if (test.info().project.metadata.layout === "phone") {
    await bar.getByRole("button", { name: "Done" }).click();
    return;
  }
  await bar.getByRole("button", { name: /^(Visual|Source)$/ }).click();
  await page
    .getByRole("menu", { name: "Mode" })
    .getByRole("menuitemradio", { name: "Viewing" })
    .click();
}

/**
 * Ticks the note's first task while editing, which leaves the change to
 * save, as one ticked while viewing does not: in the preview, which a phone
 * shows in turn with the source.
 */
export async function tickWhileEditing(page: Page): Promise<void> {
  await startEditing(page);
  if (test.info().project.metadata.layout === "phone") {
    await page.getByRole("button", { name: "Preview" }).click();
  } else {
    // Beside the source, which takes the tick once it has loaded.
    await expect(
      page.getByRole("textbox", { name: "Markdown source" }),
    ).toBeVisible();
  }
  // Beside the source, the tick shows once the source has it.
  const task = page.locator(".markdown").getByRole("checkbox").first();
  await task.click();
  await expect(task).toBeChecked();
}

/** How many notes have unsaved changes kept on the device. */
export function draftsKept(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const opening = indexedDB.open("drivemd");
        opening.onsuccess = () => {
          const database = opening.result;
          if (!database.objectStoreNames.contains("drafts")) {
            resolve(0);
            return;
          }
          const counting = database
            .transaction("drafts")
            .objectStore("drafts")
            .count();
          counting.onsuccess = () => {
            resolve(counting.result);
          };
        };
      }),
  );
}
