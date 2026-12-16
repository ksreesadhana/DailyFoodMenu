import { useState } from 'react';
import { api } from './api';
import { ErrorBoundary } from './components/ErrorBoundary';
import { DishesPage } from './pages/DishesPage';
import { FamilyPage } from './pages/FamilyPage';
import { MenuPage } from './pages/MenuPage';
import { PantryPage } from './pages/PantryPage';
import { ReplenishmentPage } from './pages/ReplenishmentPage';
import { useAsync } from './useAsync';

const TABS = [
  { key: 'menu', label: 'Menu' },
  { key: 'dishes', label: 'Dishes' },
  { key: 'pantry', label: 'Pantry' },
  { key: 'replenishment', label: 'Replenishment' },
  { key: 'family', label: 'Family' },
] as const;

type TabKey = (typeof TABS)[number]['key'];

export function App() {
  const [active, setActive] = useState<TabKey>('menu');

  // Count of ingredients still to buy, shown on the Replenishment tab. Refreshed
  // whenever the tab changes or a page reports that stock changed.
  const [stockVersion, setStockVersion] = useState(0);
  const stockChanged = () => setStockVersion((version) => version + 1);
  const pending = useAsync(() => api.replenishment().then((entries) => entries.filter((entry) => entry.status === 'PENDING').length), [
    active,
    stockVersion,
  ]);

  return (
    <div className="app">
      <header className="app-header">
        <h1>Daily Food Menu</h1>
        <nav className="tabs" aria-label="Sections">
          {TABS.map((tab) => (
            <button
              key={tab.key}
              className={tab.key === active ? 'tab active' : 'tab'}
              aria-current={tab.key === active ? 'page' : undefined}
              onClick={() => setActive(tab.key)}
            >
              {tab.label}
              {tab.key === 'replenishment' && Boolean(pending.data) && (
                <span className="tab-count" aria-label={`${pending.data} to buy`}>
                  {pending.data}
                </span>
              )}
            </button>
          ))}
        </nav>
      </header>
      <main>
        <ErrorBoundary key={active}>
          {active === 'menu' && <MenuPage onStockChanged={stockChanged} onOpenReplenishment={() => setActive('replenishment')} />}
          {active === 'dishes' && <DishesPage />}
          {active === 'pantry' && <PantryPage />}
          {active === 'replenishment' && <ReplenishmentPage onChanged={stockChanged} />}
          {active === 'family' && <FamilyPage />}
        </ErrorBoundary>
      </main>
    </div>
  );
}
