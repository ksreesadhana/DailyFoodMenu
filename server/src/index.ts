import { createApp } from './app.ts';
import { openDb } from './db/connection.ts';
import { isEmpty, seedDatabase } from './db/seed.ts';

const PORT = Number(process.env.PORT ?? 3001);

const db = openDb();
if (isEmpty(db)) {
  const counts = seedDatabase(db);
  console.log(`Empty database: loaded seed data (${counts.dishes} dishes, ${counts.ingredients} ingredients).`);
}

createApp(db).listen(PORT, () => {
  console.log(`API listening on http://localhost:${PORT}`);
});
