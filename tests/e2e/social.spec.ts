import { expect, test } from "@playwright/test";
import { findPerson, newUser, usernameOf } from "./helpers";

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
