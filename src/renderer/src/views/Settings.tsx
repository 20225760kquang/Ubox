import { LANGUAGES, t } from '../../../shared/i18n'
import { AppWindow, Download, Languages } from 'lucide-react'
import type { AppSettings } from '../../../main/desktop/settings'
import { Button, inputClass } from '../ui'
import { useEffect } from 'react'
import { Card, Page, Row, Toggle, useSettingsForm } from '../ui/form'
import { api } from '../api'

const minutes = (id: string, value: number, onChange: (n: number) => void, label: string): React.ReactNode => (
  <span className="flex items-center gap-2 text-sm text-slate-500">
    <input
      id={id}
      aria-label={label}
      className={`${inputClass.replace('w-full', '')} w-20 text-right tabular-nums`}
      type="number"
      min={0}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
    />
    {t('phút')}
  </span>
)

export default function Settings(): React.ReactNode {
  const { s, set, save, status } = useSettingsForm()
  // Every change saves itself; typing a number waits for a pause instead of saving each keystroke
  useEffect(() => {
    const timer = setTimeout(() => void save(), 500)
    return () => clearTimeout(timer)
  }, [s]) // eslint-disable-line react-hooks/exhaustive-deps -- save changes with s, which is what triggers this
  if (!s) return null

  return (
    <Page
      title={t('Cài đặt')}
      actions={
        <span role="status" className={`text-sm ${status.error ? 'text-red-600' : 'text-green-700'}`}>
          {status.error || (status.saved ? t('Đã lưu') : '')}
        </span>
      }
    >
      <Card icon={Languages} title="Language · Ngôn ngữ">
        <select id="settings-language" aria-label="Language · Ngôn ngữ" className={inputClass} value={s.language} onChange={(e) => set('language', e.target.value as AppSettings['language'])}>
          {LANGUAGES.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </Card>

      <Card flat icon={AppWindow} title={t('Hành vi')}>
        <Row title={t('Tiếp tục chạy khi đóng cửa sổ')} hint={t('Ứng dụng chuyển sang chế độ chạy nền')}>
          <Toggle checked={s.closeToTray} onChange={(v) => set('closeToTray', v)} label={t('Tiếp tục chạy khi đóng cửa sổ')} />
        </Row>
        <Row title={t('Tự mở khi bật máy')}>
          <Toggle checked={s.autoStart} onChange={(v) => set('autoStart', v)} label={t('Tự mở khi bật máy')} />
        </Row>
        <Row title={t('Tắt tiếng')}>
          <Toggle checked={s.soundMuted} onChange={(v) => set('soundMuted', v)} label={t('Tắt tiếng')} />
        </Row>
        <Row title={t('Tạm dừng ứng dụng lâu không dùng sau')} hint={t('Giải phóng tài nguyên cho máy')}>
          {minutes('settings-hibernate', s.hibernateMinutes, (n) => set('hibernateMinutes', n), t('Tạm dừng ứng dụng lâu không dùng sau'))}
        </Row>
      </Card>

      <Card flat icon={Download} title={t('Tải xuống')}>
        <Row title={t('Chỉ định thư mục lưu file tải xuống')} hint={<span className="font-mono text-xs break-all">{s.downloadDir || '—'}</span>}>
          <Button variant="secondary" type="button" onClick={() => void api.downloads.chooseDir.mutate().then((dir) => dir && set('downloadDir', dir))}>
            {t('Chọn…')}
          </Button>
        </Row>
      </Card>


    </Page>
  )
}
