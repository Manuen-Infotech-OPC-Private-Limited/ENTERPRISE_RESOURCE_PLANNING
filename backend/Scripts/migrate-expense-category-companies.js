
import mongoose from 'mongoose';
import 'dotenv/config';

const COMPANY = {
  MANUEN: new mongoose.Types.ObjectId('6a0d837fd7ace7063e6a8379'),
  VASUDHA: new mongoose.Types.ObjectId('6a0edb23294ce74194772f25'),
};

const CATEGORY_MAPPING = [
  { id: '6a0daeb0328f4e1d4a8ac1f5', company: 'MANUEN', name: 'Rent' },
  { id: '6a0daeb0328f4e1d4a8ac1f6', company: 'MANUEN', name: 'Utilities' },
  { id: '6a0daeb0328f4e1d4a8ac1f7', company: 'MANUEN', name: 'Travel' },
  { id: '6a0daeb0328f4e1d4a8ac1f8', company: 'VASUDHA', name: 'Office Supplies' },
  { id: '6a0daeb0328f4e1d4a8ac1f9', company: 'MANUEN', name: 'Software' },
  { id: '6a0daeb0328f4e1d4a8ac1fa', company: 'MANUEN', name: 'Marketing' },
  { id: '6a0db1e2e457e2c3d28492da', company: 'VASUDHA', name: 'Office Rent' },
  { id: '6a0db1e2e457e2c3d28492db', company: 'VASUDHA', name: 'Electricity Bill' },
  { id: '6a0db1e2e457e2c3d28492dc', company: 'VASUDHA', name: 'Water Bill' },
  { id: '6a0db1e2e457e2c3d28492dd', company: 'MANUEN', name: 'Internet Bill' },
  { id: '6a0db1e2e457e2c3d28492de', company: 'VASUDHA', name: 'Fuel Charges' },
  { id: '6a0db1e2e457e2c3d28492df', company: 'VASUDHA', name: 'Office Maintenance' },
  { id: '6a0db1e2e457e2c3d28492e0', company: 'VASUDHA', name: 'Staff Welfare' },
  { id: '6a0db1e2e457e2c3d28492e1', company: 'VASUDHA', name: 'Miscellaneous' },
];

const ORIGINAL_INTERNET_ID =
  new mongoose.Types.ObjectId('6a0db1e2e457e2c3d28492dd');

const VASUDHA_INTERNET_EXPENSE_ID =
  new mongoose.Types.ObjectId('6a2119c5d5273f40bb35ac09');

const applyMigration = process.argv.includes('--apply');

