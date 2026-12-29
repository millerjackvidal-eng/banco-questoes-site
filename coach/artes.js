// Desenha as artes do post no próprio aparelho (canvas). Não usa IA nem servidor.
// Cada tela é um objeto do roteiro: { tipo, titulo, sub, texto, linhas, itens, barras, rotulos, nota, fonte, fundo, foto, em }.
window.Artes = (() => {
  const TAMANHO = { linkedin: [1080, 1350], feed: [1080, 1350], stories: [1080, 1920] };
  const M = 80;                                   // margem lateral
  const TOPO = { linkedin: 80, feed: 80, stories: 270 };  // nos stories, o Instagram cobre o topo e o rodapé
  const BASE = { linkedin: 80, feed: 80, stories: 360 };
  const CORES = {
    escuro: { fundo: "#13233A", tinta: "#F4F1EA", fraca: "#9AA9B5", forte: "#E58A55", linha: "#4A5B70" },
    claro: { fundo: "#F4F1EA", tinta: "#13233A", fraca: "#56687A", forte: "#A94F20", linha: "#B4BCC2" },
  };
  const BARRO = "#C1622F";
  const serifa = (px) => `600 ${px}px Serifa, Georgia, serif`;
  const corpo = (px, peso = 400) => `${peso} ${px}px Corpo, Arial, sans-serif`;

  // Mantém juntos "R$ 900 mil", "5 anos", "art. 156", "§ 2º" e "Tema 796".
  const juntar = (t) => String(t).replace(/(R\$|§|\bart\.|\barts\.|\bnº|\bTema|\bLC|\bNBR|\bLei) (?=\d)/gi, "$1\u00a0").replace(/(\d) (?=(mil|milhão|milhões|bilhão|bilhões|anos?|dias|meses)\b)/g, "$1\u00a0");

  // Quebra o texto em linhas; *trecho* sai na cor de destaque.
  function quebrar(c, texto, fonte, largura) {
    c.font = fonte;
    const palavras = [];
    juntar(texto).split("*").forEach((t, i) => {
      const partes = t.split(/([ \n]+)/).filter(Boolean);
      for (const p of partes) {
        if (/^[ \n]+$/.test(p)) { if (palavras.length) palavras[palavras.length - 1].espaco = true; continue; }
        const ant = palavras[palavras.length - 1];
        if (ant && !ant.espaco) ant.pedacos.push([p, i % 2 === 1]);
        else palavras.push({ pedacos: [[p, i % 2 === 1]], espaco: false });
      }
    });
    const vao = c.measureText(" ").width, linhas = [[]];
    let x = 0;
    for (const p of palavras) {
      p.larg = p.pedacos.reduce((s, [t]) => s + c.measureText(t).width, 0);
      if (x && x + p.larg > largura) { linhas.push([]); x = 0; }
      linhas[linhas.length - 1].push(p);
      x += p.larg + vao;
    }
    linhas.vao = vao;
    linhas.maior = Math.max(...linhas.map((l) => l.reduce((s, p) => s + p.larg + vao, -vao)));
    return linhas;
  }

  // Título com linhas de comprimento parecido, sem palavra sozinha no fim.
  function equilibrar(c, texto, fonte, largura) {
    const base = quebrar(c, texto, fonte, largura);
    let a = largura * 0.45, b = largura;
    for (let i = 0; i < 9; i++) {
      const m = (a + b) / 2, t = quebrar(c, texto, fonte, m);
      if (t.length > base.length || t.maior > m) a = m; else b = m;
    }
    return quebrar(c, texto, fonte, b);
  }

  // Um bloco sabe a própria altura e sabe se desenhar.
  function bloco(c, texto, fonte, px, entre, cor, forte, largura, titulo) {
    const l = (titulo ? equilibrar : quebrar)(c, texto, fonte, largura);
    return {
      alt: l.length * px * entre, estoura: l.maior > largura + 1,
      pintar(x0, y, direita) {
        c.font = fonte; c.textBaseline = "alphabetic"; c.textAlign = "left";
        l.forEach((linha, i) => {
          let x = x0;
          if (direita) x = x0 + largura - linha.reduce((s, p) => s + p.larg + l.vao, -l.vao);
          const yb = y + i * px * entre + px * entre / 2 + px * 0.35;
          for (const p of linha) {
            for (const [t, d] of p.pedacos) { c.fillStyle = d ? forte : cor; c.fillText(t, x, yb); x += c.measureText(t).width; }
            x += l.vao;
          }
        });
      },
    };
  }

  function risco(c, x, y, larg, esp, cor) { c.fillStyle = cor; c.fillRect(x, y, larg, esp); }

  // Fachada de 10 pavimentos: os de cima (em laterita) são a primeira parte da conta.
  function predio(c, d, k, x0, y0, larg, alt) {
    const cima = Math.min(9, Math.max(1, d.pavimentos || 3)), ph = Math.min(76, (alt - 10) / 10), L = Math.min(400, larg * 0.44);
    const topo = y0 + alt - 10 * ph - 6;
    risco(c, x0, y0 + alt - 5, larg, 5, k.tinta);
    for (let i = 0; i < 10; i++) {
      const y = topo + i * ph;
      c.fillStyle = i < cima ? BARRO : k.tinta;
      c.fillRect(x0 + 20, y, L, ph - 5);
      const passo = L / 6.7;
      for (let j = 0; j < 6; j++) {
        if (i === 9 && (j === 2 || j === 3)) continue;
        c.globalAlpha = (i * 7 + j * 3) % 5 ? 0.9 : 0.45;
        c.fillStyle = k.fundo;
        c.fillRect(x0 + 20 + passo * (0.45 + j), y + ph * 0.24, passo * 0.6, ph * 0.46);
      }
      c.globalAlpha = 1;
      if (i === 9) { c.fillStyle = k.fundo; c.fillRect(x0 + 20 + passo * 2.75, y + ph * 0.16, passo * 1.2, ph * 0.84 - 5); }
    }
    const xc = x0 + L + 44, e = Math.min(1, ph / 60);
    let estoura = false;
    [[0, cima, d.rotulos[0], k.forte], [cima, 10, d.rotulos[1], k.tinta]].forEach(([a, b, r, cor]) => {
      const y1 = topo + a * ph + 2, y2 = topo + b * ph - 7, m = (y1 + y2) / 2;
      c.strokeStyle = cor; c.lineWidth = 4; c.beginPath();
      c.moveTo(xc, y1); c.lineTo(xc + 22, y1); c.moveTo(xc, y2); c.lineTo(xc + 22, y2); c.moveTo(xc + 11, y1); c.lineTo(xc + 11, y2); c.stroke();
      c.fillStyle = cor; c.font = serifa(66 * e); c.fillText(r[0], xc + 48, m - 22 * e);
      estoura = estoura || xc + 48 + c.measureText(r[0]).width > x0 + larg;
      c.fillStyle = k.tinta; c.font = corpo(36 * e); c.fillText(r[1], xc + 48, m + 28 * e);
      estoura = estoura || xc + 48 + c.measureText(r[1]).width > x0 + larg;
      c.fillStyle = cor; c.font = corpo(36 * e, 600); c.fillText(r[2] || "", xc + 48, m + 76 * e);
    });
    return estoura;
  }

  // Monta o miolo da tela numa escala; devolve altura total e a função que pinta.
  function miolo(c, d, k, larg, e) {
    const partes = [];
    const por = (vao, b, x = 0, direita) => { partes.push({ vao, b, x, direita }); return b; };
    const lista = (vaoIni, blocos, vao) => blocos.forEach((b, i) => por(i ? vao : vaoIni, b));
    if (d.tipo === "texto") {
      lista(48, (d.texto || []).map((t) => bloco(c, t, corpo(42 * e), 42 * e, 1.42, k.tinta, k.forte, larg)), 32 * e);
    } else if (d.tipo === "lista") {
      const rec = 84 * e;
      lista(52, (d.itens || []).map((t, i) => {
        const b = bloco(c, t, corpo(43 * e), 43 * e, 1.36, k.tinta, k.forte, larg - rec);
        return { alt: Math.max(b.alt, 62 * e), estoura: b.estoura, pintar(x, y) {
          c.fillStyle = k.forte; c.font = serifa(66 * e); c.fillText(String(i + 1), x, y + 52 * e);
          b.pintar(x + rec, y);
        } };
      }), 42 * e);
    } else if (d.tipo === "quadro") {
      const dir = larg * 0.38, esq = larg - dir - 30;
      lista(52, (d.linhas || []).map(([a, v], i) => {
        const ba = bloco(c, a, corpo(40 * e), 40 * e, 1.3, k.tinta, k.forte, esq);
        const bv = bloco(c, v, serifa(42 * e), 42 * e, 1.2, k.tinta, k.forte, dir);
        const alt = Math.max(ba.alt, bv.alt) + 60 * e;
        return { alt, estoura: ba.estoura || bv.estoura, pintar(x, y) {
          if (!i) risco(c, x, y, larg, 3, k.tinta);
          ba.pintar(x, y + (alt - ba.alt) / 2);
          bv.pintar(x + esq + 30, y + (alt - bv.alt) / 2, true);
          risco(c, x, y + alt - 2, larg, 2, k.linha);
        } };
      }), 0);
    } else if (d.tipo === "barras") {
      const maior = Math.max(...d.barras.map((b) => b[1]));
      lista(56, d.barras.map(([nome, n, rotulo], i) => {
        const b = bloco(c, nome, corpo(38 * e), 38 * e, 1.3, k.tinta, k.forte, larg);
        c.font = serifa(56 * e);
        const lr = c.measureText(rotulo).width, max = larg - lr - 28;
        return { alt: b.alt + 14 + 92 * e, estoura: b.estoura || max < 60, pintar(x, y) {
          b.pintar(x, y);
          const yb = y + b.alt + 14, w = Math.max(8, max * n / maior);
          risco(c, x, yb, w, 92 * e, i === (d.destaque ?? 0) ? BARRO : k.fraca);
          c.fillStyle = i === (d.destaque ?? 0) ? k.forte : k.tinta; c.font = serifa(56 * e);
          c.fillText(rotulo, x + w + 28, yb + 65 * e);
        } };
      }), 46 * e);
    }
    return { alt: partes.reduce((s, p) => s + p.vao + p.b.alt, 0), estoura: partes.some((p) => p.b.estoura),
      pintar(x, y) { for (const p of partes) { y += p.vao; p.b.pintar(x, y); y += p.b.alt; } return y; } };
  }

  // Recorta a foto para preencher a faixa, em torno do ponto de foco.
  function pintarFoto(c, img, foco, zoom, W, h) {
    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    const s = Math.max(W / iw, h / ih) * (zoom || 1), sw = W / s, sh = h / s;
    const [fx, fy] = foco || [0.5, 0.5];
    c.drawImage(img, (iw - sw) * fx, (ih - sh) * fy, sw, sh, 0, 0, W, h);
  }

  // Devolve { canvas, problema }. "problema" diz que algum texto não coube.
  function desenhar(d, rede, numero, total, autor, foto) {
    const [W, H] = TAMANHO[rede], k = CORES[d.fundo === "claro" ? "claro" : "escuro"], larg = W - 2 * M;
    const canvas = Object.assign(document.createElement("canvas"), { width: W, height: H }), c = canvas.getContext("2d");
    const capa = d.tipo === "capa", comFoto = Boolean(d.foto && foto);
    const fimY = H - BASE[rede], rodape = 36 + 2 * 37, fimMiolo = fimY - rodape;
    let altFoto = comFoto ? (d.altura || (capa ? 640 : 430) * (rede === "stories" ? 1.45 : 1)) : 0;
    let px = capa ? (comFoto ? 82 : 96) : comFoto ? 66 : 74, plano;

    // Encaixe: primeiro encolhe a foto, depois o texto. Se sobrar espaço, o texto cresce.
    const montar = (e) => {
      const ini = comFoto ? altFoto + 60 : TOPO[rede];
      const tit = bloco(c, d.titulo, serifa(px), px, 1.07, k.tinta, k.forte, larg, true);
      const sub = d.sub ? bloco(c, d.sub, corpo(comFoto ? 40 : 44), comFoto ? 40 : 44, 1.35, k.fraca, k.forte, larg) : null;
      const nota = d.nota ? bloco(c, d.nota, corpo(31), 31, 1.42, k.fraca, k.forte, larg) : null;
      const m = miolo(c, d, k, larg, e);
      const alt = tit.alt + (sub ? 28 + sub.alt : 0) + m.alt + (nota ? 30 + nota.alt : 0);
      const extra = d.tipo === "conta" ? 420 : 0;
      return { ini, tit, sub, nota, m, sobra: fimMiolo - ini - alt - extra, estoura: tit.estoura || m.estoura };
    };
    plano = montar(1);
    while (comFoto && plano.sobra < 0 && altFoto > 300) { altFoto -= 20; plano = montar(1); }
    let e = 1;
    while (plano.sobra < 0 && (e > 0.78 || px > 54)) { if (e > 0.78) e -= 0.03; px = Math.max(54, px - 2); plano = montar(e); }
    if (e === 1 && plano.sobra > 0) {
      const limite = (fimMiolo - plano.ini) * 0.12;
      while (e < 1.4) { const t = montar(e + 0.02); if (t.sobra < limite || t.estoura) break; e += 0.02; plano = t; }
    }

    c.fillStyle = k.fundo; c.fillRect(0, 0, W, H);
    if (comFoto) pintarFoto(c, foto.img, foto.trocada ? null : d.foco || foto.foco, d.zoom, W, altFoto);
    let y = plano.ini;
    if (capa && !comFoto) y = Math.max(y, fimMiolo - plano.tit.alt - (plano.sub ? 28 + plano.sub.alt : 0) - 40);  // capa só de texto: apoiada embaixo
    plano.tit.pintar(M, y); y += plano.tit.alt;
    if (plano.sub) { y += 28; plano.sub.pintar(M, y); y += plano.sub.alt; }
    let problema = plano.sobra < 0 || plano.estoura;
    if (d.tipo === "conta") problema = predio(c, d, k, M, y + 44, larg, fimMiolo - y - 44) || problema;
    else plano.m.pintar(M, y);
    if (plano.nota) plano.nota.pintar(M, fimMiolo - plano.nota.alt);

    c.textAlign = "left"; c.fillStyle = k.tinta; c.font = corpo(27, 600); c.fillText(autor, M, fimY - 45);
    c.fillStyle = k.fraca; c.font = corpo(27);
    let fonte = comFoto && capa && foto.autor ? `Foto: ${foto.autor}, Unsplash` : d.fonte || "";
    while (c.measureText(fonte).width > larg - 90) fonte = fonte.replace(/.?…?$/, "").trimEnd() + "…";
    c.fillText(fonte, M, fimY - 8);
    c.textAlign = "right"; c.fillText(`${numero}/${total}`, W - M, fimY - 8); c.textAlign = "left";
    return { canvas, problema };
  }

  const telasDe = (telas, rede) => telas.filter((t) => (t.em || ["linkedin", "feed"]).includes(rede));

  async function gerar(post, rede, autor, foto) {
    await Promise.all([serifa(80), corpo(40), corpo(40, 600)].map((f) => document.fonts.load(f, "Aãç")));
    const telas = telasDe(post.telas, rede);
    return telas.map((d, i) => desenhar(d, rede, i + 1, telas.length, autor, foto));
  }

  const paraJpeg = (canvas) => new Promise((ok, erro) => canvas.toBlob((b) => (b ? ok(b) : erro(new Error("imagem"))), "image/jpeg", 0.93));

  // PDF mínimo: uma página por imagem. É o formato de "documento" que o LinkedIn mostra como carrossel.
  async function paraPdf(jpegs, W, H) {
    const enc = new TextEncoder(), partes = [], pos = [];
    let n = 0;
    const por = (x) => { const b = typeof x === "string" ? enc.encode(x) : x; partes.push(b); n += b.length; };
    const objeto = (i, texto, dados) => { pos[i] = n; por(`${i} 0 obj\n${texto}\n`); if (dados) { por("stream\n"); por(dados); por("\nendstream\n"); } por("endobj\n"); };
    const pw = W * 0.75, ph = H * 0.75, q = jpegs.length;
    por("%PDF-1.4\n");
    objeto(1, "<< /Type /Catalog /Pages 2 0 R >>");
    objeto(2, `<< /Type /Pages /Count ${q} /Kids [${jpegs.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}] >>`);
    for (let i = 0; i < q; i++) {
      const a = 3 + i * 3, dados = new Uint8Array(await jpegs[i].arrayBuffer()), cmd = enc.encode(`q ${pw} 0 0 ${ph} 0 0 cm /I Do Q`);
      objeto(a, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /I ${a + 1} 0 R >> >> /Contents ${a + 2} 0 R >>`);
      objeto(a + 1, `<< /Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${dados.length} >>`, dados);
      objeto(a + 2, `<< /Length ${cmd.length} >>`, cmd);
    }
    const xref = n, tot = 3 + q * 3;
    por(`xref\n0 ${tot}\n0000000000 65535 f \n`);
    for (let i = 1; i < tot; i++) por(`${String(pos[i]).padStart(10, "0")} 00000 n \n`);
    por(`trailer\n<< /Size ${tot} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
    return new Blob(partes, { type: "application/pdf" });
  }

  return { juntar, gerar, telasDe, paraJpeg, paraPdf, TAMANHO };
})();
