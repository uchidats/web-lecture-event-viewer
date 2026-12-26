/**
 * OphthalConf - 眼科専用 講演会・学会検索アプリ
 * 即時絞り込み・カレンダー重複表示・ICS連携・学会詳細メタ情報
 */

// 一時運用方針: 関連セミナーは保存したまま公開を停止。再開時は従来の参加予定連動を利用する。
const RELATED_SEMINARS_ENABLED = false;

// アプリケーションの状態管理
let state = {
  events: [...sampleEvents], // sampleEvents from events.js
  filters: {
    keyword: "",
    year: new Set(), // 開催年 (動的抽出)
    specialty: new Set(),
    eventType: new Set(),
    abstractStatus: new Set(), // 演題募集状況 (学会)
    format: new Set(),
    region: new Set(),
    company: new Set(),
    scheduleStatus: new Set(["free", "partial_conflict", "conflict", "registered"]), // 全ステータスを初期表示
    registeredOnly: false,
    includeEndedConferences: false // 終了した学会も表示 (デフォルトOFF)
  },
  sortBy: "date-asc",
  // カレンダー連携設定 (localStorage永続化)
  calendarSettings: {
    calendarProvider: "both", // "google", "icloud", "both", "none"
    defaultCalendar: "ask"    // "google", "icloud", "ask"
  },
  // 参加予定の学会IDセット (localStorage永続化: 「あり」)
  attendingConferences: new Set(),
  // 非表示にした学会IDセット (localStorage永続化: 「なし」)
  hiddenConferences: new Set(),
  // 学会参加履歴 (localStorage永続化: key: eventId, value: { status, updatedAt, roles, notes })
  conferenceHistory: new Map(),
  // マイ学会履歴モーダルの表示選択年度 ("all" または 年度数値)
  historySelectedFiscalYear: "all"
};

// DOM要素の参照キャッシュ
const elements = {
  eventList: document.getElementById("event-list"),
  eventCount: document.getElementById("event-count"),
  emptyState: document.getElementById("empty-state"),
  activeFilterChips: document.getElementById("active-filter-chips"),
  keywordSearch: document.getElementById("keyword-search"),
  clearSearchBtn: document.getElementById("clear-search-btn"),
  resetFilterBtn: document.getElementById("reset-filter-btn"),
  emptyResetBtn: document.getElementById("empty-reset-btn"),
  sortSelect: document.getElementById("sort-select"),
  toggleRegisteredFilter: document.getElementById("toggle-registered-filter"),
  registeredBadgeCount: document.getElementById("registered-badge-count"),
  registeredOnlyBadge: document.getElementById("registered-only-badge"),
  clearRegisteredFilter: document.getElementById("clear-registered-filter"),
  filterIncludeEnded: document.getElementById("filter-include-ended"),
  // モバイル関連
  mobileFilterBtn: document.getElementById("mobile-filter-btn"),
  closeMobileFilter: document.getElementById("close-mobile-filter"),
  applyMobileFilter: document.getElementById("apply-mobile-filter"),
  filterSidebar: document.getElementById("filter-sidebar"),
  filterBackdrop: document.getElementById("filter-backdrop"),
  mobileResultCount: document.getElementById("mobile-result-count"),
  // カレンダー連携設定関連
  calendarSettingsBtn: document.getElementById("calendar-settings-btn"),
  calendarSettingsIndicator: document.getElementById("calendar-settings-indicator"),
  calendarSettingsModal: document.getElementById("calendar-settings-modal"),
  closeCalSettingsModal: document.getElementById("close-cal-settings-modal"),
  dismissCalSettingsModal: document.getElementById("dismiss-cal-settings-modal"),
  saveCalSettingsBtn: document.getElementById("save-cal-settings"),
  calendarSettingsForm: document.getElementById("calendar-settings-form"),
  // 非表示学会管理モーダル
  hiddenModal: document.getElementById("hidden-conferences-modal"),
  openHiddenModalBtn: document.getElementById("open-hidden-modal-btn"),
  closeHiddenModalBtn: document.getElementById("close-hidden-modal"),
  dismissHiddenModalBtn: document.getElementById("dismiss-hidden-modal"),
  hiddenConferencesList: document.getElementById("hidden-conferences-list"),
  hiddenConferencesCountBadge: document.getElementById("hidden-conferences-count-badge"),
  unhideAllBtn: document.getElementById("unhide-all-conferences-btn"),
  // マイ学会履歴モーダル関連
  conferenceHistoryBtn: document.getElementById("conference-history-btn"),
  historyBadgeCount: document.getElementById("history-badge-count"),
  sidebarHistoryBtn: document.getElementById("sidebar-history-btn"),
  conferenceHistoryModal: document.getElementById("conference-history-modal"),
  closeHistoryModalBtn: document.getElementById("close-history-modal"),
  dismissHistoryModalBtn: document.getElementById("dismiss-history-modal"),
  historyOverallSummary: document.getElementById("history-overall-summary"),
  historyFyTabs: document.getElementById("history-fy-tabs"),
  conferenceHistoryContent: document.getElementById("conference-history-content"),
  // ダイアログ & トースト
  toast: document.getElementById("toast-notification")
};

// 選択肢定義（眼科領域仕様）
const FILTER_OPTIONS = {
  specialty: [
    "総合",
    "網膜・硝子体",
    "緑内障",
    "白内障",
    "角膜",
    "小児・斜視弱視",
    "神経眼科",
    "眼形成",
    "眼光学CL近視",
    "眼炎症感染",
    "ロービジョン",
    "その他"
  ],
  // 表示順はトップの並び（国内学会・国際学会・研究会・講演会）に合わせる。値自体は変更しない。
  eventType: [
    "国内学会",
    "海外学会",
    "地方会・研究会",
    "講演会・勉強会"
  ],
  format: [
    "Web",
    "現地",
    "ハイブリッド"
  ],
  region: [
    "全国Web",
    "北海道",
    "東北",
    "関東",
    "中部",
    "関西",
    "中国",
    "四国",
    "九州・沖縄",
    "海外"
  ]
};

// 曜日表記ヘルパー
const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

// 表示だけ統一し、既存のデータ・フィルタ値は維持する。
function getSpecialtyDisplayLabel(value) {
  if (value === "網膜・硝子体") return "網膜硝子体";
  if (value === "白内障") return "白内障・屈折矯正";
  return getConferenceCategoryDisplayLabel(value);
}

function getConferenceCategoryDisplayLabel(value) {
  if (value === "小児斜視") return "小児・斜視弱視";
  if (value === "形成腫瘍") return "眼形成";
  if (value === "白内障屈折") return "白内障・屈折矯正";
  if (value === "眼光学CL近視") return "眼光学・CL・近視";
  if (value === "眼炎症感染") return "眼炎症・感染";
  return value;
}

// A specialty is a single label or an array of labels for joint conferences.
function getEventSpecialties(event) {
  return Array.isArray(event.specialty) ? [...new Set(event.specialty)] : (event.specialty ? [event.specialty] : []);
}

// 表示ラベルのみ短縮し、既存のデータ・フィルタ内部値は維持する。
// イベント種別フィルタ・種別表示用の文言（内部値は変えない）。学会分類バッジは getEventTypeDisplayLabel（国内/国際）のまま。
function getEventTypeFilterLabel(value) {
  if (value === "講演会・勉強会") return "講演会";
  if (value === "地方会・研究会") return "研究会";
  if (value === "海外学会" || value === "国際学会") return "国際学会";
  return value;
}

function getEventTypeDisplayLabel(value) {
  if (value === '国内学会') return '国内';
  if (value === '海外学会' || value === '国際学会') return '国際';
  return value;
}

/**
 * 初期化処理
 */
function initApp() {
  migrateLegacyStorage();
  loadCalendarSettings();
  loadAttendingConferences();
  loadHiddenConferences();
  loadConferenceHistory();
  loadFilterState();
  renderFilterOptions();
  syncCheckboxesWithState();
  updateRegisteredBadge();
  updateHiddenConferencesBadge();
  updateHistoryBadgeCount();
  setupEventListeners();
  if (typeof OphthalCalendarView !== "undefined") OphthalCalendarView.init({
    renderCard: event => createEventCardHtml(event, { showConferenceTags: true }),
    bindActions: attachCardActionListeners,
    getToday: getTodayString,
    getSelectedYears: () => [...state.filters.year],
    onModeChange: renderEvents
  });
  if (typeof GoogleCalendar !== "undefined") GoogleCalendar.setupUI(() => {updateSettingsIndicator(); updateRegisteredBadge(); renderEvents();});
  renderEvents();
}

const FILTER_STATE_KEY = 'ophthalconf_filter_state';
const FILTER_SET_KEYS = ['year', 'specialty', 'eventType', 'abstractStatus', 'format', 'region', 'company', 'scheduleStatus'];
const FILTER_BOOLEAN_KEYS = ['registeredOnly', 'includeEndedConferences'];
const FILTER_SORT_VALUES = ['date-asc', 'registration-deadline-asc', 'abstract-deadline-asc', 'title-asc'];

function saveFilterState() {
  try {
    const filters = { keyword: state.filters.keyword };
    for (const key of FILTER_SET_KEYS) filters[key] = [...state.filters[key]];
    for (const key of FILTER_BOOLEAN_KEYS) filters[key] = state.filters[key];
    localStorage.setItem(FILTER_STATE_KEY, JSON.stringify({ version: 1, filters, sortBy: state.sortBy }));
  } catch (error) {
    console.warn('Failed to save filter state:', error);
  }
}

function loadFilterState() {
  try {
    const saved = JSON.parse(localStorage.getItem(FILTER_STATE_KEY));
    if (!saved || saved.version !== 1 || !saved.filters || typeof saved.filters !== 'object') return;
    const options = { ...FILTER_OPTIONS, year: getAvailableEventYears(),
      company: getCoSponsorCompanyOptions(state.events).map(company => company.id),
      abstractStatus: ['open', 'deadline_30d', 'deadline_7d'],
      scheduleStatus: ['free', 'partial_conflict', 'conflict', 'registered'] };
    for (const key of FILTER_SET_KEYS) {
      if (!Array.isArray(saved.filters[key])) continue;
      const values = saved.filters[key]
        .map(value => (key === 'eventType' && value === '国際学会') ? '海外学会' : value)
        .map(value => (key === 'specialty' && value === '角膜・外眼部') ? '角膜' : value)
        .filter(value => typeof value === 'string' && options[key].includes(value));
      if (!saved.filters[key].length || values.length) state.filters[key] = new Set(values);
    }
    for (const key of FILTER_BOOLEAN_KEYS) if (typeof saved.filters[key] === 'boolean') state.filters[key] = saved.filters[key];
    if (typeof saved.filters.keyword === 'string') state.filters.keyword = saved.filters.keyword.trim().toLowerCase();
    if (FILTER_SORT_VALUES.includes(saved.sortBy)) state.sortBy = saved.sortBy;
  } catch (error) {
    console.warn('Failed to load filter state:', error);
  }
}

function clearSavedFilterState() {
  try { localStorage.removeItem(FILTER_STATE_KEY); }
  catch (error) { console.warn('Failed to clear filter state:', error); }
}

/** 旧保存キーから移行する。正規キーの既存値と旧データは変更しない。 */
function migrateLegacyStorage() {
  const legacyPrefix = "ophthahub_"; // 旧バージョンとのデータ互換のためにのみ保持。
  for (const key of [ATTENDING_CONFERENCES_KEY, HIDDEN_CONFERENCES_KEY, CONFERENCE_HISTORY_KEY, CALENDAR_SETTINGS_KEY]) {
    try {
      const marker = `${key}_legacy_migrated`;
      if (localStorage.getItem(marker) === "1") continue;
      const current = localStorage.getItem(key);
      if (current !== null && current !== "") {
        // すでに正規キーを使っている場合も、後から旧データを復活させない。
        localStorage.setItem(marker, "1");
        continue;
      }
      const legacy = localStorage.getItem(key.replace(/^ophthalconf_/, legacyPrefix));
      if (legacy === null || legacy === "") continue;
      localStorage.setItem(key, legacy);
      // コピー完了後にだけ記録し、途中失敗時は次の起動で再試行できる。
      localStorage.setItem(marker, "1");
    } catch (error) {
      console.warn("Failed to migrate legacy storage:", error);
    }
  }
}

/**
 * 学会参加予定 / 非表示の永続化管理 (localStorage)
 */
const ATTENDING_CONFERENCES_KEY = "ophthalconf_attending_conferences";
const HIDDEN_CONFERENCES_KEY = "ophthalconf_hidden_conferences";
const CONFERENCE_REGISTRATION_KEY = "ophthalconf_conference_registration_v1";
let conferenceRegistrations = {};

function saveConferenceRegistrations() {
  try { localStorage.setItem(CONFERENCE_REGISTRATION_KEY, JSON.stringify(conferenceRegistrations)); }
  catch (error) { console.warn('Failed to save conference registrations:', error); }
}

function conferenceAttendanceStatus(id) {
  if (state.hiddenConferences.has(id)) return 'no';
  if (!state.attendingConferences.has(id)) return 'none';
  return conferenceRegistrations[id]?.status === 'registered' ? 'registered' : 'yes';
}

function formatConferenceRegistrationDate(date) {
  const parsed = parseAbstractDate(date);
  return parsed ? `${parsed.month}月${parsed.day}日` : '';
}

function renderPlannedAttendance(event) {
  const status = conferenceAttendanceStatus(event.id);
  const collapsed = status === 'registered';
  const date = conferenceRegistrations[event.id]?.date || '';
  const dateLabel = formatConferenceRegistrationDate(date);
  return `<div class="conf-attendance-bar conf-planned-attendance-bar ${state.attendingConferences.has(event.id) ? 'attending' : ''}">
    <div class="conf-choice-group conf-planned-choice-group" role="radiogroup" aria-label="参加予定の選択">
      <span class="conf-attendance-main-text">参加予定：</span>
      ${[['registered','登録済'],['yes','未登録'],['no','なし']].filter(([choice]) => !collapsed || choice === 'registered').map(([choice,label]) => `
        <label class="conf-choice-btn choice-${choice} ${status === choice ? 'active' : ''}" ${choice === 'registered' ? 'title="選択済みの登録済を再タップして解除"' : ''}>
          <input type="radio" class="choice-dot" name="attendance-${escapeHtml(event.id)}" value="${choice}" data-action="attend-choice" data-choice="${choice}" data-conference-id="${escapeHtml(event.id)}" ${status === choice ? 'checked' : ''}>
          <span class="choice-text">${label}</span>
        </label>`).join('')}
      ${status === 'registered' ? `<span class="conf-registration-date${dateLabel ? ' has-date' : ''}">${dateLabel ? `<button type="button" class="conf-registration-date-text" data-action="edit-registration-date" aria-label="登録日 ${escapeHtml(dateLabel)}を変更">${escapeHtml(dateLabel)}</button>` : ''}<input type="date" data-action="registration-date" aria-label="登録日" value="${escapeHtml(date)}" ${dateLabel ? 'tabindex="-1"' : ''}></span>` : ''}
    </div>
  </div>`;
}

function loadAttendingConferences() {
  try {
    const saved = JSON.parse(localStorage.getItem(CONFERENCE_REGISTRATION_KEY) || '{}');
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) conferenceRegistrations = saved;
  } catch (error) { console.warn('Failed to load conference registrations:', error); }
  try {
    const saved = localStorage.getItem(ATTENDING_CONFERENCES_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        state.attendingConferences = new Set(parsed);
      }
    }
  } catch (e) {
    console.warn("Failed to load attending conferences from localStorage:", e);
  }
}

function saveAttendingConferences() {
  try {
    localStorage.setItem(ATTENDING_CONFERENCES_KEY, JSON.stringify(Array.from(state.attendingConferences)));
  } catch (e) {
    console.warn("Failed to save attending conferences to localStorage:", e);
  }
}

function loadHiddenConferences() {
  try {
    const saved = localStorage.getItem(HIDDEN_CONFERENCES_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        state.hiddenConferences = new Set(parsed);
      }
    }
  } catch (e) {
    console.warn("Failed to load hidden conferences from localStorage:", e);
  }
}

function saveHiddenConferences() {
  try {
    localStorage.setItem(HIDDEN_CONFERENCES_KEY, JSON.stringify(Array.from(state.hiddenConferences)));
  } catch (e) {
    console.warn("Failed to save hidden conferences to localStorage:", e);
  }
}

function updateHiddenConferencesBadge() {
  if (!elements.hiddenConferencesCountBadge) return;
  const count = state.hiddenConferences.size;
  if (count > 0) {
    elements.hiddenConferencesCountBadge.textContent = `${count}件`;
    elements.hiddenConferencesCountBadge.style.display = "inline-flex";
  } else {
    elements.hiddenConferencesCountBadge.style.display = "none";
  }
}

