import "dotenv/config";
import mongoose from "mongoose";
import Vendor from "./src/models/Vendor.js";
import PurchaseEntry from "./src/models/PurchaseEntry.js";
import PurchaseOrder from "./src/models/PurchaseOrder.js";
import SupplierLedger from "./src/models/SupplierLedger.js";

const models = [
  Vendor,
  PurchaseEntry,
  PurchaseOrder,
  SupplierLedger,
];

const timestamp = new Date().toISOString()
  .replace(/[-:.TZ]/g, "")
  .slice(0, 14);

const createdBackups = [];

try {
  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is missing");
  }

  await mongoose.connect(process.env.MONGO_URI);

  const db = mongoose.connection.db;

  console.log("Connected database:", db.databaseName);
  console.log("\nStarting read-and-copy backups...\n");

  for (const model of models) {
    const sourceName = model.collection.name;
    const backupName = `${sourceName}_backup_vendor_${timestamp}`;

    const source = db.collection(sourceName);
    const backup = db.collection(backupName);

    const existingBackup = await db
      .listCollections({ name: backupName }, { nameOnly: true })
      .hasNext();

    if (existingBackup) {
      throw new Error(`Backup collection already exists: ${backupName}`);
    }

    const sourceCount = await source.countDocuments();

    await db.createCollection(backupName);

    const cursor = source.find({});
    let copiedCount = 0;

    while (await cursor.hasNext()) {
      const batch = [];

      while (batch.length < 500 && await cursor.hasNext()) {
        batch.push(await cursor.next());
      }

      if (batch.length > 0) {
        await backup.insertMany(batch, { ordered: true });
        copiedCount += batch.length;
      }
    }

    const backupCount = await backup.countDocuments();

    if (sourceCount !== backupCount || copiedCount !== sourceCount) {
      throw new Error(
        `Verification failed for ${sourceName}: original=${sourceCount}, copied=${copiedCount}, backup=${backupCount}`
      );
    }

    createdBackups.push({
      source: sourceName,
      backup: backupName,
      documents: backupCount,
    });

    console.log(`SUCCESS: ${sourceName}`);
    console.log(`Backup: ${backupName}`);
    console.log(`Documents: ${backupCount}\n`);
  }

  console.log("\n--- BACKUP VERIFICATION SUMMARY ---");
  console.log(JSON.stringify(createdBackups, null, 2));
  console.log("\nAll four backups verified successfully.");

} catch (error) {
  console.error("\nBACKUP ERROR:", error.message);
  console.error("Do not start migration until all four backups are verified.");
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
