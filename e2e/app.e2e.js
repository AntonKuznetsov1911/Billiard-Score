import { test, expect } from "@playwright/test";

const KEY = "billiards-club-data";
// Seeds storage before the app loads (skips onboarding).
async function seed(page, data) {
  await page.addInitScript(
    ([key, d]) => {
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem("billiards-onboarding-v1", "1");
      if (d) localStorage.setItem(key, JSON.stringify(d));
    },
    [KEY, data]
  );
}

test.beforeEach(async ({ page }) => { await page.addInitScript(() => { if (sessionStorage.getItem("privacy-test-seeded")) return; sessionStorage.setItem("privacy-test-seeded", "1"); localStorage.setItem("billiards-privacy-acknowledged", "2026-11-12"); }); });

const players = [
  { id: "p1", name: "Антон", color: "#E4032E" },
  { id: "p2", name: "Игорь", color: "#0057B8" },
];
const base = (extra = {}) => ({ players, matches: [], trash: [], theme: "light", gameType: "russian", russianMode: "free", updatedAt: 1, ...extra });
const stored = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
const scores = (page) => page.locator('[aria-label^="Счёт:"]').allTextContents();

async function openGame(page) {
  await page.goto("/");
  await openGateIfShown(page);
}

async function openGateIfShown(page) {
  const gate = page.getByRole("button", { name: "Русский бильярд", exact: true });
  await expect(gate.or(page.locator("nav")).first()).toBeVisible();
  if (await gate.isVisible()) await gate.click();
}

async function more(page, section) {
  await page.locator("nav").getByRole("button", { name: "Ещё", exact: true }).click();
  await page.getByRole("button", { name: new RegExp(`^${section}`) }).click();
}

const ordinary = page => page.getByRole("button", { name: "▣ Обычный", exact: true }).click();

test("first run: choose a table, add players, play, undo, finish, persists", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Русский бильярд" }).click();
  for (const n of ["Антон", "Игорь"]) {
    await page.getByPlaceholder("Имя игрока").fill(n);
    await page.getByPlaceholder("Имя игрока").press("Enter");
  }
  await page.getByRole("button", { name: "Выбрать всех" }).click();
  await page.getByRole("button", { name: "Начать партию" }).click();
  await expect(page.getByText("Партия идёт")).toBeVisible();

  await page.getByRole("button", { name: "Добавить: Антон" }).click();
  // the app merges a duplicate of the same tap within 70ms (touch + click), so
  // separate taps need a human-like gap
  await page.waitForTimeout(120);
  await page.getByRole("button", { name: "Добавить: Антон" }).click();
  await page.getByRole("button", { name: "Добавить: Игорь" }).click();
  const undo = page.getByRole("button", { name: /Отменить последнее действие/ });
  await undo.click();
  await expect.poll(async () => (await stored(page))?.activeGames?.[0]?.undone?.length).toBe(1);
  const game = (await stored(page)).activeGames[0];
  expect(Object.values(game.scores).sort()).toEqual([0, 2]);

  await page.reload();
  await openGateIfShown(page);
  await ordinary(page);
  await expect(page.getByText("Партия идёт")).toBeVisible();

  await page.getByRole("button", { name: "Завершить партию" }).click();
  await expect(page.getByRole("button", { name: /Завершить матч и перейти к статистике/ })).toBeVisible();
  await page.getByRole("button", { name: /Завершить матч и перейти к статистике/ }).click();
  await expect.poll(async () => (await stored(page)).matches.length).toBe(1);
  const m = (await stored(page)).matches[0];
  expect(Object.values(m.scores).sort()).toEqual([0, 2]);
});

test("big mode: fast taps all count", async ({ page }) => {
  await seed(page, base());
  await openGame(page);
  await page.getByRole("button", { name: "Выбрать всех" }).click();
  await page.getByRole("button", { name: "Начать партию" }).click();
  await page.getByRole("button", { name: /Крупный режим/ }).click();
  const score = page.locator('[aria-label^="Счёт:"]').first();
  const box = await score.boundingBox();
  for (let i = 0; i < 8; i++) await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2 + 60);
  await expect.poll(() => scores(page)).toEqual(["8", "0"]);
  await page.getByRole("button", { name: "↶ Отменить" }).click();
  await expect.poll(() => scores(page)).toEqual(["7", "0"]);
});

