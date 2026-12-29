// Alternador "Coach | Questões", usado pelas duas páginas.
// Quando a outra página já está aberta no histórico desta aba, volta para ela como estava, em vez de abrir do zero.
{
  const link = document.querySelector(".troca a[href]"), CHAVE = "troca-adiante";
  const ler = () => { try { return sessionStorage.getItem(CHAVE); } catch { return null; } };
  const gravar = (v) => { try { v ? sessionStorage.setItem(CHAVE, v) : sessionStorage.removeItem(CHAVE); } catch {} };
  const pasta = (p) => p.replace(/index\.html$/, "");
  link.addEventListener("click", (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    const destino = pasta(link.pathname);
    let origem = "";
    try { const u = new URL(document.referrer); if (u.origin === location.origin) origem = pasta(u.pathname); } catch {}
    const adiante = ler() === destino;
    gravar(null);
    if (adiante) history.forward();
    else if (origem === destino) { gravar(pasta(location.pathname)); history.back(); }
    else { location.href = link.href; return; }
    setTimeout(() => { if (!document.hidden) { gravar(null); location.href = link.href; } }, 700);   // se o histórico não tiver a página
  });
}
