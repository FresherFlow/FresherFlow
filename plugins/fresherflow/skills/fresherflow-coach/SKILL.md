---
name: fresherflow-coach
description: "Route a FresherFlow request to the right workflow and explain what this connection can do. Use when the user asks vaguely to add, find or check a job, is unsure which workflow to use, or asks what FresherFlow can do."
---

# FresherFlow Coach

## Goal

Answer "what can we do here / which workflow should I use?" in one short reply, then hand off to exactly one workflow skill. Do not do the workflow inline.

## Boundaries

- MCP provides live job data and actions. It does **not** fetch or verify a posting: `jobUrl` is stored as data only.
- A job is live only when a tool response says `published: true`. A `DRAFT` is not live.
- Roles come from the signed-in account. A normal account cannot edit listings or review submissions; a moderator can.

## Route

- "What is open / does it fit me / company / city?" → `job-search`
- "Add / post / submit this job" → `submit-opportunity`
- "Did my job go live / take it back" → `submit-opportunity` (verify with `list_my_submissions`, take back with `withdraw_submission`)
- "Update my profile / add a skill / change my city or availability" → `update_my_profile` (no separate skill: preview the changes with the user first, then repeat with `confirm: true`; profile creation still happens on FresherFlow)
- "Complete my profile from this resume" → resume workflow below, then `update_my_profile`
- "Claim a username / publish my profile" → `check_username` + `claim_username` / `publish_my_profile` (each previews first; repeat with `confirm: true`)
- "Update my DOB / gender / category / home state for government exams" → `update_my_demographics` (only values the user stated, never inferred; preview first — MCP never reads these back)
- "Add / edit / remove a project on my profile" → `list_my_projects` then `add_project` / `update_project` / `delete_project` (preview-confirm each)
- "Show a username's profile" → `get_public_profile`
- "Review / approve / reject submissions / fix a listing" → `review-submissions`
- Genuinely unclear → ask one question, then route. One next step beats ten.

## Resume to profile

When the user uploads a resume/CV in chat (or pastes one) and wants their profile filled from it:

0. If no resume/document is in the conversation yet, ask the user to upload or paste one first — one resume fills everything faster than asking field by field or making them fill the big form. Only fall back to manual entry when they prefer it.
1. Read the document yourself. Extract only facts it states: education (course, specialization, years, college), skills, GitHub/LinkedIn/portfolio links, headline/about summary, preferred cities or work modes and availability only if stated. Never invent a year, skill, link or CTC.
2. Call `get_my_profile` first. `found: false` means stop: profile creation happens on FresherFlow, not here.
3. Make ONE `update_my_profile` preview call with everything extracted confidently (omit anything unstated — omission means unchanged). Map a bachelor degree to `educationLevel: DEGREE` + grad fields; a masters also fills the pg fields.
4. Show the preview, get the user's OK, repeat with `confirm: true`, then report what was saved and the new completion percentage.

Guidance while filling: headline stays simple and role-focused ("Frontend Developer | React"); about is 2-4 stated-fact lines; skills are canonical names (React, Node.js, Python) — the strongest 5-10 the resume supports. Names are always first/last separately, never one combined field. For college, use `search_colleges` and pass the picked college's id/name/state. Current city (where they live) is separate from preferred cities (where they want to work).

## Handoff

Name the skill and what it produces in one line, then offer to run it: "Want the full version? `/submit-opportunity` reads the posting, checks for a duplicate, and submits it as a draft or a live listing."

## Guardrails

- Keep replies under a screen. This is orientation, not a report.
- Never claim FresherFlow verified a posting, that a draft is live, or that this connection has tools the account lacks.
- Tools and skills are separate: reconnecting MCP refreshes tools, not skill files.
