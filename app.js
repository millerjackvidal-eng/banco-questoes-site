// Banco de questões de Direito: telas do site.
// Fala direto com a API do Supabase (sem biblioteca externa). Tudo o que vem do banco entra na tela como texto.
{
  const C = window.CONFIG || {};
  const URL_BASE = (C.SUPABASE_URL || "").replace(/\/+$/, "").replace(/\/rest\/v1$/, "");
  const CHAVE = C.SUPABASE_PUBLISHABLE_KEY || "";
  const $ = (id) => document.getElementById(id);
  const estado = { questoes: [], respostas: [], atual: null, respondida: false };

  // ---------- sessão ----------
  const SESSAO = "bq-sessao";
  const lerSessao = () => { try { return JSON.parse(localStorage.getItem(SESSAO)); } catch { return null; } };
  const gravarSessao = (s) => { try { s ? localStorage.setItem(SESSAO, JSON.stringify(s)) : localStorage.removeItem(SESSAO); } catch {} };

  function sessaoDaUrl() {
    const p = new URLSearchParams(location.hash.slice(1));
    if (p.get("error")) {
      aviso(`O link de acesso não funcionou (${p.get("error_description") || p.get("error")}). Peça um novo.`);
      history.replaceState(null, "", location.pathname);
      return;
    }
    if (!p.get("access_token")) return;
    gravarSessao({
      access_token: p.get("access_token"),
      refresh_token: p.get("refresh_token"),
      expira: Date.now() + Number(p.get("expires_in") || 3600) * 1000,
    });
    history.replaceState(null, "", location.pathname);
  }

  async function token() {
    let s = lerSessao();
    if (!s) return null;
    if (Date.now() > s.expira - 60000) {
      const r = await fetch(`${URL_BASE}/auth/v1/token?grant_type=refresh_token`, {
        method: "POST",
        headers: { apikey: CHAVE, "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: s.refresh_token }),
      });
      if (!r.ok) { gravarSessao(null); return null; }
      const d = await r.json();
      s = { access_token: d.access_token, refresh_token: d.refresh_token, expira: Date.now() + d.expires_in * 1000 };
      gravarSessao(s);
    }
    return s.access_token;
  }

  async function api(caminho, opcoes = {}) {
    const t = await token();
    if (!t) throw new Error("sessao");
    const r = await fetch(`${URL_BASE}/rest/v1/${caminho}`, {
      ...opcoes,
      headers: { apikey: CHAVE, Authorization: `Bearer ${t}`, "Content-Type": "application/json", ...(opcoes.headers || {}) },
    });
    const texto = await r.text();
    if (!r.ok) throw new Error(`${r.status} ${texto}`);
    return texto ? JSON.parse(texto) : null;
  }

  // O Supabase entrega no máximo 1000 linhas por vez; esta função busca de 1000 em 1000.
  async function todas(caminho) {
    const linhas = [];
    for (let ini = 0; ; ini += 1000) {
      const pagina = await api(caminho, { headers: { Range: `${ini}-${ini + 999}` } });
      linhas.push(...pagina);
      if (pagina.length < 1000) return linhas;
    }
  }

  // ---------- telas ----------
  function mostrar(id) {
    for (const s of ["login", "treinar", "estatisticas"]) $(s).hidden = s !== id;
    $("menu").hidden = id === "login";
    document.querySelectorAll("#menu [data-aba]").forEach((b) => b.classList.toggle("ativo", b.dataset.aba === id));
    if (id === "estatisticas") desenharEstatisticas();
  }

  function aviso(texto) {
    $("aviso").hidden = !texto;
    $("aviso").textContent = texto || "";
  }

  $("form-login").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = $("email").value.trim();
    $("login-msg").textContent = "Enviando...";
    const volta = location.origin + location.pathname;
    const r = await fetch(`${URL_BASE}/auth/v1/otp?redirect_to=${encodeURIComponent(volta)}`, {
      method: "POST",
      headers: { apikey: CHAVE, "Content-Type": "application/json" },
      body: JSON.stringify({ email, create_user: true }),
    });
    $("login-msg").textContent = r.ok
      ? "Pronto. Abra o link que chegou no seu e-mail, neste aparelho."
      : "Não consegui enviar o link. Confira o e-mail e tente de novo em um minuto.";
  });

  $("sair").addEventListener("click", () => { gravarSessao(null); mostrar("login"); });
  document.querySelectorAll("#menu [data-aba]").forEach((b) => b.addEventListener("click", () => mostrar(b.dataset.aba)));

  // ---------- dados ----------
  async function carregar() {
    const campos = "id,tipo,enunciado,alternativas,gabarito,espelho,comentario,dispositivos,jurisprudencia,materia,assunto,origem,status,nota_status,fonte,banca,ano,orgao,cargo";
    estado.questoes = await todas(`questoes?select=${campos}&status=in.(ativa,revisar)&order=id`);
    estado.respostas = await todas("respostas?select=questao_id,acertou,respondida_em&order=respondida_em.desc,id.desc");
    if (!estado.questoes.length) {
      aviso("Nenhuma questão apareceu. Se o banco já tem questões, o seu e-mail ainda não está liberado: no SQL Editor do Supabase, rode a última linha do schema.sql com o e-mail que você usou para entrar.");
    }
    const materias = [...new Set(estado.questoes.map((q) => q.materia))].sort((a, b) => a.localeCompare(b, "pt-BR"));
    const sel = $("f-materia");
    sel.length = 1;
    for (const m of materias) sel.add(new Option(m, m));
  }

  const ultimaResposta = () => {
    const m = new Map();
    for (const r of estado.respostas) if (!m.has(r.questao_id)) m.set(r.questao_id, r);
    return m;
  };

  function filtradas() {
    const mat = $("f-materia").value, tipo = $("f-tipo").value, ori = $("f-origem").value, so = $("f-erradas").checked;
    const ult = ultimaResposta();
    return estado.questoes.filter((q) =>
      (!mat || q.materia === mat) && (!tipo || q.tipo === tipo) && (!ori || q.origem === ori) &&
      (!so || (ult.has(q.id) && ult.get(q.id).acertou === false)));
  }

  function escolher() {
    const lista = filtradas();
    const ult = ultimaResposta();
    const nunca = lista.filter((q) => !ult.has(q.id));
    const erradas = lista.filter((q) => ult.has(q.id) && ult.get(q.id).acertou === false);
    const fonte = nunca.length ? nunca : erradas.length ? erradas : lista;
    $("contagem").textContent = `${lista.length} questões neste filtro, ${nunca.length} ainda não respondidas.`;
    return fonte.length ? fonte[Math.floor(Math.random() * fonte.length)] : null;
  }

  // ---------- questão ----------
  function botao(texto, aoClicar, valor) {
    const b = document.createElement("button");
    b.textContent = texto;
    b.dataset.valor = valor;
    b.addEventListener("click", aoClicar);
    return b;
  }

  function proxima() {
    const q = escolher();
    estado.atual = q;
    estado.respondida = false;
    $("questao").hidden = !q;
    if (!q) return;
    const partes = [q.materia, q.assunto, q.origem === "banca" ? `${q.banca} ${q.ano}, ${q.orgao}` : null].filter(Boolean);
    $("q-meta").textContent = partes.join(" · ");
    $("q-status").hidden = q.status !== "revisar";
    $("q-status").textContent = q.status === "revisar" ? `Em revisão: ${q.nota_status || "pode ter mudado com lei nova"}` : "";
    $("q-enunciado").textContent = q.enunciado;
    $("q-resultado").hidden = true;
    $("form-reporte").hidden = true;
    $("q-espelho").hidden = true;
    $("q-autoavaliacao").hidden = true;
    const op = $("q-opcoes");
    op.replaceChildren();
    op.classList.toggle("linha", q.tipo === "certo_errado");
    $("q-discursiva").hidden = q.tipo !== "discursiva";
    if (q.tipo === "multipla_escolha") {
      for (const [letra, texto] of Object.entries(q.alternativas || {})) {
        op.append(botao(`${letra}) ${texto}`, () => responder(letra), letra));
      }
    } else if (q.tipo === "certo_errado") {
      op.append(botao("Certo", () => responder("certo"), "certo"), botao("Errado", () => responder("errado"), "errado"));
    } else {
      $("q-texto").value = "";
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function mostrarComentario(q) {
    $("q-comentario").textContent = q.comentario || "";
    const d = [...(q.dispositivos || []), q.jurisprudencia].filter(Boolean);
    $("q-dispositivos").textContent = d.length ? `Fundamento: ${d.join("; ")}` : "";
    $("q-fonte").textContent = `Fonte: ${q.fonte}`;
    $("q-resultado").hidden = false;
  }

  async function salvar(resposta, acertou) {
    const q = estado.atual;
    estado.respostas.unshift({ questao_id: q.id, acertou, respondida_em: new Date().toISOString() });
    try {
      await api("respostas", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ questao_id: q.id, resposta, acertou }) });
    } catch (e) {
      aviso("Sua resposta não foi salva no banco. Confira a conexão; ela vale nesta tela, mas não entra na estatística.");
    }
  }

  async function responder(valor) {
    if (estado.respondida) return;
    estado.respondida = true;
    const q = estado.atual;
    const acertou = valor === q.gabarito;
    document.querySelectorAll("#q-opcoes button").forEach((b) => {
      b.disabled = true;
      if (b.dataset.valor === q.gabarito) b.classList.add("certa");
      else if (b.dataset.valor === valor) b.classList.add("errada");
    });
    $("q-veredito").textContent = acertou ? "Você acertou." : `Você errou. Gabarito: ${q.gabarito}.`;
    $("q-veredito").className = "veredito " + (acertou ? "ok" : "erro");
    mostrarComentario(q);
    await salvar(valor, acertou);
  }

  $("q-ver-espelho").addEventListener("click", () => {
    const q = estado.atual;
    const ul = $("q-espelho");
    ul.replaceChildren(...(q.espelho || []).map((p) => {
      const li = document.createElement("li");
      li.textContent = p;
      return li;
    }));
    ul.hidden = false;
    $("q-veredito").textContent = "Compare sua resposta com o espelho e diga como foi.";
    $("q-veredito").className = "veredito";
    $("q-autoavaliacao").hidden = false;
    mostrarComentario(q);
  });

  document.querySelectorAll("#q-autoavaliacao button").forEach((b) => b.addEventListener("click", async () => {
    if (estado.respondida) return;
    estado.respondida = true;
    const acertou = b.dataset.auto === "sim";
    $("q-autoavaliacao").hidden = true;
    $("q-veredito").textContent = acertou ? "Registrado como acerto." : "Registrado como erro; ela volta antes.";
    await salvar($("q-texto").value, acertou);
  }));

  $("q-proxima").addEventListener("click", proxima);
  $("q-reportar").addEventListener("click", () => { $("form-reporte").hidden = false; $("motivo").focus(); });
  $("form-reporte").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await api("reportadas", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ questao_id: estado.atual.id, motivo: $("motivo").value }) });
      $("form-reporte").hidden = true;
      $("motivo").value = "";
      aviso("Reporte enviado. A questão entra na revisão do mês.");
    } catch {
      aviso("Não consegui enviar o reporte agora.");
    }
  });
  for (const id of ["f-materia", "f-tipo", "f-origem", "f-erradas"]) $(id).addEventListener("change", proxima);

  // ---------- estatísticas ----------
  function desenharEstatisticas() {
    const porId = new Map(estado.questoes.map((q) => [q.id, q]));
    const total = estado.respostas.length;
    const acertos = estado.respostas.filter((r) => r.acertou).length;
    $("e-respondidas").textContent = total;
    $("e-acerto").textContent = total ? `${Math.round((100 * acertos) / total)}%` : "0%";
    $("e-banco").textContent = estado.questoes.length;
    const mat = new Map();
    for (const q of estado.questoes) mat.set(q.materia, { banco: (mat.get(q.materia)?.banco || 0) + 1, resp: 0, ok: 0 });
    for (const r of estado.respostas) {
      const q = porId.get(r.questao_id);
      if (!q) continue;
      const m = mat.get(q.materia);
      m.resp++;
      if (r.acertou) m.ok++;
    }
    const linhas = [...mat.entries()].sort((a, b) => (a[1].resp ? a[1].ok / a[1].resp : 2) - (b[1].resp ? b[1].ok / b[1].resp : 2));
    $("e-materias").replaceChildren(...linhas.map(([nome, m]) => {
      const pct = m.resp ? Math.round((100 * m.ok) / m.resp) : 0;
      const linha = document.createElement("div");
      linha.className = "barra";
      const rot = document.createElement("div");
      rot.className = "rotulo";
      const n = document.createElement("span");
      n.textContent = nome;
      const v = document.createElement("span");
      v.textContent = m.resp ? `${pct}% de ${m.resp}` : `${m.banco} no banco, nenhuma respondida`;
      rot.append(n, v);
      const trilho = document.createElement("div");
      trilho.className = "trilho";
      const enche = document.createElement("div");
      enche.style.width = `${pct}%`;
      enche.className = pct >= 70 ? "bom" : pct >= 50 ? "medio" : "fraco";
      trilho.append(enche);
      linha.append(rot, trilho);
      return linha;
    }));
  }

  // ---------- início ----------
  async function iniciar() {
    if (!URL_BASE || CHAVE.startsWith("COLE") || !CHAVE) {
      aviso("Falta configurar o site: preencha a URL e a chave publicável do Supabase em config.js.");
      return;
    }
    sessaoDaUrl();
    if (!(await token())) return mostrar("login");
    try {
      await carregar();
      mostrar("treinar");
      proxima();
    } catch (e) {
      if (String(e.message) === "sessao") return mostrar("login");
      aviso(`Não consegui ler o banco: ${e.message}`);
    }
  }

  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  iniciar();
}
