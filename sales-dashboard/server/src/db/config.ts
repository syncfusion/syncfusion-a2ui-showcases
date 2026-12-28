// Fixed facts about the sample data. Changing anything here changes the seeded numbers, so bump SEED_VERSION.
import { fileURLToPath } from 'node:url';

export const SEED = 20261201;
export const SEED_VERSION = 3;
export const ORDER_COUNT = 100_000;
export const CUSTOMER_COUNT = 20_000;

/** The data covers DATA_START up to the day before AS_OF. "Last month" and every other named range is relative to AS_OF, not today's date, so numbers don't move as the calendar does. */
export const DATA_START = '2024-12-01';
export const AS_OF = '2026-12-01';

export const DEFAULT_DATA_DIR = fileURLToPath(new URL('../../../data/pgdata', import.meta.url));

export const REGIONS = [
  { name: 'North America', weight: 0.37, growth: 0.07, code: 'NA' },
  { name: 'Europe', weight: 0.27, growth: 0.03, code: 'EU' },
  { name: 'APAC', weight: 0.19, growth: 0.22, code: 'AP' },
  { name: 'LATAM', weight: 0.1, growth: 0.12, code: 'LA' },
  { name: 'MEA', weight: 0.07, growth: -0.12, code: 'ME' }
] as const;

export const CHANNELS = ['Online', 'Retail Store', 'Marketplace', 'Wholesale'] as const;
export const SEGMENTS = ['Consumer', 'Small Business', 'Enterprise'] as const;

/** Share of each segment's orders by channel, in CHANNELS order. */
export const CHANNEL_MIX: Record<(typeof SEGMENTS)[number], number[]> = {
  Consumer: [0.56, 0.3, 0.14, 0],
  'Small Business': [0.42, 0.16, 0.22, 0.2],
  Enterprise: [0.24, 0, 0.14, 0.62]
};

export const CATEGORIES = [
  { name: 'Apparel', price: [24, 140], returnRate: 0.085, nouns: ['Jacket', 'Shirt', 'Hoodie', 'Chinos', 'Sweater', 'Parka', 'Polo', 'Tee'] },
  { name: 'Footwear', price: [45, 190], returnRate: 0.075, nouns: ['Runner', 'Trail Shoe', 'Sneaker', 'Boot', 'Loafer', 'Sandal'] },
  { name: 'Accessories', price: [12, 90], returnRate: 0.03, nouns: ['Backpack', 'Cap', 'Belt', 'Scarf', 'Wallet', 'Tote'] },
  { name: 'Home', price: [18, 220], returnRate: 0.03, nouns: ['Lamp', 'Throw', 'Cushion', 'Rug', 'Vase', 'Mirror'] },
  { name: 'Kitchen', price: [9, 160], returnRate: 0.028, nouns: ['Skillet', 'Knife Set', 'Kettle', 'Mug Set', 'Blender', 'Board'] },
  { name: 'Outdoor', price: [20, 320], returnRate: 0.04, nouns: ['Tent', 'Daypack', 'Headlamp', 'Bottle', 'Camp Chair', 'Sleeping Bag'] },
  { name: 'Fitness', price: [15, 260], returnRate: 0.04, nouns: ['Yoga Mat', 'Dumbbell Pair', 'Jump Rope', 'Foam Roller', 'Resistance Kit', 'Bench'] },
  { name: 'Electronics', price: [19, 280], returnRate: 0.045, nouns: ['Earbuds', 'Speaker', 'Charger', 'Smart Band', 'Power Bank', 'Headphones'] }
] as const;

/** Fictional brands. Halcyon is the brand that falls behind its 2026 targets. */
export const BRANDS = [
  { name: 'Aurora', popularity: 1.25, categories: ['Apparel', 'Footwear', 'Accessories'] },
  { name: 'Brightline', popularity: 1.1, categories: ['Electronics', 'Fitness', 'Accessories'] },
  { name: 'Cobalt', popularity: 0.9, categories: ['Outdoor', 'Footwear', 'Apparel'] },
  { name: 'Driftwood', popularity: 0.8, categories: ['Home', 'Kitchen', 'Accessories'] },
  { name: 'Ember & Oak', popularity: 0.95, categories: ['Home', 'Kitchen', 'Outdoor'] },
  { name: 'Fernway', popularity: 0.75, categories: ['Apparel', 'Accessories', 'Home'] },
  { name: 'Granite Peak', popularity: 1.0, categories: ['Outdoor', 'Fitness', 'Footwear'] },
  { name: 'Halcyon', popularity: 1.05, categories: ['Electronics', 'Home', 'Accessories'] },
  { name: 'Ironleaf', popularity: 0.7, categories: ['Fitness', 'Apparel', 'Footwear'] },
  { name: 'Juniper Lane', popularity: 0.85, categories: ['Kitchen', 'Home', 'Apparel'] },
  { name: 'Kestrel', popularity: 0.9, categories: ['Electronics', 'Outdoor', 'Fitness'] },
  { name: 'Lumen', popularity: 0.8, categories: ['Electronics', 'Home', 'Kitchen'] }
] as const;
export const LAGGING_BRAND = 'Halcyon';

export const STATUSES = ['delivered', 'shipped', 'processing', 'on_hold', 'cancelled'] as const;
/** Orders that count in every metric. */
export const QUALIFYING_STATUSES = ['delivered', 'shipped'] as const;

export const RETURN_REASONS = ['Damaged in transit', 'Wrong size or fit', 'Not as described', 'Changed mind', 'Arrived late'] as const;

/** The return spike: orders placed in this window, shipped to Online and Marketplace customers, come back damaged far more often. Most of those returns land in March 2026. */
export const RETURN_SPIKE = { from: '2026-02-12', to: '2026-03-24', channels: ['Online', 'Marketplace'], multiplier: 3.2 } as const;

export type RegionName = (typeof REGIONS)[number]['name'];
export type ChannelName = (typeof CHANNELS)[number];
export type SegmentName = (typeof SEGMENTS)[number];
export type BrandName = (typeof BRANDS)[number]['name'];
export type CategoryName = (typeof CATEGORIES)[number]['name'];
export type ReturnReason = (typeof RETURN_REASONS)[number];

/** Dimension ids are positions in the lists above, starting at 1. */
export const idOf = {
  region: (n: string) => REGIONS.findIndex((r) => r.name === n) + 1,
  channel: (n: string) => (CHANNELS as readonly string[]).indexOf(n) + 1,
  brand: (n: string) => BRANDS.findIndex((b) => b.name === n) + 1,
  category: (n: string) => CATEGORIES.findIndex((c) => c.name === n) + 1
};
