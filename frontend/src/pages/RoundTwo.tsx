import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../services/api";
import { TTS_URL } from "../services/config";
import { useAuth } from "../context/AuthContext";
import { Empty, ErrorBox, Field, IMAGES, Loading, PublicShell, useToast } from "../components/ui";
import { arr, g, idOf, num, str } from "../lib/core";
import type { Rec } from "../lib/core";

type Phase = "intro" | "loading" | "questions" | "submitting" | "result" | "error";

async function speak(text: string, lang: "ta" | "en") {
  if (!text.trim()) return;
  if (TTS_URL) {
    try {
      const res = await fetch(TTS_URL, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, voice: lang === "ta" ? "ta-IN-PallaviNeural" : "en-IN-NeerjaNeural" }),
      });
      if (res.ok) {
        const url = URL.createObjectURL(await res.blob());
        const audio = new Audio(url);
        audio.onended = () => URL.revokeObjectURL(url);
        await audio.play();
        return;
      }
    } catch { /* fall back to browser voice */ }
  }
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang === "ta" ? "ta-IN" : "en-IN";
    u.rate = 0.95;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  } catch { /* voice unavailable — text remains visible */ }
}

export default function RoundTwo() {
  const [params] = useSearchParams();
  const { user, mode } = useAuth();
  const { toast, ok, err } = useToast();
  const [phase, setPhase] = useState<Phase>("intro");
  const [lang, setLang] = useState<"ta" | "en">("ta");
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState("");
  const [roundId, setRoundId] = useState("");
  const [questions, setQuestions] = useState<Rec[]>([]);
  const [idx, setIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, Rec>>({});
  const [text, setText] = useState("");
  const [listening, setListening] = useState(false);
  const [micNote, setMicNote] = useState("");
  const [result, setResult] = useState<Rec | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const recogRef = useRef<any>(null);

  const q = questions[idx];
  const qText = q ? (lang === "ta" ? str(q, "textTamil", "question_text_tamil", "text", "questionText") : str(q, "text", "questionText", "question_text")) : "";
  const qType = q ? str(q, "type", "questionType", "input_type").toLowerCase() : "voice";
  const options = q ? arr(g(q, "options")).map((o) => (typeof o === "string" ? o : str(o as Rec, "text", "label"))) : [];

  useEffect(() => () => { try { recogRef.current?.stop(); } catch { /* noop */ } window.speechSynthesis?.cancel(); }, []);

  async function start() {
    if (!consent) { err("Please confirm consent to start. / தொடங்க ஒப்புதல் தரவும்."); return; }
    setPhase("loading"); setError("");
    try {
      const res = await api.post("/round-two/start", {
        applicationId: params.get("application") || undefined,
        interviewId: params.get("interview") || undefined,
        candidateId: user ? str(user, "candidateId", "candidate_id") || undefined : undefined,
      }) as Rec;
      const qs = arr(g(res, "questions"));
      if (!qs.length) throw new Error("No Round 2 questions are available yet. Please contact HR.");
      setRoundId(str(res, "roundId", "round_id", "id"));
      setQuestions(qs); setIdx(0); setAnswers({}); setText("");
      setPhase("questions");
      const first = qs[0];
      void speak(lang === "ta" ? str(first, "textTamil", "question_text_tamil", "text") : str(first, "text", "questionText"), lang);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start Round 2.");
      setPhase("error");
    }
  }

  function saveCurrent(extra: Rec = {}): Record<string, Rec> {
    if (!q) return answers;
    const next = { ...answers, [idOf(q)]: { questionId: idOf(q), answerText: text.trim(), answerMode: extra.answerMode || "text", ...extra } };
    setAnswers(next);
    void api.post("/round-two/answers", { roundId, ...next[idOf(q)] }).catch(() => { /* saved again on submit */ });
    return next;
  }

  function goNext() {
    const current = answers[idOf(q)];
    if (qType === "mcq" && current?.selectedOption === undefined) { err("Please choose one option. / ஒரு பதிலைத் தேர்ந்தெடுக்கவும்."); return; }
    if (qType !== "mcq" && !text.trim()) { err("Please give an answer — speak or type. / பதில் சொல்லவும் அல்லது எழுதவும்."); return; }
    const saved = saveCurrent();
    if (idx + 1 >= questions.length) { void submit(saved); return; }
    const nextQ = questions[idx + 1];
    setIdx(idx + 1);
    setText(str(saved[idOf(nextQ)], "answerText"));
    void speak(lang === "ta" ? str(nextQ, "textTamil", "question_text_tamil", "text") : str(nextQ, "text", "questionText"), lang);
  }

  function goBack() {
    if (idx === 0) return;
    saveCurrent();
    const prevQ = questions[idx - 1];
    setIdx(idx - 1);
    setText(str(answers[idOf(prevQ)], "answerText"));
  }

  async function submit(finalAnswers: Record<string, Rec>) {
    setPhase("submitting");
    try {
      const res = await api.post("/round-two/submit", { roundId, answers: Object.values(finalAnswers) }) as Rec;
      const evaluation = (g(res, "evaluation") || res) as Rec;
      setResult(evaluation);
      setPhase("result");
      ok("Round 2 submitted. HR will review your answers.");
    } catch (e) {
      err(e instanceof Error ? e.message : "Submit failed. Your answers are kept on this screen — try again.");
      setPhase("questions");
    }
  }

  function startListening() {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) { setMicNote("Voice typing is not supported in this browser. Please type your answer. / இந்த உலாவியில் குரல் வசதி இல்லை; எழுதவும்."); return; }
    try {
      const recog = new SR();
      recogRef.current = recog;
      recog.lang = lang === "ta" ? "ta-IN" : "en-IN";
      recog.interimResults = false;
      recog.continuous = false;
      recog.onstart = () => { setListening(true); setMicNote(lang === "ta" ? "கேட்கிறது… பேசுங்கள்" : "Listening… please speak"); };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      recog.onresult = (event: any) => {
        const transcript = event.results?.[0]?.[0]?.transcript ?? "";
        if (transcript.trim()) setText((t) => (t ? `${t} ${transcript}` : transcript));
      };
      recog.onerror = () => { setListening(false); setMicNote("Microphone could not hear you. Check mic permission and try again, or type your answer."); };
      recog.onend = () => setListening(false);
      recog.start();
    } catch { setMicNote("Microphone could not start. Please type your answer."); }
  }

  return (
    <PublicShell>
      <main className="page narrow">
        {toast}
        <div className="page-head">
          <p className="eyebrow">Round 2 · Technical interview</p>
          <h1>Department questions</h1>
          <p>Answer in Tamil or English — by voice, typing, or choosing an option. பதிலை தமிழிலோ ஆங்கிலத்திலோ சொல்லலாம்.</p>
        </div>

        {phase === "intro" && (
          <div className="apply-grid" style={{ gridTemplateColumns: "1fr" }}>
            <section className="interview-card">
              <img src={IMAGES.yarnClose} alt="Close view of yarn on a textile machine" style={{ borderRadius: 18, height: 220, width: "100%", objectFit: "cover", marginBottom: "1.2rem" }} />
              <h2>Before you start · தொடங்கும் முன்</h2>
              <ul className="ticks">
                <li>About 6 questions from your department, including safety.</li>
                <li>Questions are read aloud. Tap “Listen again” any time.</li>
                <li>You can speak your answer or type it. Large buttons, no hurry.</li>
                <li>AI gives a recommendation only — <strong>HR makes the final decision.</strong></li>
              </ul>
              <div className="lang-toggle" role="group" aria-label="Language">
                <button type="button" className={lang === "ta" ? "on" : ""} onClick={() => setLang("ta")}>தமிழ்</button>
                <button type="button" className={lang === "en" ? "on" : ""} onClick={() => setLang("en")}>English</button>
              </div>
              <label className="consent" style={{ margin: "1.2rem 0" }}>
                <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                <span>I agree to answer this interview and for HR to review my answers. இந்த நேர்காணலுக்கு ஒப்புக்கொள்கிறேன்.</span>
              </label>
              <button className="btn big full" onClick={() => void start()}>Start Round 2 →</button>
              {mode === "demo" && <p className="muted small" style={{ marginTop: ".8rem" }}>Demo mode: questions and scoring are sample data in this browser.</p>}
            </section>
          </div>
        )}

        {phase === "loading" && <Loading label="Preparing your questions…" />}
        {phase === "submitting" && <Loading label="Submitting your answers…" />}
        {phase === "error" && <ErrorBox message={error} onRetry={() => setPhase("intro")} />}

        {phase === "questions" && q && (
          <section className="interview-card">
            <div className="interview-top">
              <span className="chip">Question {idx + 1} of {questions.length}</span>
              <div className="lang-toggle small-toggle" style={{ margin: 0 }} role="group" aria-label="Language">
                <button type="button" className={lang === "ta" ? "on" : ""} onClick={() => setLang("ta")}>தமிழ்</button>
                <button type="button" className={lang === "en" ? "on" : ""} onClick={() => setLang("en")}>EN</button>
              </div>
            </div>
            <div className="progress-track" aria-label={`Progress ${idx + 1} of ${questions.length}`}>
              <span style={{ width: `${((idx + 1) / questions.length) * 100}%` }} />
            </div>
            <h2 className="question" style={{ marginTop: "1.2rem" }}>{qText}</h2>
            <p className="question-sub">{lang === "ta" ? str(q, "text", "questionText") : str(q, "textTamil", "question_text_tamil")}</p>
            <div className="toolbar-row" style={{ margin: "1rem 0" }}>
              <button type="button" className="btn ghost" onClick={() => void speak(qText, lang)}>🔊 Listen again · மீண்டும் கேட்க</button>
              <span className="tag">{str(q, "category") || "technical"}</span>
              <span className="tag">{str(q, "difficulty") || "medium"}</span>
            </div>

            {qType === "mcq" && options.length > 0 ? (
              <div className="option-list" role="radiogroup" aria-label="Answer options">
                {options.map((opt, i) => (
                  <button key={i} type="button" role="radio" aria-checked={answers[idOf(q)]?.selectedOption === i}
                    className={`option-btn${answers[idOf(q)]?.selectedOption === i ? " on" : ""}`}
                    onClick={() => { setText(opt); setAnswers((a) => ({ ...a, [idOf(q)]: { questionId: idOf(q), selectedOption: i, answerText: opt, answerMode: "option" } })); }}>
                    {String.fromCharCode(65 + i)}. {opt}
                  </button>
                ))}
              </div>
            ) : (
              <>
                <Field label={lang === "ta" ? "உங்கள் பதில்" : "Your answer"}>
                  <textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder={lang === "ta" ? "இங்கே எழுதவும் அல்லது மைக் பொத்தானை அழுத்திப் பேசவும்…" : "Type here, or tap the mic and speak…"} style={{ fontSize: "1.05rem" }} />
                </Field>
                <div className="mic-row" style={{ marginTop: "1rem" }}>
                  <button type="button" className="btn copper mic-btn" onClick={startListening} disabled={listening}>
                    {listening ? "Listening…" : "🎤 Speak answer · பேசவும்"}
                  </button>
                  {listening && <span className="listening-dot" aria-hidden="true" />}
                  {micNote && <span className="muted small" role="status">{micNote}</span>}
                </div>
              </>
            )}

            <div className="interview-actions" style={{ marginTop: "1.6rem" }}>
              <button type="button" className="btn ghost big" onClick={goBack} disabled={idx === 0}>← Back</button>
              <button type="button" className="btn big" onClick={goNext}>
                {idx + 1 >= questions.length ? "Submit Round 2 ✓" : "Next question →"}
              </button>
            </div>
          </section>
        )}

        {phase === "result" && result && (
          <section className="success-card" style={{ textAlign: "left" }}>
            <div className="success-icon">✓</div>
            <h2 style={{ textAlign: "center" }}>Round 2 submitted</h2>
            <div className="score-panel center-panel">
              <div className="result-score">{num(result, "score")}<small style={{ fontSize: "1rem", color: "var(--muted)" }}>/100</small></div>
              <div>
                <strong>{str(result, "recommendation") || "Sent to HR for review"}</strong>
                <p className="muted" style={{ margin: ".3rem 0 0" }}>{str(result, "summary")}</p>
              </div>
            </div>
            {arr(g(result, "strengths")).length > 0 && (
              <div><h3>Strengths</h3><ul className="ticks">{arr(g(result, "strengths")).map((s, i) => <li key={i}>{String(s)}</li>)}</ul></div>
            )}
            {arr(g(result, "concerns")).length > 0 && (
              <div><h3>HR may ask about</h3><ul>{arr(g(result, "concerns")).map((s, i) => <li key={i}>{String(s)}</li>)}</ul></div>
            )}
            <p className="demo-note" style={{ color: "var(--muted)" }}>
              {str(result, "note") || "AI output is a recommendation only. HR makes the final decision."}
              {mode === "demo" ? " Demo mode score is a local estimate from sample data." : ""}
            </p>
            <div className="hero-actions center">
              <Link className="btn big" to="/candidate">View my application status</Link>
              <Link className="btn ghost big" to="/jobs">See other roles</Link>
            </div>
            {!result && <Empty title="Result pending" />}
          </section>
        )}
      </main>
    </PublicShell>
  );
}
