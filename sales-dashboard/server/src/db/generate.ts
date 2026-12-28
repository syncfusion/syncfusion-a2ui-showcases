// Builds the whole sample dataset in memory from a fixed seed. Same seed, same rows, every time.
import {
  AS_OF, BRANDS, CATEGORIES, CHANNEL_MIX, CHANNELS, CUSTOMER_COUNT, DATA_START, LAGGING_BRAND, ORDER_COUNT, QUALIFYING_STATUSES,
  REGIONS, RETURN_REASONS, RETURN_SPIKE, SEED, SEED_VERSION, SEGMENTS, STATUSES, idOf
} from './config.ts';
import { addDays, daysBetween, dayOfWeek, monthStart } from './dates.ts';
import { createRng, cumulative, sample } from './random.ts';

export type Product = { id: number; name: string; brand_id: number; category_id: number; unit_price: number; unit_cost: number };
export type Customer = { id: number; name: string; segment: string; region_id: number; created_at: string };
export type Order = { id: number; order_date: string; customer_id: number; region_id: number; channel_id: number; status: string };
export type Line = { id: number; order_id: number; product_id: number; qty: number; unit_price: number; discount: number };
export type Return = { id: number; order_line_id: number; return_date: string; qty: number; reason: string };
export type Target = { month: string; region_id: number; brand_id: number; target_net_sales: number };

export type Dataset = {
  meta: { as_of: string; data_start: string; seed: number; seed_version: number };
  regions: { id: number; name: string }[];
  channels: { id: number; name: string }[];
  brands: { id: number; name: string }[];
  categories: { id: number; name: string }[];
  products: Product[];
  customers: Customer[];
  orders: Order[];
  lines: Line[];
  returns: Return[];
  targets: Target[];
};

const round2 = (n: number) => Math.round(n * 100) / 100;
const SEASON = [0.82, 0.8, 0.95, 0.97, 1.0, 0.98, 1.05, 1.0, 0.97, 1.05, 1.28, 1.42]; // Jan..Dec
const WEEKDAY = [1.12, 0.92, 0.95, 0.97, 1.0, 1.08, 1.18]; // Sun..Sat
const CATEGORY_SEASON: Record<string, number[]> = {
  Apparel: [1.2, 1.0, 0.95, 0.9, 0.9, 0.85, 0.85, 0.9, 1.0, 1.15, 1.25, 1.3],
  Outdoor: [0.7, 0.75, 0.9, 1.1, 1.3, 1.45, 1.45, 1.3, 1.0, 0.85, 0.85, 0.9],
  Fitness: [1.6, 1.3, 1.1, 1.0, 0.95, 0.9, 0.9, 0.9, 1.0, 0.95, 0.95, 0.9],
  Electronics: [0.9, 0.85, 0.9, 0.9, 0.9, 0.9, 1.0, 0.95, 1.0, 1.05, 1.45, 1.6]
};
const REGION_CHANNEL = [
  [1, 1, 1, 1],
  [1.05, 1.1, 0.8, 1],
  [1.1, 0.75, 1.5, 0.9],
  [0.95, 1.1, 1.2, 0.9],
  [0.85, 1.35, 0.8, 1.1]
];
const CHANNEL_RETURN = [1.25, 0.75, 1.4, 0.45];
const EXTRA_LINE_CHANCE = [0.55, 0.6, 0.4, 0]; // Wholesale uses a range instead
const PLACE = ['Valley', 'Point', 'Ridge', 'Park', 'Hill', 'Grove', 'Port', 'Bay', 'Field', 'Gate'];
const PREFIX = ['Northgate', 'Bluefin', 'Harbor', 'Summit', 'Crescent', 'Riverbend', 'Oakridge', 'Silverline', 'Pinecrest', 'Redwood', 'Westfield', 'Lakeshore', 'Ironwood', 'Sunrise', 'Granite', 'Maple', 'Coastal', 'Highland', 'Brookside', 'Evergreen', 'Falcon', 'Meridian', 'Keystone', 'Willow', 'Copper', 'Orchard', 'Beacon', 'Stonegate', 'Clearwater', 'Fairview'];
const SUFFIX = ['Supplies', 'Retail', 'Trading', 'Outfitters', 'Goods', 'Merchants', 'Stores', 'Market', 'Distribution', 'Wholesale', 'Group', 'Partners', 'Collective', 'Depot', 'Co.'];
const ADJECTIVE = ['Classic', 'Pro', 'Essential', 'Lite', 'Everyday', 'Studio', 'Trail', 'Urban', 'Prime', 'Core', 'Flex', 'Nova'];

