// Главный файл приложения. Здесь вся логика сайта.

const API = "https://api.rawg.io/api";

// Находим элементы страницы, с которыми будем работать
const genresEl = document.getElementById("genres");
const gamesEl = document.getElementById("games");
const titleEl = document.getElementById("results-title");
const statusEl = document.getElementById("status");
const favoritesEl = document.getElementById("favorites");
const loadMoreBtn = document.getElementById("load-more");
const searchForm = document.getElementById("search-form");
const searchInput = document.getElementById("search-input");
const horrorOnly = document.getElementById("horror-only");
const hideObscure = document.getElementById("hide-obscure");
const periodSelect = document.getElementById("period");
const minRatingSelect = document.getElementById("min-rating");

// В RAWG «хоррор» — это не жанр, а тег. Его код: horror
const HORROR_TAG = "horror";

// Номер магазина Steam в базе RAWG
const STEAM_STORE_ID = 1;

// Игра считается малоизвестной, если её добавили себе меньше людей, чем это число
const MIN_ADDED = 15;

// Минимальное совпадение со вкусом (в процентах), чтобы игра попала в «Мой вкус»
const MIN_MATCH = 40;

// Любимые игры по умолчанию (коды игр в RAWG). Список можно менять прямо на сайте.
const DEFAULT_FAVORITES = [
  "resident-evil-2-2019",
  "resident-evil-4-2023",
  "resident-evil-7-biohazard",
  "resident-evil-village",
  "resident-evil-9-requiem",
  "silent-hill-2-remake",
  "silent-hill-2",
  "days-gone",
  "alan-wake",
  "alan-wake-2",
  "silver-pines",
];

// Слишком общие теги: по ним нельзя понять, похожи ли игры
const GENERIC_TAGS = new Set([
  "singleplayer", "multiplayer", "steam-achievements", "full-controller-support",
  "steam-cloud", "steam-trading-cards", "steam-leaderboards", "partial-controller-support",
  "controller", "achievements", "stats", "cooperative", "online-co-op", "co-op",
  "steam-workshop", "in-app-purchases", "great-soundtrack", "early-access",
  "free-to-play", "console", "exclusive", "true-exclusive", "steamvr-collectibles",
  "online-multiplayer", "local-multiplayer", "split-screen", "pvp", "pve",
  "remake", "classic", "3d", "2d", "america", "sexual-content", "nudity",
  "mature", "remote-play-together", "family-sharing", "steam-turn-notifications",
]);

// Что сейчас показано. Функция, которая заново показывает текущий раздел
// (нужна, чтобы перезагрузить его при смене фильтров).
let reloadCurrent = null;

// Номер последнего запроса. Если пользователь быстро нажал две кнопки,
// ответ на старый запрос может прийти позже, и его нужно проигнорировать.
let requestId = 0;

// Адрес следующей страницы результатов (RAWG отдаёт игры порциями)
let nextPageUrl = null;

// ---------- Запросы к RAWG ----------

// Делает запрос к RAWG и возвращает ответ в виде объекта
async function rawg(path, params = {}) {
  const url = new URL(API + path);
  url.searchParams.set("key", RAWG_API_KEY);
  for (const [name, value] of Object.entries(params)) {
    url.searchParams.set(name, value);
  }
  return fetchJson(url);
}

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error("Ошибка сервера: " + response.status);
  }
  return response.json();
}

// Подробная информация об игре (теги, жанры). Сохраняем её в памяти браузера,
// чтобы не запрашивать одно и то же при каждом открытии сайта.
async function getDetails(slugOrId) {
  const cacheKey = "details:" + slugOrId;
  const cached = localStorage.getItem(cacheKey);
  if (cached) return JSON.parse(cached);

  const d = await rawg("/games/" + slugOrId);
  const details = {
    id: d.id,
    slug: d.slug,
    name: d.name,
    tags: (d.tags || []).filter((t) => t.language === "eng").map((t) => t.slug),
    genres: (d.genres || []).map((g) => g.slug),
  };
  localStorage.setItem(cacheKey, JSON.stringify(details));
  return details;
}

// Даты для выбранного периода, например "2024-12-07,2026-12-07".
// Если выбрано «всё время», возвращает null.
function periodDates() {
  const months = Number(periodSelect.value);
  if (months === 0) return null;
  const today = new Date();
  const from = new Date();
  from.setMonth(from.getMonth() - months);
  const day = (date) => date.toISOString().slice(0, 10); // формат 2026-12-07
  return day(from) + "," + day(today);
}

