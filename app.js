// Banco de questões de Direito: telas do site.
// Fala direto com a API do Supabase (sem biblioteca externa). Tudo o que vem do banco entra na tela como texto.
{
  const C = window.CONFIG || {};
  const URL_BASE = (C.SUPABASE_URL || "").replace(/\/+$/, "").replace(/\/rest\/v1$/, "");
  const CHAVE = C.SUPABASE_PUBLISHABLE_KEY || "";
  const $ = (id) => document.getElementById(id);
  const estado = { questoes: [], respostas: [], atual: null, respondida: false, sessao: null, cadernos: [], nuvem: false };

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
    for (const s of ["login", "treinar", "cadernos", "raiox", "estatisticas"]) $(s).hidden = s !== id;
    $("menu").hidden = id === "login";
    document.querySelectorAll("#menu [data-aba]").forEach((b) => b.classList.toggle("ativo", b.dataset.aba === id));
    if (id === "estatisticas") { desenharEstatisticas(); desenharGraficos(); }
    if (id === "cadernos") { desenharCadernos(); previaCaderno(); }
    if (id === "raiox") desenharRaioX();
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
      todas("questoes?select=id,tipo,materia,assunto,origem,banca,ano,orgao,cargo&status=in.(ativa,revisar)&order=id"),
      todas("respostas?select=questao_id,acertou,respondida_em&order=respondida_em.desc,id.desc"),
    ]);
    if (!estado.questoes.length) {
      aviso("Nenhuma questão apareceu. Se o banco já tem questões, o seu e-mail ainda não está liberado: no SQL Editor do Supabase, rode a última linha do schema.sql com o e-mail que você usou para entrar.");
    }
    const materias = [...new Set(estado.questoes.map((q) => q.materia))].sort((a, b) => a.localeCompare(b, "pt-BR"));
    const sel = $("f-materia");
    sel.length = 1;
    for (const m of materias) sel.add(new Option(m, m));
    for (const q of estado.questoes) { q.carreira = carreiraDe(q); q.grupo = grupoBanca(q); }
    prepararFiltros();
    await carregarCadernos();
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
    if (estado.sessao?.tipo === "foco") return estado.sessao.questoes;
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
    desenharSessao();
    if (estado.sessao?.tipo === "caderno") return pendentesDoCaderno(estado.sessao.caderno)[0] || null;
    const lista = filtradas();
    const ult = ultimaResposta();
    const nunca = lista.filter((q) => !ult.has(q.id));
    const erradas = lista.filter((q) => ult.has(q.id) && ult.get(q.id).acertou === false);
    let nota = "";
    let fonte = nunca.length ? nunca : erradas.length ? erradas : lista;
    let peso = () => 1;
    if (!estado.sessao && $("f-modo").value === "estrategica") {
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
    if (!ficha) { estado.atual = null; $("questao").hidden = true; window.scrollTo({ top: 0 }); return; }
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
    if (estado.sessao?.tipo === "caderno") {
      estado.sessao.caderno.feitas[q.id] = acertou;
      desenharSessao();
      guardarProgresso(estado.sessao.caderno);
    }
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

  const curto = (m) => m.replace("Direito da Criança e do Adolescente", "Criança e Adolescente").replace(/^Direito (da |das |do )?/, "").replace("Teoria Geral do Estado", "TGE").replace("Teoria Geral do Direito", "Teoria Geral");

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

  const pct = (d) => (d && d.resp ? `${Math.round((100 * d.ok) / d.resp)}% de ${d.resp}` : "ainda não respondeu");

  function desenharAssuntos() {
    const des = desempenhoPorAssunto();
    const provas = estado.questoes.filter((q) => q.origem === "banca" && q.assunto);
    if (provas.length) {
      $("e-incidencia-msg").textContent = "Contados nas questões de provas oficiais que estão no banco. No Raio X você filtra por matéria, banca, carreira e ano.";
      tabelaDeAssuntos("e-incidencia", contarAssuntos(provas).slice(0, 12), true);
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

  // ---------- carreira, banca e incidência ----------
  const CARREIRAS = ["Magistratura", "Procuradorias", "Ministério Público", "Defensoria", "Delegado", "Cartórios", "Outras"];
  const GRUPOS = ["FGV", "Cebraspe", "FCC", "Vunesp", "Consulplan", "Outras bancas"];
  const AULAS = "Aulas e inéditas";

  function carreiraDe(q) {
    const c = q.cargo || "", o = q.orgao || "";
    if (/^Juiz/.test(c) || /^ENAM/.test(o)) return "Magistratura";
    if (/^(Promotor|Procurador d[ao] (República|Trabalho)|Procurador de Contas)/.test(c) || /^(Ministério Público|Procuradoria Geral da República)/.test(o)) return "Ministério Público";
    if (/^Defensor/.test(c) || /^Defensoria/.test(o)) return "Defensoria";
    if (/^Delegado/.test(c) || /^Polícia/.test(o)) return "Delegado";
    if (/^Notário/.test(c) || /ENAC$/.test(o)) return "Cartórios";
    if (/^(Procurador|Advogado)/.test(c) || /^(Procuradoria|PGM|PGE|Advocacia|Prefeitura|Câmara|Assembleia)/.test(o)) return "Procuradorias";
    return "Outras";
  }
  const grupoBanca = (q) => (q.origem !== "banca" ? AULAS : GRUPOS.includes(q.banca) ? q.banca : "Outras bancas");

  // f: { materias, bancas, carreiras, de, ate }. Lista vazia quer dizer "todas".
  function provasCom(f) {
    const tem = (lista, v) => !lista.length || lista.includes(v);
    return estado.questoes.filter((q) => {
      if (!tem(f.materias, q.materia)) return false;
      if (q.origem !== "banca") return f.bancas.includes(AULAS);
      return tem(f.bancas, q.grupo) && tem(f.carreiras, q.carreira) && q.ano >= f.de && q.ano <= f.ate;
    });
  }

  function contarAssuntos(lista) {
    const m = new Map();
    for (const q of lista) {
      if (!q.assunto) continue;
      const k = chaveAssunto(q);
      if (!m.has(k)) m.set(k, { chave: k, materia: q.materia, assunto: q.assunto, questoes: [] });
      m.get(k).questoes.push(q);
    }
    return [...m.values()].sort((a, b) => b.questoes.length - a.questoes.length || a.assunto.localeCompare(b.assunto, "pt-BR"));
  }

  const criar = (tag, props = {}, ...filhos) => { const e = Object.assign(document.createElement(tag), props); e.append(...filhos); return e; };

  // Tabela de assuntos com o botão Resolver. comMateria: mostra a coluna da matéria.
  function tabelaDeAssuntos(destino, linhas, comMateria) {
    const des = desempenhoPorAssunto();
    const total = linhas.reduce((s, l) => s + l.questoes.length, 0);
    const maior = linhas.length ? linhas[0].questoes.length : 1;
    const titulos = ["Assunto", ...(comMateria ? ["Matéria"] : []), "Questões", "Seu acerto", ""];
    const cab = criar("tr", {}, ...titulos.map((t, i) => criar("th", { textContent: t, className: t === "Matéria" || t === "Seu acerto" ? "larga" : "" })));
    const corpo = linhas.map((l) => {
      const n = l.questoes.length;
      const acerto = pct(des.get(l.chave));
      const barra = criar("div", { className: "neutro" });
      barra.style.width = `${(100 * n) / maior}%`;
      const sub = criar("span", { className: "sub discreto", textContent: `${comMateria ? `${curto(l.materia)} · ` : ""}${acerto}` });
      const botao = criar("button", { textContent: "Resolver", className: "pequeno" });
      botao.setAttribute("aria-label", `Resolver questões de ${l.assunto}`);
      botao.addEventListener("click", () => resolverAssunto(l));
      return criar("tr", {},
        criar("td", {}, l.assunto, sub, criar("div", { className: "trilho" }, barra)),
        ...(comMateria ? [criar("td", { className: "larga", textContent: curto(l.materia) })] : []),
        criar("td", { className: "numero", textContent: comMateria ? String(n) : `${n} (${((100 * n) / total).toFixed(1).replace(".", ",")}%)` }),
        criar("td", { className: "larga", textContent: acerto }),
        criar("td", { className: "acao" }, botao));
    });
    $(destino).replaceChildren(criar("table", {}, cab, ...corpo));
  }

  function resolverAssunto(l) {
    estado.sessao = { tipo: "foco", titulo: `${l.assunto} (${curto(l.materia)})`, questoes: l.questoes };
    mostrar("treinar");
    proxima();
  }

  // ---------- raio X ----------
  const filtroRaioX = () => ({
    materias: [$("x-materia").value], bancas: $("x-banca").value ? [$("x-banca").value] : [],
    carreiras: $("x-carreira").value ? [$("x-carreira").value] : [], de: Number($("x-de").value), ate: Number($("x-ate").value),
  });

  function desenharRaioX() {
    const linhas = contarAssuntos(provasCom(filtroRaioX()));
    const total = linhas.reduce((s, l) => s + l.questoes.length, 0);
    const topo = linhas.slice(0, 5).reduce((s, l) => s + l.questoes.length, 0);
    $("x-resumo").textContent = !total ? "Nenhuma questão de prova com esses filtros."
      : linhas.length > 5 ? `${total} questões em ${linhas.length} assuntos. Os 5 primeiros somam ${Math.round((100 * topo) / total)}% do total.`
      : `${total} questões em ${linhas.length} ${linhas.length === 1 ? "assunto" : "assuntos"}.`;
    $("x-caderno").hidden = !total;
    tabelaDeAssuntos("x-tabela", linhas, false);
    $("x-tabela").hidden = !total;
  }

  // ---------- cadernos ----------
  const marcadas = (id) => [...document.querySelectorAll(`#${id} input:checked`)].map((i) => i.value);
  const marcar = (id, valores) => document.querySelectorAll(`#${id} input`).forEach((i) => { i.checked = valores.includes(i.value); });

  function fichasDe(id, itens) {
    $(id).replaceChildren(...itens.map(([valor, rotulo]) => criar("label", { className: "ficha" }, criar("input", { type: "checkbox", value: valor }), criar("span", { textContent: rotulo }))));
  }

  function prepararFiltros() {
    const provas = estado.questoes.filter((q) => q.origem === "banca");
    const porMateria = new Map();
    for (const q of provas) porMateria.set(q.materia, (porMateria.get(q.materia) || 0) + 1);
    const materias = [...porMateria.keys()].sort((a, b) => a.localeCompare(b, "pt-BR"));
    const anos = [...new Set(provas.map((q) => q.ano))].sort((a, b) => a - b);
    fichasDe("c-materias", [...materias].sort((a, b) => curto(a).localeCompare(curto(b), "pt-BR")).map((m) => [m, `${curto(m)} (${porMateria.get(m)})`]));
    fichasDe("c-bancas", [...GRUPOS, AULAS].map((b) => [b, b]));
    fichasDe("c-carreiras", CARREIRAS.map((c) => [c, c]));
    const opcoes = (id, lista, primeira) => $(id).replaceChildren(...(primeira ? [new Option(primeira, "")] : []), ...lista.map((v) => new Option(v, v)));
    opcoes("x-materia", materias);
    if (porMateria.size) $("x-materia").value = [...porMateria.entries()].sort((a, b) => b[1] - a[1])[0][0];
    opcoes("x-banca", GRUPOS, "Todas");
    opcoes("x-carreira", CARREIRAS, "Todas");
    for (const p of ["c", "x"]) {
      opcoes(`${p}-de`, anos);
      opcoes(`${p}-ate`, anos);
      if (anos.length) $(`${p}-ate`).value = anos[anos.length - 1];
    }
  }

  const filtroCaderno = () => ({ materias: marcadas("c-materias"), bancas: marcadas("c-bancas"), carreiras: marcadas("c-carreiras"), de: Number($("c-de").value), ate: Number($("c-ate").value) });

  function embaralhar(lista) {
    const l = [...lista];
    for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; }
    return l;
  }

  // Questões disponíveis por matéria. No foco "mais", só os 5 assuntos mais cobrados de cada matéria nesse filtro.
  function reservaDoCaderno() {
    const f = filtroCaderno();
    if (!f.materias.length) return [];
    const vistas = $("c-novas").checked ? ultimaResposta() : new Map();
    const provas = provasCom(f);
    return f.materias.map((m) => {
      const daMateria = provas.filter((q) => q.materia === m);
      if ($("c-foco").value === "todos") return [{ peso: 1, questoes: daMateria.filter((q) => !vistas.has(q.id)) }];
      return contarAssuntos(daMateria).slice(0, 5).map((a) => ({ peso: a.questoes.length, questoes: a.questoes.filter((q) => !vistas.has(q.id)) }));
    }).filter((grupos) => grupos.some((g) => g.questoes.length));
  }

  // Alterna as matérias; dentro de cada uma, o assunto que mais cai recebe mais questões, na proporção da incidência.
  function sortearCaderno(reserva, quantidade) {
    const filas = reserva.map((grupos) => grupos.map((g) => ({ peso: g.peso, usadas: 0, fila: embaralhar(g.questoes) })));
    const ids = [];
    while (ids.length < quantidade && filas.some((f) => f.some((g) => g.fila.length))) {
      for (const f of filas) {
        const vivos = f.filter((g) => g.fila.length);
        if (!vivos.length || ids.length >= quantidade) continue;
        const g = vivos.reduce((a, b) => (b.peso / (b.usadas + 1) > a.peso / (a.usadas + 1) ? b : a));
        ids.push(g.fila.pop().id);
        g.usadas++;
      }
    }
    return ids;
  }

  function previaCaderno() {
    const total = reservaDoCaderno().reduce((s, gs) => s + gs.reduce((t, g) => t + g.questoes.length, 0), 0);
    const qtd = Number($("c-qtd").value), sem = !marcadas("c-materias").length;
    $("c-gerar").disabled = !total;
    $("c-previa").textContent = sem ? "Marque pelo menos uma matéria."
      : !total ? "Nenhuma questão atende a esses filtros."
      : total < qtd ? `Só ${total} questões atendem a esses filtros; o caderno terá todas elas.`
      : `${total} questões atendem a esses filtros; o caderno terá ${qtd}.`;
  }

  const LOCAL = "bq-cadernos";
  const lerLocais = () => { try { return JSON.parse(localStorage.getItem(LOCAL)) || []; } catch { return []; } };
  const gravarLocais = (l) => { try { localStorage.setItem(LOCAL, JSON.stringify(l)); return true; } catch { return false; } };

  // Os cadernos ficam na tabela "cadernos" do Supabase. Enquanto ela não existir, ficam só neste aparelho.
  async function carregarCadernos() {
    const locais = lerLocais();
    try {
      estado.cadernos = await api("cadernos?select=id,nome,questoes,feitas,criado_em&order=criado_em.desc");
      estado.nuvem = true;
      if (locais.length) {
        await api("cadernos", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(locais) });
        estado.cadernos = [...locais, ...estado.cadernos.filter((c) => !locais.some((l) => l.id === c.id))].sort((a, b) => b.criado_em.localeCompare(a.criado_em));
        gravarLocais([]);
      }
    } catch (e) {
      if (String(e.message) === "sessao") throw e;
      estado.nuvem = false;
      estado.cadernos = locais;
    }
    $("c-aviso").hidden = estado.nuvem;
    $("c-aviso").textContent = estado.nuvem ? "" : "Os cadernos estão guardados só neste aparelho.";
  }

  async function guardarNovo(c) {
    estado.cadernos.unshift(c);
    if (!estado.nuvem) return gravarLocais(estado.cadernos);
    try {
      await api("cadernos", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify(c) });
    } catch { aviso("O caderno foi criado, mas não consegui guardá-lo no banco. Confira a conexão."); }
  }

  async function guardarProgresso(c) {
    if (!estado.nuvem) return gravarLocais(estado.cadernos);
    try {
      await api(`cadernos?id=eq.${c.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ feitas: c.feitas }) });
    } catch { aviso("Não consegui guardar o andamento do caderno agora. Confira a conexão; na próxima resposta eu tento de novo."); }
  }

  async function apagarCaderno(c) {
    if (estado.nuvem) {
      try { await api(`cadernos?id=eq.${c.id}`, { method: "DELETE", headers: { Prefer: "return=minimal" } }); }
      catch { return aviso("Não consegui apagar o caderno agora."); }
    }
    estado.cadernos = estado.cadernos.filter((x) => x !== c);
    if (!estado.nuvem) gravarLocais(estado.cadernos);
    if (estado.sessao?.caderno === c) estado.sessao = null;
    desenharCadernos();
  }

  function novoCaderno(nome, ids) {
    const c = { id: crypto.randomUUID(), nome, questoes: ids, feitas: {}, criado_em: new Date().toISOString() };
    guardarNovo(c);
    abrirCaderno(c);
  }

  function abrirCaderno(c) {
    estado.sessao = { tipo: "caderno", caderno: c };
    mostrar("treinar");
    proxima();
  }

  function pendentesDoCaderno(c) {
    const porId = new Map(estado.questoes.map((q) => [q.id, q]));
    return c.questoes.filter((id) => !(id in c.feitas)).map((id) => porId.get(id)).filter(Boolean);
  }

  function resumoCaderno(c) {
    const feitas = Object.values(c.feitas).length, certas = Object.values(c.feitas).filter(Boolean).length;
    const faltam = pendentesDoCaderno(c).length;
    return { feitas, certas, faltam, total: feitas + faltam, erradas: Object.keys(c.feitas).filter((id) => !c.feitas[id]) };
  }

  const refazerErradas = (c) => novoCaderno(`Erros de ${c.nome.replace(/^Erros de /, "")}`, resumoCaderno(c).erradas);

  function desenharCadernos() {
    if (!estado.cadernos.length) return $("c-lista").replaceChildren(criar("p", { className: "discreto", textContent: "Nenhum caderno ainda. Monte o primeiro abaixo." }));
    $("c-lista").replaceChildren(...estado.cadernos.map((c) => {
      const r = resumoCaderno(c);
      const acoes = criar("div", { className: "acoes" });
      if (r.faltam) {
        const b = criar("button", { className: "principal", textContent: r.feitas ? "Continuar" : "Começar" });
        b.addEventListener("click", () => abrirCaderno(c));
        acoes.append(b);
      } else if (r.erradas.length) {
        const b = criar("button", { className: "principal", textContent: `Refazer as ${r.erradas.length} que errei` });
        b.addEventListener("click", () => refazerErradas(c));
        acoes.append(b);
      }
      const x = criar("button", { textContent: "Apagar" });
      x.addEventListener("click", () => { if (x.dataset.certeza) return apagarCaderno(c); x.dataset.certeza = "1"; x.textContent = "Confirmar: apagar caderno"; });
      acoes.append(x);
      const barra = criar("div", { className: "neutro" });
      barra.style.width = `${r.total ? (100 * r.feitas) / r.total : 0}%`;
      return criar("article", { className: "cartao caderno" },
        criar("p", { className: "sessao-titulo", textContent: c.nome }),
        criar("div", { className: "trilho" }, barra),
        criar("p", { className: "discreto", textContent: `${r.feitas} de ${r.total} respondidas${r.feitas ? `, ${Math.round((100 * r.certas) / r.feitas)}% de acerto` : ""}` }),
        acoes);
    }));
  }

  function desenharSessao() {
    const s = estado.sessao;
    $("sessao").hidden = !s;
    $("filtros-treino").hidden = !!s;
    $("contagem").hidden = s?.tipo === "caderno";
    $("s-trilho").hidden = s?.tipo !== "caderno";
    $("s-refazer").hidden = true;
    if (!s) return;
    $("s-sair").textContent = s.tipo === "caderno" ? "Voltar aos cadernos" : "Voltar aos filtros";
    if (s.tipo === "foco") {
      $("s-titulo").textContent = s.titulo;
      $("s-texto").textContent = "Só questões de prova deste assunto.";
      return;
    }
    const r = resumoCaderno(s.caderno);
    $("s-titulo").textContent = s.caderno.nome;
    $("s-barra").style.width = `${r.total ? (100 * r.feitas) / r.total : 0}%`;
    const acerto = r.feitas ? `${r.certas} certas, ${Math.round((100 * r.certas) / r.feitas)}% de acerto` : "";
    $("s-texto").textContent = r.faltam ? `${r.feitas} de ${r.total} respondidas${acerto ? `: ${acerto}` : ""}.` : `Caderno concluído: ${r.total} questões, ${acerto}.`;
    $("s-refazer").hidden = !!r.faltam || !r.erradas.length;
  }

  $("s-sair").addEventListener("click", () => {
    const era = estado.sessao?.tipo;
    estado.sessao = null;
    if (era === "caderno") { mostrar("cadernos"); }
    proxima();
  });
  $("s-refazer").addEventListener("click", () => refazerErradas(estado.sessao.caderno));
  $("form-caderno").addEventListener("change", previaCaderno);
  $("c-todas").addEventListener("click", () => { document.querySelectorAll("#c-materias input").forEach((i) => { i.checked = true; }); previaCaderno(); });
  $("c-nenhuma").addEventListener("click", () => { marcar("c-materias", []); previaCaderno(); });
  $("form-caderno").addEventListener("submit", (e) => {
    e.preventDefault();
    const ids = sortearCaderno(reservaDoCaderno(), Number($("c-qtd").value));
    if (!ids.length) return previaCaderno();
    const f = filtroCaderno();
    const nomes = f.materias.map(curto);
    const lista = nomes.length > 3 ? `${nomes.length} matérias` : nomes.join(", ");
    const nome = $("c-nome").value.trim() || `${lista}${f.bancas.length ? ` · ${f.bancas.join(", ")}` : ""}${$("c-foco").value === "mais" ? " · mais cobrados" : ""}`;
    $("c-nome").value = "";
    novoCaderno(nome.slice(0, 120), ids);
  });

  function irParaGerador(materias, f) {
    marcar("c-materias", materias);
    marcar("c-bancas", f?.bancas || []);
    marcar("c-carreiras", f?.carreiras || []);
    if (f) { $("c-de").value = f.de; $("c-ate").value = f.ate; }
    $("c-foco").value = "mais";
    mostrar("cadernos");
    $("form-caderno").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  $("x-caderno").addEventListener("click", () => { const f = filtroRaioX(); irParaGerador(f.materias, f); });
  $("e-caderno").addEventListener("click", () => irParaGerador([]));
  for (const id of ["x-materia", "x-banca", "x-carreira", "x-de", "x-ate"]) $(id).addEventListener("change", desenharRaioX);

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
