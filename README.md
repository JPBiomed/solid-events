# Events

The back office where a space (a library, makerspace or fab lab) plans its
events, shares the work with its community and keeps what it learns, in its
own Solid pod. Built for the Maps of Making events layer; first pilot: the
Maakbib libraries.

Brief: "PRD: Event management app". Pod layout (the `events/` folder) in
[docs/data-model.md](docs/data-model.md). The public part of each event is
read by the federated calendar (JPBiomed/solid-events-calendar), the map and
any calendar app; the shape is agreed between the two repos.

Built from [solid-kit](https://github.com/nicolasdb/solid-kit), via the
Inventory app. The kit's own guidance is in CLAUDE.md and docs/.

## What it does

- **Event list** with status: draft, published, needs a helper, cancelled,
  to close, closed. Coming up, drafts, past, and search.
- **Create from a template** in one step: what, when, where, pick a
  template; the tasks, checklists, reminder schedule and the notes from last
  time come with it. New events are drafts until published.
- **Templates**: tasks with a role and a checklist, the reminder schedule,
  notes. Three examples (repair café, open workshop, 3D printing intro) to
  start from.
- **Task board** on each event: open, taken, needs help, handed over, done,
  and who holds it. Saved as you change it.
- **Participants**: interested, going, cancelled, came, no-shows. Counts
  only, no names.
- **Lessons**: noted after the event, then added to the template with one
  tap (to a task's checklist, or as a note), so the next event starts with
  them.
- **Summary and report**: per event, and for a period as a table and a CSV
  for VLAIO and other funders.
- **Calendar feed**: `events/events.ics` is rewritten on every change, so
  anyone can subscribe once it is made public in Backoffice.
- **`?demo`**: the whole app on sample data, nothing read from or written to a pod.

## Not in this app (yet)

- **The Matrix bot** (create from the chat, one-tap task delegation,
  personal reminders, post-event questions, "who is in charge of food?").
  It is the PRD's main interface but runs server-side, in the existing map
  bot. This app keeps the schedule and writes the documents the bot reads
  and writes (docs/data-model.md, "The plan").
- **Publishing to UiTdatabank**: needs publiq API credentials and a server
  side to hold them.
- Links to rooms and activity sheets, skill matching, shared templates in a
  network pod, the network dashboard, volunteer history and badges, ticketing
  (PRD "Later").

## Run

```bash
npm install
npm run dev      # http://localhost:5173/?demo for sample data
npm run verify   # typecheck + tests + audit
npm run build && npx wrangler deploy   # one Cloudflare Worker, static only
```

### GitHub Pages

Every push to `main` is built and published at
`https://<owner>.github.io/solid-events/` by
`.github/workflows/pages.yml` (after `npm run verify` passes). Once per
repository, turn it on in Settings → Pages → Source: **GitHub Actions**.
Sign-in needs nothing more: the app registers with the pod provider from
whatever address it is opened at.

## Set up a space's pod (once, in Backoffice)

1. Sign in to Events with the space's account and create or import templates.
2. In Backoffice, make `events/` and `events/events.ics` readable by everyone,
   and keep `events/templates/` and each `events/<id>/` folder to the team
   (and the bot's identity).
3. Give the calendar the space's `events/` address (or list it in the space
   file as `ext_events`).
