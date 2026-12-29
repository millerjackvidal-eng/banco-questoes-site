// Coach: feed diário. Fala direto com a API do Supabase; tudo o que vem do banco entra na tela como texto.
// A sessão é a mesma do banco de questões (mesmo endereço, mesmo login).
{
  const C = window.CONFIG || {};
  const URL_BASE = (C.SUPABASE_URL || "").replace(/\/+$/, "").replace(/\/rest\/v1$/, "");
  const CHAVE = C.SUPABASE_PUBLISHABLE_KEY || "";
  const AUTOR = "Jacson Miler";
  const AREAS = ["Tributário", "Imobiliário", "Empresarial", "Sucessões", "Trabalhista e previdenciário", "Finanças", "Investimento em imóveis", "IA", "Python"];
  const TIPOS = { aula: "Aula", noticia: "Notícia", caso: "Caso prático", coach: "Coach" };
  const MOTIVOS = ["Já sei isso", "Raso demais", "Fora do meu interesse", "Tem erro"];
  const POR_VEZ = 18, VOLTA = [7, 21, 60];
  const $ = (id) => document.getElementById(id);
  const estado = { posts: new Map(), marcas: new Map(), feitas: new Set(), revisoes: new Map(), roteiro: [], lidosAte: 0, area: "" };

  function criar(tag, props = {}, ...filhos) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === "ao") e.addEventListener("click", v);
      else if (k.startsWith("aria-") || k === "role") e.setAttribute(k, v);
      else e[k] = v;
    }
    e.append(...filhos.filter((f) => f != null && f !== false));
    return e;
  }

  // ---------- sessão e API ----------
  const SESSAO = "bq-sessao";
  const lerSessao = () => { try { return JSON.parse(localStorage.getItem(SESSAO)); } catch { return null; } };
  const gravarSessao = (s) => { try { s ? localStorage.setItem(SESSAO, JSON.stringify(s)) : localStorage.removeItem(SESSAO); } catch {} };

  let renovando = null;   // uma renovação por vez: o código de renovação só vale uma vez
  async function token() {
    const s = lerSessao();
    if (!s) return null;
    if (Date.now() < s.expira - 60000) return s.access_token;
    renovando ??= (async () => {
      const r = await fetch(`${URL_BASE}/auth/v1/token?grant_type=refresh_token`, {
        method: "POST", headers: { apikey: CHAVE, "Content-Type": "application/json" }, body: JSON.stringify({ refresh_token: s.refresh_token }),
      });
      if (!r.ok) { if (r.status < 500) gravarSessao(null); return null; }
      const d = await r.json();
      gravarSessao({ access_token: d.access_token, refresh_token: d.refresh_token, expira: Date.now() + d.expires_in * 1000 });
      return d.access_token;
    })().finally(() => { renovando = null; });
    return renovando;
  }

  async function api(caminho, opcoes = {}) {
    const t = await token();
    if (!t) throw new Error("sessao");
    const r = await fetch(`${URL_BASE}/rest/v1/${caminho}`, {
      ...opcoes, headers: { apikey: CHAVE, Authorization: `Bearer ${t}`, "Content-Type": "application/json", ...(opcoes.headers || {}) },
    });
    const texto = await r.text();
    if (!r.ok) throw new Error(`${r.status} ${texto.slice(0, 200)}`);
    return texto ? JSON.parse(texto) : null;
  }
  const gravar = (tabela, linha, chave = "id") => api(`${tabela}?on_conflict=${chave}`, {
    method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(linha),
  });

  function aviso(texto) { $("aviso").hidden = !texto; $("aviso").textContent = texto || ""; if (texto) $("aviso").scrollIntoView({ block: "center" }); }
  function falhou(e) {
    if (String(e.message) === "sessao") return mostrar("login");
    aviso(navigator.onLine === false ? "Sem internet agora. Tente de novo quando a conexão voltar." : `Não consegui falar com o banco: ${e.message}`);
  }

  // ---------- datas (sempre a data do aparelho) ----------
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const hoje = () => iso(new Date());
  const daqui = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
  const porExtenso = (s) => { const [a, m, d] = s.split("-").map(Number); const t = new Date(a, m - 1, d).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" }); return t[0].toUpperCase() + t.slice(1); };

  // ---------- markdown simples ----------
  function emLinha(texto) {
    texto = Artes.juntar(texto);
    const saida = [], re = /\*\*(.+?)\*\*|\*(.+?)\*|\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g;
    let i = 0, m;
    while ((m = re.exec(texto))) {
      if (m.index > i) saida.push(texto.slice(i, m.index));
      if (m[1]) saida.push(criar("strong", {}, ...emLinha(m[1])));
      else if (m[2]) saida.push(criar("em", {}, ...emLinha(m[2])));
      else saida.push(criar("a", { href: m[4], target: "_blank", rel: "noopener", textContent: m[3] }));
      i = re.lastIndex;
    }
    if (i < texto.length) saida.push(texto.slice(i));
    return saida;
  }
  function markdown(texto) {
    return texto.trim().split(/\n\s*\n/).map((b) => {
      const l = b.split("\n").map((x) => x.trim()).filter(Boolean);
      if (l[0].startsWith("#")) return criar("h4", {}, ...emLinha(l.join(" ").replace(/^#+\s*/, "")));
      if (l.every((x) => x.startsWith("- "))) return criar("ul", {}, ...l.map((x) => criar("li", {}, ...emLinha(x.slice(2)))));
      if (l.every((x) => /^\d+\. /.test(x))) return criar("ol", {}, ...l.map((x) => criar("li", {}, ...emLinha(x.replace(/^\d+\. /, "")))));
      if (l.length > 2 && l.every((x) => x.startsWith("|"))) {
        const cel = (x) => x.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
        const [cab, , ...corpo] = l;
        return criar("div", { className: "rola", tabIndex: 0 }, criar("table", {},
          criar("thead", {}, criar("tr", {}, ...cel(cab).map((c) => criar("th", { scope: "col" }, ...emLinha(c))))),
          criar("tbody", {}, ...corpo.map((x) => criar("tr", {}, ...cel(x).map((c) => criar("td", {}, ...emLinha(c))))))));
      }
      return criar("p", {}, ...emLinha(l.join(" ")));
    });
  }
  const semMarcas = (t) => t.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/\*\*(.+?)\*\*/g, "$1").replace(/\*(.+?)\*/g, "$1")
    .replace(/^#+\s*/gm, "").replace(/^\|[\s:|-]+\|$\n?/gm, "").replace(/^\|\s*(.+?)\s*\|$/gm, (_, x) => x.split("|").map((c) => c.trim()).join("; "));

  async function copiar(texto, botao) {
    const antes = botao.textContent;
    try { await navigator.clipboard.writeText(texto); botao.textContent = "Copiado"; } catch { botao.textContent = "Não consegui copiar"; }
    setTimeout(() => { botao.textContent = antes; }, 1800);
  }

  // ---------- post ----------
  const marca = (id) => estado.marcas.get(id) || { post_id: id, lido: false, salvo: false, nao_serve: null };
  async function marcar(id, mudanca) {
    const antes = marca(id), nova = { ...antes, ...mudanca, atualizado_em: new Date().toISOString() };
    estado.marcas.set(id, nova);
    try { await gravar("coach_marcas", nova, "post_id"); return true; } catch (e) { estado.marcas.set(id, antes); falhou(e); return false; }
  }

  const urlFoto = (f, w) => (f.url.startsWith("https://images.unsplash.com/") ? `${f.url.split("?")[0]}?w=${w}&q=80&fm=jpg&fit=max` : f.url);

  function cartao(p) {
    const caixa = criar("article", { className: "post" });
    const redesenhar = () => { const novo = cartao(p); caixa.replaceWith(novo); progresso(p.data); return novo; };
    if (marca(p.id).nao_serve) {
      caixa.className = "post dispensado";
      caixa.append(criar("p", { textContent: `${p.titulo} (${marca(p.id).nao_serve.toLowerCase()})` }),
        criar("button", { textContent: "Desfazer", ao: async () => { if (await marcar(p.id, { nao_serve: null })) redesenhar(); } }));
      return caixa;
    }
    const foto = (p.fotos || [])[0];
    if (foto) {
      const [x, y] = foto.foco || [0.5, 0.5];
      const img = criar("img", { src: urlFoto(foto, 900), alt: "", loading: "lazy", decoding: "async" });
      img.style.objectPosition = `${x * 100}% ${y * 100}%`;
      const fig = criar("figure", {}, img, criar("figcaption", { textContent: `Foto: ${foto.autor}, Unsplash` }));
      img.addEventListener("error", () => fig.remove());
      caixa.append(fig);
    }
    const corpo = criar("div", { className: "corpo", hidden: true });
    const ler = criar("button", { textContent: "Ler completo", "aria-expanded": "false" });
    ler.addEventListener("click", () => {
      const abrir = corpo.hidden;
      if (abrir && !corpo.childNodes.length) preencher(corpo, p);
      corpo.hidden = !abrir;
      ler.textContent = abrir ? "Recolher" : "Ler completo";
      ler.setAttribute("aria-expanded", String(abrir));
      if (abrir && !marca(p.id).lido) marcar(p.id, { lido: true }).then(() => progresso(p.data));
      if (!abrir) caixa.scrollIntoView({ block: "nearest" });
    });
    const salvar = criar("button", { textContent: marca(p.id).salvo ? "Salvo" : "Salvar", "aria-pressed": String(marca(p.id).salvo) });
    salvar.addEventListener("click", async () => {
      const s = !marca(p.id).salvo;
      if (await marcar(p.id, { salvo: s })) { salvar.textContent = s ? "Salvo" : "Salvar"; salvar.setAttribute("aria-pressed", String(s)); }
    });
    const texto = criar("button", { textContent: "Copiar texto" });
    texto.addEventListener("click", () => copiar(`${p.titulo}\n\n${semMarcas(p.corpo)}${p.fontes.length ? `\n\nFontes:\n${p.fontes.map((f) => [f.nome, f.url].filter(Boolean).join(": ")).join("\n")}` : ""}`, texto));
    const motivos = criar("div", { className: "motivos", hidden: true }, criar("p", { textContent: "Por quê? A próxima edição leva isso em conta." }),
      criar("div", {}, ...MOTIVOS.map((m) => criar("button", { textContent: m, ao: async () => { if (await marcar(p.id, { nao_serve: m })) redesenhar(); } }))));
    caixa.append(
      criar("p", { className: "meta" }, criar("b", { textContent: TIPOS[p.tipo] || p.tipo }), ` · ${p.area}`),
      criar("h3", { className: "titulo", textContent: Artes.juntar(p.titulo) }),
      criar("p", { className: "resumo" }, ...emLinha(p.resumo)), corpo,
      criar("div", { className: "acoes" }, ler,
        p.telas.length > 0 && criar("button", { className: "principal", textContent: "Criar post", ao: () => abrirCriar(p) }),
        salvar, texto, criar("button", { textContent: "Não me serve", ao: () => { motivos.hidden = !motivos.hidden; } })),
      motivos);
    return caixa;
  }

  function preencher(corpo, p) {
    corpo.append(...markdown(p.corpo));
    if (p.fontes.length || p.conferir) {
      corpo.append(criar("div", { className: "fontes" }, criar("strong", { textContent: "Fontes" }),
        ...p.fontes.map((f) => criar("p", {}, f.url ? criar("a", { href: f.url, target: "_blank", rel: "noopener", textContent: f.nome }) : f.nome)),
        p.conferir && criar("p", { className: "conferir" }, criar("strong", { textContent: "Conferir antes de publicar: " }), p.conferir)));
    }
  }

  // ---------- feed ----------
  const CAMPOS = "id,data,ordem,tipo,area,titulo,resumo,corpo,fontes,conferir,perguntas,tarefas,fotos,telas,legenda";
  async function carregarFeed(maisAntigos) {
    if (!maisAntigos) { estado.lidosAte = 0; $("feed-lista").replaceChildren(); }
    const filtro = estado.area ? `&area=eq.${encodeURIComponent(estado.area)}` : "";
    const posts = await api(`coach_posts?select=${CAMPOS}${filtro}&order=data.desc,ordem&limit=${POR_VEZ}&offset=${estado.lidosAte}`);
    if (!maisAntigos && $("feed-lista").childNodes.length) return;   // trocou de área durante a busca
    estado.lidosAte += posts.length;
    for (const p of posts) {
      estado.posts.set(p.id, p);
      let dia = document.querySelector(`[data-dia="${p.data}"]`);
      if (!dia) {
        dia = criar("section", {}, criar("div", { className: "dia" }, criar("h2", { textContent: porExtenso(p.data) }), criar("p")), criar("div"), criar("p", { className: "fim", hidden: true }));
        dia.dataset.dia = p.data;
        $("feed-lista").append(dia);
      }
      dia.children[1].append(cartao(p));
    }
    for (const d of new Set(posts.map((p) => p.data))) progresso(d);
    $("feed-mais").hidden = posts.length < POR_VEZ;
    if (!estado.lidosAte) $("feed-lista").append(criar("p", { className: "painel", textContent: estado.area ? `Ainda não há post de ${estado.area}.` : "A primeira edição ainda não chegou." }));
  }
  function progresso(data) {
    const dia = document.querySelector(`[data-dia="${data}"]`);
    if (!dia) return;
    const posts = [...estado.posts.values()].filter((p) => p.data === data && (!estado.area || p.area === estado.area));
    const vistos = posts.filter((p) => marca(p.id).lido || marca(p.id).nao_serve).length;
    dia.querySelector(".dia p").textContent = `${vistos} de ${posts.length} ${posts.length === 1 ? "lido" : "lidos"}`;
    const fim = dia.lastElementChild;
    fim.hidden = false;
    fim.textContent = vistos === posts.length ? "Edição concluída. As perguntas ficam na aba Coach." : "Fim da edição.";
  }

  async function desenharSalvos() {
    const ids = [...estado.marcas.values()].filter((m) => m.salvo).sort((a, b) => (a.atualizado_em < b.atualizado_em ? 1 : -1)).map((m) => m.post_id);
    const faltam = ids.filter((i) => !estado.posts.has(i));
    for (let i = 0; i < faltam.length; i += 40) {
      for (const p of await api(`coach_posts?select=${CAMPOS}&id=in.(${faltam.slice(i, i + 40).join(",")})`)) estado.posts.set(p.id, p);
    }
    $("salvos-lista").replaceChildren(...(ids.length ? ids.map((i) => estado.posts.get(i)).filter(Boolean).map(cartao)
      : [criar("p", { className: "painel", textContent: "Toque em Salvar em um post para guardá-lo aqui." })]));
  }

  // ---------- coach ----------
  // Pergunta nova aparece no dia seguinte ao post. Errou, volta em 3 dias; acertou, em 7, 21 e 60.
  function perguntasDeHoje() {
    const lista = [];
    for (const p of estado.roteiro) p.perguntas.forEach((q, i) => {
      const id = `${p.id}-p${i + 1}`, r = estado.revisoes.get(id);
      if (r ? r.proxima <= hoje() : p.data < hoje()) lista.push({ id, p, q, r, vence: r ? r.proxima : p.data });
    });
    return lista.sort((a, b) => (a.vence < b.vence ? -1 : 1));
  }
  const tarefasAbertas = () => estado.roteiro.flatMap((p) => p.tarefas.map((t, i) => ({ id: `${p.id}-t${i + 1}`, p, t }))).filter((x) => !estado.feitas.has(x.id));

  async function responder(x, ok) {
    const seguidos = ok ? (x.r?.acertos_seguidos || 0) + 1 : 0;
    const linha = { id: x.id, post_id: x.p.id, proxima: daqui(ok ? VOLTA[Math.min(seguidos, VOLTA.length) - 1] : 3), acertos_seguidos: seguidos,
      erros: (x.r?.erros || 0) + (ok ? 0 : 1), ultima_ok: ok, atualizado_em: new Date().toISOString() };
    try { await gravar("coach_revisoes", linha); estado.revisoes.set(x.id, linha); desenharCoach(); } catch (e) { falhou(e); }
  }

  function contarPendentes() { const n = perguntasDeHoje().length; $("pendentes").hidden = !n; $("pendentes").textContent = n; }

  function desenharCoach() {
    const perguntas = perguntasDeHoje(), tarefas = tarefasAbertas(), desde = daqui(-7);
    const lidos = [...estado.marcas.values()].filter((m) => m.lido && m.atualizado_em >= desde).length;
    const resp = [...estado.revisoes.values()].filter((r) => r.atualizado_em >= desde);
    $("coach-semana").textContent = `Últimos 7 dias: ${lidos} ${lidos === 1 ? "post lido" : "posts lidos"}, ${resp.length} ${resp.length === 1 ? "pergunta respondida" : "perguntas respondidas"}${resp.length ? `, ${resp.filter((r) => r.ultima_ok).length} certas` : ""}.`;
    $("coach-perguntas").replaceChildren(...(perguntas.length ? perguntas.slice(0, 5).map((x) => {
      const resposta = criar("p", { hidden: true }, ...emLinha(x.q.r));
      const acoes = criar("div", { className: "acoes" });
      const ver = criar("button", { textContent: "Ver resposta", ao: () => {
        resposta.hidden = false;
        acoes.replaceChildren(criar("button", { textContent: "Acertei", ao: () => responder(x, true) }), criar("button", { textContent: "Errei", ao: () => responder(x, false) }));
      } });
      acoes.append(ver);
      return criar("div", { className: "pergunta" }, criar("p", { className: "fraco", textContent: x.p.area }), criar("p", {}, criar("strong", {}, ...emLinha(x.q.p))), resposta, acoes);
    }) : [criar("p", { textContent: "Nenhuma pergunta para hoje. As dos posts de hoje aparecem amanhã." })]));
    if (perguntas.length > 5) $("coach-perguntas").append(criar("p", { className: "fraco", textContent: `Mais ${perguntas.length - 5} depois destas.` }));
    $("coach-tarefas").replaceChildren(...(tarefas.length ? tarefas.map((x) => {
      const cx = criar("input", { type: "checkbox" });
      cx.addEventListener("change", async () => {
        try {
          if (cx.checked) await gravar("coach_tarefas", { id: x.id, post_id: x.p.id });
          else await api(`coach_tarefas?id=eq.${x.id}`, { method: "DELETE" });
          cx.checked ? estado.feitas.add(x.id) : estado.feitas.delete(x.id);
        } catch (e) { cx.checked = !cx.checked; falhou(e); }
      });
      return criar("label", { className: "tarefa" }, cx, criar("span", {}, ...emLinha(x.t), criar("small", { textContent: `Do dia ${x.p.data.split("-").reverse().slice(0, 2).join("/")}` })));
    }) : [criar("p", { textContent: "Nenhuma tarefa aberta." })]));
    contarPendentes();
  }

  // ---------- criar post ----------
  const criacao = { post: null, rede: "linkedin", foto: 0, minha: null, telas: [], vez: 0 };
  const NOMES = { linkedin: "LinkedIn", feed: "Instagram feed", stories: "Instagram stories" };
  const slug = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, " ").trim().split(" ").slice(0, 6).join("-").toLowerCase();

  function abrirCriar(p) {
    Object.assign(criacao, { post: p, rede: "linkedin", foto: 0, minha: null });
    $("criar-legenda").value = p.legenda || "";
    $("criar-conferir").hidden = !p.conferir;
    $("criar-conferir").textContent = p.conferir ? `Conferir antes de publicar: ${p.conferir}` : "";
    for (const b of document.querySelectorAll("[data-rede]")) b.hidden = !Artes.telasDe(p.telas, b.dataset.rede).length;
    $("criar").showModal();
    $("criar").scrollTop = 0;
    atualizarCriar();
  }

  const carregarImagem = (src) => new Promise((ok, erro) => {
    const i = new Image();
    if (!src.startsWith("blob:")) i.crossOrigin = "anonymous";
    i.onload = () => ok(i); i.onerror = () => erro(new Error("foto")); i.src = src;
  });

  async function atualizarCriar() {
    const { post: p, rede } = criacao, vez = ++criacao.vez;
    document.querySelectorAll("[data-rede]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.rede === rede)));
    $("criar-legenda-caixa").hidden = rede === "stories";
    desenharFotos();
    $("criar-msg").textContent = "Criando as imagens...";
    $("criar-enviar").disabled = $("criar-baixar").disabled = true;
    let foto = null, semFoto = false;
    try {
      if (criacao.foto === "minha") foto = { img: await carregarImagem(criacao.minha), trocada: true };
      else if (criacao.foto !== null && p.fotos[criacao.foto]) {
        const f = p.fotos[criacao.foto];
        // endereço próprio (cors=1): evita que o navegador reaproveite a cópia do feed, que não serve para desenhar
        foto = { img: await carregarImagem(`${urlFoto(f, 1600)}&cors=1`), autor: f.autor, foco: f.foco, trocada: criacao.foto > 0 };
      }
    } catch { semFoto = true; }
    const telas = await Artes.gerar(p, rede, AUTOR, foto);
    if (vez !== criacao.vez) return;
    criacao.telas = telas;
    telas.forEach((t, i) => { t.canvas.setAttribute("role", "img"); t.canvas.setAttribute("aria-label", `Imagem ${i + 1} de ${telas.length}`); });
    $("criar-telas").replaceChildren(...telas.map((t) => t.canvas));
    $("criar-telas").scrollLeft = 0;
    const ruins = telas.map((t, i) => (t.problema ? i + 1 : 0)).filter(Boolean);
    $("criar-msg").textContent = [
      rede === "linkedin" ? `${telas.length} páginas em um PDF. No LinkedIn, escolha “Adicionar documento”.` : `${telas.length} ${telas.length === 1 ? "imagem" : "imagens"}.`,
      semFoto && "A foto não carregou; as imagens saíram sem ela.", ruins.length && `Confira a imagem ${ruins.join(" e ")}: o texto ficou apertado.`,
    ].filter(Boolean).join(" ");
    const oQue = rede === "linkedin" ? "PDF" : "imagens";
    let compartilha = false;
    try { compartilha = navigator.canShare?.({ files: [new File(["x"], rede === "linkedin" ? "a.pdf" : "a.jpg", { type: rede === "linkedin" ? "application/pdf" : "image/jpeg" })] }) || false; } catch {}
    $("criar-enviar").hidden = !compartilha;
    $("criar-enviar").textContent = `Enviar ${oQue}`;
    $("criar-baixar").textContent = `Baixar ${oQue}`;
    $("criar-baixar").className = compartilha ? "" : "principal";
    $("criar-enviar").disabled = $("criar-baixar").disabled = false;
    criacao.arquivos = arquivos(p, rede, telas);   // já deixa pronto: o envio precisa acontecer logo após o toque
    criacao.arquivos.catch(() => {});
  }

  function desenharFotos() {
    const { post: p } = criacao, opcoes = p.fotos.map((f, i) => [i, criar("img", { src: urlFoto(f, 200), alt: `Foto de ${f.autor}` })]);
    if (criacao.minha) opcoes.push(["minha", criar("img", { src: criacao.minha, alt: "Minha foto" })]);
    opcoes.push([null, "Sem foto"]);
    $("criar-fotos").replaceChildren(...opcoes.map(([v, filho]) => criar("button", { "aria-pressed": String(criacao.foto === v), ao: () => { criacao.foto = v; atualizarCriar(); } }, filho)),
      criar("button", { textContent: "Usar minha foto", ao: () => $("arquivo-foto").click() }));
  }

  async function arquivos(p, rede, telas) {
    const nome = `${slug(p.titulo)}-${rede}`, jpegs = await Promise.all(telas.map((t) => Artes.paraJpeg(t.canvas)));
    if (rede === "linkedin") return [new File([await Artes.paraPdf(jpegs, ...Artes.TAMANHO.linkedin)], `${nome}.pdf`, { type: "application/pdf" })];
    return jpegs.map((b, i) => new File([b], `${nome}-${i + 1}.jpg`, { type: "image/jpeg" }));
  }

  $("criar-enviar").addEventListener("click", async () => {
    try { await navigator.share({ files: await criacao.arquivos }); }
    catch (e) { if (e.name !== "AbortError") $("criar-msg").textContent = "O aparelho não deixou enviar direto. Use o botão de baixar."; }
  });
  $("criar-baixar").addEventListener("click", async () => {
    const vez = criacao.vez, dizer = (t) => { if (vez === criacao.vez) $("criar-msg").textContent = t; };
    const rede = NOMES[criacao.rede];
    try {
      for (const f of await criacao.arquivos) {
        const u = URL.createObjectURL(f), a = criar("a", { href: u, download: f.name });
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(u), 60000);
        await new Promise((r) => setTimeout(r, 350));   // o Chrome ignora downloads disparados juntos
      }
      dizer(`${rede}: arquivo salvo nos downloads.`);
    } catch { dizer("Não consegui montar o arquivo. Troque a foto e tente de novo."); }
  });
  $("criar-copiar").addEventListener("click", (e) => copiar($("criar-legenda").value, e.target));
  $("criar-fechar").addEventListener("click", () => $("criar").close());
  document.querySelectorAll("[data-rede]").forEach((b) => b.addEventListener("click", () => { criacao.rede = b.dataset.rede; atualizarCriar(); }));
  $("arquivo-foto").addEventListener("change", (e) => {
    const f = e.target.files[0];
    if (!f) return;
    if (criacao.minha) URL.revokeObjectURL(criacao.minha);
    criacao.minha = URL.createObjectURL(f); criacao.foto = "minha"; e.target.value = "";
    atualizarCriar();
  });

  // ---------- telas ----------
  function mostrar(id) {
    for (const s of ["login", "feed", "salvos", "coach"]) $(s).hidden = s !== id;
    $("menu").hidden = id === "login";
    $("caixa-area").hidden = id !== "feed";
    document.querySelectorAll("[data-aba]").forEach((b) => (b.dataset.aba === id ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current")));
    scrollTo(0, 0);
    if (id === "salvos") desenharSalvos().catch(falhou);
    if (id === "coach") desenharCoach();
  }
  document.querySelectorAll("[data-aba]").forEach((b) => b.addEventListener("click", () => { aviso(""); mostrar(b.dataset.aba); }));
  $("feed-mais").addEventListener("click", () => carregarFeed(true).catch(falhou));
  $("f-area").append(...AREAS.map((a) => new Option(a, a)));
  $("f-area").addEventListener("change", (e) => { estado.area = e.target.value; carregarFeed().catch(falhou); });
  $("sair").addEventListener("click", () => { gravarSessao(null); mostrar("login"); });

  $("form-login").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("login-msg").textContent = "Enviando...";
    // O link volta para o banco de questões, que já está liberado no Supabase. A sessão vale para os dois.
    const volta = new URL("../", location.href).href;
    const r = await fetch(`${URL_BASE}/auth/v1/otp?redirect_to=${encodeURIComponent(volta)}`, {
      method: "POST", headers: { apikey: CHAVE, "Content-Type": "application/json" }, body: JSON.stringify({ email: $("email").value.trim(), create_user: true }),
    }).catch(() => ({ ok: false }));
    $("login-msg").textContent = r.ok ? "Pronto. Abra o link do e-mail neste aparelho e depois volte aqui." : "Não consegui enviar o link. Confira o e-mail e tente de novo em um minuto.";
  });
  // Página que ficou aberta de um dia para o outro: recarrega para mostrar a edição nova.
  const aberta = hoje();
  const virouODia = () => { if (!document.hidden && hoje() !== aberta && !$("criar").open) location.reload(); };
  document.addEventListener("visibilitychange", virouODia);
  addEventListener("pageshow", virouODia);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && !$("login").hidden && lerSessao()) iniciar(); });

  async function iniciar() {
    if (!URL_BASE || !CHAVE) return aviso("Falta o arquivo config.js do banco de questões.");
    try {
      if (!(await token())) return mostrar("login");
      const [marcas, feitas, revisoes, roteiro] = await Promise.all([
        api("coach_marcas?select=*"), api("coach_tarefas?select=id"), api("coach_revisoes?select=*"),
        api("coach_posts?select=id,data,area,titulo,tarefas,perguntas&order=data.desc,ordem&limit=900"),
      ]);
      estado.marcas = new Map(marcas.map((m) => [m.post_id, m]));
      estado.feitas = new Set(feitas.map((t) => t.id));
      estado.revisoes = new Map(revisoes.map((r) => [r.id, r]));
      estado.roteiro = roteiro;
      contarPendentes();
      mostrar("feed");
      await carregarFeed();
    } catch (e) { falhou(e); }
  }
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  iniciar();
}