test("a game saved by an older version still opens with its score", async ({ page }) => {
  await seed(
    page,
    base({
      activeGame: { id: "g1", participants: ["p1", "p2"], scores: { p1: 5, p2: 3 }, actionLog: [], gameType: "russian", mode: "free", startedAt: new Date().toISOString() },
    })
  );
  await openGame(page);
  await ordinary(page);
  await expect(page.getByText("Партия идёт")).toBeVisible();
  await expect(page.getByRole("button", { name: "Добавить: Антон" })).toBeVisible();
  await expect.poll(() => scores(page)).toEqual(["5", "3"]);
  await expect(page.getByRole("button", { name: /Отменить последнее действие/ })).toBeDisabled();
});

test("deleting a match asks first, goes to trash and can be restored", async ({ page }) => {
  const match = { id: "m1", date: "2024-05-01T10:00:00Z", participants: ["p1", "p2"], scores: { p1: 8, p2: 3 }, winnerId: "p1", gameType: "russian" };
  await seed(page, base({ matches: [match] }));
  await openGame(page);
  await page.locator("nav").getByRole("button", { name: "История" }).click();
  page.once("dialog", (d) => d.dismiss());
  await page.getByRole("button", { name: "Действия с партией" }).click();
  await page.getByRole("button", { name: "Удалить партию", exact: true }).click();
  expect((await stored(page)).matches).toHaveLength(1);
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Действия с партией" }).click();
  await page.getByRole("button", { name: "Удалить партию", exact: true }).click();
  await expect.poll(async () => (await stored(page)).trash.length).toBe(1);
  await page.getByRole("button", { name: "Вернуть" }).first().click();
  await expect.poll(async () => (await stored(page)).matches.length).toBe(1);
});

test("fixed tab palette and CSV export", async ({ page }) => {
  const match = { id: "m1", date: "2024-05-01T10:00:00Z", participants: ["p1", "p2"], scores: { p1: 8, p2: 3 }, winnerId: "p1", gameType: "russian" };
  await seed(page, base({ matches: [match] }));
  await openGame(page);
  await more(page, "Копии и экспорт");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Таблица \(CSV\)/ }).click()]);
  expect(download.suggestedFilename()).toMatch(/\.csv$/);
  const text = await (await download.createReadStream()).toArray().then((c) => Buffer.concat(c).toString("utf8"));
  expect(text).toContain("Антон");
  expect(text).toContain("История партий");

  await expect(page.locator(".modern-app")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("switch", { name: "Тёмная тема" })).toHaveCount(0);
});

test("wipe device data needs the confirmation word", async ({ page }) => {
  await seed(page, base());
  await openGame(page);
  await more(page, "Копии и экспорт");
  await page.getByText("Удаление данных", { exact: true }).click();
  page.once("dialog", (d) => d.accept("нет"));
  await page.getByRole("button", { name: "Удалить мои данные с устройства" }).click();
  expect((await stored(page)).players).toHaveLength(2);
  page.once("dialog", (d) => d.accept("удалить"));
  await page.getByRole("button", { name: "Удалить мои данные с устройства" }).click();
  await expect(page.getByRole("heading", { name: "Конфиденциальность", exact: true })).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("billiards-")))).toEqual([]);
});

const four = [
  { id: "p1", name: "Антон", color: "#E4032E" },
  { id: "p2", name: "Игорь", color: "#0057B8" },
  { id: "p3", name: "Сергей", color: "#F0B429" },
  { id: "p4", name: "Ваня", color: "#5B2C82" },
];

