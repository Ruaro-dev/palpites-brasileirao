// ===== Configuração do Supabase (chave pública "anon": é seguro ficar no front-end) =====
const SUPABASE_URL = "https://dwpysyeihmzdbqdokklz.supabase.co";
const SUPABASE_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImR3cHlzeWVpaG16ZGJxZG9ra2x6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYyMDc0OTYsImV4cCI6MjExMTc4MzQ5Nn0._L_ZJ533Zu-AXfAlpUyqtj7srLBkXFEflCuYCYUD1hA";

// ===== Estado =====
let token = localStorage.getItem("palpites_token") || null;
let usuario = null; // { nome, is_admin }
let rodadas = []; // [{ id, numero, partidas: [...] }]
let modoAuth = "entrar";
let rascunho = {}; // palpites escolhidos mas ainda não confirmados: { partidaId: "M"|"E"|"V" }

const $ = (id) => document.getElementById(id);

// ===== Utilitários =====
async function rpc(nome, params = {}) {
  const resp = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${nome}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
    },
    body: JSON.stringify(params),
  });
  const texto = await resp.text();
  const dados = texto ? JSON.parse(texto) : null;
  if (!resp.ok) {
    throw new Error((dados && (dados.message || dados.error)) || "Erro ao falar com o servidor");
  }
  return dados;
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

let toastTimer;
function aviso(msg, erro = false) {
  const t = $("toast");
  t.textContent = msg;
  t.className = "toast" + (erro ? " erro" : "");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add("hidden"), 3500);
}

