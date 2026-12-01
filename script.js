const API_KEY = "0c7957cac0080768dfbe57fcb8c2b2f0";
const BASE_URL = "https://api.openweathermap.org";
const FAVORITES_KEY = "atmos-favorites";
const UNIT_KEY = "atmos-unit";
const NEWS_COUNTRY_KEY = "atmos-news-country";
const NEWS_CACHE_TTL = 15 * 60 * 1000;
const NEWS_TOPICS = [
  { id: "weather", label: "Weather", query: (region, city) => `${city} weather forecast ${region.name}` },
  { id: "country", label: "Country news", query: (region) => `${region.name} latest news` },
  { id: "stocks", label: "Stock markets", query: (region) => `${region.name} stock market stocks` },
  { id: "gold", label: "Gold prices", query: (region) => `${region.name} gold price bullion` },
];
const NEWS_TOPIC_MATCHERS = {
  weather: /\b(weather|climate|rain|storm|forecast|heat|flood|snow|drought|cyclone|monsoon|temperature|hurricane|wildfire)\b/i,
  stocks: /\b(stock|stocks|share|shares|equity|equities|market|markets|nifty|sensex|dow|nasdaq|s&p 500|index|indices|trading|investor|investors|ipo|bonds)\b/i,
  gold: /\b(gold|precious metals?)\b/i,
};
const NEWS_REGIONS = {
  IN: { name: "India", language: "en-IN", edition: "IN:en" },
  US: { name: "United States", language: "en-US", edition: "US:en" },
  GB: { name: "United Kingdom", language: "en-GB", edition: "GB:en" },
  CA: { name: "Canada", language: "en-CA", edition: "CA:en" },
  AU: { name: "Australia", language: "en-AU", edition: "AU:en" },
  JP: { name: "Japan", language: "en-US", edition: "JP:en" },
  SG: { name: "Singapore", language: "en-SG", edition: "SG:en" },
  AE: { name: "United Arab Emirates", language: "en-US", edition: "AE:en" },
  DE: { name: "Germany", language: "en-US", edition: "DE:en" },
  FR: { name: "France", language: "en-US", edition: "FR:en" },
};

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

let unit = localStorage.getItem(UNIT_KEY) || "metric";
let currentLocation = null;
let latestCurrentWeather = null;
let latestForecastData = null;
let latestAirQuality = null;
let suggestionTimer = null;
let locationRequestLocked = false;
let activeSuggestion = -1;
let localClockTimer = null;
let refreshTimer = null;
let currentTimezoneOffset = 0;
let selectedNewsCountry = localStorage.getItem(NEWS_COUNTRY_KEY) || "";
if (!NEWS_REGIONS[selectedNewsCountry]) selectedNewsCountry = "";
let selectedNewsTopic = "weather";
let newsRequestId = 0;
const newsCache = new Map();
let fallbackNewsPromise = null;

const elements = {
  form: document.querySelector("#searchForm"),
  input: document.querySelector("#cityInput"),
  suggestions: document.querySelector("#suggestions"),
  status: document.querySelector("#statusMessage"),
  locationButton: document.querySelector("#locationButton"),
  favoriteButton: document.querySelector("#favoriteButton"),
  favoritesList: document.querySelector("#favoritesList"),
  refreshButton: document.querySelector("#refreshButton"),
};

function setStatus(message = "", type = "loading") {
  elements.status.textContent = message;
  elements.status.className = `status-message${message ? ` visible ${type}` : ""}`;
}

function speedLabel() {
  return unit === "metric" ? "km/h" : "mph";
}

function windSpeed(value) {
  const converted = unit === "metric" ? value * 3.6 : value;
  return `${Math.round(converted)} ${speedLabel()}`;
}

function visibilityLabel(meters) {
  if (unit === "imperial") {
    return `${Math.round(meters / 1609.344)} mi`;
  }
  return `${Math.round(meters / 1000)} km`;
}

function temp(value) {
  return `${Math.round(value)}°`;
}

function iconUrl(code) {
  return `https://openweathermap.org/img/wn/${code}@4x.png`;
}

function formatTime(timestamp, timezoneOffset) {
  const date = new Date((timestamp + timezoneOffset) * 1000);
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(date);
}

function formatHour(timestamp, timezoneOffset) {
  const date = new Date((timestamp + timezoneOffset) * 1000);
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function formatDay(timestamp, timezoneOffset) {
  const date = new Date((timestamp + timezoneOffset) * 1000);
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    timeZone: "UTC",
  }).format(date);
}

function localDateKey(timestamp, timezoneOffset, daysAhead = 0) {
  const date = new Date((timestamp + timezoneOffset) * 1000);
  date.setUTCDate(date.getUTCDate() + daysAhead);
  return `${date.getUTCFullYear()}-${date.getUTCMonth()}-${date.getUTCDate()}`;
}

function startLocalClock(offset) {
  currentTimezoneOffset = offset;
  clearInterval(localClockTimer);
  const update = () => {
    const now = new Date(Date.now() + offset * 1000);
    const utc = new Date(now.toISOString());
    document.querySelector("#localTime").textContent = new Intl.DateTimeFormat("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
      timeZone: "UTC",
    }).format(utc);
    document.querySelector("#localDate").textContent = new Intl.DateTimeFormat("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    }).format(utc);
  };
  update();
  localClockTimer = setInterval(update, 1000);
}

function weatherTheme(condition) {
  const value = condition.toLowerCase();
  let theme = "clear";
  if (value.includes("rain") || value.includes("drizzle")) theme = "rain";
  else if (value.includes("snow")) theme = "snow";
  else if (value.includes("thunder")) theme = "storm";
  else if (value.includes("cloud") || value.includes("overcast")) theme = "cloud";
  else if (value.includes("mist") || value.includes("fog") || value.includes("haze")) theme = "mist";
  document.documentElement.dataset.weather = theme;
}

