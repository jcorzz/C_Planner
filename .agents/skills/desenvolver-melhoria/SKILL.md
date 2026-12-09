---
name: desenvolver-melhoria
description: >-
  Use este workflow sempre que for desenvolver uma nova melhoria, funcionalidade ou correção no
  C_Planner. Garante que o repositório local esteja sincronizado com origin/main antes de iniciar,
  conduz a implementação e validação técnica/manual e finaliza com o envio ao Git em dois modos:
  com liberação de nova release para os usuários (versão e changelog; a release sai automaticamente) ou apenas subida do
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

2. Preserve a terminação de linha de cada arquivo (CRLF ou LF, conforme já está no repositório) antes de commitar:
   ```powershell
   node scripts/preservar-eol.cjs
   git diff --stat
   git diff --stat --ignore-cr-at-eol
   ```
   - O script ajusta só os arquivos alterados: linhas existentes mantêm a terminação que tinham, linhas novas recebem a predominante do arquivo, e arquivos novos a predominante dos arquivos do mesmo tipo.
   - Os dois `git diff --stat` precisam mostrar os mesmos números. Se o primeiro for maior, algum arquivo mudou de terminação: rode o script de novo e confira antes de commitar.
   - Vale para **todo** commit (inclusive ajustes após o teste e o commit de release). `node scripts/preservar-eol.cjs --check` só verifica, sem alterar.

3. Envie o branch de teste ao GitHub (não exige aprovação; só a `main` exige):
   ```powershell
   git add <arquivos-alterados>
   git commit -m "<resumo claro da melhoria>" -m "Co-authored-by: Claude <noreply@anthropic.com>"
   git push -u origin teste/<resumo-curto>
   ```
   - Adicione explicitamente só os arquivos do projeto alterados; confira `git status` antes.

4. Peça ao usuário para testar no computador dele:
   - Dar duplo clique em `testar.bat`, na raiz do clone dele, e escolher `teste/<resumo-curto>` no menu.
   - O script atualiza o código, reinstala dependências só se o `package-lock.json` mudou, fecha a versão de teste aberta, gera a build portátil (`npm run desktop:test`, perfil isolado `%APPDATA%/C_Planner-Teste`, sem alterar versão) e abre o app.
   - Entregue o roteiro de teste com os critérios de aceite combinados, em passos numerados.

5. Caso haja ajustes após o teste do usuário, altere o mesmo branch, valide com `npx vite build`, preserve as terminações de linha (passo 2), envie de novo (`git push`) e peça para rodar o `testar.bat` outra vez, até obter **aprovação explícita**.

## 4. Envio para produção (escolher método após aprovação)

**Regra crítica:** só envie para produção após aprovação explícita do usuário nos testes e **pergunte explicitamente qual dos dois métodos deseja usar** (nunca assuma liberação de release sem confirmação):

- **Método 1 — Liberação em produção com atualização da release disponível aos usuários:** incrementa a versão e atualiza `changelog.json`; ao chegar a `origin/main`, a GitHub Action `release.yml` cria a tag `v<versão>` e publica o GitHub Release, que alimenta o atualizador automático dos usuários.
- **Método 2 — Subida do código em produção sem liberar nova versão como release para os usuários:** envia o código validado para `origin/main`, **sem** incrementar versão (`package.json`/`package-lock.json`) e sem mudar a versão a Action não publica release, mantendo os usuários finais na release atual até uma futura publicação.

**Ordem obrigatória:** prepare tudo no branch `teste/<resumo-curto>` e só leve à `main` local **depois** da aprovação do envio. Assim a `main` local nunca fica com commits não enviados enquanto se aguarda a resposta do usuário.

Antes de executar qualquer um dos dois métodos:

1. Sincronize o branch de teste com a `origin/main` mais recente (sem tocar na `main` local):
   ```powershell
   git fetch origin
   git checkout teste/<resumo-curto>
   git merge-base --is-ancestor origin/main HEAD
   ```
   - Se o último comando falhar porque a `main` mudou depois do teste, faça `git rebase origin/main` no branch de teste, valide com `npx vite build`, envie o branch de novo (`git push --force-with-lease`) e avise o usuário. Peça um novo teste se a mudança na `main` tocar a mesma área.

2. Valide o build final e remova `dist/` (e nunca inclua `teste-local-atualizado/`, `release/` ou `node_modules/`):
   ```powershell
   npx vite build
   if ($LASTEXITCODE -eq 0 -and (Test-Path dist)) { Remove-Item -Recurse -Force dist }
   ```
   - **Atenção:** este repositório pode não possuir `.gitignore`. Nunca execute `git add -A` ou `git add .` sem conferir `git status` antes; adicione explicitamente apenas os arquivos do projeto alterados.

3. Prepare no branch de teste os passos de preparação do método escolhido (no Método 1: versão e `changelog.json`, passos 1 a 4 abaixo) e envie o branch (`git push`), que não exige aprovação.

