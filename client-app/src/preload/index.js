import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'

// Custom APIs for renderer
const api = {}

// Expose google OAuth helper to renderer in a safe way
api.googleOAuth = async () => {
  // returns the object that main handler returns: { success: true, tokens } or { success: false, error }
  return await ipcRenderer.invoke('google-oauth')
}

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
} else {
  window.electron = electronAPI
  window.api = api
}
