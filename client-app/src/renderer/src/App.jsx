import React, { useState, useEffect } from 'react';
import { auth, db, googleProvider, signInWithPopup, collection, addDoc, query, orderBy, onSnapshot, serverTimestamp, doc, updateDoc } from './firebase';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

function App() {
  const [user, setUser] = useState(null);
  const [records, setRecords] = useState([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState("active"); 

  // Form State
  const [customFields, setCustomFields] = useState([]);
  const [form, setForm] = useState({
    partyName: "", mobile: "", address: "", 
    amount: "", issueDate: "", maturityDate: "", notes: ""
  });

  // Tools
  const [showCalculator, setShowCalculator] = useState(false);
  const [calc, setCalc] = useState({ p: "", r: "", t: "", result: 0 });
  const [receiptItem, setReceiptItem] = useState(null);

  // --- AUTH & SYNC ---
  useEffect(() => { const unsub = onAuthStateChanged(auth, setUser); return () => unsub(); }, []);
  
  useEffect(() => {
    if (!user) return;
    const q = query(collection(db, "records"), orderBy("createdAt", "desc"));
    const unsub = onSnapshot(q, (snap) => setRecords(snap.docs.map(d => ({ id: d.id, ...d.data() }))));
    return () => unsub();
  }, [user]);

  // --- ACTIONS ---
  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.partyName) return;
    setLoading(true);
    try {
      await addDoc(collection(db, "records"), {
        ...form, uid: user.uid, status: 'active', customFields, createdAt: serverTimestamp(),
        searchKey: `${form.partyName} ${form.mobile} ${form.notes}`.toLowerCase()
      });
      setForm({ partyName: "", mobile: "", address: "", amount: "", issueDate: "", maturityDate: "", notes: "" });
      setCustomFields([]);
    } catch (e) { alert(e.message); }
    setLoading(false);
  };

  const toggleStatus = async (item) => {
    if(window.confirm("Move to " + (item.status === 'settled' ? "Active?" : "History?"))) {
      await updateDoc(doc(db, "records", item.id), { status: item.status === 'settled' ? 'active' : 'settled' });
    }
  };

  const calculateInterest = () => {
    const res = Number(calc.p) + (Number(calc.p) * Number(calc.r) * Number(calc.t)) / 100;
    setCalc({ ...calc, result: res });
  };

  // --- CSV EXPORT FUNCTION ---
  const exportToCSV = () => {
    if (!records.length) {
      alert('No records to export');
      return;
    }

    const headers = ['Party Name', 'Mobile', 'Amount', 'Issue Date', 'Maturity', 'Status'];
    const rows = records.map((row) => [
      `"${String(row.partyName ?? '').replace(/"/g, '""')}"`,
      `"${String(row.mobile ?? '').replace(/"/g, '""')}"`,
      row.amount ?? '',
      row.issueDate ?? '',
      row.maturityDate ?? '',
      (row.status || 'active').toUpperCase()
    ]);

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'SyncData_Export.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // --- PDF EXPORT FUNCTION ---
  const exportToPDF = () => {
    const doc = new jsPDF();
    doc.text("SyncData Pro - Records Report", 14, 10);
    
    const tableData = records.map(row => [
      row.partyName,
      row.mobile,
      `Rs. ${row.amount}`,
      row.issueDate,
      row.maturityDate,
      row.status.toUpperCase()
    ]);

    autoTable(doc, {
      head: [['Party Name', 'Mobile', 'Amount', 'Issue Date', 'Maturity', 'Status']],
      body: tableData,
      startY: 20,
    });

    doc.save('SyncData_Export.pdf');
  };

  const filtered = records
    .filter(r => (r.status || 'active') === tab)
    .filter(r => !searchTerm || (r.searchKey || "").includes(searchTerm.toLowerCase()));

  const totalAmount = filtered.reduce((sum, r) => {
    const amt = Number(r.amount || 0);
    return sum + (Number.isFinite(amt) ? amt : 0);
  }, 0);

  // --- LOGIN SCREEN ---
  if (!user) return (
    <div className="h-screen flex items-center justify-center bg-[#0F172A] text-white">
      <div className="text-center space-y-6 animate-fade-in p-10 bg-slate-800 rounded-2xl border border-slate-700 shadow-2xl">
        <h1 className="text-4xl font-bold">SyncData <span className="text-blue-500">Pro</span></h1>
        <button onClick={() => signInWithPopup(auth, googleProvider)} className="px-8 py-3 bg-white text-slate-900 font-bold rounded-xl hover:scale-105 transition">
          Sign In with Google
        </button>
      </div>
    </div>
  );

  // --- MAIN APP (EXCEL UI) ---
  return (
    <div className="h-screen flex flex-col bg-slate-50 text-slate-900 font-sans selection:bg-blue-100">
      
      {/* HEADER */}
      <div className="h-14 bg-white border-b border-slate-200 flex items-center justify-between px-6 shadow-sm z-20">
        <div className="flex items-center gap-2 font-bold text-lg text-slate-800">
          <div className="w-6 h-6 bg-blue-600 rounded flex items-center justify-center text-white text-xs">S</div>
          SyncData
        </div>
        <div className="flex items-center gap-3">
           <button onClick={() => setShowCalculator(true)} className="px-3 py-1.5 bg-slate-100 text-xs font-bold rounded hover:bg-slate-200">🧮 Calculator</button>
           <button onClick={exportToCSV} className="px-3 py-1.5 bg-emerald-50 text-emerald-700 text-xs font-bold rounded hover:bg-emerald-100">📤 Export CSV</button>
           <button onClick={exportToPDF} className="px-3 py-1.5 bg-red-50 text-red-600 text-xs font-bold rounded hover:bg-red-100">📄 Export PDF</button>
           <button onClick={() => signOut(auth)} className="text-xs font-bold text-slate-500 hover:text-slate-700">LOGOUT</button>
        </div>
      </div>

      <div className="flex-1 flex overflow-hidden">
        
        {/* LEFT: FORM SIDEBAR */}
        <div className="w-[320px] bg-white border-r border-slate-200 flex flex-col z-10 overflow-y-auto shadow-lg">
          <div className="p-4 bg-slate-50 border-b border-slate-100"><h2 className="text-xs font-bold text-slate-400 uppercase">New Entry</h2></div>
          <form onSubmit={handleSave} className="p-4 flex flex-col gap-3">
            <input required placeholder="Party Name" className="input-excel font-bold" value={form.partyName} onChange={e => setForm({...form, partyName: e.target.value})} />
            <input placeholder="Mobile" type="tel" className="input-excel font-mono" value={form.mobile} onChange={e => setForm({...form, mobile: e.target.value})} />
            <input placeholder="Address" className="input-excel" value={form.address} onChange={e => setForm({...form, address: e.target.value})} />
            
            <div className="p-3 bg-blue-50 rounded-lg border border-blue-100 mt-1">
              <label className="text-[10px] font-bold text-blue-400 uppercase">Amount (₹)</label>
              <input required type="number" placeholder="0.00" className="w-full bg-transparent font-mono font-bold text-lg outline-none text-slate-700" value={form.amount} onChange={e => setForm({...form, amount: e.target.value})} />
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div><span className="text-slate-400 block mb-1">Issue</span><input type="date" className="input-excel" value={form.issueDate} onChange={e => setForm({...form, issueDate: e.target.value})} /></div>
              <div><span className="text-slate-400 block mb-1">Maturity</span><input type="date" className="input-excel" value={form.maturityDate} onChange={e => setForm({...form, maturityDate: e.target.value})} /></div>
            </div>

            {/* Dynamic Fields */}
            <div className="pt-2">
               <div className="flex justify-between mb-1"><span className="text-[10px] font-bold text-slate-400 uppercase">Extras</span><button type="button" onClick={() => setCustomFields([...customFields, {label:'', value:''}])} className="text-[10px] text-blue-500 font-bold">+ Field</button></div>
               {customFields.map((f, i) => (
                 <div key={i} className="flex gap-1 mb-1"><input placeholder="Label" className="input-excel w-1/3 text-xs" value={f.label} onChange={e=>{const n=[...customFields];n[i].label=e.target.value;setCustomFields(n)}}/><input placeholder="Value" className="input-excel flex-1 text-xs" value={f.value} onChange={e=>{const n=[...customFields];n[i].value=e.target.value;setCustomFields(n)}}/></div>
               ))}
            </div>

            <button disabled={loading} className="py-2.5 bg-slate-900 text-white text-sm font-bold rounded-lg shadow hover:bg-slate-800 transition mt-2">{loading ? "Saving..." : "Save Record"}</button>
          </form>
        </div>

        {/* RIGHT: EXCEL GRID */}
        <div className="flex-1 flex flex-col bg-slate-50/50 overflow-hidden">
          <div className="px-5 py-3 flex justify-between items-center bg-white border-b border-slate-200">
            <div className="flex items-center gap-3">
              <div className="flex bg-slate-100 rounded p-1">
                <button
                  onClick={() => setTab('active')}
                  className={`px-3 py-1 text-xs font-bold rounded ${tab === 'active' ? 'bg-white shadow' : ''}`}
                >
                  Active
                </button>
                <button
                  onClick={() => setTab('settled')}
                  className={`px-3 py-1 text-xs font-bold rounded ${tab === 'settled' ? 'bg-white shadow' : ''}`}
                >
                  History
                </button>
              </div>
              <div className="text-[11px] text-slate-500">
                {filtered.length} record{filtered.length === 1 ? '' : 's'} • Total Rs.{' '}
                {totalAmount.toLocaleString()}
              </div>
            </div>
            <input className="input-excel w-64" placeholder="Search..." value={searchTerm} onChange={e => setSearchTerm(e.target.value)} />
          </div>

          <div className="flex-1 overflow-auto">
            <table className="w-full text-left text-sm border-collapse">
              <thead className="bg-slate-50 text-slate-500 text-[10px] font-extrabold uppercase sticky top-0 z-10 shadow-sm">
                <tr><th className="px-5 py-3">Party</th><th className="px-5 py-3 text-right">Amount</th><th className="px-5 py-3">Dates</th><th className="px-5 py-3">Extras</th><th className="px-5 py-3 text-center">Actions</th></tr>
              </thead>
              <tbody className="bg-white divide-y divide-slate-100">
                {filtered.map((r) => (
                  <tr key={r.id} className="hover:bg-blue-50/30 group">
                    <td className="px-5 py-3"><div className="font-bold">{r.partyName}</div><div className="text-xs text-slate-400 font-mono">{r.mobile}</div></td>
                    <td className="px-5 py-3 text-right font-mono font-bold text-slate-700">Rs. {Number(r.amount).toLocaleString()}</td>
                    <td className="px-5 py-3 text-xs text-slate-500">Is: {r.issueDate}<br/><span className={r.maturityDate && new Date(r.maturityDate)<new Date()?'text-red-500 font-bold':''}>Ma: {r.maturityDate}</span></td>
                    <td className="px-5 py-3 text-xs">{r.customFields?.map(f=><span className="mr-2 bg-slate-100 px-1 rounded border border-slate-200" key={f.label}>{f.label}: {f.value}</span>)}</td>
                    <td className="px-5 py-3 text-center opacity-40 group-hover:opacity-100 transition">
                      <button onClick={()=>setReceiptItem(r)} className="hover:text-blue-600 mr-3" title="Print">🖨️</button>
                      <button onClick={()=>toggleStatus(r)} className="hover:text-green-600" title="Status">✓</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* MODALS */}
      {showCalculator && (
        <div className="fixed inset-0 bg-black/20 flex items-center justify-center z-50 backdrop-blur-sm">
          <div className="bg-white p-5 rounded-xl shadow-2xl w-72">
            <div className="flex justify-between mb-4"><h3 className="font-bold">Calculator</h3><button onClick={()=>setShowCalculator(false)} className="text-red-500 font-bold">✕</button></div>
            <div className="space-y-2"><input type="number" placeholder="Principal" className="input-excel" onChange={e=>setCalc({...calc, p:e.target.value})}/><div className="flex gap-2"><input type="number" placeholder="Rate" className="input-excel" onChange={e=>setCalc({...calc, r:e.target.value})}/><input type="number" placeholder="Time" className="input-excel" onChange={e=>setCalc({...calc, t:e.target.value})}/></div><button onClick={calculateInterest} className="w-full py-2 bg-blue-600 text-white font-bold rounded">Result: {calc.result}</button></div>
          </div>
        </div>
      )}
      
      {receiptItem && (
        <div className="fixed inset-0 bg-white z-[100] flex flex-col p-10">
          <div className="no-print absolute top-5 right-5 flex gap-2"><button onClick={()=>window.print()} className="bg-blue-600 text-white px-4 py-2 rounded font-bold">PRINT</button><button onClick={()=>setReceiptItem(null)} className="bg-red-500 text-white px-4 py-2 rounded font-bold">CLOSE</button></div>
          <div className="border-4 border-slate-800 p-10 h-full max-w-3xl mx-auto w-full flex flex-col">
             <h1 className="text-4xl font-serif font-bold text-center border-b-2 border-slate-800 pb-5 mb-10">PAYMENT RECEIPT</h1>
             <div className="flex-1 font-serif text-xl space-y-6">
               <p>Received from <strong>{receiptItem.partyName}</strong> (Ph: {receiptItem.mobile}),</p>
               <p>The sum of <span className="bg-slate-100 px-3 py-1 font-bold">Rs. {Number(receiptItem.amount).toLocaleString()}</span></p>
               <p className="text-base text-slate-500">Transaction Date: {receiptItem.issueDate}</p>
             </div>
             <div className="flex justify-between mt-10 border-t border-slate-400 pt-5"><p>Authorized Signatory</p><p>Customer Signature</p></div>
          </div>
        </div>
      )}

      <style>{`
        .input-excel {
          width: 100%;
          background-color: #f8fafc;
          border: 1px solid #e2e8f0;
          border-radius: 0.5rem;
          padding: 0.375rem 0.5rem;
          font-size: 0.875rem;
          outline: none;
          transition: border-color 150ms ease, background-color 150ms ease, box-shadow 150ms ease;
        }

        .input-excel:focus {
          border-color: #3b82f6;
          background-color: #ffffff;
          box-shadow: 0 0 0 1px rgba(59, 130, 246, 0.25);
        }

        @media print {
          .no-print {
            display: none;
          }
        }
      `}</style>
    </div>
  );
}

export default App;