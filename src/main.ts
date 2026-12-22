import "./style.css";
import {
  getSession,
  loadLocal,
  onAuthChange,
  pullRemote,
  pushRemote,
  saveLocal,
  sendMagicLink,
  signOut,
  supabase,
  type Progress,
} from "./sync";
import type { Session } from "@supabase/supabase-js";

type VocabCard = {
  id: number;
  kanji: string;
  reading: string;
  en: string;
  th: string;
  example_kanji: string;
  example_kana: string;
  example_en: string;
  example_th: string;
};

type GrammarCard = {
  id: number;
  grammar: string;
  meaning_en: string;
  meaning_th: string;
  structure: string;
  example_kanji: string;
  example_kana: string;
  example_en: string;
  example_th: string;
};

type PracticeMode =
  | "kanji-to-meaning-reading"
  | "reading-to-kanji-meaning"
  | "mixed";

type Category = "vocab" | "grammar";
type QuizMode = "jp-to-meaning" | "meaning-to-jp" | "reading-to-jp";
type ExerciseMode = QuizMode | "mixed";

let category: Category = "vocab";
let quizMode: QuizMode = "jp-to-meaning";
let isChoiceMode = false;
let practiceMode: PracticeMode = "kanji-to-meaning-reading";

let originalVocabDeck: VocabCard[] = [];
let originalGrammarDeck: GrammarCard[] = [];

let vocabDecks: Record<QuizMode, VocabCard[]> = {
  "jp-to-meaning": [],
  "meaning-to-jp": [],
  "reading-to-jp": [],
};

let grammarDecks: Record<QuizMode, GrammarCard[]> = {
  "jp-to-meaning": [],
  "meaning-to-jp": [],
  "reading-to-jp": [],
};

let guessedVocabByMode: Record<QuizMode, VocabCard[]> = {
  "jp-to-meaning": [],
  "meaning-to-jp": [],
  "reading-to-jp": [],
};

let guessedGrammarByMode: Record<QuizMode, GrammarCard[]> = {
  "jp-to-meaning": [],
  "meaning-to-jp": [],
  "reading-to-jp": [],
};

let choiceQuizDeck: VocabCard[] = [];
let guessedChoiceQuizCards: VocabCard[] = [];

let current: VocabCard | GrammarCard | null = null;

const question = document.getElementById("question")!;
const answer = document.getElementById("answer")!;
const guessedCount = document.getElementById("guessedCount")!;
const guessedList = document.getElementById("guessedList")!;
const remainCount = document.getElementById("remainCount")!;

const historyToggleBtn = document.getElementById("historyToggleBtn") as HTMLButtonElement;
const historyPanel = document.getElementById("historyPanel")!;
const flashcard = document.getElementById("flashcard")!;

const showBtn = document.getElementById("showBtn") as HTMLButtonElement;
const nextBtn = document.getElementById("nextBtn") as HTMLButtonElement;
const skipBtn = document.getElementById("skipBtn") as HTMLButtonElement;
const restartBtn = document.getElementById("restartBtn") as HTMLButtonElement;

const backFlashcardBtn = document.getElementById("backFlashcardBtn") as HTMLButtonElement;
const quizNextBtn = document.getElementById("quizNextBtn") as HTMLButtonElement;
const quizRestartBtn = document.getElementById("quizRestartBtn") as HTMLButtonElement;
const quizAnswerBtn = document.getElementById("quizAnswerBtn") as HTMLButtonElement;
const quizHistoryToggleBtn = document.getElementById("quizHistoryToggleBtn") as HTMLButtonElement;

const flashcardControls = document.getElementById("flashcardControls")!;
const quizControls = document.getElementById("quizControls")!;
const exerciseControls = document.getElementById("exerciseControls")!;
const flashcardTabBtn = document.getElementById("flashcardTabBtn") as HTMLButtonElement;
const quizTabBtn = document.getElementById("quizTabBtn") as HTMLButtonElement;

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);
}

let progress: Progress = loadLocal();
let session: Session | null = null;
let dataReady = false;
let pushTimer: number | undefined;