// Добавляет к запросу фильтры: период и «только хорроры»
function withFilters(params, { usePeriod = true, forceHorror = false } = {}) {
  const query = { page_size: 40, ...params };
  const dates = periodDates();
  if (usePeriod && dates) query.dates = dates;
  if (forceHorror || horrorOnly.checked) query.tags = HORROR_TAG;
  return query;
}

// ---------- Фильтры качества ----------

function isHorror(game) {
  return (game.tags || []).some((tag) => tag.slug === HORROR_TAG);
}

// Рейтинг RAWG — средняя оценка игроков от 1 до 5.
// Убираем игры с низкой оценкой. Если оценок нет, игру оставляем:
// у свежих новинок оценок почти не бывает (их отсеет фильтр «малоизвестные»).
function passesRating(game) {
  // Если подключены оценки Steam, игры из Steam оценивает Steam (см. applySteamReviews)
  if (STEAM_PROXY_URL && isOnSteam(game)) return true;
  const min = Number(minRatingSelect.value);
  return !game.rating || game.rating >= min;
}

function passesPopularity(game) {
  return !hideObscure.checked || game.added >= MIN_ADDED;
}

function passesFilters(game) {
  return passesRating(game) && passesPopularity(game) && (!horrorOnly.checked || isHorror(game));
}

function isOnSteam(game) {
  return (game.stores || []).some((s) => s.store.id === STEAM_STORE_ID);
}

// ---------- Оценки Steam ----------

// Номер игры в Steam (appid). Узнаём его у RAWG один раз и запоминаем.
async function getSteamAppId(game) {
  const cacheKey = "steamid:" + game.id;
  const cached = localStorage.getItem(cacheKey);
  if (cached !== null) return cached || null;

  const data = await rawg("/games/" + game.id + "/stores");
  const steam = data.results.find((s) => s.store_id === STEAM_STORE_ID && s.url);
  const match = steam && steam.url.match(/\/app\/(\d+)/);
  const appid = match ? match[1] : "";
  localStorage.setItem(cacheKey, appid);
  return appid || null;
}

// Минимальный процент положительных отзывов Steam для выбранного порога рейтинга
function minSteamPercent() {
  const map = { "0": 0, "3": 60, "3.5": 70, "4": 80 };
  return map[minRatingSelect.value] ?? 0;
}

// Подгружает отзывы Steam для показанных карточек: дописывает их на карточку
// и убирает игры с плохими отзывами. cards — список пар { game, card, meta }.
async function applySteamReviews(cards, myId) {
  if (!STEAM_PROXY_URL) return;
  const steamCards = cards.filter((c) => isOnSteam(c.game));
  if (steamCards.length === 0) return;

  // Узнаём номера игр в Steam (не больше 6 запросов одновременно)
  for (let i = 0; i < steamCards.length; i += 6) {
    await Promise.all(steamCards.slice(i, i + 6).map(async (c) => {
      c.appid = await getSteamAppId(c.game).catch(() => null);
    }));
  }
  if (myId !== requestId) return;

  const appids = steamCards.map((c) => c.appid).filter(Boolean);
  if (appids.length === 0) return;
  let reviews;
  try {
    reviews = await fetchJson(STEAM_PROXY_URL + "/?appids=" + appids.join(","));
  } catch {
    return; // посредник не ответил — просто остаёмся с оценками RAWG
  }
  if (myId !== requestId) return;

  const minPercent = minSteamPercent();
  for (const c of steamCards) {
    const r = c.appid && reviews[c.appid];
    if (!r) continue;
    // Мало отзывов — показываем, но не судим по ним
    if (r.total >= 10 && r.percent < minPercent) {
      c.card.remove();
      continue;
    }
    c.steamLine.textContent = r.total
      ? "Steam: " + r.percent + "% 👍 (" + r.total + " отз.)"
      : "Steam: отзывов пока нет";
  }
  if (gamesEl.children.length === 0) {
    statusEl.textContent = "Ничего подходящего. Попробуйте выбрать период побольше или снять фильтры.";
  }
}

// Ставит хорроры в начало списка, остальной порядок не меняется
function horrorFirst(games) {
  return [...games.filter(isHorror), ...games.filter((g) => !isHorror(g))];
}

// ---------- Любимые игры ----------

// Список кодов любимых игр. Хранится в памяти браузера.
function getFavorites() {
  const saved = localStorage.getItem("favorites");
  return saved ? JSON.parse(saved) : [...DEFAULT_FAVORITES];
}

