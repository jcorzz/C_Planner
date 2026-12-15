const { app, BrowserWindow, dialog, ipcMain, powerMonitor } = require("electron");
const fs = require("node:fs/promises");
const path = require("node:path");
const { autoUpdater } = require("electron-updater");
const { testBuild } = require("../package.json");

const devServerUrl = process.env.VITE_DEV_SERVER_URL;
let mainWindow;
let pendingUpdateStatus;

if (testBuild) {
  app.setPath("userData", path.join(app.getPath("appData"), "C_Planner-Teste"));
}

ipcMain.handle("app:get-version", () => app.getVersion());

ipcMain.handle("app:export-pdf", async (_event, { html, defaultName }) => {
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: "Exportar projeto em PDF",
    defaultPath: path.join(app.getPath("documents"), defaultName),
    filters: [{ name: "PDF", extensions: ["pdf"] }],
  });
  if (canceled || !filePath) return { canceled: true };
  const printWindow = new BrowserWindow({ show: false });
  try {
    await printWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    // Rodapé pelo próprio PDF (fora da área do conteúdo), para não sobrepor o texto perto do fim da página.
    await printWindow.webContents.insertCSS(".brand-footer{display:none!important}body{padding-bottom:0!important}");
    const footer = `Gerado pelo C_Planner · ${new Date().toLocaleDateString("pt-BR")} · Página <span class="pageNumber"></span> de <span class="totalPages"></span>`;
    const pdf = await printWindow.webContents.printToPDF({
      pageSize: "A4",
      printBackground: true,
      margins: { top: 0.45, bottom: 0.6, left: 0.45, right: 0.45 },
      displayHeaderFooter: true,
      headerTemplate: "<div></div>",
      footerTemplate: `<div style="width:100%;margin:0 0.45in;padding-top:4px;border-top:1px solid #d8e2dc;text-align:center;color:#6e8175;font-family:'Segoe UI',Arial,sans-serif;font-size:8px">${footer}</div>`,
    });
    await fs.writeFile(filePath, pdf);
    return { canceled: false, filePath };
  } finally {
    printWindow.destroy();
  }
});

const updatesEnabled = app.isPackaged && !testBuild && !devServerUrl;
const UPDATE_CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;
const RESUME_CHECK_DELAY_MS = 30 * 1000;
const STARTUP_INSTALL_TIMEOUT_MS = 15 * 1000;
const UPDATE_BACKUP_PREFIX = "backup-pre-atualizacao-";
const UPDATE_BACKUPS_TO_KEEP = 3;

// Estado da atualização mantido no processo principal; a tela o consulta ao carregar
// para não perder avisos enviados enquanto a página ainda está carregando.
// status: idle | downloading | downloaded | applying (abertura com versão pendente) | installing
let updateState = { status: "idle", version: null };
let manualCheck = false;
let checkInProgress = false;
let downloadingVersion = null;
let startupInstallTimer;

function updateStateFilePath() {
  return path.join(app.getPath("userData"), "atualizacao.json");
}

async function readUpdateFile() {
  try {
    const data = JSON.parse(await fs.readFile(updateStateFilePath(), "utf8"));
    return data && typeof data === "object" && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  }
}

async function writeUpdateFile(changes) {
  try {
    const data = { ...await readUpdateFile(), ...changes };
    for (const key of Object.keys(data)) if (data[key] === undefined || data[key] === null) delete data[key];
    const filePath = updateStateFilePath();
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(`${filePath}.tmp`, JSON.stringify(data, null, 2), "utf8");
    await fs.rename(`${filePath}.tmp`, filePath);
  } catch (error) {
    console.error("Falha ao gravar o estado da atualização:", error);
  }
}

function compareVersions(first, second) {
  const parse = (version) => String(version).split(/[.-]/).slice(0, 3).map((part) => Number.parseInt(part, 10) || 0);
  const [a, b] = [parse(first), parse(second)];
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] > b[index] ? 1 : -1;
  }
  return 0;
}