async function run() {
  let backupCategoryName;
  let backupExpenseName;

  try {
    if (!process.env.MONGO_URI) {
      throw new Error('MONGO_URI is missing from .env');
    }

    await mongoose.connect(process.env.MONGO_URI);

    const db = mongoose.connection.db;
    const categories = db.collection('expensecategories');
    const expenses = db.collection('expenses');
    const companies = db.collection('companysettings');

    console.log(
      applyMigration
        ? '\n========== APPLYING MIGRATION =========='
        : '\n========== MIGRATION DRY RUN =========='
    );

    // Validate both companies.
    for (const [key, id] of Object.entries(COMPANY)) {
      const company = await companies.findOne({ _id: id });

      if (!company) {
        throw new Error(`${key} company was not found.`);
      }

      console.log(`Verified company: ${company.companyName}`);
    }

    // Validate all existing category documents.
    for (const item of CATEGORY_MAPPING) {
      const category = await categories.findOne({
        _id: new mongoose.Types.ObjectId(item.id),
      });

      if (!category || category.name !== item.name) {
        throw new Error(`Category validation failed: ${item.name}`);
      }

      if (category.companyId) {
        throw new Error(
          `${item.name} already has a companyId. Review before migrating.`
        );
      }

      const duplicate = await categories.findOne({
        companyId: COMPANY[item.company],
        name: item.name,
        _id: { $ne: category._id },
      });

      if (duplicate) {
        throw new Error(
          `Duplicate ${item.name} exists for ${item.company}.`
        );
      }
    }

    // Verify the Vasudha Internet Bill expense.
    const vasudhaExpense = await expenses.findOne({
      _id: VASUDHA_INTERNET_EXPENSE_ID,
      category: ORIGINAL_INTERNET_ID,
      companyId: COMPANY.VASUDHA,
    });

    if (!vasudhaExpense) {
      throw new Error('Vasudha Internet Bill expense validation failed.');
    }

    const originalInternet = await categories.findOne({
      _id: ORIGINAL_INTERNET_ID,
    });

    if (!originalInternet) {
      throw new Error('Original Internet Bill category was not found.');
    }

    const indexList = await categories.listIndexes().toArray();
    const oldIndex = indexList.find((index) => index.name === 'name_1');
    const compoundIndex = indexList.find(
      (index) => index.name === 'companyId_1_name_1' && index.unique
    );

    if (!oldIndex || !oldIndex.unique) {
      throw new Error('Expected old unique name_1 index was not found.');
    }

    if (!compoundIndex) {
      throw new Error('Expected compound unique index is missing.');
    }

    console.log('\nAll pre-migration validations passed.');

    if (!applyMigration) {
      console.log('\nProposed changes:');
      console.log('- Assign companyId to 14 existing categories.');
      console.log('- Preserve original Internet Bill for Manuen.');
      console.log('- Drop old global name_1 unique index.');
      console.log('- Create separate Internet Bill for Vasudha.');
      console.log('- Update one Vasudha expense category reference.');
      console.log('\nDry run only. No database changes made.');
      return;
    }

    // Read complete collections before making changes.
    const categoryBackup = await categories.find({}).toArray();
    const expenseBackup = await expenses.find({}).toArray();

    const backupSuffix = new Date()
      .toISOString()
      .replace(/[-:.TZ]/g, '');

    backupCategoryName = `expensecategories_backup_${backupSuffix}`;
    backupExpenseName = `expenses_backup_${backupSuffix}`;

    // Create and verify backup collections.
    await db.collection(backupCategoryName).insertMany(categoryBackup);
    await db.collection(backupExpenseName).insertMany(expenseBackup);

    const savedCategoryCount = await db
      .collection(backupCategoryName)
      .countDocuments();

    const savedExpenseCount = await db
      .collection(backupExpenseName)
      .countDocuments();

    if (
      savedCategoryCount !== categoryBackup.length ||
      savedExpenseCount !== expenseBackup.length
    ) {
      throw new Error('Backup verification failed. Migration stopped.');
    }

    console.log('\nBackups verified:');
    console.log(backupCategoryName, savedCategoryCount);
    console.log(backupExpenseName, savedExpenseCount);

    // Assign company ownership to existing categories.
    for (const item of CATEGORY_MAPPING) {
      const result = await categories.updateOne(
        {
            _id: new mongoose.Types.ObjectId(item.id),
            $or: [
            { companyId: { $exists: false } },
            { companyId: null },
            ],
        },
        {
          $set: { companyId: COMPANY[item.company] },
        }
      );

      if (result.modifiedCount !== 1) {
        throw new Error(`Could not assign company to ${item.name}.`);
      }
    }

    // Remove old global uniqueness constraint.
    await categories.dropIndex('name_1');

    // Create Vasudha's separate Internet Bill category.
    const vasudhaInternetId = new mongoose.Types.ObjectId();
    const now = new Date();

    await categories.insertOne({
      _id: vasudhaInternetId,
      name: originalInternet.name,
      description: originalInternet.description || '',
      companyId: COMPANY.VASUDHA,
      createdAt: now,
      updatedAt: now,
    });

    // Update only the verified Vasudha expense.
    const expenseUpdate = await expenses.updateOne(
      {
        _id: VASUDHA_INTERNET_EXPENSE_ID,
        category: ORIGINAL_INTERNET_ID,
        companyId: COMPANY.VASUDHA,
      },
      {
        $set: {
          category: vasudhaInternetId,
        },
      }
    );

    if (expenseUpdate.modifiedCount !== 1) {
      throw new Error('Vasudha expense reference update failed.');
    }

    // Verify category count and ownership.
    const totalCategories = await categories.countDocuments();
    const totalExpenses = await expenses.countDocuments();

    const unassignedCategories = await categories.countDocuments({
      $or: [
        { companyId: { $exists: false } },
        { companyId: null },
      ],
    });

    const finalIndexes = await categories.listIndexes().toArray();

    if (totalCategories !== categoryBackup.length + 1) {
      throw new Error('Unexpected final category count.');
    }

    if (totalExpenses !== expenseBackup.length) {
      throw new Error('Expense count changed unexpectedly.');
    }

    if (unassignedCategories !== 0) {
      throw new Error('Some categories remain unassigned.');
    }

    if (finalIndexes.some((index) => index.name === 'name_1')) {
      throw new Error('Old global index still exists.');
    }

    if (
      !finalIndexes.some(
        (index) => index.name === 'companyId_1_name_1' && index.unique
      )
    ) {
      throw new Error('Company-specific unique index is missing.');
    }

    console.log('\n========== MIGRATION SUCCESS ==========');
    console.log({
      totalCategories,
      totalExpenses,
      unassignedCategories,
      vasudhaInternetCategoryId: vasudhaInternetId.toString(),
      backupCategoryName,
      backupExpenseName,
    });
  } catch (error) {
    console.error('\nMigration stopped:', error.message);

    if (applyMigration) {
      console.error(
        'Do not rerun automatically. Preserve the backup collections and inspect database state before recovery.'
      );
    }

    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

run();
