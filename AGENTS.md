# Working on fetch-interceptor

A published browser library with no runtime dependencies. The one rule that
outranks everything else: **observing a request never changes what the page
sends, receives, or catches.**

## Checking your work

- `pnpm verify` runs everything CI tests, in about 20 seconds.
- One unit file: `pnpm vitest run src/index.fetch.test.ts`
- One browser file: `pnpm test:e2e:browser demo`
- If Playwright cannot find its browser, do not install one. Set
  `CHROMIUM_PATH` to an existing binary (`/opt/pw-browsers/chromium` in Claude
  cloud sessions).
- Set `PORT` when several checkouts run browser tests at the same time.

Fix a bug by first writing a test that fails without the fix. Do not loosen an
existing assertion to get to green; if one is wrong, say so and explain why.
When a bug got past the tests, extend the exhaustive tests if they could have
found it: `src/index.exhaustive.test.ts` (start/stop order) and
`e2e/tests/xhr-exhaustive.browser.spec.ts` (XHR reuse).

## Things that look wrong but are not

- Unit tests use a mock XHR that fires no `readystatechange` and never changes
  `readyState`. Test event ordering in the browser suite.
- Chromium runs XHR listeners in registration order, even capture listeners,
  and can fire a second `load` when a handler reuses the XHR. `src/xhr.ts`
  depends on both facts.
- `stop()` leaves `fetch` alone when other code has wrapped it.
- After a failed `stop()`, the parts that were restored stay restored until the
  next interceptor starts.
- Streaming uploads fail in Chromium against the HTTP/1.1 fixture server, with
  or without this library. They are tested in Node.js.

The reasons are in `docs/adr/`. Add an ADR when you change one of them.

## Changing things

- Do not use `class` syntax in `src/`.
- A user-visible change needs a file in `.changeset/`. Merging to `main` starts
  the release workflow, so never edit `version` or `CHANGELOG.md` by hand.
- Behavior documented in `README.md` is also documented in `docs/README/`
  (`ja`, `ko`, `zh-CN`).
- Ask before changing the public API in `src/types.ts` or adding a dependency.
