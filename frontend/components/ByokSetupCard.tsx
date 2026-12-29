'use client'
import { useEffect, useState } from 'react'
import {
  Check,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Trash2,
} from 'lucide-react'
import { apiFetch } from '@/lib/api'

export type ByokProvider = 'groq' | 'gemini' | 'openrouter'

export interface AiKeyStatus {
  hasKey: boolean
  provider: ByokProvider | null
  maskedKey: string | null
  skipped: boolean
}

interface ProviderMeta {
  id: ByokProvider
  name: string
  recommended?: boolean
  consoleUrl: string
  placeholder: string
}

const PROVIDERS: ProviderMeta[] = [
  {
    id: 'groq',
    name: 'Groq',
    recommended: true,
    consoleUrl: 'https://console.groq.com/keys',
    placeholder: 'Paste gsk_... key',
  },
  {
    id: 'gemini',
    name: 'Gemini',
    consoleUrl: 'https://aistudio.google.com/app/apikey',
    placeholder: 'Paste AIza... key',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    consoleUrl: 'https://openrouter.ai/keys',
    placeholder: 'Paste sk-or-... key',
  },
]

interface ByokSetupCardProps {
  initialStatus?: AiKeyStatus | null
  compact?: boolean
  showSkip?: boolean
  onSaved?: (status: AiKeyStatus) => void
  onSkip?: () => void
}

