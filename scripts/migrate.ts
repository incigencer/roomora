import "dotenv/config";
import { getDbHandle, runMigrations } from "../src/server/db";

runMigrations()
  .then(async () => {
    console.log("Migrations applied.");
    await (await getDbHandle()).close();
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
