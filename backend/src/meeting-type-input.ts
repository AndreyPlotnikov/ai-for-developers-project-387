import { z } from "zod";
import type { MeetingTypesCreateMeetingTypeBody } from "./generated/api.zod.js";

type MeetingTypeInputSchema = typeof MeetingTypesCreateMeetingTypeBody;

export function normalizedMeetingTypeInput(input: MeetingTypeInputSchema) {
  return input.extend({
    name: z.string().trim().pipe(input.shape.name),
    description: z
      .string()
      .trim()
      .pipe(input.shape.description.unwrap())
      .transform((description) => description || undefined)
      .optional(),
  });
}

export function meetingTypeFieldErrors(issues: z.ZodIssue[], input: MeetingTypeInputSchema) {
  const fieldErrors: Record<string, string> = {};
  for (const issue of issues) {
    const field = issue.path[0];
    if (field === "name" || field === "description" || field === "durationMinutes") {
      fieldErrors[field] = input.shape[field].description ?? "Неверное значение";
    }
  }
  return fieldErrors;
}
