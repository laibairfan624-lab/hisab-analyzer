import { useState, useEffect, useRef, useMemo } from "react";

/* ---------- Hidden double-entry engine ---------- */
// Every entry posts one debit and one credit of the same amount.
const TYPES = {
  cash_sale:       { en: "Cash sale",              ur: "نقد فروخت",        dr: "cash",       cr: "income" },
  credit_sale:     { en: "Sale on udhaar",         ur: "ادھار فروخت",      dr: "receivable", cr: "income" },
  udhaar_received: { en: "Udhaar received",        ur: "ادھار وصول",       dr: "cash",       cr: "receivable" },
  cash_expense:    { en: "Paid expense / stock",   ur: "خرچہ / مال (نقد)", dr: "expense",    cr: "cash" },
  credit_purchase: { en: "Bought on udhaar",       ur: "ادھار خرید",       dr: "expense",    cr: "payable" },
  bill_paid:       { en: "Paid old udhaar bill",   ur: "پرانا ادھار ادا",  dr: "payable",    cr: "cash" },
  owner_in:        { en: "Owner added cash",       ur: "اپنا پیسہ لگایا",  dr: "cash",       cr: "equity" },
  owner_out:       { en: "Owner took cash",        ur: "گھر کے لیے نکالا", dr: "equity",     cr: "cash" },
};
const CATS = {
  stock: "Stock / Materials", rent: "Rent", bills: "Bills", packaging: "Packaging",
  delivery: "Delivery", salary: "Salary / Labour", other: "Other costs",
};
const post = (t) => [
  { acct: TYPES[t.type].dr, dr: t.amount, cr: 0 },
  { acct: TYPES[t.type].cr, dr: 0, cr: t.amount },
];

/* ---------- Voice / text understanding ---------- */
const normDigits = (s) =>
  s.replace(/[۰-۹]/g, (c) => c.charCodeAt(0) - 0x06f0)
   .replace(/[٠-٩]/g, (c) => c.charCodeAt(0) - 0x0660)
   .toLowerCase();

function parseAmount(raw) {
  const s = normDigits(raw);
  const re = /(\d[\d,]*(?:\.\d+)?)\s*(hazaar|hazar|hajar|thousand|k\b|ہزار|lakhs?|lacs?|lac|لاکھ)?/g;
  let best = 0, m;
  while ((m = re.exec(s))) {
    let v = parseFloat(m[1].replace(/,/g, ""));
    const u = m[2] || "";
    if (/^(hazaar|hazar|hajar|thousand|k|ہزار)$/.test(u)) v *= 1000;
    else if (u) v *= 100000;
    if (v > best) best = v;
  }
  return best;
}
const has = (s, re) => re.test(s);
function parseEntry(raw) {
  const s = normDigits(raw);
  const udhaar = has(s, /udhaar|udhar|ادھار|qarz|credit|baad mein|بعد میں/);
  const sale = has(s, /sold|sale|sell|becha|beche|bech|بیچا|بیچے|بیچی|فروخت|بکری/);
  const buy = has(s, /bought|buy|purchase|kharida|kharidi|khareeda|خریدا|خریدی|خریدے|خرید/);
  const received = has(s, /received|recieved|collected|wasool|wasul|وصول|mila|mile|ملا|ملے|واپس/);
  const ownerOut = has(s, /home|ghar|withdraw|nikal|drawing|personal|took|گھر|نکال|ذاتی/);
  const ownerIn = has(s, /own cash|my own|invest|capital|put .*(business|dukaan)|apna|apni|apne|اپنا|اپنی|اپنے|لگائے|لگایا|ڈالے/);
  const supplier = has(s, /supplier|vendor|dukandar|سپلائر|دکاندار/);
  const paid = has(s, /paid|pay|diya|diye|ada|دیا|دیے|ادا/);
  let type = "cash_expense";
  if (ownerOut && !sale) type = "owner_out";
  else if (ownerIn && !sale) type = "owner_in";
  else if (paid && supplier && udhaar) type = "bill_paid";
  else if (received && !sale && !buy) type = "udhaar_received";
  else if (sale) type = udhaar ? "credit_sale" : "cash_sale";
  else if (buy || paid || has(s, /rent|bill|kiraya|delivery|packaging|کرایہ|بل|خرچ/))
    type = udhaar ? "credit_purchase" : "cash_expense";
  let category = "other";
  if (has(s, /fabric|cloth|stock|maal|mal\b|kapra|kapray|material|thread|کپڑ|مال|دھاگ/)) category = "stock";
  else if (has(s, /rent|kiraya|کرایہ/)) category = "rent";
  else if (has(s, /bill|bijli|electric|gas|wifi|internet|بل|بجلی|گیس/)) category = "bills";
  else if (has(s, /packag|box|پیکن|ڈبے/)) category = "packaging";
  else if (has(s, /deliver|courier|rider|ڈیلیور|کورئیر/)) category = "delivery";
  else if (has(s, /salary|wage|labour|labor|tankhwah|تنخواہ|مزدور/)) category = "salary";
  return { type, amount: parseAmount(raw), category };
}

