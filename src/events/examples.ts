/**
 * Starter templates a space can add in one tap and then make its own. The
 * PRD leaves "which reminder schedule should the first templates carry" open:
 * these follow the example schedule in the Events on Maps of Making deck
 * (2 weeks, 1 week, 2 days, the day, the day after) and are meant to be edited.
 */
import { emptyTemplate, type Reminder, type Task, type Template } from "./model";

const task = (name: string, role: string, checklist: string[]): Task => ({
  id: "", name, role, checklist, position: 0, state: "open", holder: "", holderWebId: "",
});

const rem = (offsetDays: number, audience: Reminder["audience"], message: string): Reminder => ({ id: "", offsetDays, audience, message });

const SCHEDULE: Reminder[] = [
  rem(-14, "openTasks", "Open tasks are posted to the community, one button each."),
  rem(-7, "openTasks", "Tasks still open are posted again."),
  rem(-2, "taskHolders", "Each task holder gets their checklist. Participants confirm."),
  rem(0, "crew", "Who does what, sent to the whole crew in the morning."),
  rem(1, "taskHolders", "Thanks, and two short questions to each task holder."),
];

export const EXAMPLES: Template[] = [
  {
    ...emptyTemplate(),
    name: "Repair café",
    title: "Repair café",
    description: "Bring something broken and fix it together with our volunteers. Free, all ages.",
    durationMinutes: 180,
    keywords: ["repair"],
    tasks: [
      task("Welcome", "Greets visitors, notes what they bring, sends them to the right table.", ["Sign-in sheet at the door", "Queue numbers", "Ask permission for photos"]),
      task("Logistics", "Sets up and clears the room.", ["Tables and power strips ready 30 minutes before", "At least four extension cords", "Coffee and cups"]),
      task("Electronics repair", "Repairs lamps, radios and small appliances.", ["Soldering station and multimeter", "Safety check before plugging in"]),
      task("Textile repair", "Mends clothes and bags.", ["Sewing machine and threads", "Patches and buttons"]),
      task("Promotion", "Tells the neighbourhood.", ["Post on the space's channels two weeks before", "Poster at the library desk"]),
      task("Report", "Counts visitors and repairs for the report.", ["Count visitors", "Count items repaired, and not repaired"]),
    ],
    reminders: SCHEDULE,
    notes: ["Open sign-ups two weeks before, not one."],
  },
  {
    ...emptyTemplate(),
    name: "Open workshop",
    title: "Open workshop",
    description: "Come and make: the machines are open, a host helps you get started.",
    durationMinutes: 180,
    keywords: ["open workshop"],
    tasks: [
      task("Host", "Opens the space, welcomes people, explains the house rules.", ["Keys", "House rules on the wall", "First-aid kit checked"]),
      task("Machine coach", "Helps people use the machines safely.", ["Machines switched on and checked", "Safety glasses out"]),
      task("Closing", "Cleans up and closes.", ["Machines off", "Floor swept", "Lights off and door locked"]),
    ],
    reminders: [SCHEDULE[0], SCHEDULE[2], SCHEDULE[4]],
    notes: [],
  },
  {
    ...emptyTemplate(),
    name: "3D printing intro",
    title: "3D printing for beginners",
    description: "Design a small object and print it. No experience needed.",
    durationMinutes: 120,
    keywords: ["3D printing"],
    tasks: [
      task("Teacher", "Leads the session.", ["Slides or activity sheet", "Example prints to pass around"]),
      task("Printer prep", "Gets the printers ready.", ["Filament loaded", "Beds levelled", "A test print the day before"]),
      task("Helper", "Helps participants at their laptops.", ["Laptops charged", "Tinkercad accounts or guest links"]),
    ],
    reminders: SCHEDULE,
    notes: [],
  },
];