async function api(path, params) {
  const url = new URL(`${BASE_URL}${path}`);
  url.search = new URLSearchParams({
    appid: API_KEY,
    units: unit,
    ...params,
  }).toString();
  const response = await fetch(url);
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.message || "Unable to load weather data.");
  }
  return data;
}

async function searchLocations(query) {
  if (query.trim().length < 2) {
    elements.suggestions.innerHTML = "";
    elements.suggestions.classList.remove("visible");
    activeSuggestion = -1;
    return;
  }
  try {
    const results = await api("/geo/1.0/direct", { q: query.trim(), limit: "5" });
    elements.suggestions.innerHTML = results.map((item, index) => `
      <button type="button" role="option" data-index="${index}" aria-selected="false">
        <strong>${escapeHtml(item.name)}</strong>
        <span>${escapeHtml([item.state, item.country].filter(Boolean).join(", "))}</span>
      </button>
    `).join("");
    elements.suggestions.classList.toggle("visible", results.length > 0);
    activeSuggestion = -1;
    elements.suggestions.querySelectorAll("button").forEach((button, index) => {
      button.addEventListener("click", () => {
        elements.input.value = `${results[index].name}, ${results[index].country}`;
        elements.suggestions.classList.remove("visible");
        loadWeather(results[index].lat, results[index].lon, results[index].name, results[index].country);
      });
    });
  } catch {
    elements.suggestions.innerHTML = "";
  }
}

function escapeHtml(value) {
  const node = document.createElement("span");
  node.textContent = value;
  return node.innerHTML;
}

async function loadWeather(lat, lon, name = "", country = "") {
  locationRequestLocked = true;
  elements.refreshButton.classList.add("loading");
  setStatus("Loading live weather data", "loading");
  try {
    const [current, forecast, air] = await Promise.all([
      api("/data/2.5/weather", { lat, lon }),
      api("/data/2.5/forecast", { lat, lon }),
      api("/data/2.5/air_pollution", { lat, lon }),
    ]);

    latestCurrentWeather = current;
    latestForecastData = forecast;
    latestAirQuality = air;
    currentLocation = {
      lat,
      lon,
      name: name || current.name,
      country: country || current.sys.country,
    };
    if (!selectedNewsCountry) {
      selectedNewsCountry = NEWS_REGIONS[currentLocation.country] ? currentLocation.country : "US";
    }

    renderCurrent(current);
    renderForecast(forecast);
    renderAirQuality(air);
    renderBrief(current, forecast);
    renderFavorites();
    void loadWeatherNews();
    scheduleWeatherRefresh();
    setStatus("");
  } catch (error) {
    setStatus(error.message, "error");
  } finally {
    elements.refreshButton.classList.remove("loading");
  }
}

function renderCurrent(data) {
  const weather = data.weather[0];
  const offset = data.timezone;
  startLocalClock(offset);
  weatherTheme(weather.main);
  document.querySelector("#locationLabel").textContent = `${data.name}, ${data.sys.country}`;
  document.querySelector("#updatedLabel").textContent = `Updated ${formatTime(data.dt, offset)} local time`;
  document.querySelector("#currentTemperature").textContent = temp(data.main.temp);
  document.querySelector("#feelsLike").textContent = `Feels like ${temp(data.main.feels_like)}`;
  document.querySelector("#conditionName").textContent = weather.main;
  document.querySelector("#conditionDetail").textContent = weather.description
    .replace(/\b\w/g, (character) => character.toUpperCase());
  document.querySelector("#weatherIcon").src = iconUrl(weather.icon);
  document.querySelector("#weatherIcon").alt = weather.description;
  document.querySelector("#humidityMetric").textContent = `${data.main.humidity}%`;
  document.querySelector("#windMetric").textContent = windSpeed(data.wind.speed);
  document.querySelector("#visibilityMetric").textContent = visibilityLabel(data.visibility || 0);
  document.querySelector("#pressureMetric").textContent = `${data.main.pressure} hPa`;
  const extraMetrics = document.querySelector("#extraMetrics");
  if (extraMetrics) {
    extraMetrics.innerHTML = `
      <div class="metric"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.64 5.64l2.12 2.12m8.48 8.48 2.12 2.12m0-12.72-2.12 2.12M7.76 16.24l-2.12 2.12M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8Z"/></svg><div><span>Sunrise</span><strong>${formatTime(data.sys.sunrise, offset)}</strong></div></div>
      <div class="metric"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.64 5.64l2.12 2.12m8.48 8.48 2.12 2.12m0-12.72-2.12 2.12M7.76 16.24l-2.12 2.12M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8Z"/></svg><div><span>Sunset</span><strong>${formatTime(data.sys.sunset, offset)}</strong></div></div>
    `;
  }

  const saved = getFavorites().some((item) => item.lat === currentLocation.lat && item.lon === currentLocation.lon);
  elements.favoriteButton.classList.toggle("active", saved);
  elements.favoriteButton.setAttribute("aria-pressed", String(saved));
  elements.favoriteButton.setAttribute("aria-label", saved ? "Remove location from favorites" : "Add location to favorites");
}