function formatarData(iso) {
  if (!iso) return "Sem data definida";
  return new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

function partidaEncerrada(p) {
  return p.resultado !== null || (p.data_hora && new Date(p.data_hora) <= new Date());
}

// ===== Autenticação =====
function salvarSessao(dados) {
  token = dados.token;
  localStorage.setItem("palpites_token", token);
  usuario = { nome: dados.nome, is_admin: dados.is_admin };
}

function limparSessao() {
  token = null;
  usuario = null;
  rascunho = {};
  localStorage.removeItem("palpites_token");
}

document.querySelectorAll(".aba").forEach((btn) => {
  btn.addEventListener("click", () => {
    modoAuth = btn.dataset.modo;
    document.querySelectorAll(".aba").forEach((b) => b.classList.toggle("ativa", b === btn));
    $("auth-enviar").textContent = modoAuth === "entrar" ? "Entrar" : "Criar conta";
    $("auth-senha").autocomplete = modoAuth === "entrar" ? "current-password" : "new-password";
  });
});

$("form-auth").addEventListener("submit", async (e) => {
  e.preventDefault();
  const botao = $("auth-enviar");
  botao.disabled = true;
  try {
    const dados = await rpc(modoAuth === "entrar" ? "entrar" : "registrar", {
      p_nome: $("auth-nome").value,
      p_senha: $("auth-senha").value,
    });
    salvarSessao(dados);
    $("form-auth").reset();
    await iniciarApp();
  } catch (err) {
    aviso(err.message, true);
  } finally {
    botao.disabled = false;
  }
});

$("btn-sair").addEventListener("click", async () => {
  try { if (token) await rpc("sair", { p_token: token }); } catch (_) { /* ignora */ }
  limparSessao();
  mostrarAuth();
});

function mostrarAuth() {
  $("tela-auth").classList.remove("hidden");
  $("tela-app").classList.add("hidden");
  $("usuario-box").classList.add("hidden");
}

// ===== App =====
async function iniciarApp() {
  $("tela-auth").classList.add("hidden");
  $("tela-app").classList.remove("hidden");
  $("usuario-box").classList.remove("hidden");
  $("usuario-nome").textContent = usuario.nome;
  $("badge-admin").classList.toggle("hidden", !usuario.is_admin);
  $("menu-admin").classList.toggle("hidden", !usuario.is_admin);
  await carregarRodadas();
  mostrarTela("palpites");
}

document.querySelectorAll(".menu-btn").forEach((btn) => {
  btn.addEventListener("click", () => mostrarTela(btn.dataset.tela));
});

function mostrarTela(nome) {
  document.querySelectorAll(".menu-btn").forEach((b) => b.classList.toggle("ativo", b.dataset.tela === nome));
  ["palpites", "ranking", "admin"].forEach((t) => $("tela-" + t).classList.toggle("hidden", t !== nome));
  if (nome === "ranking") carregarRanking();
}

async function carregarRodadas() {
  rodadas = await rpc("listar_rodadas", { p_token: token });

  // Rodada padrão: a primeira que ainda tem partida sem resultado; senão, a última
  const selAtual = $("sel-rodada-palpites").value;
  const aberta = rodadas.find((r) => r.partidas.some((p) => p.resultado === null));
  const padrao = selAtual || String((aberta || rodadas[rodadas.length - 1] || {}).id || "");

  const opcoes = rodadas.map((r) => `<option value="${r.id}">Rodada ${r.numero}</option>`).join("");
  $("sel-rodada-palpites").innerHTML = opcoes || '<option value="">Nenhuma rodada</option>';
  if (padrao) $("sel-rodada-palpites").value = padrao;

  $("sel-ranking").innerHTML =
    '<option value="">Geral (todas as rodadas)</option>' +
    rodadas.map((r) => `<option value="${r.id}">Rodada ${r.numero}</option>`).join("");

  $("partida-rodada").innerHTML = opcoes;

  renderPalpites();
  if (usuario && usuario.is_admin) renderAdmin();
}

// ===== Palpites =====
$("sel-rodada-palpites").addEventListener("change", renderPalpites);

function renderPalpites() {
  const rodada = rodadas.find((r) => String(r.id) === $("sel-rodada-palpites").value);
  const box = $("lista-palpites");
  if (!rodada) {
    box.innerHTML = '<p class="dica">Ainda não há rodadas cadastradas. Volte mais tarde!</p>';
    return;
  }
  if (rodada.partidas.length === 0) {
    box.innerHTML = '<p class="dica">Essa rodada ainda não tem partidas.</p>';
    return;
  }

  const abertas = rodada.partidas.filter((p) => !p.meu_palpite && !partidaEncerrada(p)).length;
  const pendentes = rodada.partidas.filter((p) => !p.meu_palpite && !partidaEncerrada(p) && rascunho[p.id]).length;
  const barra = abertas
    ? `<div class="barra-confirmar">
        <button class="btn" id="btn-confirmar" ${pendentes === abertas ? "" : "disabled"}>Confirmar todos os palpites</button>
        <p class="dica">${
          pendentes === abertas
            ? "Tudo escolhido! Depois de confirmar, os palpites não podem ser alterados."
            : `Escolha o palpite de todos os jogos para confirmar (faltam ${abertas - pendentes}). Até confirmar, você pode trocar.`
        }</p>
      </div>`
    : "";

  box.innerHTML = rodada.partidas
    .map((p) => {
      const encerrada = partidaEncerrada(p);
      const finalizada = p.resultado !== null;
      const placar = finalizada ? `<span class="placar">${p.gols_mandante} x ${p.gols_visitante}</span>` : "x";

      const confirmado = !!p.meu_palpite;
      const escolha = confirmado ? p.meu_palpite : rascunho[p.id];
      const bloqueado = encerrada || confirmado;

      const botoes = [
        ["M", p.mandante],
        ["E", "Empate"],
        ["V", p.visitante],
      ]
        .map(([cod, rotulo]) => {
          let cls = "opcao";
          if (escolha === cod) cls += confirmado ? " sel" : " rasc";
          if (finalizada && confirmado && p.meu_palpite === cod) cls += p.meu_palpite === p.resultado ? " certo" : " errado";
          return `<button class="${cls}" data-partida="${p.id}" data-palpite="${cod}" ${bloqueado ? "disabled" : ""}>${esc(rotulo)}</button>`;
        })
        .join("");

      let status = "";
      if (finalizada) {
        if (!p.meu_palpite) status = '<div class="status neutro">Você não palpitou nessa partida</div>';
        else if (p.meu_palpite === p.resultado) status = '<div class="status acertou">✔ Você acertou! +1 ponto</div>';
        else status = '<div class="status errou">✘ Você errou</div>';
      } else if (encerrada) {
        status = '<div class="status neutro">Palpites encerrados — aguardando resultado</div>';
      } else if (confirmado) {
        status = '<div class="status neutro">🔒 Palpite confirmado</div>';
      } else if (rascunho[p.id]) {
        status = '<div class="status neutro">Palpite escolhido — falta confirmar</div>';
      } else {
        status = '<div class="status neutro">Escolha seu palpite</div>';
      }

      const verOutros = finalizada
        ? `<div class="palpites-outros"><button class="btn btn-claro btn-peq" data-ver="${p.id}">Ver palpites de todos</button><div id="outros-${p.id}"></div></div>`
        : "";

      return `<div class="partida">
        <div class="partida-info"><span>${formatarData(p.data_hora)}</span></div>
        <div class="confronto">${esc(p.mandante)} ${placar} ${esc(p.visitante)}</div>
        <div class="opcoes">${botoes}</div>
        ${status}
        ${verOutros}
      </div>`;
    })
    .join("") + barra;
}

$("lista-palpites").addEventListener("click", async (e) => {
  const opcao = e.target.closest(".opcao");
  if (opcao && !opcao.disabled) {
    rascunho[Number(opcao.dataset.partida)] = opcao.dataset.palpite;
    renderPalpites();
    return;
  }

  if (e.target.closest("#btn-confirmar")) {
    const rodada = rodadas.find((r) => String(r.id) === $("sel-rodada-palpites").value);
    const lista = rodada.partidas
      .filter((p) => !p.meu_palpite && !partidaEncerrada(p) && rascunho[p.id])
      .map((p) => ({ partida: p.id, palpite: rascunho[p.id] }));
    const faltam = rodada.partidas.filter((p) => !p.meu_palpite && !partidaEncerrada(p)).length - lista.length;
    if (!lista.length || faltam > 0) return aviso("Escolha o palpite de todos os jogos antes de confirmar", true);
    if (!confirm(`Confirmar os ${lista.length} palpites? Depois de confirmado, não dá para alterar.`)) return;
    try {
      await rpc("confirmar_palpites", { p_token: token, p_palpites: lista });
      lista.forEach((i) => delete rascunho[i.partida]);
      aviso("Palpites confirmados!");
    } catch (err) {
      aviso(err.message, true);
    }
    await carregarRodadas();
    return;
  }

  const ver = e.target.closest("[data-ver]");
  if (ver) {
    const id = ver.dataset.ver;
    const alvo = $("outros-" + id);
    try {
      const lista = await rpc("palpites_da_partida", { p_partida: Number(id) });
      const partida = rodadas.flatMap((r) => r.partidas).find((p) => p.id === Number(id));
      const nomeDe = { M: partida.mandante, E: "Empate", V: partida.visitante };
      alvo.innerHTML = lista.length
        ? lista
            .map((x) => `${esc(x.nome)}: <strong>${esc(nomeDe[x.palpite])}</strong>${x.palpite === partida.resultado ? " ✔" : ""}`)
            .join("<br>")
        : "Ninguém palpitou nessa partida.";
    } catch (err) {
      aviso(err.message, true);
    }
  }
});

// ===== Ranking =====
$("sel-ranking").addEventListener("change", carregarRanking);

async function carregarRanking() {
  const sel = $("sel-ranking").value;
  try {
    const linhas = await rpc("ranking", { p_rodada: sel ? Number(sel) : null });
    if (!linhas.length) {
      $("tabela-ranking").innerHTML = '<p class="dica">Ainda não há resultados lançados para montar o ranking.</p>';
      return;
    }
    const medalhas = ["🥇", "🥈", "🥉"];
    $("tabela-ranking").innerHTML = `<table>
      <thead><tr><th class="num">#</th><th>Jogador</th><th class="num">Acertos</th><th class="num">Palpites</th><th class="num">Aproveit.</th></tr></thead>
      <tbody>${linhas
        .map((l, i) => {
          const pct = l.palpites_avaliados ? Math.round((l.acertos / l.palpites_avaliados) * 100) : 0;
          const eu = usuario && l.nome.toLowerCase() === usuario.nome.toLowerCase() ? ' class="eu"' : "";
          return `<tr${eu}><td class="num"><span class="medalha">${medalhas[i] || i + 1}</span></td><td>${esc(l.nome)}</td><td class="num">${l.acertos}</td><td class="num">${l.palpites_avaliados}</td><td class="num">${pct}%</td></tr>`;
        })
        .join("")}</tbody></table>`;
  } catch (err) {
    aviso(err.message, true);
  }
}

// ===== Administração =====
$("form-rodada").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    await rpc("admin_criar_rodada", { p_token: token, p_numero: Number($("rodada-numero").value) });
    $("form-rodada").reset();
    await carregarRodadas();
    aviso("Rodada criada!");
  } catch (err) {
    aviso(err.message.includes("unique") ? "Essa rodada já existe" : err.message, true);
  }
});

