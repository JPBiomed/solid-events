# Events data model

Everything lives in the signed-in account's pod (for a space, the space's own
account) under `<pod root>/events/`:

| Document | Holds | Who should read it |
|---|---|---|
| `events/<id>.ttl` | one event, subject `#event` (+ `#place`, `#offer`) | the public, once published |
| `events/<id>/tasks.ttl` | that event's tasks, reminders, head counts and lessons | the space team, volunteers, the Matrix bot |
| `events/templates/<id>.ttl` | a template, subject `#template` | the space team (the network, if shared) |
| `events/events.ics` | the published events as iCalendar, rewritten on every event change | the public |

`<id>` is `<yyyy-mm-dd>-<slug>` from the date and title at creation, with
`-2`, `-3`… if taken. **It is never renamed** when the date or title
changes, so every link to the event keeps working. Read the date from the
triples, never from the file name.

**Only `*.ttl` directly in `events/` are events.** Everything private sits in
sub-folders, so a reader can list `events/` and read only the event files.

**The app never sets access** (Backoffice's job). The intended setup, done
once per space in Backoffice: `events/` and `events/events.ics` readable by
the public; `events/*/` and `events/templates/` only by the team.
`mom:publicationStatus` says whether an event is meant to be public; readers
skip drafts even if they can read them.

**Found through the type index.** After an event is saved, the app adds
`events/` to the pod's private type index (`src/lib/typeIndex.ts`,
[ADR 013](adr/013-type-index-says-what-is-where.md)): class `schema:Event`,
standard `https://mapsofmaking.org/ns/standards/event/1`.

Prefixes: `schema:` <https://schema.org/>, `dct:` <http://purl.org/dc/terms/>,
`mom:` <https://mapsofmaking.org/ns/mom#> (the Maps of Making ontology; events
saved before December 2026 use the placeholder `https://mapsofmaking.org/ns#`,
which readers should still accept and which the next save replaces), `ev:` <https://w3id.org/solid-events/vocab#> (this
app's own terms; only ever added, never renamed).

## The event: shared with the federated calendar

The public shape below is agreed with the calendar app
(JPBiomed/solid-events-calendar, PRD "Federated calendar app"). **Change it
there and here together.**

`#event` a `schema:Event`.

| Field | Predicate | Notes |
|---|---|---|
| title | `schema:name` | required |
| start, end | `schema:startDate`, `schema:endDate` | `xsd:dateTime` **with offset**, local time: `2026-12-12T14:00:00+01:00` |
| status | `schema:eventStatus` | `schema:EventScheduled`, `EventCancelled`, `EventPostponed`, `EventRescheduled`, `EventMovedOnline`. Editing the date of a published event sets `EventRescheduled` |
| publication | `mom:publicationStatus` | `"draft"`, `"published"`, `"closed"` (past and wrapped up; still shown as past) |
| description | `schema:description` | |
| place | `schema:location` → `#place` a `schema:Place`, `schema:name` (always present), `schema:address` (text) | |
| space on the map | `mom:space` | the space's IRI, when known |
| sign-up link | `schema:url` | |
| ages | `schema:typicalAgeRange` | `"10-14"`, `"12+"` |
| free | `schema:isAccessibleForFree` | written only when said |
| price | `schema:offers` → `#offer` a `schema:Offer`, `schema:price` (string), `schema:priceCurrency "EUR"` | |
| activities | `schema:keywords` | comma-separated |
| machines, tools | `mom:machine` | IRIs, such as Inventory items |
| picture | `schema:image` | |
| organiser | `schema:organizer` | the WebID that created it; written once |
| freshness | `schema:dateModified` | every write; the calendar reads it |
| template | `ev:template` | the template it was made from |
| when, by whom | `dct:created` (once), `dct:modified` | |

**Saving replaces only these predicates** on `#event`; `#place` and
`#offer` are rewritten whole. Any other triple on `#event` (a UiTdatabank
id, the bot's notes, types another app adds) is kept.

## The plan: `events/<id>/tasks.ttl`

Written by this app **and by the Matrix bot**. Every change is one Thing (a
task, a reminder, a lesson, the counts): read fresh, change that Thing, save
the difference. Neither writer rewrites the document.

| Thing | Type | Predicates |
|---|---|---|
| `#plan` | `ev:Plan` | `ev:forEvent` (the `#event`), `ev:template`, `ev:notes` (the template's notes, one per line) |
| `#task-<random>` | `ev:Task` | `schema:name`, `schema:description` (the role), `ev:checklist` (one step per line), `schema:position`, `ev:taskState` (`ev:Open`, `ev:Taken`, `ev:NeedsHelp`, `ev:HandedOver`, `ev:Done`), `ev:holderName` (a name or Matrix id), `schema:agent` (their WebID, when known) |
| `#reminder-<random>` | `ev:Reminder` | `ev:offsetDays` (−14 is two weeks before, 1 the day after), `ev:audience` (`ev:openTasks`, `ev:taskHolders`, `ev:crew`, `ev:participants`), `schema:text`, `ev:sentAt` (written by the sender) |
| `#attendance` | `ev:Attendance` | `ev:interested`, `ev:going`, `ev:cancelled`, `ev:attended`, `ev:noShows` (integers) |
| `#lesson-<random>` | `ev:Lesson` | `schema:text`, `ev:aboutTask` (a task's name), `ev:byName`, `ev:lessonState` (`"proposed"`, `"applied"`, `"dismissed"`), `dct:created` |

The PRD's *commitment* ("who took what") is the task's holder and state, not
a separate Thing: one task has one holder at a time, and a hand-over is a
state change. If commitments are later copied to the volunteer's own pod (an
open PRD question), they point back at the task's IRI.

**Head counts, not people.** Who said "going" is personal data. The app keeps
only counts; if the bot keeps individual `schema:RsvpAction`s it puts them in
Things of its own, and the app ignores them.

"Needs a helper" is never stored: it is a published, upcoming event with a
task that is open, needs help or was handed over.

## Templates: `events/templates/<id>.ttl`

`#template` an `ev:EventTemplate`: `schema:name`, `ev:eventTitle`,
`schema:description`, `ev:durationMinutes`, `schema:keywords`, `ev:notes`
(one per line), `dct:modified`, `ev:part` → each `#task-<n>` (`ev:Task`
without state or holder) and `#reminder-<n>` (`ev:Reminder`).

A template is written whole: only the space team edits it, here or by
approving a lesson. An approved lesson about a task is added to that task's
checklist; any other lesson becomes a note.

## The feed: `events/events.ics`

Published and closed events with a start, drafts never. `UID` is the event's
document IRI, so calendar apps update rather than duplicate. Times in UTC; no
recurrence.

## Links into the app

Hash routes: `#/` (coming up), `#/drafts`, `#/past`, `#/all?q=`,
`#/event/<id>`, `#/event/<id>/edit`, `#/new?template=<template IRI>&title=`,
`#/templates`, `#/templates/new`, `#/template/<id>`, `#/report?from=&to=`.
The bot can link to `#/event/<id>` (sign-in keeps the route).
