import { contrast, luminance, token, touchScreen } from "./color.ts";
import {
  expect,
  draftsKept,
  folderLink,
  goHome,
  startEditing,
  tickWhileEditing,
  signIn,
  test,
  vault,
} from "./fake-google.ts";

test("renders a note as GitHub does, under the security policy", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/edit?id=plan");

  const note = page.locator(".markdown");
  await expect(
    note.getByRole("heading", { level: 1, name: "The plan" }),
  ).toBeVisible();
  await expect(note.getByRole("table").first()).toContainText("tea, cups");
  await expect(note.getByRole("table").last()).toContainText("Ada");
  // Named character references decode without an HTML sink, which Trusted
  // Types would refuse.
  await expect(note).toContainText("Tea & cups © Ada\u00a0Lovelace.");
  await expect(note.getByRole("checkbox")).toHaveCount(2);
  // GitHub strikes no checked task through.
  await expect(
    note.getByRole("listitem").filter({ hasText: "Find cups" }),
  ).toHaveCSS("text-decoration-line", "none");
  await expect(note.locator("pre code .hljs-keyword")).toHaveText("const");
  const docs = note.getByRole("link", { name: "the docs" });
  await expect(docs).toHaveAttribute("target", "_blank");
  await expect(docs).toHaveAttribute("rel", "noreferrer");
  // Images on other sites are links, never loaded.
  await expect(
    note.getByRole("link", { name: "Image: a chart" }),
  ).toHaveAttribute("href", "https://example.com/chart.png");
  await expect(note.locator('img[src^="http"]')).toHaveCount(0);
  // Relative links lead where their path does in Drive, once they come near
  // the screen.
  await note.getByText(/^Next:/).scrollIntoViewIfNeeded();
  await expect(note.getByText("nothing")).toHaveClass("unresolved");
  await expect(note.getByRole("link", { name: "a photo" })).toHaveAttribute(
    "href",
    "https://drive.google.com/file/d/photo/view",
  );
  await expect(note.getByRole("link", { name: "the archive" })).toHaveAttribute(
    "href",
    "/folder/archive",
  );
  // An image from Drive, read with the token and shown as an object URL.
  const photo = note.getByRole("img", { name: "The photo" });
  await photo.scrollIntoViewIfNeeded();
  await expect(photo).toHaveAttribute("src", /^blob:/);
  await expect
    .poll(() => photo.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBe(1);
  // Raw HTML, sanitized as on GitHub.
  await note.getByText("More").click();
  await expect(note.locator("details b")).toHaveText("Bold");
  await expect(note.locator("script, [onclick]")).toHaveCount(0);
  await expect(note).not.toContainText("hidden");
});

