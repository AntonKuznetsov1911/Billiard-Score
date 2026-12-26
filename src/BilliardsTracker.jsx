import victoryTrophy from "./assets/victory-trophy.webp";
import { PLAYER_AVATARS } from "./constants.js";
import { PlayerPortrait, DisciplineArt } from "./ui/PremiumGame.jsx";
import "./premium.css";
import { cacheAcceptedState as cacheLocalState } from "./localCache.js";
import { validateBackupFile, parseBackup } from "./backupImport.js";
import React, { useState, useEffect, useCallback, useMemo, useRef, Suspense, lazy } from "react";
import { clearCloud } from "./cloudSync.js";
import { storageAdapter, workspaceStorage, workspaceId, purgeUserWorkspaces, DATA_KEY } from "./workspaceStorage.js";
import { pushPersonalState } from "./personalSync.js";
import { isCloudConfigured } from "./supabaseClient.js";
import {
  sendMagicLink,
  signInWithPassword,
  verifyEmailOtp,
  signInWithGoogle,
  onNativeAuthReturn,
  signOut as clubSignOut,
  deleteMyAccount,
  createClub,
  joinClub,
  leaveClub,
  fetchClubState,
  pushClubState,
  subscribeClubState,
  getClubMembers,
  listClubHistory,
  restoreClubHistory,
  setMyClubName,
  getMyClubName,
} from "./clubSync.js";
import { COLORS, GAME_TYPES, RUSSIAN_MODES, AVATAR_COLORS } from "./constants.js";
import {
  uid,
  loadInitial,
  normalizeData,
  restoreSnapshot,
  resultIdForGame,
  editCompletedMatch,
  EVENT_LIMIT,
  mergeData,
  stampChanges,
  addGameEvent,
  undoGameEvent,
  canUndoGame,
  isGameStale,
  lastGameActivity,
  formatDuration,
  computeStats,
  buildRatingTrend,
  computeRecords,
  computeAchievements,
  buildBracketRounds,
  bracketRoundLabel,
  buildKolhozSettlement,
  filterMatches,
  computeHeadToHeadMatrix,
  computePlayerProfile,
  computeActivity,
  buildMatchTempo,
  buildPeriodSummary,
  moveMatchToTrash,
  restoreMatchFromTrash,
  busyPlayerIds,
  kolhozVictim,
  kolhozSuggestOrder,
  kolhozSwap,
  startKolhozRound,
  setKolhozOrder,
  kolhozAllRounds,
  kolhozSettlement,
  kolhozNet,
  kolhozGross,
  gameStandings,
} from "./gameLogic.js";
import { ClubTerms, ClubSafetyCard } from "./ClubSafetyCard.jsx";
import { acceptedClubTerms, acceptClubTerms, blockedClubs, setClubBlocked, clubSafetyStorage } from "./clubSafety.js";
import { FeedbackCard } from "./FeedbackCard.jsx";
import { InstallCard } from "./InstallCard.jsx";
import { isNativeApp, exportTextFile, shareText, listenToNativeApp, minimizeNativeApp, printReport, shareImageBlob, nativeHaptic } from "./native.js";
import { buildCsv } from "./csv.js";
import { getTG, haptic } from "./telegram.js";
import { makeStyles } from "./styles.js";
import { makeStyles as makeHomeStyles } from "./stylesClassic.js";
import "./modern.css";
import { SettingsIndex } from "./ui/DesignUI.jsx";
import { historyDay } from "./designPreferences.js";
import { renderResultCard } from "./resultCard.js";
import {
  Die,
  PyramidMini,
  GameIcon,
  NavCue,
  NavTrophy,
  NavClock,
  NavGear,
  EmptyState,
  PlayerBall,
  IconTrophy,
  IconTarget,
  BreakMark,
  IconDice,
} from "./ui/icons.jsx";
import { ScoreWheel } from "./ui/ScoreWheel.jsx";
import { KolhozChain } from "./ui/KolhozTable.jsx";
import { KolhozResults } from "./ui/KolhozResults.jsx";
import { kolhozExportBalance, matchShownScores } from "./kolhozResults.js";
import { Confetti, DisciplineGate, TableArt } from "./ui/Scenery.jsx";
import { SyncBadge } from "./ui/SyncBadge.jsx";
import { listSafetyCopies, saveSafetyCopy, maybeAutoSafetyCopy, deleteSafetyCopy } from "./safety.js";
import { TrashCard, SafetyCopies, ClubHistoryModal } from "./HistoryUI.jsx";
import Onboarding from "./Onboarding.jsx";
import {
  StatsFilters,
  PlayerProfileModal,
  HeadToHeadMatrix,
  ActivityCard,
  SummaryCard,
  PERIOD_LABELS,
} from "./StatsExtras.jsx";

const RatingChartPanel = lazy(() => import("./RatingChart.jsx").then((m) => ({ default: m.RatingChartPanel })));

const STORAGE_KEY = "billiards-club-data";
// Id of the club this device's data was last synced with (see club load).
const CLUB_SYNCED_KEY = "billiards-club-synced";
// Which of the running games this device has open (each table/phone follows its own).
const CURRENT_GAME_KEY = "billiards-current-game";

// Club state is untrusted.
const mergeWithRemote = (local, remoteRaw) => mergeData(local, normalizeData(remoteRaw));

