import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.use({ baseURL: process.env.E2E_BASE_URL });

test("production server serves the built frontend for the edit route", async () => {
  const frontendDist = resolve("dist");
  const builtIndex = readFileSync(join(frontendDist, "index.html"), "utf8");
  const databaseDirectory = mkdtempSync(join(tmpdir(), "meeting-type-static-"));
  const port = await availablePort();
  const server = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
    cwd: resolve("../backend"),
    env: {
      ...process.env,
      DATABASE_PATH: join(databaseDirectory, "calendar.sqlite"),
      FRONTEND_DIST: frontendDist,
      HOST: "127.0.0.1",
      PORT: String(port),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  try {
    const origin = await new Promise<string>((resolveOrigin, reject) => {
      const timeout = setTimeout(
        () => reject(new Error("Production server did not start")),
        10_000,
      );
      server.stdout.setEncoding("utf8");
      server.stdout.on("data", (chunk: string) => {
        if (!chunk.includes(`http://127.0.0.1:${port}`)) return;
        clearTimeout(timeout);
        resolveOrigin(`http://127.0.0.1:${port}`);
      });
      server.once("error", (error) => {
        clearTimeout(timeout);
        reject(error);
      });
      server.once("exit", (code) => {
        clearTimeout(timeout);
        reject(new Error(`Production server exited before starting (${code})`));
      });
    });

    const response = await fetch(`${origin}/admin/meeting-types/sample-id/edit`);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(builtIndex);
  } finally {
    server.kill("SIGTERM");
    rmSync(databaseDirectory, { recursive: true, force: true });
  }
});

async function availablePort() {
  const server = createServer();
  await new Promise<void>((resolveListen, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolveListen);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Could not allocate a port");
  await new Promise<void>((resolveClose, reject) =>
    server.close((error) => (error ? reject(error) : resolveClose())),
  );
  return address.port;
}

test("the owner creates a meeting type and the guest opens it from the catalog or a direct link", async ({
  page,
  browser,
}) => {
  await page.goto("/");
  await page.getByRole("navigation").getByRole("link", { name: "Записаться" }).click();
  await expect(page.getByText("Пока нет доступных типов встреч")).toBeVisible();

  await page.getByRole("link", { name: "Админка" }).click();
  await expect(page.getByRole("heading", { name: "Типы встреч" })).toBeVisible();
  await page.getByRole("link", { name: "Создать тип встречи" }).click();

  await page.getByRole("textbox", { name: "Название" }).fill("  Консультация  ");
  await page
    .getByRole("textbox", { name: "Описание (необязательно)" })
    .fill("  <strong>Вопросы</strong>  ");
  await page.getByRole("textbox", { name: "Длительность (минуты)" }).fill("30");

  const create = page.getByRole("button", { name: "Создать", exact: true });
  await page.route(
    "**/api/meeting-types",
    (route) =>
      route.fulfill({
        status: 503,
        json: { code: "not_saved", message: "Не удалось сохранить тип встречи" },
      }),
    { times: 1 },
  );
  await create.press("Enter");
  await expect(page.getByRole("alert")).toContainText("Не удалось сохранить тип встречи");
  const retry = page.getByRole("button", { name: "Повторить сохранение" });
  await expect(retry).toBeFocused();
  await expect(page.getByRole("textbox", { name: "Название" })).toHaveValue("  Консультация  ");
  await expect(page.getByRole("textbox", { name: "Описание (необязательно)" })).toHaveValue(
    "  <strong>Вопросы</strong>  ",
  );
  await expect(page.getByRole("textbox", { name: "Длительность (минуты)" })).toHaveValue("30");

  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Тип встречи создан" })).toBeFocused();
  const directLink = await page.getByRole("textbox", { name: "Прямая ссылка" }).inputValue();

  await page.getByRole("navigation").getByRole("link", { name: "Записаться" }).click();
  await expect(page.getByText("Владелец календаря")).toBeVisible();
  const description = page.getByText("<strong>Вопросы</strong>", { exact: true });
  await expect(description).toBeVisible();
  await expect(page.getByText("30 мин", { exact: true })).toBeVisible();
  const accessibility = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(accessibility.violations).toEqual([]);

  // Click the description coordinates to exercise the whole-card hit area.
  const bounds = await description.boundingBox();
  if (!bounds) throw new Error("The meeting description has no visible bounds");
  await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await expect(page).toHaveURL(directLink);
  await expect(page.getByRole("heading", { name: "Консультация" })).toBeVisible();

  const guest = await browser.newPage();
  try {
    await guest.goto(directLink);
    await expect(guest.getByRole("heading", { name: "Консультация" })).toBeVisible();
    await expect(guest.getByText("<strong>Вопросы</strong>", { exact: true })).toBeVisible();
    await expect(guest.getByRole("link", { name: "Редактировать" })).toHaveCount(0);
  } finally {
    await guest.close();
  }

  await page.goto("/admin/meeting-types");
  await page.getByRole("link", { name: "Редактировать" }).click();
  await expect(page).toHaveURL(/\/admin\/meeting-types\/[^/]+\/edit$/);
  await expect(page.getByRole("textbox", { name: "Название" })).toHaveValue("Консультация");
  await expect(page.getByRole("textbox", { name: "Описание (необязательно)" })).toHaveValue(
    "<strong>Вопросы</strong>",
  );
  await expect(page.getByRole("textbox", { name: "Длительность (минуты)" })).toHaveValue("30");
  await expect(
    page.getByText(/уже созданные встречи не меняются.*новые записи получат новую длительность/i),
  ).toBeVisible();
  const editAccessibility = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(editAccessibility.violations).toEqual([]);

  await page.getByRole("textbox", { name: "Название" }).fill("  Новая консультация  ");
  await page.getByRole("textbox", { name: "Описание (необязательно)" }).fill("");
  await page.getByRole("textbox", { name: "Длительность (минуты)" }).fill("45");
  await page.getByRole("button", { name: "Сохранить изменения" }).click();
  await expect(page.getByRole("heading", { name: "Изменения сохранены" })).toBeFocused();
  const successAccessibility = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(successAccessibility.violations).toEqual([]);
  const openType = page.getByRole("link", { name: "Открыть страницу типа" });
  await expect(openType).toHaveAttribute("href", new URL(directLink).pathname);
  const [publicTypePage] = await Promise.all([
    page.context().waitForEvent("page"),
    openType.click({ modifiers: ["Control"] }),
  ]);
  await publicTypePage.waitForLoadState();
  await expect(publicTypePage).toHaveURL(directLink);
  await expect(publicTypePage.getByRole("heading", { name: "Новая консультация" })).toBeVisible();
  await expect(publicTypePage.getByText("45 мин", { exact: true })).toBeVisible();
  await expect(publicTypePage.getByRole("link", { name: "Редактировать" })).toHaveCount(0);
  await publicTypePage.close();

  await page.getByRole("link", { name: "К списку типов", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Типы встреч" })).toBeVisible();
  await page.getByRole("link", { name: "Редактировать" }).click();
  await expect(page.getByRole("textbox", { name: "Название" })).toHaveValue("Новая консультация");
  await expect(page.getByRole("textbox", { name: "Описание (необязательно)" })).toHaveValue("");
  await expect(page.getByRole("textbox", { name: "Длительность (минуты)" })).toHaveValue("45");

  await page.reload();
  await expect(page.getByRole("textbox", { name: "Название" })).toHaveValue("Новая консультация");
  await expect(page.getByRole("textbox", { name: "Описание (необязательно)" })).toHaveValue("");
  await expect(page.getByRole("textbox", { name: "Длительность (минуты)" })).toHaveValue("45");

  await page.goto("/book");
  await expect(page.getByRole("link", { name: "Редактировать" })).toHaveCount(0);
  await page.getByRole("link", { name: "Новая консультация" }).click();
  await expect(page.getByRole("heading", { name: "Новая консультация" })).toBeVisible();
  await expect(page.getByText("45 мин", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Редактировать" })).toHaveCount(0);
});

test("the form shows validation after blur and focuses the first invalid field on submit", async ({
  page,
}) => {
  await page.goto("/admin/meeting-types/new");

  const name = page.getByRole("textbox", { name: "Название" });
  const description = page.getByRole("textbox", { name: "Описание (необязательно)" });
  const duration = page.getByRole("textbox", { name: "Длительность (минуты)" });
  const create = page.getByRole("button", { name: "Создать", exact: true });

  await name.focus();
  await expect(name).not.toHaveAttribute("aria-invalid", "true");
  await page.keyboard.press("Tab");
  await expect(name).toHaveAccessibleDescription(/Введите название/);

  await description.fill("Обсудим проект");
  await create.click();
  await expect(name).toBeFocused();
  await expect(duration).toHaveAccessibleDescription(/Введите длительность/);
  await expect(description).toHaveValue("Обсудим проект");

  await name.fill("Консультация");
  await expect(page.getByText(/Введите название/)).toBeHidden();
  await duration.fill("30");
  await expect(page.getByText(/Введите длительность/)).toBeHidden();

  await page.route(
    "**/api/meeting-types",
    (route) =>
      route.fulfill({
        status: 400,
        json: { fieldErrors: { durationMinutes: "Проверьте длительность встречи" } },
      }),
    { times: 1 },
  );
  await create.click();
  await expect(duration).toBeFocused();
  await expect(duration).toHaveAccessibleDescription("Проверьте длительность встречи");
  await expect(duration).toHaveValue("30");
});

test("a guest can retry an initial catalog failure using the keyboard", async ({ page }) => {
  await page.route("**/api/meeting-types", (route) => route.abort("failed"));
  await page.goto("/book");

  await expect(page.getByRole("alert")).toContainText("Не удалось загрузить типы встреч.");
  await page.unroute("**/api/meeting-types");
  await page.getByRole("button", { name: "Повторить" }).press("Enter");

  const refresh = page.getByRole("button", { name: "Обновить" });
  await expect(refresh).toBeEnabled();
  await expect(refresh).toBeFocused();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a failed catalog refresh keeps the previously loaded types visible", async ({ page }) => {
  await page.route("**/api/meeting-types", (route) =>
    route.fulfill({
      json: {
        ownerName: "Андрей Плотников",
        meetingTypes: [{ id: "type-1", name: "Знакомство", durationMinutes: 15 }],
      },
    }),
  );
  await page.goto("/book");
  const meetingType = page.getByRole("link", { name: "Знакомство" });
  await expect(meetingType).toBeVisible();

  await page.unroute("**/api/meeting-types");
  await page.route("**/api/meeting-types", (route) => route.abort("failed"));
  await page.getByRole("button", { name: "Обновить" }).click();
  await expect(page.getByRole("alert")).toContainText("Показаны ранее загруженные данные.");
  await expect(meetingType).toBeVisible();
});

test("an unknown meeting type offers a link back to the catalog", async ({ page }) => {
  await page.goto("/book/unknown");
  await expect(page.getByRole("heading", { name: "Тип встречи не найден" })).toBeVisible();
  await page.getByRole("link", { name: "К каталогу типов встреч" }).click();
  await expect(page.getByRole("heading", { name: "Выберите тип встречи" })).toBeVisible();
});

test("the owner checks the same creation after losing the response and reloading", async ({
  page,
}) => {
  await page.goto("/admin/meeting-types/new");
  const name = page.getByRole("textbox", { name: "Название" });
  const description = page.getByRole("textbox", { name: "Описание (необязательно)" });
  const duration = page.getByRole("textbox", { name: "Длительность (минуты)" });
  await name.fill("  Восстановленная консультация  ");
  await description.fill("Обсудим восстановление");
  await duration.fill("45");

  await page.route(
    "**/api/meeting-types",
    async (route) => {
      const saved = await route.fetch();
      expect(saved.status()).toBe(201);
      await route.abort("failed");
    },
    { times: 1 },
  );
  await page.getByRole("button", { name: "Создать", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Результат сохранения неизвестен");

  await page.reload();
  const check = page.getByRole("button", { name: "Проверить результат" });
  await expect(check).toBeFocused();
  await expect(name).toHaveValue("  Восстановленная консультация  ");
  await expect(description).toHaveValue("Обсудим восстановление");
  await expect(duration).toHaveValue("45");
  await expect(name).toBeDisabled();

  await page.route("**/api/meeting-types/attempts/*/check", (route) => route.abort("failed"), {
    times: 1,
  });
  await check.press("Enter");
  await expect(page.getByRole("alert")).toContainText("Результат сохранения неизвестен");
  await expect(check).toBeFocused();

  await page.reload();
  await expect(description).toHaveValue("Обсудим восстановление");
  await check.press("Enter");
  await expect(page.getByRole("heading", { name: "Тип встречи создан" })).toBeFocused();
  await expect(page.getByText("Восстановленная консультация", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Открыть страницу типа встречи" })).toBeVisible();
});

test("the owner can resubmit the preserved form after confirming that no type was created", async ({
  page,
}) => {
  await page.goto("/admin/meeting-types/new");
  const name = page.getByRole("textbox", { name: "Название" });
  const description = page.getByRole("textbox", { name: "Описание (необязательно)" });
  const duration = page.getByRole("textbox", { name: "Длительность (минуты)" });
  await name.fill("Новый тип после проверки");
  await description.fill("Описание сохранено");
  await duration.fill("25");

  await page.route("**/api/meeting-types", (route) => route.abort("failed"), { times: 1 });
  await page.getByRole("button", { name: "Создать", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Результат сохранения неизвестен");
  await page.reload();
  await page.getByRole("button", { name: "Проверить результат" }).press("Enter");

  await expect(page.getByRole("alert")).toContainText("Не удалось сохранить тип встречи");
  await expect(name).toHaveValue("Новый тип после проверки");
  await expect(description).toHaveValue("Описание сохранено");
  await expect(duration).toHaveValue("25");
  await expect(name).toBeEnabled();
  const retry = page.getByRole("button", { name: "Повторить сохранение" });
  await expect(retry).toBeFocused();
  await retry.press("Enter");
  await expect(page.getByRole("heading", { name: "Тип встречи создан" })).toBeFocused();
});

test("editing shows loading and retries after a network failure", async ({ page }) => {
  let finishLoad: (() => void) | undefined;
  let failNext = false;
  let loaded = false;
  await page.route("**/api/meeting-types/retry-edit", async (route) => {
    if (!loaded) {
      await new Promise<void>((resolve) => {
        finishLoad = resolve;
      });
      loaded = true;
    } else if (failNext) {
      failNext = false;
      await route.abort("failed");
      return;
    }
    await route.fulfill({
      json: { id: "retry-edit", name: "Консультация", durationMinutes: 30 },
    });
  });
  await page.goto("/admin/meeting-types/retry-edit/edit");
  await expect(page.getByText("Загрузка…", { exact: true })).toBeVisible();
  finishLoad?.();
  await expect(page.getByRole("textbox", { name: "Название" })).toHaveValue("Консультация");

  failNext = true;
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("Не удалось загрузить тип встречи");
  await page.getByRole("button", { name: "Повторить загрузку" }).press("Enter");
  await expect(page.getByRole("textbox", { name: "Название" })).toHaveValue("Консультация");
});

test("an unknown edit target shows a not-found state without a form", async ({ page }) => {
  await page.route("**/api/meeting-types/missing-edit", (route) =>
    route.fulfill({ status: 404, json: { code: "not_found" } }),
  );
  await page.goto("/admin/meeting-types/missing-edit/edit");

  await expect(page.getByRole("heading", { name: "Тип встречи не найден" })).toBeVisible();
  await expect(page.getByRole("link", { name: "К списку типов встреч" }).last()).toHaveAttribute(
    "href",
    "/admin/meeting-types",
  );
  await expect(page.getByRole("textbox", { name: "Название" })).toHaveCount(0);
});

test("server validation errors are accessible, focus the first invalid field, and can be retried", async ({
  page,
}) => {
  let invalid = true;
  await page.route("**/api/meeting-types/server-errors", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        json: { id: "server-errors", name: "Консультация", durationMinutes: 30 },
      });
    } else if (invalid) {
      invalid = false;
      await route.fulfill({
        status: 400,
        json: {
          fieldErrors: {
            name: "Исправьте название на сервере",
            durationMinutes: "Исправьте длительность на сервере",
          },
        },
      });
    } else {
      await route.fulfill({
        json: { id: "server-errors", name: "Обновлённая консультация", durationMinutes: 45 },
      });
    }
  });
  await page.goto("/admin/meeting-types/server-errors/edit");
  const name = page.getByRole("textbox", { name: "Название" });
  const duration = page.getByRole("textbox", { name: "Длительность (минуты)" });
  await page.getByRole("button", { name: "Сохранить изменения" }).press("Enter");
  await expect(name).toBeFocused();
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expect(name).toHaveAccessibleDescription("Исправьте название на сервере");
  await expect(duration).toHaveAttribute("aria-invalid", "true");
  await expect(duration).toHaveAccessibleDescription(
    /Уже созданные встречи не меняются.*Исправьте длительность на сервере/,
  );

  await name.fill("Обновлённая консультация");
  await duration.fill("45");
  await page.getByRole("button", { name: "Сохранить изменения" }).press("Enter");
  await expect(page.getByRole("heading", { name: "Изменения сохранены" })).toBeFocused();
});

test("a failed edit save preserves all values and can be retried with the keyboard", async ({
  page,
}) => {
  let fail = true;
  await page.route("**/api/meeting-types/retry-save", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        json: {
          id: "retry-save",
          name: "Консультация",
          description: "Исходное описание",
          durationMinutes: 30,
        },
      });
    } else if (fail) {
      fail = false;
      await route.fulfill({
        status: 503,
        json: { code: "not_saved", message: "Не удалось сохранить тип встречи" },
      });
    } else {
      await route.fulfill({
        json: {
          id: "retry-save",
          name: "Изменённая консультация",
          description: "Новое описание",
          durationMinutes: 45,
        },
      });
    }
  });
  await page.goto("/admin/meeting-types/retry-save/edit");
  const name = page.getByRole("textbox", { name: "Название" });
  const description = page.getByRole("textbox", { name: "Описание (необязательно)" });
  const duration = page.getByRole("textbox", { name: "Длительность (минуты)" });
  await name.fill("Изменённая консультация");
  await description.fill("Новое описание");
  await duration.fill("45");

  await page.getByRole("button", { name: "Сохранить изменения" }).press("Enter");
  const retry = page.getByRole("button", { name: "Повторить сохранение" });
  await expect(page.getByRole("alert")).toContainText("Не удалось сохранить тип встречи");
  await expect(retry).toBeFocused();
  await expect(name).toHaveValue("Изменённая консультация");
  await expect(description).toHaveValue("Новое описание");
  await expect(duration).toHaveValue("45");
  await retry.press("Enter");
  await expect(page.getByRole("heading", { name: "Изменения сохранены" })).toBeFocused();
});

test("a network error while saving preserves the form and allows retry", async ({ page }) => {
  let failSave = true;
  await page.route("**/api/meeting-types/network-save", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        json: {
          id: "network-save",
          name: "Консультация",
          description: "Исходное описание",
          durationMinutes: 30,
        },
      });
    } else if (failSave) {
      failSave = false;
      await route.abort("failed");
    } else {
      await route.fulfill({
        json: {
          id: "network-save",
          name: "Консультация после сбоя",
          description: "Сохранённое описание",
          durationMinutes: 45,
        },
      });
    }
  });
  await page.goto("/admin/meeting-types/network-save/edit");
  const name = page.getByRole("textbox", { name: "Название" });
  const description = page.getByRole("textbox", { name: "Описание (необязательно)" });
  const duration = page.getByRole("textbox", { name: "Длительность (минуты)" });
  await name.fill("Консультация после сбоя");
  await description.fill("Сохранённое описание");
  await duration.fill("45");
  await page.getByRole("button", { name: "Сохранить изменения" }).press("Enter");

  const retry = page.getByRole("button", { name: "Повторить сохранение" });
  await expect(page.getByRole("alert")).toContainText("Не удалось сохранить тип встречи");
  await expect(retry).toBeFocused();
  await expect(name).toHaveValue("Консультация после сбоя");
  await expect(description).toHaveValue("Сохранённое описание");
  await expect(duration).toHaveValue("45");
  await retry.press("Enter");
  await expect(page.getByRole("heading", { name: "Изменения сохранены" })).toBeFocused();
});

test("reloading the edit page reads the latest server values", async ({ page }) => {
  let name = "Первоначальное название";
  await page.route("**/api/meeting-types/reload-edit", (route) =>
    route.fulfill({
      json: { id: "reload-edit", name, description: "Описание", durationMinutes: 30 },
    }),
  );
  await page.goto("/admin/meeting-types/reload-edit/edit");
  const nameField = page.getByRole("textbox", { name: "Название" });
  await expect(nameField).toHaveValue("Первоначальное название");

  name = "Актуальное название с сервера";
  await page.reload();
  await expect(nameField).toHaveValue("Актуальное название с сервера");
});
