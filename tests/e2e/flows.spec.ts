import { expect, test } from "@playwright/test";
import { addTask, newUser, readTimer } from "./helpers";

test.describe.configure({ mode: "serial" });

test("Flow A — personal studying persists across leaving and returning", async ({ browser }) => {
  const { page } = await newUser(browser, "Ada Personal");
  await page.getByRole("link", { name: "Open my room" }).click();
  await page.waitForURL(/\/room$/);

  await addTask(page, "Read chapter 4");
  await addTask(page, "Problem set 2");
  await addTask(page, "Flashcards");

  await expect.poll(() => readTimer(page, "Personal timer")).toBe(25 * 60);
  await page.getByRole("button", { name: "Start personal timer" }).click();
  await expect(page.getByRole("button", { name: "Pause personal timer" })).toBeVisible();

  await page.getByRole("checkbox", { name: 'Mark "Read chapter 4" as done' }).click();
  await expect(page.getByText("1/3 done")).toBeVisible();

  await page.getByRole("button", { name: /Focus mode/ }).click();
  await expect(page.getByRole("button", { name: /Exit focus/ })).toBeVisible();

  // Leave and return.
  await page.goto("/dashboard");
  await page.goto("/room");
  await expect(page.getByRole("button", { name: /Exit focus/ })).toBeVisible(); // Focus Mode is remembered
  await expect(page.getByRole("list", { name: "Active tasks" }).getByText("Problem set 2")).toBeVisible();
  await expect(page.getByRole("list", { name: "Completed tasks" }).getByText("Read chapter 4")).toBeVisible();
  await expect(page.getByRole("button", { name: "Pause personal timer" })).toBeVisible();
  const remaining = await readTimer(page, "Personal timer");
  expect(remaining).toBeLessThan(25 * 60);
  expect(remaining).toBeGreaterThan(23 * 60);

  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: /Focus mode/ })).toBeVisible();
});