/**
 * 学会の参加ステータスを変更（登録済・未登録・なし・未選択）
 * @param {string} conferenceId
 * @param {"registered"|"yes"|"no"|"none"} choice - yesは旧参加あり互換の未登録
 */
function setConferenceAttendance(conferenceId, choice) {
  if (!['registered', 'yes', 'no', 'none'].includes(choice)) return;
  const previous = conferenceRegistrations[conferenceId] || {};
  conferenceRegistrations[conferenceId] = { ...previous, status: choice };
  saveConferenceRegistrations();
  const conf = state.events.find(e => e.id === conferenceId);
  const confTitle = conf ? conf.title : "学会";

  if (choice === "yes" || choice === "registered") {
    // あり: 参加予定ON、非表示OFF
    state.attendingConferences.add(conferenceId);
    state.hiddenConferences.delete(conferenceId);
    saveAttendingConferences();
    saveHiddenConferences();
    updateHiddenConferencesBadge();
    renderEvents();
    showToast(`✓ 「${confTitle}」を参加予定に設定しました`);
  } else if (choice === "no") {
    // なし: 非表示ON、参加予定OFF
    state.attendingConferences.delete(conferenceId);
    state.hiddenConferences.add(conferenceId);
    saveAttendingConferences();
    saveHiddenConferences();
    updateHiddenConferencesBadge();
    renderEvents();
    // カードが消えた際、Undo可能なトーストを表示
    showToast(`「${confTitle}」を非表示にしました`, {
      label: "元に戻す",
      onClick: () => {
        unhideConference(conferenceId);
      }
    });
  } else {
    // 未選択に戻す
    state.attendingConferences.delete(conferenceId);
    state.hiddenConferences.delete(conferenceId);
    saveAttendingConferences();
    saveHiddenConferences();
    updateHiddenConferencesBadge();
    renderEvents();
    showToast(`「${confTitle}」の選択を解除しました`);
  }
}

/**
 * 非表示にした学会を復活させる
 * @param {string} conferenceId
 */
function unhideConference(conferenceId) {
  if (!state.hiddenConferences.has(conferenceId)) return;
  state.hiddenConferences.delete(conferenceId);
  saveHiddenConferences();
  updateHiddenConferencesBadge();
  renderEvents();
  renderHiddenConferencesModal();

  const conf = state.events.find(e => e.id === conferenceId);
  const confTitle = conf ? conf.title : "学会";
  showToast(`「${confTitle}」を一覧に再表示しました`);
}

/**
 * 非表示にした学会をすべて復活
 */
function unhideAllConferences() {
  if (state.hiddenConferences.size === 0) return;
  const count = state.hiddenConferences.size;
  state.hiddenConferences.clear();
  saveHiddenConferences();
  updateHiddenConferencesBadge();
  renderEvents();
  renderHiddenConferencesModal();
  showToast(`${count}件の学会を一覧に再表示しました`);
}

/**
 * 非表示学会管理モーダルのリスト描画
 */
function renderHiddenConferencesModal() {
  if (!elements.hiddenConferencesList) return;

  const hiddenEvents = state.events.filter(e => e.isConference && state.hiddenConferences.has(e.id));

  if (hiddenEvents.length === 0) {
    elements.hiddenConferencesList.innerHTML = `
      <div class="hidden-empty-state">
        <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="color: #94a3b8; margin: 0 auto 8px; display: block;">
          <circle cx="12" cy="12" r="10"></circle>
          <line x1="12" y1="8" x2="12" y2="12"></line>
          <line x1="12" y1="16" x2="12.01" y2="16"></line>
        </svg>
        <p style="text-align: center; color: #64748b; font-size: 0.9rem;">現在、非表示に設定された学会はありません。</p>
      </div>
    `;
    if (elements.unhideAllBtn) elements.unhideAllBtn.style.display = "none";
    return;
  }

  if (elements.unhideAllBtn) elements.unhideAllBtn.style.display = "inline-flex";

  elements.hiddenConferencesList.innerHTML = hiddenEvents.map(e => `
    <div class="hidden-conference-item-card">
      <div class="hidden-item-info">
        <h4 class="hidden-item-title">${escapeHtml(e.title)}</h4>
        <div class="hidden-item-meta">
          <span>📅 ${escapeHtml(e.period || e.date)}</span>
          <span>📍 ${escapeHtml(getEventCityDisplay(e).value || e.region)}</span>
        </div>
      </div>
      <button type="button" class="btn btn-sm btn-outline btn-restore-conf" data-conference-id="${escapeHtml(e.id)}" title="一覧に再表示">
        再表示
      </button>
    </div>
  `).join("");
}

/**
 * ==========================================================================
 * 学会参加履歴の永続化管理 & 年度別集計 (マイ学会履歴)
 * ==========================================================================
 */
const CONFERENCE_HISTORY_KEY = "ophthalconf_conference_attendance_history";

/**
 * localStorageから学会参加履歴をロード
 * データ構造: { [conferenceId]: { status: "attended"|"not_attended", updatedAt: string, roles: [], notes: "" } }
 */
function loadConferenceHistory() {
  try {
    const saved = localStorage.getItem(CONFERENCE_HISTORY_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && typeof parsed === "object") {
        state.conferenceHistory = new Map(Object.entries(parsed));
      }
    }
  } catch (e) {
    console.warn("Failed to load conference history from localStorage:", e);
  }
}

/**
 * 学会参加履歴をlocalStorageに保存
 */
function saveConferenceHistory() {
  try {
    const obj = Object.fromEntries(state.conferenceHistory);
    localStorage.setItem(CONFERENCE_HISTORY_KEY, JSON.stringify(obj));
  } catch (e) {
    console.warn("Failed to save conference history to localStorage:", e);
  }
}

/**
 * ヘッダーの「マイ学会履歴」バッジ件数を更新
 */
function updateHistoryBadgeCount() {
  if (!elements.historyBadgeCount) return;
  let count = 0;
  for (const [, record] of state.conferenceHistory) {
    if (record && record.status === "attended") {
      count++;
    }
  }
  if (count > 0) {
    elements.historyBadgeCount.textContent = `${count}`;
    elements.historyBadgeCount.style.display = "inline-flex";
  } else {
    elements.historyBadgeCount.style.display = "none";
  }
}

/**
 * 学会参加実績（参加した／参加しなかった／未選択）を記録
 * @param {string} conferenceId
 * @param {"attended"|"not_attended"|"none"} choice
 */
function setConferenceHistoryStatus(conferenceId, choice) {
  const conf = state.events.find(e => e.id === conferenceId);
  const confTitle = conf ? conf.title : "学会";
  const existing = state.conferenceHistory.get(conferenceId) || {};

  if (choice === "attended") {
    state.conferenceHistory.set(conferenceId, {
      status: "attended",
      updatedAt: new Date().toISOString(),
      roles: existing.roles || [],
      notes: existing.notes || ""
    });
    saveConferenceHistory();
    updateHistoryBadgeCount();
    renderEvents();
    renderConferenceHistoryModal();
    showToast(`✓ 「${confTitle}」をマイ学会履歴に記録しました`);
  } else if (choice === "not_attended") {
    state.conferenceHistory.set(conferenceId, {
      status: "not_attended",
      updatedAt: new Date().toISOString(),
      roles: existing.roles || [],
      notes: existing.notes || ""
    });
    saveConferenceHistory();
    updateHistoryBadgeCount();
    renderEvents();
    renderConferenceHistoryModal();
    showToast(`「${confTitle}」を「参加しなかった」として記録しました`);
  } else {
    state.conferenceHistory.delete(conferenceId);
    saveConferenceHistory();
    updateHistoryBadgeCount();
    renderEvents();
    renderConferenceHistoryModal();
    showToast(`「${confTitle}」の参加記録を解除しました`);
  }
}

/**
 * 日付文字列 (YYYY-MM-DD) から日本の年度を取得 (4月1日〜翌年3月31日基準)
 * @param {string} dateStr
 * @returns {number|null} 年度 (例: 2026)
 */
function getJapaneseFiscalYear(dateStr) {
  if (!dateStr || typeof dateStr !== "string") return null;
  const parts = dateStr.split("-");
  if (parts.length < 2) return null;
  const year = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10);
  if (isNaN(year) || isNaN(month)) return null;
  return month >= 4 ? year : year - 1;
}

/**
 * 西暦年度を和暦併記ラベルに変換 (例: "2026年度（令和8年度）")
 * @param {number} fy
 * @returns {string}
 */
function formatFiscalYearLabel(fy) {
  if (!fy) return "";
  let era = "";
  if (fy >= 2019) {
    const rYear = fy - 2018;
    era = rYear === 1 ? "令和元" : `令和${rYear}`;
  } else if (fy >= 1989) {
    const hYear = fy - 1988;
    era = hYear === 1 ? "平成元" : `平成${hYear}`;
  }
  return era ? `${fy}年度（${era}年度）` : `${fy}年度`;
}

/**
 * 参加した学会を日本の年度ごとに集計
 * @returns {Array<{ fiscalYear: number, fiscalYearLabel: string, totalCount: number, domesticCount: number, internationalCount: number, conferences: Array<Object> }>}
 */
function getAttendedConferencesByFiscalYear() {
  const attendedEvents = state.events.filter(event => {
    if (!event.isConference) return false;
    const rec = state.conferenceHistory.get(event.id);
    return rec && rec.status === "attended";
  });

  const fyMap = new Map();
  attendedEvents.forEach(event => {
    const fy = getJapaneseFiscalYear(event.date) || 9999;
    if (!fyMap.has(fy)) {
      fyMap.set(fy, []);
    }
    fyMap.get(fy).push(event);
  });

  const sortedYears = Array.from(fyMap.keys()).sort((a, b) => b - a);

  return sortedYears.map(fy => {
    const confs = fyMap.get(fy);
    confs.sort((a, b) => (a.date > b.date ? 1 : -1));
    const totalCount = confs.length;
    const internationalCount = confs.filter(c => c.conferenceRegion === "international").length;
    const domesticCount = totalCount - internationalCount;

    return {
      fiscalYear: fy,
      fiscalYearLabel: formatFiscalYearLabel(fy),
      totalCount,
      domesticCount,
      internationalCount,
      conferences: confs
    };
  });
}

/**
 * マイ学会参加履歴モーダルの内容を描画
 */
function renderConferenceHistoryModal() {
  if (!elements.conferenceHistoryContent || !elements.historyOverallSummary) return;

  const fyGroups = getAttendedConferencesByFiscalYear();

  // 累計集計
  let grandTotal = 0;
  let grandDomestic = 0;
  let grandInternational = 0;
  fyGroups.forEach(g => {
    grandTotal += g.totalCount;
    grandDomestic += g.domesticCount;
    grandInternational += g.internationalCount;
  });

  if (grandTotal === 0) {
    elements.historyOverallSummary.innerHTML = "";
    elements.historyOverallSummary.style.display = "none";
    if (elements.historyFyTabs) {
      elements.historyFyTabs.innerHTML = "";
      elements.historyFyTabs.style.display = "none";
    }
    elements.conferenceHistoryContent.innerHTML = `
      <div class="history-empty-state">
        <svg width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="color: #94a3b8; margin: 0 auto 12px; display: block;">
          <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1-2.5-2.5Z"></path>
          <line x1="9" y1="9" x2="15" y2="9"></line>
          <line x1="9" y1="13" x2="13" y2="13"></line>
        </svg>
        <p class="history-empty-title">まだ参加履歴の記録がありません</p>
        <p class="history-empty-desc">
          会期が終了した学会カードに表示される「参加しましたか？」で「参加した」を選択すると、日本の年度別（4月〜翌3月）に自動集計・記録されます。
        </p>
        <button type="button" id="history-view-ended-btn" class="btn btn-primary btn-sm" style="margin-top: 14px;">
          終了した学会を表示して記録する
        </button>
      </div>
    `;
    const viewEndedBtn = document.getElementById("history-view-ended-btn");
    if (viewEndedBtn) {
      viewEndedBtn.addEventListener("click", () => {
        closeConferenceHistoryModal();
        state.filters.includeEndedConferences = true;
        if (elements.filterIncludeEnded) {
          elements.filterIncludeEnded.checked = true;
        }
        renderEvents();
        showToast("終了した学会を一覧に表示しました");
      });
    }
    return;
  }

  // 累計サマリー表示
  elements.historyOverallSummary.style.display = "block";
  elements.historyOverallSummary.innerHTML = `
    <div class="history-summary-box">
      <div class="history-summary-stat">
        <span class="summary-stat-label">参加学会数（累計）</span>
        <span class="summary-stat-value">${grandTotal} <small>学会</small></span>
      </div>
      <div class="history-summary-divider"></div>
      <div class="history-summary-stat">
        <span class="summary-stat-label">国内</span>
        <span class="summary-stat-value">${grandDomestic} <small>学会</small></span>
      </div>
      <div class="history-summary-divider"></div>
      <div class="history-summary-stat">
        <span class="summary-stat-label">国際</span>
        <span class="summary-stat-value">${grandInternational} <small>学会</small></span>
      </div>
    </div>
  `;

  // 選択中の年度が有効か確認（削除された年度等の場合は "all" に戻す）
  const validFiscalYears = new Set(fyGroups.map(g => g.fiscalYear));
  if (state.historySelectedFiscalYear !== "all" && !validFiscalYears.has(state.historySelectedFiscalYear)) {
    state.historySelectedFiscalYear = "all";
  }

  // 年度切り替えタブの描画（過去年度も切り替えて確認可能）
  if (elements.historyFyTabs) {
    elements.historyFyTabs.style.display = "flex";
    elements.historyFyTabs.innerHTML = `
      <button type="button" 
        class="history-fy-tab-btn ${state.historySelectedFiscalYear === 'all' ? 'active' : ''}" 
        data-fy="all" 
        aria-pressed="${state.historySelectedFiscalYear === 'all' ? 'true' : 'false'}">
        <span>すべての年度</span>
        <span class="tab-count-badge">${grandTotal}</span>
      </button>
      ${fyGroups.map(g => `
        <button type="button" 
          class="history-fy-tab-btn ${state.historySelectedFiscalYear === g.fiscalYear ? 'active' : ''}" 
          data-fy="${g.fiscalYear}" 
          aria-pressed="${state.historySelectedFiscalYear === g.fiscalYear ? 'true' : 'false'}">
          <span>${g.fiscalYear}年度</span>
          <span class="tab-count-badge">${g.totalCount}</span>
        </button>
      `).join("")}
    `;

    // タブクリックイベントの設定
    const tabButtons = elements.historyFyTabs.querySelectorAll(".history-fy-tab-btn");
    tabButtons.forEach(btn => {
      btn.addEventListener("click", () => {
        const fyAttr = btn.getAttribute("data-fy");
        state.historySelectedFiscalYear = fyAttr === "all" ? "all" : parseInt(fyAttr, 10);
        renderConferenceHistoryModal();
      });
    });
  }

  // 表示対象の年度グループを抽出（全年度または特定年度）
  const displayedGroups = state.historySelectedFiscalYear === "all"
    ? fyGroups
    : fyGroups.filter(g => g.fiscalYear === state.historySelectedFiscalYear);

  // 年度別カード描画
  elements.conferenceHistoryContent.innerHTML = displayedGroups.map(group => `
    <div class="history-fiscal-year-card">
      <div class="history-fy-header">
        <div class="history-fy-title-group">
          <h4 class="history-fy-title">${escapeHtml(group.fiscalYearLabel)}</h4>
        </div>
        <div class="history-fy-stat-chips">
          <span class="history-stat-chip total">参加計 <strong>${group.totalCount}</strong>学会</span>
          <span class="history-stat-chip domestic">国内 <strong>${group.domesticCount}</strong></span>
          <span class="history-stat-chip international">国際 <strong>${group.internationalCount}</strong></span>
        </div>
      </div>

      <div class="history-conf-list">
        ${group.conferences.map(conf => `
          <div class="history-conf-item">
            <div class="history-conf-info">
              <div class="history-conf-badges">
                <span class="conf-category-badge region ${conf.conferenceRegion === 'international' ? 'international' : 'domestic'}">
                  ${getEventTypeDisplayLabel(conf.conferenceRegion === 'international' ? '海外学会' : '国内学会')}
                </span>
                ${conf.conferenceCategory ? `<span class="conf-category-badge category">${escapeHtml(getConferenceCategoryDisplayLabel(conf.conferenceCategory))}</span>` : ''}
              </div>
              <h5 class="history-conf-title">
                ${conf.officialUrl ? `<a href="${escapeHtml(conf.officialUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(conf.title)} ↗</a>` : escapeHtml(conf.title)}
              </h5>
              <div class="history-conf-meta">
                <span>📅 ${escapeHtml(conf.period || conf.date)}</span>
                <span>📍 ${escapeHtml(getEventCityDisplay(conf).value)}</span>
              </div>
            </div>
            <div class="history-conf-actions">
              <button type="button" class="btn btn-sm btn-outline btn-cancel-attended" data-action="cancel-attended" data-conference-id="${escapeHtml(conf.id)}" title="参加記録を解除">
                取消
              </button>
            </div>
          </div>
        `).join("")}
      </div>
    </div>
  `).join("");
}

