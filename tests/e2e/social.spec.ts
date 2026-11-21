import { expect, test } from "@playwright/test";
import { befriend, findPerson, newUser, signIn, usernameOf } from "./helpers";

test.describe.configure({ mode: "serial" });

test("Friend requests: send, decline, cancel, accept, then remove — both sides stay in sync", async ({ browser }) => {
  const a = await newUser(browser, "Fiona Friend");
  const b = await newUser(browser, "Bruno Buddy");
  const bName = await usernameOf(b.page);
  await usernameOf(a.page);

  // Send → B declines.
  let row = await findPerson(a.page, bName);
  await expect(row).not.toContainText("@example.com");
  await row.getByRole("button", { name: "Add Bruno Buddy as a friend" }).click();
  await expect(row.getByRole("button", { name: "Cancel friend request to Bruno Buddy" })).toBeVisible();

  await b.page.goto("/friends?tab=requests");
  const incoming = b.page.getByRole("list", { name: "Incoming requests" });
  await expect(incoming.getByText("Fiona Friend")).toBeVisible();
  await b.page.getByRole("button", { name: "Decline friend request from Fiona Friend" }).click();
  await expect(b.page.getByText("No requests right now.")).toBeVisible();

  // Send again → A cancels; B's list updates live.
  row = await findPerson(a.page, bName);
  await row.getByRole("button", { name: "Add Bruno Buddy as a friend" }).click();
  await expect(incoming.getByText("Fiona Friend")).toBeVisible();
  await row.getByRole("button", { name: "Cancel friend request to Bruno Buddy" }).click();
  await expect(row.getByRole("button", { name: "Add Bruno Buddy as a friend" })).toBeVisible();
  await expect(b.page.getByText("No requests right now.")).toBeVisible();

  // Send again → B accepts; both see each other as friends.
  await row.getByRole("button", { name: "Add Bruno Buddy as a friend" }).click();
  await b.page.getByRole("button", { name: "Accept friend request from Fiona Friend" }).click();
  await b.page.getByRole("tab", { name: /My friends/ }).click();
  await expect(b.page.getByRole("list", { name: "My friends" }).getByText("Fiona Friend")).toBeVisible();
  await a.page.goto("/friends");
  await expect(a.page.getByRole("list", { name: "My friends" }).getByText("Bruno Buddy")).toBeVisible();

  // Minimal public profile.
  await a.page.getByRole("list", { name: "My friends" }).getByRole("link", { name: /Bruno Buddy/ }).click();
  await expect(a.page.getByRole("heading", { name: "Bruno Buddy" })).toBeVisible();
  await expect(a.page.getByText(`@${bName}`)).toBeVisible();
  await expect(a.page.getByRole("main").getByText("Friends", { exact: true })).toBeVisible();
  await expect(a.page.locator("main")).not.toContainText("@example.com");

  // Remove → gone for both.
  await a.page.goto("/friends");
  await a.page.getByRole("button", { name: "Remove Bruno Buddy from friends" }).click();
  await a.page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(a.page.getByText("No friends yet")).toBeVisible();
  await b.page.reload();
  await expect(b.page.getByRole("tab", { name: "My friends", exact: true })).toBeVisible();
  await b.page.getByRole("tab", { name: "My friends", exact: true }).click();
  await expect(b.page.getByText("No friends yet")).toBeVisible();

  await a.context.close();
  await b.context.close();
});

