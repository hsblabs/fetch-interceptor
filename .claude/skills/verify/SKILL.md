---
name: verify
description: Confirm that a change to fetch-interceptor works, in Node.js and a real browser. Use before committing a change to src/ or e2e/, or when asked whether something works.
---

# Verify a change

1. In a fresh checkout, run `pnpm install --frozen-lockfile`.
2. Run `pnpm verify`. If Playwright cannot find its browser, run
   `CHROMIUM_PATH=/opt/pw-browsers/chromium pnpm verify`, or use another
   installed Chromium.
3. For a bug fix, prove that the new test detects the bug. Run it against the
   version before the fix, in a separate worktree so that your work stays put:

   ```sh
   dir=$(mktemp -d)
   git worktree add --detach "$dir" origin/main
   ln -s "$PWD/node_modules" "$dir/node_modules"
   cp src/index.*.test.ts src/index.test-support.ts "$dir/src/"
   (cd "$dir" && pnpm vitest run)   # the new test must fail here
   git worktree remove --force "$dir"
   ```

4. For a change to the demo, run `pnpm demo`, open
   `http://127.0.0.1:4173/demo` with Playwright, and look at screenshots in
   light and dark, at 900 px and 390 px wide. Drive it by role: buttons `fetch`
   and `XHR`, the latency slider, and the checkbox that turns interception on.
   Clicking a moving `.packet`, or pressing Escape, aborts a request. Stop the
   server when you are done.
5. Report what you ran and its result. Name anything you could not run.

A browser test that fails once and passes on a second run is a bug to explain,
not to retry. Reproduce it with `--repeat-each 10`.
