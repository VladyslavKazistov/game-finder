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

// В RAWG «хоррор» — это не жанр, а тег. Его код: horror
const HORROR_TAG = "horror";

// Что сейчас показано: заголовок и параметры запроса.
// Нужно, чтобы при переключении «Только хорроры» перезагрузить тот же раздел.
let current = null;

// Номер последнего запроса. Если пользователь быстро нажал две кнопки,
// ответ на старый запрос может прийти позже, и его нужно проигнорировать.
let requestId = 0;

// Адрес следующей страницы результатов (RAWG отдаёт игры порциями)
let nextPageUrl = null;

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

// Загружает список жанров и рисует кнопку для каждого
async function loadGenres() {
  // Сначала две особые кнопки: хорроры (наш приоритет) и новинки
  addSectionButton("🎃 Хорроры", true, () => showGames("Новые хорроры", newReleaseParams(), true));
  addSectionButton("🆕 Новинки", true, () => showGames("Новинки", newReleaseParams()));

  const data = await rawg("/genres");
  for (const genre of data.results) {
    addSectionButton(genre.name, false, () => showGames("Жанр: " + genre.name, { genres: genre.slug }));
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

// Параметры для новинок: игры, вышедшие за последние 3 месяца,
// самые популярные сверху
function newReleaseParams() {
  const today = new Date();
  const from = new Date();
  from.setMonth(from.getMonth() - 3);
  const day = (date) => date.toISOString().slice(0, 10); // формат 2026-12-07
  return { dates: day(from) + "," + day(today), ordering: "-added" };
}

// Подсвечивает выбранный жанр
function setActiveGenre(activeButton) {
  for (const button of genresEl.querySelectorAll(".genre")) {
    button.classList.toggle("active", button === activeButton);
  }
}

// Очищает список и загружает первую порцию игр.
// alwaysHorror = true: раздел «Хорроры», он всегда только про хорроры.
async function showGames(title, params, alwaysHorror = false) {
  current = { title, params, alwaysHorror };
  const query = { page_size: 20, ...params };
  if (alwaysHorror || horrorOnly.checked) {
    query.tags = HORROR_TAG;
    if (!alwaysHorror) title += " · только хорроры";
  }
  titleEl.textContent = title;
  gamesEl.innerHTML = "";
  loadMoreBtn.hidden = true;
  statusEl.textContent = "Загрузка…";
  const myId = ++requestId;
  try {
    const data = await rawg("/games", query);
    if (myId === requestId) addGames(data);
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
    if (myId === requestId) addGames(data);
  } catch (error) {
    statusEl.textContent = "Не удалось загрузить игры. " + error.message;
  }
  loadMoreBtn.disabled = false;
}

// Добавляет карточки игр на страницу
function addGames(data) {
  statusEl.textContent = data.count === 0 ? "Ничего не найдено." : "";
  for (const game of data.results) {
    gamesEl.appendChild(createCard(game));
  }
  nextPageUrl = data.next;
  loadMoreBtn.hidden = !nextPageUrl;
}

// Создаёт одну карточку: картинка, название, год и рейтинг
function createCard(game) {
  const card = document.createElement("a");
  card.className = "card";
  card.href = "https://rawg.io/games/" + game.slug;
  card.target = "_blank";
  card.rel = "noopener";

  const img = document.createElement("img");
  img.loading = "lazy"; // картинка грузится, только когда видна на экране
  img.alt = game.name;
  if (game.background_image) img.src = game.background_image;

  const body = document.createElement("div");
  body.className = "card-body";

  const name = document.createElement("h3");
  name.textContent = game.name;

  const meta = document.createElement("div");
  meta.className = "meta";
  const year = game.released ? game.released.slice(0, 4) : "год неизвестен";
  meta.textContent = year + " · ★ " + (game.rating || "—");

  body.append(name, meta);
  card.append(img, body);
  return card;
}

// Поиск по названию
searchForm.addEventListener("submit", (event) => {
  event.preventDefault(); // не перезагружать страницу
  const query = searchInput.value.trim();
  if (!query) return;
  setActiveGenre(null);
  showGames("Поиск: " + query, { search: query });
});

loadMoreBtn.addEventListener("click", loadMore);

// Переключатель «Только хорроры»: перезагружаем текущий раздел с ним или без
horrorOnly.addEventListener("change", () => {
  if (current) showGames(current.title, current.params, current.alwaysHorror);
});

// Старт: кнопки разделов и новые хорроры на главной
loadGenres().catch(() => {
  genresEl.append(" Не удалось загрузить жанры. Проверьте ключ в config.js.");
});
setActiveGenre(genresEl.querySelector(".genre"));
showGames("Новые хорроры", newReleaseParams(), true);