const MODES: QuizMode[] = ["jp-to-meaning", "meaning-to-jp", "reading-to-jp"];

function setSyncStatus(text: string) {
  document.getElementById("syncStatus")!.textContent = text;
}

function snapshot() {
  const guessed: Record<string, number[]> = {};
  for (const m of MODES) {
    guessed[`vocab:${m}`] = guessedVocabByMode[m].map((c) => c.id);
    guessed[`grammar:${m}`] = guessedGrammarByMode[m].map((c) => c.id);
  }
  guessed.choice = guessedChoiceQuizCards.map((c) => c.id);
  progress.guessed = guessed;
}

function persist() {
  if (!dataReady) return;
  snapshot();
  progress.updatedAt = Date.now();
  saveLocal(progress);
  renderProgressSummary();

  if (!session) return;
  setSyncStatus("กำลังบันทึก...");
  window.clearTimeout(pushTimer);
  pushTimer = window.setTimeout(async () => {
    try {
      await pushRemote(session!.user.id, progress);
      setSyncStatus("✅ sync แล้ว");
    } catch (e) {
      console.error(e);
      setSyncStatus("⚠️ sync ไม่สำเร็จ");
    }
  }, 800);
}

function applyProgress(p: Progress) {
  progress = p;
  for (const m of MODES) {
    const v = new Set(p.guessed[`vocab:${m}`] ?? []);
    guessedVocabByMode[m] = originalVocabDeck.filter((c) => v.has(c.id));
    vocabDecks[m] = originalVocabDeck.filter((c) => !v.has(c.id));

    const g = new Set(p.guessed[`grammar:${m}`] ?? []);
    guessedGrammarByMode[m] = originalGrammarDeck.filter((c) => g.has(c.id));
    grammarDecks[m] = originalGrammarDeck.filter((c) => !g.has(c.id));
  }
  const ch = new Set(p.guessed.choice ?? []);
  guessedChoiceQuizCards = originalVocabDeck.filter((c) => ch.has(c.id));
  choiceQuizDeck = originalVocabDeck.filter((c) => !ch.has(c.id));
}

function renderProgressSummary() {
  const best = (prefix: string, total: number) => {
    const max = Math.max(0, ...MODES.map((m) => (progress.guessed[`${prefix}:${m}`] ?? []).length));
    return `${max}/${total}`;
  };
  const quizVals = Object.values(progress.quiz);
  const c = quizVals.reduce((a, b) => a + b.c, 0);
  const w = quizVals.reduce((a, b) => a + b.w, 0);
  document.getElementById("progressSummary")!.textContent =
    `📈 คำศัพท์ ${best("vocab", originalVocabDeck.length)} · ไวยากรณ์ ${best("grammar", originalGrammarDeck.length)}` +
    (c + w > 0 ? ` · Quiz ถูก ${c} ผิด ${w}` : "");
}

async function syncFromRemote() {
  if (!session || !dataReady) return;
  setSyncStatus("กำลัง sync...");
  try {
    const remote = await pullRemote(session.user.id);
    if (remote && remote.updatedAt > progress.updatedAt) {
      applyProgress(remote);
      saveLocal(progress);
      refreshCurrentView();
    } else {
      await pushRemote(session.user.id, progress);
    }
    renderProgressSummary();
    setSyncStatus("✅ sync แล้ว");
  } catch (e) {
    console.error(e);
    setSyncStatus("⚠️ sync ไม่สำเร็จ");
  }
}

function refreshCurrentView() {
  syncRangeInputs();
  if (isChoiceMode) {
    updateStats();
  } else {
    pick();
  }
}

function updateAuthUI() {
  document.getElementById("authOut")!.classList.toggle("hidden", !!session || !supabase);
  document.getElementById("authIn")!.classList.toggle("hidden", !session);
  if (session) document.getElementById("authUser")!.textContent = session.user.email ?? "";
}