function renderForecast(data) {
  const offset = data.city.timezone;
  const hourly = data.list.slice(0, 8);
  document.querySelector("#hourlyForecast").innerHTML = hourly.map((item, index) => `
    <div class="hourly-item${index === 0 ? " now" : ""}">
      <span>${index === 0 ? "Now" : formatHour(item.dt, offset)}</span>
      <img src="${iconUrl(item.weather[0].icon)}" alt="" />
      <strong>${temp(item.main.temp)}</strong>
      <small>${Math.round(item.pop * 100)}%</small>
    </div>
  `).join("");

  const days = new Map();
  data.list.forEach((item) => {
    const key = formatDay(item.dt, offset);
    if (!days.has(key)) days.set(key, []);
    days.get(key).push(item);
  });

  const daily = [...days.entries()].slice(0, 7).map(([day, items]) => {
    const representative = items.reduce((best, item) =>
      item.pop > best.pop ? item : best
    );
    const highs = Math.max(...items.map((item) => item.main.temp_max));
    const lows = Math.min(...items.map((item) => item.main.temp_min));
    return { day, representative, highs, lows };
  });

  document.querySelector("#dailyForecast").innerHTML = daily.map((item, index) => `
    <div class="daily-item">
      <span class="day">${index === 0 ? "Today" : item.day}</span>
      <div class="day-condition">
        <img src="${iconUrl(item.representative.weather[0].icon)}" alt="" />
        <span>${escapeHtml(item.representative.weather[0].main)}</span>
      </div>
      <div class="day-temperature"><strong>${temp(item.highs)}</strong><span>${temp(item.lows)}</span></div>
    </div>
  `).join("");
}

const AQI = [
  { title: "Good", description: "Air quality is satisfactory. Outdoor activity is recommended." },
  { title: "Fair", description: "Air quality is acceptable for most people." },
  { title: "Moderate", description: "Sensitive groups may experience minor discomfort." },
  { title: "Poor", description: "Reduce prolonged or strenuous outdoor activity." },
  { title: "Very Poor", description: "Limit outdoor exposure and follow local health guidance." },
];

function renderAirQuality(data) {
  const item = data.list[0];
  const components = item.components;
  const level = AQI[Math.max(0, item.main.aqi - 1)];
  document.querySelector("#aqiTitle").textContent = level.title;
  document.querySelector("#aqiBadge").textContent = item.main.aqi;
  document.querySelector("#aqiBadge").dataset.level = String(item.main.aqi);
  document.querySelector("#aqiDescription").textContent = level.description;
  document.querySelector("#pm25").textContent = `${components.pm2_5.toFixed(1)} μg`;
  document.querySelector("#pm10").textContent = `${components.pm10.toFixed(1)} μg`;
  document.querySelector("#o3").textContent = `${components.o3.toFixed(1)} μg`;
  document.querySelector(".aqi-scale span").style.width = `${item.main.aqi * 20}%`;
}

function renderBrief(current, forecast) {
  const hours = forecast.list.slice(0, 8);
  const rainChance = Math.round(Math.max(...hours.map((item) => item.pop)) * 100);
  const maxTemp = Math.round(Math.max(...hours.map((item) => item.main.temp)));
  const minTemp = Math.round(Math.min(...hours.map((item) => item.main.temp)));
  const brief = [
    {
      icon: "rain",
      title: rainChance >= 30 ? `${rainChance}% rain chance` : "Low rain risk",
      detail: rainChance >= 30 ? "Keep an umbrella nearby during the next few hours." : "Dry conditions are likely over the coming hours.",
    },
    {
      icon: "temperature",
      title: `${temp(minTemp)} to ${temp(maxTemp)}`,
      detail: "Expected temperature range for the next 24-hour period.",
    },
    {
      icon: "wind",
      title: windSpeed(current.wind.speed),
      detail: current.wind.gust ? `Gusts may reach ${windSpeed(current.wind.gust)}.` : "Current surface wind conditions.",
    },
  ];
  document.querySelector("#weatherBrief").innerHTML = brief.map((item) => `
    <div class="brief-item">
      <span class="brief-icon ${item.icon}" aria-hidden="true"></span>
      <div><strong>${escapeHtml(item.title)}</strong><p>${escapeHtml(item.detail)}</p></div>
    </div>
  `).join("");
  renderAdvisory(current, forecast);
}

function renderAdvisory(current, forecast) {
  const rainChance = Math.max(...forecast.list.slice(0, 8).map((item) => item.pop));
  const temperature = current.main.temp;
  const wind = unit === "metric" ? current.wind.speed * 3.6 : current.wind.speed;
  const main = current.weather[0].main.toLowerCase();
  let title = "No active advisory detected";
  let detail = "Conditions will be checked whenever weather is refreshed.";

  if (main.includes("thunder")) {
    title = "Thunderstorm alert";
    detail = "Stay indoors and avoid exposed locations until storms pass.";
  } else if (rainChance >= 0.7) {
    title = "High rain probability";
    detail = "Rain is likely during the next forecast window. Plan travel accordingly.";
  } else if (wind >= 50) {
    title = "High wind advisory";
    detail = "Secure loose objects and use extra caution outdoors.";
  } else if (temperature >= (unit === "metric" ? 35 : 95)) {
    title = "High temperature advisory";
    detail = "Hydrate regularly and avoid prolonged exposure to direct heat.";
  } else if (temperature <= (unit === "metric" ? 0 : 32)) {
    title = "Cold weather advisory";
    detail = "Use adequate cold-weather protection and monitor icy surfaces.";
  }
  document.querySelector("#advisoryTitle").textContent = title;
  document.querySelector("#advisoryDetail").textContent = detail;
}

function getFavorites() {
  try {
    return JSON.parse(localStorage.getItem(FAVORITES_KEY) || "[]");
  } catch {
    return [];
  }
}

function saveFavorites(favorites) {
  localStorage.setItem(FAVORITES_KEY, JSON.stringify(favorites));
  renderFavorites();
}

async function waitForLocation() {
  if (!navigator.geolocation) {
    setStatus("Geolocation is not supported by this browser.", "error");
    return;
  }
  setStatus("Getting your location", "loading");
  navigator.geolocation.getCurrentPosition(
    (position) => {
      if (!locationRequestLocked) {
        loadWeather(position.coords.latitude, position.coords.longitude);
      }
    },
    (error) => {
      if (!locationRequestLocked) {
        setStatus(error.code === 1 ? "Location access was denied. Showing London." : "Location unavailable. Showing London.", "error");
        loadWeather(51.5074, -0.1278, "London", "GB");
      }
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 300000 },
  );
}