function saveFavorites(list) {
  localStorage.setItem("favorites", JSON.stringify(list));
}

function isFavorite(game) {
  return getFavorites().includes(game.slug);
}

function toggleFavorite(game) {
  const list = getFavorites();
  saveFavorites(list.includes(game.slug) ? list.filter((s) => s !== game.slug) : [...list, game.slug]);
}

// Рисует список любимых игр с крестиками для удаления
async function renderFavorites() {
  const list = getFavorites();
  favoritesEl.innerHTML = "";
  const hint = document.createElement("div");
  hint.className = "hint";
  hint.textContent = "Ваши любимые игры. Подборка ищет новинки, похожие на них. "
    + "Добавить игру: найдите её поиском и нажмите ❤ на карточке.";
  favoritesEl.appendChild(hint);

  for (const slug of list) {
    const chip = document.createElement("span");
    chip.className = "fav-chip";
    const name = document.createElement("span");
    name.textContent = slug;
    const remove = document.createElement("button");
    remove.textContent = "×";
    remove.title = "Убрать из любимых";
    remove.addEventListener("click", () => {
      saveFavorites(getFavorites().filter((s) => s !== slug));
      showTaste();
    });
    chip.append(name, remove);
    favoritesEl.appendChild(chip);
    // Красивое название подставим, когда загрузятся данные об игре
    getDetails(slug).then((d) => (name.textContent = d.name)).catch(() => {});
  }
}

// Профиль вкуса: какие теги встречаются в любимых играх и как часто.
// Например: survival-horror → 9, atmospheric → 8, zombies → 5 …
async function buildProfile() {
  const favorites = await Promise.all(getFavorites().map((s) => getDetails(s).catch(() => null)));
  const weights = {};
  for (const game of favorites.filter(Boolean)) {
    for (const tag of game.tags) {
      if (!GENERIC_TAGS.has(tag)) weights[tag] = (weights[tag] || 0) + 1;
    }
  }
  // Оставляем 15 самых частых тегов
  const top = Object.entries(weights).sort((a, b) => b[1] - a[1]).slice(0, 15);
  return Object.fromEntries(top);
}

// Насколько игра совпадает со вкусом, в процентах
function matchPercent(game, profile) {
  const total = Object.values(profile).reduce((a, b) => a + b, 0);
  if (!total) return 0;
  const score = (game.tags || []).reduce((sum, t) => sum + (profile[t.slug] || 0), 0);
  return Math.round((score / total) * 100);
}

// ---------- Кнопки разделов ----------

// Загружает список жанров и рисует кнопку для каждого
async function loadGenres() {
  // Сначала особые кнопки: подборка по вкусу, хорроры и новинки
  addSectionButton("⭐ Мой вкус", true, showTaste);
  addSectionButton("🎃 Хорроры", true, showHorror);
  addSectionButton("🆕 Новинки", true, showNew);

  const data = await rawg("/genres");
  for (const genre of data.results) {
    addSectionButton(genre.name, false, () => showGenre(genre));
  }
}

// Создаёт кнопку раздела
function addSectionButton(text, special, onClick) {
  const button = document.createElement("button");
  button.className = special ? "genre special" : "genre";
  button.textContent = text;
  button.addEventListener("click", () => {
    setActiveGenre(button);
    searchInput.value = "";
    onClick();
  });
  genresEl.appendChild(button);
  return button;
}

// Подсвечивает выбранный раздел
function setActiveGenre(activeButton) {
  for (const button of genresEl.querySelectorAll(".genre")) {
    button.classList.toggle("active", button === activeButton);
  }
}

// ---------- Разделы ----------

// Подборка по вкусу: новинки с тегами, как у любимых игр
async function showTaste() {
  reloadCurrent = showTaste;
  const myId = startLoading("Мой вкус");
  favoritesEl.hidden = false;
  renderFavorites();

  try {
    const profile = await buildProfile();
    const mainTags = Object.keys(profile).slice(0, 6);
    if (mainTags.length === 0) {
      statusEl.textContent = "Добавьте хотя бы одну любимую игру.";
      return;
    }

    // Берём 3 порции по 40 самых популярных игр с этими тегами (любым из них)
    const query = withFilters({ tags: mainTags.join(","), ordering: "-added" });
    const pages = await Promise.all([1, 2, 3].map((page) => rawg("/games", { ...query, page })));
    if (myId !== requestId) return;

    const favorites = getFavorites();
    const seen = new Set();
    const games = [];
    for (const game of pages.flatMap((p) => p.results)) {
      if (seen.has(game.id) || favorites.includes(game.slug)) continue;
      seen.add(game.id);
      game.match = matchPercent(game, profile);
      if (game.match >= MIN_MATCH) games.push(game);
    }
    games.sort((a, b) => b.match - a.match);
    renderGames(games, null, { keepOrder: true });
  } catch (error) {
    if (myId === requestId) statusEl.textContent = "Не удалось загрузить игры. " + error.message;
  }
}

