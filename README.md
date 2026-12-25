# C_Planner

Primeiro protótipo da visão global do time, com a tela Atividades como tela inicial.

## Executar

Com Node.js instalado e disponível no `PATH`:

```powershell
npm install
npm run dev
```

`npm run desktop` abre a versão compilada no Electron. Para gerar o instalador Windows, use o incremento padrão de melhoria/hotfix (`c`):

```powershell
npm run package:win
```

## Rotina de liberação

Toda alteração segue este fluxo: alinhar e confirmar o escopo; implementar e validar tecnicamente; gerar a build portátil; testar os critérios de aceite no computador; aguardar aprovação explícita; e somente então preparar a versão e o instalador.

Cada alteração em teste fica num branch `teste/<resumo-curto>` no GitHub. Para abri-la, dê duplo clique em `testar.bat` na raiz do clone e escolha o número do branch (ou `0` para a `main` atual). O script busca as atualizações, troca para a versão escolhida, reinstala as dependências só quando o `package-lock.json` muda, fecha a versão de teste aberta, gera a build portátil e abre o app. Também é possível passar o branch direto: `testar.bat teste/<resumo-curto>`.

Requisitos no computador: Git e Node.js no `PATH`, e um clone deste repositório sem alterações locais em arquivos versionados.

Para gerar a versão portátil manualmente, sem o script:

```powershell
npm run desktop:test
```

Feche a versão de teste que estiver aberta antes de executar o comando. Depois, execute `teste-local-atualizado/win-unpacked/C_Planner.exe`. Mantenha toda a pasta `win-unpacked` junto; não copie apenas o `.exe`. Reexecute o comando para atualizar a cópia de teste. Esse fluxo não cria instalador nem incrementa a versão.

A build portátil usa um perfil de dados separado em `%APPDATA%/C_Planner-Teste`; seus testes não devem alterar os dados do C_Planner instalado. O perfil de teste é preservado entre atualizações da pasta portátil. Não apague esse perfil durante a rotina.

Teste os critérios de aceite combinados e os fluxos diretamente relacionados à alteração. Se houver falha, ajuste o desenvolvimento, gere novamente a build portátil e repita a validação. Registre a aprovação antes de iniciar a publicação.

O número da versão segue `a.b.c`: `a` para mudanças arquiteturais, `b` para novas funcionalidades e `c` para melhorias ou hotfixes. Para publicar, após a aprovação do teste, determine o incremento adequado e atualize a versão sem empacotar localmente:

```powershell
node scripts/bump-version.cjs patch   # ou minor / major
```

O comando atualiza `package.json` e `package-lock.json`. Em seguida, adicione ao início de `changelog.json` a entrada da nova versão com as alterações liberadas. Os comandos `npm run package:win*` apenas geram o instalador localmente em `release/` e não são usados para publicar.

## Atualização automática e GitHub Releases

O aplicativo instalado verifica atualizações do repositório público `jcorzz/C_Planner` em segundo plano, sem avisos: ao iniciar, a cada 4 horas e quando o computador volta da suspensão. Uma versão nova é baixada em segundo plano; ao terminar, o aplicativo mostra uma única vez um aviso rápido de que ela será instalada na próxima abertura e marca o botão ◷ (Changelog) com um ponto. A tela Changelog mostra a versão pendente com o botão "Reiniciar agora", que instala na hora e reabre o aplicativo na tela (e no projeto do fluxograma) em que o usuário estava. Na abertura seguinte, o aplicativo mostra a tela "Atualizando o C_Planner", confirma a versão no GitHub (reaproveitando o arquivo já baixado), grava o backup, instala sem a tela do instalador do Windows e reabre já atualizado. Sem internet, ou se a confirmação passar de 15 segundos, o aplicativo abre normalmente e tenta na próxima abertura. Mensagens de verificação e de erro só aparecem na busca manual (Configurações e backup → Buscar atualizações). O estado da atualização pendente fica em `atualizacao.json`, no perfil de dados. Builds de desenvolvimento e a versão portátil de teste não verificam atualizações. Na versão portátil de teste, "Buscar atualizações" simula a versão baixada `0.0.0-teste`, para conferir o aviso, o indicador e a faixa do Changelog; nessa simulação, "Reiniciar agora" só recarrega a tela, sem instalar nada.

Antes de instalar uma atualização, o aplicativo grava uma cópia JSON de todas as chaves do armazenamento local em `backups` dentro do perfil de dados do C_Planner. O perfil e o identificador do aplicativo permanecem estáveis entre versões. Na primeira abertura após mudar de versão, o aplicativo limpa essa pasta: remove arquivos `.tmp` de gravações interrompidas, mantém um backup por versão (o mais recente) e só os 3 mais recentes. A limpeza só mexe em arquivos `backup-pre-atualizacao-*` e também roda na versão portátil de teste, no perfil de teste.

Para publicar uma versão aprovada: (1) atualize a versão e o `changelog.json` conforme descrito acima; (2) faça o commit e envie à `main`. Não é preciso criar tag: a GitHub Action em `.github/workflows/release.yml` roda a cada envio à `main` e, quando a versão do `package.json` ainda não tem release, gera o instalador Windows, cria a tag `v<versão>` no commit enviado e publica o Release com `C_Planner-Setup-<versão>.exe`, o `.blockmap` e o `latest.yml` usados pelo atualizador, com as notas tiradas do `changelog.json`. Envios que não mudam a versão não publicam nada. Acompanhe a execução em Actions.

