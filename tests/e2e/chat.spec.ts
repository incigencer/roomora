import { expect, test } from "@playwright/test";
import { createRoom, newUser, pageDoesNotScroll, sendChat } from "./helpers";

test.describe.configure({ mode: "serial" });

const longBody = (n: number) => `Message ${n} from the study session\nline two\nline three\nline four\nline five`;

test("Chat stays inside its panel, replies sync across users and survive refresh, emoji insert at the caret", async ({ browser }) => {
  const owner = await newUser(browser, "Cleo Chat");
  const guest = await newUser(browser, "Remy Reply");
  const a = owner.page;
  const b = guest.page;

  const roomUrl = await createRoom(a, "Chatty Library");
  await b.goto(roomUrl);
  await expect(a.getByText("In the room · 2")).toBeVisible();

  // ── Many messages: the list scrolls, the page does not grow ──
  // The server allows 5 messages per 10 s per person, so each person sends one burst.
  for (let i = 1; i <= 5; i++) await sendChat(a, longBody(i));
  const aBurstAt = Date.now();
  for (let i = 6; i <= 9; i++) await sendChat(b, longBody(i));
  await expect(a.getByRole("log").getByText("Message 9 from the study session")).toBeVisible();

  const log = a.getByRole("log");
  expect(await log.evaluate((el) => el.scrollHeight > el.clientHeight + 100)).toBe(true);
  expect(await pageDoesNotScroll(a)).toBe(true);
  await expect(a.getByLabel("Message", { exact: true })).toBeInViewport();
  // Newest message was auto-scrolled into view.
  await expect(log.getByText("Message 9 from the study session")).toBeInViewport();

  // ── Reading older messages: a new one does not pull the reader down ──
  await log.evaluate((el) => (el.scrollTop = 0));
  await a.waitForTimeout(200);
  await sendChat(b, "Anyone up for a break?");
  await expect(a.getByRole("button", { name: /1 new/ })).toBeVisible();
  expect(await log.evaluate((el) => el.scrollTop)).toBeLessThan(50);
  await a.getByRole("button", { name: /1 new/ }).click();
  await expect(log.getByText("Anyone up for a break?")).toBeInViewport();

  // ── Replies: preview, cancel, send; B sees it live and after a refresh ──
  const original = log.locator("li", { hasText: "Anyone up for a break?" });
  await original.hover();
  await original.getByRole("button", { name: "Reply to Remy Reply" }).click();
  await expect(a.getByText("Replying to Remy Reply")).toBeVisible();
  await a.getByRole("button", { name: "Cancel reply" }).click();
  await expect(a.getByText("Replying to Remy Reply")).toHaveCount(0);

  await a.waitForTimeout(Math.max(0, 10_500 - (Date.now() - aBurstAt)));
  await original.hover();
  await original.getByRole("button", { name: "Reply to Remy Reply" }).click();
  await a.getByLabel("Message", { exact: true }).fill("Yes, in ten minutes!");
  await a.keyboard.press("Enter");
  await expect(a.getByText("Replying to Remy Reply")).toHaveCount(0);

  const quoteName = /In reply to Remy Reply: Anyone up for a break\?/;
  await expect(b.getByRole("button", { name: quoteName })).toBeVisible();
  await b.reload();
  await expect(b.getByRole("button", { name: quoteName })).toBeVisible();
  await b.getByRole("button", { name: quoteName }).click();
  await expect(b.getByRole("log").locator("li", { hasText: "Anyone up for a break?" }).first()).toHaveClass(/bg-accent-soft/);

  // ── Emoji: inserted at the caret, draft preserved, closes on Escape and outside click ──
  const box = a.getByLabel("Message", { exact: true });
  await box.fill("Hello world");
  await box.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(5, 5));
  await a.getByRole("button", { name: "Insert emoji" }).click();
  await a.getByLabel("Search emoji").fill("coffee");
  await a.getByRole("button", { name: "coffee", exact: true }).click();
  await expect(box).toHaveValue("Hello☕ world");
  await expect(box).toBeFocused();

  await a.getByRole("button", { name: "Insert emoji" }).click();
  await expect(a.getByLabel("Search emoji")).toBeVisible();
  await a.keyboard.press("ArrowDown"); // into the grid
  await a.keyboard.press("ArrowRight");
  await a.keyboard.press("Enter"); // second emoji: 😄
  await expect(box).toHaveValue(/😄/);
  await a.getByRole("button", { name: "Insert emoji" }).click();
  await a.keyboard.press("Escape");
  await expect(a.getByLabel("Search emoji")).toHaveCount(0);
  await a.getByRole("button", { name: "Insert emoji" }).click();
  await a.mouse.click(5, 300);
  await expect(a.getByLabel("Search emoji")).toHaveCount(0);
  await expect(box).toHaveValue(/^Hello☕/);

  // ── Deleting the original leaves the reply with a graceful placeholder ──
  const orig = a.getByRole("log").locator("li", { hasText: "Anyone up for a break?" }).first();
  await orig.hover();
  await orig.getByRole("button", { name: "Message options" }).click();
  await a.getByRole("menuitem", { name: "Delete message" }).click();
  await expect(b.getByText("Original message was deleted")).toBeVisible();
  await b.reload();
  await expect(b.getByText("Original message was deleted")).toBeVisible();

  // A reply quoting a long message, so the mobile check below covers a long one-line quote.
  const fifth = b.getByRole("log").locator("li", { hasText: "Message 5 from the study session" }).first();
  await fifth.hover();
  await fifth.getByRole("button", { name: "Reply to Cleo Chat" }).click();
  await sendChat(b, "Long quote check");

  // ── Mobile layout: the chat tab is height-constrained too, and nothing widens the page ──
  await b.setViewportSize({ width: 390, height: 844 });
  await b.getByRole("tab", { name: "Chat" }).click();
  await expect(b.getByLabel("Message", { exact: true })).toBeInViewport();
  expect(await pageDoesNotScroll(b)).toBe(true);
  expect(await b.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(await b.getByRole("log").evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);

  await owner.context.close();
  await guest.context.close();
});
