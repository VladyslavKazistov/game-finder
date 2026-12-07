// Главный файл приложения. Здесь вся логика сайта.

const API = "https://api.rawg.io/api";

// Находим элементы страницы, с которыми будем работать
const genresEl = document.getElementById("genres");
const gamesEl = document.getElementById("games");
const titleEl = document.getElementById("results-title");
const statusEl = document.getElementById("status");
const loadMoreBtn = document.getElementById("load-more");
const searchForm = document.getElementById("search-form");
const searchInput = document.getElementById("search-input");
const horrorOnly = document.getElementById("horror-only");
const periodSelect = document.getElementById("period");
const minRatingSelect = document.getElementById("min-rating");

// Номер магазина Steam в базе RAWG
const STEAM_STORE_ID = 1;

// В RAWG «хоррор» — это не жанр, а тег. Его код: horror
const HORROR_TAG = "horror";

// Слишком общие теги: по ним нельзя понять, похожи ли игры
const GENERIC_TAGS = new Set([
  "singleplayer", "multiplayer", "steam-achievements", "full-controller-support",
  "steam-cloud", "steam-trading-cards", "steam-leaderboards", "partial-controller-support",
  "controller", "achievements", "stats", "cooperative", "online-co-op", "co-op",
  "steam-workshop", "in-app-purchases", "great-soundtrack", "early-access",
  "free-to-play", "console", "exclusive", "true-exclusive", "steamvr-collectibles",
  "online-multiplayer", "local-multiplayer", "split-screen", "pvp", "pve",
]);

// Что сейчас показано. Нужно, чтобы при смене фильтров перезагрузить тот же раздел.
// Это функция без аргументов, которая заново показывает текущий раздел.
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

// Даты для выбранного периода, например "2026-09-07,2026-12-07".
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
  const query = { page_size: 20, ...params };
  const dates = periodDates();
  if (usePeriod && dates) query.dates = dates;
  if (forceHorror || horrorOnly.checked) query.tags = HORROR_TAG;
  return query;
}

function isHorror(game) {
  return (game.tags || []).some((tag) => tag.slug === HORROR_TAG);
}

// Убирает игры с низким рейтингом. Рейтинг RAWG — средняя оценка игроков от 1 до 5.
// Если оценок нет (rating = 0), игру оставляем: у свежих новинок оценок почти не бывает.
function passesRating(game) {
  const min = Number(minRatingSelect.value);
  return !game.rating || game.rating >= min;
}

// Ставит хорроры в начало списка, остальной порядок не меняется
function horrorFirst(games) {
  return [...games.filter(isHorror), ...games.filter((g) => !isHorror(g))];
}

// ---------- Кнопки разделов ----------

// Загружает список жанров и рисует кнопку для каждого
async function loadGenres() {
  // Сначала две особые кнопки: хорроры (наш приоритет) и новинки
  addSectionButton("🎃 Хорроры", true, showHorror);
  addSectionButton("🆕 Новинки", true, showNew);

  const data = await rawg("/genres");
  for (const genre of data.results) {
    addSectionButton(genre.name, false, () => showGenre(genre));
  }
}

// Создаёт кнопку раздела (жанр, «Хорроры» или «Новинки»)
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

// Поиск по названию: период не учитываем, чтобы находились и старые игры
function showSearch(text) {
  reloadCurrent = () => showSearch(text);
  showGames("Поиск: " + text, withFilters({ search: text }, { usePeriod: false }));
}

// Похожие игры: берём самые характерные теги выбранной игры,
// ищем игры с этими тегами и сортируем по числу совпадений
async function showSimilar(game) {
  reloadCurrent = () => showSimilar(game);
  setActiveGenre(null);
  window.scrollTo({ top: 0, behavior: "smooth" });
  const myId = startLoading("Похожие на «" + game.name + "»");

  try {
    // Полная информация об игре: в ней есть все теги и жанры
    const details = await rawg("/games/" + game.id);
    const tags = (details.tags || [])
      .filter((tag) => tag.language === "eng" && !GENERIC_TAGS.has(tag.slug))
      .slice(0, 6)
      .map((tag) => tag.slug);
    const genres = (details.genres || []).map((g) => g.slug);

    if (tags.length === 0 && genres.length === 0) {
      if (myId === requestId) statusEl.textContent = "У этой игры слишком мало данных для подбора.";
      return;
    }

    // Теги через запятую RAWG понимает как «любой из них»
    const params = { page_size: 40, ordering: "-added" };
    if (tags.length) params.tags = tags.join(",");
    else params.genres = genres.join(",");
    const query = withFilters(params);
    if (horrorOnly.checked) query.tags = HORROR_TAG + (tags.length ? "," + tags.join(",") : "");

    const data = await rawg("/games", query);
    if (myId !== requestId) return;

    // Считаем, сколько общих тегов и жанров у каждой игры с выбранной
    const score = (g) =>
      (g.tags || []).filter((t) => tags.includes(t.slug)).length +
      (g.genres || []).filter((x) => genres.includes(x.slug)).length;

    let games = data.results.filter((g) => g.id !== game.id);
    if (horrorOnly.checked) games = games.filter(isHorror);
    games.sort((a, b) => (isHorror(b) - isHorror(a)) || (score(b) - score(a)));

    renderGames(games, null);
  } catch (error) {
    if (myId === requestId) statusEl.textContent = "Не удалось загрузить игры. " + error.message;
  }
}

