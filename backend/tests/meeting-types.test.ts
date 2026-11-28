import { randomUUID } from "node:crypto";
import { mkdtempDisposableSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { createApp } from "../src/app.js";

test("a new meeting type appears in the catalog and can be opened by ID", async () => {
  using database = new DatabaseSync(":memory:");
  const app = createApp(database);
  const created = await app.request("/api/meeting-types", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "  Консультация  ", durationMinutes: 30 }),
  });

  expect(created.status).toBe(201);
  const meetingType = await created.json();
  expect(meetingType).toMatchObject({ name: "Консультация", durationMinutes: 30 });

  const catalog = await app.request("/api/meeting-types");
  expect(catalog.status).toBe(200);
  expect(await catalog.json()).toEqual({
    ownerName: "Андрей Плотников",
    meetingTypes: [meetingType],
  });

  const detail = await app.request(`/api/meeting-types/${meetingType.id}`);
  expect(detail.status).toBe(200);
  expect(await detail.json()).toEqual(meetingType);
});

test("trims descriptions before saving and omits a whitespace-only description", async () => {
  using database = new DatabaseSync(":memory:");
  const app = createApp(database);
  const create = (description: string) =>
    app.request("/api/meeting-types", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Консультация", description, durationMinutes: 30 }),
    });

  const described = await create("  Обсудим проект.  ");
  expect(described.status).toBe(201);
  const describedType = await described.json();
  expect(describedType.description).toBe("Обсудим проект.");

  const blank = await create(" \t\n ");
  expect(blank.status).toBe(201);
  const blankType = await blank.json();
  expect(blankType).not.toHaveProperty("description");

  expect(await (await app.request("/api/meeting-types")).json()).toEqual({
    ownerName: "Андрей Плотников",
    meetingTypes: [describedType, blankType],
  });
});

test("checks the description limit after trimming", async () => {
  using database = new DatabaseSync(":memory:");
  const app = createApp(database);
  const description = ` ${"я".repeat(1000)} `;
  const response = await app.request("/api/meeting-types", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "A", description, durationMinutes: 30 }),
  });

  expect(response.status).toBe(201);
  expect((await response.json()).description).toBe("я".repeat(1000));
});

test.each([
  [{ name: " \t " }, "name"],
  [{ name: "я".repeat(101) }, "name"],
  [{ name: "😀".repeat(101) }, "name"],
  [{ name: 42 }, "name"],
  [{ description: "я".repeat(1001) }, "description"],
  [{ description: null }, "description"],
  [{ durationMinutes: 4 }, "durationMinutes"],
  [{ durationMinutes: 481 }, "durationMinutes"],
  [{ durationMinutes: 5.5 }, "durationMinutes"],
  [{ durationMinutes: "30" }, "durationMinutes"],
])("rejects %j with an error for %s and saves nothing", async (input, field) => {
  using database = new DatabaseSync(":memory:");
  const app = createApp(database);
  const created = await app.request("/api/meeting-types", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "A", durationMinutes: 30, ...input }),
  });

  expect(created.status).toBe(400);
  expect(await created.json()).toEqual({ fieldErrors: { [field]: expect.any(String) } });
  expect(await (await app.request("/api/meeting-types")).json()).toEqual({
    ownerName: "Андрей Плотников",
    meetingTypes: [],
  });
});

test("same-name types at the input limits keep distinct links after restart", async () => {
  using directory = mkdtempDisposableSync(join(tmpdir(), "call-calendar-"));
  const path = join(directory.path, "calendar.sqlite");

  async function createTypes() {
    using database = new DatabaseSync(path);
    const app = createApp(database);
    const name = "😀".repeat(100);
    const description = "<strong>Текст</strong>".padEnd(1000, ".");
    const types = [];
    for (const durationMinutes of [5, 480]) {
      const response = await app.request("/api/meeting-types", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: `  ${name}\n`, description, durationMinutes }),
      });
      expect(response.status).toBe(201);
      const type = await response.json();
      expect(type).toMatchObject({ name, description, durationMinutes });
      types.push(type);
    }
    return types;
  }

  const types = await createTypes();
  expect(types[0].id).not.toBe(types[1].id);
  using database = new DatabaseSync(path);
  const app = createApp(database);
  expect(await (await app.request("/api/meeting-types")).json()).toEqual({
    ownerName: "Андрей Плотников",
    meetingTypes: types,
  });
  for (const type of types) {
    expect(await (await app.request(`/api/meeting-types/${type.id}`)).json()).toEqual(type);
  }
});

