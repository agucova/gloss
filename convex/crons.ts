import { cronJobs } from "convex/server";

import { internal } from "./_generated/api";

const crons = cronJobs();

// Sweep expired CLI auth pending rows once per hour. See
// convex/cliAuth.ts:cleanupExpired for the TTL policy.
crons.interval(
	"cleanup expired cli auth pending",
	{ hours: 1 },
	internal.cliAuth.cleanupExpired,
	{}
);

crons.interval(
	"restart due and interrupted curius work",
	{ minutes: 5 },
	internal.curiusWorker.sweep,
	{}
);

crons.interval(
	"delete stale curius friend feeds",
	{ hours: 24 },
	internal.curius.deleteStaleFriends,
	{}
);

crons.interval(
	"forget old client request ids",
	{ hours: 24 },
	internal.account.forgetOldCreateIds,
	{}
);

export default crons;