// ---------- Вывод игр ----------

// Очищает список и пишет «Загрузка…». Возвращает номер запроса.
function startLoading(title) {
  titleEl.textContent = title;
  gamesEl.innerHTML = "";
  loadMoreBtn.hidden = true;
  statusEl.textContent = "Загрузка…";
  return ++requestId;
}

// Очищает список и загружает первую порцию игр
async function showGames(title, query) {
  const myId = startLoading(title);
  try {
    const data = await rawg("/games", query);
    if (myId === requestId) renderGames(data.results, data.next);
  } catch (error) {
    if (myId === requestId) statusEl.textContent = "Не удалось загрузить игры. " + error.message;
  }
}

// Догружает следующую порцию игр
async function loadMore() {
  loadMoreBtn.disabled = true;
  const myId = requestId;
  try {
    const data = await fetchJson(nextPageUrl);
    if (myId === requestId) renderGames(data.results, data.next);
  } catch (error) {
    statusEl.textContent = "Не удалось загрузить игры. " + error.message;
  }
  loadMoreBtn.disabled = false;
}

// Добавляет карточки игр на страницу (хорроры первыми)
function renderGames(games, next) {
  games = games.filter(passesRating);
  const noGamesYet = gamesEl.children.length === 0;
  statusEl.textContent = noGamesYet && games.length === 0
    ? "Ничего не найдено. Попробуйте выбрать период побольше."
    : "";
  for (const game of horrorFirst(games)) {
    gamesEl.appendChild(createCard(game));
  }
  nextPageUrl = next;
  loadMoreBtn.hidden = !next;
}

// Создаёт одну карточку: картинка, название, дата, рейтинг и кнопка «Похожие»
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
  const onSteam = (game.stores || []).some((s) => s.store.id === STEAM_STORE_ID);
  meta.textContent = date + " · " + rating + (onSteam ? " · Steam" : "");

  body.append(name, meta);
  link.append(img, body);

  const similarBtn = document.createElement("button");
  similarBtn.className = "similar-btn";
  similarBtn.textContent = "🔍 Похожие";
  similarBtn.addEventListener("click", () => showSimilar(game));

  card.append(link, similarBtn);
  return card;
}

// Открывает страницу игры в Steam в новой вкладке
async function openInSteam(game) {
  // Вкладку открываем сразу, иначе браузер может её заблокировать как всплывающее окно.
  // Адрес подставим, когда узнаем ссылку на Steam.
  const tab = window.open("", "_blank");
  let url = "https://rawg.io/games/" + game.slug;
  const onSteam = (game.stores || []).some((s) => s.store.id === STEAM_STORE_ID);
  if (onSteam) {
    try {
      const data = await rawg("/games/" + game.id + "/stores");
      const steam = data.results.find((s) => s.store_id === STEAM_STORE_ID && s.url);
      url = steam
        ? steam.url
        : "https://store.steampowered.com/search/?term=" + encodeURIComponent(game.name);
    } catch {
      url = "https://store.steampowered.com/search/?term=" + encodeURIComponent(game.name);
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

// При смене фильтров перезагружаем текущий раздел
horrorOnly.addEventListener("change", () => reloadCurrent && reloadCurrent());
periodSelect.addEventListener("change", () => reloadCurrent && reloadCurrent());
minRatingSelect.addEventListener("change", () => reloadCurrent && reloadCurrent());

// Старт: кнопки разделов и хорроры на главной
loadGenres().catch(() => {
  genresEl.append(" Не удалось загрузить жанры. Проверьте ключ в config.js.");
});
setActiveGenre(genresEl.querySelector(".genre"));
showHorror();
