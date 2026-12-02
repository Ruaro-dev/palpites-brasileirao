# ⚽ Palpites Brasileirão

Site de palpites do Brasileirão: cada pessoa cria sua conta (nome + senha), palpita quem ganha cada partida (ou empate) e, depois que o administrador lança os resultados, vê o ranking de quem mais acertou.

**Arquivos:** `index.html`, `style.css`, `script.js` — site estático, sem build. Banco de dados no [Supabase](https://supabase.com).

## Como usar

- **Participantes:** criam conta em "Criar conta", escolhem a rodada e clicam em Mandante / Empate / Visitante. Dá para trocar o palpite até a partida começar (se o admin informou data/hora) ou até o resultado ser lançado.
- **Administrador:** só existe **um**, o usuário de nome `admin`. Quem criar a conta `admin` primeiro é o administrador — **crie essa conta antes de divulgar o site**. Na aba "Administração" ele cria rodadas e partidas e lança o placar; o resultado (vitória do mandante, empate ou vitória do visitante) é calculado automaticamente.
- **Ranking:** 1 ponto por partida em que o palpite bateu com o resultado. Dá para ver o ranking geral ou de uma rodada.

## Como funciona o banco

- Tabelas: `usuarios`, `sessoes`, `rodadas`, `partidas`, `palpites`.
- Senhas guardadas com hash (bcrypt). As tabelas têm RLS ligado e nenhum acesso direto: tudo passa por funções (`registrar`, `entrar`, `salvar_palpite`, `ranking`, `admin_*`), e as funções de admin recusam quem não é o administrador.
- A chave em `script.js` é a chave pública (`anon`) do Supabase, feita para ficar no front-end.

## Publicar

Ative o GitHub Pages em *Settings → Pages → Deploy from a branch → main / (root)*.