function renderFavorites() {
  const favorites = getFavorites();
  if (!favorites.length) {
    elements.favoritesList.innerHTML = '<p class="empty-favorites">Save a location to access it quickly.</p>';
    return;
  }
  elements.favoritesList.innerHTML = favorites.map((item, index) => `
    <button type="button" class="favorite-place" data-index="${index}">
      <span><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(item.country)}</small></span>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
    </button>
  `).join("");
  elements.favoritesList.querySelectorAll(".favorite-place").forEach((button, index) => {
    button.addEventListener("click", () => {
      const item = favorites[index];
      elements.input.value = `${item.name}, ${item.country}`;
      loadWeather(item.lat, item.lon, item.name, item.country);
    });
  });
}

elements.form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const query = elements.input.value.trim();
  if (!query) {
    setStatus("Enter a city or location.", "error");
    elements.input.focus();
    return;
  }
  try {
    locationRequestLocked = true;
    setStatus("Searching for location", "loading");
    const [location] = await api("/geo/1.0/direct", { q: query, limit: "1" });
    if (!location) throw new Error("Location not found. Check the spelling and try again.");
    elements.suggestions.classList.remove("visible");
    await loadWeather(location.lat, location.lon, location.name, location.country);
  } catch (error) {
    setStatus(error.message, "error");
  }
});

elements.input.addEventListener("input", () => {
  clearTimeout(suggestionTimer);
  activeSuggestion = -1;
  suggestionTimer = setTimeout(() => searchLocations(elements.input.value), 300);
});

elements.input.addEventListener("keydown", (event) => {
  const options = [...elements.suggestions.querySelectorAll("button")];
  if (!elements.suggestions.classList.contains("visible") || !options.length) return;
  if (event.key === "ArrowDown") {
    event.preventDefault();
    activeSuggestion = Math.min(activeSuggestion + 1, options.length - 1);
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    activeSuggestion = Math.max(activeSuggestion - 1, 0);
  } else if (event.key === "Enter" && activeSuggestion >= 0) {
    event.preventDefault();
    options[activeSuggestion].click();
    return;
  } else if (event.key === "Escape") {
    elements.suggestions.classList.remove("visible");
    return;
  } else {
    return;
  }
  options.forEach((option, index) => {
    const active = index === activeSuggestion;
    option.setAttribute("aria-selected", String(active));
    if (active) option.scrollIntoView({ block: "nearest" });
  });
});

elements.locationButton.addEventListener("click", waitForLocation);
elements.refreshButton.addEventListener("click", () => {
  if (currentLocation) {
    loadWeather(currentLocation.lat, currentLocation.lon, currentLocation.name, currentLocation.country);
  } else {
    waitForLocation();
  }
});
elements.favoriteButton.addEventListener("click", () => {
  if (!currentLocation) return;
  const favorites = getFavorites();
  const exists = favorites.some((item) => item.lat === currentLocation.lat && item.lon === currentLocation.lon);
  const next = exists
    ? favorites.filter((item) => item.lat !== currentLocation.lat || item.lon !== currentLocation.lon)
    : [...favorites, currentLocation];
  saveFavorites(next);
  const saved = !exists;
  elements.favoriteButton.classList.toggle("active", saved);
  elements.favoriteButton.setAttribute("aria-pressed", String(saved));
});

document.querySelectorAll(".unit-button").forEach((button) => {
  button.classList.toggle("active", button.dataset.unit === unit);
  button.setAttribute("aria-pressed", String(button.dataset.unit === unit));
  button.addEventListener("click", () => {
    unit = button.dataset.unit;
    localStorage.setItem(UNIT_KEY, unit);
    document.querySelectorAll(".unit-button").forEach((item) => {
      const active = item.dataset.unit === unit;
      item.classList.toggle("active", active);
      item.setAttribute("aria-pressed", String(active));
    });
    if (currentLocation) loadWeather(currentLocation.lat, currentLocation.lon, currentLocation.name, currentLocation.country);
  });
});

const newsCountrySelect = document.querySelector("#newsCountrySelect");
const newsRefreshButton = document.querySelector("#newsRefreshButton");

document.querySelectorAll("[data-news-topic]").forEach((button) => {
  button.addEventListener("click", () => {
    selectedNewsTopic = button.dataset.newsTopic;
    document.querySelectorAll("[data-news-topic]").forEach((item) => {
      const active = item.dataset.newsTopic === selectedNewsTopic;
      item.classList.toggle("active", active);
      item.setAttribute("aria-pressed", String(active));
    });
    renderSelectedNews();
  });
});

newsCountrySelect.addEventListener("change", () => {
  selectedNewsCountry = NEWS_REGIONS[newsCountrySelect.value] ? newsCountrySelect.value : "US";
  localStorage.setItem(NEWS_COUNTRY_KEY, selectedNewsCountry);
  void loadWeatherNews();
});

newsRefreshButton.addEventListener("click", () => {
  void loadWeatherNews({ force: true });
});

document.querySelector("#newsTrending").addEventListener("click", (event) => {
  const button = event.target.closest("[data-trending-topic]");
  if (button) {
    document.querySelector(`[data-news-topic="${button.dataset.trendingTopic}"]`)?.click();
  }
});

document.addEventListener("click", (event) => {
  if (!elements.suggestions.contains(event.target) && event.target !== elements.input) {
    elements.suggestions.classList.remove("visible");
  }
});