export default function ByokSetupCard({
  initialStatus = null,
  compact = false,
  showSkip = false,
  onSaved,
  onSkip,
}: ByokSetupCardProps) {
  const [status, setStatus] = useState<AiKeyStatus | null>(initialStatus)
  const [loadingStatus, setLoadingStatus] = useState(!initialStatus)
  const [provider, setProvider] = useState<ByokProvider>(initialStatus?.provider || 'groq')
  const [apiKey, setApiKey] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [saving, setSaving] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [skipping, setSkipping] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  useEffect(() => {
    if (initialStatus) {
      setStatus(initialStatus)
      if (initialStatus.provider) setProvider(initialStatus.provider)
      setLoadingStatus(false)
      return
    }
    let active = true
    apiFetch('/api/profile/ai-key')
      .then(async (r) => (r.ok ? ((await r.json()) as AiKeyStatus) : null))
      .then((d) => {
        if (!active || !d) return
        setStatus(d)
        if (d.provider) setProvider(d.provider)
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingStatus(false)
      })
    return () => {
      active = false
    }
  }, [initialStatus])

  const meta = PROVIDERS.find((p) => p.id === provider) || PROVIDERS[0]

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!apiKey.trim()) return
    setSaving(true)
    setError('')
    setSuccess('')
    try {
      const res = await apiFetch('/api/profile/ai-key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, apiKey: apiKey.trim() }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error || 'Invalid API key.')
        return
      }
      const next = data as AiKeyStatus
      setStatus(next)
      setApiKey('')
      setShowKey(false)
      setSuccess(`${meta.name} connected.`)
      onSaved?.(next)
    } catch {
      setError('Could not verify key. Try again.')
    } finally {
      setSaving(false)
    }
  }

  const handleRemove = async () => {
    setRemoving(true)
    setError('')
    setSuccess('')
    try {
      const res = await apiFetch('/api/profile/ai-key', { method: 'DELETE' })
      if (res.ok) {
        const next = (await res.json()) as AiKeyStatus
        setStatus(next)
        setSuccess('Removed.')
        onSaved?.(next)
      }
    } finally {
      setRemoving(false)
    }
  }

  const handleSkip = async () => {
    setSkipping(true)
    try {
      await apiFetch('/api/profile/ai-key/skip', { method: 'POST' })
    } catch {}
    setSkipping(false)
    onSkip?.()
  }

  return (
    <div className={compact ? 'space-y-4' : 'glass rounded-2xl p-6 space-y-5'}>
      {!compact && (
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold text-base text-white flex items-center gap-2">
              <KeyRound size={17} className="text-orange-400" />
              Personal AI Key
            </h2>
            <p className="text-xs text-white/45 mt-0.5">Optional · Faster responses with your own free key.</p>
          </div>
          {status?.hasKey && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/25 text-emerald-300 text-[11px] font-medium">
              <CheckCircle2 size={12} /> Connected
            </span>
          )}
        </div>
      )}

      {loadingStatus ? (
        <div className="flex items-center gap-2 text-xs text-white/45 py-3">
          <Loader2 size={14} className="animate-spin text-orange-400" /> Loading...
        </div>
      ) : (
        <>
          {status?.hasKey && (
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/20 px-3.5 py-2.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 size={14} className="text-emerald-400 shrink-0" />
                <span className="text-xs text-white/80 font-medium capitalize">{status.provider}</span>
                <code className="text-xs text-white/50 font-mono truncate">{status.maskedKey}</code>
              </div>
              <button
                type="button"
                onClick={handleRemove}
                disabled={removing}
                className="text-xs text-white/50 hover:text-rose-300 inline-flex items-center gap-1 transition-colors shrink-0"
              >
                {removing ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                Remove
              </button>
            </div>
          )}

          {/* Compact provider segmented toggle */}
          <div className="inline-flex w-full rounded-xl bg-white/[0.04] border border-white/10 p-1 gap-1">
            {PROVIDERS.map((p) => {
              const active = p.id === provider
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setProvider(p.id)
                    setError('')
                    setSuccess('')
                  }}
                  className={`flex-1 py-2 px-3 rounded-lg text-xs font-medium transition-all flex items-center justify-center gap-1.5 ${
                    active
                      ? 'bg-orange-500 text-white shadow-sm shadow-orange-500/30'
                      : 'text-white/55 hover:text-white hover:bg-white/5'
                  }`}
                >
                  <span>{p.name}</span>
                  {p.recommended && !active && (
                    <span className="w-1.5 h-1.5 rounded-full bg-orange-400" title="Recommended" />
                  )}
                </button>
              )
            })}
          </div>

          {/* Minimal 3-step guide */}
          <ol className="space-y-2.5 px-1">
            <li className="flex items-center justify-between gap-3 text-sm">
              <span className="flex items-center gap-2.5 text-white/80">
                <span className="w-5 h-5 rounded-full bg-white/8 border border-white/15 text-[11px] font-semibold text-white/70 flex items-center justify-center shrink-0">
                  1
                </span>
                Open {meta.name} console
              </span>
              <a
                href={meta.consoleUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium text-orange-400 hover:text-orange-300 transition-colors shrink-0"
              >
                Get free key <ExternalLink size={12} />
              </a>
            </li>
            <li className="flex items-center gap-2.5 text-sm text-white/80">
              <span className="w-5 h-5 rounded-full bg-white/8 border border-white/15 text-[11px] font-semibold text-white/70 flex items-center justify-center shrink-0">
                2
              </span>
              Click <span className="text-white font-medium">Create API Key</span> and copy it
            </li>
            <li className="flex items-center gap-2.5 text-sm text-white/80">
              <span className="w-5 h-5 rounded-full bg-white/8 border border-white/15 text-[11px] font-semibold text-white/70 flex items-center justify-center shrink-0">
                3
              </span>
              Paste below &amp; save
            </li>
          </ol>

          {/* Input + Save */}
          <form onSubmit={handleSave} className="space-y-3 pt-1">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <input
                  type={showKey ? 'text' : 'password'}
                  value={apiKey}
                  onChange={(e) => {
                    setApiKey(e.target.value)
                    if (error) setError('')
                  }}
                  placeholder={meta.placeholder}
                  autoComplete="off"
                  spellCheck={false}
                  className="field px-3.5 py-2.5 pr-9 text-sm w-full font-mono bg-white/5 border border-white/10 rounded-xl"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((s) => !s)}
                  aria-label={showKey ? 'Hide key' : 'Show key'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-white/35 hover:text-white/75"
                >
                  {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
              <button
                type="submit"
                disabled={saving || apiKey.trim().length < 10}
                className="btn-primary px-5 py-2.5 text-sm font-medium flex items-center justify-center gap-1.5 disabled:opacity-45 shrink-0"
              >
                {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                {saving ? 'Checking' : 'Save'}
              </button>
            </div>

            {error && (
              <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2">
                {error}
              </p>
            )}
            {success && (
              <p className="text-xs text-emerald-300 flex items-center gap-1.5 px-1">
                <CheckCircle2 size={13} /> {success}
              </p>
            )}

            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="inline-flex items-center gap-1.5 text-[11px] text-white/40">
                <Lock size={11} className="text-emerald-400" />
                Encrypted &amp; private
              </span>

              {showSkip && (
                <button
                  type="button"
                  onClick={handleSkip}
                  disabled={skipping}
                  className="text-xs text-white/55 hover:text-white transition-colors"
                >
                  {skipping ? 'Skipping...' : 'Skip for now'}
                </button>
              )}
            </div>
          </form>
        </>
      )}
    </div>
  )
}