async function initAuth() {
  const msg = document.getElementById("authMsg")!;
  if (!supabase) {
    document.getElementById("authOut")!.classList.add("hidden");
    return;
  }

  document.getElementById("authLoginBtn")!.onclick = async () => {
    const email = (document.getElementById("authEmail") as HTMLInputElement).value.trim();
    if (!email) return;
    msg.textContent = "กำลังส่งลิงก์...";
    try {
      await sendMagicLink(email);
      msg.textContent = "📧 ส่งลิงก์ไปที่อีเมลแล้ว กดลิงก์ในอีเมลเพื่อ login";
    } catch (e) {
      msg.textContent = `ส่งไม่สำเร็จ: ${(e as Error).message}`;
    }
  };

  document.getElementById("authLogoutBtn")!.onclick = async () => {
    await signOut();
  };

  session = await getSession();
  updateAuthUI();
  onAuthChange((s) => {
    session = s;
    updateAuthUI();
    msg.textContent = "";
    if (s) void syncFromRemote();
    else setSyncStatus("");
  });
}

function isVocab(card: VocabCard | GrammarCard): card is VocabCard {
  return "kanji" in card;
}

function setUIMode(mode: "flashcard" | "quiz") {
  const isQuiz = mode === "quiz";
  isChoiceMode = isQuiz;

  flashcardControls.classList.toggle("hidden", isQuiz);
  exerciseControls.classList.toggle("hidden", isQuiz);
  quizControls.classList.toggle("hidden", !isQuiz);

  flashcardTabBtn.classList.toggle("active", !isQuiz);
  quizTabBtn.classList.toggle("active", isQuiz);

  flashcard.classList.remove("is-flipped");
  answer.innerHTML = "";
  showBtn.textContent = "Show";
  quizAnswerBtn.classList.add("hidden");
  quizNextBtn.classList.toggle("hidden", isQuiz);
  historyPanel.classList.add("hidden");
  updateHistoryButtonText();

  updateStats();
}

const cardPos = new Map<VocabCard | GrammarCard, number>();

function buildPositions() {
  cardPos.clear();
  originalVocabDeck.forEach((c, i) => cardPos.set(c, i + 1));
  originalGrammarDeck.forEach((c, i) => cardPos.set(c, i + 1));
}

function getRange(cat: Category): [number, number] {
  const total = cat === "vocab" ? originalVocabDeck.length : originalGrammarDeck.length;
  const r = progress.range?.[cat];
  const start = Math.min(Math.max(1, r?.[0] ?? 1), total);
  const end = Math.max(start, Math.min(total, r?.[1] ?? total));
  return [start, end];
}

function inRange<T extends VocabCard | GrammarCard>(cards: T[], cat: Category): T[] {
  const [start, end] = getRange(cat);
  return cards.filter((c) => {
    const pos = cardPos.get(c) ?? 0;
    return pos >= start && pos <= end;
  });
}

function getDeck() {
  return category === "vocab"
    ? inRange(vocabDecks[quizMode], "vocab")
    : inRange(grammarDecks[quizMode], "grammar");
}

function syncRangeInputs() {
  const [start, end] = getRange(category);
  const total = category === "vocab" ? originalVocabDeck.length : originalGrammarDeck.length;
  const from = document.getElementById("rangeFrom") as HTMLInputElement;
  const to = document.getElementById("rangeTo") as HTMLInputElement;
  from.max = to.max = String(total);
  from.value = String(start);
  to.value = String(end);
  document.getElementById("rangeTotal")!.textContent = `(ทั้งหมด ${total})`;
  const order = progress.sequential ? "sequential" : "random";
  document.querySelectorAll<HTMLInputElement>('input[name="order"]').forEach((r) => {
    r.checked = r.value === order;
  });
}

function onRangeChange() {
  const total = category === "vocab" ? originalVocabDeck.length : originalGrammarDeck.length;
  let start = Number((document.getElementById("rangeFrom") as HTMLInputElement).value) || 1;
  let end = Number((document.getElementById("rangeTo") as HTMLInputElement).value) || total;
  start = Math.min(Math.max(1, start), total);
  end = Math.min(Math.max(1, end), total);
  if (start > end) [start, end] = [end, start];
  progress.range = { ...progress.range, [category]: [start, end] };
  persist();
  syncRangeInputs();
  answer.innerHTML = "";
  if (isChoiceMode) startChoiceQuiz();
  else pick();
}

