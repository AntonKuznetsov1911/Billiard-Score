import { test, expect } from "@playwright/test";

const host = "https://recovery-fixture.supabase.co";
const key = "sb-recovery-fixture-auth-token";
const marker = "billiards-last-account";
const account = n => ({ id: `00000000-0000-4000-8000-00000000000${n}`, email: `synthetic-${n}@example.invalid`, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {} });
const token = (user, expired = false) => {
  const expiry = Math.floor(Date.now() / 1000) + (expired ? -10 : 3600);
  const claims = Buffer.from(JSON.stringify({ sub: user.id, role: "authenticated", exp: expiry })).toString("base64url");
  return { access_token: `eyJhbGciOiJIUzI1NiJ9.${claims}.fixture`, token_type: "bearer", expires_at: expiry, expires_in: expiry - Math.floor(Date.now() / 1000), refresh_token: "fixture-not-a-credential", user };
};
const a = account(1), b = account(2);
const players = ["Первый", "Второй", "Третий"].map((name, i) => ({ id: "p" + i, name, color: "#0057B8" }));
const dataKey = id => `billiards-profile/user/${id}/personal/billiards-club-data`;
const initial = {
  players, matches: [], trash: [], theme: "light", gameType: "russian", russianMode: "kolhoz", updatedAt: 1,
  activeGame: { id: "synthetic-game", participants: players.map(p => p.id), scores: { p0: 4, p1: 2, p2: 1 }, actionLog: [], mode: "kolhoz", gameType: "russian", startedAt: "2026-01-01T10:00:00Z" }
};
const saved = page => page.evaluate(k => JSON.parse(localStorage.getItem(k)), marker);
async function fixture(page, start = "down") {
  let phase = start;
  let privateCalls = 0;
  let refreshes = 0;
  await page.context().routeWebSocket(/.*/, ws => ws.close());
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin === "http://localhost:4173") return route.continue();
    if (url.origin !== host) return route.abort();
    const send = (json, status = 200) => route.fulfill({ json, status });
    if (url.pathname === "/auth/v1/token") {
      refreshes++;
      if (phase === "down") return send({ message: "Synthetic outage" }, 503);
      if (phase === "invalid") return send({ code: "refresh_token_not_found", message: "Invalid refresh token" }, 400);
      return send(token(phase === "switch" ? b : a));
    }
    if (url.pathname === "/auth/v1/logout") return route.fulfill({ status: 204 });
    privateCalls++;
    if (url.pathname === "/auth/v1/user") return send(phase === "switch" ? b : a);
    if (url.pathname.endsWith("/save_personal_state")) return send(true);
    return send(null);
  });
  await page.addInitScript(({ initial, marker, a, key, session, data }) => {
    if (sessionStorage.getItem("recovery-seeded")) return;
    sessionStorage.setItem("recovery-seeded", "1");
    localStorage.setItem("billiards-onboarding-v1", "1");
    localStorage.setItem("billiards-privacy-acknowledged", "2026-11-12");
    localStorage.setItem(marker, JSON.stringify(a));
    localStorage.setItem(key, JSON.stringify(session));
    localStorage.setItem(data, JSON.stringify(initial));
  }, { initial, marker, a, key, session: token(a, true), data: dataKey(a.id) });
  return { phase: p => { phase = p; }, calls: () => privateCalls, refreshes: () => refreshes };
}
async function open(page) {
  await page.goto("/");
  const gate = page.getByRole("button", { name: "Русский бильярд", exact: true });
  await expect(gate.or(page.locator("nav")).first()).toBeVisible({ timeout: 15000 });
  if (await gate.isVisible()) await gate.click();
}
async function club(page) {
  const game = page.getByRole("button", { name: "⇥ К списку партий", exact: true });
  if (await game.isVisible()) await game.click();
  await page.locator("nav").getByRole("button", { name: "Ещё", exact: true }).click();
  await page.getByRole("button", { name: /^Клуб/ }).click();
}
async function reconnect(page) {
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
}
test.beforeEach(() => test.skip(process.env.PW_AUTH_RECOVERY !== "1", "Requires isolated fixture build"));
test("temporary refresh error preserves local Kolhoz, then sync resumes", async ({ page }) => {
  test.setTimeout(50000);
  const mock = await fixture(page);
  await open(page);
  await expect(page.getByText("Партия идёт")).toBeVisible();
  expect(await saved(page)).toMatchObject({ id: a.id });
  expect(mock.calls()).toBe(0);
  await club(page);
  await expect(page.getByText(/Офлайн-копия аккаунта synthetic-1/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Создать", exact: true })).toHaveCount(0);
  const prior = await page.evaluate(k => JSON.parse(localStorage.getItem(k)), dataKey(a.id));
  const attempts = mock.refreshes();
  await reconnect(page);
  await expect.poll(mock.refreshes, { timeout: 15000 }).toBeGreaterThan(attempts);
  expect(mock.calls()).toBe(0);
  mock.phase("ok");
  await expect.poll(async () => { await reconnect(page); return mock.calls(); }, { timeout: 18000 }).toBeGreaterThan(0);
  await expect(page.getByText("Вы вошли как synthetic-1@example.invalid.")).toBeVisible();
  const after = await page.evaluate(k => JSON.parse(localStorage.getItem(k)), dataKey(a.id));
  expect(after.activeGames ?? after.activeGame).toEqual(prior.activeGames ?? prior.activeGame);
});
test("invalid session or explicit logout does not restore cached identity", async ({ page }) => {
  const mock = await fixture(page, "invalid");
  await open(page);
  await expect.poll(() => saved(page)).toBeNull();
  mock.phase("switch");
  await club(page);
  await page.getByText("Вход по паролю", { exact: true }).click();
  await page.getByPlaceholder("Ваш email").fill(b.email);
  await page.getByLabel("Пароль аккаунта").fill("synthetic-password");
  await page.getByRole("button", { name: "Войти по паролю", exact: true }).click();
  await expect.poll(async () => (await saved(page))?.id).toBe(b.id);
  await expect(page.getByText("Вы вошли как synthetic-2@example.invalid.")).toBeVisible();
  await page.getByRole("button", { name: "Выйти из аккаунта", exact: true }).click();
  await expect.poll(() => saved(page)).toBeNull();
  await page.reload();
  await expect.poll(() => saved(page)).toBeNull();
  expect(await page.evaluate(k => localStorage.getItem(k), dataKey(a.id))).not.toBeNull();
});
