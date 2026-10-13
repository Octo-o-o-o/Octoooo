import type Database from "better-sqlite3";
import { ConsumptionService as CoreConsumptionService } from "../modules/consumption/application/service.js";
import { ConsumptionStore } from "../adapters/sqlite/consumption.js";
import { assertSourceRoots, type ConsumptionConfig } from "./config.js";
import { readCodexBar, readCodexBarAll, readerIdentity, verifyReader } from "./codexbar.js";
import { readYousageCosts } from "./yousage.js";
import type { ConsumptionReader } from "../modules/consumption/ports/repository.js";
export type { ConsumptionReader } from "../modules/consumption/ports/repository.js";
export class ConsumptionService extends CoreConsumptionService<ReturnType<ConsumptionStore["query"]>> {
  constructor(db: Database.Database, config: ConsumptionConfig, reader: ConsumptionReader = { verify: verifyReader, identity: readerIdentity, read: readCodexBar, readAll: readCodexBarAll }, now = Date.now) {
    super(new ConsumptionStore(db, config.sourceIdentity), config, reader, { read: readYousageCosts, assertRoots: assertSourceRoots }, now);
  }
}
