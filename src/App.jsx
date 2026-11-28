import { useState, useMemo, useCallback } from "react";
import { BrowserProvider, Contract, parseEther, formatEther } from "ethers"; // npm i ethers@6

// ====== ตั้งค่า: ใส่ address ของ Contract ที่ deploy บน Sepolia ======
const CONTRACT_ADDRESS = "0x27136725614034e70f83c8EFD43DCb3d11159738";
const ETHERSCAN = "https://sepolia.etherscan.io";

const ABI = [
  "function jobCount() view returns (uint256)",
  "function arbitrator() view returns (address)",
  "function jobs(uint256) view returns (address client,address freelancer,string title,string description,uint256 amount,uint256 deadline,string deliverable,uint8 status)",
  "function createContract(string title,string description,uint256 amount,uint256 deadline,address freelancer) returns (uint256)",
  "function depositPayment(uint256 id) payable",
  "function submitWork(uint256 id,string deliverable)",
  "function approveAndRelease(uint256 id)",
  "function raiseDispute(uint256 id)",
  "function resolveDispute(uint256 id,bool payFreelancer)",
  "event JobCreated(uint256 indexed id,address client,address freelancer,uint256 amount)",
  "event Funded(uint256 indexed id,uint256 amount)",
  "event WorkSubmitted(uint256 indexed id,string deliverable)",
  "event PaymentReleased(uint256 indexed id,address to,uint256 amount)",
  "event DisputeRaised(uint256 indexed id,address by)",
  "event DisputeResolved(uint256 indexed id,bool paidFreelancer)",
];

const STATUS = ["สร้างสัญญาแล้ว", "ฝากเงินแล้ว", "ส่งงานแล้ว", "เสร็จสมบูรณ์", "มีข้อพิพาท", "ตัดสินแล้ว"];
const short = (a) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "");
const same = (a, b) => a && b && a.toLowerCase() === b.toLowerCase();

