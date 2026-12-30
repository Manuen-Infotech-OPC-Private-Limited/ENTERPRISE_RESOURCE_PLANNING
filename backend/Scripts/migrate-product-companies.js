/**
 * Controlled one-time migration script: Assign the 6 existing global service
 * products in `products` to MANUEN INFOTECH (6a0d837fd7ace7063e6a8379).
 *
 * Usage (ONLY after explicit approval):
 *   node Scripts/migrate-product-companies.js
 *
 * Safety guarantees:
 * - Verifies target company (MANUEN INFOTECH) exists.
 * - Verifies exact 6 expected product _ids exist and match names/categories/prices.
 * - Aborts safely if any unexpected record or conflicting companyId exists.
 * - Idempotent: if all 6 already belong to MANUEN INFOTECH, exits cleanly with no writes.
 * - Preserves every existing product field and _id.
 * - Does not modify any other collection or index.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../.env'), override: true });

const TARGET_COMPANY_ID = '6a0d837fd7ace7063e6a8379';
const EXPECTED_PRODUCTS = [
  { _id: '6a0daeb1328f4e1d4a8ac206', name: 'E-Commerce Website', category: 'Website Development', price: 150000 },
  { _id: '6a0daeb1328f4e1d4a8ac207', name: 'Mobile App (Android + iOS)', category: 'Mobile App Development', price: 250000 },
  { _id: '6a0daeb1328f4e1d4a8ac208', name: 'CRM Software', category: 'Software Development', price: 180000 },
  { _id: '6a0daeb1328f4e1d4a8ac209', name: 'Cloud Hosting (Annual)', category: 'SaaS Services', price: 60000 },
  { _id: '6a0daeb1328f4e1d4a8ac20a', name: 'REST API Integration', category: 'API Services', price: 45000 },
  { _id: '6a0daeb1328f4e1d4a8ac20b', name: 'Monthly Maintenance', category: 'Maintenance Services', price: 15000 },
];

const run = async () => {
  if (!process.env.MONGO_URI) {
    throw new Error('MONGO_URI is missing in backend/.env');
  }

  await mongoose.connect(process.env.MONGO_URI);
  try {
    const db = mongoose.connection.db;
    const targetObjId = new mongoose.Types.ObjectId(TARGET_COMPANY_ID);

    // 1. Verify target company exists
    const company = await db.collection('companysettings').findOne(
      { _id: targetObjId },
      { projection: { _id: 1, companyName: 1, prefix: 1 } }
    );
    if (!company) {
      throw new Error(`STOP: Target company ${TARGET_COMPANY_ID} not found in companysettings.`);
    }
    console.log(`Verified target company: ${company.companyName} (${company._id})`);

    // 2. Inspect all existing products
    const col = db.collection('products');
    const existingDocs = await col.find({}).sort({ _id: 1 }).toArray();
    console.log(`Database: ${db.databaseName} | Collection: products | Count before: ${existingDocs.length}`);

    const expectedMap = new Map(EXPECTED_PRODUCTS.map((p) => [p._id, p]));
    const unexpectedDocs = existingDocs.filter((d) => !expectedMap.has(String(d._id)));
    if (unexpectedDocs.length > 0) {
      throw new Error(
        `STOP: Found unexpected product records not in approved list: ${unexpectedDocs
          .map((d) => `${d._id} (${d.name})`)
          .join(', ')}`
      );
    }

    const missingIds = EXPECTED_PRODUCTS.filter(
      (p) => !existingDocs.some((d) => String(d._id) === p._id)
    ).map((p) => p._id);
    if (missingIds.length > 0) {
      throw new Error(`STOP: Expected product IDs missing from database: ${missingIds.join(', ')}`);
    }

    const toMigrateIds = [];
    for (const doc of existingDocs) {
      const exp = expectedMap.get(String(doc._id));
      if (doc.name !== exp.name || doc.category !== exp.category || Number(doc.price) !== exp.price) {
        throw new Error(
          `STOP: Product ${doc._id} field mismatch. Expected ${JSON.stringify(exp)}, got ${JSON.stringify({
            name: doc.name,
            category: doc.category,
            price: doc.price,
          })}`
        );
      }

      if (doc.companyId !== undefined && doc.companyId !== null) {
        if (String(doc.companyId) !== TARGET_COMPANY_ID) {
          throw new Error(
            `STOP: Conflict — product ${doc._id} (${doc.name}) already has a different companyId (${doc.companyId}).`
          );
        }
        console.log(`Already migrated: ${doc._id} (${doc.name})`);
      } else {
        toMigrateIds.push(doc._id);
      }
    }

    if (toMigrateIds.length === 0) {
      console.log('No migration needed: all 6 expected products already belong to MANUEN INFOTECH.');
      return;
    }

    // 3. Apply safe backfill using $set on companyId ONLY (never overwrite conflicting companyId)
    const result = await col.updateMany(
      {
        _id: { $in: toMigrateIds },
        $or: [{ companyId: { $exists: false } }, { companyId: null }],
      },
      { $set: { companyId: targetObjId } }
    );
    console.log(`Updated documents: matched=${result.matchedCount}, modified=${result.modifiedCount}`);

    if (result.modifiedCount !== toMigrateIds.length) {
      throw new Error(
        `VERIFY FAIL: Expected to modify ${toMigrateIds.length} products, modified ${result.modifiedCount}.`
      );
    }

    // 4. Post-migration verification
    const afterDocs = await col.find({}).sort({ _id: 1 }).toArray();
    if (afterDocs.length !== existingDocs.length) {
      throw new Error(`VERIFY FAIL: Document count changed (${existingDocs.length} -> ${afterDocs.length}).`);
    }

    for (let i = 0; i < existingDocs.length; i++) {
      const before = existingDocs[i];
      const after = afterDocs[i];
      if (
        String(before._id) !== String(after._id) ||
        before.name !== after.name ||
        before.category !== after.category ||
        before.price !== after.price ||
        before.description !== after.description
      ) {
        throw new Error(`VERIFY FAIL: Non-companyId fields altered on product ${before._id}.`);
      }
      if (String(after.companyId) !== TARGET_COMPANY_ID) {
        throw new Error(`VERIFY FAIL: Product ${after._id} does not have target companyId.`);
      }
    }

    console.log('POST-MIGRATION VERIFIED: All 6 products preserved and assigned to MANUEN INFOTECH.');
  } finally {
    await mongoose.connection.close();
  }
};

run().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
