## What and why

<!-- One or two sentences. What changes for a user or an operator, and why now. -->

## Checks

- [ ] `pnpm check:env` — any new environment variable is declared in the service contract
- [ ] Relevant `pnpm --filter <app> typecheck` / build passes
- [ ] Focused tests run for the changed path (name them)
- [ ] `AGENTS.md` / app guide updated if a repo-wide rule changed
- [ ] No secrets, `.env` files or generated credential files included

## Risk

- [ ] Touches a high-risk file listed in `AGENTS.md` (say which, and what you verified)
- [ ] Changes a cached or indexed route (say which tags/ISR behavior changed)
- [ ] Needs a deploy step beyond merge (migration, env key, worker restart)
- [ ] None of the above

## Deploy note

<!-- Delete if nothing outside the running code changes. Otherwise: which env key,
     migration, or service needs action, in what order. -->
