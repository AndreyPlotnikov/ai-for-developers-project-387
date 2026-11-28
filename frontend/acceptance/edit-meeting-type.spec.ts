import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext } from "@playwright/test";

// Spec #3: the owner edits a meeting type (main scenario); a guest then books with
// the new duration, and an earlier booking keeps its snapshot (adjacent scenarios).
// Runs against the production build with a fresh database.

type Slot = { startsAt: string; endsAt: string };

async function firstSlots(request: APIRequestContext, id: string) {
  const response = await request.get(`/api/meeting-types/${id}/availability`);
  expect(response.status()).toBe(200);
  const { days } = (await response.json()) as { days: { slots: Slot[] }[] };
  return days.flatMap((day) => day.slots);
}

const minutes = ({ startsAt, endsAt }: Slot) =>
  (Date.parse(endsAt) - Date.parse(startsAt)) / 60_000;

test("owner edits a meeting type; new bookings use it, earlier ones keep their snapshot", async ({
  page,
  request,
}) => {
  const originalName = `Консультация ${randomUUID().slice(0, 8)}`;
  const editedName = `${originalName} (расширенная)`;

  // Setup through the API: a 30-minute type with one existing booking.
  const created = await request.post("/api/meeting-types", {
    headers: { "Idempotency-Key": randomUUID() },
    data: { name: originalName, durationMinutes: 30 },
  });
  expect(created.status()).toBe(201);
  const { id } = (await created.json()) as { id: string };
  const [earlySlot] = await firstSlots(request, id);
  expect(minutes(earlySlot)).toBe(30);
  const earlier = await request.post(`/api/meeting-types/${id}/bookings`, {
    headers: { "Idempotency-Key": randomUUID() },
    data: {
      startsAt: earlySlot.startsAt,
      guestName: "Первый гость",
      guestEmail: "first@example.com",
    },
  });
  expect(earlier.status()).toBe(201);

  // Main scenario: edit from the admin list.
  await page.goto("/admin/meeting-types");
  const row = page.getByRole("listitem").filter({ hasText: originalName });
  await row.getByRole("link", { name: "Редактировать" }).click();
  await expect(page.getByRole("heading", { name: "Редактировать тип встречи" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Название" })).toHaveValue(originalName);
  await expect(page.getByRole("textbox", { name: "Длительность (минуты)" })).toHaveValue("30");
  await page.getByRole("textbox", { name: "Название" }).fill(`  ${editedName}  `);
  await page.getByRole("textbox", { name: "Длительность (минуты)" }).fill("45");
  await page.getByRole("button", { name: "Сохранить изменения" }).click();
  await expect(page.getByRole("heading", { name: "Изменения сохранены" })).toBeFocused();

  await page.getByRole("link", { name: "К списку типов", exact: true }).click();
  const editedRow = page.getByRole("listitem").filter({ hasText: editedName });
  await expect(editedRow).toContainText("45 мин");
  await page.reload();
  await expect(page.getByRole("listitem").filter({ hasText: editedName })).toContainText("45 мин");

  // The public catalog shows new values and no edit controls.
  await page.goto("/book");
  await expect(page.getByText(editedName)).toBeVisible();
  await expect(page.getByRole("link", { name: "Редактировать" })).toHaveCount(0);

  // Adjacent: a guest books through the direct link with the new duration.
  await page.goto(`/book/${encodeURIComponent(id)}`);
  await expect(page.getByRole("heading", { name: editedName })).toBeVisible();
  await expect(page.getByText("45 мин", { exact: true })).toBeVisible();
  const slots = await firstSlots(request, id);
  expect(slots.length).toBeGreaterThan(0);
  expect(slots.every((slot) => minutes(slot) === 45)).toBe(true);
  expect(slots.some((slot) => slot.startsAt === earlySlot.startsAt)).toBe(false);
  await page
    .getByRole("button", { name: /^\d{2}:\d{2}$/ })
    .first()
    .click();
  await expect(page.getByText(/Вы выбрали время: \d{2}:\d{2}–\d{2}:\d{2}/)).toBeVisible();
  await page.getByRole("textbox", { name: "Имя" }).fill("Второй гость");
  await page.getByRole("textbox", { name: "Email" }).fill("second@example.com");
  await page.getByRole("button", { name: "Подтвердить запись" }).click();
  await expect(page.getByRole("heading", { name: "Запись подтверждена" })).toBeFocused();
  await expect(page.getByText(editedName).first()).toBeVisible();

  // Adjacent: upcoming meetings keep the earlier snapshot and show the new booking.
  await page.goto("/admin/meetings");
  const first = page.getByRole("listitem").filter({ hasText: "Первый гость" });
  await expect(first.getByRole("heading", { name: originalName, exact: true })).toBeVisible();
  const second = page.getByRole("listitem").filter({ hasText: "Второй гость" });
  await expect(second.getByRole("heading", { name: editedName })).toBeVisible();
});
