import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  MeetingType,
  MeetingTypeAttemptResult,
  MeetingTypeInput,
} from "./generated/api.schemas.js";
import { withImmediateTransaction } from "./sqlite.js";

export const ownerName = "Андрей Плотников";

export class MeetingTypes {
  constructor(private readonly database: DatabaseSync) {
    database.exec(`
      CREATE TABLE IF NOT EXISTS meeting_types (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT,
        durationMinutes INTEGER NOT NULL
      ) STRICT;

      CREATE TABLE IF NOT EXISTS meeting_type_attempts (
        id TEXT PRIMARY KEY,
        meetingTypeId TEXT REFERENCES meeting_types(id),
        meetingTypeName TEXT,
        description TEXT,
        durationMinutes INTEGER
      ) STRICT;
    `);
    ensureAttemptSnapshotColumns(database);
  }

  create(input: MeetingTypeInput, attemptId?: string): MeetingType | undefined {
    if (attemptId === undefined) return this.insert(input);

    return this.withAttempt(attemptId, (id, existing) => {
      if (existing) return existing.status === "saved" ? existing.meetingType : undefined;
      const meetingType = this.insert(input);
      this.database
        .prepare(
          `INSERT INTO meeting_type_attempts
             (id, meetingTypeId, meetingTypeName, description, durationMinutes)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          meetingType.id,
          meetingType.name,
          meetingType.description ?? null,
          meetingType.durationMinutes,
        );
      return meetingType;
    });
  }

  update(id: string, input: MeetingTypeInput): MeetingType | undefined {
    return withImmediateTransaction(this.database, () => {
      const result = this.database
        .prepare(
          "UPDATE meeting_types SET name = ?, description = ?, durationMinutes = ? WHERE id = ?",
        )
        .run(input.name, input.description ?? null, input.durationMinutes, id);
      return Number(result.changes) === 0 ? undefined : this.get(id);
    });
  }

  checkAttempt(attemptId: string): MeetingTypeAttemptResult {
    return this.withAttempt(attemptId, (id, existing) => {
      if (existing) return existing;
      // Close the attempt before declaring it absent, even if its POST is still in flight.
      this.database.prepare("INSERT INTO meeting_type_attempts (id) VALUES (?)").run(id);
      return { status: "not_saved" };
    });
  }

  private withAttempt<T>(
    attemptId: string,
    resolve: (id: string, result: MeetingTypeAttemptResult | undefined) => T,
  ): T {
    return withImmediateTransaction(this.database, () => {
      const id = attemptId.toLowerCase();
      return resolve(id, this.getAttempt(id));
    });
  }

  private getAttempt(id: string): MeetingTypeAttemptResult | undefined {
    const row = this.database
      .prepare(
        `SELECT meetingTypeId, meetingTypeName, description, durationMinutes
         FROM meeting_type_attempts WHERE id = ?`,
      )
      .get(id);
    if (!row) return undefined;
    if (row.meetingTypeId === null) return { status: "not_saved" };

    const { meetingTypeId, meetingTypeName, description, durationMinutes } = row;
    if (
      typeof meetingTypeId !== "string" ||
      typeof meetingTypeName !== "string" ||
      (description !== null && typeof description !== "string") ||
      typeof durationMinutes !== "number"
    ) {
      if (typeof meetingTypeId === "string") {
        const legacyMeetingType = this.get(meetingTypeId);
        if (legacyMeetingType) return { status: "saved", meetingType: legacyMeetingType };
      }
      throw new Error("Invalid stored meeting type attempt");
    }
    const meetingType: MeetingType = {
      id: meetingTypeId,
      name: meetingTypeName,
      description: description ?? undefined,
      durationMinutes,
    };
    return { status: "saved", meetingType };
  }

  private insert(input: MeetingTypeInput): MeetingType {
    const meetingType = { ...input, name: input.name.trim(), id: randomUUID() };
    this.database
      .prepare(
        "INSERT INTO meeting_types (id, name, description, durationMinutes) VALUES (?, ?, ?, ?)",
      )
      .run(
        meetingType.id,
        meetingType.name,
        meetingType.description ?? null,
        meetingType.durationMinutes,
      );
    return meetingType;
  }

  list(): MeetingType[] {
    return this.database
      .prepare("SELECT id, name, description, durationMinutes FROM meeting_types ORDER BY rowid")
      .all()
      .map(readMeetingType);
  }

  get(id: string): MeetingType | undefined {
    const row = this.database
      .prepare("SELECT id, name, description, durationMinutes FROM meeting_types WHERE id = ?")
      .get(id);
    return row && readMeetingType(row);
  }
}

function readMeetingType(row: Record<string, unknown>): MeetingType {
  const { id, name, description, durationMinutes } = row;
  if (
    typeof id !== "string" ||
    typeof name !== "string" ||
    (description !== null && typeof description !== "string") ||
    typeof durationMinutes !== "number"
  ) {
    throw new Error("Invalid stored meeting type");
  }
  return { id, name, description: description ?? undefined, durationMinutes };
}

function ensureAttemptSnapshotColumns(database: DatabaseSync) {
  const columns = database.prepare("PRAGMA table_info(meeting_type_attempts)").all();
  const existing = new Set(columns.map((column) => column.name));
  for (const [name, type] of [
    ["meetingTypeName", "TEXT"],
    ["description", "TEXT"],
    ["durationMinutes", "INTEGER"],
  ]) {
    if (!existing.has(name)) {
      database.exec(`ALTER TABLE meeting_type_attempts ADD COLUMN ${name} ${type}`);
    }
  }
  // Fill empty snapshots on every start: a previous start may have added the
  // columns and stopped before this update. Write only when needed, so a
  // read-only database still opens.
  const unfilled = database
    .prepare(
      `SELECT 1 FROM meeting_type_attempts
       WHERE meetingTypeId IS NOT NULL AND (meetingTypeName IS NULL OR durationMinutes IS NULL)
       LIMIT 1`,
    )
    .get();
  if (!unfilled) return;
  database.exec(`
    UPDATE meeting_type_attempts
    SET meetingTypeName = (
          SELECT name FROM meeting_types WHERE meeting_types.id = meeting_type_attempts.meetingTypeId
        ),
        description = (
          SELECT description FROM meeting_types WHERE meeting_types.id = meeting_type_attempts.meetingTypeId
        ),
        durationMinutes = (
          SELECT durationMinutes FROM meeting_types WHERE meeting_types.id = meeting_type_attempts.meetingTypeId
        )
    WHERE meetingTypeId IS NOT NULL
      AND (meetingTypeName IS NULL OR durationMinutes IS NULL)
  `);
}

export type MeetingTypeEnv = { Variables: { meetingTypes: MeetingTypes } };