function showHorror() {
  reloadCurrent = showHorror;
  showGames("Хорроры", withFilters({ ordering: "-added" }, { forceHorror: true }));
}

function showNew() {
  reloadCurrent = showNew;
  showGames("Новинки", withFilters({ ordering: "-added" }));
}

function showGenre(genre) {
  reloadCurrent = () => showGenre(genre);
  showGames("Жанр: " + genre.name, withFilters({ genres: genre.slug, ordering: "-added" }));
}

// Поиск по названию: период и фильтр малоизвестных не учитываем,
// чтобы находились любые игры (например, чтобы добавить их в любимые)
function showSearch(text) {
  reloadCurrent = () => showSearch(text);
  showGames("Поиск: " + text, withFilters({ search: text }, { usePeriod: false }), { noFilters: true });
}

// Похожие игры: берём характерные теги выбранной игры,
// ищем игры с этими тегами и сортируем по числу совпадений
async function showSimilar(game) {
  reloadCurrent = () => showSimilar(game);
  setActiveGenre(null);
  window.scrollTo({ top: 0, behavior: "smooth" });
  const myId = startLoading("Похожие на «" + game.name + "»");

  try {
    const details = await getDetails(game.id);
    const tags = details.tags.filter((t) => !GENERIC_TAGS.has(t)).slice(0, 6);
    if (tags.length === 0) {
      statusEl.textContent = "У этой игры слишком мало данных для подбора.";
      return;
    }
    // Профиль из одной игры: у всех её тегов вес 1
    const profile = Object.fromEntries(tags.map((t) => [t, 1]));

    const query = withFilters({ tags: tags.join(","), ordering: "-added" });
    const pages = await Promise.all([1, 2].map((page) => rawg("/games", { ...query, page })));
    if (myId !== requestId) return;

    const games = pages.flatMap((p) => p.results).filter((g) => g.id !== game.id);
    for (const g of games) g.match = matchPercent(g, profile);
    games.sort((a, b) => b.match - a.match);
    renderGames(games.filter((g) => g.match >= 50), null, { keepOrder: true });
  } catch (error) {
    if (myId === requestId) statusEl.textContent = "Не удалось загрузить игры. " + error.message;
  }
}

// ---------- Вывод игр ----------

// Очищает список и пишет «Загрузка…». Возвращает номер запроса.
function startLoading(title) {
  titleEl.textContent = title;
  favoritesEl.hidden = true;
  gamesEl.innerHTML = "";
  loadMoreBtn.hidden = true;
  statusEl.textContent = "Загрузка…";
  return ++requestId;
}

// Очищает список и загружает первую порцию игр
async function showGames(title, query, options = {}) {
  const myId = startLoading(title);
  try {
    const data = await rawg("/games", query);
    if (myId === requestId) renderGames(data.results, data.next, options);
  } catch (error) {
    if (myId === requestId) statusEl.textContent = "Не удалось загрузить игры. " + error.message;
  }
}

// Догружает следующую порцию игр
let lastOptions = {};
async function loadMore() {
  loadMoreBtn.disabled = true;
  const myId = requestId;
  try {
    const data = await fetchJson(nextPageUrl);
    if (myId === requestId) renderGames(data.results, data.next, lastOptions);
  } catch (error) {
    statusEl.textContent = "Не удалось загрузить игры. " + error.message;
  }
  loadMoreBtn.disabled = false;
}

// Добавляет карточки игр на страницу.
// noFilters — не применять фильтры качества (для поиска по названию).
// keepOrder — не переставлять хорроры наверх (список уже отсортирован по вкусу).
function renderGames(games, next, options = {}) {
  lastOptions = options;
  if (!options.noFilters) games = games.filter(passesFilters);
  if (!options.keepOrder) games = horrorFirst(games);

  const noGamesYet = gamesEl.children.length === 0;
  statusEl.textContent = noGamesYet && games.length === 0
    ? "Ничего подходящего. Попробуйте выбрать период побольше или снять фильтры."
    : "";
  const cards = [];
  for (const game of games) {
    const card = createCard(game);
    gamesEl.appendChild(card);
    cards.push({ game, card, steamLine: card.querySelector(".steam") });
  }
  nextPageUrl = next;
  loadMoreBtn.hidden = !next;
  applySteamReviews(cards, requestId);
}