test("opens a note a relative link leads to", async ({ page }) => {
  await signIn(page);
  await page.goto("/edit?id=plan");

  const note = page.locator(".markdown");
  await note.getByText(/^Next:/).scrollIntoViewIfNeeded();
  await note.getByRole("link", { name: "the notes" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "notes.md" }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/edit\?id=notes#later$/);
  // Drive described it: the line under its name, which a phone leaves out.
  await expect(page.getByText(/^Last modified by/)).toBeAttached();
  // It opens at the heading the link names, below the app's header.
  const later = page
    .locator(".markdown")
    .getByRole("heading", { name: "Later" });
  await expect(later).toBeInViewport();
  const header = await page.locator("header.bar").boundingBox();
  const heading = await later.boundingBox();
  expect(heading?.y).toBeGreaterThanOrEqual(
    (header?.y ?? 0) + (header?.height ?? 0) - 1,
  );
});

test("checks a task and saves that change only", async ({ page, drive }) => {
  const before = String(drive.files.get("plan")?.content);
  await signIn(page);
  await page.goto("/edit?id=plan");

  // Ticked while viewing, a task saves at once.
  await page.locator(".markdown").getByRole("checkbox").first().check();
  await expect(page.getByRole("button", { name: "Saved" })).toBeVisible();
  await expect(
    page.locator(".markdown").getByRole("checkbox").first(),
  ).toBeChecked();
  expect(drive.writes).toEqual(["keep plan revision-1", "save plan"]);
  expect(String(drive.files.get("plan")?.content)).toBe(
    before.replace("- [ ] Boil water", "- [x] Boil water"),
  );
});

test("edits the source and saves it", async ({ page, drive }, info) => {
  const before = String(drive.files.get("plan")?.content);
  await signIn(page);
  await page.goto("/edit?id=plan");

  await startEditing(page);
  const source = page.getByRole("textbox", { name: "Markdown source" });
  // Front matter shows as YAML at the text's size, its keys dimmed as
  // Markdown's symbols are.
  const key = source.getByText("tags", { exact: true });
  await expect(key).toHaveCSS(
    "font-size",
    await source.evaluate((element) => getComputedStyle(element).fontSize),
  );
  await expect(key).toHaveCSS(
    "color",
    await source
      .getByText("#", { exact: true })
      .evaluate((element) => getComputedStyle(element).color),
  );
  await source.click();
  await page.keyboard.press("ControlOrMeta+End");
  // On iOS, CodeMirror waits for the keyboard's own Enter to reach the page
  // before it continues the line: the next key waits for the new line. Till
  // then the page shows WebKit's copy of the line, also active.
  const lines = source.locator(".cm-line");
  const count = await lines.count();
  await page.keyboard.press("Enter");
  await expect(lines).toHaveCount(count + 1);
  await expect(source.locator(".cm-activeLine")).toHaveCount(1);
  await page.keyboard.type("Green tea.");
  if (info.project.name.startsWith("iphone")) {
    await page.getByRole("button", { name: "Preview" }).click();
  }
  await expect(
    page.locator(".markdown p").filter({ hasText: "Green tea." }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();

  await expect(page.getByRole("button", { name: "Saved" })).toBeVisible();
  expect(String(drive.files.get("plan")?.content)).toBe(
    `${before}\nGreen tea.`,
  );
});

test("keeps one kind of line break whatever an input method types", async ({
  page,
  drive,
}) => {
  const notes = drive.files.get("notes");
  if (notes) notes.content = "one\ntwo\n";
  await signIn(page);
  await page.goto("/edit?id=notes");

  await startEditing(page);
  const source = page.getByRole("textbox", { name: "Markdown source" });
  await source.locator(".cm-line").first().click();
  await page.keyboard.press("End");
  // As an input method, or a phone keyboard typing copied text, inserts it.
  await page.keyboard.insertText("A\r\nB\rC\u0000");
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();

  await expect(page.getByRole("button", { name: "Saved" })).toBeVisible();
  expect(String(drive.files.get("notes")?.content)).toBe("oneA\nB\nC\ntwo\n");
});

test("formats the source from the keyboard toolbar on touch screens", async ({
  page,
  drive,
}, info) => {
  const notes = drive.files.get("notes");
  if (notes) notes.content = "one\ntwo\n";
  await signIn(page);
  await page.goto("/edit?id=notes");

  await startEditing(page);
  const source = page.getByRole("textbox", { name: "Markdown source" });
  await source.locator(".cm-line").nth(1).click();
  const toolbar = page.getByRole("toolbar", { name: "Formatting" });
  if (info.project.name === "desktop-chromium") {
    await expect(source).toBeFocused();
    await expect(toolbar).toHaveCount(0);
    return;
  }
  await expect(toolbar).toBeVisible();
  // Along the screen's bottom edge, where the keyboard would rise.
  const bar = await toolbar.boundingBox();
  expect((bar?.y ?? 0) + (bar?.height ?? 0)).toBe(page.viewportSize()?.height);
  const list = toolbar.getByRole("button", { name: "List" });
  expect((await list.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  // Each key's icon sits in its middle.
  for (const key of await toolbar.getByRole("button").all()) {
    const button = await key.boundingBox();
    const icon = await key.locator("svg").boundingBox();
    if (!button || !icon) throw new Error("Not shown");
    expect(icon.x + icon.width / 2).toBeCloseTo(button.x + button.width / 2, 0);
  }

  // Each key's menu, a row of icons, 4 px above the key and centered on it.
  const pick = async (name: string, item: string) => {
    const opener = toolbar.getByRole("button", { name });
    await opener.tap();
    const menu = toolbar.getByRole("menu", { name });
    const key = await opener.boundingBox();
    const shown = await menu.boundingBox();
    if (!key || !shown) throw new Error("Not shown");
    expect(shown.height).toBe(56);
    expect(shown.y + shown.height).toBeCloseTo(key.y - 4, 0);
    expect(shown.x + shown.width / 2).toBeCloseTo(key.x + key.width / 2, 0);
    await menu.getByRole("menuitemcheckbox", { name: item }).tap();
    await expect(menu).toBeHidden();
  };
  await pick("List", "Checkbox");
  await expect(source.locator(".cm-line").nth(1)).toHaveText("- [ ] two");
  await source.locator(".cm-line").first().click();
  await pick("Heading", "Heading 2");
  await expect(source.locator(".cm-line").first()).toHaveText("## one");
  // The keys and the menus left the focus, and the keyboard, with the editor.
  await expect(source).toBeFocused();
  await page.getByRole("button", { name: "Save", exact: true }).click();

  await expect(page.getByRole("button", { name: "Saved" })).toBeVisible();
  expect(String(drive.files.get("notes")?.content)).toBe("## one\n- [ ] two\n");
});

test("hides the note under the keyboard toolbar, down to the screen's bottom", async ({
  page,
  drive,
}, info) => {
  test.skip(
    info.project.name === "desktop-chromium",
    "A mouse has no keyboard toolbar",
  );
  const notes = drive.files.get("notes");
  if (notes) {
    notes.content = Array.from(
      { length: 80 },
      (_, line) => `line ${String(line + 1)}\n`,
    ).join("");
  }
  await signIn(page);
  await page.goto("/edit?id=notes");
  await startEditing(page);
  const source = page.getByRole("textbox", { name: "Markdown source" });
  await source.locator(".cm-line").first().click();
  const toolbar = page.getByRole("toolbar", { name: "Formatting" });
  await expect(toolbar).toBeVisible();

  // Its background runs on below it, down past the screen's bottom from
  // wherever it sits, as on the bars Safari floats over the keyboard, where
  // the page still shows: drawn as its shadow, which no API hit-tests.
  const { width = 0, height = 0 } = page.viewportSize() ?? {};
  const painted = await toolbar.evaluate((bar) => {
    const style = getComputedStyle(bar);
    const [x = NaN, y = NaN, blur = NaN, spread = NaN] = [
      ...style.boxShadow.matchAll(/(-?[\d.]+)px/g),
    ].map(([, length]) => Number(length));
    const box = bar.getBoundingClientRect();
    return {
      color: /^rgba?\([^)]*\)/.exec(style.boxShadow)?.[0],
      background: style.backgroundColor,
      blur,
      top: box.top + y - spread,
      below: box.bottom + y + spread - box.bottom,
      left: box.left + x - spread,
      right: box.right + x + spread,
      barTop: box.top,
    };
  });
  expect(painted.color).toBe(painted.background);
  expect(painted.color).toBe(await token(page, "--surface-container"));
  expect(painted.blur).toBe(0);
  expect(painted.top).toBe(painted.barTop);
  expect(painted.below).toBeGreaterThanOrEqual(height);
  expect(painted.left).toBeLessThanOrEqual(0);
  expect(painted.right).toBeGreaterThanOrEqual(width);
});

test("leaves the note's end clear of the keyboard toolbar", async ({
  page,
  drive,
}, info) => {
  test.skip(
    info.project.name === "desktop-chromium",
    "A mouse has no keyboard toolbar",
  );
  const notes = drive.files.get("notes");
  if (notes) {
    notes.content = Array.from(
      { length: 80 },
      (_, line) => `line ${String(line + 1)}\n`,
    ).join("");
  }
  await signIn(page);
  await page.goto("/edit?id=notes");
  await startEditing(page);
  const source = page.getByRole("textbox", { name: "Markdown source" });
  await source.locator(".cm-line").first().click();
  const toolbar = page.getByRole("toolbar", { name: "Formatting" });
  await expect(toolbar).toBeVisible();

  await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
  });
  // Down to the empty line after the last line break.
  await expect(source.getByText("line 80")).toBeVisible();
  const bar = await toolbar.boundingBox();
  if (!bar) throw new Error("Not shown");
  // CodeMirror draws its lines afresh as the page scrolls.
  await expect
    .poll(async () => {
      const line = await source.locator(".cm-line").last().boundingBox();
      return line ? line.y + line.height : Infinity;
    })
    .toBeLessThanOrEqual(bar.y);

  // The lines typed at the note's end stay above it too.
  await source.getByText("line 80").click();
  await page.keyboard.press("End");
  for (let line = 0; line < 6; line += 1) {
    await page.keyboard.press("Enter");
    // Once CodeMirror has taken the keyboard's Enter: till then WebKit's copy
    // of the line is active too.
    await expect(source.locator(".cm-activeLine")).toHaveCount(1);
    await expect
      .poll(async () => {
        const typed = await source.locator(".cm-activeLine").boundingBox();
        return typed ? typed.y + typed.height : Infinity;
      })
      .toBeLessThanOrEqual(bar.y);
  }
});

test("scrolls the line a first tap brings the keyboard toolbar over clear of it", async ({
  page,
  drive,
}, info) => {
  test.skip(
    info.project.name === "desktop-chromium",
    "A mouse has no keyboard toolbar",
  );
  const notes = drive.files.get("notes");
  if (notes) {
    notes.content = Array.from(
      { length: 80 },
      (_, line) => `line ${String(line + 1)}\n`,
    ).join("");
  }
  await signIn(page);
  await page.goto("/edit?id=notes");
  await startEditing(page);
  const source = page.getByRole("textbox", { name: "Markdown source" });
  await expect(source).toBeVisible();
  await expect(source).not.toBeFocused();

  // Where the toolbar shows once the editor has the focus.
  const height = page.viewportSize()?.height ?? 0;
  await page.touchscreen.tap(100, height - 20);
  const toolbar = page.getByRole("toolbar", { name: "Formatting" });
  await expect(toolbar).toBeVisible();
  const bar = await toolbar.boundingBox();
  if (!bar) throw new Error("Not shown");
  // Once the toolbar has settled, over 30 frames, which WebKit draws
  // slowly on a page at rest.
  await expect
    .poll(
      async () => {
        const line = await source.locator(".cm-activeLine").boundingBox();
        return line ? line.y + line.height : Infinity;
      },
      { timeout: 10_000 },
    )
    .toBeLessThanOrEqual(bar.y);
});

test("shows Find in note in the app bar on a phone, or under it, mid-note", async ({
  page,
  drive,
}, info) => {
  test.skip(
    info.project.name === "desktop-chromium",
    "A mouse has no keyboard toolbar",
  );
  const notes = drive.files.get("notes");
  if (notes) {
    notes.content = Array.from(
      { length: 80 },
      (_, line) => `line ${String(line + 1)}\n`,
    ).join("");
  }
  await signIn(page);
  await page.goto("/edit?id=notes");
  await startEditing(page);
  const source = page.getByRole("textbox", { name: "Markdown source" });
  await source.locator(".cm-line").first().click();
  await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight / 2);
  });
  await page
    .getByRole("toolbar", { name: "Formatting" })
    .getByRole("button", { name: "Find in note" })
    .click();

  const field = page.getByRole("textbox", { name: "Find" });
  await expect(field).toBeFocused();
  // Safari zooms in on a field whose text is smaller.
  await expect(field).toHaveCSS("font-size", "16px");
  // Drawn over the note's text, which runs under it.
  const onTop = await field.evaluate((input) => {
    const box = input.getBoundingClientRect();
    return (
      document.elementFromPoint(
        box.x + box.width / 2,
        box.y + box.height / 2,
      ) === input
    );
  });
  expect(onTop).toBe(true);
  const appBar = page.getByRole("banner");
  const bar = page.getByRole("search", { name: "Find in note" });
  if (info.project.metadata.layout === "phone") {
    // It holds the app bar alone, until it closes.
    await expect(appBar.getByRole("search")).toBeVisible();
    await expect(appBar.getByRole("button", { name: "Done" })).toBeHidden();
    await bar.getByRole("button", { name: "Close find" }).click();
    await expect(appBar.getByRole("button", { name: "Done" })).toBeVisible();
    return;
  }
  const [above, below] = await Promise.all([
    appBar.boundingBox(),
    bar.boundingBox(),
  ]);
  if (!above || !below) throw new Error("Not shown");
  expect(below.y).toBe(above.y + above.height);
});

