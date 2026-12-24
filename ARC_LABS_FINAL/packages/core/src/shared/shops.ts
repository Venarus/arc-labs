/** Shops whose search page can be opened in the browser of the user. The main process builds the address: the interface only names a shop. */
export const SHOPS = {
  robotistan: { name: 'Robotistan', search: 'https://www.robotistan.com/arama?q=' },
  lcsc: { name: 'LCSC', search: 'https://www.lcsc.com/search?q=' },
  digikey: { name: 'DigiKey', search: 'https://www.digikey.com/en/products/result?keywords=' },
  mouser: { name: 'Mouser', search: 'https://www.mouser.com/c/?q=' },
  web: { name: 'Google', search: 'https://www.google.com/search?q=' },
} as const;

export type ShopId = keyof typeof SHOPS;
export const SHOP_IDS = Object.keys(SHOPS) as ShopId[];
export const isShopId = (value: unknown): value is ShopId => typeof value === 'string' && Object.prototype.hasOwnProperty.call(SHOPS, value);

/** Address of the search page, or null when the request is not one the application makes. */
export function shopSearchUrl(shop: unknown, query: unknown): string | null {
  if (!isShopId(shop) || typeof query !== 'string') return null;
  const words = query.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 120);
  return words === '' ? null : `${SHOPS[shop].search}${encodeURIComponent(words)}`;
}
