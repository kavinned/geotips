const STORAGE_KEYS = {
    learned: "geotip.learnedTips",
    streak: "geotip.streak",
};

const DIFFICULTY_ORDER = ["beginner", "intermediate", "advanced"];
const VIEW_IDS = ["home", "browse", "quiz", "learned"];

const state = {
    tips: [],
    learned: new Set(),
    streak: { count: 0, lastDate: null },
    view: "home",
    modalTip: null,
    filters: {
        query: "",
        country: "all",
        category: "all",
        difficulty: "all",
    },
    browse: {
        displayedTips: [],
    },
    quiz: null,
};

const elements = {};

document.addEventListener("DOMContentLoaded", init);

async function init() {
    cacheElements();
    bindEvents();
    hydrateState();

    try {
        state.tips = await loadTips();
    } catch {
        state.tips = [];
        showToast("Could not load tips.json yet.");
    }

    renderAll();
}

function cacheElements() {
    const ids = [
        "daily-tip-slot",
        "stats-bar",
        "learned-badge",
        "learned-empty",
        "learned-list",
        "browse-meta",
        "browse-list",
        "search-input",
        "country-filter",
        "category-filter",
        "difficulty-filter",
        "quiz-slot",
        "start-quiz-btn",
        "tip-modal",
        "modal-body",
        "toast",
    ];

    for (const id of ids) {
        elements[id] = document.getElementById(id);
    }

    elements.searchInput = elements["search-input"];
    elements.countryFilter = elements["country-filter"];
    elements.categoryFilter = elements["category-filter"];
    elements.difficultyFilter = elements["difficulty-filter"];
    elements.quizSlot = elements["quiz-slot"];
    elements.startQuizBtn = elements["start-quiz-btn"];
    elements.tipModal = elements["tip-modal"];
    elements.modalBody = elements["modal-body"];
    elements.toast = elements["toast"];
    elements.navButtons = Array.from(document.querySelectorAll(".nav-btn"));
    elements.views = Array.from(document.querySelectorAll(".view"));
}

function bindEvents() {
    elements.navButtons.forEach((button) => {
        button.addEventListener("click", () => setView(button.dataset.view));
    });

    elements.searchInput?.addEventListener("input", (event) => {
        state.filters.query = event.target.value.trim().toLowerCase();
        renderBrowse();
    });

    elements.countryFilter?.addEventListener("change", (event) => {
        state.filters.country = event.target.value;
        renderBrowse();
    });

    elements.categoryFilter?.addEventListener("change", (event) => {
        state.filters.category = event.target.value;
        renderBrowse();
    });

    elements.difficultyFilter?.addEventListener("change", (event) => {
        state.filters.difficulty = event.target.value;
        renderBrowse();
    });

    elements.startQuizBtn?.addEventListener("click", startQuiz);

    elements.tipModal?.addEventListener("click", (event) => {
        if (event.target?.dataset?.closeModal === "true") {
            closeModal();
        }
    });

    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
            closeModal();
        }
    });
}

function hydrateState() {
    state.learned = new Set(
        parseJSON(localStorage.getItem(STORAGE_KEYS.learned), []),
    );
    state.streak = parseJSON(localStorage.getItem(STORAGE_KEYS.streak), {
        count: 0,
        lastDate: null,
    });
}

async function loadTips() {
    const response = await fetch("tips.json", { cache: "no-store" });

    if (!response.ok) {
        throw new Error(`tips.json request failed with ${response.status}`);
    }

    const data = await response.json();
    return Array.isArray(data) ? data : [];
}

function renderAll() {
    renderNav();
    renderViewVisibility();
    renderHome();
    renderLearned();
    renderBrowseFilters();
    renderBrowse();
    renderQuiz();
}

function renderNav() {
    const badge = elements["learned-badge"];
    if (badge) {
        badge.textContent = String(state.learned.size);
    }

    elements.navButtons.forEach((button) => {
        button.classList.toggle(
            "is-active",
            button.dataset.view === state.view,
        );
    });
}

function renderViewVisibility() {
    elements.views.forEach((view) => {
        view.classList.toggle("is-active", view.dataset.view === state.view);
    });
}

