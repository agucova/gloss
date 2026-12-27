import { api } from "../../convex/_generated/api";
import { endSessions } from "../fixtures/backend";
import { expect, test } from "../fixtures/web";

const PRIVATE_ROUTES = ["/library", "/read-later", "/friends", "/settings"];

test("signed-out visitors see the landing page at /", async ({ page }) => {
	await page.goto("/");
	await expect(
		page.getByRole("heading", { level: 1, name: /closely/i })
	).toBeVisible();
	await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
});

for (const route of PRIVATE_ROUTES) {
	test(`signed-out visitors to ${route} are sent to sign in`, async ({
		page,
	}) => {
		await page.goto(route);
		await expect(page).toHaveURL(/\/login/);
		await expect(page.getByPlaceholder("you@example.com")).toBeVisible();
	});
}

test("the login page offers exactly the methods the backend can serve", async ({
	page,
	newUser,
}) => {
	const { client } = await newUser("Ada");
	const methods = await client.query(api.auth.getAuthCapabilities, {});

	await page.goto("/login");
	await expect(page.getByRole("button", { name: /passkey/i })).toBeVisible();
	await expect(page.getByRole("button", { name: /google/i })).toHaveCount(
		methods.google ? 1 : 0
	);
	await expect(page.getByRole("button", { name: /apple/i })).toHaveCount(
		methods.apple ? 1 : 0
	);
	await expect(page.getByPlaceholder("you@example.com")).toHaveCount(
		methods.magicLink ? 1 : 0
	);
});

test("a session survives reloads and direct navigation", async ({
	newUser,
	signIn,
}) => {
	const page = await signIn(await newUser("Ada"));
	await page.goto("/library");
	await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
	await page.reload();
	await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
	await expect(page).toHaveURL(/\/library$/);
});

test("signing out ends the session", async ({ newUser, signIn }) => {
	const page = await signIn(await newUser("Ada"));
	await page.goto("/");
	await page.getByRole("button", { name: /account menu/i }).click();
	await page.getByRole("menuitem", { name: "Sign out" }).click();
	await expect(
		page.getByRole("heading", { level: 1, name: /closely/i })
	).toBeVisible();

	await page.goto("/library");
	await expect(page).toHaveURL(/\/login/);
});

test("a session ended elsewhere is treated as signed out", async ({
	newUser,
	signIn,
}) => {
	const ada = await newUser("Ada");
	const page = await signIn(ada);
	await page.goto("/library");
	await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();

	await endSessions(ada);
	await page.goto("/settings");
	await expect(page).toHaveURL(/\/login/);
});
