import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'

export const HIDDEN_ARG = '--hidden'

/** Electron's login-item API does not exist on Linux, where autostart is a .desktop file. */
export function setAutoStart(enabled: boolean): void {
  if (process.platform !== 'linux') {
    app.setLoginItemSettings({ openAtLogin: enabled, args: [HIDDEN_ARG] })
    return
  }
  const dir = join(app.getPath('appData'), 'autostart')
  const file = join(dir, 'ubox.desktop')
  if (!enabled) return rmSync(file, { force: true })
  // An AppImage runs from a temporary mount, so the launcher must point at the image itself
  const exe = process.env.APPIMAGE ?? process.execPath
  const args = app.isPackaged ? [exe] : [exe, app.getAppPath()]
  const exec = args.map((a) => `"${a.replace(/(["\\`$])/g, '\\$1')}"`).join(' ')
  mkdirSync(dir, { recursive: true })
  writeFileSync(file, `[Desktop Entry]\nType=Application\nName=Ubox\nExec=${exec} ${HIDDEN_ARG}\nX-GNOME-Autostart-enabled=true\n`)
}