test("two games at once: each table keeps its own score", async ({ page }) => {
  await seed(page, base({ players: four }));
  await openGame(page);
  await page.getByRole("button", { name: "Антон", exact: true }).click();
  await page.getByRole("button", { name: "Игорь", exact: true }).click();
  await page.getByRole("button", { name: "Начать партию" }).click();
  await page.getByRole("button", { name: "Добавить: Антон" }).click();

  await page.getByRole("button", { name: /Новая партия за другим столом/ }).click();
  // players at the first table can't be picked again
  await expect(page.getByRole("button", { name: /Антон · за столом/ })).toBeDisabled();
  await page.getByRole("button", { name: "Сергей", exact: true }).click();
  await page.getByRole("button", { name: "Ваня", exact: true }).click();
  await page.getByRole("button", { name: "Начать партию" }).click();
  await page.getByRole("button", { name: "Добавить: Ваня" }).click();
  await page.waitForTimeout(120);
  await page.getByRole("button", { name: "Добавить: Ваня" }).click();

  await expect.poll(async () => (await stored(page)).activeGames?.length).toBe(2);
  await page.getByRole("button", { name: /Все партии \(2\)/ }).click();
  await page.getByRole("button", { name: /Открыть партию: Антон, Игорь/ }).click();
  await ordinary(page);
  await expect.poll(() => scores(page)).toEqual(["1", "0"]);
  await page.getByRole("button", { name: "Завершить партию" }).click();
  await page.getByRole("button", { name: /Завершить матч и перейти к статистике/ }).click();
  await expect.poll(async () => (await stored(page)).matches.length).toBe(1);
  const s = await stored(page);
  expect(s.activeGames).toHaveLength(1);
  expect(s.activeGames[0].scores).toEqual({ p3: 0, p4: 2 });
});

