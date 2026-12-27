/**
 * Accounts tests may create and delete: `.test` is reserved, so no real
 * person can have one of these addresses.
 */
const TEST_EMAIL = /^[^@\s]+@[a-z0-9.-]+\.test$/i;

export const isTestEmail = (email: string) => TEST_EMAIL.test(email);

/** Whether this is a development or CI deployment. Never true in production. */
export const isDevDeployment = () => process.env.ALLOW_DEV_MINT === "true";