4. Mostre ao usuário os commits (`git log --oneline origin/main..teste/<resumo-curto>`), os arquivos (`git diff --stat origin/main..teste/<resumo-curto>`), a versão e o changelog (se Método 1) e os comandos de envio. Pergunte: "Posso enviar para a main?"
   - A aprovação do usuário é obrigatória antes de qualquer `git push` para a `main`. No Método 1, esse envio já publica a release.

5. **Somente após o "sim"**, leve o código para a `main` e envie em seguida, no mesmo passo:
   ```powershell
   git checkout main
   git pull --ff-only origin main
   git merge --ff-only teste/<resumo-curto>
   git push origin main
   ```
   - Se o `merge --ff-only` falhar porque a `main` mudou nesse intervalo, volte ao passo 1 e peça a aprovação de novo.

---

### Método 1 — Liberação em produção e atualização da release aos usuários

Os passos 1 a 4 são feitos no branch de teste, **antes** de pedir a aprovação (passo 3 de "Antes de executar"). Os passos 5 em diante, só após o "sim".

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
     git fetch origin --tags
     git describe --tags --abbrev=0
     git log <ultima-tag>..HEAD --oneline
     ```
   - Adicione **no início do array** de `changelog.json` uma única entrada para a nova versão com:
     - `"version"`: exatamente a nova versão de `package.json` (sem prefixo `v`)
     - `"date"`: data da liberação no formato `YYYY-MM-DD`
     - `"changes"`: lista consolidada em português com todas as melhorias visíveis ao usuário entregues desde a última tag + a melhoria atual (essa lista alimenta tanto a tela Changelog do app quanto as notas do GitHub Release em `release.yml`).

4. Faça o commit no branch de teste incluindo obrigatoriamente o trailer `Co-authored-by` e envie o branch:
   ```powershell
   node scripts/preservar-eol.cjs
   git add package.json package-lock.json changelog.json
   git commit -m "Release <versão>" -m "Co-authored-by: Claude <noreply@anthropic.com>"
   git push
   ```

5. Após o "sim", leve à `main` e envie (passo 5 de "Antes de executar") e confirme que o commit está em `origin/main`.

6. **Não crie tag.** O envio à `main` dispara a GitHub Action `.github/workflows/release.yml`: como a versão do `package.json` ainda não tem release, ela gera o instalador NSIS no Windows, cria a tag `v<versão>` no commit enviado e publica o GitHub Release (`C_Planner-Setup-<versão>.exe`, `.blockmap` e `latest.yml`) com as notas extraídas de `changelog.json`.

7. **Verificação pós-envio (Método 1):**
   - Acompanhe a execução até terminar (leitura pela API funciona):
     ```bash
     gh api "repos/jcorzz/C_Planner/actions/runs?per_page=3" --jq '.workflow_runs[] | "\(.name) \(.head_branch) \(.status) \(.conclusion)"'
     gh api repos/jcorzz/C_Planner/releases/tags/v<versão> --jq '[.name, (.assets[].name)]'
     ```
   - Informe ao usuário o hash do commit, a tag `v<versão>` criada pela Action e os arquivos publicados. Se a Action falhar, mostre o erro; ela pode ser executada de novo pelo botão "Run workflow" em **Actions** (publica ou atualiza os arquivos da versão atual).

---

### Método 2 — Subida do código em produção sem liberar release aos usuários

1. **Não** execute `scripts/bump-version.cjs`, **não** altere `package.json`/`package-lock.json`, **não** edite `changelog.json` e **não** crie nem envie tags `v*`.
   - Motivo: `release.yml` publica uma release sempre que a versão do `package.json` na `main` ainda não tem release, e o aplicativo exibe na tela de Changelog todas as entradas de `changelog.json` com número `v<version>`. As alterações deste commit serão consolidadas no `changelog.json` na próxima liberação pelo Método 1.

2. Os commits do branch de teste devem ter mensagens claras e específicas descrevendo a melhoria (elas servirão de referência ao montar o changelog da próxima release) e o trailer `Co-authored-by`. Não crie commits diretamente na `main`.

3. Após o "sim", leve à `main` e envie (passo 5 de "Antes de executar").

4. **Verificação pós-envio (Método 2):**
   - Confirme com `git status -sb` e `git log -n 2 --oneline` que `main` está sincronizada com `origin/main`; a Action Release deve terminar sem publicar nada ("A release v<versão> já existe").
   - Informe ao usuário o hash do commit enviado e confirme que o código está em `origin/main` sem nova release publicada aos usuários.

---

### Depois de qualquer método

A Action `.github/workflows/limpar-branches-teste.yml` roda a cada envio à `main` e apaga do remoto os branches `teste/*` já incorporados a ela (os que têm commits fora da `main` são mantidos). Assim eles saem do menu do `testar.bat` do usuário. Apague só a cópia local:
```powershell
git branch -d teste/<resumo-curto>
```
