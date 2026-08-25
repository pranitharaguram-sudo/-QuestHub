import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";

// =====================================================================
// QuestHub — full app. Builds on the previous version: keeps dark/light
// mode, AI categorization, AI priority, reminders, collapsible nav —
// adds auth, per-user data, profile dropdown, and a floating AI chatbot.
// =====================================================================

// ---------- helpers ----------
const uid = () => Math.random().toString(36).slice(2, 10);
const todayKey = (d = new Date()) => d.toISOString().slice(0, 10);
const addDays = (d, n) => { const c = new Date(d); c.setDate(c.getDate() + n); return c; };
const daysUntil = (dateStr?: string | null) => {
  if (!dateStr) return 999;
  const diff = new Date(dateStr).getTime() - new Date(todayKey()).getTime();
  return Math.round(diff / 86400000);
};
// NOT real security — this is a prototype-only obfuscation, not a cryptographic hash.
// Swap for real password hashing + a real backend before this ever holds real user data.
const mockHash = (s) => { let h = 0; for (let i = 0; i < s.length; i++) { h = (h << 5) - h + s.charCodeAt(i); h |= 0; } return String(h); };

const DIFFICULTY = {
  easy:   { xp: 10, label: "Easy" },
  medium: { xp: 25, label: "Medium" },
  hard:   { xp: 50, label: "Hard" },
};

const CATEGORIES = {
  growth:        { label: "Growth",        icon: "🌱", color: "#3F6B4F" },
  wellbeing:     { label: "Well-being",    icon: "💚", color: "#2E8B77" },
  relationships: { label: "Relationships", icon: "❤️", color: "#B0435C" },
  adventure:     { label: "Adventure",     icon: "🗺️", color: "#A8791F" },
};

const XP_FOR_LEVEL = (lvl) => 100 + (lvl - 1) * 60;

const AVATAR_COLORS = ["#A8791F", "#3F6B4F", "#B0435C", "#4A6FA5", "#8C5B9F"];
const avatarColorFor = (name) => AVATAR_COLORS[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR_COLORS.length];

// Helper: Compute highest priority category badge for a list of tasks on a given date
function getBadgeForDate(tasks: any[], dateStr: string) {
  const dateTasks = (tasks || []).filter((t: any) => t.due === dateStr && !t.completed);
  if (dateTasks.length === 0) return null;

  // Priority ranking: urgent (3) > high (2) > medium (1) > low (0)
  const priorityScore: Record<string, number> = { urgent: 3, high: 2, medium: 1, low: 0 };
  let highestTask = dateTasks[0];
  let highestScore = priorityScore[highestTask.priority] ?? 1;

  for (const t of dateTasks) {
    const score = priorityScore[t.priority] ?? 1;
    if (score > highestScore) {
      highestScore = score;
      highestTask = t;
    }
  }
  const cat = (CATEGORIES as any)[highestTask.category] || CATEGORIES.growth;
  const prioMeta = (PRIORITY_META as any)[highestTask.priority] || PRIORITY_META.medium;
  return {
    category: highestTask.category,
    catLabel: cat.label,
    catColor: cat.color,
    catIcon: cat.icon,
    priority: highestTask.priority,
    prioLabel: prioMeta.label,
    isHighOrUrgent: highestScore >= 2,
  };
}

// ---------- MOCK AI SERVICES (swap for real API calls later — same signatures) ----------

function aiCategorizeTask(title) {
  const t = title.toLowerCase();
  const rules = [
    { cat: "growth", words: ["study", "read", "course", "code", "coding", "learn", "practice", "assignment", "exam", "project", "homework", "class", "lecture", "revise", "revision"] },
    { cat: "wellbeing", words: ["walk", "gym", "exercise", "sleep", "rest", "water", "meditat", "journal", "break", "workout", "run", "yoga", "stretch", "eat", "meal"] },
    { cat: "relationships", words: ["call", "message", "text", "visit", "family", "friend", "mom", "dad", "grandma", "grandpa", "check on", "catch up", "birthday"] },
    { cat: "adventure", words: ["explore", "trip", "travel", "new place", "hobby", "event", "concert", "try", "adventure", "hike", "outing"] },
  ];
  for (const r of rules) if (r.words.some((w) => t.includes(w))) return r.cat;
  return "growth";
}

function aiSuggestPriority({ title, due, category }) {
  const t = title.toLowerCase();
  const urgentWords = ["exam", "deadline", "due", "submit", "urgent", "test", "assignment"];
  const days = daysUntil(due);
  let score = 0;
  if (urgentWords.some((w) => t.includes(w))) score += 2;
  if (days <= 0) score += 3; else if (days === 1) score += 2; else if (days <= 3) score += 1;
  if (category === "growth") score += 1;
  if (score >= 3) return "high";
  if (score >= 1) return "medium";
  return "low";
}

const PRIORITY_META = {
  high:   { label: "High Priority",   glyph: "🔴" },
  medium: { label: "Medium Priority", glyph: "🟡" },
  low:    { label: "Low Priority",    glyph: "🟢" },
};

// Mock chatbot — keyword-routed canned logic standing in for a real LLM call.
// Swap the body of this function for a fetch() to Claude/Gemini/etc later;
// keep the (message, context) -> string signature and nothing else changes.
function aiChatRespond(message, context) {
  const m = message.toLowerCase();
  const { tasks, avatar } = context;
  const open = tasks.filter((t) => !t.completed);
  const overdue = open.filter((t) => t.due && daysUntil(t.due) < 0);
  const highPriority = open.filter((t) => t.priority === "high");

  if (/study ?plan|schedule|plan my/.test(m)) {
    if (open.length === 0) return "You don't have any open tasks yet — add a few and I can help you sequence them into a study plan.";
    const list = open.slice(0, 4).map((t, i) => `${i + 1}. ${t.title} (${CATEGORIES[t.category].label})`).join("\n");
    return `Here's a simple plan for your open tasks:\n${list}\nStart with your highest-priority item, take a short break every ~45 minutes, and knock out the rest in order.`;
  }
  if (/priorit|focus|what should i do/.test(m)) {
    if (highPriority.length === 0) return "Nothing flagged high priority right now — you're in good shape. Pick whatever feels most important to you today.";
    return `I'd focus on: ${highPriority.slice(0, 3).map((t) => `"${t.title}"`).join(", ")}. ${overdue.length > 0 ? "A couple of these are overdue, so starting there will clear the most pressure." : ""}`;
  }
  if (/overdue|behind|late/.test(m)) {
    if (overdue.length === 0) return "Nothing overdue right now — nice work staying on top of things!";
    return `You have ${overdue.length} overdue task${overdue.length > 1 ? "s" : ""}: ${overdue.map((t) => `"${t.title}"`).join(", ")}. Tackling just one of these today will take the pressure off.`;
  }
  if (/organi[sz]e|categor/.test(m)) {
    return "I sort every new task into Growth, Well-being, Relationships, or Adventure automatically based on its title — you can always relabel any task by clicking its category badge.";
  }
  if (/motivat|tired|stuck|stressed|overwhelm/.test(m)) {
    return `You're level ${avatar.level} with a ${avatar.streakCurrent}-day streak — that's real momentum. Pick the smallest task on your list and just start it; momentum builds from there.`;
  }
  if (/hi|hello|hey/.test(m)) {
    return "Hey! I can help you plan your day, spot what's overdue, suggest priorities, or just talk through what's on your mind. What's up?";
  }
  return "I can help you build a study plan, figure out what to prioritize, check what's overdue, or just talk through what's feeling like a lot right now. What would help most?";
}

// ---------- sound ----------
const playSound = (freq = 440, duration = 100) => {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator(); const gain = ctx.createGain();
    osc.connect(gain); gain.connect(ctx.destination);
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.25, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + duration / 1000);
    osc.start(); osc.stop(ctx.currentTime + duration / 1000);
  } catch (e) {}
};
const soundComplete = () => playSound(800, 150);
const soundLevelUp = () => { playSound(600, 90); setTimeout(() => playSound(800, 90), 90); setTimeout(() => playSound(1000, 140), 180); };
const soundClick = () => playSound(1200, 40);

// Real browser storage (works in any deployed React app — window.storage only
// exists inside Claude's own preview sandbox, which is why login didn't persist
// once this ran outside Claude). Same async shape, so nothing else changes.
const storage = {
  async get(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw !== null ? { value: raw } : null;
    } catch (e) { return null; }
  },
  async set(key, value) {
    try { localStorage.setItem(key, value); return true; } catch (e) { return null; }
  },
  async delete(key) {
    try { localStorage.removeItem(key); return true; } catch (e) { return null; }
  },
};

const createSampleTasks = (baseDate = new Date()) => {
  const t0 = todayKey(baseDate);
  const t1 = todayKey(addDays(baseDate, 1));
  const t2 = todayKey(addDays(baseDate, 2));
  const t3 = todayKey(addDays(baseDate, 3));
  const tm1 = todayKey(addDays(baseDate, -1));

  return [
    { id: uid(), title: "Prepare weekly milestone presentation", category: "growth", priority: "high", difficulty: "hard", due: t0, completed: false },
    { id: uid(), title: "Morning 30-minute cardio & stretch", category: "wellbeing", priority: "medium", difficulty: "medium", due: t0, completed: false },
    { id: uid(), title: "Call parents for weekend catch-up", category: "relationships", priority: "high", difficulty: "easy", due: t1, completed: false },
    { id: uid(), title: "Plan weekend hiking trail itinerary", category: "adventure", priority: "medium", difficulty: "medium", due: t2, completed: false },
    { id: uid(), title: "Review React & TypeScript project code", category: "growth", priority: "high", difficulty: "hard", due: t3, completed: false },
    { id: uid(), title: "Read 2 chapters of current book", category: "growth", priority: "low", difficulty: "easy", due: tm1, completed: true },
  ];
};