/* ---------- Helpers ---------- */
const KEY = "khata-voice-ledger-v1";
const rs = (n) => "Rs " + Math.round(n).toLocaleString("en-PK");
const uid = () => Math.random().toString(36).slice(2, 10);
const isExp = (t) => t === "cash_expense" || t === "credit_purchase";
const fmtDate = (ts) =>
  new Date(ts).toLocaleString("en-PK", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const sampleDay = () => {
  const now = Date.now();
  const rows = [
    ["Sold 3 suits for 9000 cash", "cash_sale", 9000, "other"],
    ["9000 ka maal cash becha", "cash_sale", 9000, "other"],
    ["Sold 5000 on udhaar to Bilal", "credit_sale", 5000, "other"],
    ["Received 3000 udhaar from customer", "udhaar_received", 3000, "other"],
    ["Paid 2000 for fabric", "cash_expense", 2000, "stock"],
    ["Paid 1200 rent share", "cash_expense", 1200, "rent"],
    ["Paid 400 for delivery", "cash_expense", 400, "delivery"],
    ["Bought 4000 cloth on udhaar", "credit_purchase", 4000, "stock"],
    ["Put 10000 own cash in business", "owner_in", 10000, "other"],
    ["Took 1500 for home", "owner_out", 1500, "other"],
  ];
  return rows.map(([text, type, amount, category], i) => ({
    id: uid(), ts: now - (rows.length - i) * 600000, text, type, amount, category,
  }));
};
const SR = typeof window !== "undefined" && (window.SpeechRecognition || window.webkitSpeechRecognition);
const emptyDraft = { id: null, text: "", type: "cash_sale", amount: 0, category: "other", manual: false };

/* ---------- App ---------- */
export default function App() {
  const [data, setData] = useState(() => {
    try { return JSON.parse(localStorage.getItem(KEY)) || { opening: 0, txs: [] }; }
    catch { return { opening: 0, txs: [] }; }
  });
  const [tab, setTab] = useState("add");
  const [lang, setLang] = useState("ur-PK");
  const [draft, setDraft] = useState(emptyDraft);
  const [listening, setListening] = useState(false);
  const [msg, setMsg] = useState("");
  const rec = useRef(null);

  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch {} }, [data]);

  const setText = (text) =>
    setDraft((d) => (d.manual ? { ...d, text } : { ...d, text, ...parseEntry(text) }));

  const toggleMic = () => {
    setMsg("");
    if (listening) { rec.current?.stop(); return; }
    if (!SR) { setMsg("Voice needs Chrome or Edge. You can type below instead."); return; }
    const r = new SR();
    r.lang = lang; r.interimResults = true; r.continuous = false;
    r.onresult = (e) => {
      let t = "";
      for (const res of e.results) t += res[0].transcript;
      setDraft((d) => ({ ...emptyDraft, text: t, ...parseEntry(t) }));
    };
    r.onerror = (e) => {
      setListening(false);
      setMsg(e.error === "not-allowed" ? "Microphone is blocked. Allow it in browser settings." :
             e.error === "no-speech" ? "Nothing heard. Tap the mic and try again." :
             "Voice error: " + e.error);
    };
    r.onend = () => setListening(false);
    rec.current = r; setListening(true); r.start();
  };

  const save = () => {
    if (!(draft.amount > 0)) { setMsg("Enter an amount greater than 0."); return; }
    const tx = { id: draft.id || uid(), ts: draft.ts || Date.now(), text: draft.text, type: draft.type, amount: Number(draft.amount), category: isExp(draft.type) ? draft.category : "other" };
    setData((d) => ({ ...d, txs: draft.id ? d.txs.map((t) => (t.id === tx.id ? tx : t)) : [tx, ...d.txs] }));
    setDraft(emptyDraft); setMsg(""); if (draft.id) setTab("history");
  };
  const remove = (id) => { if (confirm("Delete this entry?")) setData((d) => ({ ...d, txs: d.txs.filter((t) => t.id !== id) })); };
  const edit = (t) => { setDraft({ ...t, manual: true }); setTab("add"); window.scrollTo(0, 0); };

  /* Totals come only from the ledger lines */
  const L = useMemo(() => {
    const bal = { cash: 0, receivable: 0, payable: 0, income: 0, expense: 0, equity: 0 };
    let dr = 0, cr = 0, cashIn = 0, cashOut = 0;
    const cashIn_by = {}, cashOut_by = {}, exp_by = {};
    for (const t of data.txs) {
      for (const l of post(t)) {
        dr += l.dr; cr += l.cr;
        const debitNormal = ["cash", "receivable", "expense"].includes(l.acct);
        bal[l.acct] += debitNormal ? l.dr - l.cr : l.cr - l.dr;
        if (l.acct === "cash") {
          if (l.dr) { cashIn += l.dr; cashIn_by[t.type] = (cashIn_by[t.type] || 0) + l.dr; }
          if (l.cr) { cashOut += l.cr; cashOut_by[t.type] = (cashOut_by[t.type] || 0) + l.cr; }
        }
      }
      if (isExp(t.type)) exp_by[t.category] = (exp_by[t.category] || 0) + t.amount;
    }
    return { ...bal, dr, cr, cashIn, cashOut, cashIn_by, cashOut_by, exp_by, profit: bal.income - bal.expense, left: Number(data.opening || 0) + cashIn - cashOut };
  }, [data]);

  const showForm = draft.text || draft.id || draft.amount;
  const t = TYPES[draft.type];

  return (
    <div className="kh">
      <style>{CSS}</style>
      <header>
        <div>
          <h1>Roz ka Khata</h1>
          <p className="ur">روزانہ کا کھاتہ</p>
        </div>
        <div className="seg" role="group" aria-label="Language">
          <button className={lang === "ur-PK" ? "on" : ""} onClick={() => setLang("ur-PK")}>اردو</button>
          <button className={lang === "en-US" ? "on" : ""} onClick={() => setLang("en-US")}>English</button>
        </div>
      </header>

      <main>
        {tab === "add" && (
          <section>
            <div className="micwrap">
              <button className={"mic" + (listening ? " live" : "")} onClick={toggleMic} aria-label={listening ? "Stop recording" : "Start recording"}>
                <svg viewBox="0 0 24 24" width="44" height="44" fill="currentColor"><path d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V22h2v-3.08A7 7 0 0 0 19 12h-2z" /></svg>
              </button>
              <p className="hint">
                {listening ? (lang === "ur-PK" ? "سن رہا ہے… بولیں" : "Listening… speak now")
                  : lang === "ur-PK" ? "دبائیں اور اردو میں بولیں" : "Tap and speak in English"}
              </p>
              <p className="eg">{lang === "ur-PK" ? "مثال: ۹۰۰۰ کا مال کیش بیچا" : "e.g. “sold 3 suits for 9000 cash”"}</p>
            </div>

            <label className="lbl" htmlFor="said">What I heard (tap to fix any word)</label>
            <textarea id="said" dir="auto" rows={3} value={draft.text} placeholder="…or type here: paid 2000 for fabric"
              onChange={(e) => setText(e.target.value)} />
            {msg && <p className="warn" role="alert">{msg}</p>}

            {showForm && (
              <div className="card preview">
                <h2>{draft.id ? "Edit entry" : "Check and save"}</h2>
                <label className="lbl">What happened</label>
                <select value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value, manual: true })}>
                  {Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v.en} — {v.ur}</option>)}
                </select>
                <label className="lbl">Amount (Rs)</label>
                <input type="number" inputMode="decimal" value={draft.amount || ""} onChange={(e) => setDraft({ ...draft, amount: e.target.value, manual: true })} />
                {isExp(draft.type) && (<>
                  <label className="lbl">Cost type</label>
                  <select value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value, manual: true })}>
                    {Object.entries(CATS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </>)}
                <Effects type={draft.type} amount={Number(draft.amount) || 0} />
                <div className="row">
                  <button className="btn" onClick={save}>{draft.id ? "Save changes" : "Save entry"}</button>
                  <button className="btn ghost" onClick={() => { setDraft(emptyDraft); setMsg(""); }}>Cancel</button>
                </div>
              </div>
            )}

            <div className="row tools">
              <button className="btn ghost" onClick={() => setData((d) => ({ ...d, txs: [...sampleDay(), ...d.txs] }))}>Load sample day</button>
              <button className="btn ghost danger" onClick={() => confirm("Delete ALL records?") && setData({ opening: 0, txs: [] })}>Clear all</button>
            </div>
          </section>
        )}

        {tab === "history" && (
          <section>
            <h2>Transaction history <span className="ur">لین دین</span></h2>
            {data.txs.length === 0 && <p className="empty">No entries yet. Record one by voice, or load the sample day.</p>}
            {data.txs.map((x) => (
              <div className="tx" key={x.id}>
                <div className="tx-top">
                  <b>{TYPES[x.type].en}</b>
                  <span className={"amt " + (["cash_sale","credit_sale","udhaar_received","owner_in"].includes(x.type) ? "pos" : "neg")}>{rs(x.amount)}</span>
                </div>
                {x.text && <p className="said" dir="auto">{x.text}</p>}
                <p className="meta">{fmtDate(x.ts)}{isExp(x.type) ? " · " + CATS[x.category] : ""}</p>
                <Effects type={x.type} amount={x.amount} small />
                <div className="row">
                  <button className="btn small ghost" onClick={() => edit(x)}>Edit</button>
                  <button className="btn small ghost danger" onClick={() => remove(x.id)}>Delete</button>
                </div>
              </div>
            ))}
          </section>
        )}

        {tab === "pl" && (
          <section>
            <h2>Income & Expenses <span className="ur">آمدنی اور خرچے</span></h2>
            <div className="card"><Row k="Total money earned (Sales)" v={L.income} pos /></div>
            <div className="card">
              <h3>Total costs & expenses</h3>
              {Object.keys(CATS).filter((c) => L.exp_by[c]).map((c) => <Row key={c} k={CATS[c]} v={L.exp_by[c]} />)}
              {L.expense === 0 && <p className="empty">No costs yet.</p>}
              <Row k="Total costs" v={L.expense} strong neg />
            </div>
            <div className={"big " + (L.profit >= 0 ? "profit" : "loss")}>
              <span>{L.profit >= 0 ? "Net profit" : "Net loss"}</span>
              <strong>{rs(Math.abs(L.profit))}</strong>
              <small>{L.profit >= 0 ? "You earned more than you spent." : "You spent more than you earned."}</small>
            </div>
            <div className="card soft">
              <Row k="Pending Customer Udhaar (still to collect)" v={L.receivable} />
              <Row k="Unpaid supplier bills (still to pay)" v={L.payable} />
              <p className="note">Udhaar counts as earned/spent now, but money moves only when it is received/paid. See Cash tab.</p>
            </div>
          </section>
        )}

        {tab === "cash" && (
          <section>
            <h2>Cash In & Cash Out <span className="ur">نقد آمد و رفت</span></h2>
            <div className="card">
              <label className="lbl" htmlFor="open">Opening cash (Rs)</label>
              <input id="open" type="number" inputMode="decimal" value={data.opening || ""} placeholder="0"
                onChange={(e) => setData({ ...data, opening: e.target.value === "" ? 0 : Number(e.target.value) })} />
            </div>
            <div className="card">
              <h3>Cash In (received)</h3>
              {["cash_sale", "udhaar_received", "owner_in"].map((k) => L.cashIn_by[k] ? <Row key={k} k={TYPES[k].en} v={L.cashIn_by[k]} /> : null)}
              <Row k="Total Cash In" v={L.cashIn} strong pos />
            </div>
            <div className="card">
              <h3>Cash Out (paid)</h3>
              {["cash_expense", "bill_paid", "owner_out"].map((k) => L.cashOut_by[k] ? <Row key={k} k={TYPES[k].en} v={L.cashOut_by[k]} /> : null)}
              <Row k="Total Cash Out" v={L.cashOut} strong neg />
            </div>
            <div className="big cash">
              <span>Cash left in hand</span>
              <strong>{rs(L.left)}</strong>
              <small>Opening {rs(data.opening || 0)} + In {rs(L.cashIn)} − Out {rs(L.cashOut)}</small>
            </div>
            <p className="note center">Books check: debits {rs(L.dr)} = credits {rs(L.cr)} {Math.round(L.dr) === Math.round(L.cr) ? "✓" : "✗"}</p>
          </section>
        )}
      </main>

      <nav>
        {[["add", "Add", "جمع"], ["history", "History", "ہسٹری"], ["pl", "Profit", "منافع"], ["cash", "Cash", "نقد"]].map(([k, en, ur]) => (
          <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
            <span>{en}</span><small className="ur">{ur}</small>
          </button>
        ))}
      </nav>
    </div>
  );
}