function openConferenceHistoryModal() {
  if (!elements.conferenceHistoryModal) return;
  renderConferenceHistoryModal();
  if (typeof elements.conferenceHistoryModal.showModal === "function") {
    elements.conferenceHistoryModal.showModal();
  } else {
    elements.conferenceHistoryModal.setAttribute("open", "");
  }
}

function closeConferenceHistoryModal() {
  if (!elements.conferenceHistoryModal) return;
  if (typeof elements.conferenceHistoryModal.close === "function") {
    elements.conferenceHistoryModal.close();
  } else {
    elements.conferenceHistoryModal.removeAttribute("open");
  }
}

/**
 * localStorageからカレンダー連携設定をロード
 */
const CALENDAR_SETTINGS_KEY = "ophthalconf_calendar_settings";

function loadCalendarSettings() {
  try {
    const saved = localStorage.getItem(CALENDAR_SETTINGS_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      // 新旧フォーマット両対応
      const provider = parsed.calendarProvider || parsed.connectedCalendar;
      const destination = parsed.defaultCalendar || parsed.defaultDestination;

      if (provider) state.calendarSettings.calendarProvider = provider;
      if (destination) state.calendarSettings.defaultCalendar = destination;
    }
  } catch (e) {
    console.warn("Failed to load calendar settings from localStorage:", e);
  }
  // 不整合があれば補正
  sanitizeCalendarSettings();
  updateSettingsIndicator();
}

/**
 * 選択状態の整合性チェック・補正
 * - none: 既定の追加先は選択不可
 * - google: defaultは google または ask
 * - icloud: defaultは icloud または ask
 */
function sanitizeCalendarSettings() {
  const p = state.calendarSettings.calendarProvider;
  const d = state.calendarSettings.defaultCalendar;

  if (p === "google" && d === "icloud") {
    state.calendarSettings.defaultCalendar = "google";
  } else if (p === "icloud" && d === "google") {
    state.calendarSettings.defaultCalendar = "icloud";
  }
}

/**
 * ヘッダーの設定ボタン横のインジケーター表示を更新
 * 例：
 * - Google連携
 * - iCloud連携
 * - Google + iCloud
 * - 未連携
 * Googleにつながっていない間は、その状態をここに1回だけ表示する(カードには表示しない)
 */
function updateSettingsIndicator() {
  if (!elements.calendarSettingsIndicator) return;

  const labels = {
    google: "Google連携",
    icloud: "iCloud連携",
    both: "Google + iCloud",
    none: "未連携"
  };

  const current = state.calendarSettings.calendarProvider || "both";
  elements.calendarSettingsIndicator.textContent = labels[current] || "Google + iCloud";

  const connection = typeof GoogleCalendar !== "undefined" && ["google", "both"].includes(current) ? GoogleCalendar.connectionState() : null;
  if (["disconnected", "expired", "error"].includes(connection)) {
    const lost = connection !== "disconnected";
    elements.calendarSettingsIndicator.innerHTML = `<span class="calendar-label-wide">Google&nbsp;</span>${lost ? "要再接続" : "未接続"}`;
    elements.calendarSettingsIndicator.style.background = lost ? "#fee2e2" : "#f1f5f9";
    elements.calendarSettingsIndicator.style.color = lost ? "#b91c1c" : "#334155";
    return;
  }

  if (current === "none") {
    elements.calendarSettingsIndicator.style.background = "#fee2e2";
    elements.calendarSettingsIndicator.style.color = "#b91c1c";
  } else if (current === "both") {
    elements.calendarSettingsIndicator.style.background = "#ede9fe";
    elements.calendarSettingsIndicator.style.color = "#7c3aed";
  } else if (current === "google") {
    elements.calendarSettingsIndicator.style.background = "#e0f2fe";
    elements.calendarSettingsIndicator.style.color = "#0369a1";
  } else {
    elements.calendarSettingsIndicator.style.background = "#f1f5f9";
    elements.calendarSettingsIndicator.style.color = "#334155";
  }
}

/**
 * モーダル内の「既定の追加先」選択肢の有効/無効・グレーアウト状態を更新
 */
function updateDestinationOptionsInteractivity(provider) {
  if (typeof GoogleCalendar !== "undefined") GoogleCalendar.updateConnectionUI(provider);
  const form = elements.calendarSettingsForm;
  if (!form) return;

  const sectionDest = document.getElementById("section-default-destination");
  const cardDestGoogle = document.getElementById("card-dest-google");
  const cardDestIcloud = document.getElementById("card-dest-icloud");
  const cardDestAsk = document.getElementById("card-dest-ask");

  const inputGoogle = cardDestGoogle ? cardDestGoogle.querySelector('input[type="radio"]') : null;
  const inputIcloud = cardDestIcloud ? cardDestIcloud.querySelector('input[type="radio"]') : null;
  const inputAsk = cardDestAsk ? cardDestAsk.querySelector('input[type="radio"]') : null;

  if (provider === "none") {
    // 連携しない場合: 既定の追加先をすべて無効化・グレーアウト
    if (sectionDest) sectionDest.classList.add("disabled");

    [cardDestGoogle, cardDestIcloud, cardDestAsk].forEach(card => card && card.classList.add("disabled"));
    [inputGoogle, inputIcloud, inputAsk].forEach(input => {
      if (input) {
        input.disabled = true;
        input.checked = false;
      }
    });
  } else {
    if (sectionDest) sectionDest.classList.remove("disabled");

    if (provider === "google") {
      // Google Calendarのみ: iCloudを選択不可
      if (cardDestGoogle) cardDestGoogle.classList.remove("disabled");
      if (inputGoogle) inputGoogle.disabled = false;

      if (cardDestIcloud) cardDestIcloud.classList.add("disabled");
      if (inputIcloud) {
        inputIcloud.disabled = true;
        if (inputIcloud.checked) {
          if (inputGoogle) inputGoogle.checked = true;
        }
      }

      if (cardDestAsk) cardDestAsk.classList.remove("disabled");
      if (inputAsk) inputAsk.disabled = false;

      // 何も選択されていなければGoogleを選択
      if (!inputGoogle?.checked && !inputAsk?.checked) {
        if (inputGoogle) inputGoogle.checked = true;
      }
    } else if (provider === "icloud") {
      // iCloudのみ: Googleを選択不可
      if (cardDestIcloud) cardDestIcloud.classList.remove("disabled");
      if (inputIcloud) inputIcloud.disabled = false;

      if (cardDestGoogle) cardDestGoogle.classList.add("disabled");
      if (inputGoogle) {
        inputGoogle.disabled = true;
        if (inputGoogle.checked) {
          if (inputIcloud) inputIcloud.checked = true;
        }
      }

      if (cardDestAsk) cardDestAsk.classList.remove("disabled");
      if (inputAsk) inputAsk.disabled = false;

      // 何も選択されていなければiCloudを選択
      if (!inputIcloud?.checked && !inputAsk?.checked) {
        if (inputIcloud) inputIcloud.checked = true;
      }
    } else if (provider === "both") {
      // 両方: Google / iCloud / 毎回選択する すべて選択可能
      [cardDestGoogle, cardDestIcloud, cardDestAsk].forEach(card => card && card.classList.remove("disabled"));
      [inputGoogle, inputIcloud, inputAsk].forEach(input => input && (input.disabled = false));

      if (!inputGoogle?.checked && !inputIcloud?.checked && !inputAsk?.checked) {
        if (inputAsk) inputAsk.checked = true;
      }
    }
  }
}

/**
 * カレンダー連携設定モーダルを開く
 */
function openCalendarSettingsModal() {
  const form = elements.calendarSettingsForm;
  if (!form) return;

  const currentProvider = state.calendarSettings.calendarProvider || "both";
  const currentDest = state.calendarSettings.defaultCalendar || "ask";

  // プロバイダーラジオ反映
  const provRadio = form.querySelector(`input[name="calendarProvider"][value="${currentProvider}"]`);
  if (provRadio) provRadio.checked = true;

  // 追加先ラジオ反映
  const destRadio = form.querySelector(`input[name="defaultCalendar"][value="${currentDest}"]`);
  if (destRadio) destRadio.checked = true;

  // 選択肢の無効・有効化状態を更新
  updateDestinationOptionsInteractivity(currentProvider);

  elements.calendarSettingsModal.showModal();
}

/**
 * カレンダー連携設定を保存
 */
function saveCalendarSettings() {
  const form = elements.calendarSettingsForm;
  if (!form) return;

  const selectedProv = form.querySelector('input[name="calendarProvider"]:checked');
  const selectedDest = form.querySelector('input[name="defaultCalendar"]:checked');

  const provider = selectedProv ? selectedProv.value : "both";
  let defaultCal = "ask";

  if (provider === "none") {
    defaultCal = "ask"; // 連携しない場合はaskを規定値とする
  } else if (selectedDest && !selectedDest.disabled) {
    defaultCal = selectedDest.value;
  } else {
    // 選択肢がdisabledだった場合のフォールバック
    if (provider === "google") defaultCal = "google";
    else if (provider === "icloud") defaultCal = "icloud";
    else defaultCal = "ask";
  }

  state.calendarSettings.calendarProvider = provider;
  state.calendarSettings.defaultCalendar = defaultCal;

  try {
    localStorage.setItem(CALENDAR_SETTINGS_KEY, JSON.stringify({
      calendarProvider: state.calendarSettings.calendarProvider,
      defaultCalendar: state.calendarSettings.defaultCalendar
    }));
  } catch (e) {
    console.warn("Failed to save calendar settings to localStorage:", e);
  }

  updateSettingsIndicator();
  elements.calendarSettingsModal.close();

  const providerLabels = {
    google: "Google Calendar",
    icloud: "Apple / iCloud Calendar",
    both: "Google + iCloud の両方",
    none: "連携しない"
  };
  showToast(`⚙️ カレンダー設定を保存しました (${providerLabels[provider]})`);

  // カレンダー設定変更に伴い、カードの空き状況表示や重複判定を再描画
  renderEvents();
}

/**
 * eventsデータから開催年（西暦4桁）を一意・昇順で抽出
 */
function getAvailableEventYears() {
  const yearsSet = new Set();
  state.events.forEach(event => {
    if (event.date) {
      const y = event.date.substring(0, 4);
      if (/^\d{4}$/.test(y)) {
        yearsSet.add(y);
      }
    }
  });
  return Array.from(yearsSet).sort();
}

/**
 * 演題締切日までの残り日数を算出
 * @param {Object} event
 * @param {Date} [baseDate]
 * @returns {number|null} 残り日数 (負なら締切超過)
 */
function getDaysUntilAbstractDeadline(event, baseDate = new Date()) {
  if (!event.isConference) return null;
  const timeZone = getAbstractTimeZone(event);
  const deadline = registrationTimestamp(getCurrentAbstractDeadline(event.abstractSubmission), timeZone, true);
  const now = baseDate instanceof Date ? baseDate.getTime() : registrationTimestamp(baseDate, timeZone);
  if (deadline === null || now === null || !Number.isFinite(now)) return null;
  const calendarDay = timestamp => {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(timestamp)).map(p=>[p.type,p.value]));
    return Date.UTC(+parts.year,+parts.month-1,+parts.day);
  };
  return (calendarDay(deadline) - calendarDay(now)) / 86400000;
}

function getAbstractTimeZone(event) {
  return event.abstractSubmission?.timeZone || event.timeZone || event.registration?.timeZone || getEventVenue(event)?.timeZone || 'Asia/Tokyo';
}

// deadline remains the accepted baseline; currentDeadline supports future extension records.
function getCurrentAbstractDeadline(sub) { return sub?.deadline ?? sub?.currentDeadline ?? null; }

function formatAbstractDeadline(value, { showTime = true, showYear = false } = {}) {
  const date = parseAbstractDate(value);
  if (!date) return null;
  const time = showTime && typeof value === 'string' && value.match(/[ T](\d{2}):(\d{2})/);
  return `${showYear ? `${date.year}年` : ''}${date.month}月${date.day}日${time ? ` ${time[1]}:${time[2]}` : ''}`;
}

function formatCardDeadline(value, event, { showTime = true, rangeStart, rangeEnd } = {}) {
  const date = parseAbstractDate(value), eventDate = parseAbstractDate(event.date);
  const start = parseAbstractDate(rangeStart), end = parseAbstractDate(rangeEnd);
  // Keep years for a displayed range crossing years or a deadline more than a year
  // away from the event year. Ordinary advance deadlines need no year suffix.
  const showYear = Boolean(start && end && start.year !== end.year || date && eventDate && Math.abs(date.year - eventDate.year) > 1);
  return formatAbstractDeadline(value, { showTime, showYear });
}

function formatLegacyCardDeadline(text, event, { showTime = true } = {}) {
  return text.replace(/(\d{4})年(\d{1,2})月(\d{1,2})日(?:\s+(\d{2}:\d{2}))?|\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2})?/g, (match, year, month, day, time) => {
    const value = year ? `${year}-${month.padStart(2,'0')}-${day.padStart(2,'0')}${time ? ` ${time}` : ''}` : match;
    return formatCardDeadline(value, event, { showTime }) || match;
  });
}

// 日時付きの既存データも、締切日の暦日として比較する。
function parseAbstractDate(value) {
  const match = typeof value === "string" && value.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|[ T])/);
  if (!match) return null;
  const [, year, month, day] = match.map(Number);
  const timestamp = Date.UTC(year, month - 1, day);
  const date = new Date(timestamp);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return { year, month, day, timestamp };
}

// Compatibility projection only: never generate or persist inferred phases.
function getRegistrationPeriods(event) {
  const international = (event.registration?.type || event.conferenceRegion) === 'international';
  const fallbackLabel = international ? 'Early bird' : '事前参加登録';
  const legacy = event.earlyRegistrationDeadline || event.earlyBirdDeadline;
  const normalizedLegacy = typeof legacy === 'string' ? legacy.replace(/^(\d{4})年(\d{1,2})月(\d{1,2})日.*$/, (_, y, m, d) => `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`) : null;
  const periods = Array.isArray(event.registration?.periods) ? event.registration.periods :
    parseAbstractDate(normalizedLegacy) ? [{label: fallbackLabel, deadline: normalizedLegacy, advanceEligible: true}] : [];
  return periods.map(period => {
    const label = period.label || fallbackLabel;
    const category = period.category !== undefined ? period.category :
      /^(?:Early\s*bird|事前早期|早期)/i.test(label) ? 'early' :
      /^(?:Regular|事前通常)/i.test(label) ? 'regular' : /^(?:On[ -]?site|当日|直前・当日)/i.test(label) ? 'onsite' : null;
    const advanceEligible = period.advanceEligible !== undefined ? period.advanceEligible :
      category === 'onsite' ? false : ['early', 'regular'].includes(category) || /^(?:事前(?:参加)?登録|Advance|Pre.?registration)/i.test(label) ? true : null;
    return {...period, label, category, advanceEligible};
  });
}

