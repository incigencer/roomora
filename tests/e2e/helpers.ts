import { expect, type Browser, type Page } from "@playwright/test";

let counter = 0;

export async function newUser(browser: Browser, name: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const email = `${name.toLowerCase().replace(/\W/g, "")}.${Date.now()}.${counter++}@example.com`;
  await page.goto("/sign-up");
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