/** Halcyon's demand slides through 2026, so it misses targets set from 2025. */
function laggingFactor(day: string): number {
  if (day < '2026-01-01') return 1;
  const t = Math.min(1, daysBetween('2026-01-01', day) / 334);
  return 1 - 0.45 * t;
}

/** US Thanksgiving: the fourth Thursday of November. */
function thanksgiving(year: number): string {
  const nov1 = `${year}-11-01`;
  return addDays(nov1, ((4 - dayOfWeek(nov1) + 7) % 7) + 21);
}

/** Thanksgiving week lifts orders; Black Friday and Cyber Monday are the year's biggest days. */
function peakLift(day: string): number {
  // Cyber Monday can fall on Dec 1 or 2.
  if (day.slice(5, 7) !== '11' && !(day.slice(5, 7) === '12' && Number(day.slice(8, 10)) <= 2)) return 1;
  const offset = daysBetween(thanksgiving(Number(day.slice(0, 4))), day);
  return ({ [-3]: 1.15, [-2]: 1.15, [-1]: 1.2, 0: 1.3, 1: 2.4, 2: 1.7, 3: 1.5, 4: 2.1 } as Record<number, number>)[offset] ?? 1;
}

/** Promotional discounts run from the Monday of Thanksgiving week to Cyber Monday. */
const inPromoWeek = (day: string) => {
  const offset = daysBetween(thanksgiving(Number(day.slice(0, 4))), day);
  return offset >= -3 && offset <= 4;
};

