# @fresherflow/og

One OG card system for the site, jobs and companies.

- `@fresherflow/og` — pure satori element builders and brand tokens. No
  renderer dependency, safe to import from Next.js route handlers.
- `@fresherflow/og/render` — `renderOgPng()` plus the bundled Inter fonts and
  the white runner mark. Node-only; used by the worker (and later the API).

The web preview at `/dev/og-preview` renders the same builders through
`next/og`, so a design change is reviewed before the worker writes anything.