// Создаёт одну карточку: картинка, название, дата, рейтинг и кнопки
function createCard(game) {
  const card = document.createElement("div");
  card.className = isHorror(game) ? "card horror" : "card";

  // По клику открываем игру в Steam (если её там нет — на сайте RAWG)
  const link = document.createElement("a");
  link.href = "https://rawg.io/games/" + game.slug;
  link.target = "_blank";
  link.rel = "noopener";
  link.addEventListener("click", (event) => {
    event.preventDefault();
    openInSteam(game);
  });

  const img = document.createElement("img");
  img.loading = "lazy"; // картинка грузится, только когда видна на экране
  img.alt = game.name;
  if (game.background_image) img.src = game.background_image;

  const body = document.createElement("div");
  body.className = "card-body";

  const name = document.createElement("h3");
  name.textContent = (isHorror(game) ? "🎃 " : "") + game.name;

  const meta = document.createElement("div");
  meta.className = "meta";
  const date = game.released ? formatDate(game.released) : "дата неизвестна";
  const rating = game.rating
    ? "★ " + game.rating + " (" + game.ratings_count + " оц.)"
    : "★ нет оценок";
  meta.textContent = date + " · " + rating;

  // Строка для отзывов Steam: заполнится, когда они загрузятся
  const steamLine = document.createElement("div");
  steamLine.className = "steam";
  if (isOnSteam(game)) steamLine.textContent = STEAM_PROXY_URL ? "Steam: загрузка…" : "Есть в Steam";
  meta.appendChild(steamLine);

  if (game.match) {
    const match = document.createElement("div");
    match.className = "match";
    match.textContent = "Совпадение со вкусом: " + game.match + "%";
    meta.appendChild(match);
  }

  body.append(name, meta);
  link.append(img, body);

  const actions = document.createElement("div");
  actions.className = "card-actions";

  const similarBtn = document.createElement("button");
  similarBtn.textContent = "🔍 Похожие";
  similarBtn.addEventListener("click", () => showSimilar(game));

  const favBtn = document.createElement("button");
  favBtn.className = isFavorite(game) ? "fav-btn on" : "fav-btn";
  favBtn.textContent = "❤";
  favBtn.title = "Добавить в любимые / убрать";
  favBtn.addEventListener("click", () => {
    toggleFavorite(game);
    favBtn.classList.toggle("on", isFavorite(game));
  });

  actions.append(similarBtn, favBtn);
  card.append(link, actions);
  return card;
}

// Открывает страницу игры в Steam в новой вкладке
async function openInSteam(game) {
  // Вкладку открываем сразу, иначе браузер может её заблокировать как всплывающее окно.
  // Адрес подставим, когда узнаем ссылку на Steam.
  const tab = window.open("", "_blank");
  const steamSearch = "https://store.steampowered.com/search/?term=" + encodeURIComponent(game.name);
  let url = "https://rawg.io/games/" + game.slug;
  if (isOnSteam(game)) {
    try {
      const appid = await getSteamAppId(game);
      url = appid ? "https://store.steampowered.com/app/" + appid : steamSearch;
    } catch {
      url = steamSearch;
    }
  }
  if (tab) tab.location.href = url;
  else window.location.href = url; // если вкладку всё-таки заблокировали
}

// "2026-11-20" → "20 нояб. 2026 г."
function formatDate(text) {
  return new Date(text).toLocaleDateString("ru-RU", { day: "numeric", month: "short", year: "numeric" });
}

// ---------- Обработчики ----------

// Поиск по названию
searchForm.addEventListener("submit", (event) => {
  event.preventDefault(); // не перезагружать страницу
  const text = searchInput.value.trim();
  if (!text) return;
  setActiveGenre(null);
  showSearch(text);
});

loadMoreBtn.addEventListener("click", loadMore);

// При смене любого фильтра перезагружаем текущий раздел
for (const control of [horrorOnly, hideObscure, periodSelect, minRatingSelect]) {
  control.addEventListener("change", () => reloadCurrent && reloadCurrent());
}

// Старт: кнопки разделов и подборка по вкусу на главной
loadGenres().catch(() => {
  genresEl.append(" Не удалось загрузить жанры. Проверьте ключ в config.js.");
});
setActiveGenre(genresEl.querySelector(".genre"));
showTaste();
