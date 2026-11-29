/** Disposable loopback CI only. Never reads DATABASE_URL or accepts a remote database. */
import { Pool } from "pg";

export type RecurringTestDatabase = {
  exec: (sql: string) => Promise<unknown>;
  query: (sql: string, values?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; affectedRows?: number }>;
  transaction: <T>(callback: (tx: RecurringTestDatabase) => Promise<T>) => Promise<T>;
  close: () => Promise<void>;
  adminQuery?: RecurringTestDatabase["query"];
};

export async function openRecurringPostgresTestDatabase(): Promise<RecurringTestDatabase> {
  const value = process.env.RECURRING_TEST_POSTGRES_URL;
  const url = new URL(value ?? "");
  if (process.env.RECURRING_TEST_DATABASE_KIND !== "isolated-ci"
    || !["localhost", "127.0.0.1"].includes(url.hostname)
    || url.pathname !== "/recurring_ci_test" || url.username !== "recurring_ci_admin"
    || url.search !== "" || !["postgres:", "postgresql:"].includes(url.protocol)) {
    throw new Error("Recurring tests require the isolated loopback CI database; operational databases are forbidden");
  }
  const pool = new Pool({ connectionString: value, max: 6, connectionTimeoutMillis: 3000,
    options: "-c statement_timeout=5000 -c lock_timeout=3000" });
  const control = await pool.connect();
  const identity = await control.query("SELECT current_database() AS name, to_regclass('public.tenants') AS existing");
  if (identity.rows[0].name !== "recurring_ci_test" || identity.rows[0].existing !== null) {
    control.release(); await pool.end();
    throw new Error("CI database must be empty before the recurring suite");
  }
  function adapter(client: Pick<typeof control, "query">): RecurringTestDatabase {
    return {
      exec: async sql => client.query(sql),
      query: async (sql, values) => {
        const result = await client.query(sql, values);
        return { rows: result.rows, affectedRows: result.rowCount ?? 0 };
      },
      transaction: async callback => {
        const connection = await pool.connect();
        try {
          await connection.query("BEGIN");
          await connection.query("SET LOCAL ROLE recurring_ci_runtime");
          const result = await callback(adapter(connection));
          await connection.query("COMMIT");
          return result;
        } catch (error) { await connection.query("ROLLBACK"); throw error; }
        finally { connection.release(); }
      },
      close: async () => { control.release(); await pool.end(); },
      adminQuery: async (sql, values) => {
        const result = await pool.query(sql, values);
        return { rows: result.rows, affectedRows: result.rowCount ?? 0 };
      },
    };
  }
  return adapter(control);
}