Também é possível publicar enviando a tag manualmente (`git tag v<versão>` e `git push origin v<versão>`, idêntica à versão em `package.json`) ou pelo botão "Run workflow" da Action Release, que publica ou atualiza os arquivos da versão atual.

A Action `.github/workflows/limpar-branches-teste.yml` roda a cada envio à `main` e apaga os branches `teste/*` já incorporados a ela; branches com commits fora da `main` são mantidos.

## Changelog

As notas publicadas ficam em `changelog.json`. Adicione uma entrada por versão, com a data de publicação e uma lista de alterações:

```json
[
	{
		"version": "0.1.1",
		"date": "2026-11-25",
		"changes": ["Resumo da alteração liberada"]
	}
]
```

A tela acessada pelo botão de histórico no topo mostra as notas em ordem decrescente e somente a versão instalada. Essa informação é fornecida pelo aplicativo Electron; no navegador comum, ela não está disponível.

## O que já pode ser testado

- Cadastro e edição de projetos e entregáveis.
- Exclusão de projetos com confirmação, remoção de dados exclusivos e transferência de atividades compartilhadas.
- Fases próprias por projeto, com entregáveis associados e Backlog sempre no fim da sequência.
- Registro editável do início real da atividade, preenchido automaticamente quando ela entra em andamento.
- Fluxograma com o início do plano à esquerda e faixas apenas para fases planejadas; itens em Backlog ficam fora do fluxograma.
- Atividades compartilhadas entre fases aparecem em cada faixa correspondente, mantendo um único registro.
- Filtro de fase após selecionar projeto e agrupamento da tabela por projeto/fase.
- Atividades executadas pelo time interno, com alocação opcional de pessoas, ou por um ou mais times externos cadastrados em Configurações.
- Filtro de time na tabela e identificação resumida dos times externos nos blocos do fluxograma.
- Cada atividade pode ser associada a um ou mais entregáveis; reutilizar uma atividade em outro entregável é uma ação explícita de compartilhamento.
- Exclusão confirmada de atividades pela tabela e pelo bloco do fluxograma.
- Fluxograma em branco até selecionar explicitamente o projeto e o entregável do plano.
- Arraste blocos diretamente; segure Espaço e arraste o canvas para navegar.
- Use o botão azul “+” ao lado de um bloco para criar a próxima atividade conectada.
- Reabrir o plano mantém as posições manuais; “Organizar” aplica o layout automático novamente.
- Workflows: processos padrão de demandas recorrentes, montados num fluxograma próprio com atividades encadeadas pelo “+” (anterior, posterior e em paralelo). As atividades do modelo têm nome, descrição, execução, responsáveis, prioridade, esforço e checklist, sem projeto, entregável, status nem datas. Os workflows entram no backup. No fluxograma do projeto, o “+” de um entregável oferece “Workflow até este entregável” e o de uma atividade, “Workflow anterior” e “Workflow a partir desta atividade” — este em sequência (entra antes das próximas atividades) ou em paralelo (as próximas continuam iguais e o workflow segue num caminho próprio até o entregável ou uma atividade escolhida): as atividades do modelo viram atividades comuns do projeto (“Não iniciada”, sem datas, com o checklist do modelo), ligadas pelas mesmas regras da criação de atividade pelo “+”, e mostram ⇄ no card e a origem no cadastro; clicar no ícone ⇄ de um card destaca as atividades criadas pela mesma aplicação do workflow. Pessoas ou times inativos do modelo ficam de fora. Ao aplicar e ao clicar em “Organizar”, o fluxograma é distribuído em faixas: o workflow em sequência fica na mesma linha do card de origem, o em paralelo numa faixa nova abaixo (a partir da coluna seguinte à da origem) e o “até este entregável” numa faixa própria desde o início da fase; ramificações internas do workflow ficam dentro da faixa dele. Workflows aplicados antes desta organização são tratados como em sequência.
- Solicitante opcional nas atividades não planejadas, com sugestões dos nomes já usados.
- Motivo do bloqueio: ao mudar uma atividade para “Bloqueada” (cadastro, tabela ou fluxograma), o app pede o motivo e a data. Bloqueios e desbloqueios ficam no histórico da atividade e do projeto ou melhoria; o relatório PDF lista na seção Bloqueios as atividades bloqueadas na emissão.
- Filtros por projeto, pessoa, status e data, além de agrupamento por pessoa.
- Exportação e importação de backup JSON.
- Importação de feriados a partir de arquivos `.ics`.
- Navegação inicial entre tabela, projetos, pessoas, notificações e configurações.

## Limites deste protótipo

Os dados ficam no armazenamento local do Electron e podem ser apagados ao limpar os dados do aplicativo. A persistência atual ainda não usa um banco de dados estruturado. O próximo trabalho funcional inclui cálculo automático de datas com dependências e disponibilidade, estimativas PERT por pessoa, histórico de replanejamento e notificações.

Datas de feriados são importadas de eventos de dia inteiro em `.ics`; a prévia completa do calendário e suporte a recorrências serão refinados na etapa de calendário.

O audit do npm reporta vulnerabilidades em dependências de desenvolvimento/empacotamento. A correção automática sugerida exige alterações fora das versões principais atuais e deve ser avaliada antes de atualizar.