function registrationTimestamp(value, timeZone = 'Asia/Tokyo', endOfDay = false) {
  if (!parseAbstractDate(value)) return null;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/);
  if (!match) return null;
  const [, y, m, d, hour, minute, second, offset] = match;
  if (hour && (+hour > 23 || +minute > 59 || +(second || 0) > 59)) return null;
  if (offset) { const timestamp = Date.parse(value); return Number.isFinite(timestamp) ? timestamp : null; }
  const wall = Date.UTC(+y, +m - 1, +d, hour ? +hour : endOfDay ? 23 : 0, hour ? +minute : endOfDay ? 59 : 0, hour ? +(second || 0) : endOfDay ? 59 : 0);
  try {
    const formatter = new Intl.DateTimeFormat('en-GB', {timeZone, year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
    let timestamp = wall;
    for (let i = 0; i < 3; i++) {
      const parts = Object.fromEntries(formatter.formatToParts(new Date(timestamp)).map(p => [p.type,p.value]));
      const displayed = Date.UTC(+parts.year,+parts.month-1,+parts.day,+parts.hour,+parts.minute,+parts.second);
      timestamp += wall - displayed;
    }
    const verified = Object.fromEntries(formatter.formatToParts(new Date(timestamp)).map(p=>[p.type,p.value]));
    if (Date.UTC(+verified.year,+verified.month-1,+verified.day,+verified.hour,+verified.minute,+verified.second) !== wall) return null;
    return timestamp + (!hour && endOfDay ? 999 : 0);
  } catch { return null; }
}

function getRegistrationState(event, reference = new Date()) {
  const timeZone = event.registration?.timeZone || 'Asia/Tokyo';
  let now = reference instanceof Date ? reference.getTime() : registrationTimestamp(reference, timeZone);
  const periods = getRegistrationPeriods(event).map(period => ({...period,
    startTimestamp: registrationTimestamp(period.start, timeZone),
    deadlineTimestamp: registrationTimestamp(period.deadline, timeZone, true)}));
  const advance = periods.filter(p => p.category !== 'onsite' && p.advanceEligible === true && p.deadlineTimestamp !== null);
  const next = advance.filter(p => p.deadlineTimestamp >= now).sort((a,b)=>a.deadlineTimestamp-b.deadlineTimestamp)[0] || null;
  const expired = advance.filter(p => p.deadlineTimestamp < now).sort((a,b)=>b.deadlineTimestamp-a.deadlineTimestamp)[0] || null;
  const remaining = periods.filter(p => (p.deadlineTimestamp === null || p.deadlineTimestamp >= now) && (p.startTimestamp !== null || p.deadlineTimestamp !== null));
  const active = remaining.filter(p=>p.startTimestamp===null||p.startTimestamp<=now);
  const fallback = (active.length ? active : remaining).sort((a,b)=>(a.startTimestamp??Infinity)-(b.startTimestamp??Infinity))[0] || null;
  const lastExpired = periods.filter(p=>p.deadlineTimestamp!==null&&p.deadlineTimestamp<now).sort((a,b)=>b.deadlineTimestamp-a.deadlineTimestamp)[0] || null;
  return {periods, next, expired, display: next || fallback || lastExpired || periods[0] || null, now};
}

function getRegistrationSortDeadline(event, today = new Date()) {
  const state = getRegistrationState(event, today);
  const period = state.next || state.expired;
  // Keep the existing numeric API; grouping uses the shared state, not this date value.
  return period ? parseAbstractDate(period.deadline).timestamp : null;
}

function renderRegistrationHtml(event, today = new Date()) {
  const defaultLabel = '事前参加登録';
  const legacy = event.earlyRegistrationDeadline || event.earlyBirdDeadline;
  const registrationState = getRegistrationState(event, today);
  const { display, expired, now } = registrationState;
  // 後に続く受付の期間を「事前参加登録」と書くと、事前登録の期間に見える。
  // 事前登録が終わった後は、その締切と、後期登録などの受付を公式の名称で分けて表示する。
  // 当日登録はどの学会にもあるのでカードでは省く(学会ごとのページには載せる)。
  const ownLabel = !!display && display.advanceEligible !== true && !!(expired || display.category === 'onsite');
  const omit = ownLabel && (display.category === 'onsite' || display.deadlineTimestamp !== null && display.deadlineTimestamp < now);
  const periods = !display ? null : ownLabel && expired ? omit ? [expired] : [expired, display] : [display];
  const rows = periods ? periods.map(period => {
    const formatDeadline = (value, options = {}) => formatCardDeadline(value, event, { ...options, rangeStart: period.startTimestamp > registrationState.now ? period.start : undefined, rangeEnd: period.deadline });
    const label = ownLabel && period === display ? period.label : defaultLabel;
    const deadline = parseAbstractDate(period.deadline);
    const start = parseAbstractDate(period.start);
    const closed = period.deadlineTimestamp !== null && period.deadlineTimestamp < registrationState.now;
    let value = '未定', urgent = false;
    if (closed) {
      value = `${formatDeadline(period.deadline, {showTime:false})} 締切済`;
    } else if (start && period.startTimestamp > registrationState.now) {
      value = `${formatDeadline(period.start)}開始${deadline ? `／${formatDeadline(period.deadline)}締切` : ''}`;
    } else if (deadline) {
      const days = getDaysUntilAbstractDeadline({isConference:true,timeZone:event.registration?.timeZone||'Asia/Tokyo',abstractSubmission:{deadline:period.deadline}},new Date(registrationState.now));
      urgent = days !== null && days >= 0 && days <= 30 && registrationState.next === period;
      value = ownLabel && start ? `受付中／${formatDeadline(period.deadline)}締切` : `${formatDeadline(period.deadline)} 締切`;
    } else if (start) {
      value = `${formatDeadline(period.start, { showTime: false })}開始`;
    }
    return { label, value, closed, urgent };
  }) : [{ label: defaultLabel, value: legacy && !/^(要確認|未確認)$/.test(legacy) ? formatLegacyCardDeadline(legacy, event, {showTime: !/締切済|受付終了/.test(legacy)}) : '未定', closed: /締切済|受付終了/.test(legacy || '') }];
  return rows.map(({ label, value, closed, urgent }) => `<div class="conf-item conf-registration-period"><span class="conf-label">${escapeHtml(label)}：</span><span class="conf-val registration-deadline${closed ? ' closed' : urgent ? ' urgent' : ''}">${escapeHtml(value)}</span></div>`).join('');
}

function getAbstractSubmissionState(event, baseDate = new Date()) {
  const sub = event.isConference ? event.abstractSubmission : null;
  const days = getDaysUntilAbstractDeadline(event, baseDate);
  const timeZone = getAbstractTimeZone(event);
  const deadlineTimestamp = registrationTimestamp(getCurrentAbstractDeadline(sub), timeZone, true);
  const now = baseDate instanceof Date ? baseDate.getTime() : registrationTimestamp(baseDate, timeZone);
  const status = deadlineTimestamp !== null && now !== null && deadlineTimestamp < now ? "closed" : sub?.status || "unknown";
  const urgency = status !== "open" || days === null || days > 30 ? "normal" :
    days === 0 ? "today" : days <= 7 ? "urgent" : "soon";
  return { status, days, urgency, isOpen: status === "open" };
}

function matchesAbstractFilter(event, condition, baseDate = new Date()) {
  const info = getAbstractSubmissionState(event, baseDate);
  if (!info.isOpen) return false;
  if (condition === "open") return true;
  const limit = condition === "deadline_30d" ? 30 : condition === "deadline_7d" ? 7 : null;
  return limit !== null && info.days !== null && info.days >= 0 && info.days <= limit;
}

function renderExternalLinkIconHtml() {
  return `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>`;
}

// 演題募集の表示は「状態 + 日時」に統一する（判定ロジックは getAbstractSubmissionState のまま）:
//   募集中: 受付中 ○月○日 ○:○○ 締切 / 未開始: 受付前 ○月○日 ○:○○ 開始 / 終了済み: 終了 / 情報未確認: 情報未確認
// 詳細URLがあるときは、状態表示のあとに外部リンクアイコンを付ける（「詳細」テキストリンクは出さない）。
function safeAbstractUrl(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? value : null;
  } catch { return null; }
}

function renderAbstractStatusHtml(kind, text, url) {
  const safe = safeAbstractUrl(url);
  if (safe) {
    return `<a href="${escapeHtml(safe)}" target="_blank" rel="noopener noreferrer" class="abstract-submit-link abstract-status-link abstract-link-${kind}${kind === 'open' ? ' abstract-open-link' : ''}" aria-label="${text}（外部サイトを開く）"><span>${text}</span>${renderExternalLinkIconHtml()}</a>`;
  }
  return kind === 'unknown' ? `<span class="abstract-unknown">${text}</span>` : `<span class="abstract-status-tag ${kind}">${text}</span>`;
}

// 情報未確認のときだけ、演題募集ページ → 大会公式サイトの順でリンク先を探す（従来どおり）。
function renderAbstractUnknownHtml(event) {
  const url = [event.abstractSubmission?.url, event.eventOfficialUrl].find(value => safeAbstractUrl(value));
  return renderAbstractStatusHtml('unknown', '情報未確認', url);
}

function renderAbstractSubmissionHtml(event, baseDate = new Date()) {
  const sub = event.abstractSubmission;
  if (!sub) {
    const legacy = event.abstractDeadline || '要確認';
    if (/受付終了|演題募集終了|締切済/.test(legacy)) {
      const rawDate = legacy.match(/\d{4}-\d{2}-\d{2}/)?.[0] || legacy.match(/(\d{4})年(\d{1,2})月(\d{1,2})日/)?.slice(1).map((v,i)=>i?v.padStart(2,'0'):v).join('-');
      const date = formatCardDeadline(rawDate, event, {showTime:false});
      return renderAbstractStatusHtml('closed', `${date ? date + ' ' : ''}締切済`, null);
    }
    if (/未定|未確認|不明|要確認/.test(legacy)) return renderAbstractUnknownHtml(event);
    return `<span class="deadline-highlight">${escapeHtml(formatLegacyCardDeadline(legacy, event))}</span>`;
  }
  const info = getAbstractSubmissionState(event, baseDate);
  const isClosed = info.status === "closed";
  const deadlineLabel = formatCardDeadline(getCurrentAbstractDeadline(sub), event, {showTime: !isClosed});
  const extensionLabel = sub.extended === true ? '（延長）' : '';
  if (isClosed) return renderAbstractStatusHtml('closed', `${deadlineLabel ? deadlineLabel + ' ' : ''}締切済${extensionLabel}`, sub.url);
  if (info.isOpen) {
    const parts = [renderAbstractStatusHtml('open', '受付中', sub.url)];
    if (deadlineLabel) {
      const urgent = info.days !== null && info.days <= 30;
      parts.push(`<span class="abstract-deadline${urgent ? ' urgent' : ''}">${escapeHtml(deadlineLabel)} 締切${extensionLabel}</span>`);
    }
    return parts.join(" ");
  }
  if (info.status === "upcoming") {
    const startLabel = sub.startDate ? formatCardDeadline(sub.startDate, event, {showTime: true}) : '';
    const parts = [renderAbstractStatusHtml('upcoming', '受付前', sub.url)];
    if (startLabel) parts.push(`<span class="abstract-start-date">${escapeHtml(startLabel)} 開始</span>`);
    else if (deadlineLabel) parts.push(`<span class="abstract-deadline">${escapeHtml(deadlineLabel)} 締切${extensionLabel}</span>`);
    return parts.join(" ");
  }
  // 状態が未確認: 日時が登録されている場合は、状態の横に併記する（状態そのものは確定させない）。
  const unknownHtml = renderAbstractUnknownHtml(event);
  return deadlineLabel ? `${unknownHtml} <span class="abstract-deadline">${escapeHtml(deadlineLabel)} 締切${extensionLabel}</span>` : unknownHtml;
}

/**
 * 今日の日付文字列 (YYYY-MM-DD) を取得
 * @returns {string}
 */
function getTodayString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * 学会が会期終了済みであるかを判定 (endDate < 今日)
 * 会期中、および終了日当日は false (未終了) を返す
 * @param {Object} event
 * @param {string} [todayStr]
 * @returns {boolean}
 */
function isConferenceEnded(event, todayStr = getTodayString()) {
  if (!event.isConference) return false;
  const targetEnd = event.endDate || event.date;
  if (!targetEnd) return false;
  return targetEnd < todayStr;
}

/**
 * フィルター項目のチェックボックス（チップUI）を動的生成
 */
function renderFilterOptions() {
  const companyContainer = document.getElementById("filter-company");
  const companyOptions = getCoSponsorCompanyOptions(state.events);
  companyContainer.innerHTML = companyOptions.length ? companyOptions.map(company => `
    <label class="chip-label">
      <input type="checkbox" name="company" value="${escapeHtml(company.id)}">
      <span class="chip-btn">${escapeHtml(company.shortName)} <span class="chip-count">(${company.count})</span></span>
    </label>
  `).join("") : '<span class="company-filter-empty">共催情報のある製薬会社はありません</span>';
  // 1. 開催年フィルター（eventsデータから動的抽出・昇順生成）
  const yearContainer = document.getElementById("filter-year");
  if (yearContainer) {
    const availableYears = getAvailableEventYears();
    yearContainer.innerHTML = availableYears.map(year => {
      const count = state.events.filter(e => e.date && e.date.startsWith(year)).length;
      const isChecked = state.filters.year.has(year);
      return `
        <label class="chip-label">
          <input type="checkbox" name="year" value="${escapeHtml(year)}" ${isChecked ? "checked" : ""}>
          <span class="chip-btn">
            ${escapeHtml(year)}年
            <span class="chip-count">(${count})</span>
          </span>
        </label>
      `;
    }).join("");
  }

  // 2. 演題募集フィルター（学会特有：募集中、30日以内、7日以内）
  const abstractContainer = document.getElementById("filter-abstractStatus");
  if (abstractContainer) {
    const today = new Date();
    const openCount = state.events.filter(e => matchesAbstractFilter(e, "open", today)).length;
    const d30Count = state.events.filter(e => matchesAbstractFilter(e, "deadline_30d", today)).length;
    const d7Count = state.events.filter(e => matchesAbstractFilter(e, "deadline_7d", today)).length;

    const abstractOptions = [
      { value: "open", label: "🟢 演題募集中", count: openCount },
      { value: "deadline_30d", label: "⏱️ 締切30日以内", count: d30Count },
      { value: "deadline_7d", label: "🔥 締切7日以内", count: d7Count }
    ];

    abstractContainer.innerHTML = abstractOptions.map(opt => {
      const isChecked = state.filters.abstractStatus.has(opt.value);
      return `
        <label class="chip-label">
          <input type="checkbox" name="abstractStatus" value="${opt.value}" ${isChecked ? "checked" : ""}>
          <span class="chip-btn">
            ${escapeHtml(opt.label)}
            <span class="chip-count">(${opt.count})</span>
          </span>
        </label>
      `;
    }).join("");
  }

  // 3. 専門領域・イベント種別・開催形式・地域フィルター
  Object.keys(FILTER_OPTIONS).forEach(key => {
    const container = document.getElementById(`filter-${key}`);
    if (!container) return;

    const items = FILTER_OPTIONS[key];
    container.innerHTML = items.map(val => {
      // 該当カテゴリに属するイベント件数を計算
      const count = state.events.filter(e => key === 'specialty' ? getEventSpecialties(e).includes(val) : e[key] === val).length;
      const displayLabel = key === 'specialty'
        ? getSpecialtyDisplayLabel(val)
        : (key === 'eventType' ? getEventTypeFilterLabel(val) : val);
      return `
        <label class="chip-label">
          <input type="checkbox" name="${key}" value="${val}">
          <span class="chip-btn">
            ${escapeHtml(displayLabel)}
            <span class="chip-count">(${count})</span>
          </span>
        </label>
      `;
    }).join("");
  });
}

/**
 * イベントリスナーのセットアップ
 */
