import { t } from '../../../main/i18n'
import { useEffect, useState } from 'react'
import type { Download } from '../../../main/downloads'
import { Button } from '../ui'

const STATE_LABEL: Record<Download['state'], string> = {
  progressing: 'Đang tải',
  interrupted: 'Bị gián đoạn',
  completed: 'Hoàn tất',
  cancelled: 'Đã huỷ'
}

const mb = (n: number): string => `${(n / 1048576).toFixed(1)} MB`

export default function Downloads(): React.ReactNode {
  const [list, setList] = useState<Download[]>([])

  useEffect(() => {
    void window.api.downloads.list().then(setList)
    return window.api.downloads.onChanged((l) => setList([...l]))
  }, [])

  return (
    <div className="h-full overflow-y-auto p-8">
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-semibold">{t('Tải xuống')}</h1>
          <Button variant="secondary" onClick={() => void window.api.downloads.clear()}>
            {t('Xoá mục đã xong')}
          </Button>
        </div>
        {list.length === 0 && <p className="text-sm text-slate-400">{t('Chưa có tệp nào trong lần chạy này.')}</p>}
        {list.map((d) => (
          <div key={d.id} className="space-y-1 rounded-lg bg-white p-4 ring-1 ring-slate-200">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate font-medium">{d.filename}</span>
              <span className="text-xs text-slate-500">{t(STATE_LABEL[d.state])}</span>
              {d.state === 'progressing' ? (
                <Button variant="danger" onClick={() => void window.api.downloads.cancel(d.id)}>
                  {t('Huỷ')}
                </Button>
              ) : d.state === 'completed' ? (
                <Button variant="secondary" onClick={() => void window.api.downloads.show(d.id)}>
                  {t('Mở thư mục')}
                </Button>
              ) : null}
            </div>
            {d.state === 'progressing' && <progress className="w-full" max={d.total || undefined} value={d.total ? d.received : undefined} />}
            <div className="truncate text-xs text-slate-500">
              {d.service} · {mb(d.received)}
              {d.total ? ` / ${mb(d.total)}` : ''} · {d.savePath || t('Chưa chọn nơi lưu')}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
