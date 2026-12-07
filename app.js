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
  const data = await rawg("/genres");
  for (const genre of data.results) {
    const button = document.createElement("button");
    button.className = "genre";
    button.textContent = genre.name;
    button.addEventListener("click", () => {
      setActiveGenre(button);
      searchInput.value = "";
      showGames("Жанр: " + genre.name, { genres: genre.slug });
    });
    genresEl.appendChild(button);
  }
}

// Подсвечивает выбранный жанр
function setActiveGenre(activeButton) {
  for (const button of genresEl.querySelectorAll(".genre")) {
    button.classList.toggle("active", button === activeButton);
  }
}

// Очищает список и загружает первую порцию игр
async function showGames(title, params) {
  titleEl.textContent = title;
  gamesEl.innerHTML = "";
  loadMoreBtn.hidden = true;
  statusEl.textContent = "Загрузка…";
  try {
    const data = await rawg("/games", { page_size: 20, ...params });
    addGames(data);
  } catch (error) {
    statusEl.textContent = "Не удалось загрузить игры. " + error.message;
  }
}

// Догружает следующую порцию игр
async function loadMore() {
  loadMoreBtn.disabled = true;
  try {
    addGames(await fetchJson(nextPageUrl));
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

// Старт: жанры и популярные игры
loadGenres().catch(() => {
  genresEl.textContent = "Не удалось загрузить жанры. Проверьте ключ в config.js.";
});
showGames("Популярные игры", { ordering: "-added" });
