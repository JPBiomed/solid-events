/** Events on a real Solid server: what a person does, and what is in the pod afterwards. */
import { expect, test } from "@playwright/test";
import { podOf, webIdOf } from "./accounts.mjs";
import { expectPrivate, listPod, readPod, readPodText, signIn } from "./pod-helpers.mjs";

const SCHEMA = "https://schema.org/";
const MOM = ["https://mapsofmaking.org/ns/mom#", "https://mapsofmaking.org/ns#"];
const EV = "https://w3id.org/solid-events/vocab#";

// Each test goes on from what the one before left in the pod: after a failure the rest is skipped.
test.describe.configure({ mode: "serial" });

test("an event goes from draft to published, in the pod as well as on the screen", async ({ page, request }) => {
  await page.goto("/");
  await signIn(page, "lab");
  await page.getByRole("link", { name: "New event" }).first().click();
  await page.getByLabel("What", { exact: true }).fill("Repair café");
  await page.getByLabel("Date").fill("2031-03-06");
  await page.getByLabel("From").fill("14:00");
  await page.getByLabel("To", { exact: true }).fill("17:00");
  await page.getByLabel("Where").fill("The library");
  await page.getByRole("button", { name: "Create draft" }).click();
  await expect(page.getByRole("heading", { name: "Repair café", level: 1 })).toBeVisible();

  expect(await listPod("lab", "events")).toContain("2031-03-06-repair-cafe.ttl");
  const path = "events/2031-03-06-repair-cafe.ttl";
  const draft = await readPod("lab", path);
  expect(draft.values("event", `${SCHEMA}name`)).toEqual(["Repair café"]);
  expect(draft.values("event", `${SCHEMA}startDate`)).toEqual(["2031-03-06T14:00:00+01:00"]);
  expect(draft.values("event", `${SCHEMA}organizer`)).toEqual([webIdOf("lab")]);
  expect(draft.values("place", `${SCHEMA}name`)).toEqual(["The library"]);

  // The app never sets access: a new event stays closed to everyone else.
  await expectPrivate(request, podOf("lab") + path);

  // The feed holds published events only.
  expect(await readPodText("lab", "events/events.ics")).not.toContain("Repair café");
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByRole("button", { name: "Back to draft" })).toBeVisible();
  const published = await readPod("lab", path);
  // The `mom:` address is being corrected (docs/data-model.md): accept either, but only one of them.
  expect(MOM.flatMap((ns) => published.values("event", `${ns}publicationStatus`))).toEqual(["published"]);
  expect(await readPodText("lab", "events/events.ics")).toContain("Repair café");
});

test("a task taken by someone is saved in the event's plan and survives a reload", async ({ page }) => {
  await page.goto("/");
  await signIn(page, "lab");
  await page.getByRole("link", { name: /Repair café/ }).first().click();
  await page.getByText("Add a task").click();
  await page.getByLabel("Task", { exact: true }).fill("Welcome desk");
  await page.getByRole("button", { name: "Add task" }).click();
  const task = page.getByRole("listitem").filter({ hasText: "Welcome desk" }).last();
  await task.getByLabel("Who").fill("Ada");
  await task.getByLabel("Who").blur();
  await expect(task.getByLabel("State")).toHaveValue("taken");

  const plan = "events/2031-03-06-repair-cafe/tasks.ttl";
  await expect.poll(async () => {
    const { store } = await readPod("lab", plan);
    return store.getObjects(null, `${EV}holderName`, null).map((o) => o.value);
  }).toEqual(["Ada"]);

  // The session comes back by itself, on the same event.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Repair café", level: 1 })).toBeVisible();
  await expect(page.getByLabel("Who")).toHaveValue("Ada");
});

test("signing in with a WebID works too, and one account never sees another's events", async ({ page }) => {
  await page.goto("/");
  await signIn(page, "visitor", webIdOf("visitor"));
  await expect(page.getByRole("link", { name: "New event" }).first()).toBeVisible();
  await expect(page.getByText("Repair café")).toHaveCount(0);
  expect(await listPod("visitor", "events")).toEqual([]);
});