function renderHome() {
    const tip = getTodayTip();
    const slot = elements["daily-tip-slot"];
    const stats = elements["stats-bar"];

    if (!slot || !stats) {
        return;
    }

    if (!tip) {
        slot.innerHTML = `
      <div class="empty-state">
        <strong>No tips loaded yet.</strong>
        <p class="helper-text">Run the scraper to generate tips.json, then reload the page.</p>
      </div>
    `;
    } else {
        slot.innerHTML = renderTipCard(tip, { daily: true });
        bindCardActions(slot);
    }

    stats.innerHTML = `
    <div class="stat">
      <span>Learned</span>
      <strong class="stat-value">${state.learned.size}</strong>
    </div>
    <div class="stat">
      <span>Streak</span>
      <strong class="stat-value">${state.streak.count}</strong>
    </div>
    <div class="stat">
      <span>Total tips</span>
      <strong class="stat-value">${state.tips.length}</strong>
    </div>
  `;
}

function renderLearned() {
    const list = elements["learned-list"];
    const empty = elements["learned-empty"];

    if (!list || !empty) {
        return;
    }

    const tips = getLearnedTips();

    empty.hidden = tips.length > 0;
    empty.innerHTML = tips.length
        ? ""
        : `<div class="empty-state">Mark tips as learned to build this list.</div>`;
    list.innerHTML = tips
        .map((tip) => renderMiniCard(tip, { showLearned: true }))
        .join("");
    bindCardActions(list);
}

function renderBrowseFilters() {
    fillSelect(
        elements.countryFilter,
        [
            "all",
            ...uniqueValues(state.tips.map((tip) => tip.country_name)).sort(
                (a, b) => a.localeCompare(b),
            ),
        ],
        "All countries",
    );
    fillSelect(
        elements.categoryFilter,
        [
            "all",
            ...uniqueValues(state.tips.map((tip) => tip.category)).sort(
                (a, b) => a.localeCompare(b),
            ),
        ],
        "All categories",
    );
    fillSelect(
        elements.difficultyFilter,
        [
            "all",
            ...uniqueValues(
                state.tips.map((tip) => normalizeDifficulty(tip.difficulty)),
            ).sort(
                (a, b) =>
                    DIFFICULTY_ORDER.indexOf(a) - DIFFICULTY_ORDER.indexOf(b),
            ),
        ],
        "All difficulties",
    );
}

