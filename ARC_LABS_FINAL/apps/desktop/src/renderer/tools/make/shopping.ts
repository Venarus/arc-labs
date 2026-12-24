/** What has to be bought for a circuit, with the prices the user entered. */
import type { ComponentDefinition, Project } from '@notreda/shared';
import { valueOf } from './guide';

export interface ShoppingRow {
  /** Price is kept by this key: the part, and its value where parts of one kind differ in price by it. */
  key: string;
  name: string;
  value: string;
  count: number;
  price: number | null;
  /** Words to look for in a shop. */
  query: string;
}

export interface ShoppingList {
  rows: ShoppingRow[];
  total: number;
  /** Rows without a price. */
  open: number;
}

/** "Eksenel Direnç (THT, 1/4 W)" is searched as "direnç 1/4 W 470 Ω": brackets and laboratory words only disturb. */
function queryFor(name: string, value: string): string {
  return `${name.replace(/\([^)]*\)/g, ' ')} ${value}`.replace(/\s+/g, ' ').trim();
}

export function shoppingList(project: Project, resolve: (definitionId: string) => ComponentDefinition | undefined, prices: Readonly<Record<string, number>>, language: 'tr' | 'en'): ShoppingList {
  const rows = new Map<string, ShoppingRow>();
  for (const component of project.components) {
    const definition = resolve(component.definitionId);
    // Laboratory instruments stand on the bench already.
    if (!definition || definition.category === 'instruments') continue;
    const value = definition.category === 'power-sources' ? '' : valueOf(component, definition, language);
    const key = `${component.definitionId}${value ? `:${value.replace(/[^\p{L}\p{N}]+/gu, '-').normalize('NFD').replace(/[^\w-]/g, '')}` : ''}`;
    const row = rows.get(key);
    if (row) row.count += 1;
    else {
      const name = definition.name[language] ?? definition.name.tr;
      rows.set(key, { key, name, value, count: 1, price: prices[key] ?? prices[component.definitionId] ?? null, query: queryFor(name, value) });
    }
  }
  const list = [...rows.values()];
  return { rows: list, total: list.reduce((sum, row) => sum + (row.price ?? 0) * row.count, 0), open: list.filter((row) => row.price === null).length };
}

export function shoppingCsv(list: ShoppingList, heads: readonly string[], currency: string): string {
  const cell = (value: string | number): string => {
    const text = String(value).replace(/^([=+\-@\t\r])/, "'$1");
    return /[";\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const number = (value: number): string => value.toFixed(2).replace('.', ',');
  return [heads, ...list.rows.map((row) => [row.name, row.value, row.count, row.price === null ? '' : number(row.price), row.price === null ? '' : number(row.price * row.count)]), ['', '', '', currency, number(list.total)]].map((line) => line.map(cell).join(';')).join('\r\n');
}
