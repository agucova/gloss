import { test as base, type Page } from "@playwright/test";

import {
	authStorageValue,
	createUser,
	deleteUser,
	type TestUser,
	WEB_URL,
} from "./backend";

export { expect } from "@playwright/test";

export const test = base.extend<{
	/** Create a user that is deleted when the test ends. */
	newUser: (name: string, hasUsername?: boolean) => Promise<TestUser>;
	/** Open a page signed in as `user`, in its own browser context. */
	signIn: (user: TestUser) => Promise<Page>;
}>({
	newUser: async ({}, use) => {
		const users: TestUser[] = [];
		await use(async (name, hasUsername) => {
			const user = await createUser(name, hasUsername);
			users.push(user);
			return user;
		});
		await Promise.all(users.map(deleteUser));
	},

	signIn: async ({ browser, contextOptions }, use) => {
		const pages: Page[] = [];
		await use(async (user) => {
			// Stored once rather than through an init script, which would sign the
			// user back in on every navigation and hide sign-out bugs.
			const context = await browser.newContext({
				...contextOptions,
				baseURL: WEB_URL,
				storageState: {
					cookies: [],
					origins: [
						{
							origin: WEB_URL,
							localStorage: [
								{ name: "better-auth_cookie", value: authStorageValue(user) },
							],
						},
					],
				},
			});
			const page = await context.newPage();
			pages.push(page);
			return page;
		});
		await Promise.all(pages.map((page) => page.context().close()));
	},
});