export function generateDataset(): Dataset {
  const rng = createRng(SEED);
  const regions = REGIONS.map((r, i) => ({ id: i + 1, name: r.name }));
  const channels = CHANNELS.map((n, i) => ({ id: i + 1, name: n }));
  const brands = BRANDS.map((b, i) => ({ id: i + 1, name: b.name }));
  const categories = CATEGORIES.map((c, i) => ({ id: i + 1, name: c.name }));

  // Products: each brand makes five to seven products in each of its categories.
  const products: Product[] = [];
  const productPopularity: number[] = [];
  const names = new Set<string>();
  for (const brand of BRANDS) {
    for (const catName of brand.categories) {
      const cat = CATEGORIES.find((c) => c.name === catName)!;
      const count = rng.int(5, 7);
      for (let k = 0; k < count; k++) {
        let name = '';
        for (let tries = 0; tries < 50 && (!name || names.has(name)); tries++) name = `${brand.name} ${rng.pick(ADJECTIVE)} ${rng.pick(cat.nouns)}`;
        if (names.has(name)) name = `${name} ${k + 2}`;
        names.add(name);
        const price = Math.floor(rng.between(cat.price[0], cat.price[1])) + 0.99;
        products.push({ id: products.length + 1, name, brand_id: idOf.brand(brand.name), category_id: idOf.category(cat.name), unit_price: price, unit_cost: round2(price * rng.between(0.42, 0.62)) });
        productPopularity.push(brand.popularity * Math.exp(0.7 * rng.gauss()));
      }
    }
  }
  const brandRegionAffinity = BRANDS.map(() => REGIONS.map(() => rng.between(0.6, 1.4)));

  // Customers: most are consumers; businesses order more often.
  const customers: Customer[] = [];
  const activity: number[] = [];
  const byRegion: number[][] = REGIONS.map(() => []);
  const businessNames = new Map<string, number>();
  for (let i = 1; i <= CUSTOMER_COUNT; i++) {
    const segment = SEGMENTS[rng.weighted([0.72, 0.2, 0.08])];
    const r = rng.weighted(REGIONS.map((x) => x.weight));
    let name: string;
    if (segment === 'Consumer') name = `Member ${String(i).padStart(5, '0')}`;
    else {
      const base = `${rng.pick(PREFIX)} ${rng.pick(PLACE)} ${rng.pick(SUFFIX)}`;
      const n = (businessNames.get(base) ?? 0) + 1;
      businessNames.set(base, n);
      name = n === 1 ? base : `${base} ${REGIONS[r].code}${n}`;
    }
    customers.push({ id: i, name, segment, region_id: r + 1, created_at: '' });
    activity.push({ Consumer: 1, 'Small Business': 1.6, Enterprise: 3 }[segment]! * Math.exp(0.8 * rng.gauss()));
    byRegion[r].push(i - 1);
  }
  const customerCum = byRegion.map((idx) => cumulative(idx.map((i) => activity[i])));

  // Days: seasonality, weekdays, Black Friday week, and growth that differs by region.
  const totalDays = daysBetween(DATA_START, AS_OF);
  const days: string[] = [];
  const dayWeight: number[] = [];
  for (let d = 0; d < totalDays; d++) {
    const day = addDays(DATA_START, d);
    const t = d / 365;
    const growth = REGIONS.reduce((s, r) => s + r.weight * Math.pow(1 + r.growth, t), 0);
    const month = Number(day.slice(5, 7));
    days.push(day);
    dayWeight.push(SEASON[month - 1] * WEEKDAY[dayOfWeek(day)] * peakLift(day) * growth * Math.max(0.6, 1 + 0.06 * rng.gauss()));
  }
  const dayCum = cumulative(dayWeight);
  const orderDays = Array.from({ length: ORDER_COUNT }, () => sample(dayCum, rng.next())).sort((a, b) => a - b);

  // Products by month and region, so seasonality, regional taste and Halcyon's slide show up.
  const productCum = new Map<string, Float64Array>();
  const productCumFor = (day: string, r: number) => {
    const key = `${day.slice(0, 7)}|${r}`;
    let cum = productCum.get(key);
    if (!cum) {
      const month = Number(day.slice(5, 7)) - 1;
      cum = cumulative(products.map((p, i) => {
        const brand = BRANDS[p.brand_id - 1];
        const season = CATEGORY_SEASON[CATEGORIES[p.category_id - 1].name]?.[month] ?? 1;
        return productPopularity[i] * brandRegionAffinity[p.brand_id - 1][r] * season * (brand.name === LAGGING_BRAND ? laggingFactor(day) : 1);
      }));
      productCum.set(key, cum);
    }
    return cum;
  };

  const orders: Order[] = [];
  const lines: Line[] = [];
  const returns: Return[] = [];
  const firstOrder = new Map<number, string>();
  for (const dIndex of orderDays) {
    const day = days[dIndex];
    const t = dIndex / 365;
    const r = rng.weighted(REGIONS.map((x) => x.weight * Math.pow(1 + x.growth, t)));
    const custIdx = byRegion[r][sample(customerCum[r], rng.next())];
    const customer = customers[custIdx];
    const mix = CHANNEL_MIX[customer.segment as keyof typeof CHANNEL_MIX].map((w, c) => w * REGION_CHANNEL[r][c] * (c === 0 ? 1 + 0.15 * t : 1));
    const c = rng.weighted(mix);
    const age = daysBetween(day, AS_OF);
    // Statuses by age at the as-of date: orders ship within a day or two and arrive within about two weeks.
    // [delivered, shipped, processing, on_hold, cancelled]
    const statusWeights = age <= 1 ? [0, 0.78, 0.14, 0.03, 0.05]
      : age <= 4 ? [0.12, 0.76, 0.05, 0.02, 0.05]
      : age <= 14 ? [0.6, 0.33, 0.01, 0.01, 0.05]
      : [0.955, 0, 0, 0, 0.045];
    const status = STATUSES[rng.weighted(statusWeights)];
    const order: Order = { id: orders.length + 1, order_date: day, customer_id: customer.id, region_id: r + 1, channel_id: c + 1, status };
    orders.push(order);
    if (!firstOrder.has(customer.id)) firstOrder.set(customer.id, day);

    let lineCount = 1;
    if (CHANNELS[c] === 'Wholesale') lineCount = rng.int(2, 6);
    else while (lineCount < 6 && rng.chance(EXTRA_LINE_CHANCE[c])) lineCount++;
    const used = new Set<number>();
    const cum = productCumFor(day, r);
    const spike = day >= RETURN_SPIKE.from && day <= RETURN_SPIKE.to && (RETURN_SPIKE.channels as readonly string[]).includes(CHANNELS[c]);
    const month = Number(day.slice(5, 7));
    const promo = inPromoWeek(day);
    for (let k = 0; k < lineCount; k++) {
      let pIdx = sample(cum, rng.next());
      for (let tries = 0; used.has(pIdx) && tries < 10; tries++) pIdx = sample(cum, rng.next());
      if (used.has(pIdx)) continue;
      used.add(pIdx);
      const product = products[pIdx];
      const qty = CHANNELS[c] === 'Wholesale' ? rng.int(2, 4)
        : customer.segment === 'Consumer' ? [1, 2, 3][rng.weighted([0.78, 0.16, 0.06])]
        : rng.int(1, 4);
      const unitPrice = day >= '2026-03-01' ? round2(product.unit_price * 1.04) : product.unit_price;
      const discount = CHANNELS[c] === 'Wholesale' ? rng.pick([0.1, 0.12, 0.15, 0.18, 0.2])
        : promo && rng.chance(0.6) ? rng.pick([0.2, 0.25, 0.3])
        : month === 12 && rng.chance(0.15) ? 0.1
        : rng.chance(0.18) ? rng.pick([0.05, 0.1, 0.15]) : 0;
      const line: Line = { id: lines.length + 1, order_id: order.id, product_id: product.id, qty, unit_price: unitPrice, discount };
      lines.push(line);

      // Returns: only on delivered orders, and only if the return happens before the data ends.
      if (status !== 'delivered') continue;
      const cat = CATEGORIES[product.category_id - 1];
      const p = cat.returnRate * CHANNEL_RETURN[c] * (spike ? RETURN_SPIKE.multiplier : 1);
      if (!rng.chance(p)) continue;
      const lag = spike ? 3 + rng.int(0, 12) : 3 + Math.floor(Math.pow(rng.next(), 1.6) * 45);
      const returnDate = addDays(day, lag);
      if (returnDate >= AS_OF) continue;
      const fit = cat.name === 'Apparel' || cat.name === 'Footwear';
      const reason = spike && rng.chance(0.7) ? RETURN_REASONS[0]
        : RETURN_REASONS[rng.weighted(fit ? [0.1, 0.5, 0.15, 0.2, 0.05] : [0.25, 0, 0.3, 0.35, 0.1])];
      returns.push({ id: returns.length + 1, order_line_id: line.id, return_date: returnDate, qty: qty === 1 || rng.chance(0.7) ? 1 : rng.int(1, qty), reason });
    }
  }

  for (const cu of customers) {
    const first = firstOrder.get(cu.id);
    cu.created_at = first ? addDays(first, -rng.int(0, 500)) : addDays(DATA_START, rng.int(-700, totalDays - 10));
  }

  return {
    meta: { as_of: AS_OF, data_start: DATA_START, seed: SEED, seed_version: SEED_VERSION },
    regions, channels, brands, categories, products, customers, orders, lines, returns,
    targets: buildTargets(products, orders, lines, returns, rng)
  };
}

