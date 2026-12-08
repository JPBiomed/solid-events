import { describe, expect, it } from "vitest";
import { EXAMPLES } from "../examples";
import { remindersToText, tasksToText, textToReminders, textToTasks } from "./templates";

describe("template text", () => {
  it("round-trips tasks and reminders through the editor's text", () => {
    const tpl = EXAMPLES[0];
    expect(textToTasks(tasksToText(tpl.tasks)).map(({ name, role, checklist }) => ({ name, role, checklist })))
      .toEqual(tpl.tasks.map(({ name, role, checklist }) => ({ name, role, checklist })));
    expect(textToReminders(remindersToText(tpl.reminders)).map(({ offsetDays, audience, message }) => ({ offsetDays, audience, message })))
      .toEqual(tpl.reminders.map(({ offsetDays, audience, message }) => ({ offsetDays, audience, message })));
  });

  it("reads a reminder typed loosely", () => {
    expect(textToReminders("+1 holders thanks")[0]).toMatchObject({ offsetDays: 1, audience: "taskHolders", message: "thanks" });
  });
});