function Row({ k, v, strong, pos, neg }) {
  return (
    <div className={"r" + (strong ? " strong" : "")}>
      <span>{k}</span>
      <span className={pos ? "pos" : neg ? "neg" : ""}>{rs(v)}</span>
    </div>
  );
}

/* Plain-language "where does this go" chips */
function Effects({ type, amount, small }) {
  const t = TYPES[type];
  const inc = t.cr === "income", exp = t.dr === "expense";
  const cin = t.dr === "cash", cout = t.cr === "cash";
  const chips = [];
  if (inc) chips.push(["Income +" + rs(amount), "pos"]);
  if (exp) chips.push(["Expenses +" + rs(amount), "neg"]);
  if (cin) chips.push(["Cash In +" + rs(amount), "pos"]);
  if (cout) chips.push(["Cash Out +" + rs(amount), "neg"]);
  if (type === "credit_sale") chips.push(["Pending udhaar +" + rs(amount), "mute"]);
  if (type === "udhaar_received") chips.push(["Pending udhaar −" + rs(amount), "mute"]);
  if (type === "credit_purchase") chips.push(["Unpaid bill +" + rs(amount), "mute"]);
  if (type === "bill_paid") chips.push(["Unpaid bill −" + rs(amount), "mute"]);
  if (type.startsWith("owner")) chips.push(["Profit not affected", "mute"]);
  return (
    <div className={"chips" + (small ? " small" : "")}>
      {!small && <span className="lbl">This entry goes to:</span>}
      {chips.map(([c, k]) => <span key={c} className={"chip " + k}>{c}</span>)}
    </div>
  );
}

