// Banco de questões de Direito: telas do site.
// Fala direto com a API do Supabase (sem biblioteca externa). Tudo o que vem do banco entra na tela como texto.
{
  const C = window.CONFIG || {};
  const URL_BASE = (C.SUPABASE_URL || "").replace(/\/+$/, "").replace(/\/rest\/v1$/, "");
  const CHAVE = C.SUPABASE_PUBLISHABLE_KEY || "";
  const $ = (id) => document.getElementById(id);
  const estado = { questoes: [], respostas: [], atual: null, respondida: false, sessao: null, favoritas: new Set(), comentadas: new Set(), semTempo: false };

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
    for (const s of ["login", "treinar", "cadernos", "raiox", "estatisticas", "projeto"]) $(s).hidden = s !== id;
    $("menu").hidden = id === "login";
    document.querySelectorAll("#menu [data-aba]").forEach((b) => b.classList.toggle("ativo", b.dataset.aba === (id === "projeto" ? "estatisticas" : id)));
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
    const lerRespostas = (extra) => todas(`respostas?select=questao_id,acertou,respondida_em${extra}&order=respondida_em.desc,id.desc`);
    let comentadas;
    [estado.questoes, estado.respostas, comentadas] = await Promise.all([
      todas("questoes?select=id,tipo,materia,assunto,origem,banca,ano,orgao,cargo,status&status=in.(ativa,revisar)&order=id"),
      lerRespostas(",segundos").catch((e) => { if (!String(e.message).includes("segundos")) throw e; estado.semTempo = true; return lerRespostas(""); }),
      todas("questoes?select=id&detalhes=not.is.null&order=id"),
    ]);
    estado.comentadas = new Set(comentadas.map((q) => q.id));
    if (!estado.questoes.length) {
      aviso("Nenhuma questão apareceu. Se o banco já tem questões, o seu e-mail ainda não está liberado: no SQL Editor do Supabase, rode a última linha do schema.sql com o e-mail que você usou para entrar.");
    }
    const materias = [...new Set(estado.questoes.map((q) => q.materia))].sort((a, b) => a.localeCompare(b, "pt-BR"));
    const sel = $("f-materia");
    sel.length = 1;
    for (const m of materias) sel.add(new Option(m, m));
    for (const q of estado.questoes) { q.carreira = carreiraDe(q); q.grupo = grupoBanca(q); }
    prepararFiltros();
    await carregarGuardados();
    let escolhido = "";
    try { escolhido = localStorage.getItem("bq-escopo") || ""; } catch {}
    listarEscopos(escolhido);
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
  function desempenhoPorAssunto(respostas = estado.respostas) {
    const porId = new Map(estado.questoes.map((q) => [q.id, q]));
    const m = new Map();
    for (const r of respostas) {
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
      (modo !== "favoritas" || estado.favoritas.has(q.id)) &&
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
    if (estado.sessao?.tipo === "caderno") return pendentesDoCaderno(estado.sessao.caderno, estado.sessao.puladas)[0] || null;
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
    $("q-pular").hidden = false;
    desenharFavorita();
    cronometro.zerar();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  $("q-pular").addEventListener("click", () => {
    if (estado.sessao?.puladas) { estado.sessao.puladas.delete(estado.atual.id); estado.sessao.puladas.add(estado.atual.id); }
    proxima();
  });

  // Conta o tempo com a questão na tela; para quando você troca de app e nunca passa de 10 minutos.
  const cronometro = {
    desde: 0, soma: 0,
    zerar() { this.soma = 0; this.desde = document.hidden ? 0 : Date.now(); },
    pausar() { if (this.desde) this.soma += Date.now() - this.desde; this.desde = 0; },
    seguir() { if (!this.desde) this.desde = Date.now(); },
    segundos() { return Math.min(600, Math.max(1, Math.round((this.soma + (this.desde ? Date.now() - this.desde : 0)) / 1000))); },
  };
  document.addEventListener("visibilitychange", () => { document.hidden ? cronometro.pausar() : cronometro.seguir(); });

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
    const chaves = typeof d.dica === "string" && d.dica.startsWith("Palavras-chave:");
    campo("q-dica", chaves ? "Palavras-chave:" : "Para lembrar:", chaves ? d.dica.slice(15).trim() : d.dica);
    campo("q-aprofundamento", "Para ir além:", d.aprofundamento);
    campo("q-eixo", "Edital ENAP:", d.eixo_enap);
    campo("q-conferir", "A conferir:", d.a_conferir);
    campo("q-conferido", "", d.conferido);
    $("q-detalhes").hidden = !(ul.children.length || d.texto_legal || d.pegadinha || d.dica || d.aprofundamento || d.eixo_enap);
  }

  function mostrarComentario(q) {
    $("q-comentario").textContent = q.comentario || "";
    mostrarDetalhes(q);
    const d = [...(q.dispositivos || []), q.jurisprudencia].filter(Boolean);
    $("q-dispositivos").textContent = d.length ? `Fundamento: ${d.join("; ")}` : "";
    $("q-fonte").textContent = `Fonte: ${q.fonte}`;
    $("q-resultado").hidden = false;
  }

  async function salvar(resposta, certa) {
    const q = estado.atual, segundos = cronometro.segundos();
    $("q-pular").hidden = true;
    $("q-tempo").textContent = `Tempo: ${tempo(segundos)}`;
    estado.respostas.unshift({ questao_id: q.id, acertou: certa, respondida_em: new Date().toISOString(), segundos });
    if (estado.sessao?.tipo === "caderno") {
      const c = estado.sessao.caderno;
      c.feitas[q.id] = { ok: certa, s: segundos };
      desenharSessao();
      cadernos.mudar(c, { feitas: c.feitas }).then((ok) => { if (!ok) aviso("Não consegui guardar o andamento do caderno agora. Confira a conexão; na próxima resposta eu tento de novo."); });
    }
    const mandar = (corpo) => api("respostas", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify(corpo) });
    const corpo = { questao_id: q.id, resposta, acertou: certa };
    try {
      await mandar(estado.semTempo ? corpo : { ...corpo, segundos });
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
  function barraDeAcerto(nome, texto, d) {
    const p = d.resp ? Math.round((100 * d.ok) / d.resp) : 0;
    const enche = criar("div", { className: p >= 70 ? "bom" : p >= 50 ? "medio" : "fraco" });
    enche.style.width = `${p}%`;
    return criar("div", { className: "barra" },
      criar("div", { className: "rotulo" }, criar("span", { textContent: nome }), criar("span", { textContent: texto })),
      criar("div", { className: "trilho" }, enche));
  }

  function desenharEstatisticas() {
    const e = escopo();
    const total = e.respostas.length, acertos = e.respostas.filter((r) => r.acertou).length;
    $("e-respondidas").textContent = total;
    $("e-acerto").textContent = total ? `${Math.round((100 * acertos) / total)}%` : "0%";
    $("e-banco").textContent = e.questoes.length;
    $("e-banco-rotulo").textContent = e.projeto ? "nas matérias do projeto" : "no banco";
    const comTempo = e.respostas.filter((r) => r.segundos);
    $("e-tempo").textContent = comTempo.length ? `Tempo médio por questão: ${tempo(comTempo.reduce((s, r) => s + r.segundos, 0) / comTempo.length)}.` : "";
    desenharProjeto(e);
    desenharSemanas(e);
    const porId = new Map(e.questoes.map((q) => [q.id, q])), mat = new Map();
    for (const q of e.questoes) if (!mat.has(q.materia)) mat.set(q.materia, { resp: 0, ok: 0 });
    for (const r of e.respostas) {
      const q = porId.get(r.questao_id);
      if (!q) continue;
      const m = mat.get(q.materia);
      m.resp++;
      if (r.acertou) m.ok++;
    }
    const vistas = [...mat.entries()].filter(([, m]) => m.resp).sort((a, b) => a[1].ok / a[1].resp - b[1].ok / b[1].resp);
    const faltam = [...mat.entries()].filter(([, m]) => !m.resp).map(([nome]) => curto(nome)).sort((a, b) => a.localeCompare(b, "pt-BR"));
    $("e-materias").replaceChildren(...vistas.map(([nome, m]) => barraDeAcerto(nome, pct(m), m)));
    $("e-materias-faltam").textContent = !faltam.length ? "" : e.projeto ? `Ainda sem resposta: ${faltam.join(", ")}.` : `${faltam.length} matérias ainda sem resposta.`;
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
    const { respostas, provas } = escopo();
    const des = desempenhoPorAssunto(respostas);
    if (provas.length) {
      $("e-incidencia-msg").textContent = "Contados nas questões de provas oficiais que estão no banco. No Raio X você filtra por matéria, banca, carreira e ano.";
      tabelaDeAssuntos("e-incidencia", contarAssuntos(provas).slice(0, 12), true, des);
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
    const e = escopo();
    const porId = new Map(e.questoes.map((q) => [q.id, q]));
    const mat = new Map();
    for (const r of e.respostas) {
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

  const naSelecao = (sel, q) => q.materia in sel && (sel[q.materia] === null || sel[q.materia].includes(q.assunto || "Sem assunto"));

  // f: { selecao, bancas, carreiras, orgao, de, ate, comAulas }. Lista vazia ou seleção nula quer dizer "todas".
  function provasCom(f) {
    const tem = (lista, v) => !lista.length || lista.includes(v);
    const orgao = semAcento(f.orgao || "");
    return estado.questoes.filter((q) => {
      if (f.selecao && !naSelecao(f.selecao, q)) return false;
      if (q.origem !== "banca") return f.comAulas || f.bancas.includes(AULAS);
      return tem(f.bancas, q.grupo) && tem(f.carreiras, q.carreira) && q.ano >= f.de && q.ano <= f.ate && (!orgao || semAcento(q.orgao || "").includes(orgao));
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
  function tabelaDeAssuntos(destino, linhas, comMateria, des = desempenhoPorAssunto()) {
    const total = linhas.reduce((s, l) => s + l.questoes.length, 0);
    const maior = Math.max(1, ...linhas.map((l) => l.questoes.length));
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
    estado.sessao = { tipo: "foco", titulo: `${l.assunto} (${curto(l.materia)})`, texto: "Só questões de prova deste assunto.", questoes: l.questoes };
    mostrar("treinar");
    proxima();
  }

  // ---------- raio X ----------
  const filtroRaioX = () => ({
    selecao: { [$("x-materia").value]: null }, bancas: $("x-banca").value ? [$("x-banca").value] : [],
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

  // ---------- guardar no banco ----------
  // Cadernos, projetos e favoritas ficam no Supabase. Enquanto a tabela não existir, ficam só neste aparelho
  // e sobem sozinhos na primeira vez que o site abrir com a tabela criada.
  function loja(tabela, chave, colunas) {
    const LOCAL = `bq-${tabela}`;
    const lerLocais = () => { try { return JSON.parse(localStorage.getItem(LOCAL)) || []; } catch { return []; } };
    const gravarLocais = (l) => { try { localStorage.setItem(LOCAL, JSON.stringify(l)); } catch {} };
    const onde = (item) => `${tabela}?${chave}=eq.${encodeURIComponent(item[chave])}`;
    const mandar = (caminho, method, corpo, prefer = "return=minimal") => api(caminho, { method, headers: { Prefer: prefer }, ...(corpo ? { body: JSON.stringify(corpo) } : {}) });
    const o = {
      lista: [], nuvem: false,
      async carregar() {
        const locais = lerLocais();
        try {
          o.lista = await todas(`${tabela}?select=${colunas}&order=criado_em.desc,${chave}`);
          o.nuvem = true;
          if (locais.length) {
            await mandar(tabela, "POST", locais, "resolution=merge-duplicates,return=minimal");
            o.lista = [...locais, ...o.lista.filter((x) => !locais.some((l) => l[chave] === x[chave]))].sort((a, b) => b.criado_em.localeCompare(a.criado_em));
            gravarLocais([]);
          }
        } catch (e) {
          if (String(e.message) === "sessao") throw e;
          o.nuvem = false;
          o.lista = locais;
        }
      },
      // As três devolvem false quando não deu para gravar no banco.
      async criar(item) {
        o.lista.unshift(item);
        if (!o.nuvem) { gravarLocais(o.lista); return true; }
        try { await mandar(tabela, "POST", item); return true; } catch { return false; }
      },
      async mudar(item, campos) {
        Object.assign(item, campos);
        if (!o.nuvem) { gravarLocais(o.lista); return true; }
        try { await mandar(onde(item), "PATCH", campos); return true; } catch { return false; }
      },
      async apagar(item) {
        if (o.nuvem) { try { await mandar(onde(item), "DELETE"); } catch { return false; } }
        o.lista = o.lista.filter((x) => x !== item);
        if (!o.nuvem) gravarLocais(o.lista);
        return true;
      },
    };
    return o;
  }
  const cadernos = loja("cadernos", "id", "id,nome,questoes,feitas,criado_em");
  const projetos = loja("projetos", "id", "id,nome,config,criado_em");
  const favoritas = loja("favoritas", "questao_id", "questao_id,criado_em");

  async function carregarGuardados() {
    await Promise.all([cadernos.carregar(), projetos.carregar(), favoritas.carregar()]);
    const soAqui = !(cadernos.nuvem && projetos.nuvem && favoritas.nuvem);
    for (const id of ["c-aviso", "p-aviso"]) {
      $(id).hidden = !soAqui;
      $(id).textContent = soAqui ? "Parte do que você cria aqui (cadernos, projetos ou favoritas) está guardada só neste aparelho." : "";
    }
    estado.favoritas = new Set(favoritas.lista.map((f) => f.questao_id));
  }

  // ---------- favoritas ----------
  function desenharFavorita() {
    const sim = !!estado.atual && estado.favoritas.has(estado.atual.id);
    $("q-favorita").textContent = sim ? "★ Favorita" : "☆ Favoritar";
    $("q-favorita").setAttribute("aria-pressed", String(sim));
  }
  $("q-favorita").addEventListener("click", async () => {
    const id = estado.atual.id;
    let ok;
    if (estado.favoritas.delete(id)) ok = await favoritas.apagar(favoritas.lista.find((f) => f.questao_id === id));
    else { estado.favoritas.add(id); desenharFavorita(); ok = await favoritas.criar({ questao_id: id, criado_em: new Date().toISOString() }); }
    desenharFavorita();
    if (!ok) aviso("Não consegui guardar a favorita agora. Confira a conexão.");
  });

  // ---------- escolha de matérias e assuntos ----------
  // Seleção: { "Direito X": null } quer dizer a matéria inteira; { "Direito X": ["A", "B"] }, só esses assuntos.
  const semAcento = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

  function arvore(idRaiz, reserva, mudou) {
    const busca = criar("input", { type: "search", placeholder: "Pesquisar matéria ou assunto", autocomplete: "off" });
    busca.setAttribute("aria-label", "Pesquisar matéria ou assunto");
    const lista = criar("div", { className: "arvore" });
    $(idRaiz).replaceChildren(busca, lista);
    const abertas = new Set();
    let sel = {}, grupos = new Map();

    function contar() {
      grupos = new Map();
      for (const q of reserva()) {
        if (!grupos.has(q.materia)) grupos.set(q.materia, new Map());
        const g = grupos.get(q.materia), a = q.assunto || "Sem assunto";
        g.set(a, (g.get(a) || 0) + 1);
      }
    }
    const nomes = (m) => [...(grupos.get(m) || new Map()).keys()];
    const marcado = (m, a) => m in sel && (sel[m] === null || sel[m].includes(a));

    function alternar(m, a, ligar) {
      const todos = nomes(m);
      const atual = new Set(!(m in sel) ? [] : sel[m] === null ? todos : sel[m]);
      ligar ? atual.add(a) : atual.delete(a);
      if (!atual.size) delete sel[m];
      else sel[m] = todos.every((x) => atual.has(x)) ? null : [...atual];
    }

    function caixa(rotulo, n, ligado, aoMudar) {
      const i = criar("input", { type: "checkbox", checked: ligado });
      i.addEventListener("change", () => { aoMudar(i.checked); desenhar(); mudou(); });
      return [i, criar("label", { className: "marcar" }, i, criar("span", {}, rotulo, criar("small", { textContent: ` ${n}` })))];
    }

    function desenhar() {
      const termo = semAcento(busca.value.trim());
      const linhas = [];
      const materias = [...grupos.keys()].sort((a, b) => curto(a).localeCompare(curto(b), "pt-BR"));
      for (const m of materias) {
        const daMateria = [...grupos.get(m)].sort((a, b) => b[1] - a[1]);
        const casaMateria = !termo || semAcento(m).includes(termo);
        const mostra = casaMateria ? daMateria : daMateria.filter(([a]) => semAcento(a).includes(termo));
        if (!mostra.length) continue;
        const aberta = abertas.has(m) || (termo && !casaMateria);
        const [entrada, rotulo] = caixa(curto(m), daMateria.reduce((s, x) => s + x[1], 0), sel[m] === null, (v) => { if (v) sel[m] = null; else delete sel[m]; });
        entrada.indeterminate = Array.isArray(sel[m]);
        const abrir = criar("button", { type: "button", className: "abrir", textContent: aberta ? "Fechar" : "Assuntos" });
        abrir.setAttribute("aria-expanded", String(!!aberta));
        abrir.setAttribute("aria-label", `${aberta ? "Fechar" : "Ver"} assuntos de ${m}`);
        abrir.addEventListener("click", () => { abertas.has(m) ? abertas.delete(m) : abertas.add(m); desenhar(); });
        linhas.push(criar("div", { className: "materia" }, rotulo, ...(termo && !casaMateria ? [] : [abrir])));
        if (aberta) linhas.push(criar("div", { className: "assuntos" }, ...mostra.map(([a, n]) => caixa(a, n, marcado(m, a), (v) => alternar(m, a, v))[1])));
      }
      const topo = lista.scrollTop;
      lista.replaceChildren(...(linhas.length ? linhas : [criar("p", { className: "discreto", textContent: "Nada encontrado com esse nome ou com esses filtros." })]));
      lista.scrollTop = topo;
    }
    busca.addEventListener("input", desenhar);
    busca.addEventListener("keydown", (e) => { if (e.key === "Enter") e.preventDefault(); });
    return {
      get sel() { return sel; },
      definir(novo) { sel = structuredClone(novo); busca.value = ""; abertas.clear(); for (const m in sel) if (sel[m]) abertas.add(m); },
      todas() { for (const m of grupos.keys()) sel[m] = null; },
      atualizar() { contar(); desenhar(); },
      tirar(m, a) { a === undefined ? delete sel[m] : alternar(m, a, false); },
    };
  }

  // ---------- gerar caderno ----------
  const marcadas = (id) => [...document.querySelectorAll(`#${id} input:checked`)].map((i) => i.value);
  const marcar = (id, valores) => document.querySelectorAll(`#${id} input`).forEach((i) => { i.checked = valores.includes(i.value); });

  function fichasDe(id, itens) {
    $(id).replaceChildren(...itens.map((v) => criar("label", { className: "ficha" }, criar("input", { type: "checkbox", value: v }), criar("span", { textContent: v }))));
  }

  let arvoreC = null, arvoreP = null, anos = [];
  function prepararFiltros() {
    const provas = estado.questoes.filter((q) => q.origem === "banca");
    const porMateria = new Map();
    for (const q of provas) porMateria.set(q.materia, (porMateria.get(q.materia) || 0) + 1);
    const materias = [...porMateria.keys()].sort((a, b) => a.localeCompare(b, "pt-BR"));
    anos = [...new Set(provas.map((q) => q.ano))].sort((a, b) => a - b);
    fichasDe("c-bancas", [...GRUPOS, AULAS]);
    fichasDe("p-bancas", GRUPOS);
    for (const p of ["c", "p"]) fichasDe(`${p}-carreiras`, CARREIRAS);
    const opcoes = (id, lista, primeira) => $(id).replaceChildren(...(primeira ? [new Option(primeira, "")] : []), ...lista.map((v) => new Option(v, v)));
    opcoes("x-materia", materias);
    if (porMateria.size) $("x-materia").value = [...porMateria.entries()].sort((a, b) => b[1] - a[1])[0][0];
    opcoes("x-banca", GRUPOS, "Todas");
    opcoes("x-carreira", CARREIRAS, "Todas");
    for (const p of ["c", "x", "p"]) {
      opcoes(`${p}-de`, anos);
      opcoes(`${p}-ate`, anos);
      if (anos.length) $(`${p}-ate`).value = anos[anos.length - 1];
    }
    arvoreC = arvore("c-arvore", () => { const f = filtroCaderno(); return provasCom({ ...f, selecao: null }).filter(passaNasOpcoes()); }, () => previaCaderno(false));
    arvoreP = arvore("p-arvore", () => provasCom({ ...filtroProjeto(), selecao: null }), () => previaProjeto(false));
  }

  function filtroCaderno() {
    const bancas = marcadas("c-bancas");
    return {
      selecao: arvoreC ? arvoreC.sel : {}, bancas, carreiras: marcadas("c-carreiras"), orgao: $("c-orgao").value.trim(),
      de: Number($("c-de").value), ate: Number($("c-ate").value),
      comAulas: $("c-favoritas").checked && !bancas.length,   // favorita de aula também entra
    };
  }

  function passaNasOpcoes() {
    const ult = ultimaResposta(), sit = $("c-situacao").value, tipo = $("c-tipo").value;
    const fav = $("c-favoritas").checked, com = $("c-comentadas").checked, sem = $("c-semrevisar").checked;
    return (q) => {
      const r = ult.get(q.id);
      if (sit === "novas" && r) return false;
      if (sit === "erradas" && !(r && r.acertou === false)) return false;
      if (sit === "certas" && !(r && r.acertou === true)) return false;
      if (sit === "resolvidas" && !r) return false;
      return (!tipo || q.tipo === tipo) && (!fav || estado.favoritas.has(q.id)) && (!com || estado.comentadas.has(q.id)) && (!sem || q.status !== "revisar");
    };
  }

  function embaralhar(lista) {
    const l = [...lista];
    for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; }
    return l;
  }

  // Questões disponíveis por matéria. Em "os que mais caem": na matéria inteira, os 5 assuntos mais cobrados;
  // se você escolheu os assuntos ou pediu só favoritas, erradas etc., todos eles, com mais questões para o que mais cai.
  function reservaDoCaderno() {
    const f = filtroCaderno(), passa = passaNasOpcoes();
    const provas = provasCom(f);
    const recorte = $("c-favoritas").checked || $("c-comentadas").checked || !["", "novas"].includes($("c-situacao").value);
    return Object.keys(f.selecao).map((m) => {
      const daMateria = provas.filter((q) => q.materia === m);
      if ($("c-foco").value === "todos") return [{ peso: 1, questoes: daMateria.filter(passa) }];
      const ranking = contarAssuntos(daMateria);
      return (f.selecao[m] === null && !recorte ? ranking.slice(0, 5) : ranking).map((a) => ({ peso: a.questoes.length, questoes: a.questoes.filter(passa) }));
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

  function filtrosAtivos() {
    const f = filtroCaderno(), l = [];
    for (const m of Object.keys(f.selecao)) {
      if (f.selecao[m] === null) l.push([curto(m), () => arvoreC.tirar(m)]);
      else for (const a of f.selecao[m]) l.push([`${curto(m)}: ${a}`, () => arvoreC.tirar(m, a)]);
    }
    for (const id of ["c-bancas", "c-carreiras"]) for (const v of marcadas(id)) l.push([v, () => marcar(id, marcadas(id).filter((x) => x !== v))]);
    if (f.orgao) l.push([`Órgão: ${f.orgao}`, () => { $("c-orgao").value = ""; }]);
    if (anos.length && (f.de !== anos[0] || f.ate !== anos[anos.length - 1])) l.push([`Provas de ${f.de} a ${f.ate}`, () => { $("c-de").value = anos[0]; $("c-ate").value = anos[anos.length - 1]; }]);
    for (const id of ["c-situacao", "c-tipo"]) if ($(id).value) l.push([$(id).selectedOptions[0].textContent, () => { $(id).value = ""; }]);
    for (const id of ["c-favoritas", "c-comentadas", "c-semrevisar"]) if ($(id).checked) l.push([$(id).parentElement.textContent.trim(), () => { $(id).checked = false; }]);
    return l;
  }

  function previaCaderno(refazerArvore = true) {
    if (refazerArvore) arvoreC.atualizar();
    const ativos = filtrosAtivos();
    $("c-ativos-titulo").textContent = `Filtros ativos: ${ativos.length}`;
    $("c-limpar").hidden = !ativos.length;
    $("c-ativos").replaceChildren(...ativos.map(([rotulo, tirar]) => {
      const b = criar("button", { type: "button", className: "ativo", textContent: `${rotulo} ✕` });
      b.setAttribute("aria-label", `Tirar o filtro ${rotulo}`);
      b.addEventListener("click", () => { tirar(); previaCaderno(); });
      return b;
    }));
    const total = reservaDoCaderno().reduce((s, gs) => s + gs.reduce((t, g) => t + g.questoes.length, 0), 0);
    const qtd = Number($("c-qtd").value);
    $("c-gerar").disabled = !total;
    $("c-previa").textContent = !Object.keys(arvoreC.sel).length ? "Marque pelo menos uma matéria ou um assunto."
      : !total ? "Nenhuma questão atende a esses filtros."
      : `${total} ${total === 1 ? "questão encontrada" : "questões encontradas"}${total < qtd ? "; o caderno terá todas elas." : `; o caderno terá ${qtd}.`}`;
  }

  function limparGerador() {
    arvoreC.definir({});
    marcar("c-bancas", []); marcar("c-carreiras", []);
    $("c-orgao").value = ""; $("c-situacao").value = ""; $("c-tipo").value = "";
    for (const id of ["c-favoritas", "c-comentadas", "c-semrevisar"]) $(id).checked = false;
    if (anos.length) { $("c-de").value = anos[0]; $("c-ate").value = anos[anos.length - 1]; }
  }

  function irParaGerador(f) {
    limparGerador();
    if (f) {
      arvoreC.definir(f.selecao || {});
      marcar("c-bancas", f.bancas || []); marcar("c-carreiras", f.carreiras || []);
      if (f.de) $("c-de").value = f.de;
      if (f.ate) $("c-ate").value = f.ate;
    }
    $("c-situacao").value = "novas";
    $("c-foco").value = "mais";
    mostrar("cadernos");
    $("form-caderno").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  $("form-caderno").addEventListener("change", (e) => { if (!e.target.closest("#c-arvore") && !["c-nome", "c-orgao"].includes(e.target.id)) previaCaderno(); });
  $("c-orgao").addEventListener("input", () => previaCaderno());
  $("c-todas").addEventListener("click", () => { arvoreC.todas(); previaCaderno(); });
  $("c-limpar").addEventListener("click", () => { limparGerador(); previaCaderno(); });
  $("form-caderno").addEventListener("submit", (e) => {
    e.preventDefault();
    const ids = sortearCaderno(reservaDoCaderno(), Number($("c-qtd").value));
    if (!ids.length) return previaCaderno();
    const f = filtroCaderno(), nomes = Object.keys(f.selecao);
    const partes = [nomes.length > 3 ? `${nomes.length} matérias` : nomes.map((m) => (f.selecao[m]?.length === 1 ? f.selecao[m][0] : curto(m))).join(", ")];
    if ($("c-favoritas").checked) partes.push("favoritas");
    if (f.bancas.length) partes.push(f.bancas.join(", "));
    if ($("c-foco").value === "mais") partes.push("mais cobrados");
    const nome = $("c-nome").value.trim() || partes.join(" · ");
    $("c-nome").value = "";
    novoCaderno(nome, ids);
  });

  // ---------- cadernos ----------
  const acertou = (v) => (v && typeof v === "object" ? v.ok : v);
  const segundosDe = (v) => (v && typeof v === "object" ? v.s || 0 : 0);
  const tempo = (s) => (s >= 3600 ? `${Math.floor(s / 3600)}h${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}min` : s >= 60 ? `${Math.floor(s / 60)}min${String(Math.round(s % 60)).padStart(2, "0")}s` : `${Math.round(s)}s`);
  const dia = (iso) => new Date(iso).toLocaleDateString("pt-BR");

  async function novoCaderno(nome, ids) {
    const c = { id: crypto.randomUUID(), nome: nome.slice(0, 120), questoes: ids, feitas: {}, criado_em: new Date().toISOString() };
    const guardou = cadernos.criar(c);
    abrirCaderno(c);
    if (!(await guardou)) aviso("O caderno foi criado, mas não consegui guardá-lo no banco. Confira a conexão.");
  }

  function abrirCaderno(c) {
    estado.sessao = { tipo: "caderno", caderno: c, puladas: new Set() };
    mostrar("treinar");
    proxima();
  }

  function pendentesDoCaderno(c, puladas) {
    const porId = new Map(estado.questoes.map((q) => [q.id, q]));
    const l = c.questoes.filter((id) => !(id in c.feitas)).map((id) => porId.get(id)).filter(Boolean);
    if (!puladas?.size) return l;
    const ordem = [...puladas];
    return [...l.filter((q) => !puladas.has(q.id)), ...l.filter((q) => puladas.has(q.id)).sort((a, b) => ordem.indexOf(a.id) - ordem.indexOf(b.id))];
  }

  function resumoCaderno(c) {
    const ids = Object.keys(c.feitas), certas = ids.filter((id) => acertou(c.feitas[id])), erradas = ids.filter((id) => !acertou(c.feitas[id]));
    const brancas = pendentesDoCaderno(c).map((q) => q.id);
    return { ids, certas, erradas, brancas, feitas: ids.length, faltam: brancas.length, total: ids.length + brancas.length, segundos: ids.reduce((s, id) => s + segundosDe(c.feitas[id]), 0) };
  }

  const refazerErradas = (c) => novoCaderno(`Erros de ${c.nome.replace(/^Erros de /, "")}`, resumoCaderno(c).erradas);

  // Quadro de desempenho de um caderno, com um botão para gerar outro a partir de cada grupo.
  function desempenhoDoCaderno(c) {
    const r = resumoCaderno(c);
    const linha = (rotulo, valor, ids, nome) => {
      const td = criar("td", { className: "acao" });
      if (ids?.length) {
        const b = criar("button", { className: "pequeno", textContent: "Gerar caderno" });
        b.setAttribute("aria-label", `Gerar caderno com: ${rotulo}`);
        b.addEventListener("click", () => novoCaderno(`${nome} de ${c.nome}`, ids));
        td.append(b);
      }
      return criar("tr", {}, criar("td", { textContent: rotulo }), criar("td", { className: "numero", textContent: valor }), td);
    };
    const barras = criar("div", { className: "trilho dupla" });
    if (r.feitas) {
      const v = criar("div", { className: "bom" }), e = criar("div", { className: "fraco" });
      v.style.width = `${(100 * r.certas.length) / r.feitas}%`; e.style.width = `${(100 * r.erradas.length) / r.feitas}%`;
      barras.append(v, e);
    }
    const porId = new Map(estado.questoes.map((q) => [q.id, q])), ass = new Map();
    for (const id of r.ids) {
      const q = porId.get(id);
      if (!q) continue;
      const k = chaveAssunto(q), d = ass.get(k) || { nome: q.assunto || "Sem assunto", materia: q.materia, resp: 0, ok: 0 };
      d.resp++; if (acertou(c.feitas[id])) d.ok++;
      ass.set(k, d);
    }
    const porAssunto = [...ass.values()].sort((a, b) => a.ok / a.resp - b.ok / b.resp || b.resp - a.resp);
    return criar("div", { className: "desempenho" },
      criar("div", { className: "tabela" }, criar("table", {},
        linha("Questões", String(r.total)),
        linha("Resolvidas", String(r.feitas), r.ids, "Resolvidas"),
        linha("Acertos", r.feitas ? `${r.certas.length} (${Math.round((100 * r.certas.length) / r.feitas)}%)` : "0", r.certas, "Acertos"),
        linha("Erros", r.feitas ? `${r.erradas.length} (${Math.round((100 * r.erradas.length) / r.feitas)}%)` : "0", r.erradas, "Erros"),
        linha("Em branco", String(r.faltam), r.brancas, "Em branco"),
        linha("Tempo total", r.segundos ? tempo(r.segundos) : "ainda sem registro"),
        linha("Tempo médio por resolvida", r.segundos ? tempo(r.segundos / r.feitas) : "ainda sem registro"),
        linha("Criado em", dia(c.criado_em)))),
      ...(r.feitas ? [barras, criar("p", { className: "discreto", textContent: "Acerto por assunto neste caderno, do menor para o maior:" }),
        criar("ul", { className: "lista-assuntos" }, ...porAssunto.map((d) => criar("li", { textContent: `${d.nome} (${curto(d.materia)}): ${d.ok} de ${d.resp}` })))] : []));
  }

  function botaoApagar(rotulo, aoConfirmar) {
    const x = criar("button", { textContent: "Apagar" });
    x.addEventListener("click", () => { if (x.dataset.certeza) return aoConfirmar(); x.dataset.certeza = "1"; x.textContent = `Confirmar: apagar ${rotulo}`; });
    return x;
  }

  const abertos = new Set();
  function desenharCadernos() {
    if (!cadernos.lista.length) return $("c-lista").replaceChildren(criar("p", { className: "discreto", textContent: "Nenhum caderno ainda. Monte o primeiro abaixo." }));
    $("c-lista").replaceChildren(...cadernos.lista.map((c) => {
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
      const aberto = abertos.has(c.id);
      const d = criar("button", { textContent: aberto ? "Fechar desempenho" : "Desempenho" });
      d.setAttribute("aria-expanded", String(aberto));
      d.addEventListener("click", () => { aberto ? abertos.delete(c.id) : abertos.add(c.id); desenharCadernos(); });
      acoes.append(d, botaoApagar("caderno", async () => {
        if (!(await cadernos.apagar(c))) return aviso("Não consegui apagar o caderno agora.");
        if (estado.sessao?.caderno === c) estado.sessao = null;
        desenharCadernos();
      }));
      const barra = criar("div", { className: "neutro" });
      barra.style.width = `${r.total ? (100 * r.feitas) / r.total : 0}%`;
      return criar("article", { className: "cartao caderno" },
        criar("p", { className: "sessao-titulo", textContent: c.nome }),
        criar("div", { className: "trilho" }, barra),
        criar("p", { className: "discreto", textContent: `${r.feitas} de ${r.total} respondidas${r.feitas ? `, ${Math.round((100 * r.certas.length) / r.feitas)}% de acerto` : ""}` }),
        acoes, ...(aberto ? [desempenhoDoCaderno(c)] : []));
    }));
  }

  function desenharSessao() {
    const s = estado.sessao;
    $("sessao").hidden = !s;
    $("filtros-treino").hidden = !!s;
    $("form-busca").hidden = !!s;
    $("contagem").hidden = s?.tipo === "caderno";
    $("s-trilho").hidden = s?.tipo !== "caderno";
    $("s-refazer").hidden = true;
    $("s-guardar").hidden = s?.tipo !== "foco";
    if (!s) return;
    $("s-sair").textContent = s.tipo === "caderno" ? "Voltar aos cadernos" : "Voltar aos filtros";
    $("s-titulo").textContent = s.tipo === "foco" ? s.titulo : s.caderno.nome;
    if (s.tipo === "foco") { $("s-texto").textContent = s.texto; return; }
    const r = resumoCaderno(s.caderno);
    $("s-barra").style.width = `${r.total ? (100 * r.feitas) / r.total : 0}%`;
    const acerto = r.feitas ? `${r.certas.length} ${r.certas.length === 1 ? "certa" : "certas"}, ${Math.round((100 * r.certas.length) / r.feitas)}% de acerto` : "";
    $("s-texto").textContent = r.faltam ? `${r.feitas} de ${r.total} respondidas${acerto ? `: ${acerto}` : ""}.`
      : `Caderno concluído: ${r.total} questões, ${acerto}${r.segundos ? `, ${tempo(r.segundos / r.feitas)} em média` : ""}.`;
    $("s-refazer").hidden = !!r.faltam || !r.erradas.length;
  }

  $("s-sair").addEventListener("click", () => {
    const era = estado.sessao?.tipo;
    estado.sessao = null;
    if (era === "caderno") mostrar("cadernos");
    proxima();
  });
  $("s-refazer").addEventListener("click", () => refazerErradas(estado.sessao.caderno));
  $("s-guardar").addEventListener("click", () => novoCaderno(estado.sessao.titulo, embaralhar(estado.sessao.questoes).slice(0, 200).map((q) => q.id)));

  // ---------- busca no enunciado ----------
  $("form-busca").addEventListener("submit", async (e) => {
    e.preventDefault();
    const termo = $("b-termo").value.replace(/[*%_\\]/g, " ").replace(/\s+/g, " ").trim();
    if (termo.length < 3) { $("b-msg").textContent = "Digite pelo menos 3 letras."; return; }
    $("b-msg").textContent = "Procurando...";
    const mat = $("f-materia").value;
    try {
      const achadas = await todas(`questoes?select=id&status=in.(ativa,revisar)&enunciado=ilike.${encodeURIComponent(`*${termo}*`)}${mat ? `&materia=eq.${encodeURIComponent(mat)}` : ""}&order=id`);
      const ids = new Set(achadas.map((q) => q.id)), questoes = estado.questoes.filter((q) => ids.has(q.id));
      if (!questoes.length) { $("b-msg").textContent = `Nenhum enunciado traz “${termo}”. A busca considera os acentos.`; return; }
      $("b-msg").textContent = "";
      estado.sessao = { tipo: "foco", titulo: `Busca: ${termo}`, texto: `${questoes.length} ${questoes.length === 1 ? "questão traz" : "questões trazem"} esse trecho no enunciado${mat ? `, em ${curto(mat)}` : ""}.`, questoes };
      proxima();
    } catch (erro) {
      if (String(erro.message) === "sessao") return mostrar("login");
      $("b-msg").textContent = "Não consegui buscar agora. Tente um trecho mais específico ou confira a conexão.";
    }
  });

  // ---------- projetos ----------
  let editando = null;
  const projetoAtual = () => projetos.lista.find((p) => p.id === $("e-escopo").value) || null;

  // O que a tela de estatísticas mostra: tudo, ou só as matérias e o período de um projeto.
  function escopo() {
    const p = projetoAtual();
    if (!p) return { projeto: null, questoes: estado.questoes, respostas: estado.respostas, provas: estado.questoes.filter((q) => q.origem === "banca") };
    const c = p.config, questoes = estado.questoes.filter((q) => naSelecao(c.selecao, q)), ids = new Set(questoes.map((q) => q.id));
    const inicio = new Date(`${c.inicio}T00:00:00`);
    return { projeto: p, questoes, respostas: estado.respostas.filter((r) => ids.has(r.questao_id) && new Date(r.respondida_em) >= inicio), provas: provasCom(c) };
  }

  function listarEscopos(escolhido = $("e-escopo").value) {
    $("e-escopo").replaceChildren(new Option("Geral: todas as questões", ""), ...projetos.lista.map((p) => new Option(p.nome, p.id)));
    $("e-escopo").value = projetos.lista.some((p) => p.id === escolhido) ? escolhido : "";
    try { localStorage.setItem("bq-escopo", $("e-escopo").value); } catch {}
  }

  const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

  function filtroProjeto() {
    return { selecao: arvoreP ? arvoreP.sel : {}, bancas: marcadas("p-bancas"), carreiras: marcadas("p-carreiras"), de: Number($("p-de").value), ate: Number($("p-ate").value) };
  }

  function previaProjeto(refazerArvore = true) {
    if (refazerArvore) arvoreP.atualizar();
    const n = Object.keys(arvoreP.sel).length, total = provasCom(filtroProjeto()).length;
    $("p-salvar").disabled = !n;
    $("p-previa").textContent = n ? `${total} questões de prova servem de base para a incidência deste projeto.` : "Marque pelo menos uma matéria ou um assunto do edital.";
  }

  function abrirProjeto(p) {
    editando = p;
    const c = p?.config || {};
    $("p-titulo").textContent = p ? "Editar projeto" : "Novo projeto";
    $("p-nome").value = p?.nome || "";
    $("p-prova").value = c.prova || "";
    $("p-inicio").value = c.inicio || hoje();
    marcar("p-bancas", c.bancas || []); marcar("p-carreiras", c.carreiras || []);
    if (anos.length) { $("p-de").value = c.de || anos[0]; $("p-ate").value = c.ate || anos[anos.length - 1]; }
    arvoreP.definir(c.selecao || {});
    mostrar("projeto");
    previaProjeto();
    window.scrollTo({ top: 0 });
  }

  $("form-projeto").addEventListener("change", (e) => { if (!e.target.closest("#p-arvore")) previaProjeto(); });
  $("form-projeto").addEventListener("submit", async (e) => {
    e.preventDefault();
    const config = { ...filtroProjeto(), selecao: structuredClone(arvoreP.sel), inicio: $("p-inicio").value || hoje(), prova: $("p-prova").value || null };
    const nome = $("p-nome").value.trim();
    if (!nome || !Object.keys(config.selecao).length) return previaProjeto();
    let p = editando, guardou;
    if (p) guardou = projetos.mudar(p, { nome, config });
    else { p = { id: crypto.randomUUID(), nome, config, criado_em: new Date().toISOString() }; guardou = projetos.criar(p); }
    listarEscopos(p.id);
    mostrar("estatisticas");
    window.scrollTo({ top: 0 });
    if (!(await guardou)) aviso("Não consegui guardar o projeto no banco. Confira a conexão e salve de novo.");
  });
  $("p-cancelar").addEventListener("click", () => mostrar("estatisticas"));
  $("e-novo").addEventListener("click", () => abrirProjeto(null));
  $("e-escopo").addEventListener("change", () => { listarEscopos(); mostrar("estatisticas"); });

  function desenharProjeto(e) {
    const p = e.projeto;
    $("e-projeto").hidden = !p;
    $("e-prioridades-secao").hidden = !p;
    if (!p) return;
    const c = p.config, linhas = [];
    if (c.prova) {
      const dias = Math.round((new Date(`${c.prova}T00:00:00`) - new Date(`${hoje()}T00:00:00`)) / 86400000);
      linhas.push(dias > 1 ? `Faltam ${dias} dias para a prova (${dia(`${c.prova}T00:00:00`)}).` : dias === 1 ? "A prova é amanhã." : dias === 0 ? "A prova é hoje." : `A prova foi em ${dia(`${c.prova}T00:00:00`)}.`);
    }
    linhas.push(`Conta as respostas desde ${dia(`${c.inicio}T00:00:00`)}.`);
    const filtros = [...c.bancas, ...c.carreiras].join(", ");
    linhas.push(`Incidência medida em ${e.provas.length} questões de prova${filtros ? ` (${filtros})` : ""}, de ${c.de} a ${c.ate}.`);
    const daProva = new Set(e.provas.map((q) => q.id)), feitas = new Set(e.respostas.map((r) => r.questao_id).filter((id) => daProva.has(id))).size;
    if (e.provas.length) linhas.push(`Você já resolveu ${feitas} delas.`);
    $("e-projeto-texto").textContent = linhas.join(" ");
    const gerar = criar("button", { className: "principal", textContent: "Gerar caderno do projeto" });
    gerar.addEventListener("click", () => irParaGerador(c));
    const editar = criar("button", { textContent: "Editar" });
    editar.addEventListener("click", () => abrirProjeto(p));
    $("e-projeto-acoes").replaceChildren(gerar, editar, botaoApagar("projeto", async () => {
      if (!(await projetos.apagar(p))) return aviso("Não consegui apagar o projeto agora.");
      listarEscopos("");
      mostrar("estatisticas");
    }));
    // Prioridade: quanto o assunto cai vezes o quanto você ainda erra. Sem resposta, conta como 50% de acerto.
    const des = desempenhoPorAssunto(e.respostas);
    const nota = (l) => { const d = des.get(l.chave) || { ok: 0, resp: 0 }; return l.questoes.length * (1 - (d.ok + 1) / (d.resp + 2)); };
    const ranking = contarAssuntos(e.provas).map((l) => [nota(l), l]).sort((a, b) => b[0] - a[0]).slice(0, 10).map((x) => x[1]);
    tabelaDeAssuntos("e-prioridades", ranking, true, des);
  }

  function desenharSemanas(e) {
    const semanas = new Map();
    for (const r of e.respostas) {
      const d = new Date(r.respondida_em);
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - ((d.getDay() + 6) % 7));    // segunda-feira daquela semana
      const s = semanas.get(d.getTime()) || { resp: 0, ok: 0 };
      s.resp++; if (r.acertou) s.ok++;
      semanas.set(d.getTime(), s);
    }
    const linhas = [...semanas.entries()].sort((a, b) => b[0] - a[0]).slice(0, 8);
    $("e-semanas").replaceChildren(...(linhas.length ? linhas.map(([t, s]) => barraDeAcerto(`Semana de ${dia(t).slice(0, 5)}`, `${s.resp} ${s.resp === 1 ? "questão" : "questões"}, ${Math.round((100 * s.ok) / s.resp)}% de acerto`, s))
      : [criar("p", { className: "discreto", textContent: "Aparece quando você responder a primeira questão." })]));
  }

  $("x-caderno").addEventListener("click", () => irParaGerador(filtroRaioX()));
  $("e-caderno").addEventListener("click", () => { const p = projetoAtual(); irParaGerador(p ? p.config : null); });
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
