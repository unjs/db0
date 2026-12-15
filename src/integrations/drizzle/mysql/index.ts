import type { Database } from "db0";
import { DB0MySqlSession, type DB0MySqlSessionOptions } from "./_session.ts";

import { DefaultLogger } from "drizzle-orm/logger";

import { MySqlAsyncDatabase, MySqlDialect } from "drizzle-orm/mysql-core";

import type { DrizzleMySqlConfig } from "drizzle-orm/mysql-core";

import type { AnyRelations, EmptyRelations } from "drizzle-orm";

import type { MySqlCodecs } from "drizzle-orm/mysql-core/codecs";
import { mysql2Codecs } from "drizzle-orm/mysql2/codecs";
import { planetscaleServerlessCodecs } from "drizzle-orm/planetscale-serverless/codecs";

import {
  assertNoCasingOption,
  trackSelectedFields,
  useJitMappers,
} from "../_utils.ts";

import type { DB0MySqlQueryResultHKT } from "./_session.ts";

export type { DrizzleMySqlConfig };

// Codecs
//
// drizzle v1 moved all column decoding out of the column classes and into
// codecs, so a dialect built without them (`noopCodecs`) returns whatever the
// driver produced: `boolean()` stays `1`, `bigint({ mode: "bigint" })` stays a
// number, and nothing matches `$inferSelect`. Every official driver therefore
// passes the codec set matching its client, and db0 has to do the same — per
// connector, since db0 sits on several clients.
//
// Note: Unlike the official drizzle drivers (`mysql2`, `planetscale-serverless`),
// db0 cannot reconfigure the connection per query to request raw text output
// for date/time/bigint types. The official drivers do this in their `prepareQuery`
// (e.g., mysql2 installs a `typeCast` that returns `field.string()` for
// DATE/DATETIME/TIMESTAMP, and sets `supportBigNumbers`). Since db0's
// connectors are generic and don't own the connection, we use the base driver
// codecs as-is. This means date/time columns may be returned as `Date` objects
// and BIGINT columns may be rounded to JS numbers by the driver. Users can
// work around this by using `:string` modes in their schema or by configuring
// their mysql2 pool with `supportBigNumbers: true` and `dateStrings: true`.

/** `drizzle-orm/mysql2` codecs for db0's `mysql2` connectors. */
export const db0Mysql2Codecs: MySqlCodecs = mysql2Codecs;

/**
 * `drizzle-orm/planetscale-serverless` codecs for db0's `planetscale` connector.
 */
export const db0PlanetscaleCodecs: MySqlCodecs = planetscaleServerlessCodecs;

/**
 * The codecs db0 uses for a MySQL connector when `config.codecs` is unset.
 *
 * Unknown connectors fall back to the `mysql2` set: every db0 MySQL connector
 * that is not PlanetScale speaks to a `mysql2` client. Pass `codecs` explicitly
 * for a client that decodes differently.
 */
export function mysqlCodecsFor(connector: string | undefined): MySqlCodecs {
  switch (connector) {
    case "planetscale": {
      return db0PlanetscaleCodecs;
    }
    default: {
      return db0Mysql2Codecs;
    }
  }
}

export type DrizzleMySqlDatabase<
  TRelations extends AnyRelations = EmptyRelations,
> = MySqlAsyncDatabase<DB0MySqlQueryResultHKT, TRelations> & {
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
  config?: DrizzleMySqlConfig<TRelations>,
): DrizzleMySqlDatabase<TRelations> {
  assertNoCasingOption(config);

  const dialect = trackSelectedFields(
    new MySqlDialect({
      useJitMappers: useJitMappers(config?.jit),
      codecs: config?.codecs ?? mysqlCodecsFor(db.connector),
    }),
  );

  let logger: DB0MySqlSessionOptions["logger"];
  if (config?.logger === true) {
    logger = new DefaultLogger();
  } else if (config?.logger !== false && config?.logger !== undefined) {
    logger = config.logger;
  }

  const relations = (config?.relations ?? {}) as TRelations;

  const session = new DB0MySqlSession(db, dialect, relations, {
    logger,
    paramsInErrors: config?.paramsInErrors,
  });

  const drizzleDb = new MySqlAsyncDatabase(
    dialect,
    session,
    relations,
  ) as DrizzleMySqlDatabase<TRelations>;

  drizzleDb.$client = db;

  return drizzleDb;
}
