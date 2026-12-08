@echo off
setlocal EnableExtensions
rem ===========================================================================
rem  testar.bat - abre a versao de teste do C_Planner a partir de um branch
rem  teste/* do GitHub (ou da main atual).
rem
rem  Uso: duplo clique (mostra um menu para escolher a versao)
rem       ou: testar.bat teste/nome-do-branch
rem
rem  Usa a build portatil (npm run desktop:test), com perfil de dados separado
rem  em %APPDATA%\C_Planner-Teste. Nao altera o C_Planner instalado nem a versao.
rem ===========================================================================

rem Roda a partir de uma copia temporaria: trocar de versao pode alterar
rem este proprio arquivo enquanto ele esta em execucao.
if not defined CPLANNER_TESTAR_COPIA (
  set "CPLANNER_TESTAR_COPIA=1"
  set "CPLANNER_REPO=%~dp0"
  copy /y "%~f0" "%TEMP%\cplanner-testar.bat" >nul
  call "%TEMP%\cplanner-testar.bat" %*
  exit /b
)

cd /d "%CPLANNER_REPO%" || goto :falha
title C_Planner - teste local

where git >nul 2>nul || (echo Git nao encontrado. Instale em https://git-scm.com e tente de novo.& goto :falha)
where npm >nul 2>nul || (echo Node.js nao encontrado. Instale a versao LTS em https://nodejs.org e tente de novo.& goto :falha)

echo [1/5] Buscando atualizacoes no GitHub...
git fetch --prune origin || goto :falha

rem Alteracoes locais em arquivos do projeto impediriam a troca de versao.
for /f "delims=" %%L in ('git status --porcelain --untracked-files^=no') do goto :alteracoes_locais

rem ---- Escolha da versao -----------------------------------------------------
set "ALVO=%~1"
if defined ALVO goto :conferir_alvo

setlocal EnableDelayedExpansion
set "N=0"
set "OPCAO_0=main"
echo.
echo Versoes disponiveis:
echo   0. main ^(versao atual, sem alteracoes em teste^)
for /f "delims=" %%B in ('git for-each-ref --sort^=-committerdate --format^=%%^(refname:short^) refs/remotes/origin/teste/') do (
  set /a N+=1
  set "NOME=%%B"
  set "NOME=!NOME:origin/=!"
  set "OPCAO_!N!=!NOME!"
  echo   !N!. !NOME!
)
if "!N!"=="0" echo   ^(nenhum branch de teste no GitHub no momento^)
echo.
set "ESCOLHA="
set /p "ESCOLHA=Digite o numero da versao e pressione Enter: "
if not defined ESCOLHA goto :escolha_invalida
echo !ESCOLHA!| findstr /r "^[0-9][0-9]*$" >nul || goto :escolha_invalida
if not defined OPCAO_%ESCOLHA% goto :escolha_invalida
for /f "delims=" %%A in ("!OPCAO_%ESCOLHA%!") do endlocal & set "ALVO=%%A"
goto :conferir_alvo

:escolha_invalida
endlocal
echo Opcao invalida.
goto :falha

rem ---- Troca de versao -------------------------------------------------------
:conferir_alvo
set "ALVO=%ALVO:origin/=%"
git rev-parse --verify -q "origin/%ALVO%" >nul || (echo Branch "%ALVO%" nao encontrado no GitHub.& goto :falha)

echo.
echo [2/5] Trocando para "%ALVO%"...
if /i "%ALVO%"=="main" (
  git checkout -q main && git pull -q --ff-only origin main
) else (
  git checkout -q --detach "origin/%ALVO%"
)
if errorlevel 1 goto :falha

rem ---- Dependencias (so reinstala quando o package-lock.json muda) ----------
echo [3/5] Conferindo dependencias...
set "HASH_ATUAL="
set "HASH_INSTALADO="
for /f %%H in ('git hash-object package-lock.json') do set "HASH_ATUAL=%%H"
if exist "node_modules\.cplanner-lock-hash" set /p HASH_INSTALADO=<"node_modules\.cplanner-lock-hash"
if "%HASH_ATUAL%"=="%HASH_INSTALADO%" (
  echo       Dependencias ja atualizadas.
) else (
  call npm ci || goto :falha
  >"node_modules\.cplanner-lock-hash" echo %HASH_ATUAL%
)

rem ---- Build portatil --------------------------------------------------------
echo [4/5] Fechando a versao de teste aberta, se houver...
powershell -NoProfile -Command "Get-Process C_Planner -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '*\teste-local-atualizado\*' } | Stop-Process -Force" >nul 2>nul
timeout /t 2 /nobreak >nul

echo [5/5] Gerando a versao de teste (leva cerca de 1 a 2 minutos)...
call npm run desktop:test || goto :falha

start "" "teste-local-atualizado\win-unpacked\C_Planner.exe"
echo.
echo Pronto: versao de teste aberta ("%ALVO%").
echo Para voltar a versao atual, rode o testar.bat de novo e escolha 0.
timeout /t 10 >nul
exit /b 0

rem ---- Erros -----------------------------------------------------------------
:alteracoes_locais
echo.
echo Ha alteracoes locais em arquivos do projeto:
git status --short --untracked-files=no
echo.
echo Desfaca ou guarde essas alteracoes antes de testar
echo (para descartar: git checkout -- .  ^| para guardar: git stash).
goto :falha

:falha
echo.
echo O teste NAO foi aberto. Veja a mensagem acima.
pause
exit /b 1
