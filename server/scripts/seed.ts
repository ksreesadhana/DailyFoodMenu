// Resets the database to the seed data: `npm run db:seed`
import { openDb } from '../src/db/connection.ts';
import { seedDatabase } from '../src/db/seed.ts';

const db = openDb();
const counts = seedDatabase(db);
db.close();

console.log(
  `Seeded ${counts.dishes} dishes, ${counts.ingredients} ingredients, ` +
    `${counts.familyMembers} family members, ${counts.replenishment} replenishment entries.`,
);