test("Direct invitations: invite a friend to a private room, offline delivery, accept grants access, decline and withdraw don't", async ({ browser }) => {
  const owner = await newUser(browser, "Oscar Owner");
  const friend = await newUser(browser, "Frida Friend");
  const other = await newUser(browser, "Carl Contact");
  const stranger = await newUser(browser, "Sid Stranger");
  const a = owner.page;
  await befriend(a, friend.page, "Frida Friend", "Oscar Owner");
  await befriend(a, other.page, "Carl Contact", "Oscar Owner");

  // Frida goes offline before anything is sent.
  await friend.context.close();

  // ── Create a private room and invite Frida in the optional step ──
  await a.goto("/dashboard");
  await a.getByRole("button", { name: "Create room" }).first().click();
  await a.fill("#room-name", "Physics Den");
  await a.getByRole("radio", { name: /Private/ }).click();
  await a.getByRole("button", { name: "Continue" }).click();
  await a.getByRole("button", { name: "Create room" }).click();
  await expect(a.getByRole("heading", { name: "Invite friends" })).toBeVisible();
  await expect(a.getByRole("button", { name: "Skip for now" })).toBeVisible();
  await a.getByRole("checkbox", { name: "Invite Frida Friend" }).check();
  await a.getByRole("button", { name: "Send invitation" }).click();
  await expect(a.getByRole("list", { name: "Friends to invite" }).getByText("Invited")).toBeVisible();
  await a.getByRole("button", { name: "Open room" }).click();
  await a.waitForURL(/\/r\/[0-9a-f-]{36}/);
  const roomUrl = a.url().split("#")[0];
  await a.keyboard.press("Escape");

  // ── Unauthorized users can't enter the private room ──
  await stranger.page.goto(roomUrl);
  await expect(stranger.page.getByText("Room not found")).toBeVisible();

  // ── Frida comes back: the invitation is waiting on her dashboard and in the bell ──
  const f = await signIn(browser, friend.email);
  await expect(f.page.getByRole("list", { name: "Room invitations" }).getByText("Physics Den")).toBeVisible();
  await expect(f.page.getByRole("button", { name: "Notifications, 1 unread" })).toBeVisible();
  await f.page.getByRole("button", { name: "Notifications, 1 unread" }).click();
  await expect(f.page.getByText(/Oscar Owner invited you to study in Physics Den/)).toBeVisible();
  await f.page.getByRole("button", { name: "Join room" }).click();
  await f.page.waitForURL(roomUrl);
  await expect(a.getByText("In the room · 2")).toBeVisible();
  // Membership is real: it survives a reload, and the invitation is used up.
  await f.page.reload();
  await expect(f.page.getByText("In the room · 2")).toBeVisible();
  await f.page.goto("/dashboard");
  await expect(f.page.getByRole("list", { name: "Room invitations" })).toHaveCount(0);

  // ── Invite from inside the room; Carl is online and gets it live ──
  const c = other.page;
  await c.goto("/dashboard");
  await expect(c.getByRole("button", { name: "Notifications", exact: true })).toBeVisible();
  await a.getByRole("button", { name: "Invite friends" }).click();
  const dialog = a.getByRole("dialog");
  await expect(dialog.getByText("In this room")).toBeVisible(); // Frida
  await dialog.getByRole("checkbox", { name: "Invite Carl Contact" }).check();
  await dialog.getByRole("button", { name: "Send invitation" }).click();
  await expect(c.getByRole("button", { name: "Notifications, 1 unread" })).toBeVisible(); // no reload
  await expect(c.getByRole("list", { name: "Room invitations" }).getByText("Physics Den")).toBeVisible();

  // Declining grants nothing.
  await c.getByRole("button", { name: "Decline invitation to Physics Den" }).click();
  await expect(c.getByRole("list", { name: "Room invitations" })).toHaveCount(0);
  await c.goto(roomUrl);
  await expect(c.getByText("Room not found")).toBeVisible();

  // A withdrawn invitation can't be used either.
  await dialog.getByRole("checkbox", { name: "Invite Carl Contact" }).check();
  await dialog.getByRole("button", { name: "Send invitation" }).click();
  await c.goto("/dashboard");
  await expect(c.getByRole("list", { name: "Room invitations" }).getByText("Physics Den")).toBeVisible();
  await dialog.getByRole("button", { name: "Withdraw invitation for Carl Contact" }).click();
  await expect(c.getByRole("list", { name: "Room invitations" })).toHaveCount(0);
  await c.getByRole("button", { name: /Notifications/ }).click();
  await expect(c.getByText("Invitation withdrawn").first()).toBeVisible();
  await c.goto(roomUrl);
  await expect(c.getByText("Room not found")).toBeVisible();

  for (const ctx of [owner.context, f.context, other.context, stranger.context]) await ctx.close();
});