test("returns a not-found response for an unknown meeting type", async () => {
  using database = new DatabaseSync(":memory:");
  const app = createApp(database);
  const response = await app.request("/api/meeting-types/unknown");

  expect(response.status).toBe(404);
  expect(await response.json()).toEqual({ message: "Тип встречи не найден" });
});

test("replaces an existing type and exposes the saved values through every read after restart", async () => {
  using directory = mkdtempDisposableSync(join(tmpdir(), "call-calendar-update-"));
  const path = join(directory.path, "calendar.sqlite");
  let id: string;
  let updated: unknown;
  {
    using database = new DatabaseSync(path);
    const app = createApp(database);
    const created = await app.request("/api/meeting-types", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Старое название", durationMinutes: 30 }),
    });
    id = (await created.json()).id;
    const response = await app.request(`/api/meeting-types/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "  Новое название  ",
        description: "  Новое описание  ",
        durationMinutes: 45,
      }),
    });
    expect(response.status).toBe(200);
    updated = await response.json();
    expect(updated).toMatchObject({
      id,
      name: "Новое название",
      description: "Новое описание",
      durationMinutes: 45,
    });
  }

  using database = new DatabaseSync(path);
  const app = createApp(database);
  expect(await (await app.request("/api/meeting-types")).json()).toMatchObject({
    meetingTypes: [updated],
  });
  expect(await (await app.request(`/api/meeting-types/${id}`)).json()).toEqual(updated);
});

test("sets, replaces and clears descriptions on update", async () => {
  using database = new DatabaseSync(":memory:");
  const app = createApp(database);
  const created = await app.request("/api/meeting-types", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Встреча", durationMinutes: 30 }),
  });
  const id = (await created.json()).id;
  const update = (description: unknown) =>
    app.request(`/api/meeting-types/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Встреча", description, durationMinutes: 30 }),
    });

  expect((await update("  Первое описание  ")).status).toBe(200);
  expect(await (await update("  Заменённое описание  ")).json()).toMatchObject({
    description: "Заменённое описание",
  });
  const cleared = await update(" \t\n ");
  expect(cleared.status).toBe(200);
  expect(await cleared.json()).not.toHaveProperty("description");
  expect(await (await app.request(`/api/meeting-types/${id}`)).json()).not.toHaveProperty(
    "description",
  );
});

