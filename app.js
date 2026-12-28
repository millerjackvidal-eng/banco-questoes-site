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

  // O Supabase entrega no máximo 1000 linhas por vez; esta função busca blocos de 1000, cinco ao mesmo tempo.
  async function todas(caminho) {
    const pagina = (ini) => api(caminho, { headers: { Range: `${ini}-${ini + 999}` } });
    const linhas = await pagina(0);
    if (linhas.length < 1000) return linhas;
    for (let ini = 1000; ; ini += 5000) {
      const blocos = await Promise.all([0, 1, 2, 3, 4].map((i) => pagina(ini + i * 1000)));
      for (const b of blocos) linhas.push(...b);
      if (blocos.some((b) => b.length < 1000)) return linhas;
    }
  }

  // ---------- telas ----------
  function mostrar(id) {
    for (const s of ["login", "treinar", "estatisticas"]) $(s).hidden = s !== id;
    $("menu").hidden = id === "login";
    document.querySelectorAll("#menu [data-aba]").forEach((b) => b.classList.toggle("ativo", b.dataset.aba === id));
    if (id === "estatisticas") { desenharEstatisticas(); desenharGraficos(); }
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
    // Na abertura vem só a ficha de cada questão; o texto completo é buscado quando a questão aparece.
    [estado.questoes, estado.respostas] = await Promise.all([
      todas("questoes?select=id,tipo,materia,assunto,origem,banca&status=in.(ativa,revisar)&order=id"),
      todas("respostas?select=questao_id,acertou,respondida_em&order=respondida_em.desc,id.desc"),
    ]);
    if (!estado.questoes.length) {
      aviso("Nenhuma questão apareceu. Se o banco já tem questões, o seu e-mail ainda não está liberado: no SQL Editor do Supabase, rode a última linha do schema.sql com o e-mail que você usou para entrar.");
    }
    const materias = [...new Set(estado.questoes.map((q) => q.materia))].sort((a, b) => a.localeCompare(b, "pt-BR"));
    const sel = $("f-materia");
    sel.length = 1;
    for (const m of materias) sel.add(new Option(m, m));
  }

  const CAMPOS = "id,tipo,enunciado,alternativas,gabarito,espelho,comentario,detalhes,dispositivos,jurisprudencia,materia,assunto,origem,status,nota_status,fonte,banca,ano,orgao,cargo";
  async function completa(id) {
    const [q] = await api(`questoes?select=${CAMPOS}&id=eq.${encodeURIComponent(id)}`);
    if (!q) throw new Error("questão não encontrada");
    return q;
  }

  const ultimaResposta = () => {
    const m = new Map();
    for (const r of estado.respostas) if (!m.has(r.questao_id)) m.set(r.questao_id, r);
    return m;
  };

  const chaveAssunto = (q) => `${q.materia}|${q.assunto || ""}`;

  // Quantas questões de banca caíram em cada assunto (matéria + assunto).
  function incidencia() {
    const m = new Map();
    for (const q of estado.questoes) if (q.origem === "banca" && q.assunto) m.set(chaveAssunto(q), (m.get(chaveAssunto(q)) || 0) + 1);
    return m;
  }

  // Seu acerto por assunto, contando todas as respostas.
  function desempenhoPorAssunto() {
    const porId = new Map(estado.questoes.map((q) => [q.id, q]));
    const m = new Map();
    for (const r of estado.respostas) {
      const q = porId.get(r.questao_id);
      if (!q || !q.assunto) continue;
      const k = chaveAssunto(q);
      const d = m.get(k) || { materia: q.materia, assunto: q.assunto, resp: 0, ok: 0 };
      d.resp++;
      if (r.acertou) d.ok++;
      m.set(k, d);
    }
    return m;
  }

  const PRINCIPAIS = ["FGV", "Cebraspe", "FCC"];

  function filtradas() {
    const mat = $("f-materia").value, tipo = $("f-tipo").value, ori = $("f-origem").value, modo = $("f-modo").value, ban = $("f-banca").value;
    const ult = ultimaResposta();
    const daBanca = (q) => (ban === "outras" ? q.origem === "banca" && !PRINCIPAIS.includes(q.banca) : q.banca === ban);
    return estado.questoes.filter((q) =>
      (!mat || q.materia === mat) && (!tipo || q.tipo === tipo) && (!ori || q.origem === ori) && (!ban || daBanca(q)) &&
      (modo !== "erradas" || (ult.has(q.id) && ult.get(q.id).acertou === false)));
  }

  function sortear(lista, peso) {
    const total = lista.reduce((s, q) => s + peso(q), 0);
    let x = Math.random() * total;
    for (const q of lista) { x -= peso(q); if (x <= 0) return q; }
    return lista[lista.length - 1] || null;
  }

  function escolher() {
    const lista = filtradas();
    const ult = ultimaResposta();
    const nunca = lista.filter((q) => !ult.has(q.id));
    const erradas = lista.filter((q) => ult.has(q.id) && ult.get(q.id).acertou === false);
    let nota = "";
    let fonte = nunca.length ? nunca : erradas.length ? erradas : lista;
    let peso = () => 1;
    if ($("f-modo").value === "estrategica") {
      const inc = incidencia();
      const des = desempenhoPorAssunto();
      const acerto = (q) => { const d = des.get(chaveAssunto(q)); return d && d.resp ? d.ok / d.resp : 0.5; };
      if (inc.size) {
        const presentes = new Set(lista.map(chaveAssunto));
        const topo = [...inc.entries()].filter(([k]) => presentes.has(k))
          .sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k]) => k);
        const alvo = lista.filter((q) => topo.includes(chaveAssunto(q)));
        const pendentes = alvo.filter((q) => !ult.has(q.id) || ult.get(q.id).acertou === false);
        fonte = pendentes.length ? pendentes : alvo;
        peso = (q) => (inc.get(chaveAssunto(q)) || 1) * (1.2 - acerto(q));
        nota = ` Revisão estratégica: ${topo.length} assuntos que mais caem nas provas, com peso maior onde você erra mais.`;
      } else {
        const fracos = lista.filter((q) => { const d = des.get(chaveAssunto(q)); return d && d.resp >= 2 && d.ok / d.resp < 0.7; });
        if (fracos.length) fonte = fracos;
        peso = (q) => 1.2 - acerto(q);
        nota = " Ainda não há provas de banca no banco; por enquanto este modo usa os seus assuntos mais fracos.";
      }
    }
    $("contagem").textContent = `${lista.length} questões neste filtro, ${nunca.length} ainda não respondidas.${nota}`;
    return fonte.length ? sortear(fonte, peso) : null;
  }

  // ---------- questão ----------
  function botao(texto, aoClicar, valor) {
    const b = document.createElement("button");
    b.textContent = texto;
    b.dataset.valor = valor;
    b.addEventListener("click", aoClicar);
    return b;
  }

  let pedido = 0;
  async function proxima() {
    const ficha = escolher();
    const este = ++pedido;
    if (!ficha) { estado.atual = null; $("questao").hidden = true; return; }
    $("q-proxima").disabled = true;
    let q;
    try {
      q = await completa(ficha.id);
    } catch (e) {
      if (este !== pedido) return;
      if (String(e.message) === "sessao") return mostrar("login");
      return aviso(`Não consegui abrir a próxima questão. Confira a conexão e ${$("questao").hidden ? "recarregue a página" : "toque em Próxima de novo"}.`);
    } finally {
      if (este === pedido) $("q-proxima").disabled = false;
    }
    // Se você trocou o filtro enquanto a questão vinha, vale só o último pedido.
    if (este !== pedido) return;
    aviso("");
    estado.atual = q;
    estado.respondida = false;
    $("questao").hidden = false;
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

  function mostrarDetalhes(q) {
    const d = q.detalhes || {};
    const pa = d.por_alternativa || {};
    const ul = $("q-por-alternativa");
    ul.replaceChildren(...Object.entries(pa).map(([letra, texto]) => {
      const li = document.createElement("li");
      const b = document.createElement("strong");
      b.textContent = `${letra}) `;
      li.append(b, document.createTextNode(texto));
      if (letra === q.gabarito) li.className = "certa";
      return li;
    }));
    ul.hidden = !Object.keys(pa).length;
    const campo = (id, rotulo, texto) => {
      const el = $(id);
      el.hidden = !texto;
      el.replaceChildren();
      if (!texto) return;
      if (rotulo) { const b = document.createElement("strong"); b.textContent = rotulo; el.append(b, document.createTextNode(" ")); }
      el.append(document.createTextNode(texto));
    };
    campo("q-texto-legal", "", d.texto_legal);
    campo("q-pegadinha", "Pegadinha:", d.pegadinha);
    campo("q-dica", "Para lembrar:", d.dica);
    campo("q-aprofundamento", "Para ir além:", d.aprofundamento);
    $("q-detalhes").hidden = !(ul.children.length || d.texto_legal || d.pegadinha || d.dica || d.aprofundamento);
  }

  function mostrarComentario(q) {
    $("q-comentario").textContent = q.comentario || "";
    mostrarDetalhes(q);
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
  for (const id of ["f-materia", "f-tipo", "f-origem", "f-banca", "f-modo"]) $(id).addEventListener("change", proxima);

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

  const curto = (m) => m.replace(/^Direito /, "").replace("Teoria Geral do Estado", "TGE").replace("Teoria Geral do Direito", "Teoria Geral");

  function desenharRadar(dados) {
    const caixa = $("e-radar");
    const NS = "http://www.w3.org/2000/svg";
    const el = (tag, at) => { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); return e; };
    const L = Math.min(caixa.clientWidth || 360, 520), A = L * 0.86, cx = L / 2, cy = A / 2, R = Math.min(L, A) / 2 - 64;
    const svg = el("svg", { viewBox: `0 0 ${L} ${A}`, width: L, height: A, role: "img", "aria-label": "Acerto por matéria em gráfico radar" });
    const n = dados.length;
    const ponto = (i, f) => { const ang = -Math.PI / 2 + (2 * Math.PI * i) / n; return [cx + R * f * Math.cos(ang), cy + R * f * Math.sin(ang)]; };
    for (const f of [0.25, 0.5, 0.75, 1]) {
      svg.append(el("polygon", { points: dados.map((_, i) => ponto(i, f).join(",")).join(" "), class: "grade" }));
    }
    const rot50 = el("text", { x: cx + 4, y: cy - R * 0.5 - 2, class: "escala" });
    rot50.textContent = "50%";
    svg.append(rot50);
    dados.forEach((d, i) => {
      const [x, y] = ponto(i, 1);
      svg.append(el("line", { x1: cx, y1: cy, x2: x, y2: y, class: "grade" }));
      const [tx, ty] = ponto(i, 1.16);
      const t = el("text", { x: tx, y: ty, class: "rotulo-radar", "text-anchor": Math.abs(tx - cx) < 8 ? "middle" : tx > cx ? "start" : "end", "dominant-baseline": "middle" });
      t.textContent = `${curto(d.nome)} ${Math.round(d.pct * 100)}%`;
      svg.append(t);
    });
    svg.append(el("polygon", { points: dados.map((d, i) => ponto(i, Math.max(d.pct, 0.02)).join(",")).join(" "), class: "area" }));
    dados.forEach((d, i) => { const [x, y] = ponto(i, Math.max(d.pct, 0.02)); svg.append(el("circle", { cx: x, cy: y, r: 4, class: d.pct >= 0.7 ? "forte" : d.pct < 0.5 ? "fraco" : "medio" })); });
    caixa.replaceChildren(svg);
  }

  function tabela(destino, cabecalho, linhas) {
    const t = document.createElement("table");
    const tr = document.createElement("tr");
    for (const c of cabecalho) { const th = document.createElement("th"); th.textContent = c; tr.append(th); }
    t.append(tr);
    for (const l of linhas) {
      const r = document.createElement("tr");
      for (const c of l) { const td = document.createElement("td"); td.textContent = c; r.append(td); }
      t.append(r);
    }
    $(destino).replaceChildren(t);
  }

  function desenharAssuntos() {
    const inc = incidencia();
    const des = desempenhoPorAssunto();
    const pct = (d) => (d && d.resp ? `${Math.round((100 * d.ok) / d.resp)}% de ${d.resp}` : "ainda não respondeu");
    if (inc.size) {
      $("e-incidencia-msg").textContent = "Contados nas questões de provas oficiais que estão no banco.";
      const linhas = [...inc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, n]) => {
        const [mat, ass] = k.split("|");
        return [ass, curto(mat), String(n), pct(des.get(k))];
      });
      tabela("e-incidencia", ["Assunto", "Matéria", "Questões", "Seu acerto"], linhas);
    } else {
      $("e-incidencia-msg").textContent = "Aparece quando as provas da FGV, do Cebraspe e da FCC entrarem no banco.";
      $("e-incidencia").replaceChildren();
    }
    const fracos = [...des.values()].filter((d) => d.resp >= 3).sort((a, b) => a.ok / a.resp - b.ok / b.resp).slice(0, 6);
    if (fracos.length) {
      $("e-fracos-msg").textContent = "Assuntos com pelo menos 3 respostas, do menor acerto para o maior.";
      tabela("e-fracos", ["Assunto", "Matéria", "Seu acerto"], fracos.map((d) => [d.assunto, curto(d.materia), pct(d)]));
    } else {
      $("e-fracos-msg").textContent = "Aparece quando você tiver respondido pelo menos 3 questões de um mesmo assunto.";
      $("e-fracos").replaceChildren();
    }
  }

  let radarObs = null;
  function desenharGraficos() {
    const porId = new Map(estado.questoes.map((q) => [q.id, q]));
    const mat = new Map();
    for (const r of estado.respostas) {
      const q = porId.get(r.questao_id);
      if (!q) continue;
      const d = mat.get(q.materia) || { nome: q.materia, resp: 0, ok: 0 };
      d.resp++;
      if (r.acertou) d.ok++;
      mat.set(q.materia, d);
    }
    const dados = [...mat.values()].map((d) => ({ ...d, pct: d.ok / d.resp })).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    if (dados.length >= 3) {
      $("e-radar-msg").hidden = true;
      desenharRadar(dados);
      if (!radarObs && window.ResizeObserver) { radarObs = new ResizeObserver(() => { if (!$("estatisticas").hidden) desenharGraficos(); }); radarObs.observe($("e-radar")); }
    } else {
      $("e-radar").replaceChildren();
      $("e-radar-msg").hidden = false;
      $("e-radar-msg").textContent = `O radar aparece quando você tiver respondido questões de pelo menos 3 matérias (agora: ${dados.length}).`;
    }
    desenharAssuntos();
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
      await proxima();
    } catch (e) {
      if (String(e.message) === "sessao") return mostrar("login");
      aviso(`Não consegui ler o banco: ${e.message}`);
    }
  }

  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  iniciar();
}