test("saves with Ctrl+S, and follows a link with Ctrl+click in the source", async ({
  page,
  drive,
}, info) => {
  test.skip(
    info.project.name !== "desktop-chromium",
    "Keyboard and mouse shortcuts are for desktops",
  );
  const before = String(drive.files.get("plan")?.content);
  await signIn(page);
  await page.goto("/edit?id=plan");
  await startEditing(page);
  const source = page.getByRole("textbox", { name: "Markdown source" });
  await source.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("Tea.");

  // The device's user agent is Windows', whose command key is Ctrl, which
  // ControlOrMeta makes Cmd on a Mac. CodeMirror goes by the host's
  // navigator.platform instead, hence ControlOrMeta+End above.
  await page.keyboard.press("Control+s");
  await expect(page.getByRole("button", { name: "Saved" })).toBeVisible();
  expect(String(drive.files.get("plan")?.content)).toBe(`${before}Tea.`);

  await source.getByText("the notes", { exact: true }).click({
    modifiers: ["Control"],
  });
  await expect(
    page.getByRole("heading", { level: 1, name: "notes.md" }),
  ).toBeVisible();
  await expect(page.getByText(/^Last modified by/)).toBeVisible();
  await expect(page.locator(".markdown")).toBeAttached();
});

test("shows someone else's change at save, and overwrites it when asked", async ({
  page,
  drive,
}) => {
  await signIn(page);
  await page.goto("/edit?id=plan");
  // Once the note shows, someone else saves it.
  await expect(
    page.locator(".markdown").getByRole("checkbox").first(),
  ).toBeVisible();
  const plan = drive.files.get("plan");
  if (!plan) throw new Error("No plan");
  plan.content = `${String(plan.content)}\nTheir line.\n`;
  plan.revision = 2;
  // Ticked while viewing, a task saves at once, which finds their change.
  await page.locator(".markdown").getByRole("checkbox").first().check();
  await expect(
    page.getByRole("heading", {
      name: "Someone changed this file in Google Drive",
    }),
  ).toBeVisible();
  await expect(page.locator(".differences .cm-content")).toBeVisible();
  await expect(page.locator(".differences")).toContainText("Their line.");
  expect(drive.writes).toEqual([]);

  await page.getByRole("button", { name: "Overwrite with mine" }).click();
  // The banner stays until Drive holds the user's version.
  await expect
    .poll(() => drive.writes)
    .toEqual(["keep plan revision-2", "save plan"]);
  await expect(page.getByRole("button", { name: "Saved" })).toBeVisible();
  expect(String(drive.files.get("plan")?.content)).not.toContain("Their line.");
  expect(String(drive.files.get("plan")?.content)).toContain(
    "- [x] Boil water",
  );
});