function sendUpdateStatus(message) {
  if (!mainWindow || mainWindow.isDestroyed() || mainWindow.webContents.isLoading()) {
    pendingUpdateStatus = message;
    return;
  }
  mainWindow.webContents.send("app:update-status", message);
}

function setUpdateState(changes) {
  updateState = { ...updateState, ...changes };
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("app:update-state", updateState);
}

function waitForWindowLoad() {
  return new Promise((resolve, reject) => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      reject(new Error("A janela do aplicativo não está disponível."));
      return;
    }
    if (!mainWindow.webContents.isLoading()) {
      resolve();
      return;
    }
    mainWindow.webContents.once("did-finish-load", () => resolve());
  });
}

async function backupUserData() {
  await waitForWindowLoad();
  if (!mainWindow || mainWindow.isDestroyed()) throw new Error("A janela do aplicativo não está disponível.");

  const storage = await mainWindow.webContents.executeJavaScript("window.cPlanner.getStorageSnapshot()");
  if (!storage || typeof storage !== "object" || Array.isArray(storage)) {
    throw new Error("Não foi possível ler os dados locais do aplicativo.");
  }

  const backupDirectory = path.join(app.getPath("userData"), "backups");
  await fs.mkdir(backupDirectory, { recursive: true });
  const timestamp = new Date().toISOString().replaceAll(":", "-");
  const backupPath = path.join(backupDirectory, `${UPDATE_BACKUP_PREFIX}${timestamp}.json`);
  const temporaryPath = `${backupPath}.tmp`;
  const contents = JSON.stringify({
    formatVersion: 1,
    appVersion: app.getVersion(),
    createdAt: new Date().toISOString(),
    storage,
  }, null, 2);

  await fs.writeFile(temporaryPath, contents, "utf8");
  await fs.rename(temporaryPath, backupPath);
}

function backupTimeFromName(name) {
  const match = name.match(/(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})(\.\d+)?Z/);
  return match ? Date.parse(`${match[1]}T${match[2]}:${match[3]}:${match[4]}${match[5] || ""}Z`) : Number.NaN;
}

async function removeBackupFile(filePath) {
  try {
    await fs.unlink(filePath);
  } catch (error) {
    console.error(`Falha ao remover o backup antigo ${filePath}:`, error);
  }
}

// Retenção dos backups criados antes das atualizações: remove arquivos .tmp que sobraram de
// gravações interrompidas, mantém um backup por versão (o mais recente) e só os mais recentes.
// Só mexe em arquivos backup-pre-atualizacao-* da pasta backups; os que não puderem ser datados são mantidos.
async function pruneUpdateBackups() {
  const backupDirectory = path.join(app.getPath("userData"), "backups");
  let names;
  try {
    names = await fs.readdir(backupDirectory);
  } catch {
    return;
  }

  const backups = [];
  for (const name of names) {
    if (!name.startsWith(UPDATE_BACKUP_PREFIX)) continue;
    const filePath = path.join(backupDirectory, name);
    if (name.endsWith(".json.tmp")) {
      await removeBackupFile(filePath);
      continue;
    }
    if (!name.endsWith(".json")) continue;

    let createdAt = Number.NaN;
    let appVersion = null;
    try {
      const data = JSON.parse(await fs.readFile(filePath, "utf8"));
      createdAt = Date.parse(data?.createdAt);
      if (typeof data?.appVersion === "string" && data.appVersion) appVersion = data.appVersion;
    } catch {
      // Arquivo ilegível: usa a data do nome
    }
    if (!Number.isFinite(createdAt)) createdAt = backupTimeFromName(name);
    if (!Number.isFinite(createdAt)) continue;
    backups.push({ filePath, createdAt, appVersion });
  }

  backups.sort((first, second) => second.createdAt - first.createdAt);
  const versionsKept = new Set();
  let kept = 0;
  for (const backup of backups) {
    const duplicateVersion = backup.appVersion !== null && versionsKept.has(backup.appVersion);
    if (duplicateVersion || kept >= UPDATE_BACKUPS_TO_KEEP) {
      await removeBackupFile(backup.filePath);
      continue;
    }
    if (backup.appVersion !== null) versionsKept.add(backup.appVersion);
    kept += 1;
  }
}

