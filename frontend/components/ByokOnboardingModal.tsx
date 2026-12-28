'use client'
import { KeyRound, X } from 'lucide-react'
import ByokSetupCard, { type AiKeyStatus } from './ByokSetupCard'

interface ByokOnboardingModalProps {
  isOpen: boolean
  initialStatus: AiKeyStatus | null
  onClose: () => void
  onSaved: (status: AiKeyStatus) => void
}

export default function ByokOnboardingModal({
  isOpen,
  initialStatus,
  onClose,
  onSaved,
}: ByokOnboardingModalProps) {
  if (!isOpen) return null

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="byok-modal-title"
      className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md animate-fadeIn"
    >
      <div className="relative w-full max-w-md glass-strong border border-white/12 rounded-3xl p-6 shadow-2xl shadow-orange-500/10 scale-in">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute top-4 right-4 p-1.5 rounded-lg text-white/40 hover:text-white hover:bg-white/10 transition-colors"
        >
          <X size={17} />
        </button>

        <div className="flex items-center gap-3 mb-5">
          <div className="w-10 h-10 rounded-xl bg-orange-500/15 border border-orange-500/25 flex items-center justify-center shrink-0">
            <KeyRound className="text-orange-400" size={20} />
          </div>
          <div>
            <h2 id="byok-modal-title" className="text-lg font-semibold tracking-tight text-white">
              Add your free API key
            </h2>
            <p className="text-xs text-white/50">Faster, private AI. Takes 20 seconds.</p>
          </div>
        </div>

        <ByokSetupCard
          compact
          showSkip
          initialStatus={initialStatus}
          onSaved={(next) => {
            onSaved(next)
            setTimeout(onClose, 600)
          }}
          onSkip={onClose}
        />
      </div>
    </div>
  )
}