test("Flows B, C & D — group room, two independent timers, realtime presence and chat", async ({ browser }) => {
  const owner = await newUser(browser, "Olivia Owner");
  const guest = await newUser(browser, "Gabe Guest");
  const a = owner.page;
  const b = guest.page;

  // ── Flow B: create a private room with a 50-minute group timer ──
  await a.getByRole("button", { name: "Create room" }).first().click();
  await a.fill("#room-name", "Calculus Night");
  await a.getByRole("radio", { name: /Private/ }).click();
  await a.getByRole("button", { name: "Continue" }).click();
  await a.getByRole("button", { name: "50 / 10 Deep Work" }).click();
  await a.getByRole("button", { name: "Create room" }).click();
  // The optional "Invite friends" step can be skipped.
  await a.getByRole("button", { name: "Skip for now" }).click();
  await a.waitForURL(/\/r\/[0-9a-f-]{36}/);
  const roomUrl = a.url().split("#")[0];

  const inviteField = a.getByRole("dialog").getByLabel("Invitation link");
  await expect(inviteField).toHaveValue(/\/invite\//);
  const inviteUrl = await inviteField.inputValue();
  await a.keyboard.press("Escape");

  // Private room: a non-member without an invite can't get in.
  await b.goto(roomUrl);
  await expect(b.getByText("Room not found")).toBeVisible();

  await b.goto(inviteUrl);
  await expect(b.getByRole("heading", { name: "Calculus Night" })).toBeVisible();
  await b.getByRole("button", { name: "Join room" }).click();
  await b.waitForURL(roomUrl);

  // ── Flow D (part 1): presence ──
  await expect(a.getByText("In the room · 2")).toBeVisible();
  await expect(b.getByText("In the room · 2")).toBeVisible();

  // ── Flow C: both see the same synchronized group timer ──
  await expect.poll(() => readTimer(a, "Group timer")).toBe(50 * 60);
  await expect.poll(() => readTimer(b, "Group timer")).toBe(50 * 60);
  // Members can't control the group timer by default.
  await expect(b.getByRole("button", { name: "Start group timer" })).toBeDisabled();

  await a.getByRole("button", { name: "Start group timer" }).click();
  await expect(b.getByRole("button", { name: "Pause group timer" })).toBeVisible(); // still disabled for B, but state synced
  await b.waitForTimeout(2500);
  const [ga, gb] = await Promise.all([readTimer(a, "Group timer"), readTimer(b, "Group timer")]);
  expect(Math.abs(ga - gb)).toBeLessThanOrEqual(1);
  expect(ga).toBeLessThan(50 * 60);

  // User A: 25-minute personal timer (default 25/5).
  await a.getByRole("button", { name: "Start personal timer" }).click();
  await expect(a.getByRole("button", { name: "Pause personal timer" })).toBeVisible();

  // User B: a 40-minute personal countdown.
  await b.getByRole("button", { name: "Personal timer settings" }).click();
  await b.getByRole("radio", { name: /Countdown/ }).click();
  await b.getByLabel("Focus (min)").fill("40");
  await b.getByRole("button", { name: "Save schedule" }).click();
  await expect.poll(() => readTimer(b, "Personal timer")).toBe(40 * 60);
  await b.getByRole("button", { name: "Start personal timer" }).click();
  await expect(b.getByRole("button", { name: "Pause personal timer" })).toBeVisible();

  // Personal timers are independent of each other and of the group timer.
  const pa = await readTimer(a, "Personal timer");
  const pb = await readTimer(b, "Personal timer");
  expect(pa).toBeLessThanOrEqual(25 * 60);
  expect(pa).toBeGreaterThan(24 * 60);
  expect(pb).toBeLessThanOrEqual(40 * 60);
  expect(pb).toBeGreaterThan(39 * 60);
  expect(await readTimer(a, "Group timer")).toBeGreaterThan(49 * 60);

  // The owner pauses the group timer — both personal timers keep running.
  await a.getByRole("button", { name: "Pause group timer" }).click();
  await expect(b.getByRole("button", { name: "Resume group timer" })).toBeVisible();
  const pausedAt = await readTimer(b, "Group timer");
  const pbBefore = await readTimer(b, "Personal timer");
  await b.waitForTimeout(2500);
  expect(await readTimer(b, "Group timer")).toBe(pausedAt);
  expect(await readTimer(b, "Personal timer")).toBeLessThan(pbBefore);
  await expect(a.getByRole("button", { name: "Pause personal timer" })).toBeVisible();
  await expect(b.getByRole("button", { name: "Pause personal timer" })).toBeVisible();

  // User A refreshes: correct group (paused) and personal (running) states are restored.
  const paBeforeReload = await readTimer(a, "Personal timer");
  await a.reload();
  await expect(a.getByRole("button", { name: "Resume group timer" })).toBeVisible();
  expect(await readTimer(a, "Group timer")).toBe(pausedAt);
  await expect(a.getByRole("button", { name: "Pause personal timer" })).toBeVisible();
  const paAfterReload = await readTimer(a, "Personal timer");
  expect(paAfterReload).toBeLessThan(paBeforeReload + 1);
  expect(paAfterReload).toBeGreaterThan(paBeforeReload - 30);

  // ── Flow D (part 2): chat and shared task progress ──
  await b.getByLabel("Message", { exact: true }).fill("Hi! Good luck with calculus 📚");
  await b.keyboard.press("Enter");
  await expect(a.getByRole("log").getByText("Hi! Good luck with calculus 📚")).toBeVisible();

  await a.getByRole("button", { name: /Task sharing/ }).click();
  await a.getByRole("menuitem", { name: /Progress only/ }).click();
  await addTask(a, "Derivatives worksheet");
  await a.getByRole("checkbox", { name: 'Mark "Derivatives worksheet" as done' }).click();
  await expect(b.getByRole("progressbar", { name: "Olivia Owner's task progress" })).toHaveAttribute("aria-valuenow", "1");

  // One user disconnects; presence updates for the other.
  await guest.context.close();
  await expect(a.getByText("In the room · 1")).toBeVisible();

  await owner.context.close();
});

test("Unauthenticated visitors are sent to sign in", async ({ page }) => {
  await page.goto("/dashboard");
  await page.waitForURL(/\/sign-in/);
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
});

test("Invalid invitation links are handled gracefully", async ({ browser }) => {
  const { page, context } = await newUser(browser, "Ivy Invalid");
  await page.goto("/invite/not-a-real-token-1234567890");
  await expect(page.getByText("This invitation isn't valid")).toBeVisible();
  await context.close();
});
