---
name: desenvolver-melhoria
description: >-
  Use este workflow sempre que for desenvolver uma nova melhoria, funcionalidade ou correção no
  C_Planner. Garante que o repositório local esteja sincronizado com origin/main antes de iniciar,
  conduz a implementação e validação técnica/manual e finaliza com o envio ao Git em dois modos:
  com liberação de nova release para os usuários (versão, changelog e tag) ou apenas subida do
  código na main sem publicar release.
---

# Workflow de Desenvolvimento e Liberação — C_Planner

Siga estas etapas em ordem ao desenvolver qualquer melhoria ou correção no `C_Planner`, respeitando integralmente o `AGENTS.md`, o `README.md` e a rotina de release em `.github/workflows/release.yml`.

## 1. Sincronizar a base com o repositório remoto

Antes de ler ou editar arquivos para a nova tarefa, garanta que o código local parte exatamente da última versão publicada em `origin/main`:

1. Verifique o estado atual do repositório:
   ```powershell
   git status -sb
   git branch
   ```
   - Se houver alterações locais não commitadas, **pare e pergunte ao usuário** se deseja descartá-las, guardá-las (`git stash`) ou incluí-las antes de prosseguir.
   - Se não estiver na branch `main`, mude para ela (`git checkout main`), salvo instrução explícita diferente do usuário.

2. Busque e aplique atualizações do remoto sem criar merges acidentais:
   ```powershell
   git fetch origin
   git pull --ff-only origin main
   ```
   - Se `git pull --ff-only` falhar por divergência entre local e remoto, **pare e informe o usuário** antes de fazer rebase ou merge.

3. Confirme que as dependências estão instaladas se `node_modules` não existir ou se `package-lock.json` mudou após o `pull`:
   ```powershell
   if (-not (Test-Path node_modules)) { npm ci }
   ```

4. Crie o branch de teste da tarefa a partir da `main` atualizada:
   ```powershell
   git checkout -b teste/<resumo-curto>
   ```
   - Use um nome curto, em minúsculas e com hífens (ex.: `teste/vence-hoje`). Ele aparece no menu do `testar.bat` do usuário.

## 2. Alinhar escopo e implementar a melhoria

1. Alinhe e confirme com o usuário o escopo e os critérios de aceite antes de implementar, caso haja qualquer dúvida funcional.
2. Implemente as alterações mantendo a stack atual (`app.js`, `flowchart.js`, `index.html`, `styles.css`, `theme.css`, `electron/main.cjs`, etc.).
3. Preserve comentários e comportamento existentes não relacionados à demanda.

## 3. Validação técnica e teste manual

Não há testes automatizados no repositório; a validação combina build do Vite e teste manual na build portátil:

1. Valide a compilação do frontend:
   ```powershell
   npx vite build
   ```
   - Se não for gerar a build portátil agora, remova `dist/` após validar:
     ```powershell
     Remove-Item -Recurse -Force dist
     ```

2. Envie o branch de teste ao GitHub (não exige aprovação; só a `main` exige):
   ```powershell
   git add <arquivos-alterados>
   git commit -m "<resumo claro da melhoria>" -m "Co-authored-by: Claude <noreply@anthropic.com>"
   git push -u origin teste/<resumo-curto>
   ```
   - Adicione explicitamente só os arquivos do projeto alterados; confira `git status` antes.

3. Peça ao usuário para testar no computador dele:
   - Dar duplo clique em `testar.bat`, na raiz do clone dele, e escolher `teste/<resumo-curto>` no menu.
   - O script atualiza o código, reinstala dependências só se o `package-lock.json` mudou, fecha a versão de teste aberta, gera a build portátil (`npm run desktop:test`, perfil isolado `%APPDATA%/C_Planner-Teste`, sem alterar versão) e abre o app.
   - Entregue o roteiro de teste com os critérios de aceite combinados, em passos numerados.

4. Caso haja ajustes após o teste do usuário, altere o mesmo branch, valide com `npx vite build`, envie de novo (`git push`) e peça para rodar o `testar.bat` outra vez, até obter **aprovação explícita**.

## 4. Envio para produção (escolher método após aprovação)

**Regra crítica:** só envie para produção após aprovação explícita do usuário nos testes e **pergunte explicitamente qual dos dois métodos deseja usar** (nunca assuma liberação de release sem confirmação):

- **Método 1 — Liberação em produção com atualização da release disponível aos usuários:** incrementa a versão, atualiza `changelog.json`, envia o commit para `origin/main` e envia a tag `v<versão>` para disparar o GitHub Release e o atualizador automático dos usuários.
- **Método 2 — Subida do código em produção sem liberar nova versão como release para os usuários:** envia o código validado para `origin/main`, **sem** incrementar versão (`package.json`/`package-lock.json`) e **sem** criar ou enviar tag `v<versão>`, mantendo os usuários finais na release atual até uma futura publicação.

Antes de executar qualquer um dos dois métodos:

