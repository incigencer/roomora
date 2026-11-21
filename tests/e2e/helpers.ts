import { expect, type Browser, type Page } from "@playwright/test";

let counter = 0;

export async function newUser(browser: Browser, name: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const email = `${name.toLowerCase().replace(/\W/g, "")}.${Date.now()}.${counter++}@example.com`;
  await page.goto("/sign-up");
  await page.waitForLoadState("networkidle"); // first dev compile can re-render the form
  await page.fill("#name", name);
  await page.fill("#email", email);
  await page.fill("#password", "studyhard123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL(/\/dashboard/);
  return { context, page, email };
}

/** Parses "MM:SS" or "H:MM:SS" into seconds. */
export function toSeconds(clock: string): number {
  const parts = clock.trim().split(":").map(Number);
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

export async function readTimer(page: Page, name: "Group timer" | "Personal timer") {
  const el = page.getByRole("timer", { name: new RegExp(`^${name}:`) });
  await expect(el).toBeVisible();
  return toSeconds((await el.textContent()) ?? "0:00");
}

export async function addTask(page: Page, title: string) {
  await page.getByLabel("New task").fill(title);
  await page.getByRole("button", { name: "Add task" }).click();
  await expect(page.getByRole("list", { name: "Active tasks" }).getByText(title)).toBeVisible();
}

/** Creates a group room from the dashboard and lands in it (skipping the optional invite step). */
export async function createRoom(page: Page, name: string, visibility: "Public" | "Unlisted" | "Private" = "Public") {
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Create room" }).first().click();
  await page.fill("#room-name", name);
  await page.getByRole("radio", { name: new RegExp(visibility) }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Create room" }).click();
  const skip = page.getByRole("button", { name: "Skip for now" });
  await Promise.race([page.waitForURL(/\/r\/[0-9a-f-]{36}/), skip.waitFor()]);
  if (await skip.isVisible()) await skip.click();
  await page.waitForURL(/\/r\/[0-9a-f-]{36}/);
  await page.keyboard.press("Escape"); // the share dialog opens on a fresh room
  return page.url().split("#")[0];
}

/** Sends a chat message through the composer and waits for it to appear. */
export async function sendChat(page: Page, body: string) {
  await page.getByLabel("Message", { exact: true }).fill(body);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("log").getByText(body.split("\n")[0], { exact: false }).first()).toBeVisible();
}

/** True when the document itself does not scroll vertically (allowing a couple of pixels). */
export function pageDoesNotScroll(page: Page) {
  return page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 2);
}

/** The viewer's own username, as shown on the Friends page. */
export async function usernameOf(page: Page) {
  await page.goto("/friends");
  const text = await page.getByText(/Your username is @/).textContent();
  return text!.match(/@([a-z0-9_]+)/)![1];
}

/** Searches for `username` on the Add friends tab and returns the result row. */
export async function findPerson(page: Page, username: string) {
  await page.goto("/friends?tab=add");
  await page.getByLabel("Search by username").fill(username);
  const row = page.getByRole("list", { name: "Search results" }).getByRole("listitem").filter({ hasText: `@${username}` });
  await expect(row).toBeVisible();
  return row;
}