test.each([
  [{ name: " \t " }, "name"],
  [{ name: "я".repeat(101) }, "name"],
  [{ name: "😀".repeat(101) }, "name"],
  [{ name: 42 }, "name"],
  [{ description: "я".repeat(1001) }, "description"],
  [{ description: null }, "description"],
  [{ durationMinutes: 4 }, "durationMinutes"],
  [{ durationMinutes: 481 }, "durationMinutes"],
  [{ durationMinutes: 5.5 }, "durationMinutes"],
  [{ durationMinutes: "30" }, "durationMinutes"],
])("rejects invalid update %j for %s without changing the saved type", async (change, field) => {
  using database = new DatabaseSync(":memory:");
  const app = createApp(database);
  const created = await app.request("/api/meeting-types", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Original", description: "Keep this", durationMinutes: 30 }),
  });
  const original = await created.json();
  const response = await app.request(`/api/meeting-types/${original.id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...original, ...change }),
  });

  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ fieldErrors: { [field]: expect.any(String) } });
  expect(await (await app.request(`/api/meeting-types/${original.id}`)).json()).toEqual(original);
});

test("validates before looking up the ID and never creates an unknown type", async () => {
  using database = new DatabaseSync(":memory:");
  const app = createApp(database);
  const url = "/api/meeting-types/unknown";
  const request = (values: Record<string, unknown>) =>
    app.request(url, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values),
    });

  const invalid = await request({ name: " ", durationMinutes: 30 });
  expect(invalid.status).toBe(400);
  expect(await invalid.json()).toMatchObject({ fieldErrors: { name: expect.any(String) } });
  const valid = await request({ name: "A", durationMinutes: 30 });
  expect(valid.status).toBe(404);
  expect(await valid.json()).toEqual({ message: "Тип встречи не найден" });
  expect(await (await app.request("/api/meeting-types")).json()).toMatchObject({
    meetingTypes: [],
  });
});

test("returns JSON validation errors for malformed update bodies", async () => {
  using database = new DatabaseSync(":memory:");
  const app = createApp(database);
  const response = await app.request("/api/meeting-types/unknown", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: "{",
  });

  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ fieldErrors: {}, message: expect.any(String) });
});

test("returns not_saved on a failed update and allows retry after storage recovers", async () => {
  using directory = mkdtempDisposableSync(join(tmpdir(), "call-calendar-update-failure-"));
  const path = join(directory.path, "calendar.sqlite");
  using database = new DatabaseSync(path);
  const app = createApp(database);
  const created = await app.request("/api/meeting-types", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Original", durationMinutes: 30 }),
  });
  const original = await created.json();
  const request = {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Updated", durationMinutes: 45 }),
  };

  {
    using readOnlyDatabase = new DatabaseSync(path, { readOnly: true });
    const readOnlyApp = createApp(readOnlyDatabase);
    const failed = await readOnlyApp.request(`/api/meeting-types/${original.id}`, request);
    expect(failed.status).toBe(503);
    expect(await failed.json()).toMatchObject({ code: "not_saved" });
    expect(await (await readOnlyApp.request(`/api/meeting-types/${original.id}`)).json()).toEqual(
      original,
    );
  }

  const retried = await app.request(`/api/meeting-types/${original.id}`, request);
  expect(retried.status).toBe(200);
  expect(await retried.json()).toMatchObject({ name: "Updated", durationMinutes: 45 });
  expect(await (await app.request("/api/meeting-types")).json()).toMatchObject({
    meetingTypes: [expect.objectContaining({ name: "Updated" })],
  });
});

test("repeating an update is idempotent and duplicate names remain allowed", async () => {
  using database = new DatabaseSync(":memory:");
  const app = createApp(database);
  const create = () =>
    app.request("/api/meeting-types", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Shared", durationMinutes: 30 }),
    });
  const first = await create();
  const second = await create();
  const firstType = await first.json();
  const secondType = await second.json();
  const request = {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Shared", description: "Same", durationMinutes: 30 }),
  };

  const one = await app.request(`/api/meeting-types/${firstType.id}`, request);
  const two = await app.request(`/api/meeting-types/${firstType.id}`, request);
  expect(one.status).toBe(200);
  expect(await two.json()).toEqual(await one.json());
  expect(await (await app.request("/api/meeting-types")).json()).toMatchObject({
    meetingTypes: [
      expect.objectContaining({ id: firstType.id, name: "Shared" }),
      expect.objectContaining({ id: secondType.id, name: "Shared" }),
    ],
  });
});

test("changing duration keeps existing booking snapshots and applies to availability and new bookings", async () => {
  using database = new DatabaseSync(":memory:");
  const app = createApp(database, {
    environment: {},
    now: () => new Date("2026-02-02T06:00:00Z"),
  });
  const created = await app.request("/api/meeting-types", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Старое название", durationMinutes: 30 }),
  });
  const type = await created.json();
  const booking = await app.request(`/api/meeting-types/${type.id}/bookings`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": randomUUID(),
    },
    body: JSON.stringify({
      startsAt: "2026-02-02T06:15:00Z",
      expectedEndsAt: "2026-02-02T06:45:00Z",
      guestName: "Алекс",
      guestEmail: "a@b.c",
    }),
  });
  expect(booking.status).toBe(201);
  const originalMeeting = await booking.json();

  const updated = await app.request(`/api/meeting-types/${type.id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Новое название", durationMinutes: 45 }),
  });
  expect(updated.status).toBe(200);
  expect(await updated.json()).toMatchObject({ name: "Новое название", durationMinutes: 45 });
  expect(await (await app.request("/api/owner/meetings")).json()).toMatchObject({
    meetings: [
      {
        meetingTypeName: "Старое название",
        startsAt: "2026-02-02T06:15:00Z",
        endsAt: "2026-02-02T06:45:00Z",
      },
    ],
  });
  expect(originalMeeting).toMatchObject({
    meetingTypeName: "Старое название",
    startsAt: "2026-02-02T06:15:00Z",
    endsAt: "2026-02-02T06:45:00Z",
  });

  const availability = await app.request(`/api/meeting-types/${type.id}/availability`);
  expect(availability.status).toBe(200);
  const firstDay = (await availability.json()).days[0];
  expect(firstDay.slots).not.toContainEqual({
    startsAt: "2026-02-02T06:15:00Z",
    endsAt: "2026-02-02T07:00:00Z",
  });
  expect(firstDay.slots).toContainEqual({
    startsAt: "2026-02-02T06:45:00Z",
    endsAt: "2026-02-02T07:30:00Z",
  });

  const secondBooking = await app.request(`/api/meeting-types/${type.id}/bookings`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": randomUUID(),
    },
    body: JSON.stringify({
      startsAt: "2026-02-02T06:45:00Z",
      expectedEndsAt: "2026-02-02T07:30:00Z",
      guestName: "Мария",
      guestEmail: "m@b.c",
    }),
  });
  expect(secondBooking.status).toBe(201);
  expect(await secondBooking.json()).toMatchObject({
    meetingTypeName: "Новое название",
    startsAt: "2026-02-02T06:45:00Z",
    endsAt: "2026-02-02T07:30:00Z",
  });
  const overlappingBooking = await app.request(`/api/meeting-types/${type.id}/bookings`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": randomUUID(),
    },
    body: JSON.stringify({
      startsAt: "2026-02-02T06:30:00Z",
      expectedEndsAt: "2026-02-02T07:15:00Z",
      guestName: "Иван",
      guestEmail: "i@b.c",
    }),
  });
  expect(overlappingBooking.status).toBe(409);
  // Same code as a duration change; the message proves the overlap check fired.
  expect(await overlappingBooking.json()).toEqual({
    code: "slot_unavailable",
    message: "Выбранное время больше недоступно. Выберите другой слот.",
  });
});

