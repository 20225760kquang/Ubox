import { t } from '../../../../main/i18n'
import { useEffect, useState } from 'react'
import type { Job } from '../../../../main/db'
import { MAX_INTEREST_CHARS, MAX_PROFILE_CHARS } from '../../../../main/recipes'
import { Button, inputClass } from '../../ui'
import { Card, errorText, Page, SaveBar, useSettingsForm } from '../form'

/**
 * What the agent knows about the user, in one place: the profile they wrote (Hermes' USER.md), interests learned
 * from how they use their apps (MEMORY.md), and the criteria each job learned from their feedback (playbooks).
 */
export default function MemoryPage({ onOpenJob }: { onOpenJob: (id: string) => void }): React.ReactNode {
  const { s, set, settle, save, status } = useSettingsForm()
  const [activity, setActivity] = useState({ count: 0, busy: false, error: '' })
  const [jobs, setJobs] = useState<Job[]>([])

  useEffect(() => {
    void window.api.activity.stats().then((st) => setActivity((a) => ({ ...a, count: st.count })))
    const load = (): void => void window.api.jobs.list().then((r) => setJobs(r.jobs))
    load()
    return window.api.jobs.onChanged(load)
  }, [])

  if (!s) return null
  const learned = jobs.filter((j) => j.playbook.trim())

  return (
    <Page title={t('Bộ nhớ')} intro={t('Những gì trợ lý biết về bạn. Trợ lý dùng chúng khi chat, khi xếp ưu tiên hộp thư và khi lọc báo cáo; bạn xem, sửa hoặc xoá được tất cả.')}>
      <Card title={t('Hồ sơ của bạn')} aside={<span className="text-xs text-slate-400">{s.userProfile.length}/{MAX_PROFILE_CHARS}</span>}>
        <p className="text-xs text-slate-500">{t('Chỉ bạn viết được; nội dung trang web không bao giờ được ghi vào đây.')}</p>
        <textarea
          aria-label={t('Hồ sơ của bạn')}
          className={`${inputClass} min-h-24`}
          maxLength={MAX_PROFILE_CHARS}
          placeholder={t('Vd. Sinh viên năm 4 CNTT, quan tâm học bổng thạc sĩ ở châu Âu; không cần tin tuyển dụng; báo cáo ngắn gọn.')}
          value={s.userProfile}
          onChange={(e) => set('userProfile', e.target.value)}
        />
      </Card>

      <Card title={t('Sở thích học từ thói quen')}>
        <p className="text-xs text-slate-500">
          {t('Ubox ghi địa chỉ (không kèm tham số), tiêu đề và thời gian bạn xem từng trang, cùng cuộc trò chuyện bạn mở, rồi rút ra sở thích. Chỉ lưu trên máy này 30 ngày; chỉ tiêu đề và địa chỉ được gửi tới AI. Đã ghi {n} lượt trong 30 ngày.', { n: activity.count })}
        </p>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={s.learnFromActivity} onChange={(e) => set('learnFromActivity', e.target.checked)} />
          {t('Học từ thói quen dùng app')}
        </label>
        <textarea
          aria-label={t('Sở thích đã học')}
          className={`${inputClass} min-h-24`}
          maxLength={MAX_INTEREST_CHARS}
          placeholder={t('Chưa có. Ubox tự cập nhật mỗi vài giờ khi bạn dùng app; bạn có thể sửa hoặc xoá dòng không đúng.')}
          value={s.interestProfile}
          onChange={(e) => set('interestProfile', e.target.value)}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            disabled={activity.busy}
            onClick={() => {
              setActivity({ ...activity, busy: true, error: '' })
              window.api.activity.learn().then(
                (interestProfile) => {
                  settle({ interestProfile })
                  setActivity((a) => ({ ...a, busy: false }))
                },
                (e: unknown) => setActivity((a) => ({ ...a, busy: false, error: errorText(e) }))
              )
            }}
          >
            {activity.busy ? t('Đang học…') : t('Cập nhật ngay')}
          </Button>
          <Button
            type="button"
            variant="danger"
            onClick={() => {
              if (!confirm(t('Xoá toàn bộ dữ liệu thói quen và sở thích đã học?'))) return
              void window.api.activity.clear().then(() => {
                settle({ interestProfile: '' })
                setActivity({ count: 0, busy: false, error: '' })
              })
            }}
          >
            {t('Xoá dữ liệu thói quen')}
          </Button>
          {activity.error && (
            <span role="alert" className="text-sm text-red-600">
              {activity.error}
            </span>
          )}
        </div>
      </Card>

      <SaveBar status={status} onSave={() => void save()} />

      <Card title={t('Tiêu chí học từ phản hồi')} aside={<span className="text-xs text-slate-400">{t('{n} việc', { n: learned.length })}</span>}>
        <p className="text-xs text-slate-500">
          {t('Khi bạn chấm 👍/👎 báo cáo của một việc tự động, trợ lý đề xuất tiêu chí cho việc đó; tiêu chí chỉ áp dụng sau khi bạn duyệt. Sửa trong trang Cron.')}
        </p>
        {!learned.length && <p className="text-sm text-slate-400">{t('Chưa có việc nào có tiêu chí.')}</p>}
        <ul className="space-y-3">
          {learned.map((j) => (
            <li key={j.id} className="rounded-md p-3 ring-1 ring-slate-200">
              <div className="flex items-center gap-2">
                <span className="flex-1 truncate text-sm font-medium">{j.name}</span>
                {j.proposal && <span className="text-xs text-amber-800">{t('Có đề xuất chờ duyệt')}</span>}
                <button className="text-xs text-indigo-600 hover:underline" onClick={() => onOpenJob(j.id)}>
                  {t('Mở trong Cron')}
                </button>
              </div>
              <p className="mt-1 text-sm whitespace-pre-wrap text-slate-600">{j.playbook}</p>
            </li>
          ))}
        </ul>
      </Card>
    </Page>
  )
}