const DEFAULT_USER_STATE = {
  avatar: { level: 2, xp: 45, streakBest: 4, streakCurrent: 2 },
  tasks: createSampleTasks(),
  log: [{ date: todayKey(), xp: 50 }],
  achievements: ["Reached Level 2"],
  lastCompletionDate: null,
};

// =====================================================================
// ROOT
// =====================================================================
export default function QuestApp() {
  const [session, setSession] = useState<{ email: string; name: string } | null>({
    email: "hero@questhub.app",
    name: "Quest Hero",
  });
  const [authLoaded, setAuthLoaded] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const res = await storage.get("questhub-session");
        if (res && res.value) setSession(JSON.parse(res.value));
      } catch (e) {}
      setAuthLoaded(true);
    })();
  }, []);

  const handleLogin = async (s: any) => {
    setSession(s);
    try { await storage.set("questhub-session", JSON.stringify(s)); } catch (e) {}
  };

  const handleLogout = async () => {
    setSession(null);
    try { await storage.delete("questhub-session"); } catch (e) {}
  };

  if (!authLoaded) return <div style={{ fontFamily: "system-ui", padding: 32 }}>Loading…</div>;
  if (!session) return <AuthScreen onLogin={handleLogin} />;
  return <AppShell session={session} onLogout={handleLogout} />;
}

// =====================================================================
// AUTH
// =====================================================================
function AuthScreen({ onLogin }) {
  const [mode, setMode] = useState("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [theme, setTheme] = useState("light");

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    if (!email.trim() || !password.trim() || (mode === "signup" && !name.trim())) {
      setError("Please fill in all fields.");
      return;
    }
    setLoading(true);
    try {
      const key = `questhub-user:${email.trim().toLowerCase()}`;
      if (mode === "signup") {
        let existing = null;
        try { existing = await storage.get(key); } catch (e) {}
        if (existing) { setError("An account with that email already exists."); setLoading(false); return; }
        const profile = { name: name.trim(), email: email.trim().toLowerCase(), passwordHash: mockHash(password) };
        await storage.set(key, JSON.stringify(profile));
        await storage.set(`questhub-data:${profile.email}`, JSON.stringify({ state: DEFAULT_USER_STATE, theme: "light", remindersOn: true }));
        onLogin({ email: profile.email, name: profile.name });
      } else {
        let existing = null;
        try { existing = await storage.get(key); } catch (e) {}
        if (!existing) { setError("No account found with that email."); setLoading(false); return; }
        const profile = JSON.parse(existing.value);
        if (profile.passwordHash !== mockHash(password)) { setError("Incorrect password."); setLoading(false); return; }
        onLogin({ email: profile.email, name: profile.name });
      }
    } catch (err) {
      setError("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={theme === "dark" ? "theme-dark" : "theme-light"} style={{ minHeight: "100vh", background: "var(--bg)", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "var(--font-body)" }}>
      <Style />
      <div className="auth-card">
        <div className="auth-brand">
          <span style={{ fontSize: 28 }}>⚔️</span>
          <span className="font-display" style={{ fontSize: 22, marginLeft: 8 }}>QuestHub</span>
        </div>
        <p className="text-sm muted mb-4" style={{ textAlign: "center" }}>Turn your to-do list into a game.</p>

        {error && <div className="auth-error">{error}</div>}

        <form onSubmit={submit}>
          {mode === "signup" && (
            <input className="input mb-3" placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          )}
          <input className="input mb-3" type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <input className="input mb-4" type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <button className="btn-primary btn-block" type="submit" disabled={loading}>
            {loading ? <span className="spinner" /> : (mode === "signup" ? "Create Account" : "Log In")}
          </button>
        </form>

        <button className="auth-switch" onClick={() => { setError(""); setMode(mode === "signup" ? "login" : "signup"); }}>
          {mode === "signup" ? "Already have an account? Log in" : "New here? Create an account"}
        </button>

        <button className="theme-toggle-inline" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
          {theme === "dark" ? "☀️ Light mode" : "🌙 Dark mode"}
        </button>
      </div>
    </div>
  );
}

// =====================================================================
// APP SHELL (post-login)
// =====================================================================
function AppShell({ session, onLogout }: any) {
  const [state, setState] = useState(DEFAULT_USER_STATE);
  const [loaded, setLoaded] = useState(false);
  const [theme, setTheme] = useState("light");
  const [view, setView] = useState("dashboard");
  const [navOpen, setNavOpen] = useState({ dashboard: true, tasks: true, life: false, gamification: false, ai: false });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [addingTask, setAddingTask] = useState(false);
  const [levelUpFlash, setLevelUpFlash] = useState(false);
  const [remindersOn, setRemindersOn] = useState(true);
  const [reminderFrequency, setReminderFrequency] = useState("all"); // "all" | "high-only"
  const [quietStart, setQuietStart] = useState("22:00");
  const [quietEnd, setQuietEnd] = useState("07:00");
  const [completionPulse, setCompletionPulse] = useState(false);
  const [xpFloat, setXpFloat] = useState(null);
  const [showAI, setShowAI] = useState(false);
  const [aiMessages, setAiMessages] = useState<any[]>([]);
  const [aiInput, setAiInput] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [calendarDefaultDue, setCalendarDefaultDue] = useState<string | null>(null);
  const [returnToCalendarAfterAdd, setReturnToCalendarAfterAdd] = useState(false);
  const [calendarOpenOnDashboard, setCalendarOpenOnDashboard] = useState(false);
  const [selectedCalendarDate, setSelectedCalendarDate] = useState<string | null>(null);

  // Live real-time clock updating every 30s so dates and times stay accurately in sync
  const [currentNow, setCurrentNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentNow(new Date());
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  const saveTimer = useRef<any>(null);
  const dataKey = `questhub-data:${session.email}`;

  useEffect(() => {
    (async () => {
      try {
        const res = await storage.get(dataKey);
        if (res && res.value) {
          const parsed = JSON.parse(res.value);
          setState(parsed.state || DEFAULT_USER_STATE);
          setTheme(parsed.theme || "light");
          setRemindersOn(parsed.remindersOn ?? true);
          setReminderFrequency(parsed.reminderFrequency ?? "all");
          setQuietStart(parsed.quietStart ?? "22:00");
          setQuietEnd(parsed.quietEnd ?? "07:00");
        }
      } catch (e) {}
      setLoaded(true);
    })();
    // eslint-disable-next-line
  }, [session.email]);

  useEffect(() => {
    if (!loaded) return;
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      try { await storage.set(dataKey, JSON.stringify({ state, theme, remindersOn, reminderFrequency, quietStart, quietEnd })); } catch (e) {}
    }, 300);
  }, [state, theme, remindersOn, reminderFrequency, quietStart, quietEnd, loaded, dataKey]);

  // Quiet hours check — handles the case where the window wraps midnight (e.g. 22:00–07:00).
  const inQuietHours = useCallback(() => {
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const [sh, sm] = quietStart.split(":").map(Number);
    const [eh, em] = quietEnd.split(":").map(Number);
    const startMin = sh * 60 + sm, endMin = eh * 60 + em;
    return startMin <= endMin ? (nowMin >= startMin && nowMin < endMin) : (nowMin >= startMin || nowMin < endMin);
  }, [quietStart, quietEnd]);

  const gainXP = useCallback((amount: any) => {
    setState((prev: any) => {
      let { level, xp } = prev.avatar;
      xp += amount;
      let leveled = false;
      while (xp >= XP_FOR_LEVEL(level)) { xp -= XP_FOR_LEVEL(level); level += 1; leveled = true; }
      if (leveled) { soundLevelUp(); setLevelUpFlash(true); setTimeout(() => setLevelUpFlash(false), 1800); }
      else soundComplete();
      const log = [...prev.log, { date: todayKey(), xp: amount }].slice(-90);
      let achievements = prev.achievements;
      if (leveled && !achievements.includes(`Reached Level ${level}`)) achievements = [...achievements, `Reached Level ${level}`].slice(-10);
      return { ...prev, avatar: { ...prev.avatar, level, xp }, log, achievements };
    });
    setXpFloat(amount);
    setTimeout(() => setXpFloat(null), 1300);
    setCompletionPulse(true);
    setTimeout(() => setCompletionPulse(false), 600);
  }, []);

  const bumpStreakForToday = useCallback(() => {
    setState((prev: any) => {
      const today = todayKey();
      if (prev.lastCompletionDate === today) return prev;
      const yesterday = todayKey(addDays(new Date(), -1));
      const newStreak = prev.lastCompletionDate === yesterday ? prev.avatar.streakCurrent + 1 : 1;
      const newBest = Math.max(prev.avatar.streakBest, newStreak);
      let achievements = prev.achievements;
      [3, 7, 14, 30].forEach((m) => {
        if (newStreak === m && !achievements.includes(`${m}-Day Streak`)) achievements = [...achievements, `${m}-Day Streak`].slice(-10);
      });
      return { ...prev, lastCompletionDate: today, avatar: { ...prev.avatar, streakCurrent: newStreak, streakBest: newBest }, achievements };
    });
  }, []);

  const checkTaskCountAchievements = useCallback((completedCount: number) => {
    setState((prev: any) => {
      let achievements = prev.achievements;
      [10, 25, 50, 100].forEach((m) => {
        if (completedCount === m && !achievements.includes(`${m} Tasks Completed`)) achievements = [...achievements, `${m} Tasks Completed`].slice(-10);
      });
      return achievements === prev.achievements ? prev : { ...prev, achievements };
    });
  }, []);

  const addTask = (t: any) => {
    const category = t.category || aiCategorizeTask(t.title);
    const priority = t.priority || aiSuggestPriority({ title: t.title, due: t.due, category });
    const newTask = { id: uid(), completed: false, category, priority, ...t };
    setState((p: any) => ({ ...p, tasks: [newTask, ...p.tasks] }));
    setAddingTask(false);

    // If created via calendar, return straight to the calendar view
    if (returnToCalendarAfterAdd) {
      setView("dashboard");
      setCalendarOpenOnDashboard(true);
      setSelectedCalendarDate(t.due || todayKey(currentNow));
      setReturnToCalendarAfterAdd(false);
      setCalendarDefaultDue(null);
    }
  };

  const toggleTask = (id: string) => {
    setState((p: any) => {
      const task = p.tasks.find((t: any) => t.id === id);
      if (!task) return p;
      const tasks = p.tasks.map((t: any) => t.id === id ? { ...t, completed: !t.completed } : t);
      if (!task.completed) {
        gainXP(DIFFICULTY[task.difficulty || "medium"].xp);
        bumpStreakForToday();
        checkTaskCountAchievements(tasks.filter((t: any) => t.completed).length);
      }
      return { ...p, tasks };
    });
  };

  const removeTask = (id: string) => setState((p: any) => ({ ...p, tasks: p.tasks.filter((t: any) => t.id !== id) }));
  const recategorize = (id: string, category: string) => setState((p: any) => ({ ...p, tasks: p.tasks.map((t: any) => t.id === id ? { ...t, category } : t) }));

  const handleAIMessage = async (message: string) => {
    if (!message.trim()) return;
    setAiMessages((prev) => [...prev, { role: "user", content: message }]);
    setAiInput("");
    setAiLoading(true);
    await new Promise((r) => setTimeout(r, 500 + Math.random() * 400));
    const reply = aiChatRespond(message, { tasks: state.tasks, avatar: state.avatar });
    setAiMessages((prev) => [...prev, { role: "assistant", content: reply }]);
    setAiLoading(false);
  };

  if (!loaded) return <div style={{ fontFamily: "system-ui", padding: 32 }}>Loading your quests…</div>;

  const { avatar, tasks } = state;
  const today = todayKey(currentNow);
  const openTasks = tasks.filter((t: any) => !t.completed);
  const doneTasks = tasks.filter((t: any) => t.completed);
  const todaysOpen = tasks.filter((t: any) => t.due === today && !t.completed);
  const priorityOrder: any = { urgent: 0, high: 1, medium: 2, low: 3 };
  const focusTasks = [...openTasks].sort((a: any, b: any) => (priorityOrder[a.priority] ?? 2) - (priorityOrder[b.priority] ?? 2)).slice(0, 5);
  const todaysDoneCount = tasks.filter((t: any) => t.due === today && t.completed).length;
  const dailyProgressPct = (todaysOpen.length + todaysDoneCount) === 0 ? 0 : Math.round((todaysDoneCount / (todaysOpen.length + todaysDoneCount)) * 100);
  const categoryProgress = Object.keys(CATEGORIES).map((cat) => {
    const catTasks = tasks.filter((t: any) => t.category === cat);
    const done = catTasks.filter((t: any) => t.completed).length;
    return { cat, pct: catTasks.length > 0 ? Math.round((done / catTasks.length) * 100) : 0, total: catTasks.length };
  });
  const overdueTasks = openTasks.filter((t: any) => t.due && daysUntil(t.due) < 0);
  const dueSoon = openTasks.filter((t: any) => t.due && (daysUntil(t.due) === 0 || daysUntil(t.due) === 1));

  return (
    <div className={theme === "dark" ? "theme-dark" : "theme-light"} style={{ minHeight: "100vh", fontFamily: "var(--font-body)", background: "var(--bg)", transition: "background .3s ease" }}>
      <Style />
      {levelUpFlash && <div className="level-up-banner">🎉 <span className="font-display">Level {avatar.level}!</span> 🎉</div>}
      {completionPulse && <div className="completion-pulse" />}
      {xpFloat && <div className="xp-floater">+{xpFloat} XP</div>}

      <TopBar
        theme={theme} setTheme={setTheme}
        onMenu={() => setMobileNavOpen((v) => !v)}
        session={session}
        profileOpen={profileOpen} setProfileOpen={setProfileOpen}
        onLogout={onLogout}
      />

      <div className="app-shell">
        <SideNav open={navOpen} setOpen={setNavOpen} view={view} setView={setView} mobileOpen={mobileNavOpen} setMobileOpen={setMobileNavOpen} />

        <main className="main-area">
          {remindersOn && !inQuietHours() && (overdueTasks.length > 0 || dueSoon.length > 0) && (
            (reminderFrequency === "all" || [...overdueTasks, ...dueSoon].some((t: any) => t.priority === "high" || t.priority === "urgent")) &&
            <ReminderBanner overdue={overdueTasks} dueSoon={dueSoon} onDismiss={() => setRemindersOn(false)} />
          )}

          {view === "dashboard" && (
            <Dashboard
              name={session.name}
              avatar={avatar}
              focusTasks={focusTasks}
              dailyProgressPct={dailyProgressPct}
              categoryProgress={categoryProgress}
              tasks={tasks}
              onToggle={toggleTask}
              onRemove={removeTask}
              onRecategorize={recategorize}
              setView={setView}
              setAddingTask={setAddingTask}
              currentNow={currentNow}
              calendarOpen={calendarOpenOnDashboard}
              setCalendarOpen={setCalendarOpenOnDashboard}
              selectedDate={selectedCalendarDate}
              setSelectedDate={setSelectedCalendarDate}
              onInitiateAddFromCalendar={(targetDue: string) => {
                setCalendarDefaultDue(targetDue);
                setReturnToCalendarAfterAdd(true);
                setView("tasks");
                setAddingTask(true);
              }}
            />
          )}
          {view === "tasks" && <TasksView tasks={tasks} onToggle={toggleTask} onRemove={removeTask} onRecategorize={recategorize} addingTask={addingTask} setAddingTask={setAddingTask} addTask={addTask} title="All Tasks" defaultDue={calendarDefaultDue} />}
          {view === "tasks-today" && <TasksView tasks={tasks.filter((t: any) => t.due === today)} onToggle={toggleTask} onRemove={removeTask} onRecategorize={recategorize} addingTask={addingTask} setAddingTask={setAddingTask} addTask={addTask} title="Today's Tasks" defaultDue={today} />}
          {view === "tasks-upcoming" && <TasksView tasks={tasks.filter((t: any) => t.due && daysUntil(t.due) > 0 && !t.completed)} onToggle={toggleTask} onRemove={removeTask} onRecategorize={recategorize} addingTask={addingTask} setAddingTask={setAddingTask} addTask={addTask} title="Upcoming" />}
          {view === "tasks-completed" && <TasksView tasks={doneTasks} onToggle={toggleTask} onRemove={removeTask} onRecategorize={recategorize} addingTask={addingTask} setAddingTask={setAddingTask} addTask={addTask} title="Completed" />}
          {view.startsWith("life-") && <LifeCategoryView catKey={view.replace("life-", "")} tasks={tasks} onToggle={toggleTask} onRemove={removeTask} />}
          {view === "gamification" && <GamificationView avatar={avatar} state={state} />}
          {view === "ai" && <AIInfoView />}
          {view === "profile" && <ProfileView session={session} avatar={avatar} tasks={tasks} theme={theme} setTheme={setTheme} remindersOn={remindersOn} setRemindersOn={setRemindersOn} reminderFrequency={reminderFrequency} setReminderFrequency={setReminderFrequency} quietStart={quietStart} setQuietStart={setQuietStart} quietEnd={quietEnd} setQuietEnd={setQuietEnd} onLogout={onLogout} />}
        </main>
      </div>

      <AIAssistant show={showAI} onToggle={() => setShowAI(!showAI)} messages={aiMessages} onSend={handleAIMessage} input={aiInput} setInput={setAiInput} loading={aiLoading} />
    </div>
  );
}

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return "morning"; if (h < 18) return "afternoon"; return "evening";
}