function setupEventListeners() {
  // キーワード検索（リアルタイム）
  elements.keywordSearch.addEventListener("input", (e) => {
    state.filters.keyword = e.target.value.trim().toLowerCase();
    elements.clearSearchBtn.style.display = state.filters.keyword ? "block" : "none";
    saveFilterState();
    renderEvents();
  });

  elements.clearSearchBtn.addEventListener("click", () => {
    elements.keywordSearch.value = "";
    state.filters.keyword = "";
    elements.clearSearchBtn.style.display = "none";
    saveFilterState();
    renderEvents();
  });

  // チップ・チェックボックスの変更監視 (イベント委譲)
  document.getElementById("filter-sidebar").addEventListener("change", (e) => {
    if (e.target.type === "checkbox") {
      const groupName = e.target.name;
      const value = e.target.value;

      if (state.filters[groupName] instanceof Set) {
        if (e.target.checked) {
          state.filters[groupName].add(value);
        } else {
          state.filters[groupName].delete(value);
        }
        saveFilterState();
        renderEvents();
      }
    }
  });

  document.querySelector(".group-select-domestic").addEventListener("click", () => {
    const checkboxes = document.querySelectorAll('#filter-region input[type="checkbox"]');
    state.filters.region.clear();
    checkboxes.forEach(cb => {
      cb.checked = cb.value !== "海外";
      if (cb.checked) state.filters.region.add(cb.value);
    });
    document.querySelector('.group-select-all[data-target="region"]').textContent = "全選択";
    saveFilterState();
    renderEvents();
  });

  // 「全選択 / 全解除」トグル
  document.querySelectorAll(".group-select-all").forEach(btn => {
    btn.addEventListener("click", () => {
      const targetGroup = btn.getAttribute("data-target");
      const container = document.getElementById(`filter-${targetGroup}`);
      const checkboxes = container.querySelectorAll('input[type="checkbox"]');
      const allChecked = Array.from(checkboxes).every(cb => cb.checked);

      checkboxes.forEach(cb => {
        cb.checked = !allChecked;
        if (!allChecked) {
          state.filters[targetGroup].add(cb.value);
        } else {
          state.filters[targetGroup].delete(cb.value);
        }
      });
      btn.textContent = allChecked ? "全選択" : "解除";
      saveFilterState();
      renderEvents();
    });
  });

  // フィルター全リセット
  const handleResetFilters = () => {
    state.filters.keyword = "";
    elements.keywordSearch.value = "";
    elements.clearSearchBtn.style.display = "none";

    ["year", "specialty", "eventType", "abstractStatus", "format", "region", "company"].forEach(key => {
      state.filters[key].clear();
    });

    // スケジュール状況は全選択に戻す
    state.filters.scheduleStatus = new Set(["free", "partial_conflict", "conflict", "registered"]);
    state.filters.registeredOnly = false;
    state.filters.includeEndedConferences = false;
    state.sortBy = 'date-asc';
    clearSavedFilterState();
    if (elements.filterIncludeEnded) {
      elements.filterIncludeEnded.checked = false;
    }
    elements.toggleRegisteredFilter.classList.remove("active");
    elements.registeredOnlyBadge.style.display = "none";

    syncCheckboxesWithState();
    renderEvents();
    showToast("すべてのフィルター条件をリセットしました");
  };

  elements.resetFilterBtn.addEventListener("click", handleResetFilters);
  elements.emptyResetBtn.addEventListener("click", handleResetFilters);

  // ソート順変更
  elements.sortSelect.addEventListener("change", (e) => {
    state.sortBy = e.target.value;
    saveFilterState();
    renderEvents();
  });

  // 終了学会表示トグル
  if (elements.filterIncludeEnded) {
    elements.filterIncludeEnded.addEventListener("change", (e) => {
      state.filters.includeEndedConferences = e.target.checked;
      saveFilterState();
      renderEvents();
    });
  }

  // カレンダー登録済みのみトグル
  elements.toggleRegisteredFilter.addEventListener("click", () => {
    state.filters.registeredOnly = !state.filters.registeredOnly;
    elements.toggleRegisteredFilter.classList.toggle("active", state.filters.registeredOnly);
    elements.registeredOnlyBadge.style.display = state.filters.registeredOnly ? "inline-flex" : "none";
    saveFilterState();
    renderEvents();
  });

  elements.clearRegisteredFilter.addEventListener("click", () => {
    state.filters.registeredOnly = false;
    elements.toggleRegisteredFilter.classList.remove("active");
    elements.registeredOnlyBadge.style.display = "none";
    saveFilterState();
    renderEvents();
  });

  // モバイルメニュー開閉
  const toggleSidebar = (open) => {
    if (open && window.matchMedia('(min-width: 981px)').matches) {
      elements.keywordSearch.focus({ preventScroll: true });
      return;
    }
    elements.filterSidebar.classList.toggle("open", open);
    elements.filterBackdrop.classList.toggle("open", open);
    document.body.style.overflow = open ? "hidden" : "";
  };

  elements.mobileFilterBtn.addEventListener("click", () => toggleSidebar(true));
  elements.closeMobileFilter.addEventListener("click", () => toggleSidebar(false));
  elements.filterBackdrop.addEventListener("click", () => toggleSidebar(false));
  elements.applyMobileFilter.addEventListener("click", () => toggleSidebar(false));

  // モーダルダイアログ (カレンダー連携設定)
  if (elements.calendarSettingsBtn) {
    elements.calendarSettingsBtn.addEventListener("click", openCalendarSettingsModal);
  }
  if (elements.closeCalSettingsModal) {
    elements.closeCalSettingsModal.addEventListener("click", () => elements.calendarSettingsModal.close());
  }
  if (elements.dismissCalSettingsModal) {
    elements.dismissCalSettingsModal.addEventListener("click", () => elements.calendarSettingsModal.close());
  }
  if (elements.saveCalSettingsBtn) {
    elements.saveCalSettingsBtn.addEventListener("click", saveCalendarSettings);
  }

  // 利用するカレンダー変更時のリアルタイム連動（グレーアウト・選択肢無効化）
  if (elements.calendarSettingsForm) {
    elements.calendarSettingsForm.addEventListener("change", (e) => {
      if (e.target.name === "calendarProvider") {
        updateDestinationOptionsInteractivity(e.target.value);
      }
    });
  }

  // モーダルダイアログ (非表示にした学会の管理)
  document.getElementById("open-deadline-calendar")?.addEventListener("click", () => DeadlineCalendar.open());

  if (elements.openHiddenModalBtn) {
    elements.openHiddenModalBtn.addEventListener("click", () => {
      renderHiddenConferencesModal();
      if (elements.hiddenModal) elements.hiddenModal.showModal();
    });
  }
  if (elements.closeHiddenModalBtn) {
    elements.closeHiddenModalBtn.addEventListener("click", () => elements.hiddenModal.close());
  }
  if (elements.dismissHiddenModalBtn) {
    elements.dismissHiddenModalBtn.addEventListener("click", () => elements.hiddenModal.close());
  }
  if (elements.unhideAllBtn) {
    elements.unhideAllBtn.addEventListener("click", () => {
      unhideAllConferences();
    });
  }
  if (elements.hiddenConferencesList) {
    elements.hiddenConferencesList.addEventListener("click", (e) => {
      const restoreBtn = e.target.closest(".btn-restore-conf");
      if (restoreBtn) {
        const confId = restoreBtn.getAttribute("data-conference-id");
        if (confId) unhideConference(confId);
      }
    });
  }

  // モーダルダイアログ (マイ学会履歴)
  if (elements.conferenceHistoryBtn) {
    elements.conferenceHistoryBtn.addEventListener("click", openConferenceHistoryModal);
  }
  if (elements.sidebarHistoryBtn) {
    elements.sidebarHistoryBtn.addEventListener("click", openConferenceHistoryModal);
  }
  if (elements.closeHistoryModalBtn) {
    elements.closeHistoryModalBtn.addEventListener("click", closeConferenceHistoryModal);
  }
  if (elements.dismissHistoryModalBtn) {
    elements.dismissHistoryModalBtn.addEventListener("click", closeConferenceHistoryModal);
  }
  if (elements.conferenceHistoryContent) {
    elements.conferenceHistoryContent.addEventListener("click", (e) => {
      const cancelBtn = e.target.closest('[data-action="cancel-attended"]');
      if (cancelBtn) {
        const confId = cancelBtn.getAttribute("data-conference-id");
        if (confId) {
          setConferenceHistoryStatus(confId, "none");
        }
      }
    });
  }
}

/**
 * チェックボックスのUIを現在のStateと一致させる
 */
function syncCheckboxesWithState() {
  const sidebar = document.getElementById("filter-sidebar");
  sidebar.querySelectorAll('input[type="checkbox"]').forEach(cb => {
    const group = cb.name;
    if (state.filters[group] instanceof Set) {
      cb.checked = state.filters[group].has(cb.value);
    }
  });

  document.querySelectorAll(".group-select-all").forEach(btn => {
    const checkboxes = document.getElementById(`filter-${btn.getAttribute('data-target')}`).querySelectorAll('input[type="checkbox"]');
    btn.textContent = checkboxes.length && [...checkboxes].every(cb => cb.checked) ? '解除' : '全選択';
  });
  elements.keywordSearch.value = state.filters.keyword;
  elements.clearSearchBtn.style.display = state.filters.keyword ? 'block' : 'none';
  elements.sortSelect.value = state.sortBy;
  if (elements.filterIncludeEnded) elements.filterIncludeEnded.checked = state.filters.includeEndedConferences;
  elements.toggleRegisteredFilter.classList.toggle('active', state.filters.registeredOnly);
  elements.registeredOnlyBadge.style.display = state.filters.registeredOnly ? 'inline-flex' : 'none';
}

/**
 * ユーザーのカレンダー設定 (state.calendarSettings.calendarProvider) に基づいて
 * 各イベントの実効予定ステータスと重複リストを動的に算出
 * 
 * 戻り値:
 *  - statusKey: "free" | "partial_conflict" | "conflict" | "registered" | "unlinked"
 *  - badgeText: "🟢 空きあり" | "🟡 一部重複" | "🔴 重複" | "✓ カレンダー登録済み" | "" (未接続・未連携は全カード共通なので表示しない)
 *  - badgeClass: "free" | "partial_conflict" | "conflict" | "registered" | "unlinked"
 *  - isRegistered: boolean
 *  - conflicts: Array<{ providerLabel: "Google" | "iCloud", start: string, end: string, title: string }>
 */
const calendarAddsInProgress = new Set();
function computeEffectiveScheduleStatus(event) {
  if (calendarAddsInProgress.has(event.id)) return {statusKey: "unlinked", badgeClass: "unlinked", badgeText: "カレンダーに追加中…", isRegistered: false, isAdding: true, conflicts: []};
  const provider = state.calendarSettings.calendarProvider || "both";
  const google = typeof GoogleCalendar !== "undefined" ? GoogleCalendar.snapshot(event) : null;
  if (google?.state === "ready" && google.registered) return {statusKey: "registered", badgeClass: "registered", badgeText: "✓ カレンダー登録済み", isRegistered: true, conflicts: []};
  // Only an authenticated live adapter can supply availability to the public UI.
  // iCloud settings/ICS exports remain available, but its sample appointments are not a live source.
  if (!["google", "both"].includes(provider)) return {statusKey: "unlinked", badgeClass: "unlinked", badgeText: "", isRegistered: false, conflicts: []};
  if (google?.state !== "ready") {
    // 未接続・要再接続は全カードで同じなので、ヘッダーの表示(updateSettingsIndicator)だけで伝える。
    // 接続中の取得失敗はその時期の学会だけに起きるので、カードに表示する。
    const labels = {loading: "カレンダー確認中…", unknown: "開催日時・タイムゾーン要確認",
      error: typeof GoogleCalendar !== "undefined" && GoogleCalendar.connected() ? "予定を取得できません" : ""};
    return {statusKey: "unlinked", badgeClass: "unlinked", badgeText: labels[google?.state] || "", isRegistered: false, conflicts: []};
  }
  const busy = google.status === "busy", partial = google.status === "partial";
  const key = busy ? "conflict" : partial ? "partial_conflict" : "free";
  return {statusKey: key, badgeClass: key, badgeText: busy ? "🔴 重複" : partial ? "🟡 一部重複" : "🟢 空きあり", isRegistered: false, conflicts: google.conflicts};
}

// Retain the legacy provider/mock calculation for development and future migration only.
// Public cards, warnings and filters use computeEffectiveScheduleStatus above, never this helper.
function computeLegacyCalendarMockStatus(event) {
  if (calendarAddsInProgress.has(event.id)) return {statusKey: "unlinked", badgeClass: "unlinked", badgeText: "カレンダーに追加中…", isRegistered: false, isAdding: true, conflicts: []};
  const liveProvider = state.calendarSettings.calendarProvider || "both";
  const google = typeof GoogleCalendar !== "undefined" ? GoogleCalendar.snapshot(event) : null;
  if (google?.state === "ready" && google.registered) return {statusKey: "registered", badgeClass: "registered", badgeText: "✓ カレンダー登録済み", isRegistered: true, conflicts: []};
  if (typeof GoogleCalendar !== "undefined" && ["google", "both"].includes(liveProvider)) {
    if (google.state !== "ready") {
      const labels = {loading: "カレンダー確認中…", disconnected: "Google Calendar 未接続", error: "Google Calendarを再接続してください", unknown: "開催日時・タイムゾーン要確認"};
      return {statusKey: "unlinked", badgeClass: "unlinked", badgeText: labels[google.state], isRegistered: false,
        conflicts: liveProvider === "both" ? (event.calendarStatus?.icloud?.conflicts || []).map(c => ({providerLabel: "iCloud", ...c})) : []};
    }
    const icloud = liveProvider === "both" ? event.calendarStatus?.icloud : null;
    const busy = google.status === "busy" || icloud?.status === "busy";
    const partial = google.status === "partial" || icloud?.status === "partial";
    const key = busy ? "conflict" : partial ? "partial_conflict" : "free";
    return {statusKey: key, badgeClass: key, badgeText: busy ? "🔴 重複" : partial ? "🟡 一部重複" : "🟢 空きあり", isRegistered: false,
      conflicts: [...google.conflicts, ...(icloud?.conflicts || []).map(c => ({providerLabel: "iCloud", ...c}))]};
  }

  // カレンダー登録済みフラグ判定
  const isAdded = !!(event.calendarStatus?.isAdded || event.scheduleStatus === "registered");
  if (isAdded) {
    return {
      statusKey: "registered",
      badgeText: "✓ カレンダー登録済み",
      badgeClass: "registered",
      isRegistered: true,
      conflicts: []
    };
  }

  const provider = state.calendarSettings.calendarProvider || "both";

  // 1. 連携しない場合
  if (provider === "none") {
    return {
      statusKey: "unlinked",
      badgeText: "未連携",
      badgeClass: "unlinked",
      isRegistered: false,
      conflicts: []
    };
  }

  const gStatus = event.calendarStatus?.google?.status || "free";
  const gConflicts = event.calendarStatus?.google?.conflicts || [];

  const iStatus = event.calendarStatus?.icloud?.status || "free";
  const iConflicts = event.calendarStatus?.icloud?.conflicts || [];

  let effectiveStatus = "free";
  const combinedConflicts = [];

  if (provider === "google") {
    effectiveStatus = gStatus;
    gConflicts.forEach(c => combinedConflicts.push({ providerLabel: "Google", ...c }));
  } else if (provider === "icloud") {
    effectiveStatus = iStatus;
    iConflicts.forEach(c => combinedConflicts.push({ providerLabel: "iCloud", ...c }));
  } else {
    // "both" (Google + iCloud の両方)
    // どちらかbusy → busy(重複)
    // どちらかpartial → partial(一部重複)
    // 両方free → free(空きあり)
    if (gStatus === "busy" || iStatus === "busy") {
      effectiveStatus = "busy";
    } else if (gStatus === "partial" || iStatus === "partial") {
      effectiveStatus = "partial";
    } else {
      effectiveStatus = "free";
    }

    gConflicts.forEach(c => combinedConflicts.push({ providerLabel: "Google", ...c }));
    iConflicts.forEach(c => combinedConflicts.push({ providerLabel: "iCloud", ...c }));
  }

  if (effectiveStatus === "busy") {
    return {
      statusKey: "conflict",
      badgeText: "🔴 重複",
      badgeClass: "conflict",
      isRegistered: false,
      conflicts: combinedConflicts
    };
  } else if (effectiveStatus === "partial") {
    return {
      statusKey: "partial_conflict",
      badgeText: "🟡 一部重複",
      badgeClass: "partial_conflict",
      isRegistered: false,
      conflicts: combinedConflicts
    };
  } else {
    return {
      statusKey: "free",
      badgeText: "🟢 空きあり",
      badgeClass: "free",
      isRegistered: false,
      conflicts: []
    };
  }
}

/**
 * フィルタリング & ソートの計算
 */
function shouldHideEndedEvent(event, todayStr, viewMode) {
  if (viewMode === 'calendar') {
    const end = event.endDate || event.date;
    return !!(end && end < todayStr && (!event.date || event.date < '2026-10-01'));
  }
  return !state.filters.includeEndedConferences && isConferenceEnded(event, todayStr);
}