function pickFrom<T>(deck: T[]): T {
  return progress.sequential ? deck[0] : deck[Math.floor(Math.random() * deck.length)];
}

function getGuessedCards() {
  return category === "vocab"
    ? guessedVocabByMode[quizMode]
    : guessedGrammarByMode[quizMode];
}

function getRandomPracticeMode(): Exclude<PracticeMode, "mixed"> {
  const modes: Exclude<PracticeMode, "mixed">[] = [
    "kanji-to-meaning-reading",
    "reading-to-kanji-meaning",
  ];

  return modes[Math.floor(Math.random() * modes.length)];
}

function startChoiceQuiz() {
  const selected = (
    document.getElementById("quizMode") as HTMLSelectElement
  ).value as PracticeMode | "";

  setUIMode("quiz");

  if (!selected) {
    current = null;
    question.className = "card";
    question.innerHTML = "กรุณาเลือกประเภท Quiz ก่อนครับ";
    answer.innerHTML = "";
    return;
  }

  if (category !== "vocab") {
    current = null;
    question.className = "card";
    question.innerHTML = "ตอนนี้แบบฝึกหัดช้อยส์รองรับเฉพาะคำศัพท์ก่อนครับ";
    answer.innerHTML = "";
    return;
  }

  practiceMode = selected;
  const done = new Set(guessedChoiceQuizCards.map((c) => c.id));
  choiceQuizDeck = originalVocabDeck.filter((c) => !done.has(c.id));

  updateStats();
  renderChoiceQuestion();
}

function renderChoiceQuestion() {
  const deck = choiceQuizDeck;
  const pool = inRange(deck, "vocab");
  quizAnswerBtn.classList.add("hidden");
  quizNextBtn.classList.add("hidden");

  if (deck.length < 4 || pool.length === 0) {
    current = null;
    question.className = "card";
    question.textContent = "🎉 ทำแบบฝึกหัดครบแล้ว!";
    answer.innerHTML = "";
    quizAnswerBtn.classList.add("hidden");
    quizNextBtn.classList.add("hidden");
    updateStats();
    return;
  }

  const realMode =
    practiceMode === "mixed" ? getRandomPracticeMode() : practiceMode;

  const correct = pickFrom(pool);
  current = correct;

  flashcard.classList.remove("is-flipped");
  answer.innerHTML = "";

  const wrongChoices = shuffleCards(
    deck.filter((card) => card.id !== correct.id)
  ).slice(0, 3);

  const choices = shuffleCards([correct, ...wrongChoices]);

  const questionText =
    realMode === "kanji-to-meaning-reading"
      ? correct.kanji
      : correct.reading;

  const choiceText = (choice: VocabCard) => {
    if (realMode === "kanji-to-meaning-reading") {
      return `
        <div class="choice-main">${choice.reading}</div>
        <div class="choice-sub">${choice.th} / ${choice.en}</div>
      `;
    }

    return `
      <div class="choice-main">${choice.kanji}</div>
      <div class="choice-sub">${choice.th} / ${choice.en}</div>
    `;
  };

  question.className = "card choice-card";
  question.innerHTML = `
    <div class="choice-box">
      <div class="choice-question">${questionText}</div>

      ${choices
        .map(
          (choice) => `
            <button class="choice-option" data-id="${choice.id}">
              ${choiceText(choice)}
            </button>
          `
        )
        .join("")}

      <div class="choice-result" id="choiceResult"></div>
    </div>
  `;

  document.querySelectorAll<HTMLButtonElement>(".choice-option").forEach((btn) => {
    btn.onclick = () => {
      const selectedId = Number(btn.dataset.id);
      const result = document.getElementById("choiceResult")!;

      document.querySelectorAll<HTMLButtonElement>(".choice-option").forEach((option) => {
        option.disabled = true;

        if (Number(option.dataset.id) === correct.id) {
          option.classList.add("correct");
        }
      });

      const stat = (progress.quiz[correct.id] ??= { c: 0, w: 0 });
      if (selectedId === correct.id) {
        stat.c++;
        result.textContent = "ถูกต้อง 🎉";
      } else {
        stat.w++;
        btn.classList.add("wrong");
        result.textContent = "ผิดครับ 😢";
      }
      persist();

      quizAnswerBtn.classList.remove("hidden");
    };
  });
}