/** Monthly targets by region and brand. The first year tracks actuals closely; 2026 targets are last year's actuals plus planned growth. */
function buildTargets(products: Product[], orders: Order[], lines: Line[], returns: Return[], rng: ReturnType<typeof createRng>): Target[] {
  const qualifying = new Set<string>(QUALIFYING_STATUSES);
  const actual = new Map<string, number>();
  const add = (month: string, region: number, brand: number, v: number) => {
    const k = `${month}|${region}|${brand}`;
    actual.set(k, (actual.get(k) ?? 0) + v);
  };
  for (const l of lines) {
    const o = orders[l.order_id - 1];
    if (!qualifying.has(o.status)) continue;
    add(monthStart(o.order_date), o.region_id, products[l.product_id - 1].brand_id, l.qty * l.unit_price * (1 - l.discount));
  }
  for (const r of returns) {
    const l = lines[r.order_line_id - 1];
    const o = orders[l.order_id - 1];
    add(monthStart(r.return_date), o.region_id, products[l.product_id - 1].brand_id, -r.qty * l.unit_price * (1 - l.discount));
  }
  const months: string[] = [];
  for (let m = DATA_START; m < AS_OF; m = monthStart(addDays(m, 32))) months.push(m);
  const targets: Target[] = [];
  months.forEach((month, i) => {
    for (let r = 1; r <= REGIONS.length; r++) {
      for (let b = 1; b <= BRANDS.length; b++) {
        const base = i < 12 ? (actual.get(`${month}|${r}|${b}`) ?? 0) * rng.between(0.95, 1.06)
          : (actual.get(`${months[i - 12]}|${r}|${b}`) ?? 0) * (1 + REGIONS[r - 1].growth + 0.02);
        targets.push({ month, region_id: r, brand_id: b, target_net_sales: Math.max(0, Math.round(base / 100) * 100) });
      }
    }
  });
  return targets;
}
