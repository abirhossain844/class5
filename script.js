(() => {
  "use strict";

  const API_BASE = "https://api.coingecko.com/api/v3";
  const MARKET_URL = `${API_BASE}/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=10&page=1&sparkline=true&price_change_percentage=24h`;
  const USERS_KEY = "prionty-demo-users-v1";
  const SESSION_KEY = "prionty-demo-session-v1";
  const state = {
    coins: [],
    selectedCoinId: "bitcoin",
    filter: "all",
    search: "",
    chartRange: 7,
    chartPrices: null,
    marketRequest: null,
    chartRequest: null,
    currentUser: null,
    userData: null,
    authMode: "login",
    dashboardTab: "overview"
  };
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
  const compactUsd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 2 });
  const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 8 });
  const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);

  const elements = {
    body: $("#marketTableBody"),
    ribbon: $("#marketRibbon"),
    status: $("#dataStatus"),
    refresh: $("#refreshButton"),
    search: $("#coinSearch"),
    tabs: $$(".market-tab"),
    amount: $("#convertAmount"),
    from: $("#fromAsset"),
    to: $("#toAsset"),
    result: $("#convertResult"),
    conversionNote: $("#conversionNote"),
    nav: $("#primaryNav"),
    menu: $("#menuToggle"),
    theme: $("#themeToggle")
  };

  function setStatus(message, type = "") {
    elements.status.className = `data-status ${type}`.trim();
    $("span:last-child", elements.status).textContent = message;
  }

  function formatPrice(value) {
    if (!Number.isFinite(value)) return "—";
    if (value >= 1) return usd.format(value);
    const precision = value >= 0.01 ? 4 : value >= 0.0001 ? 6 : 8;
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: 2,
      maximumFractionDigits: precision
    }).format(value);
  }

  function formatChange(value) {
    if (!Number.isFinite(value)) return "—";
    return `${value > 0 ? "+" : ""}${value.toFixed(2)}%`;
  }

  async function fetchJson(url, signal) {
    let response;
    try {
      response = await fetch(url, { signal, headers: { accept: "application/json" } });
    } catch (error) {
      if (error.name === "AbortError") throw error;
      throw new Error("Could not reach CoinGecko. Check your connection or wait for its public API rate limit to reset.");
    }
    if (!response.ok) {
      if (response.status === 429) throw new Error("CoinGecko is receiving too many requests. Please try again shortly.");
      throw new Error(`Market data request failed (${response.status}). Please try again.`);
    }
    return response.json();
  }

  function renderSparkline(prices, change) {
    if (!Array.isArray(prices) || prices.length < 2) return '<span class="muted-spark">—</span>';
    const values = prices.map((point) => Number(Array.isArray(point) ? point[1] : point)).filter(Number.isFinite);
    if (values.length < 2) return '<span class="muted-spark">—</span>';
    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min || 1;
    const points = values.map((value, index) => {
      const x = (index / (values.length - 1)) * 84;
      const y = 26 - ((value - min) / range) * 21;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(" ");
    const color = change >= 0 ? "#A78BFA" : "#ff7778";
    return `<svg class="sparkline" viewBox="0 0 84 30" aria-label="Seven day price trend" role="img"><polyline points="${points}" fill="none" stroke="${color}" stroke-width="1.5" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round"></polyline></svg>`;
  }

  function visibleCoins() {
    let coins = [...state.coins];
    if (state.filter === "gainers") coins = coins.filter((coin) => Number(coin.price_change_percentage_24h) > 0).sort((a, b) => b.price_change_percentage_24h - a.price_change_percentage_24h);
    if (state.filter === "losers") coins = coins.filter((coin) => Number(coin.price_change_percentage_24h) < 0).sort((a, b) => a.price_change_percentage_24h - b.price_change_percentage_24h);
    const query = state.search.trim().toLowerCase();
    if (query) coins = coins.filter((coin) => coin.name.toLowerCase().includes(query) || coin.symbol.toLowerCase().includes(query));
    return coins;
  }

  function renderMarkets() {
    const coins = visibleCoins();
    if (!coins.length) {
      elements.body.innerHTML = `<tr><td colspan="6"><div class="table-message">${state.coins.length ? "No assets match your search." : "No live market data is available."}</div></td></tr>`;
      return;
    }
    elements.body.innerHTML = coins.map((coin) => {
      const change = Number(coin.price_change_percentage_24h);
      const direction = change >= 0 ? "positive" : "negative";
      const selected = coin.id === state.selectedCoinId ? " selected" : "";
      const isFavorite = Boolean(state.userData && state.userData.watchlist.includes(coin.id));
      return `<tr class="table-row${selected}" tabindex="0" data-coin-id="${escapeHtml(coin.id)}" aria-label="Show ${escapeHtml(coin.name)} price chart">
        <td class="rank-cell">${coin.market_cap_rank ?? "—"}</td>
        <td><div class="coin-identity"><img class="coin-image" src="${escapeHtml(coin.image)}" alt="" loading="lazy"><span class="coin-name"><b>${escapeHtml(coin.name)}</b><span>${escapeHtml(coin.symbol)}</span></span><button class="market-favorite${isFavorite ? " is-favorite" : ""}" type="button" data-favorite-coin="${escapeHtml(coin.id)}" aria-label="${isFavorite ? "Remove" : "Add"} ${escapeHtml(coin.symbol.toUpperCase())} ${isFavorite ? "from" : "to"} watchlist" aria-pressed="${isFavorite}">${isFavorite ? "★" : "☆"}</button></div></td>
        <td class="numeric price-cell">${formatPrice(Number(coin.current_price))}</td>
        <td class="change-cell"><span class="change-pill ${direction}">${formatChange(change)}</span></td>
        <td class="cap-cell">${coin.market_cap != null && Number.isFinite(Number(coin.market_cap)) ? compactUsd.format(coin.market_cap) : "—"}</td>
        <td class="sparkline-cell">${renderSparkline(coin.sparkline_in_7d && coin.sparkline_in_7d.price, change)}</td>
      </tr>`;
    }).join("");
    $$(".table-row", elements.body).forEach((row) => {
      row.addEventListener("click", (event) => {
        const favoriteButton = event.target.closest("[data-favorite-coin]");
        if (favoriteButton) {
          event.stopPropagation();
          toggleFavorite(favoriteButton.dataset.favoriteCoin);
          return;
        }
        selectCoin(row.dataset.coinId);
      });
      row.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          selectCoin(row.dataset.coinId);
        }
      });
    });
  }

  function renderRibbon() {
    const featured = state.coins.slice(0, 4);
    if (!featured.length) return;
    elements.ribbon.innerHTML = featured.map((coin) => {
      const change = Number(coin.price_change_percentage_24h);
      const direction = change >= 0 ? "positive" : "negative";
      const symbol = escapeHtml(coin.symbol.slice(0, 1).toUpperCase());
      return `<div class="ribbon-coin"><span class="ribbon-symbol">${symbol}</span><span class="ribbon-coin-copy"><b>${escapeHtml(coin.symbol.toUpperCase())} <span class="${direction}">${formatChange(change)}</span></b><span>${formatPrice(Number(coin.current_price))}</span></span></div>`;
    }).join("");
  }

  function populateConverter() {
    const previousFrom = elements.from.value;
    const previousTo = elements.to.value;
    const options = state.coins.map((coin) => `<option value="${escapeHtml(coin.id)}">${escapeHtml(coin.symbol.toUpperCase())}</option>`).join("");
    elements.from.innerHTML = options;
    elements.to.innerHTML = options;
    elements.from.value = state.coins.some((coin) => coin.id === previousFrom) ? previousFrom : (state.coins.some((coin) => coin.id === "bitcoin") ? "bitcoin" : state.coins[0].id);
    elements.to.value = state.coins.some((coin) => coin.id === previousTo) ? previousTo : (state.coins.some((coin) => coin.id === "ethereum") ? "ethereum" : state.coins[Math.min(1, state.coins.length - 1)].id);
    updateConversion();
  }

  function updateConversion() {
    const from = state.coins.find((coin) => coin.id === elements.from.value);
    const to = state.coins.find((coin) => coin.id === elements.to.value);
    const amount = Number(elements.amount.value);
    if (!from || !to || !Number.isFinite(amount) || amount < 0) {
      elements.result.textContent = "—";
      elements.conversionNote.textContent = amount < 0 ? "Enter a positive amount to convert." : "Enter an amount to see the estimate.";
      return;
    }
    const fromPrice = Number(from.current_price);
    const toPrice = Number(to.current_price);
    if (!Number.isFinite(fromPrice) || !Number.isFinite(toPrice) || toPrice === 0) {
      elements.result.textContent = "—";
      elements.conversionNote.textContent = "A live price is not available for this asset.";
      return;
    }
    const converted = amount * fromPrice / toPrice;
    elements.result.textContent = number.format(converted);
    elements.conversionNote.textContent = `1 ${from.symbol.toUpperCase()} = ${number.format(fromPrice / toPrice)} ${to.symbol.toUpperCase()} · Live estimate`;
  }

  function defaultUserData() {
    return { watchlist: [], holdings: [], alerts: [], notifications: [], transactions: [] };
  }

  function readUsers() {
    try {
      const users = JSON.parse(localStorage.getItem(USERS_KEY) || "[]");
      if (!Array.isArray(users)) throw new Error("Stored account data is not valid.");
      return users;
    } catch (error) {
      console.error("Could not read local demo accounts.", error);
      throw new Error("This browser's saved demo account data could not be read.");
    }
  }

  function saveUsers(users) {
    try {
      localStorage.setItem(USERS_KEY, JSON.stringify(users));
    } catch (error) {
      console.error("Could not save local demo accounts.", error);
      throw new Error("The browser could not save this account. Check local storage is enabled.");
    }
  }

  function readUserData(email) {
    try {
      const data = JSON.parse(localStorage.getItem(`prionty-demo-data:${email}`) || "{}");
      return {
        ...defaultUserData(),
        ...data,
        watchlist: Array.isArray(data.watchlist) ? data.watchlist : [],
        holdings: Array.isArray(data.holdings) ? data.holdings : [],
        alerts: Array.isArray(data.alerts) ? data.alerts : [],
        notifications: Array.isArray(data.notifications) ? data.notifications : [],
        transactions: Array.isArray(data.transactions) ? data.transactions : []
      };
    } catch (error) {
      console.error("Could not read local demo workspace.", error);
      throw new Error("This browser's saved workspace could not be read.");
    }
  }

  function saveUserData() {
    if (!state.currentUser || !state.userData) return;
    try {
      localStorage.setItem(`prionty-demo-data:${state.currentUser.email}`, JSON.stringify(state.userData));
    } catch (error) {
      console.error("Could not save local demo workspace.", error);
      toast("The browser could not save your changes. Check local storage is enabled.");
    }
  }

  function toast(message) {
    const container = $("#toastContainer");
    const item = document.createElement("div");
    item.className = "toast-message";
    item.textContent = message;
    container.append(item);
    window.setTimeout(() => item.remove(), 4200);
  }

  function bytesToHex(bytes) {
    return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  function hexToBytes(hex) {
    return new Uint8Array(hex.match(/.{1,2}/g).map((part) => parseInt(part, 16)));
  }

  async function hashPassword(password, saltHex) {
    if (!window.crypto || !window.crypto.subtle) {
      throw new Error("Secure password hashing is unavailable. Open this site through localhost or a secure web host.");
    }
    const salt = saltHex ? hexToBytes(saltHex) : window.crypto.getRandomValues(new Uint8Array(16));
    const key = await window.crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
    const result = await window.crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 120000, hash: "SHA-256" }, key, 256);
    return { salt: saltHex || bytesToHex(salt), hash: bytesToHex(new Uint8Array(result)) };
  }

  function setAuthMessage(message, isError = false) {
    const output = $("#authMessage");
    output.textContent = message;
    output.classList.toggle("error", isError);
  }

  function renderAuth(mode = "login") {
    state.authMode = mode;
    const config = {
      login: {
        eyebrow: "WELCOME BACK",
        title: "Good to see you.",
        subtitle: "Sign in to pick up where you left off.",
        submit: "Sign in",
        fields: '<label class="auth-field"><span>Email address</span><input id="authEmail" type="email" autocomplete="email" required></label><label class="auth-field"><span>Password</span><input id="authPassword" type="password" autocomplete="current-password" required></label>',
        switch: '<button type="button" data-auth-mode="forgot">Forgot password?</button><span>New to Prionty Crypto? <button type="button" data-auth-mode="signup">Create an account</button></span>'
      },
      signup: {
        eyebrow: "A FRESH PERSPECTIVE",
        title: "Make it yours.",
        subtitle: "Create a local demo account to save your market setup.",
        submit: "Create account",
        fields: '<label class="auth-field"><span>Your name</span><input id="authName" type="text" autocomplete="name" maxlength="60" required></label><label class="auth-field"><span>Email address</span><input id="authEmail" type="email" autocomplete="email" required></label><label class="auth-field"><span>Password · 8 characters minimum</span><input id="authPassword" type="password" autocomplete="new-password" minlength="8" required></label><label class="auth-field"><span>Confirm password</span><input id="authConfirmPassword" type="password" autocomplete="new-password" minlength="8" required></label>',
        switch: '<span>Already have a local account? <button type="button" data-auth-mode="login">Sign in</button></span>'
      },
      forgot: {
        eyebrow: "ACCOUNT RECOVERY",
        title: "A fresh start.",
        subtitle: "Reset the password for your local demo account.",
        submit: "Reset password",
        fields: '<label class="auth-field"><span>Email address</span><input id="authEmail" type="email" autocomplete="email" required></label><label class="auth-field"><span>New password · 8 characters minimum</span><input id="authPassword" type="password" autocomplete="new-password" minlength="8" required></label><label class="auth-field"><span>Confirm new password</span><input id="authConfirmPassword" type="password" autocomplete="new-password" minlength="8" required></label>',
        switch: '<span>Remembered it? <button type="button" data-auth-mode="login">Back to sign in</button></span>'
      }
    }[mode] || null;
    if (!config) return;
    $("#authEyebrow").textContent = config.eyebrow;
    $("#authTitle").textContent = config.title;
    $("#authSubtitle").textContent = config.subtitle;
    $("#authFields").innerHTML = config.fields;
    $("#authSubmit").innerHTML = `${config.submit} <span aria-hidden="true">↗</span>`;
    $("#authSwitch").innerHTML = config.switch;
    setAuthMessage("");
  }

  function updateHeaderAccount() {
    const accountButton = $("#accountButton");
    const signupButton = $("#signupButton");
    const mobileSignIn = $("#mobileSignInLink");
    const mobileSignUp = $("#mobileSignUpLink");
    const mobileDashboard = $("#mobileDashboardLink");
    if (state.currentUser) {
      accountButton.textContent = "My dashboard";
      accountButton.dataset.page = "dashboard";
      signupButton.classList.add("hidden");
      mobileSignIn.classList.add("hidden");
      mobileSignUp.classList.add("hidden");
      mobileDashboard.classList.remove("hidden");
    } else {
      accountButton.textContent = "Sign in";
      accountButton.dataset.page = "login";
      signupButton.classList.remove("hidden");
      mobileSignIn.classList.remove("hidden");
      mobileSignUp.classList.remove("hidden");
      mobileDashboard.classList.add("hidden");
    }
    renderMarkets();
  }

  function setPage(page, updateHistory = true) {
    const knownPages = ["home", "login", "signup", "forgot", "dashboard"];
    if (!knownPages.includes(page)) page = "home";
    if (page === "dashboard" && !state.currentUser) page = "login";
    $("#publicPage").classList.toggle("hidden", page !== "home");
    $("#authPage").classList.toggle("hidden", !["login", "signup", "forgot"].includes(page));
    $("#dashboardPage").classList.toggle("hidden", page !== "dashboard");
    if (page === "login" || page === "signup" || page === "forgot") renderAuth(page);
    if (page === "dashboard") renderDashboard();
    if (updateHistory) {
      const url = page === "home" ? window.location.pathname : `${window.location.pathname}?page=${page}`;
      window.history.pushState({ page }, "", url);
    }
    if (page !== "home") window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function restoreSession() {
    try {
      const email = localStorage.getItem(SESSION_KEY);
      if (!email) return;
      const user = readUsers().find((item) => item.email === email);
      if (!user) {
        localStorage.removeItem(SESSION_KEY);
        return;
      }
      state.currentUser = user;
      state.userData = readUserData(email);
      updateHeaderAccount();
    } catch (error) {
      console.error("Could not restore local demo session.", error);
      toast(error.message || "Your local demo session could not be restored.");
    }
  }

  function startSession(user) {
    state.currentUser = user;
    state.userData = readUserData(user.email);
    try {
      localStorage.setItem(SESSION_KEY, user.email);
    } catch (error) {
      console.error("Could not save local demo session.", error);
      throw new Error("The browser could not save your session. Check local storage is enabled.");
    }
    updateHeaderAccount();
    setPage("dashboard");
  }

  async function handleAuthSubmit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const email = $("#authEmail").value.trim().toLowerCase();
    const password = $("#authPassword").value;
    const confirmPassword = $("#authConfirmPassword");
    const button = $("#authSubmit");
    button.disabled = true;
    setAuthMessage("");
    try {
      const users = readUsers();
      if (state.authMode === "signup") {
        if (password !== confirmPassword.value) throw new Error("Those passwords do not match.");
        if (users.some((user) => user.email === email)) throw new Error("An account with this email already exists in this browser.");
        const credentials = await hashPassword(password);
        const name = $("#authName").value.trim();
        const user = { name, email, salt: credentials.salt, passwordHash: credentials.hash, createdAt: new Date().toISOString() };
        saveUsers([...users, user]);
        state.userData = defaultUserData();
        state.currentUser = user;
        saveUserData();
        startSession(user);
        toast("Your local demo workspace is ready.");
      } else if (state.authMode === "login") {
        const user = users.find((item) => item.email === email);
        if (!user) throw new Error("No local account was found for that email.");
        const credentials = await hashPassword(password, user.salt);
        if (credentials.hash !== user.passwordHash) throw new Error("That password doesn't match this local account.");
        startSession(user);
      } else {
        if (password !== confirmPassword.value) throw new Error("Those passwords do not match.");
        const index = users.findIndex((user) => user.email === email);
        if (index < 0) throw new Error("No local account was found for that email.");
        const credentials = await hashPassword(password);
        users[index] = { ...users[index], salt: credentials.salt, passwordHash: credentials.hash };
        saveUsers(users);
        setAuthMessage("Password updated for this browser. You can now sign in.");
        renderAuth("login");
        setAuthMessage("Password updated for this browser. You can now sign in.");
      }
    } catch (error) {
      setAuthMessage(error.message || "This action could not be completed.", true);
    } finally {
      button.disabled = false;
    }
  }

  function coinFor(id) {
    return state.coins.find((coin) => coin.id === id);
  }

  function assetCell(coin) {
    if (!coin) return '<span class="dashboard-asset"><span><b>Unavailable asset</b><small>Not in current live market feed</small></span></span>';
    return `<span class="dashboard-asset"><img src="${escapeHtml(coin.image)}" alt=""><span><b>${escapeHtml(coin.name)}</b><small>${escapeHtml(coin.symbol.toUpperCase())}</small></span></span>`;
  }

  function renderHoldings(limit, allowRemove = false) {
    const holdings = state.userData.holdings.slice(0, limit || undefined);
    if (!holdings.length) return '<p class="empty-state">No positions yet. Add a demo transaction to start tracking.</p>';
    const rows = holdings.map((holding) => {
      const coin = coinFor(holding.coinId);
      const value = coin ? formatPrice(Number(coin.current_price) * holding.quantity) : "—";
      return `<tr><td>${assetCell(coin)}</td><td>${number.format(holding.quantity)}</td><td>${formatPrice(Number(holding.averagePrice))}</td><td>${value}</td>${allowRemove ? `<td><button class="dashboard-remove" type="button" data-remove-holding="${escapeHtml(holding.coinId)}">Remove</button></td>` : ""}</tr>`;
    }).join("");
    return `<table class="dashboard-table"><thead><tr><th>ASSET</th><th>UNITS</th><th>AVG. ENTRY</th><th>VALUE</th>${allowRemove ? "<th></th>" : ""}</tr></thead><tbody>${rows}</tbody></table>`;
  }

  function renderActivity(limit) {
    const transactions = state.userData.transactions.slice().reverse().slice(0, limit || undefined);
    if (!transactions.length) return '<p class="empty-state">No transactions recorded. Add a demo buy or sell in Portfolio.</p>';
    const rows = transactions.map((transaction) => {
      const coin = coinFor(transaction.coinId);
      const type = transaction.type === "buy" ? "Buy" : "Sell";
      return `<tr><td>${new Date(transaction.at).toLocaleString()}</td><td><span class="${transaction.type === "buy" ? "positive" : "negative"}">${type}</span></td><td>${assetCell(coin)}</td><td>${number.format(transaction.quantity)}</td><td>${formatPrice(transaction.price)}</td><td>${formatPrice(transaction.price * transaction.quantity)}</td></tr>`;
    }).join("");
    return `<table class="dashboard-table"><thead><tr><th>DATE</th><th>TYPE</th><th>ASSET</th><th>QUANTITY</th><th>PRICE</th><th>TOTAL</th></tr></thead><tbody>${rows}</tbody></table>`;
  }

  function renderWatchlist(limit) {
    const ids = state.userData.watchlist.slice(0, limit || undefined);
    if (!ids.length) return '<p class="empty-state">Your watchlist is quiet. Save a coin using the star beside it in Markets.</p>';
    return ids.map((id) => {
      const coin = coinFor(id);
      if (!coin) return `<div class="watchlist-preview-item"><span><b>${escapeHtml(id)}</b><small>Waiting for this asset in live market data</small></span><button class="dashboard-remove" type="button" data-remove-favorite="${escapeHtml(id)}">Remove</button></div>`;
      return `<div class="watchlist-preview-item"><img src="${escapeHtml(coin.image)}" alt=""><span><b>${escapeHtml(coin.name)}</b><small>${escapeHtml(coin.symbol.toUpperCase())} · ${formatChange(Number(coin.price_change_percentage_24h))}</small></span><strong>${formatPrice(Number(coin.current_price))}</strong><button class="dashboard-remove" type="button" data-remove-favorite="${escapeHtml(id)}" aria-label="Remove ${escapeHtml(coin.name)} from watchlist">×</button></div>`;
    }).join("");
  }

  function renderAlerts() {
    const alerts = state.userData.alerts.slice().reverse();
    if (!alerts.length) return '<p class="empty-state">No alerts yet. Add a price target above.</p>';
    const rows = alerts.map((alert) => {
      const coin = coinFor(alert.coinId);
      const label = coin ? `${coin.name} (${coin.symbol.toUpperCase()})` : alert.coinId;
      return `<tr><td>${escapeHtml(label)}</td><td>${alert.condition === "above" ? "At or above" : "At or below"}</td><td>${formatPrice(alert.target)}</td><td>${alert.triggered ? '<span class="positive">Triggered</span>' : '<span>Active</span>'}</td><td><button class="dashboard-remove" type="button" data-remove-alert="${escapeHtml(alert.id)}">Remove</button></td></tr>`;
    }).join("");
    return `<table class="dashboard-table"><thead><tr><th>ASSET</th><th>CONDITION</th><th>TARGET</th><th>STATUS</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
  }

  function renderNotifications() {
    const notifications = state.userData.notifications.slice().reverse();
    if (!notifications.length) return '<p class="empty-state">You’re all caught up. Triggered alerts will show up here.</p>';
    return notifications.map((item) => `<div class="notification-item"><span>${escapeHtml(item.message)}</span><small>${new Date(item.at).toLocaleString()}</small></div>`).join("");
  }

  function populateDashboardCoins() {
    ["transactionCoin", "alertCoin"].forEach((id) => {
      const select = $(`#${id}`);
      if (!select) return;
      const previous = select.value;
      if (!state.coins.length) {
        select.innerHTML = '<option value="">Live coin data is unavailable</option>';
        return;
      }
      select.innerHTML = state.coins.map((coin) => `<option value="${escapeHtml(coin.id)}">${escapeHtml(coin.name)} (${escapeHtml(coin.symbol.toUpperCase())})</option>`).join("");
      if (state.coins.some((coin) => coin.id === previous)) select.value = previous;
      if (id === "transactionCoin") updateTransactionPrice();
    });
  }

  function updateTransactionPrice() {
    const select = $("#transactionCoin");
    const price = $("#transactionPrice");
    if (!select || !price) return;
    const coin = coinFor(select.value);
    price.placeholder = coin ? `Live: ${formatPrice(Number(coin.current_price))}` : "Use live price";
    if (!price.value && coin) price.value = Number(coin.current_price).toString();
  }

  function renderDashboard() {
    if (!state.currentUser || !state.userData) return;
    const name = state.currentUser.name || "Prionty Crypto member";
    $("#userDisplayName").textContent = name;
    $("#welcomeName").textContent = name.split(/\s+/)[0];
    $("#userAvatar").textContent = name.trim().charAt(0).toUpperCase() || "A";
    $("#profileName").value = name;
    $("#profileEmail").value = state.currentUser.email;
    const total = state.userData.holdings.reduce((sum, holding) => {
      const coin = coinFor(holding.coinId);
      return sum + (coin ? Number(coin.current_price) * holding.quantity : 0);
    }, 0);
    const pricesAvailable = state.userData.holdings.every((holding) => coinFor(holding.coinId));
    const totalLabel = pricesAvailable ? formatPrice(total) : "—";
    $("#portfolioValue").textContent = totalLabel;
    $("#portfolioTotal").textContent = totalLabel;
    $("#portfolioChange").textContent = pricesAvailable ? "Estimated using current CoinGecko prices" : "Some holdings are outside the current live feed";
    $("#assetCount").textContent = state.userData.holdings.length.toString();
    $("#overviewWatchCount").textContent = state.userData.watchlist.length.toString();
    $("#watchlistCount").textContent = state.userData.watchlist.length.toString();
    $("#alertCount").textContent = state.userData.alerts.filter((alert) => !alert.triggered).length.toString();
    $("#overviewHoldings").innerHTML = renderHoldings(4);
    $("#portfolioTable").innerHTML = renderHoldings(0, true);
    $("#overviewWatchlist").innerHTML = renderWatchlist(4);
    $("#watchlistTable").innerHTML = renderWatchlist(0);
    $("#overviewActivity").innerHTML = renderActivity(4);
    $("#activityTable").innerHTML = renderActivity(0);
    $("#alertsList").innerHTML = renderAlerts();
    $("#notificationsList").innerHTML = renderNotifications();
    populateDashboardCoins();
    $$(".dashboard-nav-item").forEach((item) => {
      const active = item.dataset.dashboardTab === state.dashboardTab;
      item.classList.toggle("active", active);
      item.setAttribute("aria-current", active ? "page" : "false");
    });
    $$(".dashboard-panel").forEach((panel) => panel.classList.toggle("hidden", panel.dataset.dashboardPanel !== state.dashboardTab));
  }

  function toggleFavorite(coinId) {
    if (!state.currentUser) {
      toast("Sign in to save coins to a personal watchlist.");
      setPage("login");
      return;
    }
    const watchlist = state.userData.watchlist;
    const index = watchlist.indexOf(coinId);
    if (index >= 0) watchlist.splice(index, 1);
    else watchlist.push(coinId);
    saveUserData();
    renderMarkets();
    renderDashboard();
    const coin = coinFor(coinId);
    toast(`${coin ? coin.name : "Asset"} ${index >= 0 ? "removed from" : "added to"} your watchlist.`);
  }

  function checkPriceAlerts() {
    if (!state.userData) return;
    let updated = false;
    state.userData.alerts.forEach((alert) => {
      if (alert.triggered) return;
      const coin = coinFor(alert.coinId);
      if (!coin) return;
      const price = Number(coin.current_price);
      const triggered = alert.condition === "above" ? price >= alert.target : price <= alert.target;
      if (triggered) {
        alert.triggered = true;
        updated = true;
        state.userData.notifications.push({
          message: `${coin.name} reached ${formatPrice(price)} — your ${alert.condition} ${formatPrice(alert.target)} alert was triggered.`,
          at: new Date().toISOString()
        });
      }
    });
    if (updated) {
      state.userData.notifications = state.userData.notifications.slice(-30);
      saveUserData();
      renderDashboard();
      const latest = state.userData.notifications[state.userData.notifications.length - 1];
      if ("Notification" in window && Notification.permission === "granted") new Notification("Prionty Crypto price alert", { body: latest.message });
      toast(latest.message);
    }
  }

  function setDashboardTab(tab) {
    if (!state.currentUser) {
      setPage("login");
      return;
    }
    state.dashboardTab = tab;
    renderDashboard();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function bindAccountFeatures() {
    $("#authForm").addEventListener("submit", handleAuthSubmit);
    document.addEventListener("click", (event) => {
      const authModeButton = event.target.closest("[data-auth-mode]");
      if (authModeButton) {
        event.preventDefault();
        renderAuth(authModeButton.dataset.authMode);
        return;
      }
      const dashboardLink = event.target.closest("[data-dashboard-tab-link]");
      if (dashboardLink) {
        event.preventDefault();
        setDashboardTab(dashboardLink.dataset.dashboardTabLink);
        return;
      }
      const pageLink = event.target.closest("[data-page]");
      if (pageLink) {
        const page = pageLink.dataset.page;
        if (pageLink.tagName === "A" && pageLink.getAttribute("href").startsWith("#") && page === "home") {
          setPage("home");
          return;
        }
        event.preventDefault();
        setPage(page);
      }
      const sectionLink = event.target.closest('a[href^="#"]');
      if (sectionLink && $("#publicPage").classList.contains("hidden")) setPage("home");
      const dashboardTab = event.target.closest("[data-dashboard-tab]");
      if (dashboardTab) setDashboardTab(dashboardTab.dataset.dashboardTab);
      const removeFavorite = event.target.closest("[data-remove-favorite]");
      if (removeFavorite) toggleFavorite(removeFavorite.dataset.removeFavorite);
      const removeAlert = event.target.closest("[data-remove-alert]");
      if (removeAlert) {
        state.userData.alerts = state.userData.alerts.filter((alert) => alert.id !== removeAlert.dataset.removeAlert);
        saveUserData();
        renderDashboard();
        toast("Price alert removed.");
      }
      const removeHolding = event.target.closest("[data-remove-holding]");
      if (removeHolding) {
        state.userData.holdings = state.userData.holdings.filter((holding) => holding.coinId !== removeHolding.dataset.removeHolding);
        saveUserData();
        renderDashboard();
        toast("Portfolio position removed.");
      }
    });

    $("#dashboardLogout").addEventListener("click", () => {
      try { localStorage.removeItem(SESSION_KEY); } catch (error) {
        console.error("Could not clear local demo session.", error);
        toast("Could not clear this browser's saved session.");
      }
      state.currentUser = null;
      state.userData = null;
      state.dashboardTab = "overview";
      updateHeaderAccount();
      setPage("home");
      toast("You have signed out of the local demo.");
    });

    $("#transactionCoin").addEventListener("change", updateTransactionPrice);
    $("#transactionType").addEventListener("change", () => {
      const isSell = $("#transactionType").value === "sell";
      $("#transactionQuantity").placeholder = isSell ? "Amount to sell" : "0.00";
    });
    $("#transactionForm").addEventListener("submit", (event) => {
      event.preventDefault();
      if (!event.currentTarget.reportValidity()) return;
      const coinId = $("#transactionCoin").value;
      const coin = coinFor(coinId);
      const quantity = Number($("#transactionQuantity").value);
      const price = Number($("#transactionPrice").value);
      const type = $("#transactionType").value;
      if (!coin || !Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(price) || price <= 0) {
        toast("Choose a live asset and enter a valid quantity and price.");
        return;
      }
      const index = state.userData.holdings.findIndex((holding) => holding.coinId === coinId);
      const holding = index >= 0 ? state.userData.holdings[index] : null;
      if (type === "sell" && (!holding || quantity > holding.quantity)) {
        toast("You can only sell up to the quantity in your demo portfolio.");
        return;
      }
      if (type === "buy") {
        if (holding) {
          const nextQuantity = holding.quantity + quantity;
          holding.averagePrice = ((holding.quantity * holding.averagePrice) + quantity * price) / nextQuantity;
          holding.quantity = nextQuantity;
        } else {
          state.userData.holdings.push({ coinId, quantity, averagePrice: price });
        }
      } else {
        holding.quantity -= quantity;
        if (holding.quantity <= 1e-10) state.userData.holdings.splice(index, 1);
      }
      state.userData.transactions.push({ id: `${Date.now()}-${Math.random().toString(16).slice(2)}`, type, coinId, quantity, price, at: new Date().toISOString() });
      saveUserData();
      renderDashboard();
      event.currentTarget.reset();
      updateTransactionPrice();
      toast(`${type === "buy" ? "Buy" : "Sell"} recorded in your local demo history.`);
    });

    $("#alertForm").addEventListener("submit", (event) => {
      event.preventDefault();
      if (!event.currentTarget.reportValidity()) return;
      const coinId = $("#alertCoin").value;
      const target = Number($("#alertTarget").value);
      if (!coinFor(coinId) || !Number.isFinite(target) || target <= 0) {
        toast("Choose a live asset and enter a positive target price.");
        return;
      }
      state.userData.alerts.push({
        id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
        coinId,
        target,
        condition: $("#alertCondition").value,
        triggered: false,
        createdAt: new Date().toISOString()
      });
      saveUserData();
      renderDashboard();
      event.currentTarget.reset();
      toast("Price alert added. It will be checked on the next market refresh.");
      checkPriceAlerts();
    });

    $("#notificationPermission").addEventListener("click", async () => {
      if (!("Notification" in window)) {
        toast("Browser notifications are not supported here. In-app alerts still work.");
        return;
      }
      try {
        const permission = await Notification.requestPermission();
        toast(permission === "granted" ? "Browser notifications enabled." : "Permission was not granted; alerts will appear in the dashboard.");
      } catch (error) {
        console.error("Could not request notification permission.", error);
        toast("Could not request browser notification permission.");
      }
    });
    $("#clearNotifications").addEventListener("click", () => {
      state.userData.notifications = [];
      saveUserData();
      renderDashboard();
      toast("Notifications cleared.");
    });

    $("#profileForm").addEventListener("submit", (event) => {
      event.preventDefault();
      if (!event.currentTarget.reportValidity()) return;
      const name = $("#profileName").value.trim();
      if (!name) return toast("Enter a display name.");
      try {
        const users = readUsers();
        const user = users.find((item) => item.email === state.currentUser.email);
        if (!user) throw new Error("This local account could not be found.");
        user.name = name;
        saveUsers(users);
        state.currentUser = user;
        updateHeaderAccount();
        renderDashboard();
        toast("Profile saved in this browser.");
      } catch (error) {
        toast(error.message || "Profile could not be saved.");
      }
    });

    $("#passwordForm").addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!event.currentTarget.reportValidity()) return;
      const button = event.currentTarget.querySelector("button");
      button.disabled = true;
      try {
        const users = readUsers();
        const index = users.findIndex((item) => item.email === state.currentUser.email);
        if (index < 0) throw new Error("This local account could not be found.");
        const current = await hashPassword($("#currentPassword").value, users[index].salt);
        if (current.hash !== users[index].passwordHash) throw new Error("Current password does not match.");
        const updated = await hashPassword($("#newPassword").value);
        users[index] = { ...users[index], salt: updated.salt, passwordHash: updated.hash };
        saveUsers(users);
        state.currentUser = users[index];
        event.currentTarget.reset();
        toast("Local demo password updated.");
      } catch (error) {
        toast(error.message || "Password could not be updated.");
      } finally {
        button.disabled = false;
      }
    });

    window.addEventListener("popstate", () => {
      const page = new URLSearchParams(window.location.search).get("page") || "home";
      setPage(page, false);
    });
  }

  function setTableError(message) {
    elements.body.innerHTML = `<tr><td colspan="6"><div class="table-message error-message">${escapeHtml(message)} <button type="button" id="retryMarket">Try again</button></div></td></tr>`;
    $("#retryMarket").addEventListener("click", loadMarkets);
  }

  async function loadMarkets() {
    if (state.marketRequest) state.marketRequest.abort();
    const controller = new AbortController();
    state.marketRequest = controller;
    elements.refresh.classList.add("is-loading");
    elements.body.innerHTML = '<tr><td colspan="6"><div class="table-message"><span class="loader"></span>Loading real-time market data…</div></td></tr>';
    setStatus("Connecting to CoinGecko…");
    try {
      const coins = await fetchJson(MARKET_URL, controller.signal);
      if (!Array.isArray(coins) || coins.length === 0) throw new Error("CoinGecko returned no market data. Please try again.");
      state.coins = coins;
      renderMarkets();
      renderRibbon();
      populateConverter();
      setStatus(`Live data · Updated ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`, "connected");
      if (!state.coins.some((coin) => coin.id === state.selectedCoinId)) state.selectedCoinId = state.coins[0].id;
      renderMarkets();
      loadChart(state.selectedCoinId);
      if (state.currentUser) {
        renderDashboard();
        checkPriceAlerts();
      }
    } catch (error) {
      if (error.name === "AbortError") return;
      setStatus("Live data unavailable", "error");
      setTableError(error.message || "Could not load market data.");
      elements.ribbon.innerHTML = '<span class="ribbon-skeleton">Live market data is temporarily unavailable.</span>';
      elements.conversionNote.textContent = "A live quote is not available right now.";
      elements.result.textContent = "—";
    } finally {
      if (state.marketRequest === controller) state.marketRequest = null;
      elements.refresh.classList.remove("is-loading");
    }
  }

  function chartUrl(days) {
    return `${API_BASE}/coins/${encodeURIComponent(state.selectedCoinId)}/market_chart?vs_currency=usd&days=${days}`;
  }

  async function loadChart(coinId) {
    state.selectedCoinId = coinId;
    renderMarkets();
    if (state.chartRequest) state.chartRequest.abort();
    state.chartPrices = null;
    const controller = new AbortController();
    state.chartRequest = controller;
    try {
      const chart = await fetchJson(chartUrl(state.chartRange), controller.signal);
      if (state.selectedCoinId !== coinId) return;
      state.chartPrices = chart.prices;
      drawPriceChart(chart.prices);
    } catch (error) {
      if (error.name === "AbortError") return;
      drawChartError(error.message || "Chart data could not be loaded.");
    } finally {
      if (state.chartRequest === controller) state.chartRequest = null;
    }
  }

  function drawChartError(message) {
    const canvas = $("#priceChart");
    if (!canvas) return;
    $("#chartPanel").dataset.hasData = "false";
    const context = canvas.getContext("2d");
    const bounds = canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, bounds.width * ratio);
    canvas.height = Math.max(1, bounds.height * ratio);
    context.scale(ratio, ratio);
    context.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--muted").trim() || "#8d9695";
    context.font = "12px DM Sans, sans-serif";
    context.textAlign = "center";
    context.fillText(message, bounds.width / 2, bounds.height / 2);
  }

  function drawPriceChart(prices) {
    const canvas = $("#priceChart");
    if (!canvas || !Array.isArray(prices) || prices.length < 2) {
      if (canvas) drawChartError("Chart data is not available for this asset.");
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const context = canvas.getContext("2d");
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const values = prices.map((point) => Number(point[1])).filter(Number.isFinite);
    if (values.length < 2) return drawChartError("Chart data is not available for this asset.");
    const padding = { top: 16, right: 7, bottom: 15, left: 7 };
    const plotWidth = width - padding.left - padding.right;
    const plotHeight = height - padding.top - padding.bottom;
    const min = Math.min(...values);
    const max = Math.max(...values);
    const spread = max - min || Math.max(max * .01, 1);
    const low = min - spread * .12;
    const high = max + spread * .12;
    const coordinates = values.map((value, index) => ({
      x: padding.left + index / (values.length - 1) * plotWidth,
      y: padding.top + (1 - (value - low) / (high - low)) * plotHeight
    }));
    const styles = getComputedStyle(document.documentElement);
    const lineColor = styles.getPropertyValue("--lime").trim() || "#A78BFA";
    const gridColor = styles.getPropertyValue("--line").trim() || "#252b2e";
    context.clearRect(0, 0, width, height);
    context.strokeStyle = gridColor;
    context.lineWidth = 1;
    for (let index = 0; index < 4; index += 1) {
      const y = padding.top + (plotHeight / 3) * index;
      context.beginPath();
      context.moveTo(padding.left, y);
      context.lineTo(width - padding.right, y);
      context.stroke();
    }
    const gradient = context.createLinearGradient(0, padding.top, 0, height - padding.bottom);
    gradient.addColorStop(0, "rgba(167, 139, 250, .2)");
    gradient.addColorStop(1, "rgba(139, 92, 246, 0)");
    context.beginPath();
    coordinates.forEach((point, index) => index ? context.lineTo(point.x, point.y) : context.moveTo(point.x, point.y));
    context.lineTo(coordinates[coordinates.length - 1].x, height - padding.bottom);
    context.lineTo(coordinates[0].x, height - padding.bottom);
    context.closePath();
    context.fillStyle = gradient;
    context.fill();
    context.beginPath();
    coordinates.forEach((point, index) => index ? context.lineTo(point.x, point.y) : context.moveTo(point.x, point.y));
    context.strokeStyle = lineColor;
    context.lineWidth = 2;
    context.lineJoin = "round";
    context.lineCap = "round";
    context.stroke();
    const panel = $("#chartPanel");
    panel.dataset.hasData = "true";
    const coin = state.coins.find((item) => item.id === state.selectedCoinId);
    if (coin) $("#chartCoinName").innerHTML = `${escapeHtml(coin.name)} <span>(${escapeHtml(coin.symbol.toUpperCase())})</span>`;
  }

  function selectCoin(coinId) {
    if (!state.coins.some((coin) => coin.id === coinId)) return;
    loadChart(coinId);
    const panel = $("#chartPanel");
    if (panel && window.matchMedia("(max-width: 760px)").matches) panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function bindChartPanel() {
    const panel = document.createElement("section");
    panel.className = "chart-panel";
    panel.id = "chartPanel";
    panel.setAttribute("aria-label", "Interactive cryptocurrency price chart");
    panel.innerHTML = `<div class="chart-panel-heading"><div><span class="chart-panel-eyebrow">PRICE PERFORMANCE</span><h3 id="chartCoinName">Bitcoin <span>(BTC)</span></h3></div><div class="chart-range" role="group" aria-label="Chart time range"><button type="button" data-days="1">1D</button><button type="button" data-days="7" class="active" aria-pressed="true">1W</button><button type="button" data-days="30" aria-pressed="false">1M</button><button type="button" data-days="90" aria-pressed="false">3M</button></div></div><div class="chart-canvas-wrap"><canvas id="priceChart" role="img" aria-label="Selected cryptocurrency price history"></canvas></div><div class="chart-legend"><span><i></i> Price history · USD</span><span>Source: CoinGecko</span></div>`;
    const marketMain = $(".market-main");
    marketMain.append(panel);
    $$(".chart-range button", panel).forEach((button) => {
      button.addEventListener("click", () => {
        state.chartRange = Number(button.dataset.days);
        $$(".chart-range button", panel).forEach((item) => {
          const active = item === button;
          item.classList.toggle("active", active);
          item.setAttribute("aria-pressed", String(active));
        });
        loadChart(state.selectedCoinId);
      });
    });
    new ResizeObserver(() => {
      if (state.chartPrices) drawPriceChart(state.chartPrices);
    }).observe(panel);
  }

  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    const isLight = theme === "light";
    elements.theme.setAttribute("aria-label", `Switch to ${isLight ? "dark" : "light"} mode`);
    elements.theme.setAttribute("title", `Switch to ${isLight ? "dark" : "light"} mode`);
    elements.theme.innerHTML = isLight
      ? '<svg class="theme-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.2 15.3A8.3 8.3 0 0 1 8.7 3.8 8.4 8.4 0 1 0 20.2 15.3Z"></path></svg>'
      : '<svg class="theme-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"></path></svg>';
    if (state.chartPrices) drawPriceChart(state.chartPrices);
  }

  function bindInteractions() {
    elements.refresh.addEventListener("click", loadMarkets);
    elements.search.addEventListener("input", () => {
      state.search = elements.search.value;
      renderMarkets();
    });
    elements.tabs.forEach((tab) => tab.addEventListener("click", () => {
      state.filter = tab.dataset.filter;
      elements.tabs.forEach((item) => {
        const active = item === tab;
        item.classList.toggle("active", active);
        item.setAttribute("aria-selected", String(active));
      });
      renderMarkets();
    }));
    elements.amount.addEventListener("input", updateConversion);
    elements.from.addEventListener("change", updateConversion);
    elements.to.addEventListener("change", updateConversion);
    $("#swapAssets").addEventListener("click", () => {
      const currentFrom = elements.from.value;
      elements.from.value = elements.to.value;
      elements.to.value = currentFrom;
      updateConversion();
    });
    elements.theme.addEventListener("click", () => {
      const nextTheme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      try { localStorage.setItem("prionty-crypto-theme", nextTheme); } catch (error) { console.warn("Could not save theme preference.", error); }
      applyTheme(nextTheme);
    });
    elements.menu.addEventListener("click", () => {
      const open = elements.menu.getAttribute("aria-expanded") !== "true";
      elements.menu.setAttribute("aria-expanded", String(open));
      elements.menu.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");
      elements.nav.classList.toggle("is-open", open);
    });
    $$("#primaryNav a").forEach((link) => link.addEventListener("click", () => {
      elements.nav.classList.remove("is-open");
      elements.menu.setAttribute("aria-expanded", "false");
      elements.menu.setAttribute("aria-label", "Open navigation");
    }));
    document.addEventListener("keydown", (event) => {
      if (event.key === "/" && !["INPUT", "TEXTAREA"].includes(document.activeElement.tagName)) {
        event.preventDefault();
        elements.search.focus();
      }
      if (event.key === "Escape") {
        elements.nav.classList.remove("is-open");
        elements.menu.setAttribute("aria-expanded", "false");
      }
    });
    window.addEventListener("resize", () => {
      if (state.chartPrices) drawPriceChart(state.chartPrices);
    }, { passive: true });
  }

  function init() {
    $("#currentYear").textContent = new Date().getFullYear();
    bindChartPanel();
    bindAccountFeatures();
    bindInteractions();
    restoreSession();
    const initialPage = new URLSearchParams(window.location.search).get("page") || (state.currentUser ? "dashboard" : "home");
    setPage(initialPage, false);
    let savedTheme = "dark";
    try { savedTheme = localStorage.getItem("prionty-crypto-theme") || "dark"; } catch (error) { console.warn("Could not read saved theme preference.", error); }
    applyTheme(savedTheme === "light" ? "light" : "dark");
    loadMarkets();
    window.setInterval(loadMarkets, 60_000);
  }

  init();
})();