test("can retry after a confirmed storage failure", async () => {
  using directory = mkdtempDisposableSync(join(tmpdir(), "call-calendar-"));
  const path = join(directory.path, "calendar.sqlite");
  using database = new DatabaseSync(path);
  createApp(database);
  const request = {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "A", durationMinutes: 30 }),
  };

  {
    using readOnlyDatabase = new DatabaseSync(path, { readOnly: true });
    const readOnlyApp = createApp(readOnlyDatabase);
    const failed = await readOnlyApp.request("/api/meeting-types", request);
    expect(failed.status).toBe(503);
    expect(await failed.json()).toMatchObject({ code: "not_saved" });
    expect(await (await readOnlyApp.request("/api/meeting-types")).json()).toEqual({
      ownerName: "Андрей Плотников",
      meetingTypes: [],
    });
  }

  const writableApp = createApp(database);
  expect((await writableApp.request("/api/meeting-types", request)).status).toBe(201);
});

test("returns a JSON validation error for a malformed request body", async () => {
  using database = new DatabaseSync(":memory:");
  const app = createApp(database);
  const response = await app.request("/api/meeting-types", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{",
  });

  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ fieldErrors: {}, message: expect.any(String) });
});

test("recovers the same created type through HTTP after the application restarts", async () => {
  using directory = mkdtempDisposableSync(join(tmpdir(), "call-calendar-"));
  const path = join(directory.path, "calendar.sqlite");
  const attemptId = "88f6cbf1-5158-4b80-9476-777326aec804";
  const request = {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": attemptId },
    body: JSON.stringify({
      name: "Консультация",
      description: "  Описание для повтора  ",
      durationMinutes: 30,
    }),
  };

  async function createType() {
    using database = new DatabaseSync(path);
    const app = createApp(database);
    const created = await app.request("/api/meeting-types", request);
    expect(created.status).toBe(201);
    return created.json();
  }

  const meetingType = await createType();
  using database = new DatabaseSync(path);
  const app = createApp(database);
  const recovered = await app.request(`/api/meeting-types/attempts/${attemptId}/check`, {
    method: "POST",
  });
  expect(recovered.status).toBe(200);
  expect(await recovered.json()).toEqual({ status: "saved", meetingType });

  const replay = await app.request("/api/meeting-types", request);
  expect(replay.status).toBe(201);
  expect(await replay.json()).toEqual(meetingType);
  expect(await (await app.request("/api/meeting-types")).json()).toEqual({
    ownerName: "Андрей Плотников",
    meetingTypes: [meetingType],
  });
});

