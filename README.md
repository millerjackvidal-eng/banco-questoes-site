# Site do banco de questões de Direito

Só as telas. As questões e as suas respostas ficam no Supabase, protegidas pelo login, e nada aqui depende do Claude.

## Arquivos

| Arquivo | Para quê |
| --- | --- |
| `index.html`, `estilo.css`, `app.js` | As telas: entrar, treinar e estatísticas |
| `config.js` | Project URL e chave publicável do Supabase (as duas são públicas; a chave secreta nunca entra aqui) |
| `manifest.webmanifest`, `sw.js`, `icone-*.png` | Permitem instalar o site como app no celular |

## Como publicar

1. Settings > General > Danger Zone > Change visibility > Public. Este repositório só tem as telas, sem nenhuma questão.
2. Settings > Pages > Source: Deploy from a branch, branch `main`, pasta `/ (root)`.
3. No Supabase, Authentication > URL Configuration: Site URL e Redirect URLs com o endereço do site.