function renderVocabAnswerCard(card: VocabCard) {
  return `
    <div class="answer-card">
      <div class="answer-section answer-head">
        <span class="pill blue">JP</span>
        <div class="jp answer-main-kanji">${card.kanji}</div>
      </div>

      <div class="answer-section">
        <span class="pill pink">READING</span>
        <div class="reading">${card.reading}</div>
      </div>

      <div class="answer-section">
        <span class="pill green">TH / EN</span>
        <div class="th">${card.th}</div>
        <div class="en">${card.en}</div>
      </div>

      <div class="example-box">
        <div class="example-title">ตัวอย่างประโยค</div>
        <div class="jp">${card.example_kanji}</div>
        <div class="kana">${card.example_kana}</div>
        <div class="en">${card.example_en}</div>
        <div class="th">${card.example_th}</div>
      </div>
    </div>
  `;
}

function showQuizAnswer() {
  if (!current || !isChoiceMode) return;

  const card = current as VocabCard;
  answer.innerHTML = renderVocabAnswerCard(card);
  flashcard.classList.add("is-flipped");

  quizAnswerBtn.classList.add("hidden");
  quizNextBtn.classList.remove("hidden");
}

function updateStats() {
  if (isChoiceMode) {
    guessedCount.textContent = String(guessedChoiceQuizCards.length);
    remainCount.textContent = String(choiceQuizDeck.length);

    if (guessedChoiceQuizCards.length === 0) {
      guessedList.innerHTML = `<div class="empty">ยังไม่มีข้อที่ทำแบบฝึกหัดแล้ว</div>`;
      return;
    }

    guessedList.innerHTML = guessedChoiceQuizCards
      .map(
        (card, index) => `
          <div class="guessed-item">
            <div class="guessed-number">${index + 1}</div>
            <div>
              <div class="guessed-kanji">${card.kanji}</div>
              <div class="guessed-reading">${card.reading}</div>
              <div class="guessed-meaning">${card.th} / ${card.en}</div>
            </div>
          </div>
        `
      )
      .join("");

    return;
  }

  const deck = getDeck();
  const guessedCards = getGuessedCards();

  guessedCount.textContent = String(guessedCards.length);
  remainCount.textContent = String(deck.length);

  if (guessedCards.length === 0) {
    guessedList.innerHTML = `<div class="empty">ยังไม่มีข้อที่ทายแล้ว</div>`;
    return;
  }

  guessedList.innerHTML = guessedCards
    .map((card, index) => {
      if (isVocab(card)) {
        return `
          <div class="guessed-item">
            <div class="guessed-number">${index + 1}</div>
            <div>
              <div class="guessed-kanji">${card.kanji}</div>
              <div class="guessed-reading">${card.reading}</div>
              <div class="guessed-meaning">${card.th} / ${card.en}</div>
            </div>
          </div>
        `;
      }

      return `
        <div class="guessed-item">
          <div class="guessed-number">${index + 1}</div>
          <div>
            <div class="guessed-kanji">${card.grammar}</div>
            <div class="guessed-reading">${card.structure}</div>
            <div class="guessed-meaning">${card.meaning_th} / ${card.meaning_en}</div>
          </div>
        </div>
      `;
    })
    .join("");
}

