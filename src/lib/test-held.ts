import { testContainer, testJenkins } from "./containers";
import { WAYS } from "./databases";
import { isDatabase } from "./held";
import { testTeamcity } from "./teamcity";
import type { Job } from "./types";

// Whether a database, a container or Jenkins can be backed up with these settings. Nothing is stopped or written.
export const testHeld = (job: Job): Promise<string> => (isDatabase(job.type) ? WAYS[job.type].test(job) : job.type === "docker" ? testContainer(job) : job.type === "teamcity" ? testTeamcity(job) : testJenkins(job));
