async function carregarPipeline() {
    const r = await fetch("/api/planner");
    const dados = await r.json();

    const colunas = {
        "Backlog": document.getElementById("pipe-backlog"),
        "Em Execução": document.getElementById("pipe-execucao"),
        "Concluído": document.getElementById("pipe-concluido")
    };

    Object.values(colunas).forEach(c => c.innerHTML = "");

    dados.forEach(p => {
        const card = document.createElement("div");
        card.className = "pipe-card";
        card.style.borderLeftColor = coresTipo[p.tipo] || "#38bdf8";
        card.innerHTML = `
            <div class="font-bold">${p.demanda}</div>
            <div class="text-xs text-gray-400">${p.responsavel || ""}</div>
            <span class="tag" style="background:${coresTipo[p.tipo]}">${p.tipo}</span>
        `;

        colunas[p.status].appendChild(card);
    });
}

carregarPipeline();

