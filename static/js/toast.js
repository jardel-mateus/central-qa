function toast(msg, tipo="info"){
  const c = document.createElement("div");
  c.className = "fixed bottom-4 right-4 bg-slate-800 text-white border border-green-500 p-3 rounded shadow-lg animate-fade";
  c.textContent = msg;
  document.body.appendChild(c);
  setTimeout(()=>c.remove(),4000);
}
