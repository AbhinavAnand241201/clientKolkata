import { app, shell, BrowserWindow, ipcMain } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'

// Add this import (install dependency: electron-google-oauth2)
import ElectronGoogleOAuth2 from 'electron-google-oauth2';

function createWindow() {
  // Create the browser window.
  const mainWindow = new BrowserWindow({
    width: 900,
    height: 670,
    show: false,
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  // Fix for Google Login Popups in Electron
  // This allows OAuth popups to open properly in both dev and production
  mainWindow.webContents.setWindowOpenHandler((details) => {
    // Always allow popups - Electron will handle them
    // Firebase OAuth popups will work if domains are authorized in Firebase Console
    return { action: 'allow' }
  })
  
  // Handle navigation to external URLs (like OAuth callbacks)
  mainWindow.webContents.on('will-navigate', (event, navigationUrl) => {
    // Allow navigation within the app, but handle OAuth callbacks
    if (navigationUrl.includes('__/auth/handler')) {
      // This is a Firebase auth callback - allow it
      return
    }
    // Prevent navigation to external URLs
    if (!navigationUrl.startsWith('file://') && !navigationUrl.includes('localhost')) {
      event.preventDefault()
    }
  })

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

// ------------------------------------------------------------------
// NEW: Google OAuth IPC handler for desktop builds
// ------------------------------------------------------------------
// IMPORTANT: Do NOT put client secrets into the repo. Set the following
// environment variables for production (or substitute via secure config):
//   - GOOGLE_OAUTH_CLIENT_ID
//   - GOOGLE_OAUTH_CLIENT_SECRET
//
// The handler returns { success: true, tokens } or { success: false, error }.
//
// electron-google-oauth2 returns tokens that include id_token which we use
// with Firebase signInWithCredential in the renderer.
const GOOGLE_OAUTH_CLIENT_ID = process.env.GOOGLE_OAUTH_CLIENT_ID || 'YOUR_GOOGLE_CLIENT_ID'
const GOOGLE_OAUTH_CLIENT_SECRET = process.env.GOOGLE_OAUTH_CLIENT_SECRET || 'YOUR_GOOGLE_CLIENT_SECRET'
const GOOGLE_OAUTH_SCOPES = ['openid', 'profile', 'email']

ipcMain.handle('google-oauth', async () => {
  // If user hasn't provided credentials, return an informative error.
  if (!GOOGLE_OAUTH_CLIENT_ID || GOOGLE_OAUTH_CLIENT_ID === 'YOUR_GOOGLE_CLIENT_ID') {
    return { success: false, error: 'Google OAuth client ID is not configured on the main process.' }
  }
  if (!GOOGLE_OAUTH_CLIENT_SECRET || GOOGLE_OAUTH_CLIENT_SECRET === 'YOUR_GOOGLE_CLIENT_SECRET') {
    return { success: false, error: 'Google OAuth client secret is not configured on the main process.' }
  }

  try {
    const oauth = new ElectronGoogleOAuth2(
      GOOGLE_OAUTH_CLIENT_ID,
      GOOGLE_OAUTH_CLIENT_SECRET,
      GOOGLE_OAUTH_SCOPES
    )
    // This opens a native window, completes OAuth and returns tokens (including id_token)
    const tokens = await oauth.openAuthWindowAndGetTokens()
    return { success: true, tokens }
  } catch (err) {
    console.error('Google OAuth failed in main process:', err)
    return { success: false, error: err.message || String(err) }
  }
})
// ------------------------------------------------------------------

/* rest of file (app.whenReady, createWindow, etc.) remains unchanged */
app.whenReady().then(() => {
  // Set app user model id for Windows – must match electron-builder appId
  electronApp.setAppUserModelId('com.clientdata.vault')

  // Default open or close DevTools by F12 in development
  // and ignore CommandOrControl + R in production.
  // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  // IPC test
  ipcMain.on('ping', () => console.log('pong'))

  createWindow()

  app.on('activate', function () {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and require them here.