const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600;9..144,700&family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500;600&family=Noto+Naskh+Arabic:wght@400;500;600&display=swap');
.kh{--paper:#FAF8F4;--ink:#1f2a26;--green:#2F6F5E;--green-d:#1F4A3F;--amber:#B97A2E;--card:rgba(255,255,255,.85);--line:rgba(47,111,94,.2);--go:#2F6F5E;--stop:#A8432F;--mute:#5f6b65;
 --ui:'IBM Plex Sans','Noto Naskh Arabic',system-ui,sans-serif;--serif:'Fraunces','Noto Naskh Arabic',Georgia,serif;--mono:'IBM Plex Mono','Noto Naskh Arabic',ui-monospace,monospace;
 font-family:var(--ui);color:var(--ink);min-height:100vh;max-width:520px;margin:0 auto;padding-bottom:88px;position:relative;isolation:isolate;font-size:16px}
.kh::before{content:"";position:fixed;inset:0;z-index:-1;background:
 radial-gradient(60% 45% at 12% 8%,rgba(47,111,94,.16),transparent 70%),
 radial-gradient(55% 40% at 92% 22%,rgba(185,122,46,.14),transparent 70%),
 radial-gradient(70% 50% at 20% 92%,rgba(47,111,94,.12),transparent 70%),
 radial-gradient(50% 40% at 95% 85%,rgba(185,122,46,.10),transparent 70%),#FAF8F4}
.kh *{box-sizing:border-box}
.kh .ur,.kh textarea,.kh .said,.kh select{font-family:var(--ui)}
.kh .ur,.kh .said,.kh textarea[dir=auto]{font-family:'Noto Naskh Arabic','IBM Plex Sans',serif}
.kh header{display:flex;justify-content:space-between;align-items:center;padding:16px;background:rgba(255,255,255,.7);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);border-bottom:1px solid var(--line);color:var(--ink)}
.kh h1,.kh h2,.kh h3{font-family:var(--serif);color:var(--green-d)}
.kh h1{margin:0;font-size:24px;font-weight:700;letter-spacing:-.01em}
.kh header .ur{margin:2px 0 0;font-size:15px;color:var(--amber);font-weight:600}
.kh .seg{display:flex;background:rgba(47,111,94,.1);border-radius:999px;padding:3px}
.kh .seg button{border:0;background:none;color:var(--green-d);padding:8px 14px;border-radius:999px;font:inherit;font-size:14px;font-weight:600;cursor:pointer;min-height:40px}
.kh .seg button.on{background:var(--green);color:#fff;box-shadow:0 1px 4px rgba(31,74,63,.25)}
.kh main{padding:16px}
.kh h2{font-size:20px;margin:4px 0 14px;font-weight:600}
.kh h2 .ur{font-size:14px;font-weight:500;color:var(--amber);margin-left:6px}
.kh h3{font-size:16px;margin:0 0 8px;font-weight:600}
.kh .micwrap{text-align:center;padding:10px 0 18px}
.kh .mic{width:124px;height:124px;border-radius:50%;border:0;background:var(--green);color:#fff;cursor:pointer;display:inline-grid;place-items:center;box-shadow:0 0 0 8px rgba(185,122,46,.22),0 10px 24px rgba(31,74,63,.28);transition:transform .15s}
.kh .mic:active{transform:scale(.95)}
.kh .mic.live{background:var(--stop);color:#fff;animation:pulse 1.2s infinite}
@keyframes pulse{0%{box-shadow:0 0 0 0 rgba(168,67,47,.5)}100%{box-shadow:0 0 0 28px rgba(168,67,47,0)}}
@media (prefers-reduced-motion:reduce){.kh .mic.live{animation:none;box-shadow:0 0 0 12px rgba(168,67,47,.3)}}
.kh .hint{margin:14px 0 2px;font-weight:600;font-family:var(--serif);font-size:17px;color:var(--green-d)}
.kh .eg{margin:0;color:var(--mute);font-size:14px}
.kh .lbl{display:block;font-size:13px;font-weight:600;color:var(--mute);margin:12px 0 4px}
.kh textarea,.kh input,.kh select{width:100%;padding:12px;border:1.5px solid var(--line);border-radius:12px;font:inherit;background:rgba(255,255,255,.9);color:var(--ink);min-height:48px}
.kh input[type=number]{font-family:var(--mono);font-weight:500}
.kh textarea{resize:vertical;line-height:1.8}
.kh :is(button,input,select,textarea):focus-visible{outline:3px solid var(--amber);outline-offset:2px}
.kh .card{background:var(--card);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);border:1px solid var(--line);border-radius:16px;padding:14px;margin:0 0 12px;box-shadow:0 4px 16px rgba(31,74,63,.06)}
.kh .card.soft{background:rgba(185,122,46,.09);border-color:rgba(185,122,46,.3)}
.kh .preview{border:2px solid var(--green);margin-top:14px}
.kh .preview h2{margin-top:0;font-size:18px}
.kh .row{display:flex;gap:10px;margin-top:12px}
.kh .row>*{flex:1}
.kh .btn{border:0;background:var(--green);color:#fff;padding:14px;border-radius:12px;font:inherit;font-weight:600;cursor:pointer;min-height:48px;box-shadow:0 2px 8px rgba(31,74,63,.2)}
.kh .btn:hover{background:var(--green-d)}
.kh .btn.ghost{background:rgba(255,255,255,.85);color:var(--green-d);border:1.5px solid var(--line);box-shadow:none}
.kh .btn.danger{color:var(--stop)}
.kh .btn.small{padding:8px;min-height:40px;font-size:14px}
.kh .tools{margin-top:22px}
.kh .warn{color:var(--stop);font-weight:600;margin:8px 0 0;font-size:14px}
.kh .chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px;align-items:center}
.kh .chips .lbl{margin:0 4px 0 0;width:100%}
.kh .chips.small{margin-top:8px}
.kh .chip{font-family:var(--mono);font-size:12.5px;font-weight:500;padding:4px 10px;border-radius:999px;background:rgba(47,111,94,.1)}
.kh .chip.pos{background:rgba(47,111,94,.14);color:#1c5043}
.kh .chip.neg{background:rgba(168,67,47,.12);color:#8a3321}
.kh .chip.mute{background:rgba(185,122,46,.14);color:#7a4e14}
.kh .tx{background:var(--card);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);border:1px solid var(--line);border-left:5px solid var(--amber);border-radius:14px;padding:12px 14px;margin-bottom:10px;box-shadow:0 4px 16px rgba(31,74,63,.05)}
.kh .tx-top{display:flex;justify-content:space-between;gap:8px}
.kh .tx-top b{font-family:var(--serif);font-weight:600;color:var(--green-d)}
.kh .amt{font-family:var(--mono);font-weight:600;font-variant-numeric:tabular-nums}
.kh .pos{color:var(--go)}.kh .neg{color:var(--stop)}
.kh .said{margin:6px 0 2px;font-size:15px;line-height:1.8}
.kh .meta{margin:0;font-size:13px;color:var(--mute)}
.kh .empty,.kh .note{color:var(--mute);font-size:14px}
.kh .center{text-align:center}
.kh .r{display:flex;justify-content:space-between;gap:12px;padding:9px 0;border-bottom:1px dashed var(--line)}
.kh .r>span:last-child{font-family:var(--mono);font-weight:500;font-variant-numeric:tabular-nums;white-space:nowrap}
.kh .r:last-child{border-bottom:0}
.kh .r.strong{font-weight:600;border-top:2px solid var(--green);border-bottom:0;margin-top:4px}
.kh .big{border-radius:18px;padding:20px;color:#fff;margin:0 0 12px;display:grid;gap:4px;box-shadow:0 8px 24px rgba(31,74,63,.22)}
.kh .big span{font-family:var(--serif);font-size:17px;font-weight:500}
.kh .big strong{font-family:var(--mono);font-size:32px;font-weight:600;letter-spacing:-.02em}
.kh .big small{opacity:.92;font-family:var(--mono);font-size:12.5px}
.kh .big.profit{background:var(--green)}
.kh .big.loss{background:var(--stop)}
.kh .big.cash{background:var(--green-d);border-top:4px solid var(--amber)}
.kh nav{position:fixed;bottom:0;left:50%;transform:translateX(-50%);width:100%;max-width:520px;display:grid;grid-template-columns:repeat(4,1fr);background:rgba(255,255,255,.85);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);border-top:1px solid var(--line)}
.kh nav button{border:0;background:none;padding:8px 0 10px;font:inherit;font-weight:600;color:var(--mute);cursor:pointer;display:grid;gap:0;min-height:60px;border-top:4px solid transparent}
.kh nav button small{font-size:12px;font-weight:500;line-height:1.6}
.kh nav button.on{color:var(--green-d);border-top-color:var(--amber)}
`;