test("folds the lines alike in the theme's colors, as the system's changes", async ({
  page,
  drive,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await signIn(page);
  await page.goto("/edit?id=plan");
  // Once the note shows, someone else saves it.
  await expect(
    page.locator(".markdown").getByRole("checkbox").first(),
  ).toBeVisible();
  const plan = drive.files.get("plan");
  if (!plan) throw new Error("No plan");
  plan.content = `${String(plan.content)}\nTheir line.\n`;
  plan.revision = 2;
  // Ticked while viewing, a task saves at once, which finds their change.
  await page.locator(".markdown").getByRole("checkbox").first().check();

  const folded = page.locator(".differences .cm-collapsedLines").first();
  await expect(folded).toContainText("unchanged lines");
  const colors = () =>
    folded.evaluate((bar) => {
      const style = getComputedStyle(bar);
      return {
        text: style.color,
        // Its color, or a gradient's, but not what it lets through.
        backgrounds: [
          style.backgroundColor,
          ...(style.backgroundImage.match(/rgba?\([^)]*\)/g) ?? []),
        ].filter((color) => !color.endsWith(", 0)")),
      };
    });
  const { text, backgrounds } = await colors();
  expect(backgrounds.length).toBeGreaterThan(0);
  for (const background of backgrounds) {
    // Dark on a touch screen; a computer keeps the light theme.
    expect(luminance(background) < 0.1).toBe(await touchScreen(page));
    expect(contrast(text, background)).toBeGreaterThanOrEqual(4.5);
  }

  await page.emulateMedia({ colorScheme: "light" });
  await expect
    .poll(async () => luminance((await colors()).text))
    .toBeLessThan(0.1);
  for (const background of (await colors()).backgrounds) {
    expect(luminance(background)).toBeGreaterThan(0.5);
  }
});

