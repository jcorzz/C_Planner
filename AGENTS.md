# Instruções para agentes

- Responda ao usuário em português.
- Código: `app.js`, `index.html`, `theme.css`/`styles.css` (JS puro + Vite + Electron). Valide com `npx vite build` e remova `dist/` depois. Não há testes automatizados.
- Teste manual pelo usuário: `npm run desktop:test` (perfil separado, não incrementa versão).
- Publicação ("liberar em produção"): só após aprovação do usuário. Siga a seção "Rotina de liberação" e "Atualização automática e GitHub Releases" do `README.md`: `node scripts/bump-version.cjs <patch|minor|major>`, atualizar `changelog.json`, commit na `main`, depois criar e enviar a tag `v<versão>` **somente depois** de o commit existir no remoto. A GitHub Action `release.yml` gera e publica o Release.
- Commits: incluir o trailer `Co-authored-by: Copilot App <223556219+Copilot@users.noreply.github.com>`.
