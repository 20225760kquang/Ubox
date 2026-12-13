import { t } from '../../../../shared/i18n'
import { useEffect, useState } from 'react'
import { Clock, KeyRound, Plug, PowerOff, RotateCw, Send } from 'lucide-react'
import type { BotStatus } from '../../../../main/agent/channels/telegram-bot'
import { Button, inputClass } from '../../ui'
import { Card, errorText, Field, Page, SaveBar, StatusPill, useSettingsForm } from '../../ui/form'
import { api, onEvent } from '../../api'

function BotState({ bot }: { bot: BotStatus }): React.ReactNode {
  if (bot.state === 'connected')
    return (
      <StatusPill tone={bot.error ? 'warn' : 'ok'} live={!bot.error}>
        {t('Đang chạy · @{bot}', { bot: bot.username ?? '' })}
        {bot.error ? ` · ${t(bot.error)}` : ''}
      </StatusPill>
    )
  if (bot.state === 'connecting')
    return (
      <StatusPill tone="info" live>
        {t('Đang kết nối…')}
      </StatusPill>
    )
  if (bot.state === 'error') return <StatusPill tone="bad">{t(bot.error ?? '')}</StatusPill>
  return <StatusPill>{t('Đang tắt')}</StatusPill>
}

/** Messaging apps the user can reach the agent from when away from the computer. */
export default function ChannelsPage(): React.ReactNode {
  const { s, set, save, hasSecret, status } = useSettingsForm()
  const [token, setToken] = useState('')
  const [bot, setBot] = useState<BotStatus>({ state: 'off' })
  const [viaTelegram, setViaTelegram] = useState<string[]>([])
  const [gatewayError, setGatewayError] = useState('')
  const gateway = (run: () => Promise<unknown>): void => {
    setGatewayError('')
    run().catch((e: unknown) => setGatewayError(errorText(e)))
  }
  const live = bot.state === 'connected' || bot.state === 'connecting'

  useEffect(() => {
    void api.telegramBot.status.query().then(setBot)
    void api.jobs.list.query().then((r) => setViaTelegram(r.jobs.filter((j) => j.deliver.channel === 'telegram').map((j) => j.name)))
    return onEvent('telegramBot:status', setBot)
  }, [])

  if (!s) return null
  return (
    <Page title="Channels" description={t('Nhắn cho trợ lý và nhận báo cáo khi bạn không ngồi trước máy.')}>
      <Card
        icon={Send}
        tone="bg-sky-100 text-sky-700"
        title="Telegram"
        description={t('Bot riêng của bạn, chỉ trả lời những tài khoản được phép.')}
        aside={<BotState bot={bot} />}
      >
        <div className="flex flex-wrap items-center gap-3 rounded-lg bg-slate-50 px-4 py-3 ring-1 ring-slate-200">
          <div className="min-w-48 flex-1">
            <div className="text-sm font-medium">Gateway</div>
            <div className="text-sm text-slate-500">
              {bot.state === 'connected'
                ? t('Đang nhận tin từ Telegram và gửi báo cáo cron.')
                : bot.state === 'connecting'
                  ? t('Đang kết nối tới Telegram…')
                  : t('Đã dừng: bot không nhận tin; báo cáo cron vẫn có trong mục Cron của chat.')}
            </div>
          </div>
          {live ? (
            <>
              <Button variant="secondary" className="inline-flex items-center gap-1.5" disabled={bot.state === 'connecting'} onClick={() => gateway(() => api.telegramBot.start.mutate())}>
                <RotateCw className="size-4" aria-hidden />
                Restart
              </Button>
              <Button variant="danger" className="inline-flex items-center gap-1.5" onClick={() => gateway(() => api.telegramBot.stop.mutate())}>
                <PowerOff className="size-4" aria-hidden />
                Disconnect
              </Button>
            </>
          ) : (
            <Button className="inline-flex items-center gap-1.5" disabled={!hasSecret.telegramBotToken} onClick={() => gateway(() => api.telegramBot.start.mutate())}>
              <Plug className="size-4" aria-hidden />
              Connect
            </Button>
          )}
          {gatewayError && (
            <p role="alert" className="w-full text-sm text-red-600">
              {gatewayError}
            </p>
          )}
        </div>
        <div className="space-y-3">
          <Field label="Bot token">
            <span className={`${inputClass} flex items-center gap-2 py-0`}>
              <KeyRound className="size-4 shrink-0 text-slate-400" aria-hidden />
              <input
                id="telegram-token"
                className="min-w-0 flex-1 bg-transparent py-1.5 outline-none"
                type="password"
                autoComplete="off"
                placeholder={hasSecret.telegramBotToken ? t('nhập để thay') : '123456789:ABC…'}
                value={token}
                onChange={(e) => setToken(e.target.value)}
              />
              {hasSecret.telegramBotToken && !token && (
                <StatusPill tone="ok" dot={false}>
                  {t('Đã lưu')}
                </StatusPill>
              )}
            </span>
            <span className="mt-1 block text-xs font-normal text-slate-500">{t('Gửi /newbot cho @BotFather trên Telegram, BotFather trả về token.')}</span>
          </Field>
          <Field label={t('User ID được phép')}>
            <input
              id="telegram-users"
              className={inputClass}
              inputMode="numeric"
              placeholder="123456789"
              value={s.telegramBotUsers}
              onChange={(e) => set('telegramBotUsers', e.target.value)}
            />
            <span className="mt-1 block text-xs font-normal text-slate-500">{t('Nhắn /start cho @userinfobot để lấy User ID.')}</span>
          </Field>
          <SaveBar status={status} onSave={() => void save({ telegramBotToken: token }).then((ok) => ok && setToken(''))} />
        </div>
      </Card>
      <Card
        icon={Clock}
        tone="bg-slate-100 text-slate-600"
        title={viaTelegram.length ? t('{n} cron job gửi báo cáo qua Telegram', { n: viaTelegram.length }) : t('Chưa có cron job nào gửi báo cáo qua Telegram')}
        description={viaTelegram.length ? undefined : t('Chọn "App và Telegram" ở mục Báo kết quả về khi tạo job.')}
      >
        {viaTelegram.length > 0 && (
          <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700 marker:text-slate-400">
            {viaTelegram.map((name, i) => (
              <li key={i}>{name}</li>
            ))}
          </ul>
        )}
      </Card>
    </Page>
  )
}