for (const big of [false, true]) test(`kolhoz: round results after position change (${big ? "big" : "ordinary"} view)`, async ({ page }) => {
  await seed(page, base({ players: four.slice(0, 3).concat(four[3]), russianMode: "kolhoz" }));
  await openGame(page);
  for (const n of ["Ваня", "Сергей", "Антон"]) await page.getByRole("button", { name: n, exact: true }).click();
  await expect(page.getByText("Как считаем")).toHaveCount(0);
  await expect(page.getByLabel("Ставка, рублей")).toHaveCount(0);
  await page.getByRole("button", { name: "Начать партию" }).click();

  // the ball value starts at 1 in every new game
  await expect(page.getByRole("button", { name: "1", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "3", exact: true }).click();
  await page.getByRole("button", { name: "Добавить: Ваня" }).click();
  await page.waitForTimeout(120);
  await page.getByRole("button", { name: "Добавить: Ваня" }).click();
  // A nominated 3-point penalty must remove 3 in both interfaces; undo restores it.
  if (big) {
    await page.getByRole("button", { name: /Крупный режим/ }).click();
    await page.getByRole("button", { name: "Убрать (ошибка/штраф): Ваня", exact: true }).click();
    await expect.poll(async () => (await stored(page)).activeGames[0].scores.p4).toBe(3);
    await page.locator(".kolhoz-big-menu summary").click();
    await page.getByRole("button", { name: "Отменить последнее действие", exact: true }).click();
    await ordinary(page);
  } else {
    await page.getByRole("button", { name: "Убрать у Ваня: 3 очк.", exact: true }).click();
    await expect.poll(async () => (await stored(page)).activeGames[0].scores.p4).toBe(3);
    await page.locator(".game-actions summary").click();
    await page.getByRole("button", { name: "Отменить последнее действие", exact: true }).click();
  }
  await expect.poll(async () => (await stored(page)).activeGames[0].scores.p4).toBe(6);
  if (big) await page.getByRole("button", { name: /Крупный режим/ }).click();
  await page.getByRole("button", { name: "Начать 2-й круг", exact: true }).click();
  await page.getByRole("dialog", { name: "Порядок игроков · круг 2" }).getByRole("button", { name: "Начать 2-й круг", exact: true }).click();
  if (big) await ordinary(page);
  await expect.poll(async () => (await stored(page))?.activeGames?.[0]?.kolhoz?.rounds?.length).toBe(1);
  expect((await stored(page)).activeGames[0].kolhoz.order).toEqual(["p4", "p1", "p3"]);
  await expect.poll(() => scores(page)).toEqual(["0", "0", "0"]);

  if (big) {
    await page.getByRole("button", { name: /Крупный режим/ }).click();
    await page.getByRole("button", { name: "Завершить", exact: true }).click();
  } else {
    await page.getByRole("button", { name: "Завершить партию" }).click();
  }
  const result = page.getByRole("dialog", { name: "Итоги матча" });
  await expect(result.getByRole("heading", { name: "Итог по игрокам" })).toBeVisible();
  const debts = result.getByRole("region", { name: "Кто кому должен" });
  await expect(debts.locator("li")).toHaveCount(1);
  await expect(debts.locator("li")).toHaveText(/Антон.*Ваня.*6 очк/);
  await result.getByText("Детали по кругам · 1", { exact: true }).click();
  await result.getByText("Круг 1", { exact: true }).click();
  await expect(result.getByText("Кто кому должен за круг")).toBeVisible();
  await expect(result.locator(".kolhoz-round-amount").first()).toBeVisible();
  await expect(result.getByRole("table")).toHaveCount(0);
  await page.getByRole("button", { name: /Завершить матч и перейти к статистике/ }).click();
  const m = (await stored(page)).matches[0];
  expect(m).not.toHaveProperty("stake");
  expect(m.kolhozNet).toEqual({ p4: 6, p1: -6, p3: 0 }); // Ваня забивал Антону
});

test("kolhoz: correcting a current order never advances the round", async ({ page }) => {
  await seed(page, base({ players: four, russianMode: "kolhoz" }));
  await openGame(page);
  for (const n of ["Ваня", "Сергей", "Антон"]) await page.getByRole("button", { name: n, exact: true }).click();
  await page.getByRole("button", { name: "Начать партию" }).click();
  const next = n => page.getByRole("button", { name: `Начать ${n}-й круг`, exact: true });
  const corrected = n => page.getByRole("dialog", { name: `Смена позиций · круг ${n}` });
  const newRound = n => page.getByRole("dialog", { name: `Порядок игроков · круг ${n}` });
  const g = async () => (await stored(page)).activeGames[0];
  const positions = () => page.getByRole("button", { name: /Смена позиций/ }).click();
  const choose = (modal, player) => modal.locator("button[aria-pressed]").filter({
    has: page.locator("strong").filter({ hasText: new RegExp(`^${player}$`) }),
  }).click();
  await expect(next(2)).toBeDisabled();
  await positions();
  await choose(corrected(1), "Ваня"); await choose(corrected(1), "Антон");
  await corrected(1).getByRole("button", { name: "Сохранить порядок" }).click();
  await expect.poll(async () => (await g()).kolhoz.order).toEqual(["p1", "p3", "p4"]);
  await expect(next(2)).toBeDisabled();

  await page.getByRole("button", { name: "5", exact: true }).click();
  await page.getByRole("button", { name: "Добавить: Ваня", exact: true }).click();
  const before = await g();
  await expect(page.getByText("Сергей -5", { exact: true })).toBeVisible();
  await next(2).click();
  await newRound(2).getByRole("button", { name: "Отмена", exact: true }).click();
  expect(await g()).toEqual(before);

  await positions();
  await expect(corrected(1).getByText(/Очки останутся/)).toBeVisible();
  await choose(corrected(1), "Ваня"); await choose(corrected(1), "Антон");
  await corrected(1).getByRole("button", { name: "Сохранить порядок" }).click();
  await expect.poll(async () => (await g()).kolhoz.order).toEqual(["p4", "p3", "p1"]);
  expect((await g()).scores.p4).toBe(5);
  expect((await g()).kolhoz.rounds).toEqual([]);
  await expect(page.getByText("Антон -5", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: /Крупный режим/ }).click();
  if (process.env.PW_KOLHOZ_SCREENSHOTS) await page.locator(".fs-overlay").screenshot({ path: process.env.PW_KOLHOZ_SCREENSHOTS + "/kolhoz-next-round-controls.png", animations: "disabled" });
  await next(2).click(); await newRound(2).getByRole("button", { name: "Начать 2-й круг" }).click();
  const after = await g();
  expect(after.kolhoz.rounds).toEqual([{ order:["p4","p3","p1"], scores:before.scores }]);
  expect(Object.values(after.scores)).toEqual([0,0,0]);
  await expect(next(3)).toBeDisabled();
  await ordinary(page);
  await page.getByRole("button", { name: "Добавить: Антон", exact: true }).click();
  await positions();
  await choose(corrected(2), "Антон"); await choose(corrected(2), "Сергей");
  await corrected(2).getByRole("button", { name: "Сохранить порядок" }).click();
  expect((await g()).kolhoz.rounds).toEqual(after.kolhoz.rounds);
  await next(3).click(); await newRound(3).getByRole("button", { name: "Начать 3-й круг" }).click();
  await expect.poll(async () => (await g()).kolhoz.rounds.length).toBe(2);
  expect((await g()).kolhoz.rounds[0]).toEqual(after.kolhoz.rounds[0]);
  await expect(next(4)).toBeDisabled();
});

test("kolhoz: three-round mobile example displays exact pair debts", async ({ page }) => {
  const matchPlayers = [
    { id: "s", name: "Роман", color: "#677681" },
    { id: "a", name: "Алексей", color: "#C54A3B" },
    { id: "v", name: "Денис", color: "#396699" },
  ];
  const order = ["s", "a", "v"];
  await seed(page, base({ players: matchPlayers, matches: [{
    id: "kolhoz-three-round-demo", date: "2026-10-28T10:00:00Z", participants: order,
    mode: "kolhoz", gameType: "russian", winnerId: "a", breakerId: "s",
    scores: { s: 88, a: 86, v: 78 },
    settlement: { s: { a: -86, v: 88 }, a: { s: 86, v: -78 }, v: { s: -88, a: 78 } },
    kolhozRounds: [
      { order, scores: { s: 29, a: 28, v: 26 } },
      { order, scores: { s: 29, a: 29, v: 26 } },
      { order, scores: { s: 30, a: 29, v: 26 } },
    ],
  }] }));
  await openGame(page);
  await page.locator("nav").getByRole("button", { name: "История" }).click();
  await page.locator(".history-row").filter({ hasText: "Алексей" }).click();
  const totals = page.getByRole("region", { name: "Итог по игрокам" });
  await expect(totals.locator("li")).toHaveText([/Алексей.*\+8/, /Роман.*\+2/, /Денис.*−10/]);
  const pairs = page.getByRole("region", { name: "Кто кому должен" });
  await expect(pairs.locator("li")).toHaveText([/Роман.*Алексей.*86 очк/,/Денис.*Роман.*88 очк/,/Алексей.*Денис.*78 очк/]);
  await expect.poll(() => page.locator(".kolhoz-results").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  if (process.env.PW_KOLHOZ_SCREENSHOTS) await page.locator(".kolhoz-results").screenshot({ path: process.env.PW_KOLHOZ_SCREENSHOTS + "/kolhoz-mobile-collapsed.png", animations: "disabled" });
  await page.getByText("Детали по кругам · 3", { exact: true }).click();
  await page.getByText("Круг 1", { exact: true }).click();
  const first = page.locator(".kolhoz-round").first();
  await expect(first.getByText("Кто кому должен за круг")).toBeVisible();
  await expect(first.locator(".kolhoz-round-amount")).toHaveText([/29.*1/,/28.*\+2/,/26.*−3/]);
  if (process.env.PW_KOLHOZ_SCREENSHOTS) await page.locator(".kolhoz-rounds").screenshot({ path: process.env.PW_KOLHOZ_SCREENSHOTS + "/kolhoz-mobile-expanded.png", animations: "disabled" });
  await expect(page.getByText("Набрано очков за партию:", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Карточка результата", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Карточка результата" }).getByRole("img")).toBeVisible();
});

test("feedback form is in the «Ещё» tab", async ({ page }) => {
  await seed(page, base());
  await openGame(page);
  await more(page, "Помощь и обратная связь");
  await expect(page.getByRole("heading", { name: /Предложения и ошибки/ })).toBeVisible();
  await page.getByRole("button", { name: "Отправить" }).click();
  await expect(page.getByText("Напишите хотя бы пару слов")).toBeVisible();
});

test("«Ещё» shows how to install the app and a share button", async ({ page }) => {
  await seed(page, base());
  await openGame(page);
  await more(page, "Помощь и обратная связь");
  await expect(page.getByRole("heading", { name: /Установить на телефон/ })).toBeVisible();
  // no browser install prompt in tests → Android instructions (Pixel 7 profile)
  await expect(page.getByText(/Установить приложение» или «Добавить на главный экран/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Поделиться ссылкой/ })).toBeVisible();
});

