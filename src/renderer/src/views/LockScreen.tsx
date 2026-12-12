import { t } from '../../../main/desktop/i18n'
import { useState } from 'react'
import { Button, inputClass } from '../ui'
import uboxLogo from '../assets/ubox.svg'
import { api } from '../api'

/** Shown once: only a hash of the code is stored. */
export function RecoveryCode({ code, onDone }: { code: string; onDone: () => void }): React.ReactNode {
  return (
    <div role="status" className="space-y-2 rounded-md bg-amber-100 p-3 text-sm text-amber-800">
      <p>{t('Mã khôi phục dùng khi quên mật khẩu. Hãy lưu lại ở nơi an toàn ngoài máy này; mã chỉ hiện một lần và đổi sau mỗi lần đặt mật khẩu.')}</p>
      <code className="block font-mono text-base select-all" data-recovery-code>
        {code}
      </code>
      <div className="flex gap-2">
        <Button type="button" variant="secondary" onClick={() => void navigator.clipboard.writeText(code)}>
          {t('Sao chép')}
        </Button>
        <Button type="button" onClick={onDone}>
          {t('Tôi đã lưu mã')}
        </Button>
      </div>
    </div>
  )
}

function RecoverForm({ onRecovered, onBack }: { onRecovered: (code: string) => void; onBack: () => void }): React.ReactNode {
  const [code, setCode] = useState('')
  const [next, setNext] = useState('')
  const [wrong, setWrong] = useState(false)

  return (
    <form
      className="flex flex-col items-center gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        void api.lock.recover.mutate({ code, next }).then((newCode) => {
          setWrong(!newCode)
          if (newCode) onRecovered(newCode)
        })
      }}
    >
      <input autoFocus aria-label={t('Mã khôi phục')} className={`${inputClass} w-64`} placeholder={t('Mã khôi phục')} value={code} onChange={(e) => setCode(e.target.value)} />
      <input type="password" aria-label={t('Mật khẩu mới')} className={`${inputClass} w-64`} placeholder={t('Mật khẩu mới')} value={next} onChange={(e) => setNext(e.target.value)} />
      {wrong && <p role="alert" className="text-sm text-red-600">{t('Mã khôi phục không đúng')}</p>}
      <Button type="submit" disabled={!code || !next}>
        {t('Đặt lại mật khẩu')}
      </Button>
      <button type="button" className="text-sm text-slate-500" onClick={onBack}>
        {t('Quay lại')}
      </button>
    </form>
  )
}

export default function LockScreen({ onUnlocked }: { onUnlocked: () => void }): React.ReactNode {
  const [password, setPassword] = useState('')
  const [wrong, setWrong] = useState(false)
  const [recovering, setRecovering] = useState(false)
  const [newCode, setNewCode] = useState<string | null>(null)

  return (
    <div className="flex h-full flex-col items-center justify-center gap-3">
      <img src={uboxLogo} alt="" className="size-16 rounded-2xl" />
      <h1 className="text-lg font-semibold">{t('Ubox đang khoá')}</h1>
      {newCode ? (
        <div className="w-96">
          <RecoveryCode code={newCode} onDone={onUnlocked} />
        </div>
      ) : recovering ? (
        <RecoverForm onRecovered={setNewCode} onBack={() => setRecovering(false)} />
      ) : (
        <form
          className="flex flex-col items-center gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            void api.lock.unlock.mutate(password).then((ok) => {
              setWrong(!ok)
              setPassword('')
              if (ok) onUnlocked()
            })
          }}
        >
          <input
            autoFocus
            type="password"
            aria-label={t('Mật khẩu')}
            className={`${inputClass} w-64`}
            placeholder={t('Mật khẩu')}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {wrong && <p role="alert" className="text-sm text-red-600">{t('Sai mật khẩu')}</p>}
          <Button type="submit" disabled={!password}>
            {t('Mở khoá')}
          </Button>
          <button type="button" className="text-sm text-slate-500" onClick={() => setRecovering(true)}>
            {t('Quên mật khẩu?')}
          </button>
        </form>
      )}
    </div>
  )
}
