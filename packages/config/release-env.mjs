/**
 * Makes `.env.production` authoritative for release builds.
 *
 * Vite ranks variables already in `process.env` above every `.env*` file, and
 * several things on a developer machine put the development values there:
 * devenv's dotenv integration, direnv, and `bun run` itself, which loads
 * `.env` before the script starts. A release build launched from such a shell
 * would silently inline the development backend, so production mode discards
 * inherited `VITE_*` values and lets Vite read the files.
 *
 * Set `GLOSS_ENV_FROM_SHELL=true` to build a release against values passed
 * inline, e.g. for a preview deployment.
 *
 * @param {string} mode Vite mode of the current build.
 */
export function applyReleaseEnv(mode) {
	if (mode !== "production") return;
	if (process.env.GLOSS_ENV_FROM_SHELL === "true") return;
	for (const name of Object.keys(process.env)) {
		if (name.startsWith("VITE_")) delete process.env[name];
	}
}
