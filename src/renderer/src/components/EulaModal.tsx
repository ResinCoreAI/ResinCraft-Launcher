// The Minecraft EULA window before a server's first start: on this PC (pages/Servers.tsx) and on FreeMcHosting
// (FmchHosting.tsx). The player ticks "I agree" themself; only then is eula.txt written.
import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { api } from '../api'
import { rich, t } from '../i18n'
import { Modal } from './ui'

export const EULA_URL = 'https://aka.ms/MinecraftEULA'

/** eula.txt saying the player agreed: FMCH's or the server's own file with its `eula=` line set to true (comments
 * kept), or a new one. */
export function eulaAccepted(text: string): string {
  const line = /^\s*eula\s*=.*$/im
  if (line.test(text)) return text.replace(line, 'eula=true')
  return `#By changing the setting below to TRUE you are indicating your agreement to our EULA (${EULA_URL}).\n#${new Date().toUTCString()}\neula=true\n`
}

/** Whether eula.txt says the player agreed. */
export function eulaSaysYes(text: string): boolean {
  return /^\s*eula\s*=\s*true\s*$/im.test(text)
}

export default function EulaModal({ name, onAgree, onClose }: { name: string; onAgree: () => Promise<void>; onClose: () => void }) {
  const [agreed, setAgreed] = useState(false)
  const [busy, setBusy] = useState(false)
  return (
    <Modal
      title={t('servers.eula.title')}
      subtitle={name}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            className="btn primary"
            disabled={!agreed || busy}
            onClick={async () => {
              setBusy(true)
              try {
                await onAgree()
              } finally {
                setBusy(false)
              }
            }}
          >
            {busy && <Loader2 className="spin" />} {t('servers.eula.start')}
          </button>
        </>
      }
    >
      <p className="muted" style={{ margin: 0 }}>
        {t('servers.eula.body')}
      </p>
      <button className="link" style={{ alignSelf: 'flex-start' }} onClick={() => void api.app.openExternal(EULA_URL)}>
        {t('servers.eula.read')}
      </button>
      <label className="sv-agree">
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        <span>
          {rich('servers.eula.agree', {
            link: (x) => (
              <a href={EULA_URL} onClick={(e) => (e.preventDefault(), void api.app.openExternal(EULA_URL))}>
                {x}
              </a>
            )
          })}
        </span>
      </label>
    </Modal>
  )
}