// Lê o estado gravado na sessão anterior: aplica a retenção de backups na primeira abertura após
// mudar de versão e informa se há uma atualização baixada aguardando para ser instalada nesta abertura.
async function prepareUpdateOnStartup() {
  const data = await readUpdateFile();
  const currentVersion = app.getVersion();
  const changes = {};

  if (data.lastOpenedVersion !== currentVersion) {
    await pruneUpdateBackups().catch((error) => console.error("Falha ao limpar backups antigos:", error));
    changes.lastOpenedVersion = currentVersion;
  }

  let pendingVersion = typeof data.pendingVersion === "string" ? data.pendingVersion : null;
  if (pendingVersion && compareVersions(pendingVersion, currentVersion) <= 0) {
    pendingVersion = null;
    changes.pendingVersion = null;
  }
  if (Object.keys(changes).length) await writeUpdateFile(changes);
  return updatesEnabled ? pendingVersion : null;
}

function cancelStartupInstall() {
  clearTimeout(startupInstallTimer);
  startupInstallTimer = undefined;
  if (updateState.status !== "applying") return;
  setUpdateState(downloadingVersion ? { status: "downloading", version: downloadingVersion } : { status: "idle", version: null });
}

async function installDownloadedUpdate() {
  if (updateState.status === "installing") return;
  clearTimeout(startupInstallTimer);
  startupInstallTimer = undefined;
  const version = updateState.version;
  setUpdateState({ status: "installing" });
  try {
    await backupUserData();
  } catch (error) {
    console.error("Falha ao criar backup antes da atualização:", error);
    setUpdateState({ status: "downloaded", version });
    sendUpdateStatus("Atualização adiada: não foi possível criar o backup dos dados. O C_Planner continuará nesta versão e seus dados foram mantidos.");
    return;
  }
  // Instalação silenciosa (sem a tela do instalador do Windows); o C_Planner reabre já atualizado
  autoUpdater.quitAndInstall(true, true);
}

async function checkForUpdates({ manual = false } = {}) {
  if (!updatesEnabled) {
    if (!manual) return;
    if (testBuild && updateState.status === "idle") {
      // Simulação só na versão portátil de teste: finge uma versão baixada para testar aviso e indicador
      setUpdateState({ status: "downloaded", version: "0.0.0-teste", simulated: true });
      return;
    }
    if (testBuild && updateState.simulated) {
      sendUpdateStatus(`Simulação: a versão ${updateState.version} já foi baixada e será instalada na próxima vez que você abrir o C_Planner.`);
      return;
    }
    sendUpdateStatus("A busca de atualizações só funciona no aplicativo instalado.");
    return;
  }
  if (updateState.status === "downloaded") {
    if (manual) sendUpdateStatus(`A versão ${updateState.version} já foi baixada e será instalada na próxima vez que você abrir o C_Planner.`);
    return;
  }
  if (updateState.status === "downloading") {
    if (manual) sendUpdateStatus(`A versão ${updateState.version} está sendo baixada em segundo plano.`);
    return;
  }
  if (updateState.status === "installing") return;
  if (checkInProgress) {
    if (manual) {
      manualCheck = true;
      sendUpdateStatus("Verificando atualizações…");
    }
    return;
  }

  manualCheck = manual;
  checkInProgress = true;
  try {
    await autoUpdater.checkForUpdates();
  } catch (error) {
    // O aviso (quando a busca é manual) é dado pelo evento "error" do autoUpdater
    console.error("Falha ao verificar atualizações do C_Planner:", error);
  } finally {
    checkInProgress = false;
  }
}