$("form-partida").addEventListener("submit", async (e) => {
  e.preventDefault();
  const data = $("partida-data").value;
  try {
    await rpc("admin_criar_partida", {
      p_token: token,
      p_rodada: Number($("partida-rodada").value),
      p_mandante: $("partida-mandante").value,
      p_visitante: $("partida-visitante").value,
      p_data_hora: data ? new Date(data).toISOString() : null,
    });
    $("partida-mandante").value = "";
    $("partida-visitante").value = "";
    await carregarRodadas();
    aviso("Partida adicionada!");
  } catch (err) {
    aviso(err.message, true);
  }
});

function renderAdmin() {
  const box = $("lista-admin");
  if (!rodadas.length) {
    box.innerHTML = '<p class="dica">Crie a primeira rodada acima.</p>';
    return;
  }
  box.innerHTML = rodadas
    .map(
      (r) => `<div class="admin-rodada">
      <div class="admin-rodada-topo">
        <h3>Rodada ${r.numero}</h3>
        <button class="btn btn-perigo btn-peq" data-excluir-rodada="${r.id}">Excluir rodada</button>
      </div>
      ${r.partidas
        .map(
          (p) => `<div class="admin-partida">
          <div class="nomes">${esc(p.mandante)} x ${esc(p.visitante)} <span class="dica">· ${formatarData(p.data_hora)}</span></div>
          <div class="admin-controles">
            <input type="number" min="0" id="gm-${p.id}" value="${p.gols_mandante ?? ""}" aria-label="Gols do mandante">
            <span>x</span>
            <input type="number" min="0" id="gv-${p.id}" value="${p.gols_visitante ?? ""}" aria-label="Gols do visitante">
            <button class="btn btn-peq" data-resultado="${p.id}">Salvar resultado</button>
            ${p.resultado ? `<button class="btn btn-claro btn-peq" data-limpar="${p.id}">Limpar</button>` : ""}
            <button class="btn btn-perigo btn-peq" data-excluir-partida="${p.id}">Excluir</button>
          </div>
        </div>`
        )
        .join("") || '<p class="dica">Sem partidas ainda.</p>'}
    </div>`
    )
    .join("");
}