test("sets the differences in code type on a sheet, the folds centered", async ({
  page,
  drive,
}) => {
  await signIn(page);
  await page.goto("/edit?id=plan");
  // Once the note shows, someone else saves it.
  await expect(
    page.locator(".markdown").getByRole("checkbox").first(),
  ).toBeVisible();
  const plan = drive.files.get("plan");
  if (!plan) throw new Error("No plan");
  plan.content = `${String(plan.content)}\nTheir line.\n`;
  plan.revision = 2;
  // Ticked while viewing, a task saves at once, which finds their change.
  await page.locator(".markdown").getByRole("checkbox").first().check();

  const differences = page.locator(".differences .cm-editor");
  await expect(differences.locator(".cm-content")).toBeVisible();
  expect(
    await differences.evaluate((editor) => {
      const style = getComputedStyle(editor);
      const line = editor.querySelector(".cm-line");
      const text = line && getComputedStyle(line);
      return {
        background: style.backgroundColor,
        radius: style.borderTopLeftRadius,
        family: text?.fontFamily,
        size: text?.fontSize,
        height: text?.lineHeight,
        padding: text?.paddingLeft,
      };
    }),
  ).toMatchObject({
    background: await token(page, "--sheet"),
    radius: "12px",
    family: expect.stringMatching(/^"?Google Sans Code\b/),
    size: "14px",
    height: "22px",
    padding: "12px",
  });
  // The lines it removes start where the others do, with no gutter.
  const starts = await differences.evaluate((editor) =>
    [".cm-line", ".cm-deletedChunk .cm-deletedLine"].map((selector) => {
      const range = document.createRange();
      range.selectNodeContents(editor.querySelector(selector) ?? editor);
      return range.getClientRects()[0]?.left;
    }),
  );
  expect(starts[1]).toBe(starts[0]);
  await expect(differences.locator(".cm-gutters")).toHaveCount(0);
  const folded = differences.locator(".cm-collapsedLines").first();
  await expect(folded).toHaveText(/^\d+ unchanged lines$/);
  await expect(folded).toHaveCSS("text-align", "center");
});

test("keeps unsaved changes on the device across a reload", async ({
  page,
  drive,
}) => {
  await signIn(page);
  await page.goto("/edit?id=plan");
  await tickWhileEditing(page);
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeVisible();
  // Kept on the device half a second after the last change.
  await expect.poll(() => draftsKept(page)).toBe(1);

  await page.reload();
  await expect(
    page.getByText(/^You have unsaved changes to this note from /),
  ).toBeVisible();
  await page.getByRole("button", { name: "Restore" }).click();
  await expect(
    page.locator(".markdown").getByRole("checkbox").first(),
  ).toBeChecked();
  await page.getByRole("button", { name: "Save", exact: true }).click();

  await expect(page.getByRole("button", { name: "Saved" })).toBeVisible();
  expect(drive.writes).toEqual(["keep plan revision-1", "save plan"]);
});

test("lists a note with unsaved changes first on Home, then offers them back", async ({
  page,
  drive,
}) => {
  await signIn(page);
  await page.goto("/edit?id=plan");
  await tickWhileEditing(page);
  await expect.poll(() => draftsKept(page)).toBe(1);

  page.once("dialog", (dialog) => void dialog.accept());
  await goHome(page);
  const unsaved = page.getByRole("region", { name: "Unsaved changes" });
  await expect(page.getByRole("region").first()).toHaveAccessibleName(
    "Unsaved changes",
  );
  await expect(unsaved.getByRole("link")).toHaveText([/^plan\.md/]);
  await expect(vault(page)).toBeVisible();
  await unsaved.getByRole("link").click();
  await page.getByRole("button", { name: "Restore" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Saved" })).toBeVisible();

  await goHome(page);
  await expect(vault(page)).toBeVisible();
  await expect(unsaved).toHaveCount(0);
  expect(drive.writes).toEqual(["keep plan revision-1", "save plan"]);
});

test("signs out once the user agrees to discard unsaved changes", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/edit?id=plan");
  await tickWhileEditing(page);
  await expect.poll(() => draftsKept(page)).toBe(1);

  if (test.info().project.metadata.layout === "phone") {
    // A phone leaves the account to Home.
    page.once("dialog", (dialog) => void dialog.accept());
    await goHome(page);
  }
  await page.getByRole("button", { name: /^Account, / }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(
    page.getByRole("dialog", { name: "Discard unsaved changes?" }),
  ).toContainText("1 note has unsaved changes on this device.");
  await page.getByRole("button", { name: "Discard and sign out" }).click();

  await expect(
    page.getByRole("button", { name: "Sign in with Google" }),
  ).toBeVisible();
  expect(await draftsKept(page)).toBe(0);
});

test("asks before leaving a note with unsaved changes for another page", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/edit?id=plan");
  await tickWhileEditing(page);
  // The folder's link where the screen has one beside the note, or else a
  // link of the note's, to another page of the app, which a phone's preview
  // shows while editing, its bar then having no Back.
  const phone = test.info().project.metadata.layout === "phone";
  const away = phone
    ? page.locator(".markdown").getByRole("link", { name: "the archive" })
    : await folderLink(page, "Work");

  const refused = page.waitForEvent("dialog");
  void away.click();
  const asked = await refused;
  expect(asked.message()).toBe(
    "This note has unsaved changes. Leave it anyway?",
  );
  await asked.dismiss();
  await expect(page).toHaveURL(/\/edit\?id=plan$/);
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeVisible();

  page.once("dialog", (dialog) => void dialog.accept());
  await away.click();
  await expect(
    page.getByRole("heading", { level: 2, name: phone ? "Archive" : "Work" }),
  ).toBeVisible();
});