function configureAutoUpdater(pendingVersion) {
  if (!updatesEnabled) return;

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.on("checking-for-update", () => {
    if (manualCheck) sendUpdateStatus("Verificando atualizações…");
  });
  autoUpdater.on("update-available", ({ version }) => {
    if (manualCheck) sendUpdateStatus(`Nova versão ${version} encontrada. Baixando em segundo plano…`);
    manualCheck = false;
    downloadingVersion = version;
    if (updateState.status === "applying") setUpdateState({ version });
    else setUpdateState({ status: "downloading", version });
  });
  autoUpdater.on("update-not-available", () => {
    if (manualCheck) sendUpdateStatus(`C_Planner ${app.getVersion()} está atualizado.`);
    manualCheck = false;
    downloadingVersion = null;
    cancelStartupInstall();
    if (updateState.status === "downloading") setUpdateState({ status: "idle", version: null });
    writeUpdateFile({ pendingVersion: null });
  });
  autoUpdater.on("error", (error) => {
    console.error("Falha na atualização do C_Planner:", error);
    if (manualCheck) sendUpdateStatus("Não foi possível verificar ou baixar atualizações. O C_Planner continuará funcionando normalmente.");
    manualCheck = false;
    downloadingVersion = null;
    cancelStartupInstall();
    if (updateState.status === "downloading") setUpdateState({ status: "idle", version: null });
  });
  autoUpdater.on("update-downloaded", async ({ version }) => {
    downloadingVersion = null;
    await writeUpdateFile({ pendingVersion: version });
    if (updateState.status === "applying") {
      // Abertura com versão pendente: instala agora, com a camada "Atualizando…" visível
      setUpdateState({ version });
      installDownloadedUpdate();
      return;
    }
    if (updateState.status === "installing") return;
    setUpdateState({ status: "downloaded", version });
  });

  if (pendingVersion) {
    // Versão baixada em sessão anterior: confirma com o GitHub (o arquivo já baixado é reaproveitado)
    // e instala; sem internet ou com demora, o app abre normalmente e tenta na próxima abertura.
    startupInstallTimer = setTimeout(cancelStartupInstall, STARTUP_INSTALL_TIMEOUT_MS);
  }
  checkForUpdates();
  setInterval(() => checkForUpdates(), UPDATE_CHECK_INTERVAL_MS);
  powerMonitor.on("resume", () => setTimeout(() => checkForUpdates(), RESUME_CHECK_DELAY_MS));
}

ipcMain.handle("app:get-update-state", () => updateState);

ipcMain.handle("app:install-update", async () => {
  if (updateState.status !== "downloaded") return;
  if (updateState.simulated) {
    // Simulação da versão de teste: nada é instalado; só recarrega a tela, como faria o reinício
    updateState = { status: "idle", version: null };
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.reload();
    return;
  }
  await installDownloadedUpdate();
});

ipcMain.handle("app:check-updates", () => checkForUpdates({ manual: true }));

function createWindow() {
  const window = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 960,
    minHeight: 680,
    backgroundColor: "#f3f5f1",
    icon: path.join(__dirname, "..", "assets", "c-planner.ico"),
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, "preload.cjs"),
    },
  });
    mainWindow = window;
    window.webContents.on("did-finish-load", () => {
      if (pendingUpdateStatus) {
        window.webContents.send("app:update-status", pendingUpdateStatus);
        pendingUpdateStatus = undefined;
      }
    });
    window.on("closed", () => {
      if (mainWindow === window) mainWindow = undefined;
    });

  if (devServerUrl) {
    window.loadURL(devServerUrl);
  } else {
    window.loadFile(path.join(__dirname, "..", "dist", "index.html"));
  }
}

app.whenReady().then(async () => {
  const pendingVersion = await prepareUpdateOnStartup();
  if (pendingVersion) updateState = { status: "applying", version: pendingVersion };
  createWindow();
  configureAutoUpdater(pendingVersion);

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});