function getFilteredEvents(ignoreCalendar = false, viewMode = typeof OphthalCalendarView !== "undefined" ? OphthalCalendarView.getMode() || 'list' : 'list') {
  const todayStr = getTodayString();
  const registrationReference = new Date();
  const registrationSortStates = new Map();
  const registrationForSort = event => {
    if (!registrationSortStates.has(event)) registrationSortStates.set(event, getRegistrationState(event, registrationReference));
    return registrationSortStates.get(event);
  };
  return state.events.filter(event => {
    // 月間カレンダーは2026年10月以降の履歴を維持。その他は従来の終了学会フィルタ。
    if (shouldHideEndedEvent(event, todayStr, viewMode)) return false;

    // 非表示にした学会の除外（「参加予定：なし」）
    if (event.isConference && state.hiddenConferences.has(event.id)) {
      return false;
    }

    // 学会関連セミナー（ランチョン・モーニング・共催等）の表示制御:
    // parentConferenceId が設定されている場合、対応する学会が「参加予定」でなければ一覧から除外
    if (event.parentConferenceId) {
      // 関連セミナーの公開を一時停止。データと従来の参加予定連動処理は再開用に保持する。
      if (!RELATED_SEMINARS_ENABLED) return false;
      if (!state.attendingConferences.has(event.parentConferenceId)) {
        return false;
      }
      // 親学会が終了して非表示になっている場合は関連セミナーも非表示
      const parentConf = state.events.find(e => e.id === event.parentConferenceId);
      if (parentConf && shouldHideEndedEvent(parentConf, todayStr, viewMode)) return false;
    }

    const effective = computeEffectiveScheduleStatus(event);

    // 登録済み限定フィルター
    if (!ignoreCalendar && state.filters.registeredOnly && !effective.isRegistered) {
      return false;
    }

    // 開催年フィルター (複数年選択時はOR、未選択時は全年表示)
    if (state.filters.year.size > 0) {
      const eventYear = event.date ? event.date.substring(0, 4) : "";
      if (!state.filters.year.has(eventYear)) {
        return false;
      }
    }

    // キーワード検索（タイトル、サブタイトル、診療科、主催、単位、重複タイトル、タグなど）
    if (state.filters.keyword && !ignoreCalendar) {
      const q = state.filters.keyword;
      const conflictText = effective.conflicts.map(c => `${c.providerLabel} ${c.title}`).join(" ");
      const combined = `${event.title} ${event.subtitle} ${getEventSpecialties(event).flatMap(value => [value, getSpecialtyDisplayLabel(value)]).join(" ")} ${event.sponsor} ${event.credits} ${event.region} ${event.tags.join(" ")} ${conflictText}`.toLowerCase();
      if (!combined.includes(q)) return false;
    }

    // 専門領域
    if (state.filters.specialty.size > 0 && !getEventSpecialties(event).some(value => state.filters.specialty.has(value))) {
      return false;
    }

    // イベント種別
    if (state.filters.eventType.size > 0 && !state.filters.eventType.has(event.eventType)) {
      return false;
    }

    // 演題募集フィルター (学会対象: 複数選択時はOR、未選択時は全件)
    if (state.filters.abstractStatus.size > 0) {
      if (![...state.filters.abstractStatus].some(condition => matchesAbstractFilter(event, condition, registrationReference))) return false;
    }

    // 開催形式
    if (state.filters.format.size > 0 && !state.filters.format.has(event.format)) {
      return false;
    }

    // 地域
    if (state.filters.region.size > 0 && !state.filters.region.has(event.region)) {
      return false;
    }

    if (!matchesCoSponsorCompanies(event, state.filters.company, state.events)) {
      return false;
    }

    // 予定空き状況（未連携の場合は除外しない）
    if (!ignoreCalendar && effective.statusKey !== "unlinked") {
      if (state.filters.scheduleStatus.size > 0 && !state.filters.scheduleStatus.has(effective.statusKey)) {
        return false;
      }
    }

    return true;
  }).sort((a, b) => {
    if (state.sortBy === "date-asc") {
      return new Date(a.date) - new Date(b.date);
    } else if (state.sortBy === "registration-deadline-asc") {
      const registrationA = registrationForSort(a), registrationB = registrationForSort(b);
      const group = registration => registration.next ? 0 : registration.expired ? 1 : 2;
      if (group(registrationA) !== group(registrationB)) return group(registrationA) - group(registrationB);
      const deadlineA = (registrationA.next || registrationA.expired)?.deadlineTimestamp ?? null;
      const deadlineB = (registrationB.next || registrationB.expired)?.deadlineTimestamp ?? null;
      if (deadlineA !== deadlineB) return group(registrationA) === 1 ? deadlineB - deadlineA : deadlineA - deadlineB;
      return new Date(a.date) - new Date(b.date);
    } else if (state.sortBy === "abstract-deadline-asc") {
      const deadlineA = parseAbstractDate(getCurrentAbstractDeadline(a.abstractSubmission))?.timestamp ?? Infinity;
      const deadlineB = parseAbstractDate(getCurrentAbstractDeadline(b.abstractSubmission))?.timestamp ?? Infinity;
      if (deadlineA !== deadlineB) return deadlineA - deadlineB;
      return new Date(a.date) - new Date(b.date);
    } else if (state.sortBy === "title-asc") {
      return a.title.localeCompare(b.title, "ja");
    }
    return 0;
  });
}

/**
 * イベントカード一覧のレンダリング
 */
function renderEvents() {
  if (typeof GoogleCalendar !== "undefined" && ["google", "both"].includes(state.calendarSettings.calendarProvider)) GoogleCalendar.ensure(getFilteredEvents(true));
  const filtered = getFilteredEvents();
  if (typeof OphthalCalendarView !== "undefined") OphthalCalendarView.sync(filtered);

  // 件数表示
  elements.eventCount.textContent = filtered.length;
  elements.mobileResultCount.textContent = filtered.length;

  // アクティブ条件タグ
  renderActiveFilterChips();

  if (filtered.length === 0) {
    elements.eventList.innerHTML = "";
    elements.emptyState.style.display = "flex";
    return;
  }

  elements.emptyState.style.display = "none";
  elements.eventList.innerHTML = filtered.map(event => createEventCardHtml(event)).join("");

  // カード内アクションボタンのリスナー紐付け
  attachCardActionListeners();
}

/**
 * 適用中フィルタータグの描画
 */
let activeFilterChipOrder = [];
function renderActiveFilterChips() {
  const chips = [];
  state.filters.company.forEach(id => {
    const company = COMPANY_MASTER.find(company => company.id === id);
    chips.push({ group: "company", label: `共催: ${company?.shortName || id}`, value: id });
  });

  if (state.filters.keyword) {
    chips.push({ group: "keyword", label: `検索: "${state.filters.keyword}"`, value: "" });
  }

  // 開催年
  if (state.filters.year.size > 0) {
    state.filters.year.forEach(yr => {
      chips.push({ group: "year", label: `年: ${yr}年`, value: yr });
    });
  }

  // 演題募集状況 (学会)
  if (state.filters.abstractStatus.size > 0) {
    const abstractLabels = {
      open: "🟢 演題募集中",
      deadline_30d: "⏱️ 締切30日以内",
      deadline_7d: "🔥 締切7日以内"
    };
    state.filters.abstractStatus.forEach(val => {
      chips.push({ group: "abstractStatus", label: abstractLabels[val] || val, value: val });
    });
  }

  ["specialty", "eventType", "format", "region"].forEach(group => {
    state.filters[group].forEach(val => {
      chips.push({ group, label: group === 'specialty' ? getSpecialtyDisplayLabel(val) : group === 'eventType' ? getEventTypeFilterLabel(val) : val, value: val });
    });
  });

  // スケジュール状況が一部のみ絞り込まれている場合
  const statusLabels = {
    free: "🟢 空きあり",
    partial_conflict: "🟡 一部重複",
    conflict: "🔴 重複",
    registered: "✓ 登録済み"
  };
  if (state.filters.scheduleStatus.size > 0 && state.filters.scheduleStatus.size < 4) {
    state.filters.scheduleStatus.forEach(val => {
      chips.push({ group: "scheduleStatus", label: statusLabels[val], value: val });
    });
  }

  // 終了した学会も表示
  if (state.filters.includeEndedConferences) {
    chips.push({ group: "includeEndedConferences", label: "終了した学会も表示", value: "true" });
  }

  const chipKey = chip => JSON.stringify([chip.group, chip.value]);
  const activeKeys = new Set(chips.map(chipKey));
  activeFilterChipOrder = activeFilterChipOrder.filter(key => activeKeys.has(key));
  chips.forEach(chip => {
    const key = chipKey(chip);
    if (!activeFilterChipOrder.includes(key)) activeFilterChipOrder.push(key);
  });
  chips.sort((a, b) => activeFilterChipOrder.indexOf(chipKey(a)) - activeFilterChipOrder.indexOf(chipKey(b)));

  if (chips.length === 0) {
    elements.activeFilterChips.innerHTML = "";
    return;
  }

  elements.activeFilterChips.innerHTML = chips.map(chip => `
    <span class="active-filter-badge">
      <strong>${escapeHtml(chip.label)}</strong>
      <button class="badge-remove" data-group="${chip.group}" data-value="${escapeHtml(chip.value)}" aria-label="解除">&times;</button>
    </span>
  `).join("");

  elements.activeFilterChips.querySelectorAll(".badge-remove").forEach(btn => {
    btn.addEventListener("click", () => {
      const grp = btn.getAttribute("data-group");
      const val = btn.getAttribute("data-value");

      if (grp === "keyword") {
        state.filters.keyword = "";
        elements.keywordSearch.value = "";
        elements.clearSearchBtn.style.display = "none";
      } else if (grp === "includeEndedConferences") {
        state.filters.includeEndedConferences = false;
        if (elements.filterIncludeEnded) elements.filterIncludeEnded.checked = false;
      } else if (state.filters[grp]) {
        state.filters[grp].delete(val);
        const cb = document.querySelector(`input[name="${grp}"][value="${val}"]`);
        if (cb) cb.checked = false;
      }
      saveFilterState();
      renderEvents();
    });
  });
}

/**
 * イベントの日付バッジ情報（単日または複数日の会期表示）を生成
 */
function formatEventDateBadge(event) {
  const startDate = new Date(event.date);
  const startYear = startDate.getFullYear();
  const yearText = Number.isFinite(startYear) && startYear !== Number(getTodayString().slice(0, 4)) ? `${startYear}年` : "";
  const startM = startDate.getMonth() + 1;
  const startD = startDate.getDate();
  const startW = WEEKDAYS[startDate.getDay()];

  // 終了日が未指定、または開始日と同じ（単日イベント）
  if (!event.endDate || event.endDate === event.date) {
    return {
      yearText,
      dateText: `${startM}/${startD}`,
      weekdayText: `(${startW})`
    };
  }

  // 複数日イベント（学会など）
  const endDate = new Date(event.endDate);
  const endM = endDate.getMonth() + 1;
  const endD = endDate.getDate();
  const endW = WEEKDAYS[endDate.getDay()];

  let dateText = "";
  if (startM === endM) {
    // 同一月内の会期: 例 "10/22–25"
    dateText = `${startM}/${startD}–${endD}`;
  } else {
    // 月をまたぐ会期: 例 "10/30–11/2"
    dateText = `${startM}/${startD}–${endM}/${endD}`;
  }

  // 曜日表示: 開始日と終了日の両方を表示 (例: "(木)–(日)")
  const weekdayText = `(${startW})–(${endW})`;

  return {
    yearText,
    dateText,
    weekdayText
  };
}

/**
 * 実在会場であるかを判定（「未定」「オンライン」等の非実在会場を除外）
 * @param {string} venue 
 * @returns {boolean}
 */
function isPhysicalVenue(venue) {
  if (!venue || typeof venue !== "string") return false;
  const v = venue.trim();
  if (!v || v === "未定" || v.includes("未定")) return false;
  if (
    v.startsWith("Web会議システム") ||
    v.startsWith("Zoom") ||
    v === "オンライン" ||
    v === "Web" ||
    v === "オンライン開催" ||
    v.includes("要確認")
  ) {
    return false;
  }
  return true;
}

/**
 * 会場名をGoogle Maps検索用ハイパーリンクとしてレンダリング
 * @param {Object} event 
 * @returns {string} HTML string
 */
function formatVenueDisplayName(event, name) {
  if (typeof name !== 'string') return name;
  const master = getEventVenue(event);
  const country = master?.country || String(event.cityCountry || '').split(/[/／]/)[1]?.trim() || '';
  if (/^(日本|Japan|JP)$/i.test(country)) return name;
  const overseas = event.region === '海外' || event.conferenceRegion === 'international' ||
    (country && !/^(日本|Japan|JP)$/i.test(country));
  if (!overseas) return name;
  const parts = name.split(/[,，]/).map(part => part.trim());
  if (/^(米国|アメリカ|アメリカ合衆国|USA|US|United States)$/i.test(country) && parts.length > 1 &&
      /^(AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC)$/.test(parts.at(-1))) parts.pop();
  if (parts.length > 1) {
    const city = parts.at(-1).toLowerCase().replace(/\s+/g, ' ');
    const venueName = parts.slice(0, -1).join(', ').toLowerCase().replace(/\s+/g, ' ');
    if (city && (' ' + venueName + ' ').includes(' ' + city + ' ')) parts.pop();
  }
  return parts.join(', ');
}

