import { app, BrowserWindow, shell, dialog } from "electron";
import { join, resolve } from "path";
import { existsSync } from "fs";
import { createServer } from "net";

let mainWindow: BrowserWindow | null = null;
let serverInstance: any = null;

function getAvailablePort(preferredPort = 3001): Promise<number> {
  return new Promise((resolve) => {
    const server = createServer();
    server.listen(preferredPort, "127.0.0.1", () => {
      server.close(() => resolve(preferredPort));
    });
    server.on("error", () => {
      const fallback = createServer();
      fallback.listen(0, "127.0.0.1", () => {
        const address = fallback.address();
        const port = typeof address === "object" && address ? address.port : 3005;
        fallback.close(() => resolve(port));
      });
    });
  });
}

function resolvePaths() {
  const isPackaged = app.isPackaged;
  const appPath = app.getAppPath();
  const unpackedPath = appPath.replace(/app\.asar$/, "app.asar.unpacked");

  // Possible locations for backend dist/index.js
  // When packaged, backend stays inside app.asar so it resolves all bundled node_modules
  const candidateBackendPaths = [
    join(appPath, "backend/dist/index.js"),
    join(process.resourcesPath, "app.asar/backend/dist/index.js"),
    join(unpackedPath, "backend/dist/index.js"),
    join(process.resourcesPath, "app.asar.unpacked/backend/dist/index.js"),
    join(process.resourcesPath, "backend/dist/index.js"),
    resolve(__dirname, "../../backend/dist/index.js"),
    resolve(__dirname, "../backend/dist/index.js"),
  ];

  const backendScript = candidateBackendPaths.find(p => existsSync(p)) ?? candidateBackendPaths[0];

  // Possible locations for frontend static export
  const candidateStaticPaths = [
    join(unpackedPath, "frontend/out"),
    join(process.resourcesPath, "app.asar.unpacked/frontend/out"),
    join(appPath, "frontend/out"),
    join(process.resourcesPath, "frontend/out"),
    resolve(__dirname, "../../frontend/out"),
    resolve(__dirname, "../frontend/out"),
  ];

  const staticDir = candidateStaticPaths.find(p => existsSync(p)) ?? candidateStaticPaths[0];

  return { backendScript, staticDir };
}

async function waitForBackend(url: string, timeoutMs = 20000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch {
      // Backend starting up
    }
    await new Promise(r => setTimeout(r, 100));
  }
  return false;
}

function startBackend(backendScript: string, staticDir: string, port: number) {
  const userDataPath = app.getPath("userData");
  const configPath = join(userDataPath, "config.json");
  const sessionsDir = join(userDataPath, "sessions");

  process.env.PORT = String(port);
  process.env.STATIC_DIR = staticDir;
  process.env.TUTORAI_CONFIG_PATH = configPath;
  process.env.SESSION_DIR = sessionsDir;
  process.env.ENABLE_CODE_EXECUTION = "true";
  process.env.NODE_ENV = app.isPackaged ? "production" : (process.env.NODE_ENV ?? "development");

  console.log(`[Electron] Starting in-process backend from: ${backendScript}`);
  console.log(`[Electron] Using port: ${port}`);
  console.log(`[Electron] Static files dir: ${staticDir}`);
  console.log(`[Electron] Persistent config path: ${configPath}`);
  console.log(`[Electron] Sessions dir: ${sessionsDir}`);

  try {
    const backend = require(backendScript);
    serverInstance = backend.server;
    console.log(`[Electron] In-process backend started successfully on port ${port}`);
  } catch (err) {
    console.error("[Electron] Failed to start in-process backend:", err);
    dialog.showErrorBox(
      "Backend Startup Failed",
      `Failed to initialize local backend server:\n\n${err instanceof Error ? err.stack : String(err)}`
    );
  }
}

function resolveIconPath(): string | undefined {
  const appPath = app.getAppPath();
  const candidates = [
    join(appPath, "build/icon.png"),
    resolve(__dirname, "../../build/icon.png"),
  ];
  return candidates.find(p => existsSync(p));
}

function createMainWindow(port: number) {
  const iconPath = resolveIconPath();
  if (process.platform === "darwin" && !app.isPackaged && iconPath && app.dock) {
    app.dock.setIcon(iconPath);
  }

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 680,
    title: "TutorAI — Socratic Programming Tutor",
    backgroundColor: "#0d1117",
    ...(iconPath ? { icon: iconPath } : {}),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });

  const appUrl = `http://127.0.0.1:${port}`;

  // Intercept external links and open in default OS browser (e.g. openrouter.ai)
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http://") || url.startsWith("https://")) {
      shell.openExternal(url);
    }
    return { action: "deny" };
  });

  // Never let the renderer navigate away from the local app (e.g. a link
  // rendered in a markdown reply). External URLs go to the OS browser instead.
  mainWindow.webContents.on("will-navigate", (event, url) => {
    let sameOrigin = false;
    try {
      sameOrigin = new URL(url).origin === appUrl;
    } catch {
      sameOrigin = false;
    }
    if (!sameOrigin) {
      event.preventDefault();
      if (url.startsWith("http://") || url.startsWith("https://")) {
        shell.openExternal(url);
      }
    }
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  console.log(`[Electron] Loading UI from: ${appUrl}`);
  mainWindow.loadURL(appUrl);
}

const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    const { backendScript, staticDir } = resolvePaths();
    const port = await getAvailablePort(Number(process.env.PORT ?? 3001));
    startBackend(backendScript, staticDir, port);

    const isReady = await waitForBackend(`http://127.0.0.1:${port}/health`);
    if (!isReady) {
      console.warn(`[Electron] Backend health check timed out, attempting to load window anyway...`);
    }

    createMainWindow(port);

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow(port);
      }
    });
  });
}

app.on("before-quit", () => {
  if (serverInstance && typeof serverInstance.close === "function") {
    console.log("[Electron] Stopping in-process backend...");
    serverInstance.close();
    serverInstance = null;
  }
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