function renderBrowse() {
    const list = elements["browse-list"];
    const meta = elements["browse-meta"];

    if (!list || !meta) {
        return;
    }

    const filtered = state.tips.filter((tip) => {
        const haystack = [
            tip.title,
            tip.body,
            tip.country_name,
            tip.category,
            normalizeDifficulty(tip.difficulty),
        ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();

        return (
            (!state.filters.query || haystack.includes(state.filters.query)) &&
            (state.filters.country === "all" ||
                tip.country_name === state.filters.country) &&
            (state.filters.category === "all" ||
                tip.category === state.filters.category) &&
            (state.filters.difficulty === "all" ||
                normalizeDifficulty(tip.difficulty) ===
                    state.filters.difficulty)
        );
    });

    // select 20 random tips from filtered set
    const displayCount = Math.min(21, filtered.length);
    state.browse.displayedTips = pickRandomMultiple(filtered, displayCount);

    const refreshBtn = `<button class="secondary-btn" id="refresh-browse-btn" type="button">Refresh tips</button>`;
    meta.innerHTML = `<div style="display: flex; justify-content: space-between; align-items: center;"><span>${filtered.length} total matching tips</span>${refreshBtn}</div>`;

    list.innerHTML = state.browse.displayedTips
        .map((tip) =>
            renderMiniCard(tip, { showLearned: true, showMarkButton: true }),
        )
        .join("");

    bindCardActions(list);

    document
        .getElementById("refresh-browse-btn")
        ?.addEventListener("click", () => {
            renderBrowse();
        });
}

function renderQuiz() {
    const slot = elements.quizSlot;

    if (!slot) {
        return;
    }

    if (!state.quiz) {
        const availability = getQuizAvailability();

        if (!availability.canRun) {
            slot.innerHTML = `<div class="empty-state">Need at least 4 identifying tips with images across 4 countries to start the quiz.</div>`;
            return;
        }

        slot.innerHTML = `
            <div class="quiz-summary">
                <p class="helper-text">10 questions, image-based.</p>
                <p class="helper-text">Each question shows an identifying tip image with 4 country choices.</p>
            </div>
        `;
        return;
    }

    const question = state.quiz.questions[state.quiz.index];

    if (!question) {
        slot.innerHTML = `
      <div class="quiz-summary">
        <h3>Quiz complete</h3>
        <p class="helper-text">${state.quiz.score} / ${state.quiz.questions.length} correct.</p>
        <div class="quiz-actions">
          <button class="primary-btn" type="button" id="restart-quiz-btn">Restart quiz</button>
        </div>
      </div>
    `;

        document
            .getElementById("restart-quiz-btn")
            ?.addEventListener("click", startQuiz);
        return;
    }

    const hasAnswered = Boolean(question.revealed);
    const correctLabel = question.options[question.answerIndex]?.label || "";
    const resultLabel = hasAnswered
        ? question.isCorrect
            ? "Correct"
            : "Answer"
        : "";
    const resultValue = hasAnswered && !question.isCorrect ? correctLabel : "";

    slot.innerHTML = `
        <div class="quiz-card">
            <div class="quiz-meta">Question ${state.quiz.index + 1} of ${state.quiz.questions.length} · Score ${state.quiz.score}</div>
            <h3>${escapeHtml(question.prompt)}</h3>
            ${question.hint ? `<p class="helper-text">${escapeHtml(question.hint)}</p>` : ""}
            ${
                question.imageUrl
                    ? `
                <div class="image-frame quiz-image-frame">
                    <span class="image-loading">loading...</span>
                    <img class="quiz-image" src="${escapeHtml(question.imageUrl)}" alt="${escapeHtml(question.imageAlt || "Quiz image")}" onload="this.classList.add('loaded'); this.previousElementSibling?.classList.add('is-hidden');" />
                </div>
            `
                    : ""
            }
            <div class="question-options">
                ${question.options
                    .map((option, index) => {
                        const isCorrect = index === question.answerIndex;
                        const isSelected = index === question.selectedIndex;
                        const stateClass = hasAnswered
                            ? isCorrect
                                ? "is-correct"
                                : isSelected
                                  ? "is-wrong"
                                  : ""
                            : "";
                        const disabled = hasAnswered ? "disabled" : "";
                        return `<button class="question-option ${stateClass}" type="button" data-option-index="${index}" ${disabled}>${escapeHtml(option.label)}</button>`;
                    })
                    .join("")}
            </div>
            ${
                {
                    true: `
                <div class="quiz-actions">
                    <span class="quiz-result ${question.isCorrect ? "is-correct" : "is-wrong"}">
                        <span class="quiz-result-label">${escapeHtml(resultLabel)}</span>
                        ${resultValue ? `<span class="quiz-result-value">${escapeHtml(resultValue)}</span>` : ""}
                    </span>
                    <button class="primary-btn" type="button" id="next-question-btn">${state.quiz.index + 1 === state.quiz.questions.length ? "Finish" : "Next question"}</button>
                </div>
                `,
                    false: "",
                }[String(hasAnswered)]
            }
        </div>
    `;

    if (!hasAnswered) {
        slot.querySelectorAll("[data-option-index]").forEach((button) => {
            button.addEventListener("click", () =>
                answerQuestion(Number(button.dataset.optionIndex)),
            );
        });
    }

    if (hasAnswered) {
        document
            .getElementById("next-question-btn")
            ?.addEventListener("click", () => {
                state.quiz.index += 1;
                renderQuiz();
            });
    }

    prefetchNextQuizImage();
}

function setView(view) {
    if (!VIEW_IDS.includes(view)) {
        return;
    }

    state.view = view;
    renderNav();
    renderViewVisibility();
}

function renderTipCard(tip, options = {}) {
    const learned = state.learned.has(tip.id);
    const buttonLabel = learned
        ? "Learned ✓"
        : options.daily
          ? "Mark as Learned"
          : "Save to Learned";
    const buttonClass = learned ? "primary-btn is-saved" : "primary-btn";

    // avoid repeating the title at the start of the body (common in scraped data)
    const bodyText = String(tip.body || "");
    const titleText = String(tip.title || "").trim();
    const cleanedBody = removeDuplicateTitleFromBody(titleText, bodyText);

    return `
        <article class="tip-card" data-tip-id="${escapeHtml(tip.id)}">
        <div class="tip-meta">${renderTipMeta(tip)}</div>
            <div class="tip-body">${renderPlainText(tip.title + " " + cleanedBody)}</div>
    ${tip.image_url ? `<img class="tip-image" src="${escapeHtml(tip.image_url)}" alt="${escapeHtml(tip.title)}" />` : ""}
    <div class="tip-actions">
        <button class="${buttonClass}" type="button" data-action="learn" data-tip-id="${escapeHtml(tip.id)}" ${learned ? "disabled" : ""}>${escapeHtml(buttonLabel)}</button>
        <button class="secondary-btn" type="button" data-action="view" data-tip-id="${escapeHtml(tip.id)}">Open tip</button>
        <a class="secondary-btn" href="${escapeHtml(tip.source_url)}" target="_blank" rel="noreferrer">Source</a>
      </div>
    </article>
  `;
}

function renderMiniCard(tip, options = {}) {
    const learned = state.learned.has(tip.id);
    return `
        <article class="mini-card" data-tip-id="${escapeHtml(tip.id)}">
            <div class="tip-meta">${renderTipMeta(tip)}</div>
                        <div class="tip-body tip-body--compact">${renderPlainText(excerpt(tip.body, 220))}</div>
      <div class="chip-row">
        <span class="chip">${escapeHtml(tip.category)}</span>
        <span class="chip difficulty-chip difficulty-${normalizeDifficulty(tip.difficulty)}">${escapeHtml(normalizeDifficulty(tip.difficulty))}</span>
        ${learned ? '<span class="chip is-learned">Learned</span>' : ""}
      </div>
      <div class="tip-actions">
        <button class="secondary-btn" type="button" data-action="view" data-tip-id="${escapeHtml(tip.id)}">Open tip</button>
        ${learned ? "" : `<button class="primary-btn" type="button" data-action="learn" data-tip-id="${escapeHtml(tip.id)}">Mark as Learned</button>`}
      </div>
    </article>
  `;
}

function bindCardActions(container) {
    if (!container) {
        return;
    }

    container.querySelectorAll('[data-action="learn"]').forEach((button) => {
        button.addEventListener("click", () =>
            markLearned(button.dataset.tipId),
        );
    });

    container.querySelectorAll('[data-action="view"]').forEach((button) => {
        button.addEventListener("click", () => openModal(button.dataset.tipId));
    });
}

function markLearned(tipId) {
    if (!tipId || state.learned.has(tipId)) {
        return;
    }

    state.learned.add(tipId);
    localStorage.setItem(
        STORAGE_KEYS.learned,
        JSON.stringify(Array.from(state.learned)),
    );

    const tip = getTipById(tipId);
    if (tip && isTodayTip(tip)) {
        updateStreak();
    }

    renderAll();
    // if modal is open, refresh it
    if (state.modalTip && state.modalTip.id === tipId) {
        openModal(tipId);
    }
    showToast("Added to Learned Tips");
}

function updateStreak() {
    const today = localDateString();
    const yesterday = localDateString(offsetDate(new Date(), -1));

    if (state.streak.lastDate === today) {
        return;
    }

    if (state.streak.lastDate === yesterday) {
        state.streak.count = Number(state.streak.count || 0) + 1;
    } else {
        state.streak.count = 1;
    }

    state.streak.lastDate = today;
    localStorage.setItem(STORAGE_KEYS.streak, JSON.stringify(state.streak));
}

function openModal(tipId) {
    const tip = getTipById(tipId);
    if (!tip) {
        return;
    }

    state.modalTip = tip;
    const titleText = String(tip.title || "").trim();
    const bodyText = String(tip.body || "");
    const cleanedBody = removeDuplicateTitleFromBody(titleText, bodyText);
    const fullContent = titleText + " " + cleanedBody;

    elements.modalBody.innerHTML = `
    <div class="modal-hero">
      <div class="tip-meta">${renderTipMeta(tip)}</div>
            ${
                tip.image_url
                    ? `
                <div class="image-frame modal-image-frame">
                    <span class="image-loading">loading...</span>
                    <img class="modal-image" src="${escapeHtml(tip.image_url)}" alt="${escapeHtml(tip.title)}" onload="this.classList.add('loaded'); this.previousElementSibling?.classList.add('is-hidden'); this.closest('.modal-image-frame')?.classList.add('is-loaded');" />
                </div>
            `
                    : ""
            }
      <div class="tip-body">${renderPlainText(fullContent)}</div>
      <div class="tip-actions">
        <a class="chip" href="${escapeHtml(tip.source_url)}" target="_blank" rel="noreferrer">Open source</a>
        ${state.learned.has(tip.id) ? '<span class="chip is-learned">Already learned</span>' : `<button class="primary-btn" type="button" id="modal-learn-btn">Mark as Learned</button>`}
      </div>
    </div>
  `;

    elements.tipModal.classList.add("is-open");
    elements.tipModal.setAttribute("aria-hidden", "false");
    document
        .getElementById("modal-learn-btn")
        ?.addEventListener("click", () => markLearned(tip.id));
}

function closeModal() {
    if (!elements.tipModal) {
        return;
    }

    elements.tipModal.classList.remove("is-open");
    elements.tipModal.setAttribute("aria-hidden", "true");
    elements.modalBody.innerHTML = "";
    state.modalTip = null;
}

function startQuiz() {
    const questions = buildQuizQuestions();
    if (!questions.length) {
        showToast("Not enough identifying tips with images yet.");
        renderQuiz();
        return;
    }

    state.quiz = {
        questions,
        index: 0,
        score: 0,
        prefetchCache: new Set(),
    };
    renderQuiz();
}

function answerQuestion(selectedIndex) {
    if (!state.quiz) {
        return;
    }

    const question = state.quiz.questions[state.quiz.index];
    if (!question || question.revealed) {
        return;
    }
    const isCorrect = selectedIndex === question.answerIndex;

    if (isCorrect) {
        state.quiz.score += 1;
    }

    question.selectedIndex = selectedIndex;
    question.isCorrect = isCorrect;
    question.revealed = true;

    renderQuiz();
}

function buildQuizQuestions() {
    const availability = getQuizAvailability();

    if (!availability.canRun) {
        return [];
    }

    const questions = [];
    const pool = availability.tips;
    const countries = availability.countries;
    const selection = shuffle(pool).slice(0, Math.min(10, pool.length));

    for (const tip of selection) {
        const options = shuffle(
            [
                tip.country_name,
                ...shuffle(
                    countries.filter((country) => country !== tip.country_name),
                ).slice(0, 3),
            ].map((label) => ({ label })),
        );

        questions.push({
            type: "identify-country-image",
            prompt: "Which country matches this identifying tip?",
            hint: "Use the image clue to pick the right country.",
            imageUrl: tip.image_url,
            imageAlt: tip.title || "Identifying tip image",
            options,
            answerIndex: options.findIndex(
                (option) => option.label === tip.country_name,
            ),
        });
    }

    return questions;
}

function getQuizAvailability() {
    const tips = getIdentifyingTips();
    const countries = uniqueValues(tips.map((tip) => tip.country_name));
    return {
        tips,
        countries,
        canRun: tips.length >= 4 && countries.length >= 4,
    };
}

function getIdentifyingTips() {
    return getLearnedTips().filter((tip) => {
        const category = String(tip.category || "");
        return (
            /identifying/i.test(category) &&
            Boolean(tip.image_url) &&
            Boolean(tip.country_name)
        );
    });
}

function getTipById(tipId) {
    return state.tips.find((tip) => tip.id === tipId) || null;
}

function prefetchNextQuizImage() {
    if (!state.quiz) {
        return;
    }

    const next = state.quiz.questions[state.quiz.index + 1];
    if (!next?.imageUrl) {
        return;
    }

    if (!state.quiz.prefetchCache) {
        state.quiz.prefetchCache = new Set();
    }

    if (state.quiz.prefetchCache.has(next.imageUrl)) {
        return;
    }

    const image = new Image();
    image.src = next.imageUrl;
    state.quiz.prefetchCache.add(next.imageUrl);
}

function removeDuplicateTitleFromBody(title, body) {
    if (!title || !body) return body || "";
    const t = title.trim();
    const b = body.trim();
    // if body starts with title (case-insensitive) remove that prefix
    if (b.toLowerCase().startsWith(t.toLowerCase())) {
        const trimmed = b.slice(t.length).trimStart();
        // strip a leading punctuation or dash
        return trimmed.replace(/^[:\-–—\s]+/, "");
    }
    return body;
}

function getTodayTip() {
    if (!state.tips.length) {
        return null;
    }

    const date = new Date();
    // Create a unique numeric seed for today (e.g., 20260514)
    let seed =
        date.getFullYear() * 10000 +
        (date.getMonth() + 1) * 100 +
        date.getDate();

    // Mulberry32 PRNG for a well-distributed random number
    seed = (seed + 1831565813) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    const random = ((t ^ (t >>> 14)) >>> 0) / 4294967296;

    const index = Math.floor(random * state.tips.length);
    return state.tips[index];
}

function isTodayTip(tip) {
    const today = getTodayTip();
    return Boolean(today && tip && today.id === tip.id);
}

function getLearnedTips() {
    return state.tips.filter((tip) => state.learned.has(tip.id));
}

function renderTipMeta(tip) {
    const flag = tip.country_flag ? escapeHtml(tip.country_flag) + " " : "";
    const country = escapeHtml(tip.country_name || "");

    return `<span class="meta-country">${flag}${country}</span>`;
}

function fillSelect(select, values, placeholder) {
    if (!select) {
        return;
    }

    const current = select.value || "all";
    select.innerHTML = values
        .map((value) => {
            if (value === "all") {
                return `<option value="all">${escapeHtml(placeholder)}</option>`;
            }

            return `<option value="${escapeHtml(value)}">${escapeHtml(value)}</option>`;
        })
        .join("");

    if ([...select.options].some((option) => option.value === current)) {
        select.value = current;
    } else {
        select.value = "all";
    }
}

function parseJSON(value, fallback) {
    if (!value) {
        return fallback;
    }

    try {
        return JSON.parse(value);
    } catch {
        return fallback;
    }
}

function uniqueValues(values) {
    return Array.from(new Set(values.filter(Boolean)));
}

function normalizeDifficulty(value) {
    const normalized = String(value || "intermediate").toLowerCase();
    return DIFFICULTY_ORDER.includes(normalized) ? normalized : "intermediate";
}

function excerpt(value, length) {
    const text = String(value || "")
        .replace(/\s+/g, " ")
        .trim();
    return text.length <= length
        ? text
        : `${text.slice(0, length - 1).trimEnd()}…`;
}

function shuffle(items) {
    const array = [...items];
    for (let index = array.length - 1; index > 0; index -= 1) {
        const swapIndex = Math.floor(Math.random() * (index + 1));
        [array[index], array[swapIndex]] = [array[swapIndex], array[index]];
    }
    return array;
}

function pickRandom(items) {
    return items[Math.floor(Math.random() * items.length)];
}

function pickRandomMultiple(items, count) {
    const shuffled = shuffle([...items]);
    return shuffled.slice(0, count);
}

function localDateString(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

function offsetDate(date, delta) {
    const copy = new Date(date);
    copy.setDate(copy.getDate() + delta);
    return copy;
}

function getDayOfYear(date) {
    const start = new Date(date.getFullYear(), 0, 0);
    const diff =
        date -
        start +
        (start.getTimezoneOffset() - date.getTimezoneOffset()) * 60000;
    return Math.floor(diff / 86400000);
}

function showToast(message) {
    if (!elements.toast) {
        return;
    }

    elements.toast.textContent = message;
    elements.toast.classList.add("is-visible");
    window.clearTimeout(showToast.timeout);
    showToast.timeout = window.setTimeout(() => {
        elements.toast.classList.remove("is-visible");
    }, 2000);
}

function escapeHtml(value) {
    return String(value || "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");
}

function renderMarkdown(value) {
    const html = escapeHtml(String(value || ""));
    return html
        .replace(
            /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,
            '<a href="$2" target="_blank" rel="noreferrer">$1</a>',
        )
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        .replace(/__(.+?)__/g, "<strong>$1</strong>")
        .replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, "<em>$1</em>")
        .replace(/\n/g, "<br />");
}
function renderPlainText(value) {
    const html = escapeHtml(String(value || ""));
    return html
        .replace(/\*\*([^*]+)\*\*/g, "$1")
        .replace(/__(.+?)__/g, "$1")
        .replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, "$1")
        .replace(/\n/g, "<br />");
}