$("lista-admin").addEventListener("click", async (e) => {
  const alvo = e.target.closest("button");
  if (!alvo) return;
  try {
    if (alvo.dataset.resultado) {
      const id = Number(alvo.dataset.resultado);
      const gm = $("gm-" + id).value;
      const gv = $("gv-" + id).value;
      if (gm === "" || gv === "") return aviso("Preencha o placar dos dois times", true);
      await rpc("admin_definir_resultado", { p_token: token, p_partida: id, p_gols_mandante: Number(gm), p_gols_visitante: Number(gv) });
      aviso("Resultado salvo!");
    } else if (alvo.dataset.limpar) {
      await rpc("admin_limpar_resultado", { p_token: token, p_partida: Number(alvo.dataset.limpar) });
      aviso("Resultado removido");
    } else if (alvo.dataset.excluirPartida) {
      if (!confirm("Excluir esta partida e os palpites dela?")) return;
      await rpc("admin_excluir_partida", { p_token: token, p_partida: Number(alvo.dataset.excluirPartida) });
    } else if (alvo.dataset.excluirRodada) {
      if (!confirm("Excluir esta rodada, suas partidas e todos os palpites?")) return;
      await rpc("admin_excluir_rodada", { p_token: token, p_rodada: Number(alvo.dataset.excluirRodada) });
    } else {
      return;
    }
    await carregarRodadas();
  } catch (err) {
    aviso(err.message, true);
  }
});

// ===== Início =====
(async function init() {
  if (token) {
    try {
      const eu = await rpc("eu", { p_token: token });
      if (eu) {
        usuario = eu;
        await iniciarApp();
        return;
      }
    } catch (_) { /* cai no login */ }
    limparSessao();
  }
  mostrarAuth();
})();
