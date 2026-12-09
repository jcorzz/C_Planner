#!/usr/bin/env node
// Mantém a terminação de linha (CRLF ou LF) que cada arquivo já usa no repositório.
//
// O projeto mistura arquivos em CRLF (código do app) e em LF (documentação, package.json),
// além de alguns com as duas terminações. Editores e agentes costumam regravar o arquivo
// inteiro com outra terminação, e o commit passa a mostrar todas as linhas como alteradas.
//
// Para cada arquivo alterado em relação ao HEAD (ou os informados na linha de comando):
// - linhas que já existiam no HEAD (alinhadas como num diff) mantêm a terminação que tinham lá;
// - linhas novas ou editadas recebem a terminação predominante do arquivo no HEAD;
// - arquivos novos recebem a terminação predominante dos arquivos do mesmo tipo no repositório.
// Arquivos binários e os controlados pelo .gitattributes (eol/text) são ignorados.
//
// Uso:
//   node scripts/preservar-eol.cjs            corrige os arquivos alterados
//   node scripts/preservar-eol.cjs --check    só verifica; sai com erro se algo precisar de correção
//   node scripts/preservar-eol.cjs <arquivos> limita aos arquivos informados

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
process.chdir(root);

const args = process.argv.slice(2);
const checkOnly = args.includes("--check");
const explicitFiles = args.filter((arg) => arg !== "--check");

function git(...gitArgs) {
  return execFileSync("git", gitArgs, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

function headContent(file) {
  try {
    // latin1 preserva os bytes um a um (inclusive BOM e acentos em UTF-8).
    return execFileSync("git", ["show", `HEAD:${file}`], { maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] }).toString("latin1");
  } catch {
    return null;
  }
}

function changedFiles() {
  if (explicitFiles.length) return explicitFiles.map((file) => path.relative(root, path.resolve(file)).split(path.sep).join("/"));
  const tracked = git("diff", "--name-only", "--diff-filter=AMR", "HEAD").split("\n");
  const untracked = git("ls-files", "--others", "--exclude-standard").split("\n");
  return [...new Set([...tracked, ...untracked].filter(Boolean))];
}

function managedByGitattributes(file) {
  const output = git("check-attr", "eol", "text", "--", file);
  return output.split("\n").some((line) => line && !line.endsWith(": unspecified"));
}

// Divide o texto em linhas, guardando a terminação de cada uma. A última parte não tem terminação.
function splitLines(text) {
  const parts = text.split("\n");
  const last = parts.pop();
  const lines = parts.map((part) => (part.endsWith("\r") ? { content: part.slice(0, -1), eol: "\r\n" } : { content: part, eol: "\n" }));
  return { lines, last };
}

// Para cada linha atual, a terminação da linha correspondente no HEAD (ou undefined se a linha é nova).
// Alinha as duas versões como um diff: prefixo e sufixo iguais e, no trecho que mudou, a maior
// subsequência comum (LCS). Assim linhas repetidas (ex.: "}") mantêm a terminação da posição certa.
function matchedEndings(headLines, lines) {
  const endings = new Array(lines.length);
  let start = 0;
  while (start < headLines.length && start < lines.length && headLines[start].content === lines[start].content) {
    endings[start] = headLines[start].eol;
    start += 1;
  }
  let headEnd = headLines.length;
  let end = lines.length;
  while (headEnd > start && end > start && headLines[headEnd - 1].content === lines[end - 1].content) {
    headEnd -= 1;
    end -= 1;
    endings[end] = headLines[headEnd].eol;
  }
  const oldMiddle = headLines.slice(start, headEnd);
  const newMiddle = lines.slice(start, end);
  if (!oldMiddle.length || !newMiddle.length) return endings;
  if (oldMiddle.length * newMiddle.length > 40_000_000) {
    // Trecho alterado grande demais para a LCS: casa por conteúdo, na ordem em que as linhas aparecem.
    const queue = new Map();
    for (const line of oldMiddle) {
      if (!queue.has(line.content)) queue.set(line.content, []);
      queue.get(line.content).push(line.eol);
    }
    newMiddle.forEach((line, index) => { endings[start + index] = queue.get(line.content)?.shift(); });
    return endings;
  }
  const rows = oldMiddle.length + 1;
  const cols = newMiddle.length + 1;
  const table = new Uint32Array(rows * cols);
  for (let i = oldMiddle.length - 1; i >= 0; i -= 1) {
    for (let j = newMiddle.length - 1; j >= 0; j -= 1) {
      table[i * cols + j] = oldMiddle[i].content === newMiddle[j].content
        ? table[(i + 1) * cols + j + 1] + 1
        : Math.max(table[(i + 1) * cols + j], table[i * cols + j + 1]);
    }
  }
  let i = 0;
  let j = 0;
  while (i < oldMiddle.length && j < newMiddle.length) {
    if (oldMiddle[i].content === newMiddle[j].content) {
      endings[start + j] = oldMiddle[i].eol;
      i += 1;
      j += 1;
    } else if (table[(i + 1) * cols + j] >= table[i * cols + j + 1]) i += 1;
    else j += 1;
  }
  return endings;
}

function predominantEol(lines) {
  const crlf = lines.filter((line) => line.eol === "\r\n").length;
  if (!lines.length) return null;
  return crlf * 2 >= lines.length ? "\r\n" : "\n";
}

let extensionDefaults;
function extensionDefault(file) {
  if (!extensionDefaults) {
    extensionDefaults = new Map();
    for (const line of git("ls-files", "--eol").split("\n")) {
      const match = line.match(/^i\/(\S+)\s+w\/\S*\s+attr\/.*?\t(.+)$/);
      if (!match) continue;
      const ext = path.extname(match[2]).toLowerCase();
      const counts = extensionDefaults.get(ext) || { crlf: 0, lf: 0 };
      if (match[1] === "crlf") counts.crlf += 1;
      if (match[1] === "lf") counts.lf += 1;
      extensionDefaults.set(ext, counts);
    }
  }
  const counts = extensionDefaults.get(path.extname(file).toLowerCase());
  return counts && counts.crlf > counts.lf ? "\r\n" : "\n";
}

const pending = [];
for (const file of changedFiles()) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile() || managedByGitattributes(file)) continue;
  const buffer = fs.readFileSync(file);
  if (buffer.includes(0)) continue;
  const current = buffer.toString("latin1");
  const head = headContent(file);
  const headLines = head === null ? [] : splitLines(head).lines;
  const fallback = predominantEol(headLines) || extensionDefault(file);

  const { lines, last } = splitLines(current);
  const endings = matchedEndings(headLines, lines);
  const fixed = lines.map((line, index) => line.content + (endings[index] ?? fallback)).join("") + last;
  if (fixed === current) continue;
  pending.push(file);
  if (!checkOnly) fs.writeFileSync(file, Buffer.from(fixed, "latin1"));
}

if (!pending.length) {
  console.log("Terminações de linha OK.");
} else if (checkOnly) {
  console.error(`Terminação de linha diferente da usada no repositório em:\n${pending.map((file) => `  ${file}`).join("\n")}\nRode: node scripts/preservar-eol.cjs`);
  process.exit(1);
} else {
  console.log(`Terminações de linha ajustadas em:\n${pending.map((file) => `  ${file}`).join("\n")}`);
}
