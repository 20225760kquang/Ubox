import { useEffect, useState } from 'react'
import type { BotStatus } from '../../../../main/channels/telegram-bot'
import { inputClass } from '../../ui'
import { Card, Field, Page, SaveBar, useSettingsForm } from '../form'

function BotState({ bot }: { bot: BotStatus }): React.ReactNode {
  const tone = bot.state === 'error' ? 'text-red-600' : bot.state === 'connected' && !bot.error ? 'text-green-700' : bot.state === 'connected' ? 'text-amber-800' : 'text-slate-400'
  const text =
    bot.state === 'connected'
      ? `Đang chạy · @${bot.username}${bot.error ? ` · ${bot.error}` : ''}`
      : bot.state === 'connecting'
        ? 'Đang kết nối…'
        : bot.state === 'error'
          ? bot.error
          : 'Đang tắt'
  return (
    <span role="status" className={`text-xs ${tone}`}>
      {text}
    </span>
  )
}

/** Messaging apps the user can reach the agent from when away from the computer. */
export default function ChannelsPage(): React.ReactNode {
  const { s, set, save, hasSecret, status } = useSettingsForm()
  const [token, setToken] = useState('')
  const [bot, setBot] = useState<BotStatus>({ state: 'off' })

  useEffect(() => {
    void window.api.telegramBot.status().then(setBot)
    return window.api.telegramBot.onStatus(setBot)
  }, [])

  if (!s) return null
  return (
    <Page title="Kênh" intro="Chat với trợ lý và nhận báo cáo qua ứng dụng nhắn tin khi không ngồi ở máy. Máy chạy Ubox cần đang bật (để trong khay là được).">
      <Card title="Telegram" aside={<BotState bot={bot} />}>
        <p className="text-sm text-slate-500">
          Nhắn với bot như chat trong app; báo cáo việc tự động và đề xuất gửi tin (có nút duyệt) được gửi tới đây. Chỉ user ID trong danh sách mới dùng được bot.
        </p>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={s.telegramBotEnabled} onChange={(e) => set('telegramBotEnabled', e.target.checked)} />
          Bật kênh Telegram
        </label>
        <Field label="Bot token" hint="Nhắn /newbot cho @BotFather trên Telegram để tạo bot và nhận token · lưu mã hoá bằng keyring của hệ điều hành">
          <input
            className={inputClass}
            type="password"
            autoComplete="off"
            placeholder={hasSecret.telegramBotToken ? '•••••• (đã lưu, nhập để thay)' : '123456789:ABC…'}
            value={token}
            onChange={(e) => setToken(e.target.value)}
          />
        </Field>
        <Field label="User ID được phép" hint="Số ID Telegram của bạn, nhiều ID cách nhau bằng dấu phẩy · chưa biết ID: bật kênh, lưu, rồi nhắn /start cho bot, bot sẽ trả lời ID của bạn">
          <input className={inputClass} inputMode="numeric" placeholder="123456789" value={s.telegramBotUsers} onChange={(e) => set('telegramBotUsers', e.target.value)} />
        </Field>
        <SaveBar status={status} onSave={() => void save({ telegramBotToken: token }).then((ok) => ok && setToken(''))} />
      </Card>
      <Card title="WhatsApp" aside={<span className="text-xs text-slate-400">Sắp có</span>}>
        <p className="text-sm text-slate-500">Chat với trợ lý qua WhatsApp theo cùng cách với Telegram.</p>
      </Card>
    </Page>
  )
}
