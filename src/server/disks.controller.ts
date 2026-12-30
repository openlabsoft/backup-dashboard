import { Controller } from "@nestjs/common";

// How much room the backups take, and the deleting of old ones. Reading needs the level "view", everything else "delete", see needs() in login.ts.
@Controller("api/disks")
export class DisksController {}
