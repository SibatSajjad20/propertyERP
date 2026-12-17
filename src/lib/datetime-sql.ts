import "server-only";

import { type Column, sql, type SQL } from "drizzle-orm";

export function sqlKarachiDueBeforeToday(dueColumn: Column | SQL): SQL {
  return sql`(timezone('Asia/Karachi', ${dueColumn}))::date < (timezone('Asia/Karachi', now()))::date`;
}

export function sqlKarachiDueOnOrAfterToday(dueColumn: Column | SQL): SQL {
  return sql`(timezone('Asia/Karachi', ${dueColumn}))::date >= (timezone('Asia/Karachi', now()))::date`;
}

export function sqlKarachiDueOnOrBeforeDaysFromToday(
  dueColumn: Column | SQL,
  days: number,
): SQL {
  return sql`(timezone('Asia/Karachi', ${dueColumn}))::date <= (timezone('Asia/Karachi', now()))::date + ${days}`;
}
