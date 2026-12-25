/**
 * The staff inbox. Everything that should reach a person goes through notify(), so adding
 * email later means registering one sender; nothing that calls notify() changes.
 */
import { and, eq, inArray, or } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import { admins, staffNotifications } from "../../shared/schema";

export type EmailSender = (to: string, subject: string, text: string) => Promise<void>;
let sendEmail: EmailSender | null = null;
export const setEmailSender = (sender: EmailSender | null) => { sendEmail = sender; };

export interface Notice {
  /** Account ids, or everyone who reviews articles, or everyone who runs programming. */
  to: (number | null | undefined)[] | "editors" | "producers";
  /** Whoever caused it; they are not told about their own action. */
  actorId?: number;
  type: string;
  message: string;
  link?: string;
}

/** Never throws: a failed notice must not undo the work that caused it. */
export async function notify(database: PgDatabase<any, any, any>, notice: Notice): Promise<void> {
  try {
    const wanted = notice.to === "editors"
      ? inArray(admins.role, ["editor", "admin"])
      : notice.to === "producers"
      ? or(eq(admins.role, "admin"), eq(admins.radioRole, "producer"))
      : inArray(admins.id, notice.to.filter((id): id is number => typeof id === "number").concat(0));
    const people = (await database.select().from(admins).where(and(wanted, eq(admins.active, true))))
      .filter(a => a.id !== notice.actorId);

    for (const person of people) {
      const [saved] = await database.insert(staffNotifications)
        .values({ adminId: person.id, type: notice.type, message: notice.message, link: notice.link })
        .returning();
      if (sendEmail && person.email) {
        const to = person.email;
        sendEmail(to, "Enamorado: " + notice.message, `${notice.message}\n${notice.link ?? ""}`)
          .then(() => database.update(staffNotifications).set({ emailedAt: new Date() }).where(eq(staffNotifications.id, saved.id)))
          .catch(error => console.error("[inbox] email failed:", error.message));
      }
    }
  } catch (error) {
    console.error("[inbox] could not record a notice:", (error as Error).message);
  }
}