test("creation replay and attempt check return the original type after it is edited", async () => {
  using database = new DatabaseSync(":memory:");
  const app = createApp(database);
  const attemptId = randomUUID();
  const original = await app.request("/api/meeting-types", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": attemptId },
    body: JSON.stringify({
      name: "Original",
      description: "Исходное описание",
      durationMinutes: 30,
    }),
  });
  expect(original.status).toBe(201);
  const originalType = await original.json();

  const edited = await app.request(`/api/meeting-types/${originalType.id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Edited", description: "Новое описание", durationMinutes: 45 }),
  });
  expect(edited.status).toBe(200);

  const replay = await app.request("/api/meeting-types", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": attemptId },
    body: JSON.stringify({
      name: "Original",
      description: "Исходное описание",
      durationMinutes: 30,
    }),
  });
  expect(replay.status).toBe(201);
  expect(await replay.json()).toEqual(originalType);

  const checked = await app.request(`/api/meeting-types/attempts/${attemptId}/check`, {
    method: "POST",
  });
  expect(checked.status).toBe(200);
  expect(await checked.json()).toEqual({ status: "saved", meetingType: originalType });
  expect(await (await app.request(`/api/meeting-types/${originalType.id}`)).json()).toMatchObject({
    name: "Edited",
    description: "Новое описание",
    durationMinutes: 45,
  });
});

test.each([
  ["the pre-snapshot schema", ""],
  // A previous start added every column and stopped before filling the rows.
  ["an interrupted migration", ", meetingTypeName TEXT, description TEXT, durationMinutes INTEGER"],
])("migration snapshots a saved creation attempt from %s", async (_, snapshotColumns) => {
  using database = new DatabaseSync(":memory:");
  database.exec(`
    CREATE TABLE meeting_types (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT,
      durationMinutes INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE meeting_type_attempts (
      id TEXT PRIMARY KEY,
      meetingTypeId TEXT REFERENCES meeting_types(id)${snapshotColumns}
    ) STRICT;
  `);
  const attemptId = randomUUID();
  const meetingTypeId = randomUUID();
  database
    .prepare(
      "INSERT INTO meeting_types (id, name, description, durationMinutes) VALUES (?, ?, ?, ?)",
    )
    .run(meetingTypeId, "До обновления", "Исходное описание", 30);
  database
    .prepare("INSERT INTO meeting_type_attempts (id, meetingTypeId) VALUES (?, ?)")
    .run(attemptId, meetingTypeId);

  const app = createApp(database);
  const edited = await app.request(`/api/meeting-types/${meetingTypeId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "После обновления", description: "Новое", durationMinutes: 45 }),
  });
  expect(edited.status).toBe(200);

  const checked = await app.request(`/api/meeting-types/attempts/${attemptId}/check`, {
    method: "POST",
  });
  expect(checked.status).toBe(200);
  expect(await checked.json()).toEqual({
    status: "saved",
    meetingType: {
      id: meetingTypeId,
      name: "До обновления",
      description: "Исходное описание",
      durationMinutes: 30,
    },
  });

  const replay = await app.request("/api/meeting-types", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": attemptId },
    body: JSON.stringify({
      name: "До обновления",
      description: "Исходное описание",
      durationMinutes: 30,
    }),
  });
  expect(replay.status).toBe(201);
  expect(await replay.json()).toEqual({
    id: meetingTypeId,
    name: "До обновления",
    description: "Исходное описание",
    durationMinutes: 30,
  });
});

