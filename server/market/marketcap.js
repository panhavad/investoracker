// CompaniesMarketCap publishes Cambodian shares in US dollars: today's price rounded to cents, and one closing price per
// month since August 2022. Only its free pages are read, a few times an hour at most; its paid downloads are not used.
const SITE = 'https://companiesmarketcap.com';
const AGENT = 'Mozilla/5.0 (compatible; Investoracker; +https://github.com/panhavad/investoracker)';
const [LOWEST_RATE, HIGHEST_RATE] = [3800, 4400];

export function parseList(html) {
  return html
    .split('<tr')
    .map((row) => {
      const symbol = row.match(/([A-Z0-9]{2,12})\.KH</)?.[1];
      const slug = row.match(/href="\/([a-z0-9-]+)\/[a-z-]+\/"/)?.[1];
      const name = row.match(/company-name">([^<]+)</)?.[1]?.replaceAll('&amp;', '&').trim();
      const usd = Number(row.match(/class="price">\$([\d,.]+)</)?.[1]?.replaceAll(',', ''));
      return { symbol, slug, name, usd };
    })
    .filter((row) => row.symbol && row.slug && row.usd > 0);
}

export function parseHistory(html) {
  const source = html.match(/data\s*=\s*(\[\{"d":[^\]]*\])/)?.[1];
  if (!source) return [];
  return JSON.parse(source)
    .filter((point) => point.v > 0 && Number.isFinite(point.d))
    .map((point) => ({ date: new Date(point.d * 1000).toISOString().slice(0, 10), usd: point.v }))
    // The newest entry repeats today's rounded price.
    .filter((point, index, all) => index < all.length - 1 || Math.abs(point.usd * 100 - Math.round(point.usd * 100)) > 1e-6);
}

const riel = (value) => Math.round(value / 10) * 10;

/**
 * Turns the site's dollar closes back into riel. The site divides the riel close by the exchange rate of that day, which
 * is a whole number on most days, so only one price in steps of 10 riel fits and the exact close is recovered. For other
 * days the rate lies between those of the neighbouring months.
 */
export function toRiel(points, fallbackRate) {
  const fits = points.map(({ usd }) => {
    const found = [];
    for (let price = Math.ceil((usd * LOWEST_RATE) / 10) * 10; price <= usd * HIGHEST_RATE; price += 10) {
      const rate = price / usd;
      if (Math.abs(rate - Math.round(rate)) < 1e-6) found.push(Math.round(rate));
    }
    return found;
  });
  const certain = fits.map((rates) => (rates.length === 1 ? rates[0] : null));
  const nearest = (index, step) => {
    for (let i = index + step; i >= 0 && i < certain.length; i += step) if (certain[i]) return certain[i];
    return null;
  };
  return points.flatMap(({ date, usd }, index) => {
    const around = [nearest(index, -1), nearest(index, 1)].filter(Boolean);
    const estimate = around.length ? around.reduce((sum, rate) => sum + rate, 0) / around.length : fallbackRate;
    if (fits[index].length && (certain[index] || estimate)) {
      const rate = certain[index] || fits[index].reduce((best, item) => (Math.abs(item - estimate) < Math.abs(best - estimate) ? item : best));
      return [{ date, close: riel(usd * rate), rate, exact: true }];
    }
    return estimate ? [{ date, close: riel(usd * estimate), rate: null, exact: false }] : [];
  });
}

/**
 * Today's riel prices from dollar prices rounded to cents. Most CSX shares do not move on a given day, so the site's
 * exchange rate is the middle one of (last known close / price shown). A share whose last close still fits what is shown
 * keeps that exact close; otherwise the new price is calculated. `lastClose(symbol)` may return null.
 */
export function currentPrices(rows, lastClose, officialRate) {
  const known = rows.map((row) => ({ ...row, last: lastClose(row.symbol) }));
  const implied = known.filter((row) => row.last && row.usd >= 0.3).map((row) => row.last / row.usd).filter((rate) => !officialRate || Math.abs(rate / officialRate - 1) < 0.03).sort((a, b) => a - b);
  const rate = implied.length >= 3 ? implied[Math.floor(implied.length / 2)] : officialRate;
  if (!rate) return [];
  return known.map(({ symbol, usd, last }) => {
    const unchanged = last && Math.abs(last / rate - usd) <= 0.0076;
    return { symbol, close: unchanged ? last : riel(usd * rate) };
  });
}

export function marketCap(request, { pause = 1500 } = {}) {
  let line = Promise.resolve();
  // One page at a time with a pause in between, whoever asks.
  const page = (path) => {
    const result = line.then(() => request(`${SITE}${path}`, { json: false, timeout: 30_000, agent: AGENT }));
    line = result.catch(() => {}).then(() => new Promise((resolve) => setTimeout(resolve, pause)));
    return result;
  };
  return {
    async list() {
      const rows = parseList(await page('/cambodia/largest-companies-in-cambodia-by-market-cap/'));
      if (!rows.length) throw new Error('companiesmarketcap.com shows no Cambodian prices');
      return rows;
    },
    async history(slug) {
      const points = parseHistory(await page(`/${slug}/stock-price-history/`));
      if (!points.length) throw new Error(`companiesmarketcap.com shows no price history for ${slug}`);
      return points;
    },
  };
}
