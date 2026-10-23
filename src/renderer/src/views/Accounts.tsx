import { useEffect, useState } from 'react'
import type { ConnectorStatus } from '../../../main/connectors/types'
import type { SocialService } from '../../../main/connectors/social'
import { Button, inputClass, SourceDot } from '../ui'

const STATE_LABEL: Record<ConnectorStatus['state'], string> = {
  disconnected: 'Chưa kết nối',
  connecting: 'Đang kết nối…',
  awaiting_code: 'Chờ mã xác nhận',
  awaiting_password: 'Chờ mật khẩu 2 lớp',
  connected: 'Đã kết nối',
  error: 'Lỗi'
}

export default function Accounts({ services }: { services: SocialService[] }): React.ReactNode {
  const [tg, setTg] = useState<ConnectorStatus>({ state: 'disconnected' })
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')

  useEffect(() => {
    void window.api.connectors.status().then((s) => s.telegram && setTg(s.telegram))
    return window.api.connectors.onStatus((source, status) => source === 'telegram' && setTg(status))
  }, [])

  return (
    <div className="h-full overflow-y-auto p-8">
      <div className="mx-auto max-w-2xl space-y-6">
        <h1 className="text-xl font-semibold">Tài khoản</h1>

        <section className="space-y-3 rounded-lg bg-white p-5 ring-1 ring-slate-200">
          <div className="flex items-center gap-2">
            <SourceDot source="telegram" />
            <h2 className="flex-1 font-medium">Telegram</h2>
            <span className="text-sm text-slate-500">
              {STATE_LABEL[tg.state]}
              {tg.account ? ` · ${tg.account}` : ''}
            </span>
          </div>
          <p className="text-sm text-slate-500">
            Kết nối qua API chính thức MTProto. Cần nhập api_id/api_hash ở mục Cài đặt trước.
          </p>
          {tg.error && <div className="text-sm text-red-600">{tg.error}</div>}

          {(tg.state === 'disconnected' || tg.state === 'error') && (
            <div className="flex gap-2">
              <input
                className={inputClass}
                placeholder="Số điện thoại, ví dụ +84912345678"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
              <Button disabled={!phone.trim()} onClick={() => void window.api.telegram.login(phone.trim())}>
                Gửi mã
              </Button>
            </div>
          )}
          {tg.state === 'awaiting_code' && (
            <div className="flex gap-2">
              <input
                className={inputClass}
                placeholder="Mã gửi trong app Telegram hoặc SMS"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
              <Button disabled={!code.trim()} onClick={() => void window.api.telegram.submitCode(code)}>
                Xác nhận
              </Button>
            </div>
          )}
          {tg.state === 'awaiting_password' && (
            <div className="flex gap-2">
              <input
                className={inputClass}
                type="password"
                placeholder="Mật khẩu xác minh 2 bước"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <Button disabled={!password} onClick={() => void window.api.telegram.submitPassword(password)}>
                Đăng nhập
              </Button>
            </div>
          )}
          {tg.state === 'connected' && (
            <Button variant="danger" onClick={() => void window.api.telegram.logout()}>
              Đăng xuất
            </Button>
          )}
        </section>

        <section className="space-y-3 rounded-lg bg-white p-5 ring-1 ring-slate-200">
          <h2 className="font-medium">Mạng xã hội</h2>
          <p className="text-sm text-slate-500">
            Mở từng mạng ở thanh bên và đăng nhập như trên trình duyệt. App chỉ ghi nhận thông báo mà trang hiển thị cho
            bạn, không tự thu thập dữ liệu và không tự đăng hay gửi thay bạn. Nhớ bật thông báo trên trình duyệt trong cài
            đặt của từng mạng.
          </p>
          <ul className="space-y-1 text-sm">
            {services.map((s) => (
              <li key={s.source} className="flex items-center gap-2">
                <SourceDot source={s.source} /> {s.name}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  )
}
