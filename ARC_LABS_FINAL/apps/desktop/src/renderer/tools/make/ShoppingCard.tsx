import { ExternalLink, ShoppingCart, Table2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { parseNumber } from '@notreda/core/src/core/units/si';
import { SHOP_IDS, SHOPS, type ShopId } from '@notreda/core/src/shared/shops';
import { saveTextFile } from '../../../integration/simulation/workbench/environment';
import { useSession, useStore, useT } from '../../app/hooks';
import { bridge, resolveDefinition, updateSettings } from '../../app/services';
import { libraryStore, settingsStore } from '../../app/stores';
import { Button, IconButton, Select } from '../../ui/controls';
import { ICON_SMALL } from '../../ui/icons';
import { BenchCard } from '../BenchCard';
import { useTexts } from '../texts';
import { shoppingList, shoppingCsv } from './shopping';

const TEXT = {
  title: ['Alışveriş listesi', 'Shopping list'],
  empty: ['Tezgâhta satın alınacak parça yok.', 'There is nothing to buy on the bench.'],
  shop: ['Aranacak satıcı', 'Shop to search'],
  search: ['{shop} sitesinde ara', 'Search at {shop}'],
  price: ['Birim fiyat', 'Unit price'],
  total: ['Toplam', 'Total'],
  open: ['{count} parçanın fiyatı girilmedi', '{count} parts have no price yet'],
  save: ['Tabloyu kaydet (CSV)', 'Save the table (CSV)'],
  part: ['Parça', 'Part'],
  value: ['Değer', 'Value'],
  count: ['Adet', 'Quantity'],
  sum: ['Tutar', 'Amount'],
  note: ['Fiyatları siz girersiniz ve bu bilgisayarda saklanır; uygulama internetten fiyat almaz. Arama düğmesi tarayıcınızı açar.', 'You enter the prices and they stay on this computer; the application fetches none. The search button opens your browser.'],
} as const;

export function ShoppingCard() {
  const { language, locale } = useT();
  const say = useTexts(TEXT);
  const project = useSession((state) => state.document);
  const shopping = useStore(settingsStore, (state) => state.settings.shopping);
  const definitions = useStore(libraryStore, (state) => state.byId);
  const [typed, setTyped] = useState<Record<string, string>>({});
  // `definitions` is a dependency on purpose: the parts are known once the library is there.
  const list = useMemo(() => (project ? shoppingList(project, resolveDefinition, shopping.prices, language) : null), [project, shopping.prices, language, definitions]);
  const money = (value: number): string => `${value.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${shopping.currency}`;
  const store = (key: string, text: string): void => {
    const value = parseNumber(text);
    const { [key]: _old, ...others } = shopping.prices;
    if (text.trim() === '') void updateSettings({ shopping: { prices: others } });
    else if (value !== null && value >= 0) void updateSettings({ shopping: { prices: { ...others, [key]: value } } });
  };
  if (!list || list.rows.length === 0) {
    return (
      <BenchCard id="shopping" icon={<ShoppingCart size={18} strokeWidth={1.6} />} title={say('title')}>
        <p>{say('empty')}</p>
      </BenchCard>
    );
  }
  return (
    <BenchCard id="shopping" icon={<ShoppingCart size={18} strokeWidth={1.6} />} title={say('title')} note={say('note')} wide>
      <div data-testid="shopping" data-rows={list.rows.length} data-total={list.total}>
        <div className="nl-shopping__shop">
          {say('shop')}
          <Select<ShopId> value={shopping.shop} ariaLabel={say('shop')} testId="shopping-shop" options={SHOP_IDS.map((id) => ({ value: id, label: SHOPS[id].name }))} onChange={(shop) => void updateSettings({ shopping: { shop } })} />
        </div>
        <table className="nl-table nl-shopping">
          <thead>
            <tr>
              <th>{say('part')}</th>
              <th>{say('price')}</th>
              <th>{say('sum')}</th>
              <th aria-hidden="true" />
            </tr>
          </thead>
          <tbody>
            {list.rows.map((row) => (
              <tr key={row.key}>
                <td>
                  <b>{row.count} ×</b> {row.name}
                  {row.value && <small>{row.value}</small>}
                </td>
                <td>
                  <input
                    className="nl-input"
                    inputMode="decimal"
                    aria-label={`${row.name}: ${say('price')}`}
                    data-testid={`price-${row.key}`}
                    placeholder="—"
                    value={typed[row.key] ?? (row.price === null ? '' : row.price.toLocaleString(locale))}
                    onChange={(event) => setTyped({ ...typed, [row.key]: event.currentTarget.value })}
                    onBlur={(event) => {
                      store(row.key, event.currentTarget.value);
                      const { [row.key]: _done, ...others } = typed;
                      setTyped(others);
                    }}
                    onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
                  />
                </td>
                <td className="nl-sim-num">{row.price === null ? '—' : money(row.price * row.count)}</td>
                <td>
                  <IconButton label={say('search', { shop: SHOPS[shopping.shop].name })} icon={<ExternalLink {...ICON_SMALL} />} data-testid={`search-${row.key}`} onClick={() => void bridge.app.searchShop(shopping.shop, row.query)} />
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th>{say('total')}</th>
              <td />
              <td className="nl-sim-num" data-testid="shopping-total">
                {money(list.total)}
              </td>
              <td />
            </tr>
          </tfoot>
        </table>
        {list.open > 0 && <p className="nl-task__note">{say('open', { count: list.open })}</p>}
        <div className="nl-card__actions">
          <Button icon={<Table2 {...ICON_SMALL} />} data-testid="shopping-csv" onClick={() => void saveTextFile(`${project?.name ?? ''} ${say('title')}`, 'csv', say('save'), `\ufeff${shoppingCsv(list, [say('part'), say('value'), say('count'), say('price'), say('sum')], shopping.currency)}`)}>
            {say('save')}
          </Button>
        </div>
      </div>
    </BenchCard>
  );
}
