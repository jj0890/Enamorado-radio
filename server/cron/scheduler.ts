import cron from "node-cron";
import { db } from "../db";
import { publishDueProjects } from "../editorial/publishing";
import { notifyDiscord, notifyScheduledPublish } from "../notifications/discord";

let alive: number | null = null;
/** When the job last completed, or started if it has not run yet. Read by /ready. */
export const schedulerAlive = () => alive;

// Every minute: publish articles that are 'ready' and whose scheduledAt has passed.
export function startScheduler() {
  alive = Date.now();
  cron.schedule("* * * * *", async () => {
    try {
      const { published, blocked } = await publishDueProjects(db);
      alive = Date.now();

      for (const project of published) {
        await notifyScheduledPublish(project.title, project.id);
        console.log(`[scheduler] Published editorial #${project.id}: ${project.title}`);
      }
      for (const { project, reason } of blocked) {
        console.warn(`[scheduler] Blocked editorial #${project.id}: ${reason}`);
        await notifyDiscord({
          title: "Scheduled publish blocked",
          description: `**${project.title}** could not be published: ${reason}`,
          color: "error",
        });
      }
    } catch (err) {
      console.error("[scheduler] Error in publish job:", err);
    }
  });

  console.log("[scheduler] Editorial publish scheduler started");
}
