const { app, BrowserWindow, Tray, Menu, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const Store = require('electron-store');
const cron = require('node-cron');
const { format, addDays, nextDay, parse } = require('date-fns');

const store = new Store();
let mainWindow;
let tray;
let activeJobs = {}; // Map of jobID -> cronJob

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 850,
    height: 650,
    show: false,
    frame: false,
    resizable: false,
    transparent: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  mainWindow.loadFile('index.html');

  mainWindow.on('close', (event) => {
    if (!app.isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
    return false;
  });
}

function createTray() {
  const iconPath = path.join(__dirname, 'icon.png');
  tray = new Tray(iconPath);
  
  const contextMenu = Menu.buildFromTemplate([
    { label: 'Open Dashboard', click: () => mainWindow.show() },
    { label: 'Run Cleanup Now', click: () => performCleanup() },
    { type: 'separator' },
    { label: 'Quit', click: () => {
      app.isQuitting = true;
      app.quit();
    }}
  ]);

  tray.setToolTip('AutoFolderPurge');
  tray.setContextMenu(contextMenu);
  
  tray.on('double-click', () => {
    mainWindow.show();
  });
}

async function performCleanup(jobId) {
  const settings = store.get('settings') || { jobs: [] };
  const job = settings.jobs.find(j => j.id === jobId);
  
  if (!job || !job.folderPath) return;

  const folderPath = job.folderPath;
  if (!fs.existsSync(folderPath)) return;

  try {
    const files = fs.readdirSync(folderPath);
    for (const file of files) {
      const curPath = path.join(folderPath, file);
      if (fs.lstatSync(curPath).isDirectory()) {
        fs.rmSync(curPath, { recursive: true, force: true });
      } else {
        fs.unlinkSync(curPath);
      }
    }
    const timestamp = format(new Date(), 'yyyy-MM-dd HH:mm:ss');
    job.lastCleanup = timestamp;
    store.set('settings', settings);
    
    if (mainWindow) {
      mainWindow.webContents.send('cleanup-status', { jobId, success: true, time: timestamp });
    }
  } catch (err) {
    console.error('Cleanup failed:', err);
    if (mainWindow) {
      mainWindow.webContents.send('cleanup-status', { jobId, success: false, error: err.message });
    }
  }
}

function scheduleJobs() {
  // Stop all current jobs
  Object.values(activeJobs).forEach(job => job.stop());
  activeJobs = {};

  const settings = store.get('settings') || { jobs: [] };
  
  // Migration or safe check
  if (!settings.jobs || !Array.isArray(settings.jobs)) {
    settings.jobs = [];
    store.set('settings', settings);
  }
  
  settings.jobs.forEach(job => {
    if (!job.days || job.days.length === 0 || !job.time) return;

    const [hours, minutes] = job.time.split(':');
    const dayString = job.days.join(',');
    const cronExpr = `${minutes} ${hours} * * ${dayString}`;
    
    const task = cron.schedule(cronExpr, () => {
      performCleanup(job.id);
    });
    
    activeJobs[job.id] = task;
  });
}

app.whenReady().then(() => {
  createWindow();
  createTray();
  scheduleJobs();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

ipcMain.handle('get-settings', () => {
  const settings = store.get('settings') || { jobs: [], runAtStartup: false };
  return settings;
});

ipcMain.handle('save-settings', (event, settings) => {
  store.set('settings', settings);
  
  // Update Login Item Settings
  app.setLoginItemSettings({
    openAtLogin: settings.runAtStartup || false,
    path: app.getPath('exe')
  });

  scheduleJobs();
  return { success: true };
});

ipcMain.handle('select-folder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory']
  });
  return result.filePaths[0];
});

ipcMain.handle('get-status', () => {
  const settings = store.get('settings') || { jobs: [] };
  return settings.jobs.map(job => ({
    id: job.id,
    lastCleanup: job.lastCleanup || 'Never',
    nextCleanup: calculateNextTriggerForJob(job)
  }));
});

ipcMain.on('window-minimize', () => {
  mainWindow.minimize();
});

ipcMain.on('window-close', () => {
  mainWindow.hide();
});

function calculateNextTriggerForJob(job) {
  if (!job.days || job.days.length === 0 || !job.time) return 'Not scheduled';

  const now = new Date();
  const [hours, minutes] = job.time.split(':');
  
  const potentialDates = job.days.map(dayIndex => {
    let target = parse(`${format(now, 'yyyy-MM-dd')} ${job.time}`, 'yyyy-MM-dd HH:mm', new Date());
    const currentDay = now.getDay();
    if (job.days.includes(currentDay.toString())) {
       if (target > now) return target;
    }
    return nextDay(now, parseInt(dayIndex));
  });

  const next = potentialDates.sort((a, b) => a - b)[0];
  return format(next, 'EEEE, h:mm a');
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    // Keep running in tray
  }
});
