---
title: Isolate request inputs and patch ownership
status: accepted
date: 2026-12-25
---

# Isolate request inputs and patch ownership

Extends [Preserve observational interception across all failure paths](./2026-08-01-observational-interception.md).

## Context

Building the observed `Request` read inputs that can be read only once, so the original request failed or lost data. XHR listeners were bound to one request each, so reusing an XHR from its own handler lost the result. `stop()` overwrote wrappers that other code had installed later.

## Decision

- Inputs that can be read only once (stream bodies, header iterators) are split before either request uses them. All other arguments are forwarded unchanged.
- Each XHR has one record per `open()` and one shared terminal listener. Both are dropped once nothing is left to observe.
- Handlers of the page may run before ours. Reopening a finished XHR therefore completes its observation first, and a late failure event is credited to the exchange that failed. Capture listeners are not a substitute: Chromium does not run them first on an XHR.
- The orders in which these events and lifecycle calls can happen are enumerated by tests against the real code, instead of a separate formal model that could drift from it.
- A failed synchronous XHR fires no event, so its `cause` is a synthesized `ProgressEvent`. The original exception still reaches the caller.
- Every method is patched on its own and restored only while our replacement is still in place. Otherwise the replacement permanently delegates to the original, so a later `start()` cannot observe a request twice.
- `start()` installs whichever patches are missing, including after a failed `stop()`.

## Consequences

- After `stop()`, `globalThis.fetch` is the original only if nobody else has wrapped it.
- A non-standard async iterable body (Node.js only) still reaches the network, but the observed request does not contain it.
