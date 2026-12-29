import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { getServerSession } from 'next-auth'
import { Lock, ArrowLeft } from 'lucide-react'
import { authOptions } from '@/lib/auth'
import { serverApiFetch } from '@/lib/api'
import DayLearning from '@/components/DayLearning'

export const dynamic = 'force-dynamic'

interface DayPageData {
  goalId: string
  goalTitle: string
  day: number
  totalDays: number
  firstIncomplete: number
  locked: boolean
  task: { day: number; title: string; description: string; type: string; completed: boolean } | null
  initialQuizPassed: boolean
  lastAttempt: { score: number; total: number; passed: boolean } | null
}

export default async function DayLearningPage({ params }: { params: Promise<{ id: string; day: string }> }) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id || !session.accessToken) redirect('/login')

  const { id, day: dayStr } = await params
  const day = parseInt(dayStr, 10)
  if (!Number.isInteger(day) || day < 1) notFound()

  const res = await serverApiFetch(`/api/goals/${id}/day/${day}/page-data`, session.accessToken)
  if (!res.ok) notFound()

  const data = (await res.json()) as DayPageData

  if (data.locked) {
    return (
      <div className="min-h-screen flex items-center justify-center px-6 text-white">
        <div className="glass-strong rounded-3xl p-10 max-w-md text-center fade-up">
          <div className="w-12 h-12 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center mx-auto mb-5">
            <Lock size={20} className="text-orange-400" />
          </div>
          <h1 className="display text-2xl mb-2">Day {data.day} is locked</h1>
          <p className="text-white/55 text-sm mb-7">
            Finish <span className="text-white/80">Day {data.firstIncomplete}</span> first — complete each day to unlock the next.
          </p>
          <div className="flex items-center justify-center gap-2.5">
            <Link href={`/goals/${data.goalId}/day/${data.firstIncomplete}`} className="btn-primary px-5 py-2.5 text-sm">
              Go to Day {data.firstIncomplete}
            </Link>
            <Link href={`/goals/${data.goalId}`} className="btn-ghost px-5 py-2.5 text-sm flex items-center gap-1.5">
              <ArrowLeft size={15} /> Roadmap
            </Link>
          </div>
        </div>
      </div>
    )
  }

  return (
    <DayLearning
      goalId={data.goalId}
      goalTitle={data.goalTitle}
      day={data.day}
      totalDays={data.totalDays}
      task={data.task}
      initialQuizPassed={data.initialQuizPassed}
      lastAttempt={data.lastAttempt}
    />
  )
}