function newsImageUrl(item) {
  const candidates = [
    item.image,
    item.thumbnail,
    item.enclosure?.link,
    item.enclosure?.url,
  ];
  const description = item.description || item.content || "";
  if (description) {
    const parsed = new DOMParser().parseFromString(description, "text/html");
    const image = parsed.querySelector("img[src], img[data-src]");
    if (image) candidates.push(image.getAttribute("src"), image.getAttribute("data-src"));
  }

  for (const candidate of candidates) {
    if (typeof candidate !== "string" || !candidate.trim()) continue;
    try {
      const imageUrl = new URL(candidate, window.location.href);
      const hostname = imageUrl.hostname.toLowerCase();
      const isGooglePlaceholder = hostname === "news.google.com"
        || hostname.endsWith(".news.google.com")
        || hostname === "googleusercontent.com"
        || hostname.endsWith(".googleusercontent.com")
        || hostname === "gstatic.com"
        || hostname.endsWith(".gstatic.com");
      if (imageUrl.protocol === "https:" && hostname && !isGooglePlaceholder) return imageUrl.href;
    } catch {
      // Ignore malformed image URLs and continue to the next feed-provided candidate.
    }
  }
  return "";
}

function normalizeNewsItem(item, topicId) {
  const link = safeNewsUrl(item.link || item.url);
  if (!link || !item.title) return null;
  const summary = stripHtml(item.description || item.content || item.summary || "").slice(0, 180);
  const topicMatcher = NEWS_TOPIC_MATCHERS[topicId];
  if (topicMatcher && !topicMatcher.test(`${item.title} ${summary}`)) return null;
  return {
    source: item.author || item.source || "News publisher",
    title: item.title,
    summary,
    published: item.pubDate || item.published || "",
    url: link,
    image: newsImageUrl(item),
    topic: item.category || topicId,
  };
}

function safeNewsUrl(value) {
  if (typeof value !== "string") return "";
  try {
    const url = new URL(value, window.location.href);
    return url.protocol === "https:" ? url.href : "";
  } catch {
    return "";
  }
}

async function fetchNewsTopic(countryCode, topic, force) {
  const region = NEWS_REGIONS[countryCode];
  const city = currentLocation?.name || region.name;
  const key = newsCacheKey(countryCode, topic.id);
  const cached = newsCache.get(key);
  if (!force && cached && Date.now() - cached.fetchedAt < NEWS_CACHE_TTL) return cached;

  const query = topic.query(region, city);
  const rss = new URL("https://news.google.com/rss/search");
  rss.search = new URLSearchParams({
    q: query,
    hl: region.language,
    gl: countryCode,
    ceid: region.edition,
  }).toString();
  const proxy = new URL("https://api.rss2json.com/v1/api.json");
  proxy.searchParams.set("rss_url", rss.href);
  proxy.searchParams.set("count", "6");

  const response = await fetch(proxy, { cache: "no-store" });
  if (!response.ok) throw new Error(`${topic.label} feed unavailable`);
  const feed = await response.json();
  if (feed.status !== "ok" || !Array.isArray(feed.items)) {
    throw new Error(`${topic.label} feed returned no stories`);
  }
  const result = {
    items: feed.items.map((item) => normalizeNewsItem(item, topic.id)).filter(Boolean),
    fetchedAt: Date.now(),
    cached: false,
  };
  newsCache.set(key, result);
  return result;
}

function newsCacheKey(countryCode, topicId) {
  const city = topicId === "weather" ? (currentLocation?.name || "") : "";
  return `${countryCode}:${topicId}:${city.toLowerCase()}`;
}

async function loadFallbackStories(countryCode, topicId) {
  const feed = await loadNewsArchive();
  const items = (feed.items || [])
    .filter((item) => (item.country || "US") === countryCode && (item.category || "weather") === topicId)
    .map((item) => normalizeNewsItem(item, topicId))
    .filter(Boolean);
  return { items, fetchedAt: feed.updated ? new Date(feed.updated).getTime() : 0, cached: true };
}

async function loadNewsArchive() {
  if (!fallbackNewsPromise) {
    fallbackNewsPromise = fetch(`./news.json?cache=${Date.now()}`, { cache: "no-store" })
      .then((response) => {
        if (!response.ok) throw new Error("Cached headlines unavailable");
        return response.json();
      })
      .catch((error) => {
        fallbackNewsPromise = null;
        throw error;
      });
  }
  return fallbackNewsPromise;
}

function enrichLiveStoriesWithPublisherPhotos(results, archive) {
  for (const [topicId, result] of Object.entries(results)) {
    const archivedStories = new Map(
      (archive.items || [])
        .filter((item) => (item.country || "US") === selectedNewsCountry
          && (item.category || "weather") === topicId)
        .map((item) => [item.title.trim().toLowerCase(), item]),
    );
    for (const story of result.items) {
      const archivedStory = archivedStories.get(story.title.trim().toLowerCase());
      if (!archivedStory) continue;
      if (!story.image && archivedStory.image) story.image = archivedStory.image;
      if (story.url.includes("news.google.com") && archivedStory.url) story.url = archivedStory.url;
    }
  }
}

function updateNewsHeading() {
  const region = NEWS_REGIONS[selectedNewsCountry] || NEWS_REGIONS.US;
  const topic = NEWS_TOPICS.find((item) => item.id === selectedNewsTopic) || NEWS_TOPICS[0];
  document.querySelector("#newsTopicHeading").textContent = topic.label;
  document.querySelector("#newsLocation").textContent = selectedNewsTopic === "weather"
    ? (currentLocation?.name || region.name)
    : region.name;
  document.querySelector("#newsCountryName").textContent = region.name;
}