export default function App() {
  const [account, setAccount] = useState("");
  const [signer, setSigner] = useState(null);
  const [arbitrator, setArbitrator] = useState("");
  const [jobs, setJobs] = useState([]);
  const [history, setHistory] = useState([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null); // {type, text, hash}
  const [form, setForm] = useState({ title: "", description: "", amount: "", deadline: "", freelancer: "" });
  const [deliverable, setDeliverable] = useState({});

  const contract = useMemo(() => (signer ? new Contract(CONTRACT_ADDRESS, ABI, signer) : null), [signer]);

  const loadAll = useCallback(async (c) => {
    const count = Number(await c.jobCount());
    const list = [];
    for (let i = 1; i <= count; i++) {
      const j = await c.jobs(i);
      list.push({
        id: i, client: j.client, freelancer: j.freelancer, title: j.title, description: j.description,
        amount: j.amount, deadline: Number(j.deadline), deliverable: j.deliverable, status: Number(j.status),
      });
    }
    setJobs(list.reverse());

    const names = ["JobCreated", "Funded", "WorkSubmitted", "PaymentReleased", "DisputeRaised", "DisputeResolved"];
    const logs = [];
    for (const n of names) {
      const ev = await c.queryFilter(c.filters[n]());
      ev.forEach((e) => logs.push({ name: n, id: Number(e.args[0]), hash: e.transactionHash, block: e.blockNumber }));
    }
    setHistory(logs.sort((a, b) => b.block - a.block));
  }, []);

  async function connect() {
    if (!window.ethereum) return setMsg({ type: "err", text: "ไม่พบ MetaMask กรุณาติดตั้งก่อน" });
    try {
      const provider = new BrowserProvider(window.ethereum);
      const s = await provider.getSigner();
      const c = new Contract(CONTRACT_ADDRESS, ABI, s);
      setSigner(s);
      setAccount(await s.getAddress());
      setArbitrator(await c.arbitrator());
      await loadAll(c);
    } catch (e) {
      setMsg({ type: "err", text: e.shortMessage || e.message });
    }
  }

  async function run(label, fn) {
    setBusy(true);
    setMsg({ type: "info", text: `${label}: รอยืนยันใน MetaMask…` });
    try {
      const tx = await fn();
      setMsg({ type: "info", text: `${label}: กำลังรอ block…`, hash: tx.hash });
      await tx.wait();
      setMsg({ type: "ok", text: `${label} สำเร็จ`, hash: tx.hash });
      await loadAll(contract);
    } catch (e) {
      setMsg({ type: "err", text: e.reason || e.shortMessage || e.message });
    }
    setBusy(false);
  }

  const create = (e) => {
    e.preventDefault();
    const dl = Math.floor(new Date(form.deadline).getTime() / 1000);
    run("สร้างสัญญา", () =>
      contract.createContract(form.title, form.description, parseEther(form.amount), dl, form.freelancer)
    ).then(() => setForm({ title: "", description: "", amount: "", deadline: "", freelancer: "" }));
  };

  const actions = (j) => {
    const isClient = same(account, j.client);
    const isFree = same(account, j.freelancer);
    const isArb = same(account, arbitrator);
    const out = [];
    if (isClient && j.status === 0)
      out.push(<button key="d" disabled={busy} onClick={() => run("ฝากเงิน", () => contract.depositPayment(j.id, { value: j.amount }))}>ฝากเงิน {formatEther(j.amount)} ETH</button>);
    if (isFree && j.status === 1)
      out.push(
        <span key="s" className="row">
          <input placeholder="URL หรือ Hash ของงาน" value={deliverable[j.id] || ""} onChange={(e) => setDeliverable({ ...deliverable, [j.id]: e.target.value })} />
          <button disabled={busy || !deliverable[j.id]} onClick={() => run("ส่งงาน", () => contract.submitWork(j.id, deliverable[j.id]))}>ส่งงาน</button>
        </span>
      );
    if (isClient && j.status === 2)
      out.push(<button key="a" disabled={busy} onClick={() => run("อนุมัติและจ่ายเงิน", () => contract.approveAndRelease(j.id))}>อนุมัติและจ่ายเงิน</button>);
    if ((isClient || isFree) && (j.status === 1 || j.status === 2))
      out.push(<button key="x" className="ghost" disabled={busy} onClick={() => run("แจ้งข้อพิพาท", () => contract.raiseDispute(j.id))}>แจ้งข้อพิพาท</button>);
    if (isArb && j.status === 4)
      out.push(
        <span key="r" className="row">
          <button disabled={busy} onClick={() => run("ตัดสิน: จ่ายฟรีแลนซ์", () => contract.resolveDispute(j.id, true))}>จ่ายฟรีแลนซ์</button>
          <button className="ghost" disabled={busy} onClick={() => run("ตัดสิน: คืนเงินผู้จ้าง", () => contract.resolveDispute(j.id, false))}>คืนเงินผู้จ้าง</button>
        </span>
      );
    return out;
  };

  return (
    <div className="app">
      <style>{css}</style>

      <header>
        <div>
          <h1>DigitalWork Escrow</h1>
          <p>จ้างงานฟรีแลนซ์ ชำระเงินตามผลงาน ผ่าน Smart Contract</p>
        </div>
        {account ? (
          <div className="acct"><b>{short(account)}</b>{same(account, arbitrator) && <span className="tag">ผู้ไกล่เกลี่ย</span>}</div>
        ) : (
          <button onClick={connect}>เชื่อมต่อ MetaMask</button>
        )}
      </header>

      {msg && (
        <div className={`msg ${msg.type}`}>
          {msg.text}
          {msg.hash && <> · <a href={`${ETHERSCAN}/tx/${msg.hash}`} target="_blank" rel="noreferrer">Tx {short(msg.hash)}</a></>}
        </div>
      )}

      {account && (
        <main>
          <section className="panel">
            <h2>สร้างสัญญาจ้างงาน</h2>
            <form onSubmit={create}>
              <label>ชื่อโครงการ<input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
              <label>รายละเอียดงาน<textarea required rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
              <div className="two">
                <label>ค่าจ้าง (ETH)<input required type="number" step="any" min="0" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></label>
                <label>กำหนดส่ง<input required type="date" value={form.deadline} onChange={(e) => setForm({ ...form, deadline: e.target.value })} /></label>
              </div>
              <label>Wallet ของฟรีแลนซ์<input required pattern="0x[a-fA-F0-9]{40}" placeholder="0x…" value={form.freelancer} onChange={(e) => setForm({ ...form, freelancer: e.target.value })} /></label>
              <button disabled={busy}>สร้างสัญญา</button>
            </form>
          </section>

          <section className="panel wide">
            <h2>งานทั้งหมด</h2>
            {jobs.length === 0 && <p className="muted">ยังไม่มีงาน สร้างสัญญาแรกได้ที่ฟอร์มด้านซ้าย</p>}
            {jobs.map((j) => (
              <article key={j.id} className="job">
                <div className="top">
                  <h3>#{j.id} {j.title}</h3>
                  <span className={`st s${j.status}`}>{STATUS[j.status]}</span>
                </div>
                <p>{j.description}</p>
                <dl>
                  <div><dt>ค่าจ้าง</dt><dd>{formatEther(j.amount)} ETH</dd></div>
                  <div><dt>กำหนดส่ง</dt><dd>{new Date(j.deadline * 1000).toLocaleDateString("th-TH")}</dd></div>
                  <div><dt>ผู้จ้าง</dt><dd>{short(j.client)}{same(account, j.client) && " (คุณ)"}</dd></div>
                  <div><dt>ฟรีแลนซ์</dt><dd>{short(j.freelancer)}{same(account, j.freelancer) && " (คุณ)"}</dd></div>
                </dl>
                {j.deliverable && <p className="deliv">งานที่ส่ง: {j.deliverable}</p>}
                <div className="actions">{actions(j)}</div>
              </article>
            ))}
          </section>

          <section className="panel wide">
            <h2>ประวัติธุรกรรม</h2>
            {history.length === 0 && <p className="muted">ยังไม่มีธุรกรรม</p>}
            <table>
              <tbody>
                {history.map((h, i) => (
                  <tr key={i}>
                    <td>{h.name}</td>
                    <td>งาน #{h.id}</td>
                    <td>block {h.block}</td>
                    <td><a href={`${ETHERSCAN}/tx/${h.hash}`} target="_blank" rel="noreferrer">{short(h.hash)}</a></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </main>
      )}
    </div>
  );
}

const css = `
:root{--bg:#f3f5f2;--ink:#17231d;--mute:#5d6b63;--card:#fff;--line:#d5ddd7;--accent:#0f6b4f;--warn:#b4531a;--err:#a12a2a}
@media (prefers-color-scheme:dark){:root{--bg:#101713;--ink:#e6efe9;--mute:#97a79d;--card:#18221c;--line:#2b3a31;--accent:#4cc79b;--warn:#e69a62;--err:#e57b7b}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font-family:"Noto Sans Thai","Sarabun",system-ui,sans-serif;line-height:1.6}
.app{max-width:1080px;margin:0 auto;padding:24px 16px 64px}
header{display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap;padding-bottom:20px;border-bottom:2px solid var(--ink);margin-bottom:20px}
h1{margin:0;font-size:1.9rem;letter-spacing:-.01em}
header p{margin:2px 0 0;color:var(--mute)}
h2{margin:0 0 12px;font-size:1.15rem}
h3{margin:0;font-size:1.05rem}
button{background:var(--accent);color:#fff;border:0;border-radius:6px;padding:8px 14px;font:inherit;cursor:pointer}
button.ghost{background:transparent;color:var(--ink);border:1px solid var(--line)}
button:disabled{opacity:.5;cursor:not-allowed}
button:focus-visible,input:focus-visible,textarea:focus-visible,a:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.acct{display:flex;gap:8px;align-items:center}
.tag{background:var(--warn);color:#fff;border-radius:4px;padding:0 8px;font-size:.8rem}
.msg{padding:10px 14px;border-left:4px solid var(--accent);background:var(--card);margin-bottom:16px}
.msg.err{border-color:var(--err)}.msg.ok{border-color:var(--accent)}.msg.info{border-color:var(--warn)}
a{color:var(--accent)}
main{display:grid;grid-template-columns:minmax(0,360px) minmax(0,1fr);gap:20px;align-items:start}
.panel{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:18px}
.panel.wide{grid-column:2}
.panel:first-child{grid-row:span 2}
form{display:grid;gap:12px}
label{display:grid;gap:4px;font-size:.92rem;color:var(--mute)}
input,textarea{font:inherit;color:var(--ink);background:var(--bg);border:1px solid var(--line);border-radius:6px;padding:8px}
.two{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.job{border-top:1px solid var(--line);padding:14px 0}
.job:first-of-type{border-top:0}
.top{display:flex;justify-content:space-between;gap:8px;align-items:center}
.st{font-size:.82rem;padding:2px 10px;border-radius:99px;border:1px solid var(--line);white-space:nowrap}
.s3{background:var(--accent);color:#fff;border-color:var(--accent)}
.s4{border-color:var(--err);color:var(--err)}
dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px;margin:8px 0}
dt{font-size:.8rem;color:var(--mute)}dd{margin:0;font-weight:600;word-break:break-all}
.deliv{word-break:break-all;color:var(--mute);font-size:.92rem}
.actions,.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.actions{margin-top:8px}
.muted{color:var(--mute)}
table{width:100%;border-collapse:collapse;font-size:.92rem}
td{padding:6px 8px;border-top:1px solid var(--line)}
@media(max-width:820px){main{grid-template-columns:1fr}.panel.wide{grid-column:1}.panel:first-child{grid-row:auto}}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}
`;
