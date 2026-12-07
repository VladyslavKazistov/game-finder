// Посредник для Cloudflare Workers: получает оценки игр из Steam.
// Браузер не может обратиться к Steam напрямую (Steam это запрещает),
// поэтому сайт спрашивает этого посредника, а он уже спрашивает Steam.
//
// Пример запроса:  https://ВАШ-ПОСРЕДНИК.workers.dev/?appids=1636440,2050650
// Ответ: { "1636440": { "percent": 87, "total": 5120, "desc": "Very Positive" }, ... }

// С каких сайтов разрешено обращаться к посреднику
const ALLOWED_ORIGINS = [
  "https://vladyslavkazistov.github.io",
];

// Сколько игр можно спросить за один раз
const MAX_APPS = 50;

// Сколько секунд хранить ответ Steam, чтобы не спрашивать его слишком часто (6 часов)
const CACHE_SECONDS = 6 * 60 * 60;

export default {
  async fetch(request) {
    const origin = request.headers.get("Origin") || "";
    const corsHeaders = {
      "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
      "Access-Control-Allow-Methods": "GET",
      "Vary": "Origin",
    };

    const url = new URL(request.url);
    const appids = (url.searchParams.get("appids") || "")
      .split(",")
      .filter((id) => /^\d+$/.test(id)) // только числа: защита от чужих запросов
      .slice(0, MAX_APPS);

    const entries = await Promise.all(appids.map(async (id) => [id, await getReviews(id)]));
    const result = Object.fromEntries(entries.filter(([, value]) => value));

    return new Response(JSON.stringify(result), {
      headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
    });
  },
};

// Сводка отзывов одной игры из Steam
async function getReviews(appid) {
  const steamUrl = "https://store.steampowered.com/appreviews/" + appid
    + "?json=1&language=all&purchase_type=all&num_per_page=0";
  try {
    const response = await fetch(steamUrl, { cf: { cacheTtl: CACHE_SECONDS, cacheEverything: true } });
    if (!response.ok) return null;
    const data = await response.json();
    const s = data.query_summary;
    if (!s || !s.total_reviews) return { percent: null, total: 0, desc: "No reviews" };
    return {
      percent: Math.round((s.total_positive / s.total_reviews) * 100),
      total: s.total_reviews,
      desc: s.review_score_desc,
    };
  } catch {
    return null;
  }
}