test("rejects a booking when the selected slot duration no longer matches the type", async () => {
  using database = new DatabaseSync(":memory:");
  const app = createApp(database, {
    environment: {},
    now: () => new Date("2026-02-02T06:00:00Z"),
  });
  const created = await app.request("/api/meeting-types", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Консультация", durationMinutes: 30 }),
  });
  const type = await created.json();
  const staleSlot = {
    startsAt: "2026-02-02T06:15:00Z",
    expectedEndsAt: "2026-02-02T06:45:00Z",
    guestName: "Алекс",
    guestEmail: "a@b.c",
  };
  const edited = await app.request(`/api/meeting-types/${type.id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Консультация", durationMinutes: 45 }),
  });
  expect(edited.status).toBe(200);

  const rejected = await app.request(`/api/meeting-types/${type.id}/bookings`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": randomUUID() },
    body: JSON.stringify(staleSlot),
  });
  expect(rejected.status).toBe(409);
  expect(await rejected.json()).toEqual({
    code: "slot_unavailable",
    message: "Длительность встречи изменилась после выбора времени. Выберите слот заново.",
  });
  expect(await (await app.request("/api/owner/meetings")).json()).toMatchObject({ meetings: [] });

  const currentSlot = await app.request(`/api/meeting-types/${type.id}/availability`);
  const available = await currentSlot.json();
  const slots = available.days.flatMap(
    (day: { slots: { startsAt: string; endsAt: string }[] }) => day.slots,
  );
  // Availability slots have only their bounds; compare in that shape.
  expect(slots).not.toContainEqual({
    startsAt: staleSlot.startsAt,
    endsAt: staleSlot.expectedEndsAt,
  });
  expect(slots).toContainEqual({
    startsAt: staleSlot.startsAt,
    endsAt: "2026-02-02T07:00:00Z",
  });
  const booked = await app.request(`/api/meeting-types/${type.id}/bookings`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": randomUUID() },
    body: JSON.stringify({ ...staleSlot, expectedEndsAt: "2026-02-02T07:00:00Z" }),
  });
  expect(booked.status).toBe(201);
  expect(await booked.json()).toMatchObject({
    startsAt: "2026-02-02T06:15:00Z",
    endsAt: "2026-02-02T07:00:00Z",
  });
});

test("a confirmed missing attempt cannot create a type through a delayed submission", async () => {
  using directory = mkdtempDisposableSync(join(tmpdir(), "call-calendar-"));
  const path = join(directory.path, "calendar.sqlite");
  const attemptId = "266220a0-052c-4bd1-ab96-cb45e9280dbc";
  const checkUrl = `/api/meeting-types/attempts/${attemptId}/check`;

  {
    using database = new DatabaseSync(path);
    const app = createApp(database);
    const result = await app.request(checkUrl, { method: "POST" });
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ status: "not_saved" });
  }

  using database = new DatabaseSync(path);
  const app = createApp(database);
  const request = {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": attemptId },
    body: JSON.stringify({ name: "Встреча", durationMinutes: 30 }),
  };
  const delayed = await app.request("/api/meeting-types", request);
  expect(delayed.status).toBe(409);
  expect(await delayed.json()).toMatchObject({ code: "not_saved" });
  expect(await (await app.request("/api/meeting-types")).json()).toEqual({
    ownerName: "Андрей Плотников",
    meetingTypes: [],
  });
  expect(await (await app.request(checkUrl, { method: "POST" })).json()).toEqual({
    status: "not_saved",
  });

  const newAttemptId = "1ad11474-b0a8-43a6-8f6f-c20a53db9e80";
  const resubmitted = await app.request("/api/meeting-types", {
    ...request,
    headers: {
      ...request.headers,
      "Idempotency-Key": newAttemptId,
    },
  });
  expect(resubmitted.status).toBe(201);
});