function renderNewsTrends(results) {
  const target = document.querySelector("#newsTrending");
  target.innerHTML = NEWS_TOPICS.map((topic) => {
    const result = results[topic.id];
    const count = result?.items.length || 0;
    const active = topic.id === selectedNewsTopic;
    return `
      <button type="button" class="news-trend-item${active ? " active" : ""}" data-trending-topic="${topic.id}" aria-pressed="${active}">
        <span class="news-trend-name">${topic.label}<small>${count ? `${count} recent headlines` : "Coverage unavailable"}</small></span>
        <span class="news-trend-count" aria-label="${count} headlines">${count}</span>
      </button>
    `;
  }).join("");
}

function renderSelectedNews() {
  updateNewsHeading();
  document.querySelectorAll("[data-news-topic]").forEach((button) => {
    const active = button.dataset.newsTopic === selectedNewsTopic;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  document.querySelectorAll(".news-trend-item").forEach((button) => {
    const active = button.dataset.trendingTopic === selectedNewsTopic;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });

  const result = newsCache.get(newsCacheKey(selectedNewsCountry, selectedNewsTopic));
  const grid = document.querySelector("#newsGrid");
  const updated = document.querySelector("#newsUpdated");
  const stories = result?.items || [];
  if (stories.length) {
    const seenImages = new Set();
    const cards = stories.map((story) => {
      const image = safeNewsUrl(story.image);
      if (!image) return renderNewsCard(story);
      const imageUrl = new URL(image);
      const imageKey = `${imageUrl.origin}${imageUrl.pathname}`;
      if (seenImages.has(imageKey)) return renderNewsCard({ ...story, image: "" });
      seenImages.add(imageKey);
      return renderNewsCard(story);
    });
    grid.innerHTML = cards.join("");
    attachNewsImageFallbacks();
    const updatedTime = result.fetchedAt
      ? new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(result.fetchedAt)
      : "time unavailable";
    updated.textContent = `${result.cached ? "Cached headlines" : "Live publisher feed"} · Updated ${updatedTime}`;
    return;
  }

  const topic = NEWS_TOPICS.find((item) => item.id === selectedNewsTopic) || NEWS_TOPICS[0];
  const region = NEWS_REGIONS[selectedNewsCountry] || NEWS_REGIONS.US;
  const query = encodeURIComponent(topic.query(region, currentLocation?.name || region.name));
  const searchUrl = `https://news.google.com/search?q=${query}&hl=${region.language}&gl=${selectedNewsCountry}&ceid=${region.edition}`;
  updated.textContent = "Live feed temporarily unavailable";
  grid.innerHTML = `
    <article class="news-card news-empty">
      <h3>No live ${escapeHtml(topic.label.toLowerCase())} headlines right now</h3>
      <p>Try refreshing the briefing or open the publisher search for ${escapeHtml(region.name)}.</p>
      <a href="${searchUrl}" target="_blank" rel="noopener noreferrer">Explore ${escapeHtml(region.name)} coverage <span aria-hidden="true">↗</span></a>
    </article>
  `;
}

function renderNewsCard(item) {
  const image = safeNewsUrl(item.image);
  const storyUrl = safeNewsUrl(item.url);
  const imageMarkup = image
    ? `<img src="${escapeHtml(image)}" alt="" loading="lazy" referrerpolicy="no-referrer" />`
    : '<div class="news-image-placeholder" role="img" aria-label="Publisher did not supply a story image">Photo not supplied by publisher</div>';
  return `
    <article class="news-card">
      ${imageMarkup}
      <div class="news-card-copy">
        <div class="news-meta"><span>${escapeHtml(item.source)}</span><time datetime="${escapeHtml(item.published)}">${escapeHtml(formatNewsDate(item.published))}</time></div>
        <h3>${escapeHtml(item.title)}</h3>
        ${item.summary ? `<p>${escapeHtml(item.summary)}</p>` : ""}
        <a href="${escapeHtml(storyUrl)}" target="_blank" rel="noopener noreferrer">Read full story <span aria-hidden="true">↗</span></a>
      </div>
    </article>
  `;
}

function attachNewsImageFallbacks() {
  document.querySelectorAll("#newsGrid img").forEach((image) => {
    image.addEventListener("error", () => {
      const placeholder = document.createElement("div");
      placeholder.className = "news-image-placeholder";
      placeholder.setAttribute("role", "img");
      placeholder.setAttribute("aria-label", "Publisher story image could not be loaded");
      placeholder.textContent = "Publisher photo unavailable";
      image.replaceWith(placeholder);
    }, { once: true });
  });
}

async function loadWeatherNews({ force = false } = {}) {
  if (!NEWS_REGIONS[selectedNewsCountry]) selectedNewsCountry = "US";
  if (force) fallbackNewsPromise = null;
  newsCountrySelect.value = selectedNewsCountry;
  updateNewsHeading();
  newsRefreshButton.disabled = true;
  newsRefreshButton.textContent = "Updating...";
  document.querySelector("#newsUpdated").textContent = "Fetching regional headlines...";
  const requestId = ++newsRequestId;

  const topicResults = await Promise.all(NEWS_TOPICS.map(async (topic) => {
    try {
      return [topic.id, await fetchNewsTopic(selectedNewsCountry, topic, force)];
    } catch (error) {
      let result = { items: [], fetchedAt: Date.now(), cached: true };
      try {
        result = await loadFallbackStories(selectedNewsCountry, topic.id);
      } catch {
        result.error = error instanceof Error ? error.message : "News feed unavailable";
      }
      newsCache.set(newsCacheKey(selectedNewsCountry, topic.id), result);
      return [topic.id, result];
    }
  }));
  if (requestId !== newsRequestId) return;

  const results = Object.fromEntries(topicResults);
  try {
    enrichLiveStoriesWithPublisherPhotos(results, await loadNewsArchive());
  } catch (error) {
    console.warn("Cached publisher photos are unavailable:", error);
  }
  renderNewsTrends(results);
  renderSelectedNews();
  newsRefreshButton.disabled = false;
  newsRefreshButton.textContent = "Refresh briefing";
}

function formatNewsDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Latest";
  return new Intl.RelativeTimeFormat("en", { numeric: "auto" }).format(
    Math.round((date.getTime() - Date.now()) / 86400000),
    "day",
  );
}

const assistantElements = {
  launcher: document.querySelector("#assistantLauncher"),
  panel: document.querySelector("#assistantPanel"),
  close: document.querySelector("#assistantClose"),
  reset: document.querySelector("#assistantReset"),
  form: document.querySelector("#assistantForm"),
  input: document.querySelector("#assistantInput"),
  messages: document.querySelector("#assistantMessages"),
  prompts: document.querySelector("#assistantPrompts"),
};
const assistantWelcomeMessage = "Hi! I’m Atmos Weather Guide. I use the weather data already on this page to help you plan—no AI account or key needed. Try an idea below.";

function openAssistant(open) {
  assistantElements.panel.hidden = !open;
  assistantElements.launcher.setAttribute("aria-expanded", String(open));
  if (open) assistantElements.input.focus();
  else assistantElements.launcher.focus();
}

function appendAssistantMessage(role, text) {
  const message = document.createElement("article");
  message.className = `assistant-message assistant-message-enter ${role === "user" ? "assistant-message-user" : "assistant-message-bot"}`;
  const content = document.createElement("p");
  content.textContent = text;
  message.append(content);
  assistantElements.messages.append(message);
  assistantElements.messages.scrollTop = assistantElements.messages.scrollHeight;
}

function localWeatherGuideAnswer(question) {
  const query = question.toLowerCase();
  if (/\b(news|headline|stock|stocks|market|gold|world event)\b/.test(query)) {
    return "I’m the free, local Weather Guide, so I can’t generate live news or market answers. Open the Live briefing section for current publisher links and topic filters.";
  }
  if (
    !latestCurrentWeather
    || !latestForecastData?.list?.length
    || !latestAirQuality?.list?.length
    || !currentLocation
  ) {
    return "I’m still waiting for the weather to load. Try again once the current conditions appear.";
  }

  const current = latestCurrentWeather;
  const city = currentLocation.name;
  const condition = current.weather[0].description;
  const currentTemp = temp(current.main.temp);
  const feelsLike = temp(current.main.feels_like);
  const hours = latestForecastData.list.slice(0, 8);
  const forecastDayOffset = /\btomorrow\b/.test(query) ? 1 : /\btoday\b/.test(query) ? 0 : null;
  const forecastPeriods = forecastDayOffset === null
    ? hours
    : latestForecastData.list.filter((item) =>
      localDateKey(item.dt, latestForecastData.city.timezone)
      === localDateKey(current.dt, current.timezone, forecastDayOffset)
    );
  if (!forecastPeriods.length) return "That day’s forecast isn’t available yet. Try again after the forecast refreshes.";
  const peakRain = forecastPeriods.reduce((best, item) => item.pop > best.pop ? item : best, forecastPeriods[0]);
  const dryWindow = forecastPeriods.reduce((best, item) => item.pop < best.pop ? item : best, forecastPeriods[0]);
  const lowTemp = Math.min(...forecastPeriods.map((item) => item.main.temp));
  const highTemp = Math.max(...forecastPeriods.map((item) => item.main.temp));
  const rainPercent = Math.round(peakRain.pop * 100);
  const forecastLabel = forecastDayOffset === 1
    ? "tomorrow"
    : forecastDayOffset === 0
      ? "the rest of today"
      : "the next 24 hours";
  const airIndex = latestAirQuality.list[0].main.aqi;
  const airLevel = AQI[airIndex - 1];
  const windKmh = unit === "metric" ? current.wind.speed * 3.6 : current.wind.speed * 1.60934;
  const windDescription = windSpeed(current.wind.speed);
  const updated = formatTime(current.dt, current.timezone);
  const snapshot = `${city}: ${condition}, ${currentTemp} (feels like ${feelsLike}).`;

  if (/\b(umbrella|rain|raincoat|precipitation|precip)\b/.test(query)) {
    const outlook = rainPercent >= 30
      ? `Rain is possible, with a peak chance of ${rainPercent}% around ${formatHour(peakRain.dt, latestForecastData.city.timezone)}. Carrying an umbrella is a sensible precaution.`
      : `The highest rain chance ${forecastLabel} is ${rainPercent}%, around ${formatHour(peakRain.dt, latestForecastData.city.timezone)}. Rain risk looks low.`;
    return `${outlook}\n\nWhy: I checked the forecast for ${forecastLabel} in ${city}. Updated ${updated} local time.`;
  }
  if (/\b(wear|clothes|clothing|outfit|dress)\b/.test(query)) {
    const forecastMidpoint = (lowTemp + highTemp) / 2;
    const adviceTemperature = forecastDayOffset === null ? current.main.feels_like : forecastMidpoint;
    const feelsLikeC = unit === "metric" ? adviceTemperature : (adviceTemperature - 32) * 5 / 9;
    let suggestion = "A comfortable outfit with an optional light layer should work.";
    if (feelsLikeC >= 29) suggestion = "Choose light, breathable clothing and take shade and water breaks.";
    else if (feelsLikeC <= 7) suggestion = "Wear a warm jacket and cover exposed skin.";
    else if (feelsLikeC <= 14) suggestion = "Bring a light-to-medium jacket for comfort.";
    if (rainPercent >= 40) suggestion += " Add a rain layer or umbrella; showers are possible.";
    if (windKmh >= 35) suggestion += " A wind-resistant outer layer may help.";
    const reason = forecastDayOffset === null
      ? `${snapshot} The next 24-hour range is ${temp(lowTemp)} to ${temp(highTemp)}.`
      : `The forecast for ${forecastLabel} is ${temp(lowTemp)} to ${temp(highTemp)}.`;
    return `${suggestion}\n\nWhy: ${reason}`;
  }
  if (/\b(air quality|aqi|pollution|pm2\.?5|pm10|ozone)\b/.test(query)) {
    return `Air quality in ${city} is rated ${airLevel.title} (AQI ${airIndex}/5). ${airLevel.description}\n\nWhy: this rating comes from the latest air-quality reading loaded by the app. It is general guidance, not medical advice.`;
  }
  if (/\b(wind|breeze|gust)\b/.test(query)) {
    const gust = current.wind.gust ? ` Gusts may reach ${windSpeed(current.wind.gust)}.` : "";
    return `Wind in ${city} is ${windDescription}.${gust}\n\nWhy: this is the current wind reading${windKmh >= 35 ? ", so secure loose items outdoors" : ""}.`;
  }
  if (/\b(sunrise|sunset)\b/.test(query)) {
    const event = /\bsunrise\b/.test(query) ? "sunrise" : "sunset";
    const timestamp = event === "sunrise" ? current.sys.sunrise : current.sys.sunset;
    return `${event === "sunrise" ? "Sunrise" : "Sunset"} in ${city} is at ${formatTime(timestamp, current.timezone)} local time.`;
  }
  if (/\b(humidity|humid)\b/.test(query)) {
    return `Humidity in ${city} is ${current.main.humidity}%. Higher humidity can make warm weather feel more uncomfortable. The current temperature is ${currentTemp}, with a feels-like reading of ${feelsLike}.`;
  }
  if (/\b(pressure|barometer)\b/.test(query)) {
    return `Atmospheric pressure in ${city} is ${current.main.pressure} hPa. This is a single current reading; Atmos doesn’t use it alone to predict storms.`;
  }
  if (/\b(visibility|fog)\b/.test(query)) {
    return `Visibility in ${city} is ${visibilityLabel(current.visibility || 0)}. Take extra care when driving if visibility is reduced.`;
  }
  if (/\b(alert|warning|danger|storm|thunder)\b/.test(query)) {
    const title = document.querySelector("#advisoryTitle").textContent;
    const detail = document.querySelector("#advisoryDetail").textContent;
    return `${title}: ${detail}\n\nThis is an app-generated forecast hint, not an official emergency alert. Check local authorities for warnings.`;
  }
  if (/\b(outside|outdoor|walk|run|cycle|picnic|activity|best time)\b/.test(query)) {
    const rating = rainPercent >= 70 || windKmh >= 50 || airIndex >= 4
      ? "Conditions may call for extra caution"
      : rainPercent >= 35 || airIndex >= 3
        ? "A short outdoor plan may work with a little preparation"
        : "Conditions look broadly favorable for a short outdoor plan";
    return `${rating} in ${city}. The driest forecast period for ${forecastLabel} is around ${formatHour(dryWindow.dt, latestForecastData.city.timezone)} (${Math.round(dryWindow.pop * 100)}% rain chance). Air quality is ${airLevel.title} (AQI ${airIndex}/5), and current wind is ${windDescription}.\n\nWhy: I combine the selected forecast periods with current wind and the latest air-quality reading.`;
  }
  if (/\b(forecast|today|tomorrow|weather|temperature|temp|cold|hot|conditions)\b/.test(query)) {
    return `${snapshot}\n\nFor ${forecastLabel}, temperatures range from ${temp(lowTemp)} to ${temp(highTemp)}. Peak rain chance is ${rainPercent}% around ${formatHour(peakRain.dt, latestForecastData.city.timezone)}. Current air quality is ${airLevel.title} (AQI ${airIndex}/5). Updated ${updated} local time.`;
  }
  return "I can help with your current conditions, forecast, rain and umbrella planning, clothing, outdoor plans, wind, air quality, visibility, humidity, pressure, sunrise, and sunset. For live headlines, use the Live briefing section.";
}

function submitAssistantMessage(value) {
  const text = value.trim();
  if (!text) return;
  assistantElements.input.value = "";
  assistantElements.prompts.hidden = true;
  appendAssistantMessage("user", text);
  appendAssistantMessage("assistant", localWeatherGuideAnswer(text));
}

assistantElements.reset.addEventListener("click", () => {
  assistantElements.messages.replaceChildren();
  appendAssistantMessage("assistant", assistantWelcomeMessage);
  assistantElements.prompts.hidden = false;
  assistantElements.input.value = "";
  assistantElements.input.focus();
});
assistantElements.launcher.addEventListener("click", () => {
  openAssistant(assistantElements.panel.hidden);
});
assistantElements.close.addEventListener("click", () => openAssistant(false));
assistantElements.form.addEventListener("submit", (event) => {
  event.preventDefault();
  void submitAssistantMessage(assistantElements.input.value);
});
assistantElements.input.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    assistantElements.form.requestSubmit();
  }
});
assistantElements.prompts.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (button) void submitAssistantMessage(button.textContent);
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !assistantElements.panel.hidden) openAssistant(false);
});

function stripHtml(value) {
  const element = document.createElement("div");
  element.innerHTML = value;
  return element.textContent || element.innerText || "";
}

function scheduleWeatherRefresh() {
  clearInterval(refreshTimer);
  refreshTimer = setInterval(() => {
    if (currentLocation) {
      loadWeather(currentLocation.lat, currentLocation.lon, currentLocation.name, currentLocation.country);
    }
  }, 10 * 60 * 1000);
}

renderFavorites();
const savedLocation = getFavorites()[0];
if (savedLocation) {
  elements.input.value = `${savedLocation.name}, ${savedLocation.country}`;
  loadWeather(savedLocation.lat, savedLocation.lon, savedLocation.name, savedLocation.country);
} else {
  waitForLocation();
}
