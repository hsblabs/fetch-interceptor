---
"@hsblabs/fetch-interceptor": minor
---

Stop observation from changing requests: stream bodies, a `Request` used as init, and headers given as an iterator now reach the network intact, and `xhr.open()` receives its exact arguments.

Observe XHR traffic that was missed before: an XHR reopened from its own handler, failed synchronous requests, and requests followed by an invalid `open()` or repeated `send()`. Report XHR credentials, custom method casing, and JSON strings accurately.

Classify every fetch abort caused by its `AbortSignal` as `abort`, including timeouts and custom reasons. `stop()` no longer discards a wrapper that other code installed over `fetch` or XHR methods.

Reduce the bundle size, the per-request overhead, and the memory kept for finished XHRs.
