import { createFactory } from "hono/factory";
import { zValidator } from "../generated/api.validator.js";
import type { MeetingTypesUpdateMeetingTypeContext } from "../generated/api.context.js";
import {
  MeetingTypesUpdateMeetingTypeParams,
  MeetingTypesUpdateMeetingTypeBody,
  MeetingTypesUpdateMeetingTypeResponse,
} from "../generated/api.zod.js";
import { meetingTypeFieldErrors, normalizedMeetingTypeInput } from "../meeting-type-input.js";
import type { MeetingTypeEnv } from "../meeting-types.js";

const factory = createFactory<MeetingTypeEnv>();

export const meetingTypesUpdateMeetingTypeHandlers = factory.createHandlers(
  zValidator("param", MeetingTypesUpdateMeetingTypeParams),
  zValidator("json", normalizedMeetingTypeInput(MeetingTypesUpdateMeetingTypeBody), (result, c) => {
    if (result.success) return;
    return c.json(
      {
        fieldErrors: meetingTypeFieldErrors(result.error.issues, MeetingTypesUpdateMeetingTypeBody),
      },
      400,
    );
  }),
  zValidator("response", MeetingTypesUpdateMeetingTypeResponse),
  async (c: MeetingTypesUpdateMeetingTypeContext<MeetingTypeEnv>) => {
    try {
      const { id } = c.req.valid("param");
      const meetingType = c.var.meetingTypes.update(id, c.req.valid("json"));
      return meetingType ? c.json(meetingType) : c.json({ message: "Тип встречи не найден" }, 404);
    } catch (error) {
      console.error("Could not update meeting type", error);
      return c.json({ code: "not_saved", message: "Не удалось сохранить тип встречи" }, 503);
    }
  },
);