test("a safety copy can be deleted; the data section is named plainly", async ({ page }) => {
  await seed(page, base({ matches: [{ id: "m1", date: "2024-05-01T10:00:00Z", participants: ["p1", "p2"], scores: { p1: 8, p2: 3 }, winnerId: "p1", gameType: "russian" }] }));
  await openGame(page);
  await more(page, "Копии и экспорт");
  await expect(page.getByText("Удаление данных", { exact: true })).toBeVisible();
  const copies = () => page.evaluate(() => JSON.parse(localStorage.getItem("billiards-safety-copies") || "[]").length);
  await expect.poll(copies).toBe(1); // automatic copy on start
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: /Удалить копию от/ }).click();
  await expect.poll(copies).toBe(0);
  await expect(page.getByText("Пока нет копий.")).toBeVisible();
});


test("editing a kolhoz round updates the winner and pair totals together", async ({ page }) => {
  await seed(page, base({ players: four.slice(0, 3), matches: [{
    id: "kolhoz-edit", date: "2026-10-28T10:00:00Z", participants: ["p1", "p2", "p3"],
    mode: "kolhoz", gameType: "russian", scores: { p1: 6, p2: 5, p3: 0 }, winnerId: "p2",
    kolhozRounds: [{ order: ["p1", "p2", "p3"], scores: { p1: 6, p2: 5, p3: 0 } }],
    kolhozNet: { p1: 1, p2: 5, p3: -6 },
  }] }));
  await openGame(page);
  await page.locator("nav").getByRole("button", { name: "История" }).click();
  await page.locator(".history-row").filter({ hasText: "Антон" }).click();
  await page.getByRole("button", { name: /Исправить счёт/ }).click();
  await page.getByRole("spinbutton", { name: "Антон · круг 1" }).fill("10");
  await page.getByRole("spinbutton", { name: "Игорь · круг 1" }).fill("1");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect.poll(async () => (await stored(page)).matches[0].winnerId).toBe("p1");
  const m = (await stored(page)).matches[0];
  expect(m.kolhozNet).toEqual({ p1: 9, p2: 1, p3: -10 });
  expect(m.scores).toEqual({ p1: 10, p2: 1, p3: 0 });
  const result = page.getByRole("region", { name: "Итог по игрокам" });
  await expect(result.locator("li").first()).toHaveText(/Антон.*\+9/);
  await page.getByText("Детали по кругам · 1", { exact: true }).click();
  await page.getByText("Круг 1", { exact: true }).click();
  await expect(page.getByText("Кто кому должен за круг")).toBeVisible();
});

