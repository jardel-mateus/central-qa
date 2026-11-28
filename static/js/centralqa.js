// Central QA JS — funções compartilhadas entre módulos

console.log("⚙️ Central QA v16 carregado com sucesso!");

// 🌙 Tema dinâmico
function toggleTheme() {
  const body = document.body;
  body.classList.toggle("light");
  localStorage.setItem("tema", body.classList.contains("light") ? "light" : "dark");
}

document.addEventListener("DOMContentLoaded", () => {
  const saved = localStorage.getItem("tema");
  if (saved === "light") document.body.classList.add("light");
});

// 🧠 Função IA genérica
async function enviarParaIA(prompt, rota="/api/ia_gerar_casos") {
  try {
    const res = await fetch(rota, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt })
    });
    const txt = await res.text();
    return txt;
  } catch (e) {
    console.error("Erro ao enviar IA:", e);
    return "⚠️ Erro na comunicação com IA.";
  }
}

// 📤 Exportar CSV
async function exportarCSV() {
  const res = await fetch("/api/exportar_csv");
  if (!res.ok) return alert("❌ Erro ao exportar CSV");
  const blob = await res.blob();
  const link = document.createElement("a");
  link.href = window.URL.createObjectURL(blob);
  link.download = "dados_central_qa.csv";
  link.click();
}

// 📊 Atualizar Dashboard
async function atualizarDashboard() {
  try {
    const res = await fetch("/api/dashboard");
    const data = await res.json();
    console.log("📈 Dashboard atualizado:", data);
  } catch (err) {
    console.error("Erro no dashboard:", err);
  }
}

// 🔄 Importar planilha
async function importarPlanilha(input) {
  const form = new FormData();
  form.append("arquivo", input.files[0]);
  const res = await fetch("/importar_planilha", { method: "POST", body: form });
  if (res.ok) alert("✅ Planilha importada com sucesso!");
  else alert("⚠️ Falha ao importar planilha.");
}

// 🎨 Notificações toast simples
function showToast(msg, tipo="info") {
  const c = document.createElement("div");
  c.textContent = msg;
  c.className = `fixed bottom-4 right-4 px-4 py-2 rounded shadow-lg text-white z-50 ${
    tipo === "erro" ? "bg-red-500" :
    tipo === "ok" ? "bg-green-500" :
    "bg-blue-500"
  }`;
  document.body.appendChild(c);
  setTimeout(() => c.remove(), 3000);
}