function pick() {
  flashcard.classList.remove("is-flipped");
  showBtn.textContent = "Show";

  const deck = getDeck();
  updateStats();

  if (deck.length === 0) {
    current = null;
    question.className = "card";
    question.textContent = "🎉 Done!";
    answer.innerHTML = `
      <div class="done-box">
        เก่งมาก! ทายครบหมวดนี้แล้ว 🎊
      </div>
    `;
    return;
  }

  current = pickFrom<VocabCard | GrammarCard>(deck);
  answer.innerHTML = "";

  if (category === "grammar") {
    const card = current as GrammarCard;

    if (quizMode === "jp-to-meaning") {
      question.className = "card jp-question";
      question.innerHTML = `<div class="jp">${card.example_kanji}</div>`;
    } else if (quizMode === "meaning-to-jp") {
      question.className = "card meaning-question";
      question.innerHTML = `
        <div class="meaning-question-content">
          <div class="th-question">${card.example_th}</div>
          <div class="en-question">${card.example_en}</div>
        </div>
      `;
    } else {
      question.className = "card reading-question";
      question.innerHTML = `<div class="reading">${card.example_kana}</div>`;
    }

    return;
  }

  const card = current as VocabCard;

  if (quizMode === "jp-to-meaning") {
    question.className = "card jp-question";
    question.textContent = card.kanji;
  } else if (quizMode === "meaning-to-jp") {
    question.className = "card meaning-question";
    question.innerHTML = `
      <div class="meaning-question-content">
        <div class="th-question">${card.th}</div>
        <div class="en-question">${card.en}</div>
      </div>
    `;
  } else {
    question.className = "card reading-question";
    question.textContent = card.reading;
  }
}

async function load() {
  try {
    const vocabRes = await fetch(`${import.meta.env.BASE_URL}vocab.json`);
    const grammarRes = await fetch(`${import.meta.env.BASE_URL}grammar.json`);

    originalVocabDeck = await vocabRes.json();
    originalGrammarDeck = await grammarRes.json();

    vocabDecks = {
      "jp-to-meaning": [...originalVocabDeck],
      "meaning-to-jp": [...originalVocabDeck],
      "reading-to-jp": [...originalVocabDeck],
    };

    grammarDecks = {
      "jp-to-meaning": [...originalGrammarDeck],
      "meaning-to-jp": [...originalGrammarDeck],
      "reading-to-jp": [...originalGrammarDeck],
    };

    buildPositions();
    applyProgress(progress);
    dataReady = true;
    syncRangeInputs();
    renderProgressSummary();
    pick();
    void syncFromRemote();
  } catch (e) {
    console.error("โหลดไฟล์ json ไม่ได้", e);
  }
}

function showAnswer() {
  if (!current || isChoiceMode) return;

  if (flashcard.classList.contains("is-flipped")) {
    flashcard.classList.remove("is-flipped");
    showBtn.textContent = "Show";
    return;
  }

  if (category === "grammar") {
    const card = current as GrammarCard;

    answer.innerHTML = `
      <div class="answer-card">
        <div class="answer-section">
          <span class="pill blue">JP</span>
          <div class="jp">${card.example_kanji}</div>
        </div>

        <div class="answer-section">
          <span class="pill pink">HIRAGANA</span>
          <div class="reading">${card.example_kana}</div>
        </div>

        <div class="answer-section">
          <span class="pill green">TH / EN</span>
          <div class="th">${card.example_th}</div>
          <div class="en">${card.example_en}</div>
        </div>

        <div class="answer-section">
          <span class="pill blue">GRAMMAR</span>
          <div class="jp">${card.grammar}</div>
          <div class="reading">${card.structure}</div>
        </div>
      </div>
    `;

    flashcard.classList.add("is-flipped");
    showBtn.textContent = "Hide";
    return;
  }

  const card = current as VocabCard;

  if (quizMode === "jp-to-meaning") {
    answer.innerHTML = `
      <div class="answer-card">
        <div class="answer-section">
          <span class="pill pink">READING</span>
          <div class="reading">${card.reading}</div>
        </div>

        <div class="answer-section">
          <span class="pill blue">EN</span>
          <div class="en">${card.en}</div>
        </div>

        <div class="answer-section">
          <span class="pill green">TH</span>
          <div class="th">${card.th}</div>
        </div>

        <div class="example-box">
          <div class="example-title">ตัวอย่างประโยค</div>
          <div class="jp">${card.example_kanji}</div>
          <div class="kana">${card.example_kana}</div>
          <div class="en">${card.example_en}</div>
          <div class="th">${card.example_th}</div>
        </div>
      </div>
    `;
  } else {
    answer.innerHTML = `
      <div class="answer-card">
        <div class="answer-section">
          <span class="pill blue">JP</span>
          <div class="jp">${card.kanji}</div>
          <div class="kana">${card.reading}</div>
        </div>

        <div class="answer-section">
          <span class="pill green">TH / EN</span>
          <div class="th">${card.th}</div>
          <div class="en">${card.en}</div>
        </div>

        <div class="example-box">
          <div class="example-title">ตัวอย่างประโยค</div>
          <div class="jp">${card.example_kanji}</div>
          <div class="kana">${card.example_kana}</div>
          <div class="en">${card.example_en}</div>
          <div class="th">${card.example_th}</div>
        </div>
      </div>
    `;
  }

  flashcard.classList.add("is-flipped");
  showBtn.textContent = "Hide";
}

