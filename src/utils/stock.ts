import { Product, ProductVariant } from '../types';

// A colour x size row is sold out at 0 and low at or below the low-stock
// number in Settings -> Customers & stock.
export function isLowStock(v: Pick<ProductVariant, 'stock'>, threshold: number): boolean {
  return v.stock > 0 && v.stock <= threshold;
}

// A product needs restocking when any of its colours / sizes is low or sold
// out (or the whole product is).
export function productNeedsRestock(p: Pick<Product, 'variants' | 'totalStock'>, threshold: number): boolean {
  return p.totalStock <= 0 || p.variants.some((v) => v.stock <= 0 || v.stock <= threshold);
}