function renderVenueHtml(event) {
  const venues = Array.isArray(event.venues) ? event.venues.filter(v=>v && typeof v.name==='string' && v.name.trim()) : [];
  if (venues.length) {
    const links = venues.map(venue => {
      let url;
      try { const candidate=new URL(venue.mapUrl); if(candidate.protocol==='https:'&&!candidate.username&&!candidate.password&&
        (candidate.hostname==='maps.app.goo.gl'||(/^(?:www\.|maps\.)?google\.(?:com|co\.jp)$/.test(candidate.hostname)&&(candidate.hostname.startsWith('maps.')||candidate.pathname.startsWith('/maps')))))url=candidate.href; } catch {}
      return `<span class="venue-item">${url && isPhysicalVenue(venue.name) ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" class="venue-map-link" title="Googleマップで場所を表示">${escapeHtml(formatVenueDisplayName(event, venue.name))}</a>` : renderVenueHtml({...event, venues:undefined, venueId:undefined, venue:venue.name})}</span>`;
    });
    return `<span class="venue-links${venues.length>1?' multiple-venues':''}">${links.join('')}</span>`;
  }
  const masterVenue = getEventVenue(event);
  const venue = getEventVenueName(event);
  if (!isPhysicalVenue(venue)) {
    return escapeHtml(venue || "");
  }

  // 検索語の組み立て: 会場名 + 開催都市
  // 配信併記（例: " / Web同時配信", " / オンライン中継"）を検索語から除去して精度を向上
  const cleanVenue = venue.replace(/\s*\/\s*(?:Web|オンライン|ライブ).*$/, "").trim();

  let city = "";
  if (event.cityCountry && typeof event.cityCountry === "string" && !event.cityCountry.includes("未定")) {
    city = event.cityCountry.split("/")[0].trim();
  }

  let searchQuery = cleanVenue;
  // 会場名に都市名がまだ含まれていなければ都市名を付与（例: "高知県立県民文化ホール グリーンホール 高知市（高知県）"）
  if (city) {
    const rawCityName = city.replace(/（.*）/, "").trim();
    if (!cleanVenue.includes(rawCityName)) {
      searchQuery = `${cleanVenue} ${city}`;
    }
  }

  const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(masterVenue?.googleMaps.searchQuery || searchQuery)}`;

  return `<a href="${mapUrl}" target="_blank" rel="noopener noreferrer" class="venue-map-link" title="Googleマップで場所を表示">${escapeHtml(formatVenueDisplayName(event, venue))}</a>`;
}

/**
 * 1件の眼科イベントカードHTML生成
 */
/** Shared Google/iCloud display. All-day endDate is inclusive after provider normalization. */
function formatCalendarConflictTime(conflict, event = {}) {
  const shortDate = parts => `${parts.month}/${parts.day}`;
  const sameDate = (a, b) => a.year === b.year && a.month === b.month && a.day === b.day;
  const dateParts = value => {
    const timestamp = parseEventDate(value);
    if (timestamp === null) return null;
    const date = new Date(timestamp);
    return {year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate()};
  };
  if (conflict.allDay) {
    const start = dateParts(conflict.startDate || event.date);
    const end = dateParts(conflict.endDate || conflict.startDate || event.date);
    if (!start || !end) return "終日";
    return `${shortDate(start)}${sameDate(start, end) ? "" : `–${shortDate(end)}`} 終日`;
  }
  const endpoint = (side, fallback) => {
    const timestamp = conflict[`${side}Timestamp`];
    if (Number.isFinite(timestamp)) {
      const parts = getZonedTimeParts(timestamp, getTimeZoneFormatter("Asia/Tokyo"));
      return {...parts, clock: `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`};
    }
    const match = String(conflict[side] || "").match(/^(?:(\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2})\s+)?(\d{1,2}:\d{2})$/);
    if (!match) return null;
    let date = conflict[`${side}Date`] || match[1] || fallback;
    if (/^\d{1,2}\/\d{1,2}$/.test(date || "")) {
      const [month, day] = date.split("/");
      date = `${event.date?.slice(0, 4)}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
    }
    const parts = dateParts(date);
    return parts ? {...parts, clock: match[2]} : null;
  };
  const start = endpoint("start", event.date);
  const fallbackEnd = start ? `${start.year}-${String(start.month).padStart(2, "0")}-${String(start.day).padStart(2, "0")}` : event.date;
  const end = endpoint("end", fallbackEnd);
  if (!start || !end) return `${conflict.start || ""}–${conflict.end || ""}`;
  return sameDate(start, end) ? `${start.clock}–${end.clock}` : `${shortDate(start)} ${start.clock}–${shortDate(end)} ${end.clock}`;
}

function shouldDisplayEventTime(event) {
  if (!event || !event.time) return false;
  // Conference overview cards omit daily hours unless explicitly opted in.
  if (event.isConference && event.showConferenceTime !== true) return false;
  const time = String(event.time).trim();
  if (!time) return false;
  // 開始時刻または具体的な時刻情報があるイベント（例: "09:00 - 17:00", "19:00 - 20:30", "08:00 - 17:30 (現地時間)", "09:00 - 18:00 (全日程)" など）
  if (/\d{1,2}:\d{2}|\d{1,2}時/.test(time)) return true;
  // 時刻情報がない学会・研究会（"全日程", "現地時間"のみ, "未定", "要確認" などは非表示）
  return false;
}

function renderEventTimeHtml(event) {
  const rows = getEventJapanTimes(event);
  if (!rows.length) return escapeHtml(event.time || "");
  const localTime = event.time.replace(/\s*[（(]現地時間[）)]\s*$/, "") + "（現地時間）";
  const sameEveryDay = rows.every(row => row.text === rows[0].text);
  const japanTimes = sameEveryDay ? `<span class="japan-time">${escapeHtml(rows[0].text)}</span>` :
    rows.map(row => `<span class="japan-time">${escapeHtml(row.date)}：${escapeHtml(row.text)}</span>`).join("");
  return `<span class="event-time-zones"><span class="local-time">${escapeHtml(localTime)}</span>${japanTimes}</span>`;
}

function getEventCreditLabel(event) {
  const units = event.creditUnits;
  if (typeof units !== "number" || !Number.isFinite(units) || units < 0) return "";
  const credits = typeof event.credits === "string" ? event.credits.trim().replace(/\s*[/／]\s*専門医制度認定(?=\s*(?:[/／]|$))/g, '') : "";
  if (!credits || /未定|未確認|不明|要確認/.test(credits)) return `${units}単位`;
  if (/\d+(?:\.\d+)?\s*単位/.test(credits)) return credits.replace(/\d+(?:\.\d+)?\s*単位/, `${units}単位`);
  const scheme = credits.replace(/(?:認定)?単位(?:情報)?$/, "").trim();
  return `${scheme ? scheme + " " : ""}${units}単位`;
}

function getEventDescriptionDisplayText(event) {
  const description = event.description || '';
  const international = event.isConference && (event.conferenceRegion === 'international' || event.eventType === '海外学会');
  return international && description.endsWith('。') ? description.slice(0, -1) : description;
}

function shouldDisplayEventFormat(event) {
  return !(event.isConference && ['現地', 'onsite'].includes(String(event.format || '').trim().toLowerCase()));
}

function getConferenceChairDisplayLabel(event) {
  const original = event.conferenceChair || '';
  if (!event.isConference) return original;
  // Split between chair entries, never inside a multiple-affiliation parenthesis.
  const entries = original.split(/(?<=）)\s*[／/]\s*/);
  if (entries.length < 2) return original;
  const title = (event.title || '').replace(/\s/g, '');
  const chairs = entries.map(entry => {
    const match = entry.match(/^(.+?)[:：]\s*(.+（[^）]+）)$/);
    if (!match) return null;
    const position = title.indexOf(match[1].replace(/\s/g, ''));
    return position < 0 ? null : { position, label: match[2] };
  });
  if (chairs.some(chair => !chair)) return original;
  return chairs.sort((a, b) => a.position - b.position).map(chair => chair.label).join('・');
}

function renderConferenceTitleHtml(event) {
  const title = escapeHtml(event.title);
  if (!event.isConference || !/^第\s*[0-9０-９]+\s*回/.test(event.title)) return title;
  return title.replace(/・(?=\s*第\s*[0-9０-９]+\s*回)/g, '・<br class="joint-conference-title-break">');
}

function createEventCardHtml(event, { showConferenceTags = false } = {}) {
  const creditLabel = getEventCreditLabel(event);
  const dateBadgeInfo = formatEventDateBadge(event);
  const effective = computeEffectiveScheduleStatus(event);

  // 形式スタイル
  const formatMap = {
    "Web": "web",
    "現地": "onsite",
    "ハイブリッド": "hybrid"
  };
  const formatClass = formatMap[event.format] || "";

  // 重複情報の表示HTML（未連携・空きあり・登録済みの場合は表示しない）
  let conflictAlertHtml = "";
  if (effective.conflicts.length > 0) {
    const isFullConflict = effective.statusKey === "conflict";
    const alertBoxClass = isFullConflict ? "full" : "partial";
    const multiDay = event.endDate && event.endDate !== event.date;
    const alertTitle = multiDay ? "会期中に予定あり" : isFullConflict ? "予定と重複しています:" : "予定と一部重複しています:";

    const conflictLinesHtml = (multiDay ? effective.conflicts.slice(0, 3) : effective.conflicts).map(c => `
      <div class="conflict-item-line">
        <span class="conflict-provider-tag ${c.providerLabel === 'Google' ? 'google' : 'icloud'}">${escapeHtml(c.providerLabel)}</span>
        <span>${escapeHtml(formatCalendarConflictTime(c, event))} <strong>${escapeHtml(c.title)}</strong></span>
      </div>
    `).join("");

    conflictAlertHtml = `
      <div class="conflict-alert-box ${alertBoxClass}">
        <svg class="conflict-alert-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          ${isFullConflict ? `
            <circle cx="12" cy="12" r="10"></circle>
            <line x1="15" y1="9" x2="9" y2="15"></line>
            <line x1="9" y1="9" x2="15" y2="15"></line>
          ` : `
            <circle cx="12" cy="12" r="10"></circle>
            <line x1="12" y1="8" x2="12" y2="12"></line>
            <line x1="12" y1="16" x2="12.01" y2="16"></line>
          `}
        </svg>
        <div class="conflict-alert-content">
          <span class="conflict-alert-title">${alertTitle}</span>
          ${conflictLinesHtml}
          ${multiDay && effective.conflicts.length > 3 ? `<span>ほか${effective.conflicts.length - 3}件</span>` : ""}
        </div>
      </div>
    `;
  }

  // 学会参加予定ステータス（あり・なし・未選択）
  const isConferenceAttending = event.isConference && state.attendingConferences.has(event.id);
  const isConferenceHidden = event.isConference && state.hiddenConferences.has(event.id);
  const isConferenceEndedEvent = event.isConference && isConferenceEnded(event);

  // 学会参加履歴ステータス（参加した・参加しなかった・未選択）
  const historyRecord = event.isConference ? state.conferenceHistory.get(event.id) : null;
  const historyStatus = historyRecord ? historyRecord.status : "none";
  const isAttended = historyStatus === "attended";
  const isNotAttended = historyStatus === "not_attended";

  // 学会（国内学会・国際学会）特有の表示ブロック
  const hasTopConferenceClassification = Boolean(event.isConference && (event.conferenceCategory || event.conferenceRegion));
  let conferenceBlockHtml = "";
  if (event.isConference) {
    conferenceBlockHtml = `
      <div class="conference-special-box">
        ${isConferenceEndedEvent ? `
        <!-- 会期終了後: 参加実績記録（参加した／参加しなかった 排他2択）バー -->
        <div class="conf-attendance-bar conf-history-record-bar ${isAttended ? 'history-attended' : ''}">
          <div class="conf-attendance-label-wrap">
            <span class="conf-attendance-main-text">参加しましたか？</span>
            <span class="conf-attendance-hint">（マイ学会履歴に記録）</span>
          </div>

          <div class="conf-choice-group" role="group" aria-label="学会参加実績の選択">
            <button type="button" 
              class="conf-choice-btn choice-attended ${isAttended ? 'active' : ''}" 
              data-action="record-history" 
              data-history-choice="attended" 
              data-conference-id="${escapeHtml(event.id)}" 
              aria-pressed="${isAttended ? 'true' : 'false'}"
              title="${isAttended ? '参加記録を解除' : '参加した（マイ学会履歴に記録）'}">
              <span class="choice-dot"></span>
              <span class="choice-text">参加した</span>
            </button>

            <button type="button" 
              class="conf-choice-btn choice-not-attended ${isNotAttended ? 'active' : ''}" 
              data-action="record-history" 
              data-history-choice="not_attended" 
              data-conference-id="${escapeHtml(event.id)}" 
              aria-pressed="${isNotAttended ? 'true' : 'false'}"
              title="${isNotAttended ? '記録を解除' : '参加しなかった'}">
              <span class="choice-dot"></span>
              <span class="choice-text">参加しなかった</span>
            </button>
          </div>

          ${isAttended ? '<span class="conf-attended-active-tag">✓ 参加履歴に記録済み</span>' : ''}
        </div>
        ` : ''}

        <div class="conf-item conf-item-full">
          <span class="conf-label">会期:</span>
          <span class="conf-val">${escapeHtml(event.period || event.date)}</span>
        </div>
        <div class="conf-item conf-item-full">
          <span class="conf-label conf-city-label">${getEventCityDisplay(event).label === "開催都市・国" ? '<span class="city-label-full">開催都市・国：</span><span class="city-label-mobile">都市：</span>' : `${getEventCityDisplay(event).label}：`}</span>
          <span class="conf-val">${escapeHtml(getEventCityDisplay(event).value)}</span>
        </div>
        ${event.conferenceChair ? `<div class="conf-item conf-item-full"><span class="conf-label">会長:</span><span class="conf-val">${escapeHtml(getConferenceChairDisplayLabel(event))}</span></div>` : ''}
        ${event.conferenceCategory || event.conferenceRegion ? `
        <div class="conf-item conf-item-full">
          <span class="conf-label">学会分類:</span>
          <span class="conf-val conf-classification-val">
            <span class="conf-category-badge region">${getEventTypeDisplayLabel(event.conferenceRegion === 'international' ? '海外学会' : '国内学会')}</span>
            ${event.conferenceCategory ? `<span class="conf-category-badge category">${escapeHtml(getConferenceCategoryDisplayLabel(event.conferenceCategory))}</span>` : ''}
            ${getEventSpecialties(event).filter(value => getSpecialtyDisplayLabel(value) !== getConferenceCategoryDisplayLabel(event.conferenceCategory)).map(value => `<span class="conf-category-badge specialty">${escapeHtml(getSpecialtyDisplayLabel(value))}</span>`).join('')}
            ${shouldDisplayEventFormat(event) ? `<span class="format-badge ${formatClass}">${escapeHtml(event.format)}</span>` : ''}
          </span>
        </div>
        ` : ''}
        <div class="conf-deadlines-row">
          <div class="conf-item">
            <span class="conf-label">演題募集:</span>
            <span class="conf-val conf-abstract-deadline-val">
              ${renderAbstractSubmissionHtml(event)}
            </span>
          </div>
          <div class="conf-registration-list">${renderRegistrationHtml(event)}</div>
        </div>
        ${!isConferenceEndedEvent ? renderPlannedAttendance(event) : ''}
      </div>
    `;
  }

  // 学会関連セミナー（ランチョン・モーニング等）特有の親学会バッジ
  let parentConferenceBadgeHtml = "";
  if (event.parentConferenceId) {
    const parentConf = state.events.find(e => e.id === event.parentConferenceId);
    const parentTitle = parentConf ? parentConf.title : "親学会";
    parentConferenceBadgeHtml = `
      <div class="parent-conference-pill">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path>
          <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path>
        </svg>
        <span>${escapeHtml(parentTitle)} 関連セミナー</span>
      </div>
    `;
  }

  const hasTime = shouldDisplayEventTime(event);
  const hasConferenceTitleLink = !!(event.isConference && event.eventOfficialUrl);

  return `
    <article class="event-card ${effective.isRegistered ? 'status-registered-card' : ''} ${isConferenceAttending ? 'card-attending-conference' : ''} ${event.parentConferenceId ? 'card-seminar-related' : ''} ${isConferenceEndedEvent ? 'card-conference-ended' : ''} ${isAttended ? 'card-history-attended' : ''}" data-id="${event.id}">
      <!-- 上段: 日程・地域・ステータスバッジ -->
      <div class="card-top-row">
        <div class="date-time-block ${hasTime ? 'has-time' : 'no-time'}">
          <div class="date-badge${dateBadgeInfo.yearText ? ' has-year' : ''}">
            ${dateBadgeInfo.yearText ? `<span class="date-year">${escapeHtml(dateBadgeInfo.yearText)}</span>` : ''}
            <span class="month-day">${escapeHtml(dateBadgeInfo.dateText)}</span>
            <span class="day-week">${escapeHtml(dateBadgeInfo.weekdayText)}</span>
          </div>
          ${!event.isConference && shouldDisplayEventFormat(event) ? `<span class="format-badge ${formatClass}">${escapeHtml(event.format)}</span>` : ''}
          <div class="time-and-region ${hasTime ? 'has-time' : 'no-time'}">
            ${hasTime ? `
            <div class="time-text">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="10"></circle>
                <polyline points="12 6 12 12 16 14"></polyline>
              </svg>
              ${renderEventTimeHtml(event)}
            </div>` : ""}
            <div class="location-text">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path>
                <circle cx="12" cy="10" r="3"></circle>
              </svg>
              <span class="location-venues">${getEventVenueRegionLabel(event) ? `[${escapeHtml(getEventVenueRegionLabel(event))}] ` : ''}${renderVenueHtml(event)}</span>
            </div>
          </div>
        </div>

        ${isConferenceEndedEvent || isAttended ? `
        <div class="badges-group">
          <!-- 終了学会バッジ -->
          ${isConferenceEndedEvent ? '<span class="conf-ended-badge">終了</span>' : ''}
          <!-- 学会参加実績バッジ (マイ学会履歴: 参加した) -->
          ${isAttended ? '<span class="conf-history-attended-badge">✓ 参加済</span>' : ''}
        </div>
        ` : ''}
      </div>

      <!-- 予定重複アラート（重複時のみ表示） -->
      ${conflictAlertHtml}

      <!-- 中段: タイトル・サブタイトル・概要 -->
      <div class="card-content-block">
        ${parentConferenceBadgeHtml}
        <div class="card-title-row">
          <h3 class="card-title">${hasConferenceTitleLink ? `<a class="conference-title-link" href="${escapeHtml(event.eventOfficialUrl)}" target="_blank" rel="noopener noreferrer">${renderConferenceTitleHtml(event)}</a>` : renderConferenceTitleHtml(event)}</h3>
          ${event.isConference ? `<a class="card-share" href="conferences/${escapeHtml(event.id)}/" data-action="share-conference" title="この学会のページのリンクを共有" aria-label="この学会のページのリンクを共有">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7"></path><path d="m16 6-4-4-4 4"></path><path d="M12 2v13"></path></svg>
          </a>` : ''}
        </div>
        <p class="card-subtitle">${escapeHtml(event.subtitle)}</p>
        ${event.isConference && event.conferenceRegion !== 'international' && event.eventType !== '海外学会' ? '' : `<p class="card-desc">${escapeHtml(getEventDescriptionDisplayText(event))}</p>`}
      </div>

      <!-- 学会特有メタ情報（国内学会・国際学会のみ） -->
      ${conferenceBlockHtml}

      <!-- メタ情報: 診療領域・共催・取得単位 -->
      <div class="card-meta-list">
        ${hasTopConferenceClassification ? '' : `
        <div class="card-meta-item">
          <span class="card-meta-label">専門領域:</span>
          <span class="event-specialty-labels">${getEventSpecialties(event).map(value => `<strong>${escapeHtml(getSpecialtyDisplayLabel(value))}</strong>`).join('')}</span>
        </div>
        <div class="card-meta-item">
          <span class="card-meta-label">種別:</span>
          <span>${escapeHtml(getEventTypeFilterLabel(event.eventType))}</span>
        </div>
        `}
        <div class="card-meta-item">
          <span class="card-meta-label">主催/共催:</span>
          <span>${escapeHtml(event.sponsor)}</span>
        </div>
        ${!creditLabel || (event.isConference && (event.conferenceRegion === 'international' || event.eventType === '海外学会')) ? '' : `
        <div class="card-meta-item">
          <span class="card-meta-label">認定単位:</span>
          <span class="credits-highlight">${escapeHtml(creditLabel)}</span>
        </div>
        `}
      </div>

      <!-- タグ一覧 -->
      ${!event.isConference || showConferenceTags ? `<div class="card-tags-list">
        ${event.tags.map(t => `<span class="tag-item">#${escapeHtml(t)}</span>`).join("")}
      </div>` : ''}

      <!-- 下段: 操作ボタン (カレンダーに追加 / 近くのホテル / 航空券(海外) / 交通(国内) / 公式申込ページ) -->
      <div class="card-actions-row">
        ${effective.badgeText ? `<span class="schedule-badge ${effective.badgeClass}">${escapeHtml(effective.badgeText)}</span>` : ''}
        <!-- 1. カレンダーに追加 -->
        <button class="btn btn-calendar" data-action="add-calendar" title="Google Calendarに登録 / ICSダウンロード" ${effective.isAdding ? 'disabled aria-busy="true"' : ''}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
            <line x1="16" y1="2" x2="16" y2="6"></line>
            <line x1="8" y1="2" x2="8" y2="6"></line>
            <line x1="3" y1="10" x2="21" y2="10"></line>
            <line x1="12" y1="14" x2="12" y2="18"></line>
            <line x1="10" y1="16" x2="14" y2="16"></line>
          </svg>
          <span class="card-action-full">${effective.isAdding ? "カレンダーに追加中…" : "カレンダーに追加"}</span><span class="card-action-mobile">${effective.isAdding ? "追加中…" : "追加"}</span>
        </button>

        ${getUpcomingDeadlines(event).length ? `
        <button type="button" class="btn btn-outline" data-action="add-deadline" title="演題締切・参加登録締切をカレンダーに追加">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="13" r="8"></circle><path d="M12 9v4l2 2"></path><path d="M5 3 2 6"></path><path d="m22 6-3-3"></path>
          </svg>
          <span class="card-action-full">締切を追加</span><span class="card-action-mobile">締切</span>
        </button>` : ''}

        ${getHotelSearchAreas(event).length ? `
        <button type="button" class="btn btn-outline" data-action="find-hotel" title="会期中の会場周辺のホテルをGoogleホテルで探す">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M3 18v-6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v6"></path><path d="M3 16h18"></path><path d="M5 10V6a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v4"></path>
          </svg>
          <span class="card-action-full">近くのホテル</span><span class="card-action-mobile">ホテル</span>
        </button>` : ''}

        ${canSearchFlights(event) ? `
        <button type="button" class="btn btn-outline" data-action="find-flight" title="学会の日程に合わせた航空券をGoogleフライトで探す">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"></path>
          </svg>
          航空券
        </button>` : ''}

        ${canSearchTransport(event) ? `
        <button type="button" class="btn btn-outline" data-action="find-transport" title="会場までの新幹線・電車と飛行機をGoogleで探す">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <rect x="5" y="3" width="14" height="14" rx="3"></rect><path d="M5 11h14"></path><path d="M9 14h.01"></path><path d="M15 14h.01"></path><path d="m8 17-2 4"></path><path d="m16 17 2 4"></path>
          </svg>
          交通
        </button>` : ''}

        ${hasConferenceTitleLink || !safeAbstractUrl(event.officialUrl) ? '' : `
        <!-- 2. 公式申込ページ (別タブで開く)。URLが分からないときは出さない -->
        <a href="${escapeHtml(event.officialUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-official" title="公式サイト・事前参加登録ページへ">
          ${renderExternalLinkIconHtml()}
          <span class="card-action-full">公式申込ページ</span><span class="card-action-mobile">申込</span>
        </a>
        `}
      </div>
    </article>
  `;
}

/** これから来る演題締切・参加登録締切。 */
function getUpcomingDeadlines(event) {
  return typeof DeadlineCalendar === "undefined" ? [] : DeadlineCalendar.upcomingDeadlines(event);
}

/** ホテル検索の対象エリア。学会以外、会場未定、宿泊する日が残っていない学会は空。 */
function getHotelSearchAreas(event) {
  if (!event.isConference || isConferenceEnded(event) || typeof HotelSearch === "undefined" || !HotelSearch.defaultStay(event)) return [];
  return HotelSearch.searchAreas(event, getPhysicalVenueNames(event), venueMaster);
}

/** 決まっている会場の名前。オンラインと未定は除く。 */
function getPhysicalVenueNames(event) {
  const names = Array.isArray(event.venues) && event.venues.length ? event.venues.map(venue => venue.name) : [getEventVenueName(event)];
  return names.filter(isPhysicalVenue);
}

/** 航空券を探せるのは、開催地の空港が分かっている、これから始まる海外学会。 */
function canSearchFlights(event) {
  return typeof FlightSearch !== "undefined" && !!FlightSearch.destination(event) && !!FlightSearch.defaultTrip(event);
}

/** 交通を探せるのは、開催地の都道府県が分かっている、これから始まる国内学会。会場は未定でもよい。 */
function canSearchTransport(event) {
  return typeof TransportSearch !== "undefined" && !!TransportSearch.location(event) && !!TransportSearch.defaultTrip(event);
}

/**
 * カード内ボタンクリック時のイベントリスナー登録
 */
function attachCardActionListeners(container = elements.eventList) {
  container.querySelectorAll(".event-card").forEach(card => {
    const eventId = card.getAttribute("data-id");
    const event = state.events.find(e => e.id === eventId);
    if (!event) return;

    // カレンダー追加
    const calBtn = card.querySelector('[data-action="add-calendar"]');
    if (calBtn) {
      calBtn.addEventListener("click", () => addToCalendar(event));
    }

    // リンクを共有。新しいタブで開く操作や、共有もコピーもできないブラウザーでは、学会ごとのページを開く
    card.querySelector('[data-action="share-conference"]')?.addEventListener("click", async click => {
      if (click.ctrlKey || click.metaKey || click.shiftKey || typeof ConferencePage === "undefined") return;
      click.preventDefault();
      const pageHref = click.currentTarget.href, result = await ConferencePage.share(event);
      if (result === "copied") showToast("リンクをコピーしました。メールやLINEに貼り付けて送れます。");
      else if (result === "failed") location.href = pageHref;
    });

    // 締切を追加
    card.querySelector('[data-action="add-deadline"]')?.addEventListener("click", () => DeadlineCalendar.open(event));

    // 近くのホテル
    const hotelBtn = card.querySelector('[data-action="find-hotel"]');
    if (hotelBtn) {
      hotelBtn.addEventListener("click", () => HotelSearch.open(event, getHotelSearchAreas(event)));
    }

    // 航空券
    card.querySelector('[data-action="find-flight"]')?.addEventListener("click", () => FlightSearch.open(event));

    // 交通
    card.querySelector('[data-action="find-transport"]')?.addEventListener("click", () => TransportSearch.open(event, getPhysicalVenueNames(event)));

    // 学会カードの参加予定3状態（yesは旧参加あり互換）
    const choiceButtons = card.querySelectorAll('[data-action="attend-choice"]');
    choiceButtons.forEach(btn => {
      btn.addEventListener("click", () => {
        const choice = btn.getAttribute("data-choice");
        const status = conferenceAttendanceStatus(event.id);

        if (choice === 'registered' && status === 'registered') {
          setConferenceAttendance(event.id, 'none');
          return;
        }

        if (choice === "yes") {
          // すでに「あり」なら未選択に戻す、そうでなければ「あり」へ設定
          setConferenceAttendance(event.id, status === 'yes' ? "none" : "yes");
        } else if (choice === 'registered') {
          setConferenceAttendance(event.id, 'registered');
        } else if (choice === "no") {
          // 「なし」へ設定（一覧から非表示）
          setConferenceAttendance(event.id, "no");
        }
      });
    });

    card.querySelector('[data-action="registration-date"]')?.addEventListener('change', eventChange => {
      const date = eventChange.target.value;
      if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
      conferenceRegistrations[event.id] = { ...conferenceRegistrations[event.id], date };
      saveConferenceRegistrations();
      renderEvents();
    });

    card.querySelector('[data-action="edit-registration-date"]')?.addEventListener('click', () => {
      const input = card.querySelector('[data-action="registration-date"]');
      try {
        if (typeof input.showPicker === 'function') { input.showPicker(); return; }
      } catch (_) { /* Older browsers can edit the same native input directly. */ }
      input.closest('.conf-registration-date').classList.remove('has-date');
      card.querySelector('[data-action="edit-registration-date"]').hidden = true;
      input.focus();
      input.click();
    });

    // 学会カードの「参加しましたか？（参加した・参加しなかった）」排他2択ボタン
    const historyChoiceButtons = card.querySelectorAll('[data-action="record-history"]');
    historyChoiceButtons.forEach(btn => {
      btn.addEventListener("click", () => {
        const choice = btn.getAttribute("data-history-choice");
        const existing = state.conferenceHistory.get(event.id);
        const currentStatus = existing ? existing.status : "none";

        if (choice === currentStatus) {
          // すでに選択済みのボタンを再度クリックしたら解除
          setConferenceHistoryStatus(event.id, "none");
        } else {
          setConferenceHistoryStatus(event.id, choice);
        }
      });
    });
  });
}

/**
 * ヘッダーの登録件数バッジ更新
 */
function updateRegisteredBadge() {
  const registeredCount = state.events.filter(e => computeEffectiveScheduleStatus(e).isRegistered).length;
  elements.registeredBadgeCount.textContent = registeredCount;
}

/**
 * カレンダーへ書き出す期間。時刻が確定していない学会は会期全体の終日予定とし、時刻を補わない。
 * @returns {{allDay: boolean, start: string, end: string}} iCalendar形式。終日の end は最終日の翌日（iCalendarとGoogleの規定）
 */
function getCalendarExportPeriod(event) {
  const range = typeof GoogleCalendar !== "undefined" && GoogleCalendar.eventRange ? GoogleCalendar.eventRange(event) : null;
  if (range && !range.allDay) {
    const utc = instant => new Date(instant).toISOString().replace(/[-:]|\.\d{3}/g, "");
    return {allDay: false, start: utc(range.start), end: utc(range.end)};
  }
  const lastDay = parseEventDate(event.endDate || event.date) ?? parseEventDate(event.date);
  return {allDay: true, start: event.date.replace(/-/g, ""),
    end: new Date(lastDay + 86400000).toISOString().slice(0, 10).replace(/-/g, "")};
}

function buildGoogleCalendarTemplateUrl(event) {
  const {start, end} = getCalendarExportPeriod(event);
  const details = `${event.description}\n\n主催: ${event.sponsor}\n単位: ${event.credits}\n公式URL: ${event.eventOfficialUrl || event.officialUrl || "未登録"}`;
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(event.title)}&dates=${start}/${end}&details=${encodeURIComponent(details)}&location=${encodeURIComponent(getEventVenueName(event))}`;
}

/** RFC 5545: 値の特殊文字をエスケープし、1行を75オクテット以内に折り返す。 */
function buildIcsData(event, now = new Date()) {
  const period = getCalendarExportPeriod(event);
  const escapeText = value => String(value ?? "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
  const bytes = char => {const code = char.codePointAt(0); return code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;};
  const fold = line => {
    let folded = "", size = 0;
    for (const char of line) {
      if (size + bytes(char) > 75) {folded += "\r\n "; size = 1;}
      folded += char; size += bytes(char);
    }
    return folded;
  };
  const url = event.eventOfficialUrl || event.officialUrl;
  const dateType = period.allDay ? ";VALUE=DATE" : "";
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//OphthalConf//OphthalmologyEvent//JA",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:${event.id}@medconf.jp`,
    `DTSTAMP:${now.toISOString().replace(/[-:]|\.\d{3}/g, "")}`,
    `SUMMARY:${escapeText(event.title)}`,
    `DESCRIPTION:${escapeText(`${event.description}\n主催: ${event.sponsor}\n単位: ${event.credits}\n公式: ${url || "未登録"}`)}`,
    `LOCATION:${escapeText(getEventVenueName(event))}`,
    `DTSTART${dateType}:${period.start}`,
    `DTEND${dateType}:${period.end}`,
    "STATUS:CONFIRMED",
    "END:VEVENT",
    "END:VCALENDAR"
  ].map(fold).join("\r\n");
}