function nextCard() {
  if (isChoiceMode) {
    if (current) {
      const card = current as VocabCard;
      guessedChoiceQuizCards.push(card);
      choiceQuizDeck = choiceQuizDeck.filter((c) => c.id !== card.id);
      persist();
    }

    updateStats();
    renderChoiceQuestion();
    return;
  }

  if (!current) return;

  if (category === "vocab") {
    const card = current as VocabCard;
    guessedVocabByMode[quizMode].push(card);
    vocabDecks[quizMode] = vocabDecks[quizMode].filter((c) => c.id !== card.id);
  } else {
    const card = current as GrammarCard;
    guessedGrammarByMode[quizMode].push(card);
    grammarDecks[quizMode] = grammarDecks[quizMode].filter((c) => c.id !== card.id);
  }

  persist();
  pick();
}

function skipCard() {
  if (isChoiceMode) {
    renderChoiceQuestion();
    return;
  }

  if (progress.sequential && current) {
    const card = current;
    if (category === "vocab") {
      vocabDecks[quizMode] = [...vocabDecks[quizMode].filter((c) => c !== card), card as VocabCard];
    } else {
      grammarDecks[quizMode] = [...grammarDecks[quizMode].filter((c) => c !== card), card as GrammarCard];
    }
  }

  pick();
}

function restart() {
  if (isChoiceMode) {
    choiceQuizDeck = [...originalVocabDeck];
    guessedChoiceQuizCards = [];
    persist();
    updateStats();
    renderChoiceQuestion();
    return;
  }

  if (category === "vocab") {
    vocabDecks[quizMode] = [...originalVocabDeck];
    guessedVocabByMode[quizMode] = [];
  } else {
    grammarDecks[quizMode] = [...originalGrammarDeck];
    guessedGrammarByMode[quizMode] = [];
  }

  persist();
  answer.innerHTML = "";
  pick();
}

function shuffleCards<T>(cards: T[]): T[] {
  return [...cards].sort(() => Math.random() - 0.5);
}

function getExerciseQuestion(
  card: VocabCard | GrammarCard,
  mode: ExerciseMode
) {
  const realMode: QuizMode =
    mode === "mixed"
      ? (["jp-to-meaning", "reading-to-jp", "meaning-to-jp"][
          Math.floor(Math.random() * 3)
        ] as QuizMode)
      : mode;

  if (isVocab(card)) {
    if (realMode === "jp-to-meaning") return card.kanji;
    if (realMode === "reading-to-jp") return card.reading;
    return `${card.th} / ${card.en}`;
  }

  if (realMode === "jp-to-meaning") return card.example_kanji;
  if (realMode === "reading-to-jp") return card.example_kana;
  return `${card.example_th} / ${card.example_en}`;
}

function getExerciseAnswer(card: VocabCard | GrammarCard) {
  if (isVocab(card)) {
    return `
      ${card.kanji}<br/>
      อ่านว่า: ${card.reading}<br/>
      ความหมาย: ${card.th} / ${card.en}<br/>
      ตัวอย่าง: ${card.example_kanji}<br/>
      ${card.example_kana}<br/>
      ${card.example_th} / ${card.example_en}
    `;
  }

  return `
    ${card.grammar}<br/>
    โครงสร้าง: ${card.structure}<br/>
    ความหมาย: ${card.meaning_th} / ${card.meaning_en}<br/>
    ตัวอย่าง: ${card.example_kanji}<br/>
    ${card.example_kana}<br/>
    ${card.example_th} / ${card.example_en}
  `;
}

