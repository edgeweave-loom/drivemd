import react from "@vitejs/plugin-react";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { appVersion } from "./build-version.ts";
import firebase from "./firebase.json" with { type: "json" };
import pkg from "./package.json" with { type: "json" };

// The OAuth client authorizes http://localhost:5173 and no other local origin.
const port = 5173;

// The preview serves the build with the headers Hosting sends for every path,
// the security policy included, so that the end-to-end tests run under them.
// Hosting's first rule holds them, as src/security-headers.test.ts checks.
const headers = Object.fromEntries(
  firebase.hosting.headers
    .find(({ source }) => source === "**")
    ?.headers.map(({ key, value }) => [key, value]) ?? [],
);

// The browser build of this entity decoder, which the Markdown parser uses,
// decodes through innerHTML: Trusted Types refuse that, and every note with
// "&amp;" would fail to render. Its other build looks entities up in a table.
const entities = fileURLToPath(
  new URL(
    "node_modules/decode-named-character-reference/index.js",
    import.meta.url,
  ),
);

// CI builds production from main; every other build is a beta.
const release = appVersion(
  pkg.version,
  process.env.GITHUB_REF === "refs/heads/main",
  (...args) =>
    execFileSync("git", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim(),
);

export default defineConfig({
  plugins: [
    react(),
    {
      // The version Hosting serves, which an open page compares with its own
      // to offer a new one (src/new-version.ts). Hosting serves it, as the
      // app's page, without letting the browser keep it.
      name: "version-file",
      generateBundle() {
        this.emitFile({
          type: "asset",
          fileName: "version.json",
          source: JSON.stringify({ version: release }),
        });
      },
    },
  ],
  define: { __APP_VERSION__: JSON.stringify(release) },
  resolve: {
    alias: [
      { find: /^decode-named-character-reference$/, replacement: entities },
    ],
  },
  server: { port, strictPort: true },
  preview: { port, strictPort: true, headers },
  build: {
    // The security policy loads nothing from a data: address, which Vite
    // would otherwise make of a file under 4 KB, such as a font's subset.
    assetsInlineLimit: 0,
    rolldownOptions: {
      // The about page, which the Marketplace listing links to, is a page of
      // its own, readable without signing in; its one script brings the
      // Close button.
      input: ["index.html", "about.html"].map((page) =>
        fileURLToPath(new URL(page, import.meta.url)),
      ),
      output: {
        codeSplitting: {
          // The viewer's three largest libraries load beside it, each in a
          // chunk of its own that browsers keep across releases.
          groups: [
            {
              name: "highlight",
              test: /node_modules\/(highlight\.js|lowlight)\//,
            },
            { name: "html", test: /node_modules\/(hast-util-raw|parse5)\// },
            { name: "yaml", test: /node_modules\/yaml\// },
          ],
        },
      },
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["src/test/setup.ts"],
    // The design tokens, which a test imports for the colors jsdom computes
    // from them; other styles stay out of the tests.
    css: { include: [/\/src\/tokens\.css$/] },
    coverage: {
      include: ["src/**/*.{ts,tsx}", "live/grant.ts"],
      exclude: ["src/main.tsx", "src/test/**"],
      thresholds: {
        lines: 95,
        functions: 95,
        statements: 95,
        branches: 90,
        // These modules handle full-Drive tokens, or the bytes written back
        // to Drive: every branch is tested.
        "{src/{auth,drive,save,session,storage,text},live/grant}.ts": {
          100: true,
        },
      },
    },
  },
});