export default function BilliardsTracker({ workspace }) {
  const localStore = workspace.storage;
  const localAdapter = useMemo(() => storageAdapter(localStore), [localStore]);
  const readLocal = (key) => {
    try {
      return localStore.getItem(key);
    } catch (e) {
      return null;
    }
  };
  const writeLocal = (key, value) => {
    try {
      if (value) localStore.setItem(key, value);
      else localStore.removeItem(key);
    } catch (e) {
      // storage unavailable
    }
  };

  const cacheAcceptedState = (state) => {
    try {
      cacheLocalState(localStore, STORAGE_KEY, state);
    } catch (e) {
      window.alert("Не удалось сохранить данные на устройстве. Освободите место и скачайте резервную копию перед закрытием приложения.");
    }
    return state;
  };


  const [data, setData] = useState(loadInitial());
  const [loaded, setLoaded] = useState(false);
  const [avatarPlayerId, setAvatarPlayerId] = useState(null);
  const photoInputRef = useRef(null);
  const [managePlayers, setManagePlayers] = useState(false);
  const [goalOverride, setGoalOverride] = useState(null);
  const [customGoal, setCustomGoal] = useState(false);
  const [manualBreaker, setManualBreaker] = useState(null);
  const [nameInput, setNameInput] = useState("");
  const [selected, setSelected] = useState([]);
  const [tab, setTab] = useState(workspace.initialAccount ? "settings" : "play");
  const [settingsPage, setSettingsPage] = useState(workspace.initialAccount ? "account" : null);
  const [statsView, setStatsView] = useState("players");
  const [matchMenu, setMatchMenu] = useState(null);
  const [hapticsTestStatus, setHapticsTestStatus] = useState("");
  const [hapticsEnabled, setHapticsEnabled] = useState(() => readLocal("billiards-haptics") !== "off");
  const [resultCard, setResultCard] = useState(null);
  const [cardBusy, setCardBusy] = useState(false);
  const [error, setError] = useState("");
  const [tieCandidates, setTieCandidates] = useState(null);
  const [diceRolls, setDiceRolls] = useState(null);
  const [diceRolling, setDiceRolling] = useState(false);
  const [selectedMatchId, setSelectedMatchId] = useState(null);
  const [dateFilter, setDateFilter] = useState("");
  const [historyNameFilter, setHistoryNameFilter] = useState("");
  const [celebrate, setCelebrate] = useState(false);
  const [isOffline, setIsOffline] = useState(typeof navigator !== "undefined" && !navigator.onLine);
  // Club sync state for the header badge: "pending" (changes not yet on the
  // server), "synced", or "error" (will retry).
  const [clubSync, setClubSync] = useState("synced");
  // Id of a forgotten game whose "still playing?" reminder was dismissed.
  const [staleDismissedId, setStaleDismissedId] = useState(null);
  const [minuteTick, setMinuteTick] = useState(() => Date.now());
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [tableLit, setTableLit] = useState(!!workspace.initialAccount);
  const [menuVisible, setMenuVisible] = useState(!!workspace.initialAccount);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [openRuleKey, setOpenRuleKey] = useState(null);
  const [ballValue, setBallValue] = useState(1);
  const [handicaps, setHandicaps] = useState({});
  const [h2h, setH2h] = useState({ a: "", b: "" });
  const [statsFilter, setStatsFilter] = useState({ period: "all", gameType: "all", mode: "all" });
  const [profilePid, setProfilePid] = useState(null);
  const [safetyCopies, setSafetyCopies] = useState(() => {
    try {
      return listSafetyCopies(localStore);
    } catch (e) {
      return [];
    }
  });
  const [clubHistory, setClubHistory] = useState(undefined); // undefined = closed, null = loading, [] = loaded
  const [clubMembers, setClubMembers] = useState([]);
  const [clubHistoryBusy, setClubHistoryBusy] = useState(false);
  const [clubHistoryError, setClubHistoryError] = useState("");
  const [victory, setVictory] = useState(null);
  const [seriesPick, setSeriesPick] = useState(1);
  const [rotateBreaker, setRotateBreaker] = useState(true);
  const [scorePulse, setScorePulse] = useState({ pid: null, ts: 0 });
  const [scoreWheelPid, setScoreWheelPid] = useState(null);
  const lastTapRef = useRef({ key: "", ts: 0 });
  const [handicapOpen, setHandicapOpen] = useState(false);
  const [gameMode, setGameMode] = useState(false);
  const [editMatchId, setEditMatchId] = useState(null);
  const [editDraft, setEditDraft] = useState(null);
  const authSession = workspace.session;
  const cloudAccount = !!authSession && !workspace.offlineProfile;
  const cloudAllowed = useRef(cloudAccount);
  cloudAllowed.current = cloudAccount;
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authStatus, setAuthStatus] = useState("idle"); // idle | sending | sent | verifying | error
  const [authError, setAuthError] = useState("");
  const [authCode, setAuthCode] = useState("");
  const club = workspace.club;
  const [clubBusy, setClubBusy] = useState(false);
  const [, setSafetyTick] = useState(0);
  const clubBlockRef = useRef(null);
  const clubTermsAccepted = acceptedClubTerms(clubSafetyStorage, authSession?.user?.id);
  const blockedClubList = blockedClubs(clubSafetyStorage, authSession?.user?.id);
  const acceptRules = () => { acceptClubTerms(clubSafetyStorage, authSession.user.id); setSafetyTick(t => t + 1); };
  const [clubError, setClubError] = useState("");
  const [clubCodeInput, setClubCodeInput] = useState("");
  const [clubNameInput, setClubNameInput] = useState("");
  const NAME_KEY = "billiards-display-name";
  const [myName, setMyName] = useState(() => {
    try {
      return localStore.getItem(NAME_KEY) || "";
    } catch (e) {
      return "";
    }
  });
  const [clubNameSaved, setClubNameSaved] = useState(null); // name stored on the server for the current club
  const [nameMsg, setNameMsg] = useState("");
  const [currentGameId, setCurrentGameIdState] = useState(() => readLocal(CURRENT_GAME_KEY));
  // Kolhoz "change positions" dialog: { order, next } — next=false edits the current round's order.
  const [kolhozDraft, setKolhozDraft] = useState(null);
  const [kolhozPick, setKolhozPick] = useState(null);
  const gameIdRef = useRef(currentGameId);
  gameIdRef.current = currentGameId;
  const setCurrentGameId = useCallback((id) => {
    gameIdRef.current = id;
    setCurrentGameIdState(id);
    writeLocal(CURRENT_GAME_KEY, id);
  }, []);
  const anyGameRunning = data.activeGames.length > 0;

  // The game this device follows was finished or cancelled (maybe on another
  // phone) — go back to the list of games.
  useEffect(() => {
    if (!loaded || !currentGameId) return;
    if (!data.activeGames.some((g) => g.id === currentGameId)) {
      setCurrentGameId(null);
      setGameMode(false);
      setTieCandidates(null);
      setKolhozDraft(null);
    }
  }, [loaded, data.activeGames, currentGameId, setCurrentGameId]);

  useEffect(() => {
    if (!anyGameRunning) return;
    const t = setInterval(() => setMinuteTick(Date.now()), 60000);
    return () => clearInterval(t);
  }, [anyGameRunning]);

  useEffect(() => {
    const goOnline = () => setIsOffline(false);
    const goOffline = () => setIsOffline(true);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  useEffect(() => {
    const tg = getTG();
    if (!tg) return;
    try {
      tg.ready();
      tg.expand();
      if (tg.setHeaderColor) tg.setHeaderColor("#0A2B20");
      if (tg.setBackgroundColor) tg.setBackgroundColor("#0A2B20");
    } catch (e) {
      // not critical
    }
  }, []);

  useEffect(() => {
    (async () => {
      let local = null;
      try {
        const res = await localAdapter.get(STORAGE_KEY, false);
        if (res && res.value) {
          const raw = JSON.parse(res.value);
          local = normalizeData(raw);
          // Saved by a version with a single game: that game is this device's own.
          const legacyId = raw && raw.activeGame && raw.activeGame.id;
          if (legacyId && !gameIdRef.current && local.activeGames.some((g) => g.id === legacyId)) setCurrentGameId(legacyId);
        }
      } catch (e) {
        // no local data yet
      }

      if (local) setData(local);
      setLoaded(true);
    })();
  }, []);

  const revealMenu = useCallback(() => setMenuVisible(true), []);

  const handleGatePick = (type) => {
    const resumed = data.activeGames.find(g => g.id === gameIdRef.current && g.gameType === type);
    if (!resumed) setCurrentGameId(null);
    setGameMode(!!resumed && resumed.participants.length === 2 && !resumed.kolhoz);
    setGameType(type);
  };

  useEffect(() => {
    if (!loaded) return;
    try {
      maybeAutoSafetyCopy(localStore, data);
      setSafetyCopies(listSafetyCopies(localStore));
    } catch (e) {
      // storage unavailable — not critical
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  const dismissOnboarding = useCallback(() => {
    setShowOnboarding(false);
  }, []);

  useEffect(() => {
    if (!isCloudConfigured()) return;
    // Ссылка входа могла истечь, быть уже использованной (например, почтовый
    // сервис заранее "открывает" ссылки для проверки на фишинг) или домен не
    // совпал с настройками Supabase — в этих случаях Supabase не выдаёт сессию,
    // а возвращает ошибку прямо в hash адреса, которую иначе никто не покажет.
    const hash = window.location.hash;
    if (hash && hash.includes("error=")) {
      const params = new URLSearchParams(hash.slice(1));
      const desc = params.get("error_description") || params.get("error") || "Ссылка для входа недействительна";
      setAuthStatus("error");
      setAuthError(decodeURIComponent(desc.replace(/\+/g, " ")));
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    let active = true;
    const stopNativeAuth = onNativeAuthReturn({
      onSuccess: () => { setAuthStatus("idle"); setAuthError(""); },
      onError: (error) => { setAuthStatus("error"); setAuthError(error.message); setTab("settings"); setSettingsPage("club"); },
    });
    return () => {
      active = false;
      stopNativeAuth();
    };
  }, []);

  useEffect(() => {
    if (!cloudAccount || !club || !clubTermsAccepted) return;
    let active = true;
    setClubSync("pending");
    (async () => {
      try {
        const remote = await fetchClubState(club.id);
        if (active && cloudAllowed.current && clubBlockRef.current !== club.id && remote && remote.data) {
          const remoteData = normalizeData({ ...remote.data, updatedAt: remote.data.updatedAt || remote.updatedAt });
          // This device already synced with this club before — keep anything done
          // offline since then. Joining fresh, the club's data replaces personal data.
          let synced = null;
          try {
            synced = localStore.getItem(CLUB_SYNCED_KEY);
          } catch (e) {
            // storage unavailable
          }
          setData((prev) => cacheAcceptedState(synced === club.id ? mergeData(prev, remoteData) : remoteData));
          setClubSync("synced");
          try {
            localStore.setItem(CLUB_SYNCED_KEY, club.id);
          } catch (e) {
            // storage unavailable
          }
        }
      } catch (e) {
        if (active) { setClubError("Не удалось загрузить данные клуба. Локальные данные сохранены."); setClubSync("error"); }
      }
    })();
    const unsubscribe = subscribeClubState(club.id, (remoteData) => {
      // Merge rather than replace: another member's taps/matches are added to
      // ours, and an old echo of our own earlier push changes nothing (so the
      // score can't roll back and forth).
      if (active && cloudAllowed.current && clubBlockRef.current !== club.id && remoteData) setData((prev) => cacheAcceptedState(mergeWithRemote(prev, remoteData)));
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [club, clubTermsAccepted, cloudAccount]);

  useEffect(() => {
    const tg = getTG();
    if (!tg) return;
    try {
      if (anyGameRunning) {
        tg.enableClosingConfirmation && tg.enableClosingConfirmation();
      } else {
        tg.disableClosingConfirmation && tg.disableClosingConfirmation();
      }
    } catch (e) {
      // not critical
    }
  }, [anyGameRunning]);

  useEffect(() => {
    const tg = getTG();
    if (!tg || !tg.BackButton) return;
    const handler = () => setSelectedMatchId(null);
    try {
      if (selectedMatchId) {
        tg.BackButton.show();
        tg.BackButton.onClick(handler);
      } else {
        tg.BackButton.hide();
      }
    } catch (e) {
      // not critical
    }
    return () => {
      try {
        tg.BackButton.offClick(handler);
      } catch (e) {
        // not critical
      }
    };
  }, [selectedMatchId]);

  // Writes are coalesced: rapid taps (big mode) would otherwise serialize the
  // whole state, hit storage and fire cloud/club network calls on every tap.
  // The latest state is flushed shortly after the last change, and right away
  // when the page is hidden or closed.
  const pendingPersistRef = useRef(null);
  const persistTimerRef = useRef(null);

  // Latest state, for retrying a failed club push with current data.
  const dataRef = useRef(data);
  dataRef.current = data;
  const clubInFlightRef = useRef(0);
  const clubRetryRef = useRef(null);
  const workspaceAliveRef = useRef(true);
  const personalBusyRef = useRef(false);
  const personalAgainRef = useRef(false);
  const [personalSync, setPersonalSync] = useState("pending");
  const [personalError, setPersonalError] = useState("");
  useEffect(() => () => { workspaceAliveRef.current = false; }, []);

  const requestPersonalSync = useCallback(async (snapshot) => {
    if (!authSession || club || !workspaceAliveRef.current) return;
    if (!cloudAllowed.current) {
      setPersonalSync("error"); setPersonalError("Открыта офлайн-копия аккаунта. После подключения к интернету подтвердите вход для синхронизации."); return;
    }
    if (personalBusyRef.current) { personalAgainRef.current = true; return; }
    personalBusyRef.current = true;
    setPersonalSync("pending");
    try {
      const merged = await pushPersonalState(authSession.user.id, snapshot || dataRef.current, mergeWithRemote);
      if (!workspaceAliveRef.current || !cloudAllowed.current) return;
      setData(prev => cacheAcceptedState(mergeData(prev, merged)));
      setPersonalSync("synced"); setPersonalError("");
    } catch (error) {
      if (workspaceAliveRef.current) {
        setPersonalSync("error");
        setPersonalError(/invalid_personal_data|invalid_club_data/.test(error?.message || '')
          ? "Данные сохранены на устройстве, но превышают лимит или формат облачного хранилища. Скачайте резервную копию и обратитесь в поддержку."
          : "Облако недоступно. Данные сохранены на этом устройстве; повторим синхронизацию автоматически.");
      }
    } finally {
      personalBusyRef.current = false;
      if (personalAgainRef.current && workspaceAliveRef.current) {
        personalAgainRef.current = false;
        requestPersonalSync(dataRef.current);
      }
    }
  }, [authSession?.user?.id, club, workspace.offlineProfile]);

  useEffect(() => {
    if (!loaded || !authSession || club) return;
    const sync = () => requestPersonalSync(dataRef.current);
    sync();
    const timer = setInterval(sync, 30000);
    window.addEventListener("online", sync);
    window.addEventListener("focus", sync);
    return () => { clearInterval(timer); window.removeEventListener("online", sync); window.removeEventListener("focus", sync); };
  }, [loaded, authSession?.user?.id, club, requestPersonalSync]);

  useEffect(() => {
    if (!cloudAccount && clubRetryRef.current) {
      clearTimeout(clubRetryRef.current);
      clubRetryRef.current = null;
    }
  }, [cloudAccount]);

  const pushToClub = useCallback(
    (next) => {
      if (!cloudAllowed.current || !club || !clubTermsAccepted || clubBlockRef.current === club.id) return;
      if (clubRetryRef.current) {
        clearTimeout(clubRetryRef.current);
        clubRetryRef.current = null;
      }
      clubInFlightRef.current += 1;
      setClubSync("pending");
      pushClubState(club.id, next, mergeWithRemote)
        .then((merged) => {
          clubInFlightRef.current -= 1;
          if (!workspaceAliveRef.current || !cloudAllowed.current || clubBlockRef.current === club.id) return;
          setData((prev) => cacheAcceptedState(mergeData(prev, merged)));
          if (clubInFlightRef.current === 0 && !pendingPersistRef.current) {
            setClubSync("synced");
            setClubError("");
          }
        })
        .catch(() => {
          clubInFlightRef.current -= 1;
          if (!workspaceAliveRef.current || !cloudAllowed.current || clubBlockRef.current === club.id) return;
          setClubSync("error");
          setClubError("Не удалось синхронизировать с клубом — повторим автоматически");
          // Retry with whatever the state is by then; nothing is lost meanwhile,
          // it's all kept on the device.
          if (!clubRetryRef.current) {
            clubRetryRef.current = setTimeout(() => {
              clubRetryRef.current = null;
              pushToClub(dataRef.current);
            }, 8000);
          }
        });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [club, clubTermsAccepted, cloudAccount]
  );

  useEffect(() => {
    if (!club) return;
    const retry = () => {
      if (clubSync !== "synced") pushToClub(dataRef.current);
    };
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [club, clubSync, pushToClub]);

  useEffect(
    () => () => {
      if (clubRetryRef.current) clearTimeout(clubRetryRef.current);
    },
    []
  );

  const flushPersist = useCallback(async () => {
    const next = pendingPersistRef.current;
    if (!next) return;
    pendingPersistRef.current = null;
    if (persistTimerRef.current) {
      clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
    }
    try {
      await localAdapter.set(STORAGE_KEY, JSON.stringify(next), false);
    } catch (e) {
      console.error("Storage error", e);
    }
    // Personal cloud and clubs are separate destinations.
    if (authSession && !club && workspaceAliveRef.current) requestPersonalSync(next);
    // Best-effort mirror to the shared club, if any; the realtime subscription applies
    // remote changes via a separate setData call that never goes through persist(), so
    // there's no echo loop to guard against here.
    if (club && workspaceAliveRef.current) pushToClub(next);
  }, [club, pushToClub, requestPersonalSync]);

  const persist = useCallback(
    (next) => {
      cacheAcceptedState(next);
      pendingPersistRef.current = next;
      // (deferred: persist runs inside a setData updater)
      if (club) Promise.resolve().then(() => setClubSync("pending"));
      else if (authSession) Promise.resolve().then(() => setPersonalSync("pending"));
      if (persistTimerRef.current) clearTimeout(persistTimerRef.current);
      persistTimerRef.current = setTimeout(flushPersist, 300);
    },
    [flushPersist, club]
  );

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") flushPersist();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", flushPersist);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", flushPersist);
      flushPersist();
    };
  }, [flushPersist]);

  // Display name attached to changes (who recorded/edited/deleted a match).
  const authorRef = useRef("");
  authorRef.current = myName.trim().slice(0, 40);

  const updateData = useCallback(
    (updater) => {
      setData((prev) => {
        const next0 = typeof updater === "function" ? updater(prev) : updater;
        if (next0 === prev) return prev;
        const now = Date.now();
        const next = { ...stampChanges(prev, next0, now, authorRef.current), updatedAt: now };
        persist(next);
        return next;
      });
    },
    [persist]
  );

  const addPlayer = () => {
    const name = nameInput.trim();
    if (!name) return;
    if (data.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
      setError("Такой игрок уже есть");
      return;
    }
    setError("");
    updateData((prev) => ({
      ...prev,
      players: [...prev.players, { id: uid(), name, color: AVATAR_COLORS[prev.players.length % AVATAR_COLORS.length] }],
    }));
    setNameInput("");
  };

  const takeSafetyCopy = (reason) => {
    try {
      saveSafetyCopy(localStore, data, reason);
      setSafetyCopies(listSafetyCopies(localStore));
    } catch (e) {
      // storage unavailable — not critical
    }
  };

  const removeSafetyCopy = (copy) => {
    if (!window.confirm(`Удалить резервную копию от ${new Date(copy.ts).toLocaleString("ru-RU")}? Вернуть её будет нельзя.`)) return;
    try {
      deleteSafetyCopy(localStore, copy.ts);
      setSafetyCopies(listSafetyCopies(localStore));
      haptic("light");
    } catch (e) {
      // storage unavailable
    }
  };

  const restoreSafetyCopy = (copy) => {
    if (!window.confirm(`Вернуть копию от ${new Date(copy.ts).toLocaleString("ru-RU")}? Текущие данные будут заменены (их копия сохранится).`)) return;
    takeSafetyCopy("before-restore");
    updateData((prev) => restoreSnapshot(prev, copy.data));
    haptic("success");
  };

  const restoreTrashed = (id) => {
    haptic("light");
    updateData((prev) => restoreMatchFromTrash(prev, id));
  };

  const removePlayer = (id) => {
    const p = data.players.find((x) => x.id === id);
    if (!window.confirm(`Удалить игрока ${p ? p.name : ""}? Его партии останутся в истории, но пропадут из статистики.`)) return;
    updateData((prev) => ({
      ...prev,
      players: prev.players.filter((p) => p.id !== id),
    }));
    setSelected((s) => s.filter((x) => x !== id));
  };

  const toggleSelect = (id) => {
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
    setDiceRolls(null);
    setHandicaps({});
    haptic("light");
  };

  const selectAllPlayers = () => {
    const busy = busyPlayerIds(data.activeGames);
    setSelected(data.players.filter((p) => !busy.has(p.id)).map((p) => p.id));
    setDiceRolls(null);
    haptic("light");
  };

  const rollDiceFor = (ids) => {
    if (!ids || ids.length < 2) return;
    haptic("medium");
    setDiceRolling(true);
    let count = 0;
    const totalTicks = 9;
    const timer = setInterval(() => {
      const next = {};
      ids.forEach((id) => {
        next[id] = 1 + Math.floor(Math.random() * 6);
      });
      setDiceRolls(next);
      count += 1;
      if (count >= totalTicks) {
        clearInterval(timer);
        setDiceRolling(false);
      }
    }, 90);
  };

  const breakerInfo = useMemo(() => {
    if (!diceRolls) return { breakerId: null, tie: false, leaders: [] };
    const ids = selected.filter((id) => diceRolls[id] !== undefined);
    if (ids.length < 2) return { breakerId: null, tie: false, leaders: [] };
    const max = Math.max(...ids.map((id) => diceRolls[id]));
    const leaders = ids.filter((id) => diceRolls[id] === max);
    return leaders.length === 1
      ? { breakerId: leaders[0], tie: false, leaders }
      : { breakerId: null, tie: true, leaders };
  }, [diceRolls, selected]);

  const buildTargets = (mode, ids) => {
    const gm = mode ? RUSSIAN_MODES[mode] : null;
    if (!gm?.target) return null;
    const goal = gm.target === 8 ? goalOverride || gm.target : gm.target;
    const t = {};
    ids.forEach((id) => {
      const handicap = handicaps[id];
      t[id] = handicapOpen && Number.isInteger(handicap) && handicap >= 1 ? Math.min(goal, handicap) : goal;
    });
    return t;
  };

  // A fresh running game. Kolhoz games keep the circle of positions (who pots
  // against whom) — the order players were picked in is the first circle.
  const newGame = ({
    participants,
    gameType,
    mode,
    targets = null,
    breakerId = null,
    extra = {},
  }) => {
    // Every new game starts with ball value 1; players switch it themselves.
    setBallValue(1);
    const scores = {};
    participants.forEach((id) => (scores[id] = 0));
    return {
      id: uid(),
      participants: [...participants],
      scores,
      baseScores: scores,
      events: [],
      undone: [],
      breakerId,
      gameType,
      mode,
      targets,
      startedAt: new Date().toISOString(),
      startedBy: authorRef.current,
      trimmedRound: -1,
      ...(mode === "kolhoz" && participants.length >= 2 ? { kolhoz: { order: [...participants], rounds: [] } } : {}),
      ...extra,
    };
  };

  const openGame = (id) => {
    haptic("light");
    setCurrentGameId(id);
    const opening = data.activeGames.find(g => g.id === id);
    setGameMode(!!opening && opening.participants.length === 2 && !opening.kolhoz);
    setTieCandidates(null);
    setTableLit(true);
    setMenuVisible(true);
    setTab("play");
  };

  const leaveToGameList = () => {
    haptic("light");
    setCurrentGameId(null);
    setGameMode(false);
    setTieCandidates(null);
  };

  const activeGameNow = () => data.activeGames.find((g) => g.id === gameIdRef.current) || null;

  // Updates the game this device has open (other running games are untouched).
  const updateCurrentGame = (fn) => {
    updateData((prev) => {
      const id = gameIdRef.current;
      const g = prev.activeGames.find((x) => x.id === id);
      if (!g) return prev;
      let next;
      try { next = fn(g); }
      catch (e) {
        if (e.code !== "GAME_EVENT_LIMIT") throw e;
        setTimeout(() => window.alert(e.message), 0);
        return prev;
      }
      if (!next || next === g) return prev;
      return { ...prev, activeGames: prev.activeGames.map((x) => (x.id === id ? next : x)) };
    });
  };

  const makeResultCard = async match => {
    setCardBusy(true);
    try {
      const label = match.mode && RUSSIAN_MODES[match.mode] ? RUSSIAN_MODES[match.mode].name : GAME_TYPES[match.gameType || "russian"].label;
      const blob = await renderResultCard(match, nameById, label);
      setResultCard({ blob, url: URL.createObjectURL(blob) });
    } catch { window.alert("Не удалось создать карточку результата. Можно отправить результат текстом."); }
    finally { setCardBusy(false); }
  };
  const closeResultCard = () => { if (resultCard) URL.revokeObjectURL(resultCard.url); setResultCard(null); };

  const startGame = () => {
    if (selected.length < 1) return;
    const busy = selected.filter((id) => busyPlayerIds(data.activeGames).has(id));
    if (busy.length) {
      setError(`${busy.map(nameById).join(", ")} уже играет за другим столом`);
      return;
    }
    setError("");
    haptic("medium");
    setTableLit(true);
    const breakerId = selected.includes(manualBreaker) ? manualBreaker : breakerInfo.breakerId || null;
    const gameType = data.gameType || "russian";
    const mode = gameType === "russian" ? data.russianMode || "free" : null;
    if (customGoal && mode && RUSSIAN_MODES[mode]?.target === 8 && !goalOverride) {
      setError("Укажите цель от 1 до 99 шаров");
      return;
    }
    const game = newGame({ participants: selected, gameType, mode, targets: buildTargets(mode, selected), breakerId });
    updateData((prev) => {
      let activeSeries = prev.activeSeries;
      if (!activeSeries && seriesPick > 1 && selected.length >= 2) {
        activeSeries = {
          id: uid(),
          targetWins: seriesPick,
          bestOf: seriesPick * 2 - 1,
          participants: [...selected],
          wins: {},
        };
      }
      return { ...prev, activeSeries, activeGames: [...prev.activeGames, game] };
    });
    setCurrentGameId(game.id);
    setGameMode(false);
    setSelected([]);
    setManualBreaker(null);
    setDiceRolls(null);
    setHandicaps({});
  };

  const nextBreaker = (match) => {
    if (!match?.breakerId || match.participants.length < 2) return null;
    const index = match.participants.indexOf(match.breakerId);
    return index < 0 ? null : match.participants[(index + 1) % match.participants.length];
  };

  const startRematch = (participants, from = null) => {
    haptic("medium");
    setTableLit(true);
    const gameType = (from && from.gameType) || data.gameType || "russian";
    const mode = from ? from.mode || null : gameType === "russian" ? data.russianMode || "free" : null;
    const gm = mode ? RUSSIAN_MODES[mode] : null;
    const targets = gm?.target
      ? Object.fromEntries(participants.map(id => [id, from?.targets?.[id] || gm.target]))
      : null;
    const game = newGame({ participants, gameType, mode, targets, breakerId: rotateBreaker ? nextBreaker(from) : from?.breakerId || null });
    updateData((prev) => ({ ...prev, activeGames: [...prev.activeGames, game] }));
    setCurrentGameId(game.id);
    setGameMode(false);
    setVictory(null);
    setTab("play");
  };

  const cancelSeries = () => {
    if (!window.confirm("Завершить матч досрочно?")) return;
    haptic("warning");
    updateData((prev) => ({ ...prev, activeSeries: null }));
    setSeriesPick(1);
  };

  const startTournament = () => {
    if (selected.length !== 4 && selected.length !== 8) return;
    haptic("medium");
    updateData((prev) => ({
      ...prev,
      activeBracket: {
        id: uid(),
        participants: [...selected],
        rounds: buildBracketRounds(selected),
        champion: null,
      },
    }));
    setSelected([]);
    setDiceRolls(null);
  };

  const startBracketMatch = (roundIdx, matchIdx) => {
    const bracket = data.activeBracket;
    if (!bracket) return;
    const m = bracket.rounds[roundIdx] && bracket.rounds[roundIdx][matchIdx];
    if (!m || !m.a || !m.b || m.winnerId) return;
    // The same bracket match may already be running on another table.
    const running = data.activeGames.find((g) => g.bracketRound === roundIdx && g.bracketMatch === matchIdx);
    if (running) return openGame(running.id);
    haptic("medium");
    setTableLit(true);
    const gameType = data.gameType || "russian";
    const mode0 = gameType === "russian" ? data.russianMode || "free" : null;
    const mode = mode0 === "kolhoz" ? "free" : mode0; // a bracket match is always one on one
    const game = newGame({
      participants: [m.a, m.b],
      gameType,
      mode,
      targets: buildTargets(mode, [m.a, m.b]),
      extra: { bracketRound: roundIdx, bracketMatch: matchIdx },
    });
    updateData((prev) => ({ ...prev, activeGames: [...prev.activeGames, game] }));
    setCurrentGameId(game.id);
  };

  const cancelBracket = () => {
    if (!window.confirm("Завершить турнир досрочно?")) return;
    haptic("warning");
    updateData((prev) => ({ ...prev, activeBracket: null }));
  };

  const addPoint = (playerId, delta, { fast = false } = {}) => {
    // Guards against the same tap firing twice on mobile (touch + synthetic
    // click both landing) without blocking genuinely separate fast taps —
    // real double-fires land within the same event loop turn, well under 70ms.
    // The big-mode zones react to pointerdown (one event per tap, no click
    // to duplicate it), so they skip the guard entirely via `fast`.
    if (!fast) {
      const tapKey = `${playerId}:${delta}`;
      const now = Date.now();
      if (lastTapRef.current.key === tapKey && now - lastTapRef.current.ts < 70) return;
      lastTapRef.current = { key: tapKey, ts: now };
    }
    if ((activeGameNow()?.events?.length || 0) >= EVENT_LIMIT) { window.alert("Достигнут предел действий: завершите партию и начните новую. Счёт сохранён."); return; }
    haptic("light");
    if (!fast) setScorePulse({ pid: playerId, ts: Date.now() });
    // Each tap is recorded as its own event, so taps made on another club
    // member's device at the same time are merged in rather than overwritten.
    updateCurrentGame((g) => addGameEvent(g, { id: uid(), pid: playerId, d: delta, ts: Date.now(), by: authorRef.current }));
  };

  const setScore = (playerId, value) => {
    if ((activeGameNow()?.events?.length || 0) >= EVENT_LIMIT) { window.alert("Достигнут предел действий в партии. Счёт сохранён."); return; }
    const n = Math.max(0, Math.min(999, Math.floor(Number(value) || 0)));
    updateCurrentGame((g) => {
      if ((g.scores[playerId] || 0) === n) return g;
      return addGameEvent(g, { id: uid(), pid: playerId, v: n, ts: Date.now(), by: authorRef.current });
    });
  };

  const undoLast = () => {
    haptic("light");
    updateCurrentGame((g) => (canUndoGame(g) ? undoGameEvent(g) : g));
  };

  const hasKolhozPoints = (g) => Object.values(g.scores).some((v) => v > 0);
  const openKolhozPositions = (next = false) => {
    const g = activeGameNow();
    if (!g?.kolhoz || (next && !hasKolhozPoints(g))) return;
    haptic("light");
    setKolhozPick(null);
    setKolhozDraft({ gameId: g.id, round: g.kolhoz.rounds.length, order: next
      ? kolhozSuggestOrder(g.kolhoz.order)
      : [...g.kolhoz.order], next });
  };

  const tapKolhozSeat = (i) => {
    haptic("light");
    if (kolhozPick === null || kolhozPick === i) {
      setKolhozPick(kolhozPick === i ? null : i);
      return;
    }
    setKolhozDraft((d) => (d ? { ...d, order: kolhozSwap(d.order, kolhozPick, i) } : d));
    setKolhozPick(null);
  };

  const confirmKolhozPositions = () => {
    if (!kolhozDraft) return;
    haptic("medium");
    const { gameId, round, order, next } = kolhozDraft;
    updateCurrentGame((g) => {
      if (!g.kolhoz || g.id !== gameId || g.kolhoz.rounds.length !== round || (next && !hasKolhozPoints(g))) return g;
      return next ? startKolhozRound(g, order) : setKolhozOrder(g, order);
    });
    setKolhozDraft(null);
    setKolhozPick(null);
  };

  const cancelGame = () => {
    if (!window.confirm("Отменить текущую партию без сохранения?")) return;
    haptic("warning");
    const id = gameIdRef.current;
    updateData((prev) => ({ ...prev, activeGames: prev.activeGames.filter((g) => g.id !== id) }));
    setCurrentGameId(null);
    setGameMode(false);
    setTieCandidates(null);
    setSelected([]);
    setDiceRolls(null);
  };

  const finalizeGame = (winnerId) => {
    const g = activeGameNow();
    if (!g) return;
    const durationMs = g.startedAt ? Date.now() - new Date(g.startedAt).getTime() : 0;
    const solo = g.participants.length === 1;

    // Best-of-N series update
    let nextSeries = data.activeSeries;
    let seriesInfo = null;
    const s = data.activeSeries;
    const sameSet =
      s &&
      !solo &&
      s.participants.length === g.participants.length &&
      s.participants.every((id) => g.participants.includes(id));
    if (sameSet) {
      const wins = { ...s.wins, [winnerId]: (s.wins[winnerId] || 0) + 1 };
      const champion = wins[winnerId] >= s.targetWins ? winnerId : null;
      seriesInfo = { wins, targetWins: s.targetWins, bestOf: s.bestOf, participants: s.participants, champion };
      nextSeries = champion ? null : { ...s, wins };
    }

    // Kolhoz: pair results add up over every round (circle of positions).
    const kRounds = g.kolhoz && !solo ? kolhozAllRounds(g) : null;
    const settlement = kRounds
      ? kolhozSettlement(g.participants, kRounds)
      : g.mode === "kolhoz" && !solo
      ? buildKolhozSettlement(g.participants, g.scores)
      : null;
    const kNet = kRounds ? kolhozNet(settlement) : null;
    const finalScores = kRounds ? kolhozGross(g.participants, kRounds) : g.scores;

    // Tournament bracket advance
    let bracketUpdate = null;
    let bracketInfo = null;
    if (g.bracketRound != null && g.bracketMatch != null && data.activeBracket) {
      const bracket = data.activeBracket;
      const rounds = bracket.rounds.map((r) => r.map((mm) => ({ ...mm })));
      rounds[g.bracketRound][g.bracketMatch].winnerId = winnerId;
      let champion = bracket.champion;
      const isFinal = g.bracketRound + 1 >= rounds.length;
      if (!isFinal) {
        const nextIdx = Math.floor(g.bracketMatch / 2);
        const slot = g.bracketMatch % 2 === 0 ? "a" : "b";
        rounds[g.bracketRound + 1][nextIdx][slot] = winnerId;
      } else {
        champion = winnerId;
      }
      bracketUpdate = { ...bracket, rounds, champion };
      bracketInfo = { isFinal, champion: isFinal ? winnerId : null };
    }

    const match = {
      id: resultIdForGame(g.id),
      date: new Date().toISOString(),
      participants: g.participants,
      scores: finalScores,
      winnerId,
      breakerId: g.breakerId || null,
      breakerPotted: null,
      durationMs,
      gameType: g.gameType || "russian",
      mode: g.mode || null,
      solo,
      seriesId: sameSet ? s.id : null,
      settlement,
      ...(kRounds ? { kolhozRounds: kRounds, kolhozNet: kNet } : {}),
      bracketId: bracketUpdate ? bracketUpdate.id : null,
    };

    // Detect newly-unlocked achievements/records by comparing the state
    // right before vs. right after this match is folded in.
    const prevMatches = data.matches;
    const nextMatches = [...prevMatches, match];
    const prevAchievements = computeAchievements(computeStats(data.players, prevMatches), prevMatches);
    const nextAchievements = computeAchievements(computeStats(data.players, nextMatches), nextMatches);
    const newAchievements = [];
    g.participants.forEach((pid) => {
      const before = (prevAchievements[pid] || []).map((b) => b[1]);
      (nextAchievements[pid] || []).forEach(([icon, label]) => {
        if (!before.includes(label)) newAchievements.push({ playerId: pid, icon, label });
      });
    });
    const prevRecords = computeRecords(prevMatches);
    const nextRecords = computeRecords(nextMatches);
    const newRecords = [];
    if (prevRecords.fastest && nextRecords.fastest && nextRecords.fastest.id === match.id) {
      newRecords.push({ type: "fastest", icon: "⚡", label: `Самая быстрая победа — ${formatDuration(match.durationMs)}` });
    }
    if (prevRecords.longest && nextRecords.longest && nextRecords.longest.id === match.id) {
      newRecords.push({ type: "longest", icon: "🕰️", label: `Самая долгая партия — ${formatDuration(match.durationMs)}` });
    }
    if (prevRecords.blow && nextRecords.blow && nextRecords.blow.id === match.id && nextRecords.blowMargin > 0) {
      newRecords.push({ type: "blow", icon: "💥", label: "Самый крупный разгром за всё время" });
    }

    updateData((prev) => ({
      ...prev,
      matches: [...prev.matches.filter((m) => m.id !== match.id), match],
      activeGames: prev.activeGames.filter((x) => x.id !== g.id),
      activeSeries: nextSeries,
      activeBracket: bracketUpdate || prev.activeBracket,
    }));
    setTieCandidates(null);
    setCurrentGameId(null);
    setGameMode(false);
    setSelected([]);
    setDiceRolls(null);
    if (seriesInfo && seriesInfo.champion) setSeriesPick(1);
    setVictory({
      matchId: match.id,
      winnerId,
      participants: g.participants,
      scores: finalScores,
      kolhozNet: kNet,
      kolhozRounds: kRounds,
      durationMs,
      solo,
      mode: g.mode || null,
      targets: g.targets,
      gameType: g.gameType || "russian",
      series: seriesInfo,
      settlement,
      bracket: bracketInfo,
      breakerId: g.breakerId || null,
      breakerPotted: null,
      newAchievements,
      newRecords,
    });
    haptic("success");
    setCelebrate(true);
    setTimeout(() => setCelebrate(false), 1700);
  };

  const closeVictory = () => {
    setTab(victory && victory.bracket ? "play" : "rating");
    setVictory(null);
  };

  const setBreakerPotted = (potted) => {
    if (!victory || !victory.matchId) return;
    // Computed directly from current state rather than read back from the
    // updateData call below — React doesn't run that updater synchronously.
    const updatedMatches = data.matches.map((m) => (m.id === victory.matchId ? { ...m, breakerPotted: potted } : m));
    updateData((prev) => ({
      ...prev,
      matches: prev.matches.map((m) => (m.id === victory.matchId ? { ...m, breakerPotted: potted } : m)),
    }));

    // Whether the break was potted wasn't known yet when finalizeGame ran
    // its achievement/record diff, so check again now that it's answered.
    const newBreakAchievements = [];
    const newBreakRecords = [];
    if (potted === true && victory.breakerId) {
      const prevAch = computeAchievements(computeStats(data.players, data.matches), data.matches);
      const nextAch = computeAchievements(computeStats(data.players, updatedMatches), updatedMatches);
      const before = (prevAch[victory.breakerId] || []).map((b) => b[1]);
      (nextAch[victory.breakerId] || []).forEach(([icon, label]) => {
        if (!before.includes(label)) newBreakAchievements.push({ playerId: victory.breakerId, icon, label });
      });
      const prevRec = computeRecords(data.matches);
      const nextRec = computeRecords(updatedMatches);
      // Unlike fastest/longest/blow (trivially "the record" the first time
      // they exist at all), bestBreaker only appears once someone clears
      // the 3-break threshold — clearing it for the first time is itself
      // the achievement, so don't require a prior record to compare against.
      if (
        nextRec.bestBreaker &&
        nextRec.bestBreaker.playerId === victory.breakerId &&
        (!prevRec.bestBreaker || prevRec.bestBreaker.playerId !== victory.breakerId || prevRec.bestBreaker.pct < nextRec.bestBreaker.pct)
      ) {
        newBreakRecords.push({ type: "bestBreaker", icon: "🎯", label: `Лучший процент разбоя — ${nextRec.bestBreaker.pct}%` });
      }
    }

    setVictory((v) => {
      if (!v) return v;
      const existingAchLabels = (v.newAchievements || []).map((a) => `${a.playerId}:${a.label}`);
      const existingRecordTypes = (v.newRecords || []).map((r) => r.type);
      return {
        ...v,
        breakerPotted: potted,
        newAchievements: [
          ...(v.newAchievements || []),
          ...newBreakAchievements.filter((a) => !existingAchLabels.includes(`${a.playerId}:${a.label}`)),
        ],
        newRecords: [...(v.newRecords || []), ...newBreakRecords.filter((r) => !existingRecordTypes.includes(r.type))],
      };
    });
  };

  const setBreaker = (pid) => {
    if (!victory || !victory.matchId) return;
    updateData((prev) => ({
      ...prev,
      matches: prev.matches.map((m) => (m.id === victory.matchId ? { ...m, breakerId: pid } : m)),
    }));
    setVictory((v) => (v ? { ...v, breakerId: pid } : v));
  };

  const shareVictory = async () => {
    if (!victory) return;
    const shownScores = matchShownScores(victory);
    const names = victory.participants.map((pid) => `${nameById(pid)} ${shownScores[pid] || 0}`).join(" : ");
    const gm = victory.mode ? RUSSIAN_MODES[victory.mode] : null;
    const balances = kolhozExportBalance(victory);
    const balanceText = balances && victory.participants.map((pid) => {
      const n = balances[pid] || 0;
      return `${nameById(pid)} ${n > 0 ? "+" : ""}${n}`;
    }).join(" · ");
    const lines = [
      "🎱 Твой бильярд",
      victory.solo
        ? `Тренировка: ${nameById(victory.participants[0])} — ${victory.scores[victory.participants[0]] || 0} шаров`
        : `🏆 Победа: ${nameById(victory.winnerId)}`,
      !victory.solo ? `${victory.mode === "kolhoz" ? "Набрано очков" : "Счёт"}: ${names}` : "",
      balanceText ? `Итоговый баланс (очки): ${balanceText}` : "",
      gm ? `Режим: ${gm.name} (${gm.alias})` : GAME_TYPES[victory.gameType].label,
      victory.durationMs ? `Время: ${formatDuration(victory.durationMs)}` : "",
      victory.breakerId
        ? `Разбивал: ${nameById(victory.breakerId)}${
            victory.breakerPotted === true ? " (забил с разбоя)" : victory.breakerPotted === false ? " (не забил с разбоя)" : ""
          }`
        : "",
      victory.series
        ? `Матч (Best of ${victory.series.bestOf}): ${victory.series.participants
            .map((pid) => `${nameById(pid)} ${victory.series.wins[pid] || 0}`)
            .join(" : ")}${victory.series.champion ? " — победа в матче!" : ""}`
        : "",
    ].filter(Boolean);
    const text = lines.join("\n");
    try {
      if (await shareText({ text })) return;
    } catch (e) {
      // fall through to clipboard
    }
    try {
      await navigator.clipboard.writeText(text);
      window.alert("Результат скопирован — вставьте в чат!");
    } catch (e) {
      window.alert(text);
    }
  };

  const attemptFinish = () => {
    const g = activeGameNow();
    if (!g) return;
    const standing = gameStandings(g);
    const max = Math.max(...g.participants.map((id) => standing[id] || 0));
    const leaders = g.participants.filter((id) => (standing[id] || 0) === max);
    if (leaders.length === 1) {
      finalizeGame(leaders[0]);
    } else {
      setTieCandidates(leaders);
    }
  };

  const deleteMatch = (id) => {
    if (!window.confirm("Удалить партию из истории? Она попадёт в корзину — вернуть её можно внизу вкладки «История».")) return;
    haptic("light");
    updateData((prev) => moveMatchToTrash(prev, id));
    setSelectedMatchId((cur) => (cur === id ? null : cur));
  };

  const startEditMatch = (m) => {
    haptic("light");
    const scores = {};
    m.participants.forEach((pid) => {
      scores[pid] = (m.scores && m.scores[pid]) || 0;
    });
    setEditDraft({ scores, ...(m.kolhozRounds ? { rounds: m.kolhozRounds.map((r) => ({ order: [...r.order], scores: { ...r.scores } })) } : {}) });
    setEditMatchId(m.id);
  };

  const cancelEditMatch = () => {
    setEditMatchId(null);
    setEditDraft(null);
  };

  const saveEditMatch = () => {
    if (!editMatchId || !editDraft) return;
    haptic("medium");
    updateData((prev) => {
      const idx = prev.matches.findIndex((m) => m.id === editMatchId);
      if (idx === -1) return prev;
      const old = prev.matches[idx];
      const edited = editCompletedMatch(old, editDraft.scores, editDraft.rounds);
      const winnerId = edited.winnerId;
      const matches = [...prev.matches];
      matches[idx] = edited;

      let activeSeries = prev.activeSeries;
      if (old.seriesId && activeSeries && activeSeries.id === old.seriesId && winnerId !== old.winnerId) {
        const wins = { ...activeSeries.wins };
        wins[old.winnerId] = Math.max(0, (wins[old.winnerId] || 0) - 1);
        wins[winnerId] = (wins[winnerId] || 0) + 1;
        activeSeries = { ...activeSeries, wins };
      }

      return { ...prev, matches, activeSeries };
    });
    setEditMatchId(null);
    setEditDraft(null);
  };

  const handleSendMagicLink = async () => {
    const email = authEmail.trim();
    if (!email) return;
    setAuthStatus("sending");
    setAuthError("");
    try {
      await sendMagicLink(email);
      setAuthStatus("sent");
    } catch (e) {
      setAuthStatus("error");
      setAuthError(e.message || "Не удалось отправить код");
    }
  };

  const handlePasswordSignIn = async (event) => {
    event.preventDefault();
    if (!authEmail.trim() || !authPassword) return;
    setAuthStatus("sending");
    setAuthError("");
    try {
      await signInWithPassword(authEmail.trim(), authPassword);
      setAuthPassword("");
      setAuthStatus("idle");
    } catch (error) {
      setAuthPassword("");
      setAuthStatus("error");
      setAuthError(error.message);
    }
  };

  const handleVerifyCode = async () => {
    const code = authCode.trim();
    const email = authEmail.trim();
    if (!code || !email) return;
    setAuthStatus("verifying");
    setAuthError("");
    try {
      await verifyEmailOtp(email, code);
      setAuthCode("");
      setAuthStatus("idle");
    } catch (e) {
      setAuthStatus("error");
      setAuthError(e.message || "Неверный или устаревший код");
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthStatus("sending");
    setAuthError("");
    try {
      await signInWithGoogle();
      if (isNativeApp()) setAuthStatus("idle");
    } catch (e) {
      setAuthStatus("error");
      setAuthError(e.message || "Не удалось войти через Google");
    }
  };

  const handleSignOut = async () => {
    try {
      await flushPersist();
      workspace.beforeSignOut();
      await clubSignOut();
    } catch {
      workspace.signOutFailed?.();
      window.alert("Не удалось выйти из аккаунта. Проверьте соединение и попробуйте снова.");
    }
  };

  // Wipe everything this app keeps on the device (and in Telegram's cloud),
  // then start fresh. Club data on the server is untouched — it belongs to
  // the club; this device just signs out of it.
  const [wipeBusy, setWipeBusy] = useState(false);
  const wipeLocalAndReload = async () => {
    pendingPersistRef.current = null;
    if (persistTimerRef.current) clearTimeout(persistTimerRef.current);
    if (clubRetryRef.current) clearTimeout(clubRetryRef.current);
    try {
      Object.keys(window.localStorage)
        .filter((k) => k.startsWith("billiards-"))
        .forEach((k) => window.localStorage.removeItem(k));
    } catch (e) {
      // storage unavailable
    }
    await clearCloud().catch(() => {});
    window.location.reload();
  };

  const deleteDeviceData = async () => {
    const typed = window.prompt(
      "Удалить все данные приложения с этого устройства (игроки, партии, корзина, резервные копии" +
        (authSession ? ", вход в аккаунт" : "") +
        ")? Будут удалены локальные копии всех аккаунтов на этом устройстве. Облачные данные аккаунтов и клубов останутся.\n\nЧтобы подтвердить, напишите: удалить"
    );
    if (!typed || typed.trim().toLowerCase() !== "удалить") return;
    setWipeBusy(true);
    if (authSession) {
      workspace.beforeSignOut();
      try { await clubSignOut(); }
      catch {
        setWipeBusy(false); workspace.signOutFailed?.();
        window.alert("Не удалось выйти из аккаунта. Очистка не выполнена — повторите после проверки соединения.");
        return;
      }
    }
    await wipeLocalAndReload();
  };

  const deleteAccount = async () => {
    if (!cloudAllowed.current) return;
    const typed = window.prompt(
      "Удалить аккаунт навсегда?\n\n• личные данные в облаке удалятся;\n• вы выйдете из всех клубов;\n• клубы, где вы единственный участник, удалятся вместе с данными;\n• общие данные других участников останутся;\n• локальные копии этого аккаунта удалятся;\n• гостевые данные и другие аккаунты останутся.\n\nЧтобы подтвердить, напишите: удалить"
    );
    if (!typed || typed.trim().toLowerCase() !== "удалить") return;
    setWipeBusy(true);
    const deletingUser = authSession.user.id;
    pendingPersistRef.current = null;
    if (persistTimerRef.current) clearTimeout(persistTimerRef.current);
    workspaceAliveRef.current = false;
    workspace.beforeSignOut();
    try {
      await deleteMyAccount();
      purgeUserWorkspaces(window.localStorage, deletingUser);
      window.location.reload();
    } catch (e) {
      workspaceAliveRef.current = true;
      workspace.signOutFailed?.();
      setWipeBusy(false);
      window.alert(e.message || "Не удалось удалить аккаунт");
    }
  };

  const rememberMyName = () => {
    const n = myName.trim().slice(0, 40);
    try {
      localStore.setItem(NAME_KEY, n);
    } catch (e) {
      // not critical
    }
    return n || (authSession && authSession.user && authSession.user.email ? authSession.user.email.split("@")[0] : "");
  };

  const saveMyClubName = async () => {
    if (!cloudAllowed.current || !clubTermsAccepted) return;
    if (!club) return;
    const n = rememberMyName();
    setNameMsg("");
    try {
      await setMyClubName(club.id, n);
      setClubNameSaved(n);
      setNameMsg("Сохранено");
    } catch (e) {
      setNameMsg(e.message || "Не удалось сохранить имя");
    }
  };

  useEffect(() => {
    if (!cloudAccount || !club) {
      setClubNameSaved(null);
      return;
    }
    let alive = true;
    getMyClubName(club.id)
      .then((n) => {
        if (!alive) return;
        setClubNameSaved(n);
        if (n && !myName) setMyName(n);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [club, cloudAccount]);

  const handleCreateClub = async () => {
    if (!cloudAllowed.current || !clubTermsAccepted) return;
    setClubBusy(true);
    setClubError("");
    try {
      const newClub = await createClub(clubNameInput.trim(), rememberMyName());
      workspace.selectClub(newClub);
      setClubNameInput("");
    } catch (e) {
      setClubError(e.message || "Не удалось создать клуб");
    } finally {
      setClubBusy(false);
    }
  };

  const handleJoinClub = async () => {
    if (!clubCodeInput.trim() || !clubTermsAccepted) return;
    setClubBusy(true);
    setClubError("");
    try {
      const joined = await joinClub(clubCodeInput.trim(), rememberMyName());
      if (blockedClubList.some(x => x.id === joined.id)) {
        await leaveClub(joined.id);
        throw new Error("Клуб заблокирован. Сначала снимите блокировку в разделе ниже.");
      }
      workspace.selectClub(joined);
      setClubCodeInput("");
    } catch (e) {
      setClubError(e.message || "Не удалось присоединиться к клубу");
    } finally {
      setClubBusy(false);
    }
  };

  const openClubHistory = async () => {
    if (!cloudAllowed.current || !club) return;
    setClubHistory(null);
    setClubHistoryError("");
    try {
      const [items, members] = await Promise.all([listClubHistory(club.id), getClubMembers(club.id).catch(() => [])]);
      setClubHistory(items);
      setClubMembers(members);
    } catch (e) {
      setClubHistoryError(e.message || "Не удалось загрузить историю");
      setClubHistory([]);
    }
  };

  const restoreClubSnapshot = async (h) => {
    if (!cloudAllowed.current) return;
    if (!window.confirm(`Вернуть состояние клуба от ${new Date(h.saved_at).toLocaleString("ru-RU")} (${h.matches_count} парт.)? Текущее состояние тоже сохранится в истории.`)) return;
    setClubHistoryBusy(true);
    setClubHistoryError("");
    try {
      await restoreClubHistory(h.id);
      const fresh = await fetchClubState(club.id);
      // Applied as a fresh local change: every restored record counts as just
      // edited, so older deletions on other members' devices can't win the merge.
      if (fresh && fresh.data) updateData((prev) => restoreSnapshot(prev, fresh.data));
      setClubHistory(await listClubHistory(club.id));
      haptic("success");
    } catch (e) {
      setClubHistoryError(e.message || "Не удалось восстановить");
    } finally {
      setClubHistoryBusy(false);
    }
  };

  const handleBlockClub = async () => {
    if (!club || clubBusy) return;
    if (!window.confirm("Заблокировать клуб и выйти из него? Текущие игроки и партии клуба будут убраны с этого устройства. Серверные данные участников и ручные резервные копии останутся. Сначала сохраните нужные результаты в JSON-копию.")) return;
    setClubBusy(true);
    const blocked = club;
    let blockStored = false;
    clubBlockRef.current = club.id;
    if (clubRetryRef.current) clearTimeout(clubRetryRef.current);
    try {
      setClubBlocked(clubSafetyStorage, authSession.user.id, blocked, true);
      blockStored = true;
      await leaveClub(club.id);
      pendingPersistRef.current = null;
      if (persistTimerRef.current) clearTimeout(persistTimerRef.current);
      await localAdapter.set(STORAGE_KEY, JSON.stringify(loadInitial()), false);
      localStore.removeItem(CLUB_SYNCED_KEY);
      localStore.removeItem(CURRENT_GAME_KEY);
      window.location.reload();
    } catch (error) {
      if (!blockStored) {
        clubBlockRef.current = null;
        setClubBusy(false);
        setClubError("Не удалось сохранить блокировку на устройстве");
        return;
      }
      // A local block stays in place even when the server cannot be reached.
      pendingPersistRef.current = null;
      setData(loadInitial());
      try { cacheAcceptedState(loadInitial()); } catch { /* Storage failure is reported below. */ }
      setClubError("Клуб скрыт на устройстве. Выход на сервере мог не завершиться — проверьте соединение и повторите позже.");
      setClubBusy(false);
      window.alert("Клуб скрыт на устройстве. Выход на сервере мог не завершиться — проверьте соединение и повторите позже.");
      workspace.selectPersonal();
    }
  };

  const handleLeaveClub = async () => {
    if (!cloudAllowed.current || !club) return;
    if (!window.confirm("Покинуть клуб? Локальные данные на этом устройстве останутся, но общий доступ прекратится.")) return;
    setClubBusy(true);
    try {
      await leaveClub(club.id);
      workspace.selectClub(null);
    } catch (e) {
      setClubError(e.message || "Не удалось покинуть клуб");
    } finally {
      setClubBusy(false);
    }
  };

  const clearAll = () => {
    if (
      !window.confirm(
        club
          ? "Удалить всех игроков, историю партий и тренировок? Данные очистятся и у всех участников клуба (прежнее состояние сохранится в истории изменений клуба)."
          : "Удалить всех игроков, историю партий и тренировок? Копия сохранится на этом устройстве, вернуть её можно в разделе «Резервная копия»."
      )
    )
      return;
    takeSafetyCopy("clear-all");
    haptic("warning");
    updateData((prev) => ({
      practiceSessions: [],
      practiceResetAt: Date.now(),
      players: [],
      matches: [],
      trash: [...(prev.trash || []), ...prev.matches.map((m) => ({ ...m, deletedAt: Date.now() }))].slice(-300),
      activeGames: [],
      activeSeries: null,
      activeBracket: null,
      theme: prev.theme,
      gameType: prev.gameType,
      russianMode: prev.russianMode,
    }));
    setSelected([]);
    setTieCandidates(null);
    setDiceRolls(null);
  };

  const setGameType = (type) => {
    haptic("light");
    setTableLit(true);
    updateData((prev) => ({ ...prev, gameType: type }));
  };

  const setRussianMode = (mode) => {
    haptic("light");
    setGoalOverride(null);
    setCustomGoal(false);
    setHandicaps({});
    updateData((prev) => ({ ...prev, russianMode: mode }));
  };

  const stats = useMemo(() => computeStats(data.players, data.matches), [data.players, data.matches]);

  const nameById = useCallback(
    (id) => data.players.find((p) => p.id === id)?.name || "?",
    [data.players]
  );

  const sortedHistory = useMemo(
    () => [...data.matches].sort((a, b) => new Date(b.date) - new Date(a.date)),
    [data.matches]
  );

  const filteredHistory = useMemo(() => {
    let list = sortedHistory;
    if (dateFilter) {
      list = list.filter((m) => new Date(m.date).toISOString().slice(0, 10) === dateFilter);
    }
    const q = historyNameFilter.trim().toLowerCase();
    if (q) {
      list = list.filter((m) => m.participants.some((pid) => (nameById(pid) || "").toLowerCase().includes(q)));
    }
    return list;
  }, [sortedHistory, dateFilter, historyNameFilter, nameById]);

  // Everything on the Рейтинг tab except achievements follows the filters.
  const fMatches = useMemo(() => filterMatches(data.matches, statsFilter), [data.matches, statsFilter]);
  const fStats = useMemo(() => computeStats(data.players, fMatches), [data.players, fMatches]);
  const h2hMatrix = useMemo(() => computeHeadToHeadMatrix(data.players, fMatches), [data.players, fMatches]);
  const activity = useMemo(() => computeActivity(fMatches), [fMatches]);
  const tempoData = useMemo(() => buildMatchTempo(fMatches), [fMatches]);
  const summary = useMemo(() => buildPeriodSummary(data.players, fMatches), [data.players, fMatches]);
  const profile = useMemo(
    () => (profilePid ? computePlayerProfile(profilePid, data.players, fMatches) : null),
    [profilePid, data.players, fMatches]
  );

  const chartData = useMemo(
    () => fStats.map((s) => ({ name: s.name, Победы: s.wins, Поражения: s.losses, "% побед": s.winPct })),
    [fStats]
  );

  const trendData = useMemo(() => buildRatingTrend(data.players, fMatches), [data.players, fMatches]);

  const streakLeaders = useMemo(
    () => [...fStats].filter((s) => s.bestStreak > 0).sort((a, b) => b.bestStreak - a.bestStreak).slice(0, 5),
    [fStats]
  );

  const playerColor = useCallback(
    (id) => {
      const idx = data.players.findIndex((p) => p.id === id);
      if (idx < 0) return AVATAR_COLORS[0];
      return data.players[idx].color || AVATAR_COLORS[idx % AVATAR_COLORS.length];
    },
    [data.players]
  );

  const records = useMemo(() => computeRecords(fMatches), [fMatches]);

  const achievements = useMemo(() => computeAchievements(stats, data.matches), [stats, data.matches]);

  const h2hStats = useMemo(() => {
    const { a, b } = h2h;
    if (!a || !b || a === b) return null;
    const ms = fMatches.filter((m) => !m.solo && m.participants.length === 2 && m.participants.includes(a) && m.participants.includes(b));
    let wa = 0;
    let wb = 0;
    let ba = 0;
    let bb = 0;
    ms.forEach((m) => {
      if (m.winnerId === a) wa += 1;
      else if (m.winnerId === b) wb += 1;
      ba += (m.scores && m.scores[a]) || 0;
      bb += (m.scores && m.scores[b]) || 0;
    });
    return { games: ms.length, wa, wb, ba, bb };
  }, [h2h, fMatches]);

  const selectedMatch = useMemo(
    () => data.matches.find((m) => m.id === selectedMatchId) || null,
    [data.matches, selectedMatchId]
  );
  const selectedMatchScores = matchShownScores(selectedMatch);

  const exportCsv = async () => {
    const rows = sortedHistory.map((m) => ({
      Дата: new Date(m.date).toLocaleDateString("ru-RU"),
      Время: new Date(m.date).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }),
      Игроки: m.participants.map(nameById).join(", "),
      Счёт: m.participants.map((pid) => `${nameById(pid)}: ${(m.scores && m.scores[pid]) || 0}`).join(" | "),
      Победитель: nameById(m.winnerId),
      Начинал: m.breakerId ? nameById(m.breakerId) : "",
      "Забил с разбоя": m.breakerId ? (m.breakerPotted === true ? "Да" : m.breakerPotted === false ? "Нет" : "") : "",
      "Длительность, мин": m.durationMs ? Math.round(m.durationMs / 60000) : "",
    }));
    const statRows = stats.map((s) => ({
      Игрок: s.name,
      Игр: s.games,
      Побед: s.wins,
      Поражений: s.losses,
      "% побед": s.winPct,
      "Текущая серия": s.currentStreak,
      "Лучшая серия": s.bestStreak,
      "Шаров всего": s.totalBalls,
      "Шаров за игру": Math.round(s.avgBalls * 10) / 10,
      Разбоев: s.breaksCount,
      "% разбоя": s.breaksCount ? s.breakPct : "",
    }));
    const csv = buildCsv([
      { title: "Статистика", rows: statRows },
      { title: "История партий", rows },
    ]);
    try {
      await exportTextFile(`billiards-${new Date().toISOString().slice(0, 10)}.csv`, csv, "text/csv;charset=utf-8");
    } catch (e) { window.alert("Не удалось сохранить таблицу. Попробуйте ещё раз."); }
  };

  const exportBackup = async () => {
    try {
      await exportTextFile(`billiards-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, null, 2), "application/json");
    } catch (e) { window.alert("Не удалось сохранить копию. Попробуйте ещё раз."); }
  };

  const importBackup = (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    e.target.value = "";
    try {
      validateBackupFile(file);
    } catch (error) {
      window.alert(error.message);
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => window.alert("Не удалось прочитать файл резервной копии");
    reader.onload = (ev) => {
      try {
        const parsed = parseBackup(ev.target.result);
        if (!window.confirm("Заменить текущие данные резервной копией?")) return;
        takeSafetyCopy("import-backup");
        const next = normalizeData(parsed);
        updateData((prev) => restoreSnapshot(prev, next));
      } catch (err) {
        window.alert("Не удалось прочитать файл резервной копии");
      }
    };
    reader.readAsText(file);
  };

  const importPlayerPhoto = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 20 * 1024 * 1024) {
      window.alert("Выберите обычное фото JPG, PNG или WebP размером до 20 МБ — приложение само его сожмёт.");
      return;
    }
    try {
      const imageUrl = URL.createObjectURL(file);
      try {
        const image = new Image();
        image.src = imageUrl;
        await image.decode();
        let result = "";
        for (const size of [384, 320, 256]) {
          const scale = Math.min(1, size / Math.max(image.naturalWidth, image.naturalHeight));
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
          canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
          canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
          for (const quality of [0.76, 0.64, 0.52]) {
            result = canvas.toDataURL("image/jpeg", quality);
            if (result.length <= 145_000) break;
          }
          if (result.length <= 145_000) break;
        }
        if (!result.startsWith("data:image/jpeg;base64,") || result.length > 145_000) {
          throw new Error("Фото не удалось уменьшить до допустимого размера.");
        }
        updateData(prev => ({ ...prev, players: prev.players.map(p => p.id === avatarPlayerId ? { ...p, photo: result } : p) }));
      } finally {
        URL.revokeObjectURL(imageUrl);
      }
    } catch (err) {
      window.alert(err?.message || "Не удалось обработать это изображение.");
    }
  };

  const activeGame = data.activeGames.find((g) => g.id === currentGameId) || null;
  const gameRunning = !!activeGame;

  const nativeBackRef = useRef(null);
  nativeBackRef.current = () => {
    if (avatarPlayerId) return setAvatarPlayerId(null);
    if (resultCard) return closeResultCard();
    if (showOnboarding) return dismissOnboarding();
    if (tieCandidates) return setTieCandidates(null);
    if (scoreWheelPid) return setScoreWheelPid(null);
    if (kolhozDraft) return setKolhozDraft(null);
    if (editMatchId) return cancelEditMatch();
    if (profilePid) return setProfilePid(null);
    if (clubHistory !== undefined) return setClubHistory(undefined);
    if (rulesOpen) return setRulesOpen(false);
    if (victory) return closeVictory();
    if (selectedMatchId) return setSelectedMatchId(null);
    if (gameMode) return setGameMode(false);
    if (currentGameId) return leaveToGameList();
    if (tab === "settings" && settingsPage) return setSettingsPage(null);
    if (tab !== "play") return setTab("play");
    flushPersist();
    minimizeNativeApp();
  };
  const nativeFlushRef = useRef(flushPersist);
  nativeFlushRef.current = flushPersist;
  useEffect(() => listenToNativeApp({
    back: () => nativeBackRef.current?.(),
    pause: () => nativeFlushRef.current(),
  }), []);

  // Keep the screen on while a match is in progress (the OS releases the lock
  // whenever the app goes to the background, so it is re-requested on return).
  useEffect(() => {
    if (!gameRunning || typeof navigator === "undefined" || !navigator.wakeLock) return;
    let lock = null;
    let cancelled = false;
    const acquire = async () => {
      if (document.visibilityState !== "visible" || (lock && !lock.released)) return;
      try {
        const l = await navigator.wakeLock.request("screen");
        if (cancelled) l.release().catch(() => {});
        else lock = l;
      } catch (e) {
        // denied (battery saver, unsupported context) — nothing else to do
      }
    };
    acquire();
    document.addEventListener("visibilitychange", acquire);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", acquire);
      if (lock) lock.release().catch(() => {});
    };
  }, [gameRunning]);

  if (!loaded) {
    return (
      <div style={{ minHeight: "100vh", background: COLORS.felt, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <span style={{ color: COLORS.cream, fontFamily: "Inter, sans-serif" }}>Загрузка стола…</span>
      </div>
    );
  }

  const home = !menuVisible || (tab === "play" && !activeGame);
  const dark = !home;
  const styles = home ? makeHomeStyles(false) : makeStyles(true, data.gameType || "russian");
  const busyNow = busyPlayerIds(data.activeGames);
  const isRussian = (data.gameType || "russian") === "russian";
  const russianMode = RUSSIAN_MODES[data.russianMode || "free"];
  const isKolhoz = isRussian && data.russianMode === "kolhoz";
  const canSetGoal = isRussian && russianMode.target === 8;
  const canSetHandicap = isRussian && !isKolhoz && selected.length >= 2;
  const canSetSeries = !isKolhoz && !data.activeSeries && selected.length >= 2;
  const immersive = !!(activeGame && gameMode);

  return (
    <div>
      <style>{`
        * { box-sizing: border-box; }
        button { font-family: inherit; cursor: pointer; }
        /* A long press on a button or on the big-mode screen must not select
           text: on Android that opens Google "tap to search" over the game. */
        button, .fs-overlay, .fs-overlay * {
          -webkit-user-select: none;
          user-select: none;
          -webkit-touch-callout: none;
          -webkit-tap-highlight-color: transparent;
        }
        button:focus-visible, input:focus-visible { outline: 2px solid ${COLORS.brass}; outline-offset: 2px; }
        input { font-family: inherit; }
        ::selection { background: ${COLORS.brass}; color: ${COLORS.ink}; }
        button:disabled { opacity: 0.4; cursor: not-allowed; }
        button:active { transform: scale(0.96); }
        input[type=number]::-webkit-outer-spin-button,
        input[type=number]::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
        html, body { overscroll-behavior-y: none; }
        @keyframes syncPulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.35; }
        }
        @keyframes diceShake {
          0% { transform: rotate(0deg) scale(1); }
          25% { transform: rotate(-18deg) scale(1.12); }
          50% { transform: rotate(14deg) scale(0.94); }
          75% { transform: rotate(-10deg) scale(1.06); }
          100% { transform: rotate(0deg) scale(1); }
        }
        /* Timeline (6s, linear — keyframe spacing defines velocity):
           46-54% slow backswing, 56-58% fast strike, 58% cue contacts red,
           58-70% red rolls & decelerates, 70% stun-shot contact (red stops,
           white departs instantly), 70-84% white decelerates to the pocket,
           84-89% gravity drop into the hole. */
        @keyframes cueStrike {
          0%, 46% { transform: translateX(0); }
          54% { transform: translateX(-26px); }
          56% { transform: translateX(-26px); }
          58% { transform: translateX(3px); }
          60% { transform: translateX(-10px); }
          66%, 100% { transform: translateX(0); }
        }
        @keyframes redRoll {
          0% { transform: translate(0px, 0px); opacity: 0; }
          4% { opacity: 1; }
          58% { transform: translate(0px, 0px); opacity: 1; }
          61% { transform: translate(51px, -27px); }
          64% { transform: translate(93px, -49px); }
          67% { transform: translate(125px, -66px); }
          70% { transform: translate(147px, -78px); }
          94% { transform: translate(147px, -78px); opacity: 1; }
          99%, 100% { transform: translate(147px, -78px); opacity: 0; }
        }
        @keyframes whiteRoll {
          0% { transform: translate(0px, 0px) scale(1); opacity: 0; }
          4% { opacity: 1; }
          70% { transform: translate(0px, 0px) scale(1); opacity: 1; }
          73% { transform: translate(47px, -22px) scale(1); }
          77% { transform: translate(84px, -39px) scale(1); }
          81% { transform: translate(111px, -52px) scale(1); }
          84% { transform: translate(123px, -58px) scale(1); opacity: 1; }
          87% { transform: translate(123px, -55px) scale(0.45); opacity: 1; }
          89%, 100% { transform: translate(123px, -55px) scale(0.05); opacity: 0; }
        }
        @keyframes confettiFall {
          0% { transform: translateY(0) rotate(0deg); opacity: 1; }
          100% { transform: translateY(112vh) rotate(340deg); opacity: 0; }
        }
        @keyframes iconPop {
          0% { transform: translateY(2px) rotate(-14deg) scale(0.85); }
          55% { transform: translateY(-2px) rotate(6deg) scale(1.12); }
          100% { transform: translateY(0) rotate(0deg) scale(1); }
        }
        @keyframes scorePop {
          0% { transform: scale(1); }
          45% { transform: scale(1.22); }
          100% { transform: scale(1); }
        }
        @keyframes tableKenBurns {
          0% { transform: scale(1); }
          100% { transform: scale(1.07); }
        }
        @keyframes fadeIn {
          0% { opacity: 0; transform: translateY(6px); }
          100% { opacity: 1; transform: translateY(0); }
        }
        .tab-fade { animation: fadeIn 0.22s ease; }
        .menu-reveal { animation: fadeIn 0.9s ease; }
        .wheel-scroll::-webkit-scrollbar { display: none; }
        .wheel-scroll { scrollbar-width: none; }
        .fs-overlay { position: fixed; inset: 0; z-index: 40; }
        @media print {
          .no-print { display: none !important; }
        }
      `}</style>

      {home && <div className="table-scene" style={styles.outerBg}>
        <TableArt gameType={data.gameType} lit={tableLit} dark={false} onLightReady={menuVisible ? undefined : revealMenu} />
      </div>}

      <div className={`modern-app${home ? " hybrid-home premium-home" : ""}`} data-theme={dark ? "dark" : "light"} data-game={data.gameType || "russian"} style={styles.page}>
        {isOffline && (
          <div style={styles.offlineBanner} className="no-print">
            📡 Нет соединения — партии сохраняются на устройстве и синхронизируются, когда сеть вернётся
          </div>
        )}
        {!tableLit ? (
          <>
            <DisciplineGate onPick={handleGatePick} />
            {data.activeGames.length > 0 && (() => {
              const game = activeGame || data.activeGames.at(-1);
              return <button className="preview-resume" onClick={() => {
                handleGatePick(game.gameType);
                setCurrentGameId(game.id);
                setGameMode(false);
              }}>
                <strong>Продолжить партию</strong>
                <span>{RUSSIAN_MODES[game.mode]?.name || GAME_TYPES[game.gameType]?.label} · {game.participants.map(id => nameById(id)).join(' / ')}</span>
                <span>{game.participants.map(id => game.scores[id] || 0).join(' : ')}</span>
              </button>;
            })()}
          </>
        ) : !menuVisible ? null : (
          <div className="menu-reveal">
        {!immersive && (!home || club) && (
          <header style={{ ...styles.header, position: "relative" }} className="no-print">
            {club && (
              <div style={{ position: "absolute", right: "12px", top: "calc(6px + env(safe-area-inset-top))" }}>
                <SyncBadge status={isOffline || workspace.offlineProfile ? "offline" : clubSync} compact />
              </div>
            )}
            {!home && <div className="brand-row"><div><span className="brand-eyebrow">ТВОЙ БИЛЬЯРД</span><h1 className="page-heading">{tab === "play" ? "За столом" : tab === "history" ? "История" : tab === "rating" ? "Статистика" : ({account:"Аккаунт",club:"Клуб",appearance:"Вибрация",data:"Копии и экспорт",help:"Помощь",about:"О приложении"}[settingsPage] || "Ещё")}</h1></div></div>}
          </header>
        )}

        <main style={styles.main} key={tab} className={home ? "tab-fade premium-setup" : "tab-fade"}>
          {tab === "play" && (
            <section>
              {!activeGame && anyGameRunning && (
                <div style={styles.cardFrosted}>
                  <div style={styles.liveHeader}>
                    <span style={styles.liveDot} />
                    <h2 style={{ ...styles.h2, margin: 0, flex: 1 }}>
                      Идут сейчас{data.activeGames.length > 1 ? ` · ${data.activeGames.length}` : ""}
                    </h2>
                  </div>
                  <p style={styles.hint}>
                    {club
                      ? "Партии всех участников клуба — за любым столом. Откройте свою, чтобы вести счёт."
                      : "Можно вести несколько партий сразу — например, за соседними столами."}
                  </p>
                  {data.activeGames.map((g) => {
                    const gm = g.mode ? RUSSIAN_MODES[g.mode] : null;
                    return (
                      <button key={g.id} type="button" style={styles.liveGameRow} onClick={() => openGame(g.id)} aria-label={`Открыть партию: ${g.participants.map(nameById).join(", ")}`}>
                        <span style={{ flex: 1, minWidth: 0 }}>
                          <span style={styles.liveGamePlayers}>
                            {g.participants.map((pid, i) => (
                              <span key={pid} style={{ whiteSpace: "nowrap" }}>
                                <PlayerBall color={playerColor(pid)} size={11} /> {nameById(pid)}{" "}
                                <strong style={styles.mono}>{g.scores[pid] || 0}</strong>
                                {i < g.participants.length - 1 ? <span style={{ opacity: 0.5 }}>{g.kolhoz ? " → " : " : "}</span> : ""}
                              </span>
                            ))}
                          </span>
                          <span style={styles.liveGameMeta}>
                            <GameIcon type={g.gameType || "russian"} size={11} /> {gm ? gm.alias : GAME_TYPES[g.gameType || "russian"].label}
                            {g.kolhoz ? ` · круг ${g.kolhoz.rounds.length + 1}` : ""}
                            {g.startedAt ? ` · ${formatDuration(minuteTick - new Date(g.startedAt).getTime())}` : ""}
                            {g.startedBy ? ` · ведёт ${g.startedBy}` : ""}
                          </span>
                        </span>
                        <span style={styles.liveGameOpen}>Открыть ›</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {!activeGame && (
                <div className="premium-panel">
                  <div className="premium-panel-heading">
                    <h2>Игроки ({data.players.length})</h2>
                    {data.players.length > 0 && <button className="premium-link" aria-pressed={managePlayers} onClick={() => setManagePlayers(open => !open)}>
                      {managePlayers ? "Готово" : "Управление"}
                    </button>}
                  </div>
                  <div className="portrait-grid">
                    {data.players.map((p, index) => {
                      const atTable = busyNow.has(p.id);
                      return <div className="portrait-tile" key={p.id}>
                        <button className="portrait-select" aria-pressed={selected.includes(p.id)}
                          disabled={atTable && !selected.includes(p.id)} onClick={() => toggleSelect(p.id)}>
                          <PlayerPortrait avatar={p.avatar || PLAYER_AVATARS[1 + index % (PLAYER_AVATARS.length - 1)][0]} photo={p.photo} />
                          <span><PlayerBall color={playerColor(p.id)} size={11} /> {p.name}{atTable && " · за столом"}</span>
                        </button>
                        {managePlayers && <div className="portrait-tools">
                          <button className="premium-link" aria-label={`Изменить фото или иконку игрока ${p.name}`} onClick={() => { haptic("light"); setAvatarPlayerId(p.id); }}>Фото / иконка</button>
                          <button className="premium-link" aria-label={`Удалить ${p.name}`} onClick={() => removePlayer(p.id)}>×</button>
                        </div>}
                      </div>;
                    })}
                  </div>
                  <div className="premium-add">
                    <input className="premium-input" maxLength={40} aria-label="Имя игрока" placeholder="Имя игрока"
                      value={nameInput} onChange={e => setNameInput(e.target.value)}
                      onKeyDown={e => { if (e.key === "Enter") addPlayer(); }} />
                    <button className="premium-link" onClick={addPlayer}>＋ Добавить игрока</button>
                  </div>
                  {error && <div role="alert" style={styles.errorText}>{error}</div>}
                  {data.players.length >= 2 && <button className="premium-link premium-select-all" onClick={selectAllPlayers}>Выбрать всех</button>}
                </div>
              )}

              {!activeGame && !data.activeBracket && (
                <div className="premium-panel">
                  {(data.gameType || "russian") === "russian" && (
                    <div style={{ marginBottom: "12px" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                        <h2>Дисциплина</h2>
                        <button
                          style={styles.ghostBtn}
                          onClick={() => {
                            setOpenRuleKey(data.russianMode || "free");
                            setRulesOpen(true);
                          }}
                        >
                          📖 Правила
                        </button>
                      </div>
                      <div className="discipline-grid">
                        {Object.entries(RUSSIAN_MODES).map(([key, mode]) => (
                          <button key={key} onClick={() => setRussianMode(key)} aria-pressed={(data.russianMode || "free") === key}>
                            <DisciplineArt mode={key} />
                            {mode.alias}
                          </button>
                        ))}
                      </div>
                      <p style={styles.hint}>
                        {RUSSIAN_MODES[data.russianMode || "free"].target
                          ? `${RUSSIAN_MODES[data.russianMode || "free"].name} · до ${
                              RUSSIAN_MODES[data.russianMode || "free"].target
                            } ${RUSSIAN_MODES[data.russianMode || "free"].unit}`
                          : `${RUSSIAN_MODES[data.russianMode || "free"].name} · каждый забивает предыдущему по кругу (первый — последнему), позиции меняются после каждого круга`}
                      </p>
                      {isKolhoz && selected.length === 1 && (
                        <p style={{ ...styles.hint, color: COLORS.danger }}>Нужно минимум 2 игрока</p>
                      )}
                    </div>
                  )}
                  <section className="premium-breaker">
                    <h2>Кто разбивает первым?</h2>
                    {selected.length < 2 ? <p style={styles.hint}>Выберите хотя бы двоих игроков.</p> : (
                      <div>
                        <button style={styles.diceBtn} onClick={() => { setManualBreaker(null); rollDiceFor(selected); }} disabled={diceRolling}>
                          <IconDice color="currentColor" /> Случайно
                        </button>

                        <div className="premium-options" role="group" aria-label="Выбрать разбивающего">
                          {selected.map(id => <button key={id} aria-label={`Первым разбивает: ${nameById(id)}`} aria-pressed={manualBreaker === id} disabled={diceRolling}
                            onClick={() => { haptic("light"); setDiceRolls(null); setManualBreaker(id); }}>{nameById(id)}</button>)}
                        </div>
                        {diceRolls && (
                          <div style={styles.diceRow}>
                            {selected.map((id) => (
                              <div key={id} style={styles.diceCard}>
                                <div
                                  style={{
                                    animation: diceRolling ? "diceShake 0.25s infinite" : "none",
                                  }}
                                >
                                  <Die value={diceRolls[id] || 1} size={44} />
                                </div>
                                <span style={styles.diceName}>{nameById(id)}</span>
                              </div>
                            ))}
                          </div>
                        )}

                        {!diceRolling && breakerInfo.tie && (
                          <div style={styles.tieNote}>
                            <p style={styles.hint}>
                              Ничья: {breakerInfo.leaders.map((id) => nameById(id)).join(", ")} — нужен переброс
                            </p>
                            <button style={styles.diceBtn} onClick={() => rollDiceFor(breakerInfo.leaders)}>
                              Переброс
                            </button>
                          </div>
                        )}

                        {!diceRolling && breakerInfo.breakerId && (
                          <div style={styles.breakerBanner}>
                            <IconTarget /> Первым разбивает: <strong>{nameById(breakerInfo.breakerId)}</strong>
                          </div>
                        )}
                      </div>
                    )}
                  </section>

                  {isKolhoz && selected.length >= 2 && (
                    <div style={{ ...styles.breakerBanner, textAlign: "left" }}>
                      <div style={{ fontWeight: 700, marginBottom: "4px" }}>Кто кому забивает (по порядку выбора):</div>
                      <KolhozChain order={selected} nameById={nameById} playerColor={playerColor} />
                      <div style={{ ...styles.hint, margin: "6px 0 0" }}>«Смена позиций» исправляет текущий порядок. Для нового круга используйте отдельную кнопку.</div>
                    </div>
                  )}
                  {!isKolhoz && (selected.length === 4 || selected.length === 8) && (
                    <button style={{ ...styles.diceBtn, marginTop: "10px", width: "100%" }} onClick={startTournament}>
                      <IconTrophy /> Турнир на выбывание ({selected.length} участника{selected.length === 4 ? "" : "ов"})
                    </button>
                  )}

                  {data.activeSeries && (
                    <div style={{ ...styles.breakerBanner, textAlign: "left" }}>
                      🏟️ Матч до {data.activeSeries.targetWins} побед (Best of {data.activeSeries.bestOf})
                      <div style={{ marginTop: "4px", fontWeight: 700 }}>
                        {data.activeSeries.participants
                          .map((pid) => `${nameById(pid)} ${data.activeSeries.wins[pid] || 0}`)
                          .join(" : ")}
                      </div>
                      <div style={{ display: "flex", gap: "8px", marginTop: "8px" }}>
                        <button
                          style={{ ...styles.brassBtn, flex: 1 }}
                          disabled={data.activeSeries.participants.some((pid) => busyNow.has(pid))}
                          onClick={() => startRematch(data.activeSeries.participants)}
                        >
                          Продолжить матч
                        </button>
                        <button style={{ ...styles.diceBtn, flex: 1 }} onClick={cancelSeries}>
                          Завершить матч
                        </button>
                      </div>
                    </div>
                  )}

                  {(canSetGoal || canSetHandicap || canSetSeries) && (
                    <details className="premium-format">
                      <summary onClick={() => haptic("light")}>Формат игры</summary>
                      {canSetGoal && (
                        <div style={styles.diceSection}>
                          <p style={styles.pickLabel}>До скольки</p>
                          <div className="premium-options">
                            {[8, 9, 10].map(goal => <button key={goal} aria-pressed={!customGoal && (goalOverride || 8) === goal}
                              onClick={() => { haptic("light"); setCustomGoal(false); setGoalOverride(goal); setHandicaps({}); }}>{goal}</button>)}
                            <button aria-pressed={customGoal} onClick={() => { haptic("light"); setCustomGoal(true); setGoalOverride(null); setHandicaps({}); }}>Свой</button>
                          </div>
                          {customGoal && <input style={{ ...styles.input, marginTop: 8, width: "100%" }} aria-label="Цель в шарах"
                            type="number" min="1" max="99" value={goalOverride ?? ""}
                            onChange={e => {
                              const value = e.target.valueAsNumber;
                              setGoalOverride(Number.isInteger(value) && value >= 1 && value <= 99 ? value : null);
                              setHandicaps({});
                            }} />}
                        </div>
                      )}
                      {canSetHandicap && (
                        <button type="button" className="premium-switch" role="switch" aria-checked={handicapOpen}
                          onClick={() => { haptic("light"); setHandicapOpen(open => !open); }}>
                          Фора (гандикап)<span aria-hidden="true" />
                        </button>
                      )}
                      {canSetSeries && (
                        <div style={styles.diceSection}>
                          <p style={styles.hint}>Серия партий</p>
                          <div style={styles.chipRow}>
                            {[
                              [1, "Одна партия"],
                              [2, "Best of 3"],
                              [3, "Best of 5"],
                              [4, "Best of 7"],
                            ].map(([val, label]) => (
                              <button
                                key={val}
                                onClick={() => {
                                  haptic("light");
                                  setSeriesPick(val);
                                }}
                                style={{
                                  ...styles.selectChip,
                                  ...(seriesPick === val ? styles.selectChipActive : {}),
                                }}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {canSetHandicap && handicapOpen && (
                          <div style={styles.diceSection}>
                            <p style={styles.hint}>
                              Фора: личная цель каждого игрока
                            </p>
                            {selected.map((pid) => {
                              const defaultGoal = RUSSIAN_MODES[data.russianMode || "free"].target;
                              const base = defaultGoal === 8 ? goalOverride || defaultGoal : defaultGoal;
                              const cur = handicaps[pid] || base;
                              return (
                                <div key={pid} style={{ display: "flex", alignItems: "center", gap: "10px", marginTop: "8px" }}>
                                  <span style={{ flex: 1, fontSize: "13px" }}>
                                    <PlayerBall color={playerColor(pid)} /> {nameById(pid)}
                                  </span>
                                  <button
                                    style={styles.scoreBtnMinus}
                                    disabled={cur <= 1}
                                    onClick={() => setHandicaps((h) => ({ ...h, [pid]: Math.max(1, cur - 1) }))}
                                  >
                                    −
                                  </button>
                                  <span style={{ ...styles.mono, minWidth: "24px", textAlign: "center", fontWeight: 700 }}>{cur}</span>
                                  <button
                                    style={styles.scoreBtnMinus}
                                    disabled={cur >= base}
                                    onClick={() => setHandicaps((h) => ({ ...h, [pid]: Math.min(base, cur + 1) }))}
                                  >
                                    +
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}

                    </details>
                  )}
                  <button
                    className="premium-start"
                    disabled={selected.length < 1 || (isKolhoz && selected.length < 2) || diceRolling || (canSetGoal && customGoal && !goalOverride)}
                    onClick={startGame}
                  >
                    {selected.length === 1 ? "Начать тренировку (соло)" : "Начать партию"}
                  </button>
                  {selected.length === 1 && (
                    <p style={styles.hint}>Режим тренировки: играете один, шары идут в вашу статистику</p>
                  )}
                </div>
              )}

              {!activeGame && data.activeBracket && (
                <div style={styles.card}>
                  <h2 style={styles.h2}>
                    <IconTrophy size={16} /> Турнир на выбывание
                  </h2>
                  {data.activeBracket.champion && (
                    <div style={{ ...styles.breakerBanner, borderColor: "#3E9B5C" }}>
                      <IconTrophy /> Чемпион турнира: <strong>{nameById(data.activeBracket.champion)}</strong>
                    </div>
                  )}
                  {data.activeBracket.rounds.map((round, ri) => (
                    <div key={ri} style={{ marginTop: "14px" }}>
                      <p style={styles.hint}>{bracketRoundLabel(ri, data.activeBracket.rounds.length)}</p>
                      {round.map((m, mi) => (
                        <div
                          key={mi}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: "8px",
                            padding: "10px 12px",
                            borderRadius: "10px",
                            background: "rgba(255,255,255,0.05)",
                            marginBottom: "6px",
                          }}
                        >
                          <span style={{ fontSize: "13px" }}>
                            <span style={{ fontWeight: m.winnerId && m.winnerId === m.a ? 700 : 400 }}>
                              {m.a ? nameById(m.a) : "?"}
                              {m.winnerId && m.winnerId === m.a ? <IconTrophy size={12} /> : ""}
                            </span>
                            {" vs "}
                            <span style={{ fontWeight: m.winnerId && m.winnerId === m.b ? 700 : 400 }}>
                              {m.b ? nameById(m.b) : "?"}
                              {m.winnerId && m.winnerId === m.b ? <IconTrophy size={12} /> : ""}
                            </span>
                          </span>
                          {m.a && m.b && !m.winnerId && (
                            <button style={styles.diceBtn} onClick={() => startBracketMatch(ri, mi)}>
                              Играть
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  ))}
                  <button style={{ ...styles.cancelBtn, marginTop: "12px", width: "100%" }} onClick={cancelBracket}>
                    Завершить турнир
                  </button>
                </div>
              )}

              {activeGame && !tieCandidates && (() => {
                const gm = activeGame.mode ? RUSSIAN_MODES[activeGame.mode] : null;
                const isPoints = gm && gm.unit === "очков";
                const targetOf = (pid) => (activeGame.targets && activeGame.targets[pid]) || (gm ? gm.target : 0);
                const reachedId =
                  gm && gm.target
                    ? activeGame.participants.find((pid) => (activeGame.scores[pid] || 0) >= targetOf(pid))
                    : null;

                const kolhoz = activeGame.kolhoz || null;
                const kTotals = kolhoz ? gameStandings(activeGame) : null;
                const roundNo = kolhoz ? kolhoz.rounds.length + 1 : 0;
                const nextRoundLabel = `Начать ${roundNo + 1}-й круг`;
                const canAdvance = kolhoz && hasKolhozPoints(activeGame);
                const signed = (v) => (v > 0 ? `+${v}` : `${v}`);
                const step = isPoints ? ballValue : 1;

                if (gameMode) {
                  // 3+ players (kolhoz) share the width — tighter zones, one-line ball picker.
                  const crowded = activeGame.participants.length >= 3;
                  return (
                    <div style={styles.fsOverlay} className="fs-overlay no-print" onContextMenu={(e) => e.preventDefault()}>
                      <div style={styles.fsTopBar}>
                        <button style={styles.fsTopBtn} onClick={() => setGameMode(false)}>
                          ▣ Обычный
                        </button>
                        {kolhoz && <span style={styles.fsRoundTag}>Круг {roundNo}</span>}
                        {club && <SyncBadge status={isOffline || workspace.offlineProfile ? "offline" : clubSync} dotOnly />}
                        <span style={{ flex: 1 }} />
                        {!kolhoz && (
                          <button style={{ ...styles.fsTopBtn, opacity: canUndoGame(activeGame) ? 1 : 0.4 }}
                            disabled={!canUndoGame(activeGame)} onClick={undoLast}>↶ Отменить</button>
                        )}
                        <button style={styles.fsFinishBtn} onClick={attemptFinish}>
                          Завершить
                        </button>
                      </div>
                      {kolhoz && (
                        <div className="kolhoz-big-actions">
                          <button style={styles.fsTopBtn} onClick={() => openKolhozPositions(false)}>Смена позиций</button>
                          <button style={{ ...styles.fsTopBtn, opacity: canAdvance ? 1 : 0.5 }} disabled={!canAdvance}
                            onClick={() => openKolhozPositions(true)}>{nextRoundLabel}</button>
                          <details className="kolhoz-big-menu">
                            <summary style={styles.fsTopBtn} aria-label="Ещё действия">Ещё</summary>
                            <div>
                              <button style={styles.diceBtn} disabled={!canUndoGame(activeGame)} onClick={undoLast}>Отменить последнее действие</button>
                            </div>
                          </details>
                          {!canAdvance && <small className="kolhoz-next-hint">Добавьте очки, чтобы начать следующий круг.</small>}
                        </div>
                      )}
                      {isPoints && (
                        <div style={styles.fsBallStrip} role="group" aria-label="Номинал шара">
                          {Array.from({ length: 15 }, (_, i) => i + 1).map((v) => (
                            <button
                              key={v}
                              onClick={() => {
                                haptic("light");
                                setBallValue(v);
                              }}
                              aria-pressed={ballValue === v}
                              style={{
                                ...styles.fsBallChip,
                                ...(ballValue === v ? styles.fsBallChipActive : {}),
                              }}
                            >
                              {v}
                            </button>
                          ))}
                        </div>
                      )}
                      {reachedId && (
                        <div style={styles.fsReachedBanner}>
                          <IconTrophy /> <strong>{nameById(reachedId)}</strong> достиг цели ({targetOf(reachedId)} {gm.unit})!
                          <button style={{ ...styles.brassBtn, marginTop: "8px", width: "100%" }} onClick={() => finalizeGame(reachedId)}>
                            Засчитать победу
                          </button>
                        </div>
                      )}
                      <div style={styles.fsZones} className="fs-zones">
                        {(kolhoz ? kolhoz.order : activeGame.participants).map((pid) => (
                          <div
                            key={pid}
                            style={{
                              ...styles.fsZone,
                              background: `linear-gradient(160deg, ${playerColor(pid)}48, #10231b 68%)`,
                            }}
                            onPointerDown={() => addPoint(pid, step, { fast: true })}
                            onClick={(e) => {
                              // keyboard activation only (detail 0); real taps are handled on pointerdown
                              if (e.detail === 0) addPoint(pid, step, { fast: true });
                            }}
                          >
                            <button
                              style={{ ...styles.fsZoneEdit, ...(crowded ? styles.fsZoneEditSmall : {}) }}
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                setScoreWheelPid(pid);
                              }}
                              aria-label={`Изменить счёт: ${nameById(pid)}`}
                            >
                              ✎
                            </button>
                            <div style={{ ...styles.fsZoneCenter, gap: crowded ? "4px" : "10px" }}>
                              <div style={{ ...styles.fsZoneName, ...(crowded ? styles.fsZoneNameSmall : {}) }}>
                                <PlayerBall color={playerColor(pid)} size={crowded ? 16 : 20} /> {nameById(pid)}
                                {gm && targetOf(pid) ? (
                                  <span style={{ opacity: 0.6, fontSize: "12px", fontWeight: 500 }}> · до {targetOf(pid)}</span>
                                ) : null}
                              </div>
                              {kolhoz && (
                                <div style={styles.fsVictim}>
                                  забивает → <strong>{nameById(kolhozVictim(kolhoz.order, pid))}</strong>
                                </div>
                              )}
                              <span data-score-pulse style={styles.fsZoneScoreWrap}>
                                <div style={{ ...styles.fsZoneScore, ...(crowded ? styles.fsZoneScoreSmall : {}) }} aria-label={`Счёт: ${nameById(pid)}`}>
                                  {activeGame.scores[pid] || 0}
                                </div>
                              </span>
                              {kolhoz && (
                                <div style={{ ...styles.fsTotal, color: kTotals[pid] > 0 ? "#9BE3B0" : kTotals[pid] < 0 ? "#F2A99C" : "#F3EBDA" }}>
                                  итого {signed(kTotals[pid] || 0)}
                                </div>
                              )}
                            </div>
                            <button
                              style={{
                                ...styles.fsZoneMinusBar,
                                ...(crowded ? styles.fsZoneMinusBarSmall : {}),
                                opacity: (activeGame.scores[pid] || 0) <= 0 ? 0.4 : 1,
                              }}
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                if ((activeGame.scores[pid] || 0) > 0) addPoint(pid, -step, { fast: true });
                              }}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (e.detail === 0) addPoint(pid, -step, { fast: true });
                              }}
                              disabled={(activeGame.scores[pid] || 0) <= 0}
                              aria-label={`Убрать (ошибка/штраф): ${nameById(pid)}`}
                            >
                              − {isPoints ? step : "шар"}
                            </button>
                          </div>
                        ))}
                      </div>
                      <p style={styles.fsHint}>
                        {kolhoz
                          ? `Тапните по зоне игрока, который забил, — +${isPoints ? `${step} очк.` : "1 шар"}. Круг ${roundNo}: каждый забивает предыдущему.`
                          : `Тапните по своей половине экрана, чтобы добавить ${isPoints ? `${step} очк.` : "шар"}`}
                      </p>
                    </div>
                  );
                }

                return (
                <div style={styles.cardFrosted}>
                  <button type="button" style={{ ...styles.ghostBtn, padding: "0 0 8px" }} onClick={leaveToGameList} className="no-print">
                    ‹ {data.activeGames.length > 1 ? `Все партии (${data.activeGames.length})` : "Новая партия за другим столом"}
                  </button>
                  <div style={styles.liveHeader}>
                    <span style={styles.liveDot} />
                    <h2 style={{ ...styles.h2, margin: 0, flex: 1 }}>Партия идёт</h2>
                    <button
                      style={{ ...styles.diceBtn, padding: "6px 10px", fontSize: "11px" }}
                      onClick={() => setGameMode(true)}
                      className="no-print"
                    >
                      ⛶ Крупный режим
                    </button>
                  </div>
                  {isGameStale(activeGame, minuteTick) && staleDismissedId !== activeGame.id && (
                    <div style={{ ...styles.breakerBanner, textAlign: "left" }} className="no-print">
                      ⏰ Партия открыта уже {formatDuration(minuteTick - new Date(activeGame.startedAt).getTime())}
                      {(activeGame.events || []).length
                        ? `, счёт последний раз менялся ${formatDuration(minuteTick - lastGameActivity(activeGame))} назад`
                        : ", а счёт с тех пор не менялся"}
                      . Её не забыли завершить?
                      <div style={{ display: "flex", gap: "8px", marginTop: "8px", flexWrap: "wrap" }}>
                        <button style={styles.diceBtn} onClick={() => setStaleDismissedId(activeGame.id)}>
                          Продолжаем
                        </button>
                        <button style={styles.diceBtn} onClick={attemptFinish}>
                          Завершить
                        </button>
                        <button style={styles.diceBtn} onClick={cancelGame}>
                          Отменить
                        </button>
                      </div>
                    </div>
                  )}
                  {gm && (
                    <p style={styles.hint}>
                      {gm.name === gm.alias ? gm.name : `${gm.name} (${gm.alias})`}
                      {gm.target ? "" : " · завершите вручную, когда закончите"}
                    </p>
                  )}
                  {kolhoz && (
                    <div style={{ ...styles.breakerBanner, textAlign: "left" }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", marginBottom: "6px" }}>
                        <strong>Круг {roundNo} · кто кому забивает</strong>
                        <button style={{ ...styles.diceBtn, padding: "6px 10px", fontSize: "11.5px" }} onClick={() => openKolhozPositions(false)}>
                          ⇄ Смена позиций
                        </button>
                      </div>
                      <KolhozChain order={kolhoz.order} nameById={nameById} playerColor={playerColor} />
                      <div style={{ marginTop: "8px" }}>
                        <div style={{ ...styles.hint, margin: "0 0 4px" }}>Итого за {roundNo} кр.:</div>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                          {activeGame.participants.map((pid) => (
                            <span key={pid} style={{ ...styles.playerChip, padding: "4px 10px", fontSize: "12.5px" }}>
                              <PlayerBall color={playerColor(pid)} size={10} /> {nameById(pid)}{" "}
                              <strong style={{ color: kTotals[pid] > 0 ? "#3E9B5C" : kTotals[pid] < 0 ? COLORS.danger : undefined }}>
                                {signed(kTotals[pid] || 0)}
                              </strong>
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                  {activeGame.breakerId && (
                    <div style={styles.breakerBanner}>
                      <IconTarget /> Первым разбивал: <strong>{nameById(activeGame.breakerId)}</strong>
                    </div>
                  )}
                  {reachedId && (
                    <div style={{ ...styles.breakerBanner, borderColor: "#3E9B5C" }}>
                      <IconTrophy /> <strong>{nameById(reachedId)}</strong> достиг цели ({targetOf(reachedId)} {gm.unit})!{" "}
                      <button
                        style={{ ...styles.brassBtn, marginTop: "8px", width: "100%" }}
                        onClick={() => finalizeGame(reachedId)}
                      >
                        Засчитать победу
                      </button>
                    </div>
                  )}
                  <p style={styles.hint}>
                    {isPoints ? "Отмечайте набранные очки каждого игрока" : "Отмечайте забитые шары каждого игрока"}
                  </p>
                  {isPoints && (
                    <div style={{ marginTop: "10px" }}>
                      <p style={styles.hint}>Номинал забитого шара (очки = номер шара)</p>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: "6px", marginTop: "8px" }}>
                        {Array.from({ length: 15 }, (_, i) => i + 1).map((v) => (
                          <button
                            key={v}
                            onClick={() => {
                              haptic("light");
                              setBallValue(v);
                            }}
                            aria-pressed={ballValue === v}
                            style={{
                              ...styles.selectChip,
                              borderRadius: "10px",
                              padding: "11px 0",
                              textAlign: "center",
                              fontSize: "14px",
                              fontWeight: 700,
                              ...(ballValue === v ? styles.selectChipActive : {}),
                            }}
                          >
                            {v}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <div role="status" className="preview-save">{club
                    ? (isOffline ? "Ожидает интернета" : { synced: "Синхронизировано", pending: "Синхронизация…", error: "Ошибка синхронизации" }[clubSync])
                    : "Локальная партия"}</div>
                  <div style={styles.scoreboard}>
                    {(kolhoz ? kolhoz.order : activeGame.participants).map((pid) => (
                      <div key={pid} className="preview-score-card" style={{ ...styles.scoreCard, borderLeft: `4px solid ${playerColor(pid)}` }}>
                        <div style={styles.scoreName}>
                          <PlayerBall color={playerColor(pid)} size={14} /> {nameById(pid)}
                          {gm && targetOf(pid) ? (
                            <span style={{ opacity: 0.6, fontSize: "11px", fontWeight: 500 }}> · до {targetOf(pid)}</span>
                          ) : null}
                          {kolhoz ? (
                            <span style={{ display: "block", opacity: 0.7, fontSize: "11px", fontWeight: 500 }}>
                              → {nameById(kolhozVictim(kolhoz.order, pid))}
                            </span>
                          ) : null}
                        </div>
                        <div style={{ display: "grid", gridTemplateColumns: "80px 56px 80px", alignItems: "center", justifyItems: "center", gap: "4px" }}>
                          <button
                            style={styles.scoreBtnMinus}
                            onClick={(e) => {
                              e.stopPropagation();
                              addPoint(pid, kolhoz ? -ballValue : -1);
                            }}
                            disabled={(activeGame.scores[pid] || 0) <= 0}
                            aria-label={`Убрать у ${nameById(pid)}${kolhoz ? `: ${ballValue} очк.` : ""}`}
                          >
                            −{kolhoz ? ` ${ballValue}` : ""}
                          </button>
                        <span
                          key={scorePulse.pid === pid ? scorePulse.ts : "s"}
                          className={scorePulse.pid === pid ? "preview-score-pulse" : undefined}
                          
                          style={{
                            display: "inline-block",
                            animation: scorePulse.pid === pid ? "scorePop 0.32s ease" : "none",
                          }}
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setScoreWheelPid(pid);
                            }}
                            style={styles.scoreInput}
                            aria-label={`Счёт: ${nameById(pid)}`}
                          >
                            {activeGame.scores[pid] || 0}
                          </button>
                        </span>
                          <button
                            style={{ ...styles.scoreBtnPlus, minHeight: 48, minWidth: 80, fontSize: "16px" }}
                            onClick={(e) => {
                              e.stopPropagation();
                              addPoint(pid, isPoints ? ballValue : 1);
                            }}
                            aria-label={`Добавить: ${nameById(pid)}`}
                          >
                            {isPoints ? `+ ${ballValue}` : "+ шар"}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                  {kolhoz ? (
                    <>
                      <button style={{ ...styles.diceBtn, marginTop: "12px", width: "100%", opacity: canAdvance ? 1 : 0.5 }}
                        disabled={!canAdvance} onClick={() => openKolhozPositions(true)}>{nextRoundLabel}</button>
                      {!canAdvance && <p style={styles.hint}>Добавьте очки, чтобы начать следующий круг.</p>}
                    </>
                  ) : (
                    <button style={{ ...styles.diceBtn, marginTop: "12px", width: "100%" }}
                      disabled={!canUndoGame(activeGame)} onClick={undoLast}>↶ Отменить последнее действие</button>
                  )}
                  <div style={styles.gameActions}>
                    <button style={styles.finishBtn} onClick={attemptFinish}>
                      Завершить партию
                    </button>
                    <details className="game-actions"><summary>Ещё действия ···</summary>
                      {kolhoz && <button style={styles.diceBtn} disabled={!canUndoGame(activeGame)} onClick={undoLast}>Отменить последнее действие</button>}
                      <button style={styles.cancelBtn} onClick={cancelGame}>
                      Отменить партию
                    </button></details>
                  </div>
                </div>
                );
              })()}

              {activeGame && tieCandidates && (
                <div style={styles.cardFrosted}>
                  <h2 style={styles.h2}>Ничья по шарам</h2>
                  <p style={styles.hint}>Счёт равный — выберите победителя партии вручную</p>
                  <div style={styles.chipRow}>
                    {tieCandidates.map((id) => (
                      <button key={id} style={styles.winBtn} onClick={() => finalizeGame(id)}>
                        🎱 {nameById(id)} ({gameStandings(activeGame)[id] || 0})
                      </button>
                    ))}
                  </div>
                  <button style={{ ...styles.cancelBtn, marginTop: "12px" }} onClick={() => setTieCandidates(null)}>
                    Назад к партии
                  </button>
                </div>
              )}
            </section>
          )}

          {tab === "rating" && (
            <section>
              <div className="stats-tabs" role="group" aria-label="Раздел статистики">{[["players","Игроки"],["overview","Обзор"],["charts","Графики"],["records","Рекорды"]].map(([key,label]) => <button key={key} aria-pressed={statsView === key} onClick={() => setStatsView(key)}>{label}</button>)}</div>
              <details className="filter-disclosure"><summary>Период и дисциплина · {PERIOD_LABELS[statsFilter.period]}</summary><StatsFilters filters={statsFilter} onChange={setStatsFilter} styles={styles} /></details>
              {statsView === "overview" && <div className="quick-metrics"><div><strong>{fMatches.length}</strong><span>партий</span></div><div><strong>{fStats.filter(x => x.games > 0).length}</strong><span>играли</span></div><div><strong>{Math.max(0,...fStats.map(x => x.currentStreak))}</strong><span>лучшая серия сейчас</span></div></div>}

              <>{statsView === "charts" && (<div style={styles.card}>
                <h2 style={styles.h2}>Статистика</h2>
                <Suspense fallback={<div style={{ ...styles.hint, textAlign: "center", padding: "40px 0" }}>Загрузка графика…</div>}>
                  <RatingChartPanel
                    trendData={trendData}
                    chartData={chartData}
                    tempoData={tempoData}
                    stats={fStats}
                    players={data.players}
                    dark={dark}
                    hintColor={styles.hint.color}
                    playerColor={playerColor}
                  />
                </Suspense>
              </div>)}</>

              <>{statsView === "players" && (<div style={styles.card}>
                <h2 style={styles.h2}>Рейтинг игроков</h2>
                {fStats.length === 0 ? (
                  <EmptyState text="Пока нет данных — сыграйте первую партию" />
                ) : (
                  <>
                    <ol style={styles.rankList}>
                      {fStats.map((s, i) => (
                        <li
                          key={s.id}
                          style={{ ...styles.rankItem, cursor: "pointer" }}
                          onClick={() => setProfilePid(s.id)}
                          role="button"
                          aria-label={`Профиль: ${s.name}`}
                        >
                          <span style={styles.rankMedal}>{i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `${i + 1}.`}</span>
                          <span style={styles.rankName}>
                            <PlayerBall color={playerColor(s.id)} /> {s.name}
                          </span>
                          <span style={styles.rankScore}>
                            {s.wins} поб. · {s.winPct}%
                          </span>
                        </li>
                      ))}
                    </ol>
                    <p style={styles.hint}>Нажмите на игрока — откроется его карточка.</p>
                  </>
                )}
              </div>)}</>

              <>{statsView === "records" && (<div style={styles.card}>
                <h2 style={styles.h2}>Лучшие серии побед</h2>
                {streakLeaders.length === 0 ? (
                  <EmptyState text="Серий побед пока не было" />
                ) : (
                  <ol style={styles.rankList}>
                    {streakLeaders.map((s, i) => (
                      <li key={s.id} style={styles.rankItem}>
                        <span style={styles.rankMedal}>{i + 1}.</span>
                        <span style={styles.rankName}>
                          <PlayerBall color={playerColor(s.id)} /> {s.name}
                        </span>
                        <span style={styles.rankScore}>{s.bestStreak} побед подряд</span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>)}</>

              <>{statsView === "records" && (<div style={styles.card}>
                <h2 style={styles.h2}>Рекорды</h2>
                {!records.fastest && !records.longest && !records.blow && !records.bestBreaker ? (
                  <p style={styles.emptyText}>Сыграйте пару партий вдвоём — рекорды появятся здесь.</p>
                ) : (
                  <div>
                    {records.fastest && (
                      <p style={{ ...styles.hint, margin: "6px 0" }}>
                        ⚡ Самая быстрая победа: <strong>{nameById(records.fastest.winnerId)}</strong> —{" "}
                        {formatDuration(records.fastest.durationMs)}
                      </p>
                    )}
                    {records.longest && (
                      <p style={{ ...styles.hint, margin: "6px 0" }}>
                        🕰️ Самая долгая партия: {formatDuration(records.longest.durationMs)} (
                        {records.longest.participants.map(nameById).join(" и ")})
                      </p>
                    )}
                    {records.blow && records.blowMargin > 0 && (
                      <p style={{ ...styles.hint, margin: "6px 0" }}>
                        💥 Самый крупный разгром: <strong>{nameById(records.blow.winnerId)}</strong> —{" "}
                        {records.blow.participants
                          .map((pid) => (records.blow.scores && records.blow.scores[pid]) || 0)
                          .sort((a, b) => b - a)
                          .join(":")}
                      </p>
                    )}
                    {records.bestBreaker && (
                      <p style={{ ...styles.hint, margin: "6px 0" }}>
                        🎯 Лучший процент разбоя: <strong>{nameById(records.bestBreaker.playerId)}</strong> —{" "}
                        {records.bestBreaker.pct}% ({records.bestBreaker.potted}/{records.bestBreaker.total})
                      </p>
                    )}
                  </div>
                )}
              </div>)}</>

              <>{statsView === "records" && (<div style={styles.card}>
                <h2 style={styles.h2}>Достижения</h2>
                {stats.filter((s) => (achievements[s.id] || []).length > 0).length === 0 ? (
                  <EmptyState text="Играйте — значки будут копиться автоматически" />
                ) : (
                  stats
                    .filter((s) => (achievements[s.id] || []).length > 0)
                    .map((s) => (
                      <div key={s.id} style={{ marginBottom: "10px" }}>
                        <p style={{ margin: "0 0 5px", fontWeight: 700, fontSize: "13.5px" }}>
                          <PlayerBall color={playerColor(s.id)} /> {s.name}
                        </p>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                          {achievements[s.id].map(([icon, label]) => (
                            <span key={label} style={{ ...styles.playerChip, padding: "4px 10px", fontSize: "12px" }}>
                              {icon} {label}
                            </span>
                          ))}
                        </div>
                      </div>
                    ))
                )}
              </div>)}</>

              <>{statsView === "players" && (<div style={styles.card}>
                <h2 style={styles.h2}>Личные встречи</h2>
                {data.players.length < 2 ? (
                  <p style={styles.emptyText}>Нужно минимум два игрока.</p>
                ) : (
                  <div>
                    <HeadToHeadMatrix players={data.players} matrix={h2hMatrix} playerColor={playerColor} styles={styles} />
                    <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                      <select
                        value={h2h.a}
                        onChange={(e) => setH2h((v) => ({ ...v, a: e.target.value }))}
                        style={{ ...styles.input, flex: 1 }}
                      >
                        <option value="">Игрок 1</option>
                        {data.players.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                      <span style={{ fontWeight: 700 }}>vs</span>
                      <select
                        value={h2h.b}
                        onChange={(e) => setH2h((v) => ({ ...v, b: e.target.value }))}
                        style={{ ...styles.input, flex: 1 }}
                      >
                        <option value="">Игрок 2</option>
                        {data.players.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    {h2hStats && (
                      <div style={{ marginTop: "12px", textAlign: "center" }}>
                        {h2hStats.games === 0 ? (
                          <p style={styles.emptyText}>Эти игроки ещё не встречались.</p>
                        ) : (
                          <div>
                            <div style={{ fontFamily: "'Space Mono', monospace", fontSize: "30px", fontWeight: 700 }}>
                              {h2hStats.wa} : {h2hStats.wb}
                            </div>
                            <p style={{ ...styles.hint, marginTop: "4px" }}>
                              <PlayerBall color={playerColor(h2h.a)} /> {nameById(h2h.a)} против{" "}
                              <PlayerBall color={playerColor(h2h.b)} /> {nameById(h2h.b)}
                            </p>
                            <p style={styles.hint}>
                              Встреч: {h2hStats.games} · Шары: {h2hStats.ba} — {h2hStats.bb}
                            </p>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>)}</>

              <>{statsView === "overview" && (<div style={styles.card}>
                <h2 style={styles.h2}>Активность</h2>
                <ActivityCard activity={activity} styles={styles} />
              </div>)}</>

              <>{statsView === "overview" && (<div style={styles.card}>
                <h2 style={styles.h2}>Итоги {PERIOD_LABELS[statsFilter.period]}</h2>
                <SummaryCard summary={summary} periodLabel={PERIOD_LABELS[statsFilter.period]} styles={styles} />
              </div>)}</>

              <>{statsView === "players" && (<div style={styles.card}>
                <h2 style={styles.h2}>Статистика по игрокам</h2>
                {fStats.length === 0 ? (
                  <p style={styles.emptyText}>Сыгранных партий пока нет.</p>
                ) : (
                  <div style={{ overflowX: "auto" }}>
                    <table style={styles.table}>
                      <thead>
                        <tr>
                          <th style={styles.th}>Игрок</th>
                          <th style={styles.th}>Игр</th>
                          <th style={styles.th}>Побед</th>
                          <th style={styles.th}>Пораж.</th>
                          <th style={styles.th}>%</th>
                          <th style={styles.th}>Серия</th>
                          <th style={styles.th}>Лучш. серия</th>
                          <th style={styles.th}>Шаров</th>
                          <th style={styles.th}>Ср/игру</th>
                          <th style={styles.th}>Разбоев</th>
                          <th style={styles.th}>% разбоя</th>
                        </tr>
                      </thead>
                      <tbody>
                        {fStats.map((s, i) => (
                          <tr key={s.id} style={i === 0 && s.wins > 0 ? styles.leaderRow : undefined}>
                            <td style={styles.td}>{s.name}</td>
                            <td style={{ ...styles.td, ...styles.mono }}>{s.games}</td>
                            <td style={{ ...styles.td, ...styles.mono }}>{s.wins}</td>
                            <td style={{ ...styles.td, ...styles.mono }}>{s.losses}</td>
                            <td style={{ ...styles.td, ...styles.mono }}>{s.winPct}%</td>
                            <td style={{ ...styles.td, ...styles.mono }}>{s.currentStreak}</td>
                            <td style={{ ...styles.td, ...styles.mono }}>{s.bestStreak}</td>
                            <td style={{ ...styles.td, ...styles.mono }}>{s.totalBalls}</td>
                            <td style={{ ...styles.td, ...styles.mono }}>{s.avgBalls.toFixed(1)}</td>
                            <td style={{ ...styles.td, ...styles.mono }}>{s.breaksCount}</td>
                            <td style={{ ...styles.td, ...styles.mono }}>{s.breaksCount ? `${s.breakPct}%` : "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>)}</>
            </section>
          )}

          {tab === "history" && (
            <>
            <section style={styles.card}>
              <h2 style={styles.h2}>История партий</h2>
              <div style={styles.searchRow} className="no-print">
                <input
                  type="text"
                  placeholder="Поиск по игроку"
                  value={historyNameFilter}
                  onChange={(e) => setHistoryNameFilter(e.target.value)}
                  style={styles.input}
                />
                <input type="date" value={dateFilter} onChange={(e) => setDateFilter(e.target.value)} style={styles.input} />
                {(dateFilter || historyNameFilter) && (
                  <button
                    style={styles.diceBtn}
                    onClick={() => {
                      setDateFilter("");
                      setHistoryNameFilter("");
                    }}
                  >
                    Сбросить
                  </button>
                )}
              </div>
              {filteredHistory.length === 0 ? (
                <EmptyState text="Партий не найдено" />
              ) : (
                <ul style={styles.historyList}>
                  {[...filteredHistory].sort((a,b) => new Date(b.date)-new Date(a.date)).map((m, index, list) => (
                  <React.Fragment key={m.id}>
                    {(index === 0 || historyDay(m.date) !== historyDay(list[index-1].date)) && <li className="history-day">{historyDay(m.date)}</li>}
                    <li className={`history-row ${m.participants.length > 2 ? "history-many" : ""}`} style={styles.historyItem} onClick={() => setSelectedMatchId(m.id)} tabIndex={0} onKeyDown={e => { if(e.key === "Enter" && e.target === e.currentTarget) setSelectedMatchId(m.id); }}>
                      <div>
                        <div style={styles.historyPlayers}>
                          {m.participants.map((pid, i) => (
                            <span key={pid}>
                              <span style={pid === m.winnerId ? styles.winnerName : undefined}>
                                {nameById(pid)}
                                {pid === m.breakerId && <BreakMark potted={m.breakerPotted} />}
                              </span>
                              {i < m.participants.length - 1 ? " · " : ""}
                            </span>
                          ))}
                        </div>
                        <div style={styles.historyDate}>
                          <GameIcon type={m.gameType || "russian"} size={12} />{" "}
                          {new Date(m.date).toLocaleString("ru-RU", {
                            day: "2-digit",
                            month: "2-digit",
                            year: "2-digit",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                          {m.durationMs ? ` · ${formatDuration(m.durationMs)}` : ""}
                          {m.mode && RUSSIAN_MODES[m.mode] ? ` · ${RUSSIAN_MODES[m.mode].alias}` : ""}
                          {m.solo ? " · тренировка" : ""}
                        </div>
                      </div>
                      <strong className="history-score">{m.participants.map(id => m.scores?.[id] || 0).join(" : ")}</strong>
                      <div className="actions-host"><button className="actions-trigger" aria-label="Действия с партией" aria-expanded={matchMenu === m.id} onClick={e => { e.stopPropagation(); setMatchMenu(matchMenu === m.id ? null : m.id); }}>⋮</button>
                        {matchMenu === m.id && <div className="match-action-menu" onClick={e => e.stopPropagation()}><button onClick={() => { setSelectedMatchId(m.id); setMatchMenu(null); }}>Открыть результат</button><button onClick={() => { setMatchMenu(null); deleteMatch(m.id); }}>Удалить партию</button></div>}
                      </div>
                    </li></React.Fragment>
                  ))}
                </ul>
              )}
            </section>
            {(data.trash || []).length > 0 && (
              <TrashCard trash={data.trash} nameById={nameById} onRestore={restoreTrashed} styles={styles} />
            )}
            </>
          )}

          {tab === "settings" && (
            <section>
              {!settingsPage && <><SettingsIndex onOpen={setSettingsPage} club={club} /></>}
              {settingsPage && <button className="screen-back" onClick={() => setSettingsPage(null)}>‹ Все настройки</button>}
              {settingsPage === "help" && <><div style={styles.card}><h2 style={styles.h2}>Знакомство с приложением</h2>                <button style={{ ...styles.ghostBtn, marginTop: "10px", padding: 0 }} onClick={() => setShowOnboarding(true)}>
                  ℹ️ Показать обучение ещё раз
                </button></div><InstallCard styles={styles} /></>}



              <>{settingsPage === "appearance" && (<div style={styles.card}>
                <div className="native-haptics-row">
                  <span>Вибрация при выборе и счёте</span>
                  <button className="toggle-pill" aria-pressed={hapticsEnabled} onClick={() => {
                    const next = !hapticsEnabled;
                    setHapticsEnabled(next);
                    writeLocal("billiards-haptics", next ? "on" : "off");
                    setHapticsTestStatus("");
                  }}>
                    {hapticsEnabled ? "Включена" : "Выключена"}
                  </button>
                </div>
                <button style={styles.ghostBtn} disabled={!hapticsEnabled} onClick={async () => {
                  const requested = await nativeHaptic("test");
                  setHapticsTestStatus(requested
                    ? "Тестовый сигнал отправлен. Если отклика нет, проверьте системную настройку вибрации при касании."
                    : "На этом устройстве или в этом браузере вибрация недоступна.");
                }}>
                  Проверить вибрацию
                </button>
                {hapticsTestStatus && <p style={styles.hint} role="status">{hapticsTestStatus}</p>}

              </div>)}</>

              <>{settingsPage === "data" && (<div style={styles.card}>
                <h2 style={styles.h2}>Экспорт</h2>
                <p style={styles.hint}>Скачайте историю и статистику таблицей (CSV — открывается в Excel и Google Таблицах), или откройте печать, чтобы сохранить как PDF.</p>
                <div style={styles.settingBtnRow}>
                  <button style={styles.brassBtn} onClick={exportCsv}>
                    📊 Таблица (CSV)
                  </button>
                  <button style={styles.diceBtn} onClick={() => printReport().catch(() => window.alert("Не удалось открыть печать. Попробуйте экспорт таблицы."))}>
                    🖨️ PDF (печать)
                  </button>
                </div>
              </div>)}</>

              {isCloudConfigured() && (
                <>{(settingsPage === "club" || settingsPage === "account") && (<div style={styles.card}>
                  <h2 style={styles.h2}>Аккаунт и данные</h2>
                  <p style={styles.hint} data-testid="workspace-label">
                    {authSession ? `${authSession.user.email || "Аккаунт"} · ${club ? `Клуб «${club.name}»` : "Личные данные"}` : "На этом устройстве · без аккаунта"}
                  </p>
                  {authSession ? <>
                    {!club && cloudAccount && <p role="status">{personalSync === "synced" ? "Личные данные сохранены в облаке" : personalSync === "pending" ? "Синхронизация личных данных…" : personalError}</p>}
                    <div style={styles.settingBtnRow}>
                      {club ? <button style={styles.brassBtn} onClick={() => workspace.selectPersonal()}>Мои личные данные</button> : cloudAccount && <button style={styles.ghostBtn} onClick={() => requestPersonalSync()}>Синхронизировать сейчас</button>}
                      {!club && workspace.availableClub && <button style={styles.brassBtn} onClick={() => workspace.selectClub(workspace.availableClub)}>Открыть клуб «{workspace.availableClub.name}»</button>}
                    </div>
                    <p style={styles.hint}>Личные партии и данные клуба хранятся раздельно. При выходе открываются данные без аккаунта; личные данные останутся в вашем профиле.</p>
                    {!club && <button style={styles.ghostBtn} onClick={() => {
                      const raw = workspaceStorage(window.localStorage, 'guest').getItem(DATA_KEY);
                      if (!raw) return window.alert("На устройстве нет гостевых данных для переноса.");
                      if (!window.confirm("Добавить игроков и партии без аккаунта в ваши личные данные? Они будут сохранены в облаке этого аккаунта. Исходные данные на устройстве останутся.")) return;
                      try { takeSafetyCopy("before-guest-import"); updateData(prev => mergeData(prev, normalizeData(JSON.parse(raw)))); }
                      catch { window.alert("Не удалось прочитать данные на устройстве."); }
                    }}>Добавить данные без аккаунта</button>}
                    {club && <button style={styles.ghostBtn} disabled={!cloudAccount || !clubTermsAccepted || clubSync !== "synced"} onClick={() => {
                      const raw = workspaceStorage(window.localStorage, workspaceId(authSession.user.id)).getItem(DATA_KEY);
                      if (!raw) return window.alert("Нет личных данных для копирования.");
                      if (!window.confirm("Скопировать личных игроков и партии в этот клуб? Их увидят все участники. Личный оригинал останется отдельно.")) return;
                      try { takeSafetyCopy("before-personal-import"); updateData(prev => mergeData(prev, normalizeData(JSON.parse(raw)))); }
                      catch { window.alert("Не удалось прочитать личные данные."); }
                    }}>Скопировать личные данные в клуб</button>}
                    {club && <button style={styles.ghostBtn} onClick={() => {
                      if (!window.confirm("Скопировать текущих игроков и партии клуба в ваши личные данные? Это независимая копия: дальнейшие изменения клуба не будут автоматически попадать в неё.")) return;
                      try {
                        const personalStore = workspaceStorage(window.localStorage, workspaceId(authSession.user.id));
                        const personal = normalizeData(JSON.parse(personalStore.getItem(DATA_KEY) || '{}'));
                        saveSafetyCopy(personalStore, personal, "before-club-import");
                        personalStore.setItem(DATA_KEY, JSON.stringify(mergeData(personal, data)));
                        workspace.selectPersonal();
                      } catch { window.alert("Не удалось сохранить копию. Проверьте свободное место."); }
                    }}>Скопировать клуб в личные данные</button>}
                  </> : <p style={styles.hint}>Можно играть без входа. Для восстановления личных партий на другом телефоне войдите в аккаунт. Перенос данных выполняется отдельной кнопкой после входа.</p>}
                  <h2 style={styles.h2}>Общий доступ (клуб)</h2>
                  {!authSession && (
                    <>
                      <p style={styles.hint}>
                        Войдите по email, чтобы создать клуб или присоединиться к нему — тогда партии будут видны всем
                        участникам клуба в реальном времени.
                      </p>
                      <div style={styles.addRow}>
                        <input
                          style={styles.input}
                          type="email"
                          placeholder="Ваш email"
                          value={authEmail}
                          onChange={(e) => setAuthEmail(e.target.value)}
                          onKeyDown={(e) => e.key === "Enter" && handleSendMagicLink()}
                          disabled={authStatus === "sent" || authStatus === "verifying"}
                        />
                        <button
                          style={styles.brassBtn}
                          onClick={handleSendMagicLink}
                          disabled={authStatus === "sending" || authStatus === "sent" || authStatus === "verifying"}
                        >
                          {authStatus === "sent" ? "Код отправлен" : "Прислать код"}
                        </button>
                      </div>
                      {(authStatus === "sent" || authStatus === "verifying") && (
                        <>
                          <p style={{ ...styles.hint, color: "#3E9B5C" }}>
                            Проверьте почту и введите код из письма ниже.
                          </p>
                          <div style={styles.addRow}>
                            <input
                              style={styles.input}
                              type="text"
                              inputMode="numeric"
                              placeholder="Код из письма"
                              value={authCode}
                              onChange={(e) => setAuthCode(e.target.value)}
                              onKeyDown={(e) => e.key === "Enter" && handleVerifyCode()}
                            />
                            <button style={styles.brassBtn} onClick={handleVerifyCode} disabled={authStatus === "verifying"}>
                              Подтвердить
                            </button>
                          </div>
                        </>
                      )}
                      {authStatus === "error" && <p style={{ ...styles.hint, color: COLORS.danger }}>{authError}</p>}
                      <p style={{ ...styles.hint, margin: "12px 0 6px" }}>или</p>
                      <button style={{ ...styles.diceBtn, width: "100%" }} onClick={handleGoogleSignIn} disabled={authStatus === "sending"}>
                        Войти через Google
                      </button>
                      <details style={{ marginTop: "16px" }}>
                        <summary>Вход по паролю</summary>
                        <p style={styles.hint}>Для аккаунтов, у которых уже установлен пароль. Укажите email выше.</p>
                        <form onSubmit={handlePasswordSignIn} style={styles.addRow}>
                          <input style={styles.input} type="password" autoComplete="current-password"
                            aria-label="Пароль аккаунта" placeholder="Пароль аккаунта"
                            value={authPassword} onChange={(event) => setAuthPassword(event.target.value)}
                            required disabled={authStatus === "sending"} />
                          <button style={styles.brassBtn} type="submit"
                            disabled={authStatus === "sending" || !authEmail.trim()}>Войти по паролю</button>
                        </form>
                      </details>
                    </>
                  )}
                  {authSession && <ClubTerms styles={styles} accepted={clubTermsAccepted} onAccept={acceptRules} />}
                  {authSession && blockedClubList.length > 0 && <div>
                    <p style={styles.hint}>Заблокированные клубы на этом устройстве:</p>
                    {blockedClubList.map(item => <p key={item.id} style={styles.hint}>{item.name} <button style={styles.ghostBtn} onClick={() => {
                      try { setClubBlocked(clubSafetyStorage, authSession.user.id, item, false); if (clubBlockRef.current === item.id) clubBlockRef.current = null; setSafetyTick(t => t + 1); setClubError(""); }
                      catch { setClubError("Не удалось снять блокировку"); }
                    }}>Снять блокировку</button></p>)}
                  </div>}
                  {workspace.offlineProfile && authSession && <>
                    <p role="status" style={styles.hint}>Офлайн-копия аккаунта {authSession.user.email}. Игра сохраняется на устройстве; облако пока недоступно.</p>
                    <button style={styles.ghostBtn} onClick={handleSignOut}>Выйти из аккаунта</button>
                  </>}
                  {cloudAccount && !club && (
                    <>
                      <p style={styles.hint}>Вы вошли как {authSession.user.email}.</p>
                      {clubError && <p style={{ ...styles.hint, color: COLORS.danger }}>{clubError}</p>}
                      <div style={{ marginTop: "10px" }}>
                        <p style={styles.hint}>Ваше имя в клубе (видно в истории изменений)</p>
                        <input
                          style={{ ...styles.input, width: "100%" }}
                          placeholder="Например, Антон"
                          maxLength={40}
                          value={myName}
                          onChange={(e) => setMyName(e.target.value)}
                        />
                      </div>
                      <div style={{ marginTop: "10px" }}>
                        <p style={styles.hint}>Создать новый клуб</p>
                        <div style={styles.addRow}>
                          <input
                            style={styles.input}
                            placeholder="Название клуба (необязательно)"
                            value={clubNameInput}
                            onChange={(e) => setClubNameInput(e.target.value)}
                          />
                          <button style={styles.brassBtn} onClick={handleCreateClub} disabled={clubBusy || !clubTermsAccepted}>
                            Создать
                          </button>
                        </div>
                      </div>
                      <div style={{ marginTop: "12px" }}>
                        <p style={styles.hint}>Или присоединиться по коду</p>
                        <div style={styles.addRow}>
                          <input
                            style={styles.input}
                            placeholder="Код клуба"
                            value={clubCodeInput}
                            onChange={(e) => setClubCodeInput(e.target.value.toUpperCase())}
                          />
                          <button style={styles.diceBtn} onClick={handleJoinClub} disabled={clubBusy || !clubTermsAccepted}>
                            Войти
                          </button>
                        </div>
                      </div>
                      <button style={{ ...styles.ghostBtn, marginTop: "10px" }} onClick={handleSignOut}>
                        Выйти из аккаунта
                      </button>
                    </>
                  )}
                  {cloudAccount && club && (
                    <>
                      <div style={{ ...styles.breakerBanner, textAlign: "left" }}>
                        Клуб: <strong>{club.name}</strong>
                        <button style={{ ...styles.diceBtn, width: "100%", marginTop: 12 }} onClick={async () => {
                          const text = `Приглашаю в «Твой бильярд»! Код клуба: ${club.code}. Открой приложение → Ещё → Клуб → Войти по коду. https://antonkuznetsov1911.github.io/Billiard-Score/`;
                          try { if (await shareText({ text, title: "Приглашение в клуб" })) return; await navigator.clipboard.writeText(text); setNameMsg("Приглашение скопировано"); } catch { setNameMsg(`Код клуба: ${club.code}`); }
                        }}>Пригласить в клуб</button>
                        <div style={{ marginTop: "6px" }}>
                          Код приглашения: <span style={styles.mono}>{club.code}</span>
                        </div>
                        <div style={{ ...styles.addRow, marginTop: "8px" }}>
                          <input
                            style={styles.input}
                            placeholder="Ваше имя в клубе"
                            maxLength={40}
                            value={myName}
                            onChange={(e) => {
                              setMyName(e.target.value);
                              setNameMsg("");
                            }}
                          />
                          <button
                            style={styles.diceBtn}
                            onClick={saveMyClubName}
                            disabled={!clubTermsAccepted || !myName.trim() || myName.trim() === (clubNameSaved || "")}
                          >
                            Сохранить
                          </button>
                        </div>
                        {nameMsg && <p style={{ ...styles.hint, margin: "4px 0 0" }}>{nameMsg}</p>}
                        {clubNameSaved === "" && !nameMsg && (
                          <p style={{ ...styles.hint, margin: "4px 0 0" }}>Укажите имя — иначе в истории изменений вы будете «участником …»</p>
                        )}
                        <p style={{ ...styles.hint, margin: "6px 0 0" }}>
                          Поделитесь кодом с остальными игроками — им нужно один раз войти по email и ввести этот код.
                        </p>
                      </div>
                      {clubError && <p style={{ ...styles.hint, color: COLORS.danger }}>{clubError}</p>}
                      <div style={styles.settingBtnRow}>
                        <button style={styles.brassBtn} onClick={openClubHistory} disabled={!clubTermsAccepted}>
                          История изменений
                        </button>
                        <button style={styles.diceBtn} onClick={handleLeaveClub} disabled={clubBusy}>
                          Покинуть клуб
                        </button>
                        <button style={styles.ghostBtn} onClick={handleSignOut}>
                          Выйти из аккаунта
                        </button>
                      </div>
                    </>
                  )}
                </div>)}</>
              )}

              <>{settingsPage === "about" && (<div style={styles.card}>
                <h2 style={styles.h2}>О приложении</h2>
                <p><a href="club-rules.html" target="_blank" rel="noopener noreferrer" style={{ color: COLORS.brass }}>Правила клубов</a></p>
                <p style={styles.hint}>Твой бильярд · {__APP_VERSION__}</p>
                <p><a href="privacy.html" target="_blank" rel="noopener noreferrer" style={{ color: COLORS.brass }}>Политика конфиденциальности</a></p>
                <p><a href="https://antonkuznetsov1911.github.io/Billiard-Score/delete-account.html" target="_blank" rel="noopener noreferrer" style={{ color: COLORS.brass }}>Удаление аккаунта</a></p>
                <p><a href="mailto:x9054074040@gmail.com" style={{ color: COLORS.brass }}>x9054074040@gmail.com</a></p>
              </div>)}</>
              {settingsPage === "help" && <>
                {cloudAccount && club && <div style={styles.card}><h2 style={styles.h2}>Безопасность клуба</h2><ClubSafetyCard club={club} styles={styles} onBlock={handleBlockClub} /></div>}
                {clubError && <p role="alert" style={{ ...styles.hint, color: COLORS.danger }}>{clubError}</p>}
                <FeedbackCard styles={styles} />
              </>}

              <>{settingsPage === "data" && (<div style={styles.card}>
                <h2 style={styles.h2}>Резервная копия</h2>
                <p style={styles.hint}>Все партии сохраняются автоматически. Дополнительно можно скачать полную копию данных или восстановить её из файла.</p>
                <p style={styles.hint}>
                  {club
                    ? "☁️ Вы в клубе — партии хранятся ещё и на сервере клуба, поэтому не потеряются при смене телефона."
                    : authSession
                      ? personalSync === "synced"
                        ? "☁️ Личные данные сохранены в облаке аккаунта. На другом устройстве войдите в тот же аккаунт. Клуб для этого не нужен."
                        : "💾 Личная копия сохранена на этом устройстве. Облачное сохранение ещё не подтверждено — дождитесь синхронизации или скачайте резервную копию."
                      : "💾 Данные хранятся только на этом устройстве. Скачайте копию или войдите в аккаунт для личного облачного сохранения."}
                </p>
                <div style={styles.settingBtnRow}>
                  <button style={styles.brassBtn} onClick={exportBackup}>
                    {isNativeApp() ? "Поделиться копией" : "Скачать копию"}
                  </button>
                  <label style={{ ...styles.diceBtn, display: "inline-flex", alignItems: "center" }}>
                    Восстановить
                    <input type="file" accept="application/json" onChange={importBackup} style={{ display: "none" }} />
                  </label>
                </div>
                <SafetyCopies copies={safetyCopies} onRestore={restoreSafetyCopy} onDelete={removeSafetyCopy} styles={styles} />
              </div>)}</>

              <>{settingsPage === "data" && (<details className="data-danger"><summary>Удаление данных</summary><div style={styles.card}>
                <h2 style={{ ...styles.h2, color: COLORS.danger }}>Данные устройства и аккаунт</h2>
                <button style={styles.resetBtn} onClick={clearAll}>
                  Очистить все данные
                </button>
                <p style={{ ...styles.hint, marginTop: "14px" }}>
                  Удалить приложение с этого устройства полностью: игроков, партии, корзину, резервные копии и вход в аккаунт. Общие
                  данные клуба на сервере не затрагиваются.
                </p>
                <button style={{ ...styles.resetBtn, marginTop: "8px" }} onClick={deleteDeviceData} disabled={wipeBusy}>
                  Удалить мои данные с устройства
                </button>
                {cloudAccount && (
                  <>
                    <p style={{ ...styles.hint, marginTop: "14px" }}>
                      Удалить аккаунт на сервере: выход из всех клубов, удаление клубов, где вы единственный участник.
                    </p>
                    <button style={{ ...styles.resetBtn, marginTop: "8px" }} onClick={deleteAccount} disabled={wipeBusy}>
                      Удалить аккаунт
                    </button>
                  </>
                )}
              </div></details>)}</>
            </section>
          )}
        </main>

        {!immersive && (
          <nav style={styles.bottomNav} className="no-print">
            {[
              ["play", "Игра", <NavCue size={20} />],
              ["history", "История", <NavClock size={20} />],
              ["rating", "Статистика", <NavTrophy size={20} />],
              ["settings", "Ещё", <NavGear size={20} />],
            ].map(([key, label, icon]) => (
              <button
                key={key}
                onClick={() => {
                  haptic("light");
                  setTab(key);
                  if (key === "settings") setSettingsPage(null);
                  setMatchMenu(null);
                  window.scrollTo({ top: 0, behavior: "instant" });
                }}
                style={{
                  ...styles.bottomNavBtn,
                  ...(tab === key ? styles.bottomNavBtnActive : {}),
                }}
              >
                <span
                  style={{
                    ...styles.navIcon,
                    animation: tab === key ? "iconPop 0.35s ease" : "none",
                  }}
                >
                  {icon}
                </span>
                {label}
              </button>
            ))}
          </nav>
        )}
          </div>
        )}
      </div>

      <Confetti active={celebrate} />
      {resultCard && <div style={{ ...styles.modalOverlay, zIndex: 90 }} role="dialog" aria-label="Карточка результата" onClick={closeResultCard}><div style={styles.modalCard} onClick={e => e.stopPropagation()}><h2 style={styles.h2}>Карточка результата</h2><img className="result-preview" src={resultCard.url} alt="Счёт и участники завершённой партии" /><div className="result-actions"><button style={styles.brassBtn} onClick={() => shareImageBlob(resultCard.blob, `billiards-result-${Date.now()}.png`).catch(e => { if(e.name !== "AbortError") window.alert("Не удалось отправить карточку. Попробуйте ещё раз."); })}>Сохранить или отправить</button><button style={styles.diceBtn} onClick={closeResultCard}>Закрыть карточку</button></div></div></div>}

      {selectedMatch && (
        <div
          style={styles.modalOverlay}
          onClick={() => {
            setSelectedMatchId(null);
            cancelEditMatch();
          }}
          className="no-print"
        >
          <div style={styles.modalCard} onClick={(e) => e.stopPropagation()}>
            <h2 style={styles.h2}>
              Партия ·{" "}
              {new Date(selectedMatch.date).toLocaleString("ru-RU", {
                day: "2-digit",
                month: "2-digit",
                year: "2-digit",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </h2>
            {editMatchId === selectedMatch.id ? (
              <>
                {(editDraft.rounds || [{ scores: editDraft.scores }]).map((round, ri) => (
                  <div key={ri} style={styles.modalScores}>
                    {editDraft.rounds && <p style={styles.modalHint}>Круг {ri + 1} · {round.order.map(nameById).join(" → ")}</p>}
                    {selectedMatch.participants.map((pid) => (
                      <div key={pid} style={styles.modalRow}>
                        <span><PlayerBall color={playerColor(pid)} size={12} /> {nameById(pid)}</span>
                        <input type="number" inputMode="numeric" min="0" max="999"
                          aria-label={`${nameById(pid)} · круг ${ri + 1}`}
                          value={round.scores[pid] ?? 0}
                          onChange={(e) => {
                            const value = Math.max(0, Math.min(999, Math.floor(Number(e.target.value) || 0)));
                            setEditDraft((d) => d.rounds ? { ...d, rounds: d.rounds.map((r, i) => i === ri ? { ...r, scores: { ...r.scores, [pid]: value } } : r) }
                              : { ...d, scores: { ...d.scores, [pid]: value } });
                          }}
                          onFocus={(e) => e.target.select()} style={{ ...styles.scoreInput, width: "76px" }} />
                      </div>
                    ))}
                  </div>
                ))}
                {!selectedMatch.solo && <p style={styles.modalHint}>{editDraft.rounds ? "Победитель и расчёт между игроками пересчитаются по всем кругам." : "Победитель определится автоматически по наибольшему счёту."}</p>}
                <div style={{ display: "flex", gap: "8px", marginTop: "12px" }}>
                  <button style={{ ...styles.brassBtn, flex: 1 }} onClick={saveEditMatch}>
                    Сохранить
                  </button>
                  <button style={{ ...styles.cancelBtn, flex: 1 }} onClick={cancelEditMatch}>
                    Отмена
                  </button>
                </div>
              </>
            ) : (
              <>
                {selectedMatch.mode === "kolhoz" && <p style={styles.modalHint}>Набрано очков за партию:</p>}
                <div style={styles.modalScores}>
                  {selectedMatch.participants.map((pid) => (
                    <div key={pid} style={styles.modalRow}>
                      <span>
                        {nameById(pid)}
                        {pid === selectedMatch.breakerId && <BreakMark potted={selectedMatch.breakerPotted} />}
                        {pid === selectedMatch.winnerId ? <IconTrophy size={12} /> : ""}
                      </span>
                      <span style={styles.mono}>{selectedMatchScores[pid] || 0}</span>
                    </div>
                  ))}
                </div>
                <p style={styles.modalHint}>Начинал: {selectedMatch.breakerId ? nameById(selectedMatch.breakerId) : "не указано"}</p>
                <p style={styles.modalHint}>
                  {selectedMatch.solo ? "Тип: тренировка (соло)" : `Победитель: ${nameById(selectedMatch.winnerId)}`}
                </p>
                <p style={styles.modalHint}>
                  Дисциплина: <GameIcon type={selectedMatch.gameType || "russian"} size={13} />{" "}
                  {GAME_TYPES[selectedMatch.gameType || "russian"].label}
                  {selectedMatch.mode && RUSSIAN_MODES[selectedMatch.mode]
                    ? ` · ${RUSSIAN_MODES[selectedMatch.mode].name} (${RUSSIAN_MODES[selectedMatch.mode].alias})`
                    : ""}
                </p>
                <p style={styles.modalHint}>Продолжительность: {formatDuration(selectedMatch.durationMs)}</p>
                {(selectedMatch.createdBy || selectedMatch.modifiedBy) && (
                  <p style={styles.modalHint}>
                    {selectedMatch.createdBy ? `Записал(а): ${selectedMatch.createdBy}` : ""}
                    {selectedMatch.modifiedBy && selectedMatch.modifiedAt && selectedMatch.modifiedBy !== selectedMatch.createdBy
                      ? `${selectedMatch.createdBy ? " · " : ""}последнее изменение: ${selectedMatch.modifiedBy}, ${new Date(selectedMatch.modifiedAt).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}`
                      : ""}
                  </p>
                )}
                {selectedMatch.mode === "kolhoz" && (selectedMatch.settlement || selectedMatch.kolhozRounds?.length > 0) && (
                  <KolhozResults key={selectedMatch.id} participants={selectedMatch.participants} settlement={selectedMatch.settlement}
                    rounds={selectedMatch.kolhozRounds} nameById={nameById} playerColor={playerColor} />
                )}
                <div style={{ display: "flex", gap: "8px", marginTop: "16px" }} className="no-print">
                  <button style={{ ...styles.diceBtnSolid, flex: 1 }} onClick={() => startEditMatch(selectedMatch)}>
                    ✏️ Исправить счёт
                  </button>
                  <button style={{ ...styles.diceBtnSolid, flex: 1 }} disabled={cardBusy} onClick={() => makeResultCard(selectedMatch)}>Карточка результата</button>
                  <button style={{ ...styles.cancelBtn, flex: 1 }} onClick={() => setSelectedMatchId(null)}>
                    Закрыть
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {victory && (
        <div
          className="no-print victory-screen"
          role="dialog"
          aria-modal="true"
          aria-label={victory.solo ? "Итоги тренировки" : "Итоги матча"}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 55,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            textAlign: "center",
            color: "#F3EBDA",
            background: `linear-gradient(180deg, ${
              victory.solo ? COLORS.brass : playerColor(victory.winnerId)
            } 0%, rgba(10,43,32,1) 68%)`,
            animation: "fadeIn 0.3s ease",
          }}
        >
          <div className="victory-dialog preview-victory" onClick={(e) => e.stopPropagation()}>
            <div className="victory-scroll">
            {victory.solo && <IconTarget size={60} color="#F8F1DE" />}
            <h2 style={{ fontFamily: "'Fraunces', serif", fontWeight: 600, fontSize: "26px", margin: "10px 0 4px", color: "#F8F1DE", textShadow: "0 2px 8px rgba(0,0,0,0.4)" }}>
              {victory.solo ? "Тренировка завершена!" : (
                <>
                  {victory.series?.champion ? "" : "Победитель: "}
                  {nameById(victory.winnerId)}
                  <span aria-hidden="true" style={{ display: "inline-flex", verticalAlign: "middle", marginInlineStart: 8 }}>
                    <img src={victoryTrophy} alt="" width={34} height={36} style={{ objectFit: "contain" }} />
                  </span>
                  {victory.series?.champion ? " выиграл матч" : ""}
                </>
              )}
            </h2>
            {victory.mode === "kolhoz" && victory.settlement ? (
              <KolhozResults key={victory.matchId} participants={victory.participants} settlement={victory.settlement}
                rounds={victory.kolhozRounds} nameById={nameById} playerColor={playerColor} />
            ) : (
              <>
                <div style={{ fontFamily: "'Space Mono', monospace", fontSize: "46px", fontWeight: 700, margin: "10px 0", textShadow: "0 2px 8px rgba(0,0,0,0.4)" }}>
                  {victory.participants.map((pid) => victory.scores[pid] || 0).join(" : ")}
                </div>
                <p style={{ ...styles.hint, color: "#E7DCC0" }}>
                  {victory.participants.map((pid, i) => (
                    <span key={pid}>
                      <PlayerBall color={playerColor(pid)} size={12} /> {nameById(pid)}
                      {i < victory.participants.length - 1 ? "  ·  " : ""}
                    </span>
                  ))}
                </p>
              </>
            )}
            {victory.durationMs > 0 && <p style={{ ...styles.hint, color: "#E7DCC0" }}>⏱ {formatDuration(victory.durationMs)}</p>}
            {victory.mode && RUSSIAN_MODES[victory.mode] && (
              <p style={{ ...styles.hint, color: "#E7DCC0" }}>
                {RUSSIAN_MODES[victory.mode].name} ({RUSSIAN_MODES[victory.mode].alias})
              </p>
            )}
            {((victory.newRecords && victory.newRecords.length > 0) || (victory.newAchievements && victory.newAchievements.length > 0)) && (
              <div style={styles.achievementBanner} className="tab-fade">
                {victory.newRecords.map((r) => (
                  <div key={r.type} style={styles.achievementRow}>
                    <span style={{ fontSize: "18px" }}>{r.icon}</span>
                    <span>
                      <strong>Новый рекорд!</strong> {r.label}
                    </span>
                  </div>
                ))}
                {victory.newAchievements.map((a, i) => (
                  <div key={i} style={styles.achievementRow}>
                    <span style={{ fontSize: "18px" }}>{a.icon}</span>
                    <span>
                      <strong>Новое достижение!</strong> {nameById(a.playerId)} — {a.label}
                    </span>
                  </div>
                ))}
              </div>
            )}
            {victory.series && (
              <div style={{ ...styles.breakerBanner, marginTop: "10px" }}>
                🏟️ Матч (Best of {victory.series.bestOf}):{" "}
                <strong>
                  {victory.series.participants
                    .map((pid) => `${nameById(pid)} ${victory.series.wins[pid] || 0}`)
                    .join(" : ")}
                </strong>
                {victory.series.champion && <div style={{ marginTop: "4px" }}>Матч завершён — чемпион определён!</div>}
              </div>
            )}
            {victory.bracket && (
              <div style={{ ...styles.breakerBanner, marginTop: "10px", borderColor: victory.bracket.isFinal ? "#3E9B5C" : undefined }}>
                <IconTrophy />{" "}
                {victory.bracket.isFinal
                  ? `${nameById(victory.bracket.champion)} — чемпион турнира!`
                  : `${nameById(victory.winnerId)} проходит в следующий раунд турнира`}
              </div>
            )}
            {!victory.solo && (
              <div style={{ ...styles.breakerBanner, marginTop: "10px" }}>
                {victory.breakerId ? (
                  <>
                    <IconTarget /> Разбивал: <strong>{nameById(victory.breakerId)}</strong>
                    <div style={{ marginTop: "8px" }}>Забил шар при разборе?</div>
                    <div style={{ display: "flex", gap: "8px", marginTop: "6px", justifyContent: "center" }}>
                      <button
                        style={{ ...styles.diceBtn, ...(victory.breakerPotted === true ? { background: COLORS.brass, color: "#2C1D08", borderColor: COLORS.brass } : {}) }}
                        onClick={() => setBreakerPotted(true)}
                      >
                        Да
                      </button>
                      <button
                        style={{ ...styles.diceBtn, ...(victory.breakerPotted === false ? { background: COLORS.brass, color: "#2C1D08", borderColor: COLORS.brass } : {}) }}
                        onClick={() => setBreakerPotted(false)}
                      >
                        Нет
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <IconTarget /> Кто разбивал?
                    <div style={{ display: "flex", gap: "8px", marginTop: "8px", justifyContent: "center", flexWrap: "wrap" }}>
                      {victory.participants.map((pid) => (
                        <button key={pid} style={styles.diceBtn} onClick={() => setBreaker(pid)}>
                          {nameById(pid)}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
            <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginTop: "16px" }}>
              {!victory.bracket && (!victory.series || !victory.series.champion) && !victory.solo && (
                <div>
                  {nextBreaker(victory) && <label className="preview-breaker"><input type="checkbox" checked={rotateBreaker} onChange={e => setRotateBreaker(e.target.checked)} /> Сменить разбивающего · {nameById(rotateBreaker ? nextBreaker(victory) : victory.breakerId)}</label>}
                <button style={{ ...styles.brassBtn, width: "100%" }} onClick={() => startRematch(victory.participants, victory)}>
                  🔄 Реванш{victory.series ? " (следующая партия матча)" : ""}
                </button>
                </div>
              )}
              {victory.solo && (
                <button style={{ ...styles.brassBtn, width: "100%" }} onClick={() => startRematch(victory.participants, victory)}>
                  🔄 Ещё одна тренировка
                </button>
              )}
              <button style={{ ...styles.brassBtn, width: "100%" }} disabled={cardBusy} onClick={() => makeResultCard(victory)}>{cardBusy ? "Создаём карточку…" : "Карточка результата"}</button>
              <button style={{ ...styles.diceBtn, width: "100%" }} onClick={shareVictory}>
                📤 Поделиться результатом
              </button>
              </div>
            </div>
            <div className="victory-footer">
              <button
                style={{ ...styles.brassBtn, width: "100%", minHeight: "60px", whiteSpace: "normal", lineHeight: 1.35, padding: "12px 14px" }}
                onClick={closeVictory}
              >
                {victory.bracket ? "Завершить матч и перейти к сетке турнира" : "Завершить матч и перейти к статистике"}
              </button>
            </div>
          </div>
        </div>
      )}

      {cloudAccount && clubHistory !== undefined && club && (
        <ClubHistoryModal
          items={clubHistory}
          members={clubMembers}
          myId={authSession && authSession.user ? authSession.user.id : null}
          isCreator={!!(cloudAccount && club.created_by === authSession.user.id)}
          busy={clubHistoryBusy}
          error={clubHistoryError}
          onRestore={restoreClubSnapshot}
          onClose={() => setClubHistory(undefined)}
          styles={styles}
        />
      )}

      {profile && (
        <PlayerProfileModal
          profile={profile}
          name={nameById(profilePid)}
          color={playerColor(profilePid)}
          photo={data.players.find(p => p.id === profilePid)?.photo}
          onEditPortrait={() => setAvatarPlayerId(profilePid)}
          nameById={nameById}
          onClose={() => setProfilePid(null)}
          styles={styles}
        />
      )}

      {rulesOpen && (
        <div style={styles.modalOverlay} onClick={() => setRulesOpen(false)} className="no-print">
          <div style={styles.modalCard} onClick={(e) => e.stopPropagation()}>
            <h2 style={styles.h2}>Дисциплины русского бильярда</h2>
            {Object.entries(RUSSIAN_MODES).map(([key, m]) => {
              const isOpen = openRuleKey === key;
              return (
                <div key={key} style={{ marginBottom: "8px", borderBottom: `1px solid ${styles.tableBorder || "rgba(128,128,128,0.2)"}` }}>
                  <button
                    onClick={() => setOpenRuleKey(isOpen ? null : key)}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      width: "100%",
                      background: "none",
                      border: "none",
                      padding: "8px 0",
                      cursor: "pointer",
                      color: "inherit",
                      font: "inherit",
                    }}
                  >
                    <span style={{ fontWeight: 700, fontSize: "14px", textAlign: "left" }}>
                      {m.name} ({m.alias}){(data.russianMode || "free") === key ? " · выбрана" : ""}
                    </span>
                    <span style={{ opacity: 0.6, fontSize: "12px" }}>{isOpen ? "▲" : "▾"}</span>
                  </button>
                  {isOpen && (
                    <div style={{ paddingBottom: "10px" }}>
                      {m.rules.map((r, i) => (
                        <p key={i} style={{ ...styles.modalHint, margin: "2px 0" }}>
                          • {r}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
            <button style={{ ...styles.cancelBtn, marginTop: "8px" }} onClick={() => setRulesOpen(false)}>
              Закрыть
            </button>
          </div>
        </div>
      )}

      {kolhozDraft && activeGame && activeGame.kolhoz && (
        <div style={styles.modalOverlay} onClick={() => setKolhozDraft(null)} className="no-print">
          <div style={styles.modalCard} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="kolhoz-order-title">
            <h2 id="kolhoz-order-title" style={styles.h2}>{kolhozDraft.next
              ? `Порядок игроков · круг ${kolhozDraft.round + 2}`
              : `Смена позиций · круг ${kolhozDraft.round + 1}`}</h2>
            {kolhozDraft.next && (
              <>
                <p style={styles.modalHint}>Счёт круга {activeGame.kolhoz.rounds.length + 1} сохранится:</p>
                <div style={styles.modalScores}>
                  {activeGame.kolhoz.order.map((pid) => (
                    <div key={pid} style={styles.modalRow}>
                      <span>
                        {nameById(pid)} → {nameById(kolhozVictim(activeGame.kolhoz.order, pid))}
                      </span>
                      <span style={styles.mono}>{activeGame.scores[pid] || 0}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
            {!kolhozDraft.next && hasKolhozPoints(activeGame) && (
              <p style={styles.modalHint}>Новый круг не начнётся. Очки останутся у тех, кто их набрал, но расчёт за текущий круг изменится по новому порядку соперников.</p>
            )}
            <p style={styles.modalHint}>
              Новый порядок — каждый забивает предыдущему (первый — последнему). Нажмите на двух игроков, чтобы поменять их местами.
            </p>
            <div style={{ display: "flex", flexDirection: "column", gap: "6px", margin: "8px 0" }}>
              {kolhozDraft.order.map((pid, i) => (
                <button
                  key={pid}
                  type="button"
                  onClick={() => tapKolhozSeat(i)}
                  aria-pressed={kolhozPick === i}
                  style={{
                    ...styles.selectChip,
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    width: "100%",
                    padding: "10px 12px",
                    borderRadius: "10px",
                    ...(kolhozPick === i ? styles.selectChipActive : {}),
                  }}
                >
                  <span style={{ ...styles.mono, opacity: 0.6 }}>{i + 1}</span>
                  <PlayerBall color={playerColor(pid)} size={13} />
                  <strong>{nameById(pid)}</strong>
                  <span style={{ marginLeft: "auto", opacity: 0.75, fontSize: "12px" }}>
                    забивает → {nameById(kolhozVictim(kolhozDraft.order, pid))}
                  </span>
                </button>
              ))}
            </div>
            <KolhozChain order={kolhozDraft.order} nameById={nameById} playerColor={playerColor} size={12} />
            <div style={{ display: "flex", gap: "8px", marginTop: "14px" }}>
              <button style={{ ...styles.brassBtn, flex: 1 }} onClick={confirmKolhozPositions}>
                {kolhozDraft.next ? `Начать ${kolhozDraft.round + 2}-й круг` : "Сохранить порядок"}
              </button>
              <button style={{ ...styles.cancelBtn, flex: 1 }} onClick={() => setKolhozDraft(null)}>
                Отмена
              </button>
            </div>
          </div>
        </div>
      )}

      {scoreWheelPid && activeGame && (
        <ScoreWheel
          label={`Счёт: ${nameById(scoreWheelPid)}`}
          value={activeGame.scores[scoreWheelPid] || 0}
          onChange={(v) => setScore(scoreWheelPid, v)}
          onClose={() => setScoreWheelPid(null)}
        />
      )}

      {avatarPlayerId && data.players.some(p => p.id === avatarPlayerId) && (
        <div style={styles.modalOverlay} onClick={() => setAvatarPlayerId(null)}>
          <section className="premium-panel avatar-picker" role="dialog" aria-modal="true" aria-label="Фото или иконка игрока" onClick={event => event.stopPropagation()}>
            <h2>Фото или иконка игрока</h2>
            <p className="premium-hint">Добавьте фотографию или выберите одну из готовых иконок.</p>
            <input ref={photoInputRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={importPlayerPhoto} style={{ display: "none" }} />
            <div className="portrait-photo-actions">
              <button className="premium-link" onClick={() => photoInputRef.current?.click()}>Добавить фото</button>
              {data.players.find(p => p.id === avatarPlayerId)?.photo && <button className="premium-link" onClick={() => updateData(prev => ({ ...prev, players: prev.players.map(p => p.id === avatarPlayerId ? { ...p, photo: undefined } : p) }))}>Удалить фото</button>}
            </div>
            <div className="portrait-grid">
              {PLAYER_AVATARS.map(([id, label]) => (
                <button key={id} className="portrait-select" aria-pressed={data.players.find(p => p.id === avatarPlayerId)?.avatar === id}
                  onClick={() => {
                    haptic("light");
                    updateData(prev => ({ ...prev, players: prev.players.map(p => p.id === avatarPlayerId ? { ...p, avatar: id, photo: undefined } : p) }));
                    setAvatarPlayerId(null);
                  }}>
                  <PlayerPortrait avatar={id} />
                  <span>{label}</span>
                </button>
              ))}
            </div>
            <button className="premium-link" onClick={() => setAvatarPlayerId(null)}>Закрыть</button>
          </section>
        </div>
      )}
      {showOnboarding && <Onboarding onFinish={dismissOnboarding} />}
    </div>
  );
}
