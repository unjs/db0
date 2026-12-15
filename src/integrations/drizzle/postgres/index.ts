import type { Database } from "db0";
import { DB0PgSession, type DB0PgSessionOptions } from "./_session.ts";

import { DefaultLogger } from "drizzle-orm/logger";

import { PgAsyncDatabase, PgDialect } from "drizzle-orm/pg-core";

import type { DrizzlePgConfig } from "drizzle-orm/pg-core";

import type { AnyRelations, EmptyRelations } from "drizzle-orm";

import { refineCodecs } from "drizzle-orm/codecs";
import type { PgCodecs } from "drizzle-orm/pg-core/codecs";
import { nodePgCodecs } from "drizzle-orm/node-postgres/codecs";
import { pgliteCodecs } from "drizzle-orm/pglite/codecs";
import { neonServerlessCodecs } from "drizzle-orm/neon-serverless/codecs";

import {
  assertNoCasingOption,
  trackSelectedFields,
  useJitMappers,
} from "../_utils.ts";

import type { DB0PgQueryResultHKT } from "./_session.ts";

export type { DrizzlePgConfig };

// Codecs
//
// drizzle v1 moved all column decoding out of the column classes and into
// codecs, so a dialect built without them (`noopCodecs`) returns whatever the
// driver produced: `numeric({ mode: "number" })` stays a string, `bigint()`
// stays whatever the driver guessed, and nothing matches `$inferSelect`. Every
// official driver therefore passes the codec set matching its client, and db0
// has to do the same — per connector, since db0 sits on several clients.
//
// Note: Unlike the official drizzle drivers (node-postgres, pglite, etc.),
// db0 cannot reconfigure the connection per query to request raw text output
// for date/time types. The official drivers do this in their `prepareQuery`
// (e.g., node-postgres passes `types: nodePgRawTextTypes`). Since db0's
// connectors are generic and don't own the connection, we use the base driver
// codecs as-is. This means date/time columns will be returned as `Date` objects
// by the pg driver, which the codecs' `normalize` functions (expecting text)
// may not handle correctly. Users can work around this by using `:string` modes
// in their schema (e.g., `timestamp("created_at", { mode: "string" })`).

/** `drizzle-orm/node-postgres` codecs for db0's `pg` connectors. */
export const db0NodePgCodecs: PgCodecs = nodePgCodecs;

/** `drizzle-orm/pglite` codecs for db0's `pglite` connector. */
export const db0PgliteCodecs: PgCodecs = pgliteCodecs;

/** `drizzle-orm/neon-serverless` codecs for db0's `neon` connector. */
export const db0NeonCodecs: PgCodecs = neonServerlessCodecs;

/**
 * The codecs db0 uses for a Postgres connector when `config.codecs` is unset.
 *
 * Unknown connectors fall back to the `pg` set: every db0 Postgres connector
 * that is not PGlite or Neon speaks to a plain `pg` client. Pass `codecs`
 * explicitly for a client that decodes differently.
 */
export function pgCodecsFor(connector: string | undefined): PgCodecs {
  switch (connector) {
    case "pglite": {
      return db0PgliteCodecs;
    }
    case "neon": {
      return db0NeonCodecs;
    }
    default: {
      return db0NodePgCodecs;
    }
  }
}

export type DrizzlePgDatabase<
  TRelations extends AnyRelations = EmptyRelations,
> = PgAsyncDatabase<DB0PgQueryResultHKT, TRelations> & {
  /**
   * The db0 database this drizzle instance runs on.
   *
   * Drizzle drivers expose the underlying client as `$client`; db0's is the
   * `Database`, since the driver instance itself is only reachable
   * asynchronously through `db.getInstance()`.
   */
  $client: Database;
};

export function drizzle<TRelations extends AnyRelations = EmptyRelations>(
  db: Database,
  config?: DrizzlePgConfig<TRelations>,
): DrizzlePgDatabase<TRelations> {
  assertNoCasingOption(config);

  const dialect = trackSelectedFields(
    new PgDialect({
      useJitMappers: useJitMappers(config?.jit),
      codecs: config?.codecs ?? pgCodecsFor(db.connector),
    }),
  );

  let logger: DB0PgSessionOptions["logger"];
  if (config?.logger === true) {
    logger = new DefaultLogger();
  } else if (config?.logger !== false && config?.logger !== undefined) {
    logger = config.logger;
  }

  const relations = (config?.relations ?? {}) as TRelations;

  const session = new DB0PgSession(db, dialect, relations, {
    logger,
    paramsInErrors: config?.paramsInErrors,
  });

  const drizzleDb = new PgAsyncDatabase(
    dialect,
    session,
    relations,
  ) as DrizzlePgDatabase<TRelations>;

  drizzleDb.$client = db;

  return drizzleDb;
}