test("password sign-in reports failure and clears the password; privacy remains accessible", async ({ page }) => {
  await seed(page, base());
  let submitted;
  await page.route("https://*.supabase.co/auth/v1/token?grant_type=password", async (route) => {
    submitted = route.request().postDataJSON();
    await route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "invalid_grant", error_description: "Invalid login credentials" }) });
  });
  await openGame(page);
  await more(page, "Клуб");
  await page.getByText("Вход по паролю", { exact: true }).click();
  await page.getByPlaceholder("Ваш email").fill("review-test@example.com");
  await page.getByLabel("Пароль аккаунта").fill("test-password-only");
  await page.getByRole("button", { name: "Войти по паролю", exact: true }).click();
  await expect(page.getByText("Не удалось войти. Проверьте email и пароль.")).toBeVisible();
  expect(submitted.email).toBe("review-test@example.com");
  expect(submitted.password).toBe("test-password-only");
  await expect(page.getByLabel("Пароль аккаунта")).toHaveValue("");
  await more(page, "О приложении");
  await expect(page.getByRole("link", { name: "Политика конфиденциальности" })).toHaveAttribute("href", "privacy.html");
});

test("password sign-in opens the authenticated club controls without an email code", async ({ page }) => {
  await seed(page, base());
  const user = { id: "00000000-0000-4000-8000-000000000001", aud: "authenticated", role: "authenticated", email: "review-test@example.com", app_metadata: { provider: "email" }, user_metadata: {}, created_at: new Date().toISOString() };
  const claims = Buffer.from(JSON.stringify({ sub: user.id, aud: "authenticated", role: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url");
  await page.route("https://*.supabase.co/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/auth/v1/token") {
      await route.fulfill({ contentType: "application/json", body: JSON.stringify({ access_token: "eyJhbGciOiJIUzI1NiJ9." + claims + ".test", token_type: "bearer", expires_in: 3600, refresh_token: "test-refresh-only", user }) });
    } else if (url.pathname === "/auth/v1/user") {
      await route.fulfill({ contentType: "application/json", body: JSON.stringify(user) });
    } else {
      await route.fulfill({ contentType: "application/json", body: "[]" });
    }
  });
  await openGame(page);
  await more(page, "Клуб");
  await page.getByText("Вход по паролю", { exact: true }).click();
  await page.getByPlaceholder("Ваш email").fill(user.email);
  await page.getByLabel("Пароль аккаунта").fill("test-password-only");
  await page.getByRole("button", { name: "Войти по паролю", exact: true }).click();
  await expect(page.getByText("Вы вошли как review-test@example.com.")).toBeVisible();
  await more(page, "Копии и экспорт");
  await page.getByText("Удаление данных", { exact: true }).click();
  await expect(page.getByRole("button", { name: "Удалить аккаунт", exact: true })).toBeVisible();
});

test("untrusted player names remain text and oversized backup imports preserve data", async ({ page }) => {
  const name = "<img src=x onerror=window.__xss=1>";
  await seed(page, base({ players: [{ id: "safe", name, color: "#0057B8" }] }));
  await openGame(page);
  await expect(page.getByText(name, { exact: true })).toBeVisible();
  await expect(page.locator("img[src=x]")).toHaveCount(0);
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
  await more(page, "Копии и экспорт");
  let warning;
  page.once("dialog", async (dialog) => {
    warning = dialog.message();
    await dialog.dismiss();
  });
  await page.locator('input[type="file"]').setInputFiles({ name: "backup.json", mimeType: "application/json", buffer: Buffer.alloc(20 * 1024 * 1024 + 1, 32) });
  expect(warning).toContain("20 МБ");
  expect((await stored(page)).players[0].name).toBe(name);
});

test("invalid backup JSON structure cannot wipe existing players", async ({ page }) => {
  await seed(page, base());
  await openGame(page);
  await more(page, "Копии и экспорт");
  const message = page.waitForEvent("dialog");
  await page.locator('input[type="file"]').setInputFiles({ name: "backup.json", mimeType: "application/json", buffer: Buffer.from("{}") });
  const dialog = await message;
  expect(dialog.type()).toBe("alert");
  await dialog.dismiss();
  expect((await stored(page)).players).toEqual(players);
});

test("production CSP blocks inline script execution", async ({ page }) => {
  await seed(page, base());
  await page.goto("/");
  await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveAttribute("content", /script-src 'self'/);
  await page.evaluate(() => {
    const script = document.createElement("script");
    script.textContent = "window.__inlineSecurityProbe = true";
    document.head.appendChild(script);
  });
  expect(await page.evaluate(() => window.__inlineSecurityProbe)).toBeUndefined();
});


test("club rules gate sync, private reports work, and blocking hides club content across reload", async ({ page }) => {
  await seed(page, base());
  const user = { id: "00000000-0000-4000-8000-000000000001", aud: "authenticated", role: "authenticated", email: "review-test@example.com", app_metadata: { provider: "email" }, user_metadata: {}, created_at: new Date().toISOString() };
  const club = { id: "10000000-0000-4000-8000-000000000001", code: "TESTCODE", name: "Тестовый клуб", created_by: user.id };
  const claims = Buffer.from(JSON.stringify({ sub: user.id, aud: "authenticated", role: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url");
  let reads = 0; let report = null; let removed = false;
  await page.route("https://*.supabase.co/**", async route => {
    const url = new URL(route.request().url());
    let response = [];
    if (url.pathname === "/auth/v1/token") response = { access_token: "eyJhbGciOiJIUzI1NiJ9." + claims + ".test", token_type: "bearer", expires_in: 3600, refresh_token: "test-refresh-only", user };
    else if (url.pathname === "/auth/v1/user") response = user;
    else if (url.pathname === "/rest/v1/club_members") {
      if (route.request().method() === "DELETE") { removed = true; response = null; }
      else if (url.searchParams.get("select").startsWith("club_id")) response = { club_id: club.id, clubs: club };
      else response = [{ user_id: user.id, display_name: "Участник теста" }];
    } else if (url.pathname === "/rest/v1/club_state") {
      reads++;
      response = { data: base({ players: [{ id: "remote", name: "Клубный игрок" }] }), updated_at: new Date().toISOString() };
    } else if (url.pathname === "/rest/v1/feedback") { report = route.request().postDataJSON(); response = null; }
    await route.fulfill({ contentType: "application/json", body: JSON.stringify(response) });
  });
  await openGame(page);
  await more(page, "Клуб");
  await page.getByText("Вход по паролю", { exact: true }).click();
  await page.getByPlaceholder("Ваш email").fill(user.email);
  await page.getByLabel("Пароль аккаунта").fill("test-password-only");
  await page.getByRole("button", { name: "Войти по паролю", exact: true }).click();
  await page.getByRole("button", { name: "Открыть клуб «Тестовый клуб»", exact: true }).click();
  await expect(page.getByText("Тестовый клуб", { exact: true })).toBeVisible();
  await expect(page.getByText("До принятия правил", { exact: false })).toBeVisible();
  expect(reads).toBe(0);
  await expect(page.getByRole("button", { name: "Принять правила клубов" })).toBeDisabled();
  await page.getByRole("checkbox", { name: "Я прочитал и принимаю правила клубов" }).check();
  await page.getByRole("button", { name: "Принять правила клубов" }).click();
  await expect.poll(() => reads).toBeGreaterThan(0);
  await expect(page.getByRole("button", { name: "Пожаловаться на содержимое или участника" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Заблокировать клуб и скрыть его данные" })).toHaveCount(0);
  await more(page, "Помощь и обратная связь");
  await page.getByRole("button", { name: "Пожаловаться на содержимое или участника" }).click();
  await page.getByLabel("На кого жалоба").selectOption(user.id);
  await page.getByLabel("Причина жалобы").fill("Тестовое нарушение, без реальных данных");
  await page.getByRole("button", { name: "Отправить жалобу", exact: true }).click();
  await expect(page.getByText("Жалоба отправлена разработчику.", { exact: false })).toBeVisible();
  expect(report.message).toContain(club.id);
  expect(report.message).toContain(user.id);
  expect(report.message).toContain("Тестовое нарушение");
  if (process.env.CLUB_SAFETY_SCREENSHOT) await page.screenshot({ path: process.env.CLUB_SAFETY_SCREENSHOT });
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Заблокировать клуб и скрыть его данные" }).click();
  await expect.poll(() => removed).toBe(true);
  await expect.poll(async () => page.evaluate(() => JSON.parse(localStorage.getItem("billiards-profile/user/00000000-0000-4000-8000-000000000001/club/10000000-0000-4000-8000-000000000001/billiards-club-data"))?.players)).toEqual([]);
  await openGateIfShown(page);
  await more(page, "Клуб");
  await expect(page.getByText("Заблокированные клубы на этом устройстве:")).toBeVisible();
  await expect(page.getByRole("button", { name: "Снять блокировку" })).toBeVisible();
  const afterBlock = reads;
  await page.reload();
  await openGateIfShown(page);
  await more(page, "Клуб");
  await expect(page.getByRole("button", { name: "Снять блокировку" })).toBeVisible();
  expect(reads).toBe(afterBlock);
});
