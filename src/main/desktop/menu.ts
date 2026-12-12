import { t } from '../../shared/i18n'
import { app, clipboard, Menu, shell, type MenuItemConstructorOptions, type WebContents } from 'electron'

/** Accelerators on the application menu also fire while a <webview> holds keyboard focus. */
export function setAppMenu(command: (name: string) => void): void {
  const item = (label: string, accelerator: string, name: string): MenuItemConstructorOptions => ({
    label,
    accelerator,
    click: () => command(name)
  })
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(process.platform === 'darwin' ? [{ role: 'appMenu' as const }] : []),
      { role: 'editMenu' },
      {
        label: 'Xem',
        submenu: [
          item(t('Chuyển nhanh dịch vụ'), 'CmdOrCtrl+K', 'quickSwitch'),
          item(t('Khoá ứng dụng'), 'CmdOrCtrl+Shift+L', 'lock'),
          item(t('Tìm trong trang'), 'CmdOrCtrl+F', 'find'),
          item(t('Tải lại dịch vụ'), 'CmdOrCtrl+R', 'reload'),
          { type: 'separator' },
          item(t('Phóng to'), 'CmdOrCtrl+=', 'zoomIn'),
          item(t('Thu nhỏ'), 'CmdOrCtrl+-', 'zoomOut'),
          item(t('Cỡ gốc'), 'CmdOrCtrl+0', 'zoomReset'),
          { type: 'separator' },
          { role: 'togglefullscreen' },
          ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' as const }])
        ]
      },
      {
        label: t('Dịch vụ'),
        submenu: [
          item(t('Dịch vụ tiếp theo'), 'Ctrl+Tab', 'next'),
          item(t('Dịch vụ trước'), 'Ctrl+Shift+Tab', 'prev'),
          { type: 'separator' },
          ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => item(t('Dịch vụ {n}', { n }), `CmdOrCtrl+${n}`, `service:${n}`))
        ]
      }
    ])
  )
}

/** Right-click menu for a service's page. */
export function attachContextMenu(guest: WebContents): void {
  guest.on('context-menu', (_e, p) => {
    const items: MenuItemConstructorOptions[] = []
    if (p.misspelledWord)
      items.push(
        ...p.dictionarySuggestions.slice(0, 5).map((word) => ({ label: word, click: () => guest.replaceMisspelling(word) })),
        { label: t('Thêm vào từ điển'), click: () => guest.session.addWordToSpellCheckerDictionary(p.misspelledWord) },
        { type: 'separator' }
      )
    if (/^https?:/.test(p.linkURL))
      items.push(
        { label: t('Mở bằng trình duyệt'), click: () => void shell.openExternal(p.linkURL) },
        { label: t('Sao chép liên kết'), click: () => void clipboard.writeText(p.linkURL) },
        { type: 'separator' }
      )
    if (p.mediaType === 'image')
      items.push(
        { label: t('Sao chép ảnh'), click: () => guest.copyImageAt(p.x, p.y) },
        { label: t('Lưu ảnh'), click: () => guest.downloadURL(p.srcURL) },
        { type: 'separator' }
      )
    if (p.isEditable) items.push({ role: 'cut', enabled: p.editFlags.canCut }, { role: 'copy', enabled: p.editFlags.canCopy }, { role: 'paste', enabled: p.editFlags.canPaste }, { role: 'selectAll' }, { type: 'separator' })
    else if (p.selectionText) items.push({ role: 'copy' }, { type: 'separator' })
    items.push(
      { label: t('Quay lại'), enabled: guest.navigationHistory.canGoBack(), click: () => guest.navigationHistory.goBack() },
      { label: t('Tiến tới'), enabled: guest.navigationHistory.canGoForward(), click: () => guest.navigationHistory.goForward() },
      { label: t('Tải lại'), click: () => guest.reload() }
    )
    Menu.buildFromTemplate(items).popup()
  })
}