// ---------- Top bar ----------
function TopBar({ theme, setTheme, onMenu, session, profileOpen, setProfileOpen, onLogout }) {
  const initial = session.name.trim().charAt(0).toUpperCase() || "?";
  const color = avatarColorFor(session.name || session.email);
  return (
    <header className="topbar">
      <div className="topbar-left">
        <button className="hamburger" onClick={onMenu} aria-label="Menu">☰</button>
        <span style={{ fontSize: 20 }}>⚔️</span>
        <span className="font-display" style={{ fontSize: 18, marginLeft: 8 }}>QuestHub</span>
      </div>
      <div className="topbar-right">
        <button className="theme-toggle" onClick={() => { soundClick(); setTheme(theme === "dark" ? "light" : "dark"); }} title="Toggle theme">
          {theme === "dark" ? "☀️" : "🌙"}
        </button>
        <div className="profile-wrap">
          <button className="profile-badge" style={{ background: color }} onClick={() => setProfileOpen(!profileOpen)}>
            {initial}
          </button>
          {profileOpen && (
            <div className="profile-dropdown">
              <div className="profile-dropdown-name">{session.name}</div>
              <div className="profile-dropdown-email">{session.email}</div>
              <button className="profile-dropdown-item" onClick={() => setProfileOpen(false)}>Profile & Settings</button>
              <button className="profile-dropdown-item profile-dropdown-logout" onClick={onLogout}>Log Out</button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

// ---------- Side nav ----------
function SideNav({ open, setOpen, view, setView, mobileOpen, setMobileOpen }) {
  const toggle = (key) => setOpen((o) => ({ ...o, [key]: !o[key] }));
  const go = (v) => { soundClick(); setView(v); setMobileOpen(false); };
  return (
    <nav className={`sidenav ${mobileOpen ? "sidenav-open" : ""}`}>
      <NavSection title="Dashboard" isOpen={open.dashboard} onToggle={() => toggle("dashboard")}>
        <NavItem active={view === "dashboard"} onClick={() => go("dashboard")}>Overview</NavItem>
      </NavSection>
      <NavSection title="Tasks" isOpen={open.tasks} onToggle={() => toggle("tasks")}>
        <NavItem active={view === "tasks"} onClick={() => go("tasks")}>All Tasks</NavItem>
        <NavItem active={view === "tasks-today"} onClick={() => go("tasks-today")}>Today's Tasks</NavItem>
        <NavItem active={view === "tasks-upcoming"} onClick={() => go("tasks-upcoming")}>Upcoming</NavItem>
        <NavItem active={view === "tasks-completed"} onClick={() => go("tasks-completed")}>Completed</NavItem>
      </NavSection>
      <NavSection title="Life" isOpen={open.life} onToggle={() => toggle("life")}>
        {Object.entries(CATEGORIES).map(([key, c]) => (
          <NavItem key={key} active={view === `life-${key}`} onClick={() => go(`life-${key}`)}>{c.icon} {c.label}</NavItem>
        ))}
      </NavSection>
      <NavSection title="Gamification" isOpen={open.gamification} onToggle={() => toggle("gamification")}>
        <NavItem active={view === "gamification"} onClick={() => go("gamification")}>XP, Level & Streaks</NavItem>
      </NavSection>
      <NavSection title="AI Assistant" isOpen={open.ai} onToggle={() => toggle("ai")}>
        <NavItem active={view === "ai"} onClick={() => go("ai")}>How AI helps here</NavItem>
      </NavSection>
      <div className="nav-section">
        <NavItem active={view === "profile"} onClick={() => go("profile")}>⚙️ Profile & Settings</NavItem>
      </div>
    </nav>
  );
}
function NavSection({ title, isOpen, onToggle, children }: any) {
  return (
    <div className="nav-section">
      <button className="nav-section-header" onClick={onToggle}>
        <span>{title}</span>
        <span className="nav-caret" style={{ transform: isOpen ? "rotate(90deg)" : "rotate(0deg)" }}>›</span>
      </button>
      {isOpen && <div className="nav-section-body">{children}</div>}
    </div>
  );
}
function NavItem({ active, onClick, children }: any) {
  return <button className="nav-item" data-active={active} onClick={onClick}>{children}</button>;
}

// ---------- Reminder banner ----------
function ReminderBanner({ overdue, dueSoon, onDismiss }) {
  const top = overdue[0] || dueSoon[0];
  if (!top) return null;
  const msg = overdue.length > 0
    ? `🔥 "${top.title}" is overdue. This might be a good time to start.`
    : daysUntil(top.due) === 0
      ? `⏰ "${top.title}" is due today. Want to focus on it now?`
      : `🔔 "${top.title}" is due tomorrow — plan a bit of time for it today.`;
  return (
    <div className="reminder-banner">
      <span>{msg}</span>
      <button className="reminder-dismiss" onClick={onDismiss} title="Turn off reminders for this session">×</button>
    </div>
  );
}

// ---------- Dashboard with Weekly Strip & Calendar Drawer ----------
function Dashboard({
  name,
  avatar,
  focusTasks,
  dailyProgressPct,
  categoryProgress,
  tasks,
  onToggle,
  onRemove,
  onRecategorize,
  setView,
  setAddingTask,
  currentNow = new Date(),
  calendarOpen = false,
  setCalendarOpen,
  selectedDate,
  setSelectedDate,
  onInitiateAddFromCalendar,
}: any) {
  const xpNeeded = XP_FOR_LEVEL(avatar.level);
  const pct = Math.min(100, Math.round((avatar.xp / xpNeeded) * 100));
  const firstName = name.trim().split(" ")[0];

  const [currentMonth, setCurrentMonth] = useState(() => {
    return new Date(currentNow.getFullYear(), currentNow.getMonth(), 1);
  });

  // Calculate Sunday-start current week dates based on current real time
  const weekDates = useMemo(() => {
    const today = currentNow;
    const dayOfWeek = today.getDay(); // 0 is Sunday
    const sunday = new Date(today);
    sunday.setDate(today.getDate() - dayOfWeek);

    const dates = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(sunday);
      d.setDate(sunday.getDate() + i);
      const fullDateStr = todayKey(d);
      dates.push({
        fullDate: fullDateStr,
        dayNum: d.getDate(),
        dayName: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getDay()],
        isToday: fullDateStr === todayKey(currentNow),
        badge: getBadgeForDate(tasks, fullDateStr),
      });
    }
    return dates;
  }, [currentNow, tasks]);

  const handleOpenFullCalendar = () => {
    if (setCalendarOpen) setCalendarOpen(true);
    if (setSelectedDate) setSelectedDate(null);
  };

  const handleDayClick = (dateStr: string) => {
    if (setSelectedDate) setSelectedDate(dateStr);
    if (setCalendarOpen) setCalendarOpen(true);
  };

  const formattedLiveDate = currentNow.toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  return (
    <div>
      <div className="flex justify-between items-center flex-wrap gap-2 mb-2">
        <h1 className="page-title" style={{ marginBottom: 0 }}>Good {greeting()}, {firstName} 👋</h1>
        <div className="live-clock-badge">
          <span>🕒</span>
          <span>{formattedLiveDate}</span>
        </div>
      </div>

      <div className="dash-grid mt-4">
        <div className="card"><div className="text-xs muted mb-1">Level</div><div className="font-display" style={{ fontSize: 28 }}>Lv {avatar.level}</div><div className="xp-track mt-2"><div className="xp-fill" style={{ width: `${pct}%` }} /></div><div className="text-[10px] muted mt-1">{avatar.xp} / {xpNeeded} XP</div></div>
        <div className="card"><div className="text-xs muted mb-1">Streak</div><div className="font-display" style={{ fontSize: 28 }}>🔥 {avatar.streakCurrent}d</div><div className="text-[10px] muted mt-2">Best: {avatar.streakBest}d</div></div>
        <div className="card"><div className="text-xs muted mb-1">Today's Progress</div><div className="font-display" style={{ fontSize: 28 }}>{dailyProgressPct}%</div><div className="xp-track mt-2"><div className="xp-fill" style={{ width: `${dailyProgressPct}%`, background: "var(--gold)" }} /></div></div>
      </div>

      <div className="grid-2 mt-6">
        <div className="card">
          <h3 className="card-title mb-3">Today's Focus</h3>
          {focusTasks.length === 0 ? <div className="empty">Nothing urgent — add a task to get AI priority suggestions.</div> : (
            <div className="space-y-2">
              {focusTasks.map((t: any, i: number) => (
                <div key={t.id} className="focus-row">
                  <button className="seal-mini" onClick={() => onToggle(t.id)}>{PRIORITY_META[t.priority].glyph}</button>
                  <div className="flex-1"><div className="text-sm font-semibold">{i + 1}. {t.title}</div><div className="text-[10px] muted">{PRIORITY_META[t.priority].label} · {CATEGORIES[t.category].icon} {CATEGORIES[t.category].label}</div></div>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="card">
          <h3 className="card-title mb-3">Life Balance</h3>
          <div className="space-y-3">
            {categoryProgress.map(({ cat, pct, total }: any) => (
              <div key={cat}>
                <div className="flex justify-between text-xs mb-1"><span>{CATEGORIES[cat].icon} {CATEGORIES[cat].label}</span><span className="muted">{total > 0 ? `${pct}%` : "no tasks"}</span></div>
                <div className="xp-track"><div className="xp-fill" style={{ width: `${pct}%`, background: CATEGORIES[cat].color }} /></div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Week Schedule Strip */}
      <div className="card mt-6">
        <div className="flex justify-between items-center mb-3">
          <div>
            <h3 className="card-title" style={{ margin: 0 }}>Weekly Schedule</h3>
            <div className="text-xs muted">Sunday to Saturday · Click any date to view scheduled tasks</div>
          </div>
          <button className="btn-secondary" onClick={handleOpenFullCalendar} style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span>📅</span>
            <span>Full Month</span>
          </button>
        </div>

        <div className="week-strip-container">
          {weekDates.map((d) => (
            <button
              key={d.fullDate}
              className={`week-day-btn ${d.isToday ? "week-day-today" : ""}`}
              onClick={() => handleDayClick(d.fullDate)}
            >
              <span className="week-day-name">{d.dayName}</span>
              <span className="week-day-num">{d.dayNum}</span>
              {d.badge ? (
                <div className="cal-badge-pill" style={{ borderColor: d.badge.catColor, color: d.badge.catColor }}>
                  <span>{d.badge.catIcon}</span>
                  {d.badge.isHighOrUrgent && <span className="cal-badge-urgent-dot" title="High / Urgent Priority" />}
                </div>
              ) : (
                <div style={{ height: 18 }} />
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Month Calendar Bottom Popup Sheet */}
      {calendarOpen && (
        <CalendarBottomSheet
          tasks={tasks}
          onToggle={onToggle}
          onRemove={onRemove}
          onRecategorize={onRecategorize}
          currentMonth={currentMonth}
          setCurrentMonth={setCurrentMonth}
          selectedDate={selectedDate}
          setSelectedDate={setSelectedDate}
          currentNow={currentNow}
          onClose={() => setCalendarOpen(false)}
          onAddTaskRedirect={(targetDate?: string) => {
            const dateToUse = targetDate || selectedDate || todayKey(currentNow);
            if (onInitiateAddFromCalendar) {
              onInitiateAddFromCalendar(dateToUse);
            } else {
              setCalendarOpen(false);
              if (setView) setView("tasks");
              if (setAddingTask) setAddingTask(true);
            }
          }}
        />
      )}
    </div>
  );
}

// ---------- Calendar Bottom Sheet Modal Component ----------
function CalendarBottomSheet({
  tasks,
  onToggle,
  onRemove,
  onRecategorize,
  currentMonth,
  setCurrentMonth,
  selectedDate,
  setSelectedDate,
  currentNow = new Date(),
  onClose,
  onAddTaskRedirect,
}: any) {
  const monthYearStr = currentMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" });

  const prevMonth = () => {
    setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1, 1));
  };
  const nextMonth = () => {
    setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 1));
  };

  // Build calendar matrix (Sunday start)
  const calendarCells = useMemo(() => {
    const year = currentMonth.getFullYear();
    const month = currentMonth.getMonth();

    const firstDayIndex = new Date(year, month, 1).getDay(); // 0 is Sunday
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const cells = [];
    // Previous month padding
    const prevMonthDays = new Date(year, month, 0).getDate();
    for (let i = firstDayIndex - 1; i >= 0; i--) {
      const d = prevMonthDays - i;
      const prevDate = new Date(year, month - 1, d);
      const fullDateStr = todayKey(prevDate);
      cells.push({
        dayNum: d,
        fullDate: fullDateStr,
        isCurrentMonth: false,
        isToday: fullDateStr === todayKey(currentNow),
        badge: getBadgeForDate(tasks, fullDateStr),
      });
    }

    // Current month days
    for (let d = 1; d <= daysInMonth; d++) {
      const curDate = new Date(year, month, d);
      const fullDateStr = todayKey(curDate);
      cells.push({
        dayNum: d,
        fullDate: fullDateStr,
        isCurrentMonth: true,
        isToday: fullDateStr === todayKey(currentNow),
        badge: getBadgeForDate(tasks, fullDateStr),
      });
    }

    // Next month padding to fill row (multiples of 7)
    const remaining = 7 - (cells.length % 7);
    if (remaining < 7) {
      for (let d = 1; d <= remaining; d++) {
        const nextDate = new Date(year, month + 1, d);
        const fullDateStr = todayKey(nextDate);
        cells.push({
          dayNum: d,
          fullDate: fullDateStr,
          isCurrentMonth: false,
          isToday: fullDateStr === todayKey(currentNow),
          badge: getBadgeForDate(tasks, fullDateStr),
        });
      }
    }

    return cells;
  }, [currentMonth, tasks, currentNow]);

  // Tasks for selected date
  const selectedDateTasks = useMemo(() => {
    if (!selectedDate) return [];
    return tasks.filter((t: any) => t.due === selectedDate);
  }, [tasks, selectedDate]);

  const selectedDateFormatted = useMemo(() => {
    if (!selectedDate) return "";
    const [y, m, d] = selectedDate.split("-").map(Number);
    const dateObj = new Date(y, m - 1, d);
    return dateObj.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  }, [selectedDate]);

  return (
    <div className="calendar-backdrop" onClick={onClose}>
      <div className="calendar-sheet" onClick={(e) => e.stopPropagation()}>
        {/* Sheet Top Bar */}
        <div className="calendar-sheet-header">
          <div className="flex items-center gap-2">
            <span style={{ fontSize: 20 }}>📅</span>
            <div>
              <h2 className="font-semibold" style={{ fontSize: 18, margin: 0 }}>Monthly Calendar</h2>
              <div className="text-xs muted">Tasks organized by deadline</div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button
              className="btn-primary"
              onClick={() => onAddTaskRedirect(selectedDate || todayKey(currentNow))}
              style={{ padding: "6px 14px", fontSize: 12 }}
            >
              + Add Task {selectedDate ? `for ${selectedDate}` : ""}
            </button>
            <button className="calendar-close-btn" onClick={onClose} aria-label="Close calendar">
              ✕
            </button>
          </div>
        </div>

        <div className="calendar-sheet-body">
          {/* Calendar Month Navigation */}
          <div className="calendar-month-nav">
            <button className="btn-secondary" onClick={prevMonth} style={{ padding: "4px 10px", fontSize: 12 }}>
              ‹ Prev
            </button>
            <span className="font-semibold" style={{ fontSize: 15 }}>{monthYearStr}</span>
            <button className="btn-secondary" onClick={nextMonth} style={{ padding: "4px 10px", fontSize: 12 }}>
              Next ›
            </button>
          </div>

          {/* Calendar Day Header */}
          <div className="calendar-grid-header">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
              <div key={day} className="calendar-header-cell">{day}</div>
            ))}
          </div>

          {/* Calendar Day Grid */}
          <div className="calendar-grid">
            {calendarCells.map((cell) => {
              const isSelected = selectedDate === cell.fullDate;
              return (
                <button
                  key={cell.fullDate}
                  className={`calendar-cell ${!cell.isCurrentMonth ? "calendar-cell-other" : ""} ${cell.isToday ? "calendar-cell-today" : ""} ${isSelected ? "calendar-cell-selected" : ""}`}
                  onClick={() => setSelectedDate(cell.fullDate)}
                >
                  <span className="calendar-cell-num">{cell.dayNum}</span>
                  {cell.badge && (
                    <div className="cal-badge-pill" style={{ borderColor: cell.badge.catColor, color: cell.badge.catColor }}>
                      <span>{cell.badge.catIcon}</span>
                      {cell.badge.isHighOrUrgent && <span className="cal-badge-urgent-dot" title="High / Urgent Priority" />}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {/* Expandable Task Panel (Visible when a date is selected) */}
          {selectedDate && (
            <div className="calendar-expandable-panel">
              <div className="flex justify-between items-center mb-3">
                <div className="flex items-center gap-2">
                  <span className="font-semibold" style={{ fontSize: 14 }}>
                    Tasks for {selectedDateFormatted}
                  </span>
                  <span className="text-xs muted">({selectedDateTasks.length} {selectedDateTasks.length === 1 ? "task" : "tasks"})</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    className="btn-primary"
                    onClick={() => onAddTaskRedirect(selectedDate)}
                    style={{ padding: "4px 10px", fontSize: 11 }}
                  >
                    + Add Task on this Date
                  </button>
                  <button className="btn-secondary" onClick={() => setSelectedDate(null)} style={{ padding: "4px 10px", fontSize: 11 }}>
                    ‹ Back to Calendar
                  </button>
                </div>
              </div>

              {selectedDateTasks.length === 0 ? (
                <div className="empty" style={{ padding: "12px", fontSize: 12 }}>
                  No tasks scheduled on this date.
                </div>
              ) : (
                <div className="space-y-2">
                  {selectedDateTasks.map((task: any) => {
                    const c = CATEGORIES[task.category] || CATEGORIES.growth;
                    const p = PRIORITY_META[task.priority] || PRIORITY_META.medium;
                    return (
                      <div key={task.id} className="calendar-task-item" style={{ opacity: task.completed ? 0.6 : 1 }}>
                        <button
                          className="seal-mini"
                          onClick={() => onToggle(task.id)}
                          style={{ background: task.completed ? "var(--moss)" : "var(--bg)", color: task.completed ? "#fff" : "var(--gold)" }}
                        >
                          {task.completed ? "✓" : p.glyph}
                        </button>
                        <div className="flex-1" style={{ textDecoration: task.completed ? "line-through" : "none" }}>
                          <div className="text-sm font-semibold">{task.title}</div>
                          <div className="text-[11px] muted flex items-center gap-2 mt-0.5">
                            <span>{c.icon} {c.label}</span>
                            <span>·</span>
                            <span>{p.label}</span>
                            <span>·</span>
                            <span>{DIFFICULTY[task.difficulty || "medium"].xp} XP</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------- Tasks views ----------
function TasksView({ tasks, onToggle, onRemove, onRecategorize, addingTask, setAddingTask, addTask, title, defaultDue }: any) {
  return (
    <div>
      <div className="section-header">
        <h1 className="page-title" style={{ marginBottom: 0 }}>{title}</h1>
        <button className="btn-primary" onClick={() => setAddingTask(!addingTask)}>
          {addingTask ? "Cancel" : "+ New Task"}
        </button>
      </div>
      {addingTask && (
        <TaskForm
          defaultDue={defaultDue}
          onSubmit={(t: any) => {
            addTask(t);
          }}
        />
      )}
      <div className="task-grid mt-4">
        {tasks.length === 0 && <div className="empty col-span-full">Nothing here yet.</div>}
        {tasks.map((t: any) => (
          <TaskCard key={t.id} task={t} onToggle={() => onToggle(t.id)} onRemove={() => onRemove(t.id)} onRecategorize={(cat: string) => onRecategorize(t.id, cat)} />
        ))}
      </div>
    </div>
  );
}

function LifeCategoryView({ catKey, tasks, onToggle, onRemove }) {
  const c = CATEGORIES[catKey];
  const catTasks = tasks.filter((t) => t.category === catKey);
  const done = catTasks.filter((t) => t.completed).length;
  const pct = catTasks.length > 0 ? Math.round((done / catTasks.length) * 100) : 0;
  return (
    <div>
      <h1 className="page-title">{c.icon} {c.label}</h1>
      <div className="card mb-4"><div className="flex justify-between text-xs mb-1"><span>Progress</span><span className="muted">{pct}%</span></div><div className="xp-track"><div className="xp-fill" style={{ width: `${pct}%`, background: c.color }} /></div></div>
      <div className="task-grid">
        {catTasks.length === 0 && <div className="empty col-span-full">No tasks in this category yet.</div>}
        {catTasks.map((t) => <TaskCard key={t.id} task={t} onToggle={() => onToggle(t.id)} onRemove={() => onRemove(t.id)} onRecategorize={() => {}} />)}
      </div>
    </div>
  );
}

function GamificationView({ avatar, state }) {
  const xpNeeded = XP_FOR_LEVEL(avatar.level);
  const pct = Math.min(100, Math.round((avatar.xp / xpNeeded) * 100));
  const totalXp = state.log.reduce((a, b) => a + b.xp, 0);
  return (
    <div>
      <h1 className="page-title">Gamification</h1>
      <div className="dash-grid">
        <div className="card"><div className="text-xs muted">Level</div><div className="font-display" style={{ fontSize: 26 }}>{avatar.level}</div></div>
        <div className="card"><div className="text-xs muted">Total XP</div><div className="font-display" style={{ fontSize: 26 }}>{totalXp}</div></div>
        <div className="card"><div className="text-xs muted">Current Streak</div><div className="font-display" style={{ fontSize: 26 }}>{avatar.streakCurrent}d</div></div>
        <div className="card"><div className="text-xs muted">Best Streak</div><div className="font-display" style={{ fontSize: 26 }}>{avatar.streakBest}d</div></div>
      </div>
      <div className="card mt-4"><div className="text-xs muted mb-1">Level Progress</div><div className="xp-track"><div className="xp-fill" style={{ width: `${pct}%` }} /></div><div className="text-[10px] muted mt-1">{avatar.xp} / {xpNeeded} XP to next level</div></div>
      <div className="card mt-4"><h3 className="card-title mb-2">XP by Difficulty</h3><div className="text-xs space-y-1"><div>Easy task → +{DIFFICULTY.easy.xp} XP</div><div>Medium task → +{DIFFICULTY.medium.xp} XP</div><div>Hard task → +{DIFFICULTY.hard.xp} XP</div></div></div>
    </div>
  );
}

function AIInfoView() {
  return (
    <div>
      <h1 className="page-title">AI Assistant</h1>
      <div className="card mb-4"><h3 className="card-title mb-2">AI Task Organizer</h3><p className="text-sm">Every task is automatically sorted into Growth, Well-being, Relationships, or Adventure based on its title. Change it anytime by clicking the category badge on a task.</p></div>
      <div className="card mb-4"><h3 className="card-title mb-2">Priority Suggestions</h3><p className="text-sm">Tasks are scored by urgency, due date, and keywords to suggest High, Medium, or Low priority — shown in Today's Focus on your dashboard.</p></div>
      <div className="card"><h3 className="card-title mb-2">Chat Assistant</h3><p className="text-sm">The floating 💬 button opens a chat that can build a study plan, tell you what's overdue, and suggest what to focus on next. It currently runs on local logic — ready to be swapped for a real AI API.</p></div>
    </div>
  );
}

function ProfileView({ session, avatar, tasks, theme, setTheme, remindersOn, setRemindersOn, reminderFrequency, setReminderFrequency, quietStart, setQuietStart, quietEnd, setQuietEnd, onLogout }) {
  const initial = session.name.trim().charAt(0).toUpperCase() || "?";
  const color = avatarColorFor(session.name || session.email);
  return (
    <div>
      <h1 className="page-title">Profile & Settings</h1>
      <div className="card mb-4">
        <div className="flex items-center gap-2" style={{ marginBottom: 12 }}>
          <div className="profile-badge-lg" style={{ background: color }}>{initial}</div>
          <div><div className="font-display" style={{ fontSize: 18 }}>{session.name}</div><div className="text-xs muted">{session.email}</div></div>
        </div>
        <div className="text-xs muted">Level {avatar.level} · {tasks.length} total tasks · {avatar.streakCurrent}-day streak</div>
      </div>
      <div className="card mb-4">
        <h3 className="card-title mb-3">Preferences</h3>
        <div className="flex items-center justify-between mb-3">
          <span className="text-sm">Theme</span>
          <button className="btn-secondary" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>{theme === "dark" ? "🌙 Dark" : "☀️ Light"}</button>
        </div>
        <div className="flex items-center justify-between mb-3">
          <span className="text-sm">Smart Reminders</span>
          <button className="btn-secondary" onClick={() => setRemindersOn(!remindersOn)}>{remindersOn ? "On" : "Off"}</button>
        </div>
        {remindersOn && (
          <>
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm">Reminder Frequency</span>
              <select className="input" style={{ width: "auto" }} value={reminderFrequency} onChange={(e) => setReminderFrequency(e.target.value)}>
                <option value="all">All due/overdue tasks</option>
                <option value="high-only">High priority only</option>
              </select>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sm">Quiet Hours</span>
              <div className="flex items-center gap-2">
                <input type="time" className="input" style={{ width: 100 }} value={quietStart} onChange={(e) => setQuietStart(e.target.value)} />
                <span className="text-xs muted">to</span>
                <input type="time" className="input" style={{ width: 100 }} value={quietEnd} onChange={(e) => setQuietEnd(e.target.value)} />
              </div>
            </div>
          </>
        )}
      </div>
      <button className="btn-danger" onClick={onLogout}>Log Out</button>
    </div>
  );
}

// ---------- Task card & form ----------
function TaskCard({ task, onToggle, onRemove, onRecategorize }: any) {
  const [editingCat, setEditingCat] = useState(false);
  const c = CATEGORIES[task.category];
  const p = PRIORITY_META[task.priority];
  const overdue = !task.completed && task.due && daysUntil(task.due) < 0;
  return (
    <div className="card task-card" style={{ opacity: task.completed ? 0.6 : 1 }}>
      <div className="flex items-start justify-between mb-2">
        <button className="seal" onClick={onToggle}>{task.completed ? "✓" : "◇"}</button>
        <button className="btn-remove" onClick={onRemove}>×</button>
      </div>
      <div className="text-sm font-semibold mb-2" style={{ textDecoration: task.completed ? "line-through" : "none" }}>{task.title}</div>
      <div className="flex items-center gap-2 flex-wrap text-[11px]">
        <span className="badge" style={{ borderColor: c.color, color: c.color }} onClick={() => setEditingCat(!editingCat)}>{c.icon} {c.label} ✎</span>
        <span className="badge">{p.glyph} {p.label}</span>
        {task.due && <span className={overdue ? "badge badge-danger" : "badge"}>{overdue ? "Overdue" : `Due ${task.due}`}</span>}
      </div>
      {editingCat && (
        <div className="cat-picker mt-2">
          {Object.entries(CATEGORIES).map(([key, cc]) => <button key={key} className="cat-option" onClick={() => { onRecategorize(key); setEditingCat(false); }}>{cc.icon} {cc.label}</button>)}
        </div>
      )}
    </div>
  );
}

function TaskForm({ onSubmit, defaultDue }: any) {
  const [title, setTitle] = useState("");
  const [difficulty, setDifficulty] = useState("medium");
  const [due, setDue] = useState(() => defaultDue || todayKey());
  const [category, setCategory] = useState("");
  const [priority, setPriority] = useState("");

  useEffect(() => {
    if (defaultDue) {
      setDue(defaultDue);
    }
  }, [defaultDue]);

  const suggestedCat = title.trim() ? aiCategorizeTask(title) : null;
  const suggestedPriority = title.trim() ? aiSuggestPriority({ title, due, category: category || suggestedCat }) : null;
  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); if (!title.trim()) return; onSubmit({ title: title.trim(), difficulty, due, category: category || undefined, priority: priority || undefined }); }}>
      <input className="input" placeholder="What do you need to do?" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
      {title.trim() && <div className="ai-hint mt-2">🤖 AI suggests: {CATEGORIES[suggestedCat].icon} {CATEGORIES[suggestedCat].label} · {PRIORITY_META[suggestedPriority].glyph} {PRIORITY_META[suggestedPriority].label}</div>}
      <div className="flex gap-2 mt-3 flex-wrap">
        <select className="input" value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>{Object.entries(DIFFICULTY).map(([k, v]) => <option key={k} value={k}>{v.label} ({v.xp} XP)</option>)}</select>
        <input type="date" className="input" value={due} onChange={(e) => setDue(e.target.value)} />
        <select className="input" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">Auto category (AI)</option>{Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v.icon} {v.label}</option>)}</select>
        <select className="input" value={priority} onChange={(e) => setPriority(e.target.value)}><option value="">Auto priority (AI)</option>{Object.entries(PRIORITY_META).map(([k, v]) => <option key={k} value={k}>{v.glyph} {v.label}</option>)}</select>
      </div>
      <button className="btn-primary mt-3" type="submit">Add Task</button>
    </form>
  );
}

// ---------- Floating AI chatbot ----------
function AIAssistant({ show, onToggle, messages, onSend, input, setInput, loading }) {
  const endRef = useRef(null);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages, loading]);
  const suggestions = ["Build me a study plan", "What should I prioritize?", "Am I behind on anything?", "I'm feeling stuck 😩"];
  return (
    <>
      <button className="ai-float-button" onClick={onToggle} title="AI Assistant">{show ? "×" : "💬"}</button>
      {show && (
        <div className="ai-panel">
          <div className="ai-header"><div><div className="ai-title">Quest Guide</div><div className="ai-subtitle">AI Assistant (local demo)</div></div><button className="ai-close" onClick={onToggle}>×</button></div>
          <div className="ai-messages">
            {messages.length === 0 ? (
              <div className="ai-welcome">
                <div style={{ fontSize: 28 }} className="mb-2">🤖</div>
                <div className="font-display" style={{ fontSize: 16 }}>Hi there!</div>
                <div className="text-xs muted mb-3">Ask me to plan your day or tell you what to focus on.</div>
                <div className="space-y-2">{suggestions.map((s, i) => <button key={i} className="ai-suggestion" onClick={() => onSend(s)}>{s}</button>)}</div>
              </div>
            ) : (
              <>
                {messages.map((m, i) => (
                  <div key={i} className="ai-message" data-role={m.role}>
                    <div className="ai-message-avatar">{m.role === "user" ? "🧑" : "🤖"}</div>
                    <div className="ai-message-content" style={{ whiteSpace: "pre-line" }}>{m.content}</div>
                  </div>
                ))}
                {loading && <div className="ai-message" data-role="assistant"><div className="ai-message-avatar">🤖</div><div className="ai-message-content"><span className="ai-typing">Thinking…</span></div></div>}
                <div ref={endRef} />
              </>
            )}
          </div>
          <div className="ai-input-area">
            <input className="ai-input" placeholder="Ask me anything…" value={input} onChange={(e) => setInput(e.target.value)} onKeyPress={(e) => { if (e.key === "Enter" && !loading) onSend(input); }} disabled={loading} />
            <button className="ai-send" onClick={() => onSend(input)} disabled={loading || !input.trim()}>{loading ? "…" : "→"}</button>
          </div>
        </div>
      )}
    </>
  );
}

// =====================================================================
// STYLES
// =====================================================================
function Style() {
  return (
    <style>{`
      .theme-light { --bg:#EDE6D3; --bg-alt:#F5F0E1; --ink:#1F2A1E; --muted:#7A7264; --border:#D9CDA9; --gold:#A8791F; --moss:#3F6B4F; --blood:#8C3B2E; --font-body: system-ui, sans-serif; }
      .theme-dark { --bg:#171916; --bg-alt:#21241F; --ink:#ECE7D8; --muted:#9A9585; --border:#363B31; --gold:#D9A94A; --moss:#6FBE94; --blood:#E07A63; --font-body: system-ui, sans-serif; }
      * { box-sizing: border-box; }
      body { margin: 0; }
      .font-display { font-family: Georgia, serif; font-weight: 600; }
      .muted { color: var(--muted); }
      .text-xs { font-size: 12px; } .text-sm { font-size: 13px; }
      .mb-1{margin-bottom:4px;} .mb-2{margin-bottom:8px;} .mb-3{margin-bottom:12px;} .mb-4{margin-bottom:16px;}
      .mt-1{margin-top:4px;} .mt-2{margin-top:8px;} .mt-3{margin-top:12px;} .mt-4{margin-top:16px;} .mt-6{margin-top:24px;}
      .flex{display:flex;} .flex-1{flex:1;} .items-center{align-items:center;} .items-start{align-items:flex-start;}
      .justify-between{justify-content:space-between;} .flex-wrap{flex-wrap:wrap;} .gap-2{gap:8px;}
      .space-y-2>*+*{margin-top:8px;} .space-y-3>*+*{margin-top:12px;} .space-y-1>*+*{margin-top:4px;}
      .col-span-full{grid-column:1/-1;}

      /* Transitions everywhere for polish */
      button, input, select, .card, .task-card { transition: all .18s ease; }
      button:active { transform: scale(0.97); }
      button:focus-visible, input:focus-visible, select:focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }

      /* Topbar */
      .topbar { display:flex; justify-content:space-between; align-items:center; padding:12px 20px; background:var(--bg-alt); border-bottom:2px solid var(--border); position:sticky; top:0; z-index:30; color:var(--ink); }
      .topbar-left{display:flex;align-items:center;} .topbar-right{display:flex;align-items:center;gap:12px;}
      .hamburger{display:none;background:none;border:none;font-size:20px;cursor:pointer;color:var(--ink);margin-right:8px;border-radius:6px;padding:4px 8px;}
      .hamburger:hover{background:var(--bg);}
      @media (max-width:900px){.hamburger{display:inline-block;}}
      .theme-toggle{width:36px;height:36px;border-radius:50%;border:2px solid var(--border);background:var(--bg);cursor:pointer;font-size:15px;}
      .theme-toggle:hover{border-color:var(--gold);transform:rotate(20deg);}

      /* Profile */
      .profile-wrap{position:relative;}
      .profile-badge{width:36px;height:36px;border-radius:50%;border:none;color:#fff;font-weight:700;cursor:pointer;font-size:14px;}
      .profile-badge:hover{filter:brightness(1.1);}
      .profile-badge-lg{width:56px;height:56px;border-radius:50%;color:#fff;font-weight:700;font-size:22px;display:flex;align-items:center;justify-content:center;}
      .profile-dropdown{position:absolute;top:44px;right:0;background:var(--bg-alt);border:2px solid var(--border);border-radius:10px;padding:10px;min-width:200px;box-shadow:0 8px 24px rgba(0,0,0,0.15);z-index:60;animation:fadeIn .15s ease;}
      .profile-dropdown-name{font-weight:700;font-size:13px;}
      .profile-dropdown-email{font-size:11px;color:var(--muted);margin-bottom:8px;}
      .profile-dropdown-item{display:block;width:100%;text-align:left;background:none;border:none;padding:8px;border-radius:6px;font-size:13px;cursor:pointer;color:var(--ink);}
      .profile-dropdown-item:hover{background:var(--bg);}
      .profile-dropdown-logout{color:var(--blood);}

      /* Shell */
      .app-shell{display:flex;max-width:1400px;margin:0 auto;}
      .sidenav{width:240px;flex-shrink:0;padding:16px;border-right:2px solid var(--border);min-height:calc(100vh - 60px);}
      @media (max-width:900px){.sidenav{position:fixed;top:60px;left:-260px;bottom:0;background:var(--bg-alt);z-index:40;transition:left .25s ease;overflow-y:auto;} .sidenav-open{left:0;}}
      .nav-section{margin-bottom:8px;}
      .nav-section-header{width:100%;display:flex;justify-content:space-between;align-items:center;background:none;border:none;padding:8px 4px;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:var(--muted);cursor:pointer;}
      .nav-caret{transition:transform .2s ease;}
      .nav-section-body{display:flex;flex-direction:column;gap:2px;padding-left:4px;}
      .nav-item{text-align:left;background:none;border:none;padding:8px 10px;border-radius:6px;font-size:13px;color:var(--ink);cursor:pointer;}
      .nav-item:hover{background:var(--bg-alt);}
      .nav-item[data-active="true"]{background:var(--ink);color:var(--bg);}
      .main-area{flex:1;padding:24px;color:var(--ink);min-width:0;}

      .reminder-banner{display:flex;justify-content:space-between;align-items:center;background:rgba(168,121,31,0.12);border:1px solid var(--gold);border-radius:8px;padding:10px 16px;margin-bottom:20px;font-size:13px;}
      .reminder-dismiss{background:none;border:none;font-size:16px;cursor:pointer;color:var(--muted);}

      .page-title{font-size:24px;font-weight:600;margin-bottom:16px;}
      .section-header{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;}
      .dash-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:16px;}
      .grid-2{display:grid;grid-template-columns:1fr 1fr;gap:16px;}
      @media (max-width:700px){.grid-2{grid-template-columns:1fr;}}
      .task-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:12px;}

      .card{background:var(--bg-alt);border:2px solid var(--border);border-radius:12px;padding:16px;}
      .task-card:hover{box-shadow:0 4px 14px rgba(0,0,0,0.08);transform:translateY(-2px);}
      .card-title{font-size:15px;font-weight:600;}
      .empty{padding:16px;text-align:center;font-size:13px;color:var(--muted);border:2px dashed var(--border);border-radius:8px;}

      .btn-primary,.btn-secondary,.btn-danger{padding:8px 16px;border-radius:8px;cursor:pointer;font-weight:600;font-size:13px;border:none;}
      .btn-primary{background:linear-gradient(135deg,var(--gold),#c9901f);color:#fff;}
      .btn-primary:hover{transform:translateY(-2px);box-shadow:0 4px 12px rgba(168,121,31,0.3);}
      .btn-secondary{background:var(--bg);border:2px solid var(--border);color:var(--ink);}
      .btn-secondary:hover{border-color:var(--gold);}
      .btn-danger{background:var(--blood);color:#fff;}
      .btn-danger:hover{filter:brightness(1.08);}
      .btn-block{width:100%;}
      .btn-remove{background:none;border:none;color:var(--muted);cursor:pointer;font-size:16px;}
      .btn-remove:hover{color:var(--blood);}
      .input{padding:8px 10px;border:2px solid var(--border);border-radius:6px;background:var(--bg);color:var(--ink);font-size:13px;font-family:var(--font-body);width:100%;}
      .input:focus{outline:none;border-color:var(--gold);}
      .seal,.seal-mini{border-radius:50%;border:2px solid var(--gold);background:var(--bg);color:var(--gold);cursor:pointer;display:flex;align-items:center;justify-content:center;flex-shrink:0;}
      .seal{width:30px;height:30px;font-size:14px;} .seal:hover{transform:scale(1.1);}
      .seal-mini{width:26px;height:26px;font-size:12px;} .seal-mini:hover{transform:scale(1.1);}
      .focus-row{display:flex;align-items:center;gap:10px;}
      .xp-track{height:8px;border-radius:6px;background:var(--border);overflow:hidden;}
      .xp-fill{height:100%;background:linear-gradient(90deg,var(--moss),var(--gold));transition:width .4s ease;}
      .badge{border:1px solid var(--border);border-radius:6px;padding:2px 8px;cursor:default;display:inline-flex;align-items:center;gap:4px;}
      .badge-danger{border-color:var(--blood);color:var(--blood);}
      .ai-hint{font-size:11px;color:var(--moss);background:rgba(63,107,79,0.08);padding:6px 10px;border-radius:6px;}
      .cat-picker{display:flex;flex-wrap:wrap;gap:6px;}
      .cat-option{border:1px solid var(--border);background:var(--bg);border-radius:6px;padding:4px 8px;font-size:11px;cursor:pointer;color:var(--ink);}
      .cat-option:hover{border-color:var(--gold);}

      /* Weekly Strip & Calendar */
      .live-clock-badge{display:flex;align-items:center;gap:6px;padding:5px 12px;background:var(--bg-alt);border:1.5px solid var(--border);border-radius:20px;font-size:12px;font-weight:600;color:var(--ink);}
      .cal-badge-pill{display:inline-flex;align-items:center;gap:3px;margin-top:4px;padding:1px 6px;border-radius:10px;border:1.5px solid currentColor;font-size:10px;line-height:1.2;position:relative;}
      .cal-badge-urgent-dot{width:5px;height:5px;border-radius:50%;background:var(--blood);display:inline-block;}

      .week-strip-container{display:grid;grid-template-columns:repeat(7,1fr);gap:8px;}
      @media (max-width:600px){.week-strip-container{gap:4px;}}
      .week-day-btn{display:flex;flex-direction:column;align-items:center;justify-content:center;padding:10px 4px;border-radius:10px;border:2px solid var(--border);background:var(--bg);color:var(--ink);cursor:pointer;transition:all .15s ease;min-height:74px;}
      .week-day-btn:hover{border-color:var(--gold);transform:translateY(-2px);box-shadow:0 3px 10px rgba(0,0,0,0.06);}
      .week-day-today{border-color:var(--gold);background:rgba(168,121,31,0.08);}
      .week-day-name{font-size:11px;font-weight:600;color:var(--muted);text-transform:uppercase;margin-bottom:2px;}
      .week-day-num{font-size:15px;font-weight:700;}

      .calendar-backdrop{position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.5);z-index:60;display:flex;align-items:flex-end;justify-content:center;animation:fadeIn .2s ease;}
      .calendar-sheet{width:100%;max-width:680px;max-height:85vh;background:var(--bg-alt);border:2px solid var(--border);border-bottom:none;border-radius:20px 20px 0 0;box-shadow:0 -8px 32px rgba(0,0,0,0.25);display:flex;flex-direction:column;animation:slideUp .25s ease-out;overflow:hidden;}
      @keyframes slideUp{from{transform:translateY(100%);}to{transform:translateY(0);}}
      .calendar-sheet-header{padding:16px 20px;border-bottom:2px solid var(--border);display:flex;justify-content:space-between;align-items:center;background:var(--bg-alt);}
      .calendar-close-btn{background:none;border:none;color:var(--muted);font-size:18px;cursor:pointer;padding:4px 8px;border-radius:6px;}
      .calendar-close-btn:hover{color:var(--ink);background:var(--bg);}
      .calendar-sheet-body{padding:20px;overflow-y:auto;flex:1;}
      .calendar-month-nav{display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;}
      .calendar-grid-header{display:grid;grid-template-columns:repeat(7,1fr);text-align:center;font-size:11px;font-weight:700;color:var(--muted);text-transform:uppercase;margin-bottom:8px;}
      .calendar-header-cell{padding:4px;}
      .calendar-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:6px;}
      .calendar-cell{aspect-ratio:1;display:flex;flex-direction:column;align-items:center;justify-content:center;background:var(--bg);border:1.5px solid var(--border);border-radius:8px;font-size:13px;font-weight:600;color:var(--ink);cursor:pointer;transition:all .15s ease;padding:2px;}
      .calendar-cell:hover{border-color:var(--gold);transform:scale(1.05);}
      .calendar-cell-other{opacity:0.35;}
      .calendar-cell-today{border-color:var(--gold);background:rgba(168,121,31,0.12);}
      .calendar-cell-selected{border-color:var(--moss);background:var(--moss);color:#fff;}
      .calendar-cell-selected .calendar-cell-num{color:#fff;}
      .calendar-cell-selected .cal-badge-pill{border-color:#fff !important;color:#fff !important;}
      .calendar-expandable-panel{margin-top:20px;padding:16px;background:var(--bg);border:2px solid var(--border);border-radius:12px;animation:fadeIn .2s ease;}
      .calendar-task-item{display:flex;align-items:center;gap:12px;padding:10px;background:var(--bg-alt);border:1px solid var(--border);border-radius:8px;}

      .level-up-banner{position:fixed;top:20px;left:50%;transform:translateX(-50%);background:var(--ink);color:var(--bg);padding:12px 24px;border-radius:999px;z-index:100;box-shadow:0 8px 32px rgba(0,0,0,0.3);animation:popIn .5s ease;}
      @keyframes popIn{from{transform:translateX(-50%) scale(.7);opacity:0;}to{transform:translateX(-50%) scale(1);opacity:1;}}
      .completion-pulse{position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);width:70px;height:70px;border-radius:50%;border:3px solid var(--moss);z-index:90;pointer-events:none;animation:pulseOut .55s ease-out;}
      @keyframes pulseOut{0%{width:70px;height:70px;opacity:1;}100%{width:180px;height:180px;opacity:0;}}
      .xp-floater{position:fixed;top:45%;left:50%;transform:translate(-50%,-50%);font-size:24px;font-weight:700;color:var(--moss);z-index:90;font-family:Georgia,serif;pointer-events:none;animation:floatUp 1.3s ease-out;}
      @keyframes floatUp{0%{transform:translate(-50%,-50%) scale(1);opacity:1;}100%{transform:translate(-50%,-170px) scale(1.15);opacity:0;}}
      @keyframes fadeIn{from{opacity:0;transform:translateY(6px);}to{opacity:1;transform:translateY(0);}}

      /* Auth */
      .auth-card{background:var(--bg-alt);border:2px solid var(--border);border-radius:16px;padding:32px;width:340px;box-shadow:0 8px 32px rgba(0,0,0,0.1);}
      .auth-brand{display:flex;align-items:center;justify-content:center;margin-bottom:4px;color:var(--ink);}
      .auth-error{background:rgba(140,59,46,0.1);border:1px solid var(--blood);color:var(--blood);padding:8px 12px;border-radius:6px;font-size:12px;margin-bottom:12px;}
      .auth-switch{display:block;width:100%;text-align:center;background:none;border:none;color:var(--moss);font-size:12px;cursor:pointer;margin-top:12px;}
      .theme-toggle-inline{display:block;width:100%;text-align:center;background:none;border:none;color:var(--muted);font-size:12px;cursor:pointer;margin-top:16px;}
      .spinner{display:inline-block;width:14px;height:14px;border:2px solid rgba(255,255,255,0.4);border-top-color:#fff;border-radius:50%;animation:spin .6s linear infinite;}
      @keyframes spin{to{transform:rotate(360deg);}}

      /* AI Assistant */
      .ai-float-button{position:fixed;bottom:24px;right:24px;width:56px;height:56px;border-radius:50%;background:linear-gradient(135deg,var(--moss),var(--gold));border:none;color:#fff;font-size:22px;cursor:pointer;box-shadow:0 4px 16px rgba(0,0,0,0.25);z-index:40;}
      .ai-float-button:hover{transform:scale(1.08);}
      .ai-panel{position:fixed;bottom:92px;right:24px;width:340px;height:460px;background:var(--bg-alt);border:2px solid var(--border);border-radius:16px;display:flex;flex-direction:column;box-shadow:0 8px 32px rgba(0,0,0,0.2);z-index:40;animation:fadeIn .2s ease;}
      .ai-header{padding:14px;background:linear-gradient(135deg,var(--moss),var(--gold));color:#fff;border-radius:14px 14px 0 0;display:flex;justify-content:space-between;align-items:center;}
      .ai-title{font-size:15px;font-weight:700;} .ai-subtitle{font-size:11px;opacity:.9;}
      .ai-close{background:none;border:none;color:#fff;font-size:18px;cursor:pointer;}
      .ai-messages{flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;}
      .ai-welcome{display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;height:100%;}
      .ai-message{display:flex;gap:10px;margin-bottom:10px;animation:fadeIn .15s ease;}
      .ai-message[data-role="user"]{flex-direction:row-reverse;}
      .ai-message-avatar{font-size:16px;flex-shrink:0;}
      .ai-message-content{background:var(--bg);border:1px solid var(--border);border-radius:8px;padding:8px 10px;font-size:12px;line-height:1.4;max-width:220px;color:var(--ink);}
      .ai-message[data-role="user"] .ai-message-content{background:var(--moss);color:#fff;border-color:var(--moss);}
      .ai-typing{opacity:.7;font-style:italic;}
      .ai-suggestion{display:block;width:100%;padding:7px 10px;text-align:left;background:var(--bg);border:1px solid var(--border);border-radius:6px;font-size:11px;color:var(--ink);cursor:pointer;}
      .ai-suggestion:hover{border-color:var(--gold);}
      .ai-input-area{display:flex;gap:8px;padding:10px;border-top:1px solid var(--border);}
      .ai-input{flex:1;padding:7px 10px;border:1px solid var(--border);border-radius:6px;font-size:12px;background:var(--bg);color:var(--ink);}
      .ai-input:focus{outline:none;border-color:var(--moss);}
      .ai-send{width:32px;height:32px;border-radius:6px;background:var(--moss);border:none;color:#fff;cursor:pointer;font-weight:700;}
      .ai-send:disabled{opacity:.5;cursor:not-allowed;}

      @media (max-width:640px){ .ai-panel{width:calc(100% - 32px);right:16px;} }
    `}</style>
  );
}
