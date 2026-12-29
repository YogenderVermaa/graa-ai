import { notFound, redirect } from 'next/navigation'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { serverApiFetch } from '@/lib/api'
import EvaluationDashboard, { type EvaluationData } from '@/components/evaluation/EvaluationDashboard'

export const dynamic = 'force-dynamic'

export default async function GoalEvaluationPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id || !session.accessToken) redirect('/login')

  const { id } = await params
  let data: EvaluationData | null = null

  try {
    const res = await serverApiFetch(`/api/goals/${id}/evaluation`, session.accessToken)
    if (res.ok) data = (await res.json()) as EvaluationData
  } catch (error) {
    console.error('Failed to fetch evaluation data', error)
  }

  if (!data) notFound()

  return <EvaluationDashboard data={data} />
}