/**
 * カレンダー連携処理
 * 設定値 (state.calendarSettings.defaultCalendar) に応じて処理:
 *  - "google": Googleカレンダー予定作成画面を別タブで開く
 *  - "icloud": .icsファイルを直接ダウンロード
 *  - "ask": 選択ダイアログ/トースト経由で両方を提供
 */
async function addToCalendar(event) {
  if (calendarAddsInProgress.has(event.id)) return;
  let selected = state.calendarSettings.defaultCalendar || "ask";
  if (typeof GoogleCalendar !== "undefined") {
    if (selected === "ask") {
      const dialog = document.getElementById("calendar-add-choice");
      document.getElementById("calendar-choice-google").disabled = !GoogleCalendar.connected();
      dialog.returnValue = "cancel";
      selected = await new Promise(resolve => {dialog.addEventListener("close", () => resolve(dialog.returnValue), {once: true}); dialog.showModal();});
      if (!["google", "ics"].includes(selected)) return;
    }
    if (selected === "google" && GoogleCalendar.connected()) {
      calendarAddsInProgress.add(event.id);
      renderEvents();
      showToast("カレンダーに追加中…");
      try {
        const result = await GoogleCalendar.insert(event);
        if (!result?.id || result.status !== "confirmed" || result.verified !== true) throw new Error("insert-success-not-verified");
        showToast("✓ カレンダー登録済み", result.htmlLink ? {label: "Google Calendarで確認", onClick: () => {
          const link = new URL(result.htmlLink);
          if (link.protocol === "https:" && ["www.google.com", "calendar.google.com"].includes(link.hostname)) window.open(link.href, "_blank", "noopener,noreferrer");
        }} : null);
      } catch (error) {
        console.error("Google Calendar registration failed", {message: error.message, httpStatus: error.httpStatus, apiError: error.apiError});
        showToast("Google Calendarへの登録に失敗しました");
      } finally {
        calendarAddsInProgress.delete(event.id);
        updateRegisteredBadge();
        renderEvents();
      }
      return;
    }
    selected = "icloud"; // Disconnected Google and explicit ICS keep the existing export.
  }

  const dest = selected;
  const gCalUrl = buildGoogleCalendarTemplateUrl(event);
  const icsData = buildIcsData(event);

  const downloadIcs = () => {
    const blob = new Blob([icsData], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${event.id}_event.ics`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (dest === "google") {
    window.open(gCalUrl, "_blank", "noopener,noreferrer");
    showToast(`📅 Googleカレンダーに「${event.title}」の登録画面を開きました`);
  } else if (dest === "icloud") {
    downloadIcs();
    showToast(`📅 iCloud/Appleカレンダー用ファイル(.ics)をダウンロードしました`);
  } else {
    downloadIcs();
    showToast(`📅 カレンダーファイル(.ics)をダウンロードしました (Googleカレンダーにも追加可)`);
  }

  // Exporting an ICS or opening a template cannot prove that a calendar entry exists.
}

/**
 * トースト通知
 */
let toastTimeout;
function showToast(message, action = null) {
  clearTimeout(toastTimeout);
  if (!elements.toast) return;

  elements.toast.innerHTML = "";

  const textSpan = document.createElement("span");
  textSpan.className = "toast-message";
  textSpan.textContent = message;
  elements.toast.appendChild(textSpan);

  if (action && action.label && typeof action.onClick === "function") {
    const actionBtn = document.createElement("button");
    actionBtn.type = "button";
    actionBtn.className = "toast-action-btn";
    actionBtn.textContent = action.label;
    actionBtn.addEventListener("click", () => {
      action.onClick();
      hideToast();
    });
    elements.toast.appendChild(actionBtn);
  }

  elements.toast.classList.add("show");

  const duration = action ? 5000 : 3200;
  toastTimeout = setTimeout(() => {
    hideToast();
  }, duration);
}

function hideToast() {
  clearTimeout(toastTimeout);
  if (elements.toast) {
    elements.toast.classList.remove("show");
  }
}

/**
 * XSSサニタイズ用ヘルパー
 */
function escapeHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

document.addEventListener("DOMContentLoaded", initApp);

// Keep the document height stable while the handheld sticky header collapses.
document.addEventListener('DOMContentLoaded', () => {
  const header = document.querySelector('.app-header');
  const button = document.getElementById('mobile-filter-btn');
  const label = button.querySelector('span');
  const fullLabel = label.textContent;
  const handheld = window.matchMedia('(max-width: 600px)');
  const spacer = document.createElement('div');
  spacer.setAttribute('aria-hidden', 'true');
  header.after(spacer);
  let expandedHeight = header.getBoundingClientRect().height;
  let queued = false;
  function update() {
    queued = false;
    const compact = handheld.matches && window.scrollY > 96;
    if (!header.classList.contains('is-compact')) expandedHeight = header.getBoundingClientRect().height;
    // Reserve the space before shrinking, so the browser cannot clamp scrollY
    // against a temporarily shorter document near its bottom.
    if (compact) spacer.style.height = Math.max(0, expandedHeight - 52) + 'px';
    header.classList.toggle('is-compact', compact);
    label.textContent = compact ? '絞り込み' : fullLabel;
    const height = header.getBoundingClientRect().height;
    spacer.style.height = compact ? Math.max(0, expandedHeight - height) + 'px' : '0px';
    document.documentElement.style.setProperty('--mobile-sticky-header-height', height + 'px');
  }
  function schedule() {
    if (!queued) { queued = true; requestAnimationFrame(update); }
  }
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  handheld.addEventListener('change', schedule);
  new ResizeObserver(schedule).observe(header);
  update();
});