function downloadExerciseDocument() {
  const exerciseMode = (
    document.getElementById("exerciseMode") as HTMLSelectElement
  ).value as ExerciseMode;

  const cards =
    category === "vocab"
      ? shuffleCards(originalVocabDeck)
      : shuffleCards(originalGrammarDeck);

  const questions = cards
    .map((card, index) => {
      return `
        <p>
          ${index + 1}. คำถามที่ ${index + 1}: 
          ${getExerciseQuestion(card, exerciseMode)}
          ........................................
        </p>
      `;
    })
    .join("");

  const answers = cards
    .map((card, index) => {
      return `
        <p>
          ${index + 1}. ${getExerciseAnswer(card)}
        </p>
      `;
    })
    .join("");

  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="UTF-8" />
        <style>
          body {
            font-family: Arial, sans-serif;
            padding: 32px;
            line-height: 1.7;
          }
          h1, h2 {
            text-align: center;
          }
          p {
            margin-bottom: 18px;
          }
          .page-break {
            page-break-before: always;
          }
        </style>
      </head>
      <body>
        <h1>แบบฝึกหัด N3</h1>
        <h2>แบบฝึกหัด</h2>
        ${questions}

        <div class="page-break"></div>

        <h1>เฉลย</h1>
        ${answers}
      </body>
    </html>
  `;

  const blob = new Blob([html], {
    type: "application/msword;charset=utf-8",
  });

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");

  a.href = url;
  a.download = "N3-exercise.doc";
  a.click();

  URL.revokeObjectURL(url);
}

showBtn.onclick = showAnswer;
nextBtn.onclick = nextCard;
skipBtn.onclick = skipCard;
restartBtn.onclick = restart;

quizNextBtn.onclick = nextCard;
quizRestartBtn.onclick = restart;
quizAnswerBtn.onclick = showQuizAnswer;

document.getElementById("downloadExerciseBtn")!.onclick = downloadExerciseDocument;

document.querySelectorAll<HTMLInputElement>('input[name="mode"]').forEach((radio) => {
  radio.addEventListener("change", () => {
    quizMode = radio.value as QuizMode;
    answer.innerHTML = "";
    pick();
  });
});

document.querySelectorAll<HTMLInputElement>('input[name="category"]').forEach((radio) => {
  radio.addEventListener("change", () => {
    category = radio.value as Category;
    syncRangeInputs();
    answer.innerHTML = "";
    pick();
  });
});

(document.getElementById("rangeFrom") as HTMLInputElement).onchange = onRangeChange;
(document.getElementById("rangeTo") as HTMLInputElement).onchange = onRangeChange;

document.querySelectorAll<HTMLInputElement>('input[name="order"]').forEach((radio) => {
  radio.addEventListener("change", () => {
    progress.sequential = radio.value === "sequential";
    persist();
    answer.innerHTML = "";
    if (isChoiceMode) renderChoiceQuestion();
    else pick();
  });
});

function updateHistoryButtonText() {
  const isHidden = historyPanel.classList.contains("hidden");
  const text = isHidden ? "History" : "ซ่อน History";
  historyToggleBtn.textContent = text;
  quizHistoryToggleBtn.textContent = text;
}

function toggleHistory() {
  historyPanel.classList.toggle("hidden");
  updateHistoryButtonText();
}

historyToggleBtn.onclick = toggleHistory;
quizHistoryToggleBtn.onclick = toggleHistory;

flashcardTabBtn.onclick = () => {
  setUIMode("flashcard");
  pick();
};

quizTabBtn.onclick = () => {
  setUIMode("quiz");
  question.className = "card";
  question.innerHTML = "กรุณาเลือกแบบ Quiz";
  answer.innerHTML = "";
  quizAnswerBtn.classList.add("hidden");
  quizNextBtn.classList.add("hidden");
};

backFlashcardBtn.onclick = () => {
  setUIMode("flashcard");
  pick();
};

(document.getElementById("quizMode") as HTMLSelectElement).onchange = () => {
  startChoiceQuiz();
};

void initAuth();
load();