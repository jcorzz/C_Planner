# Instruções para agentes

- Responda ao usuário em português.
- Código: `app.js`, `index.html`, `theme.css`/`styles.css` (JS puro + Vite + Electron). Valide com `npx vite build` e remova `dist/` depois. Não há testes automatizados.
- Desenvolvimento: parta sempre de `origin/main` atualizada e trabalhe num branch `teste/<resumo-curto>`.
- Teste manual pelo usuário: envie o branch `teste/<resumo-curto>` ao GitHub e peça ao usuário para rodar `testar.bat` (na raiz do clone dele) e escolher esse branch. O script gera a build portátil com `npm run desktop:test` (perfil separado, não incrementa versão) e abre o app.
- Aprovação para enviar ao GitHub: branches `teste/*` podem ser enviados, atualizados e apagados **sem** aprovação. Qualquer envio à `main` exige aprovação explícita do usuário; a tag `v<versão>` de uma release faz parte desse mesmo envio aprovado.
- Publicação ("liberar em produção"): só após aprovação do usuário. Leve à `main` o mesmo código testado no branch `teste/*` e siga a seção "Rotina de liberação" e "Atualização automática e GitHub Releases" do `README.md`: `node scripts/bump-version.cjs <patch|minor|major>`, atualizar `changelog.json` e commit, tudo no branch `teste/*`; só depois da aprovação do envio levar à `main` (`git merge --ff-only`) e enviar no mesmo passo, sem deixar commits locais na `main` aguardando resposta; depois criar e enviar a tag `v<versão>` **somente depois** de o commit existir no remoto. A GitHub Action `release.yml` gera e publica o Release. Depois, apague o branch `teste/*` do remoto.
- Commits: incluir o trailer `Co-authored-by: Claude <noreply@anthropic.com>`.
