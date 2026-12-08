/** Invented events for `?demo`. Nothing is read from or written to a pod. */
import { addDays, emptyEvent } from "./model";
import { EXAMPLES } from "./examples";
import type { EventStore } from "./store";

const at = (days: number, h: number, m = 0) => {
  const d = addDays(new Date(), days);
  d.setHours(h, m, 0, 0);
  return d;
};

export async function seedDemo(store: EventStore): Promise<void> {
  const [repair, workshop, printing] = await Promise.all(EXAMPLES.map((t) => store.saveTemplate(t)));
  const place = { placeName: "Library, maker corner", placeAddress: "Kouter 1, 9000 Gent" };

  const cafe = await store.createEvent({ ...emptyEvent(), ...place, title: "Repair café", description: repair.description, start: at(4, 14), end: at(4, 17), free: true, keywords: ["repair"] }, repair);
  await store.saveEvent({ ...cafe, publication: "published" });
  const cafePlan = (await store.load()).plans.get(cafe.id)!;
  const holders = ["Ana", "Joris", "", "Fatima", "", "Lien"];
  for (const [i, t] of cafePlan.tasks.entries()) if (holders[i]) await store.saveTask(cafePlan, { ...t, state: "taken", holder: holders[i] });
  await store.saveAttendance(cafePlan, { interested: 18, going: 11, cancelled: 1, attended: 0, noShows: 0 });

  await store.createEvent({ ...emptyEvent(), ...place, title: "3D printing for beginners", description: printing.description, start: at(11, 14), end: at(11, 16), ageRange: "10-14", free: true, keywords: ["3D printing"] }, printing);

  const open = await store.createEvent({ ...emptyEvent(), ...place, title: "Open workshop", start: at(-6, 10), end: at(-6, 13), free: true }, workshop);
  await store.saveEvent({ ...open, publication: "published" });
  const openPlan = (await store.load()).plans.get(open.id)!;
  for (const [i, t] of openPlan.tasks.entries()) await store.saveTask(openPlan, { ...t, state: "done", holder: ["Ana", "Wout", "Ana"][i] ?? "Ana" });
  await store.saveAttendance(openPlan, { interested: 14, going: 9, cancelled: 0, attended: 8, noShows: 1 });
  await store.saveLesson(openPlan, { id: "", text: "Put the laser cutter booking sheet at the door.", task: "Host", by: "Ana", state: "proposed" });
  await store.saveLesson(openPlan, { id: "", text: "Start at 10:30: nobody came before then.", task: "", by: "Wout", state: "proposed" });
}