1. Verifique novamente se `origin/main` recebeu commits durante o desenvolvimento e leve o código testado para a `main`:
   ```powershell
   git fetch origin
   git checkout main
   git pull --ff-only origin main
   git merge --ff-only teste/<resumo-curto>
   ```
   - Se o `merge --ff-only` falhar porque a `main` mudou depois do teste, faça `git rebase origin/main` no branch de teste, valide com `npx vite build`, envie o branch de novo e avise o usuário. Peça um novo teste se a mudança na `main` tocar a mesma área.
   - A aprovação do usuário é obrigatória antes de qualquer `git push` para a `main` (inclusive a tag do Método 1).

2. Valide o build final e remova `dist/` (e nunca inclua `teste-local-atualizado/`, `release/` ou `node_modules/`):
   ```powershell
   npx vite build
   if ($LASTEXITCODE -eq 0 -and (Test-Path dist)) { Remove-Item -Recurse -Force dist }
   ```
   - **Atenção:** este repositório pode não possuir `.gitignore`. Nunca execute `git add -A` ou `git add .` sem conferir `git status` antes; adicione explicitamente apenas os arquivos do projeto alterados.

---

### Método 1 — Liberação em produção e atualização da release aos usuários

1. Confirme com o usuário o tipo de incremento (`a.b.c`, conforme o `README.md`):
   - `patch` (`c`): melhorias ou hotfixes (padrão)
   - `minor` (`b`): novas funcionalidades
   - `major` (`a`): mudanças arquiteturais

2. Incremente a versão sem empacotar instalador local (nunca use `npm run package:win*` para publicar):
   ```powershell
   node scripts/bump-version.cjs patch
   ```
   (troque `patch` por `minor` ou `major` conforme definido). Isso atualiza `package.json` e `package-lock.json`.

3. Atualize `changelog.json` consolidando **todas** as melhorias desde a última release:
   - Identifique a última tag publicada e liste todos os commits acumulados desde ela (incluindo os enviados anteriormente pelo Método 2):
     ```powershell
     git describe --tags --abbrev=0
     git log <ultima-tag>..HEAD --oneline
     ```
   - Adicione **no início do array** de `changelog.json` uma única entrada para a nova versão com:
     - `"version"`: exatamente a nova versão de `package.json` (sem prefixo `v`)
     - `"date"`: data da liberação no formato `YYYY-MM-DD`
     - `"changes"`: lista consolidada em português com todas as melhorias visíveis ao usuário entregues desde a última tag + a melhoria atual (essa lista alimenta tanto a tela Changelog do app quanto as notas do GitHub Release em `release.yml`).

4. Faça o commit na `main` incluindo obrigatoriamente o trailer `Co-authored-by`:
   ```powershell
   git add <arquivos-alterados> package.json package-lock.json changelog.json
   git commit -m "Release <versão>" -m "Co-authored-by: Claude <noreply@anthropic.com>"
   ```

5. Envie o commit para o remoto e confirme que está em `origin/main`:
   ```powershell
   git push origin main
   ```

6. **Somente depois** de o commit existir em `origin/main`, crie e envie a tag `v<versão>` (idêntica à versão em `package.json`):
   ```powershell
   git tag v<versão>
   git push origin v<versão>
   ```

7. **Verificação pós-envio (Método 1):**
   - O push da tag `v<versão>` dispara a GitHub Action `.github/workflows/release.yml`, que valida se `v<versão>` corresponde a `package.json`, gera o instalador NSIS no Windows e publica o GitHub Release (`C_Planner-Setup-<versão>.exe`, `.blockmap` e `latest.yml`) com as notas extraídas de `changelog.json`.
   - Informe ao usuário o hash do commit, a tag enviada e oriente acompanhar a execução em **Actions** no repositório `jcorzz/C_Planner`.

---

### Método 2 — Subida do código em produção sem liberar release aos usuários

1. **Não** execute `scripts/bump-version.cjs`, **não** altere `package.json`/`package-lock.json`, **não** edite `changelog.json` e **não** crie nem envie tags `v*`.
   - Motivo: `release.yml` só é disparado por tags `v*`, e o aplicativo exibe na tela de Changelog todas as entradas de `changelog.json` com número `v<version>`. As alterações deste commit serão consolidadas no `changelog.json` na próxima liberação pelo Método 1.

2. Se o código já veio commitado do branch de teste (passo "Antes de executar"), pule este commit e vá ao push. Caso contrário, faça o commit na `main` com uma mensagem clara e específica descrevendo a melhoria (ela servirá de referência ao montar o changelog da próxima release), incluindo obrigatoriamente o trailer `Co-authored-by`:
   ```powershell
   git add <arquivos-alterados>
   git commit -m "<resumo claro da melhoria>" -m "Co-authored-by: Claude <noreply@anthropic.com>"
   ```

3. Envie o commit para o remoto:
   ```powershell
   git push origin main
   ```

4. **Verificação pós-envio (Método 2):**
   - Confirme com `git status -sb` e `git log -n 2 --oneline` que `main` está sincronizada com `origin/main` e que nenhuma tag nova foi criada.
   - Informe ao usuário o hash do commit enviado e confirme que o código está em `origin/main` sem nova release publicada aos usuários.

---

### Depois de qualquer método

Apague o branch de teste já incorporado à `main` (não exige aprovação):
```powershell
git push origin --delete teste/<resumo-curto>
git branch -d teste/<resumo-curto>
```
Assim ele some do menu do `testar.bat` do usuário.
