
import mongoose from 'mongoose';
import 'dotenv/config';

const runInspection = async () => {
  try {
    if (!process.env.MONGO_URI) {
      throw new Error('MONGO_URI is missing from backend .env');
    }

    await mongoose.connect(process.env.MONGO_URI);

    const db = mongoose.connection.db;

    // Read-only collection access
    const companiesCollection = db.collection('companysettings');
    const categoriesCollection = db.collection('expensecategories');
    const expensesCollection = db.collection('expenses');

    console.log('\n========== COMPANIES ==========');

    const companies = await companiesCollection
      .find({}, { projection: { companyName: 1, prefix: 1 } })
      .toArray();

    console.table(
      companies.map((company) => ({
        companyId: company._id.toString(),
        companyName: company.companyName,
        prefix: company.prefix,
      }))
    );

    console.log('\n========== CATEGORY INDEXES ==========');

    const indexes = await categoriesCollection.listIndexes().toArray();
    console.table(
      indexes.map((index) => ({
        name: index.name,
        key: JSON.stringify(index.key),
        unique: index.unique || false,
      }))
    );

    console.log('\n========== EXPENSE CATEGORIES ==========');

    const categories = await categoriesCollection.find({}).toArray();

    const categoryReport = await Promise.all(
      categories.map(async (category) => {
        const linkedExpenses = await expensesCollection
          .aggregate([
            { $match: { category: category._id } },
            {
              $group: {
                _id: '$companyId',
                expenseCount: { $sum: 1 },
              },
            },
          ])
          .toArray();

        return {
          categoryId: category._id.toString(),
          name: category.name,
          companyId: category.companyId?.toString() || 'MISSING',
          linkedExpenses: linkedExpenses.reduce(
            (total, item) => total + item.expenseCount,
            0
          ),
          companyUsage: linkedExpenses.map((item) => ({
            companyId: item._id?.toString() || 'MISSING',
            expenseCount: item.expenseCount,
          })),
        };
      })
    );

    console.dir(categoryReport, { depth: null });

    console.log('\n========== EXPENSE SUMMARY ==========');

    const expenseSummary = await expensesCollection
      .aggregate([
        {
          $group: {
            _id: '$companyId',
            totalExpenses: { $sum: 1 },
          },
        },
      ])
      .toArray();

    console.table(
      expenseSummary.map((item) => ({
        companyId: item._id?.toString() || 'MISSING',
        totalExpenses: item.totalExpenses,
      }))
    );

    const unassignedCategories = await categoriesCollection.countDocuments({
      $or: [
        { companyId: { $exists: false } },
        { companyId: null },
      ],
    });

    const unassignedExpenses = await expensesCollection.countDocuments({
      $or: [
        { companyId: { $exists: false } },
        { companyId: null },
      ],
    });

    console.log('\n========== UNASSIGNED RECORDS ==========');
    console.log({ unassignedCategories, unassignedExpenses });


console.log('\n========== CATEGORY DETAILS ==========');

const categoryDetails = await categoriesCollection
  .find(
    {},
    {
      projection: {
        name: 1,
        description: 1,
        createdAt: 1,
        updatedAt: 1,
        companyId: 1,
      },
    }
  )
  .sort({ createdAt: 1 })
  .toArray();

console.table(
  categoryDetails.map((category) => ({
    id: category._id.toString(),
    name: category.name,
    createdAt: category.createdAt,
    updatedAt: category.updatedAt,
  }))
);

console.log('\n========== EXISTING EXPENSE DETAILS ==========');

const expenseDetails = await expensesCollection
  .find(
    {},
    {
      projection: {
        title: 1,
        category: 1,
        companyId: 1,
        date: 1,
        amount: 1,
      },
    }
  )
  .sort({ date: 1 })
  .toArray();

console.table(
  expenseDetails.map((expense) => ({
    expenseId: expense._id.toString(),
    title: expense.title,
    categoryId: expense.category?.toString(),
    companyId: expense.companyId?.toString(),
    date: expense.date,
    amount: expense.amount,
  }))
);


    console.log('\nInspection completed. No records were modified.');
  } catch (error) {
    console.error('Inspection failed:', error.message);
  } finally {
    await mongoose.disconnect();
  }
};

runInspection();
